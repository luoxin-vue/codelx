import { randomUUID } from 'crypto';
import type { ChatEvent, PermissionMode, Usage } from '@shared/types';
import type { AgentMessage, LLMProvider, ToolCall } from './types';
import type { ToolRegistry } from './tools/index';
import { buildSystemPrompt } from './prompts/system';
import { compact, needsCompaction } from './compaction';

export interface RunnerDeps {
  provider: LLMProvider;
  tools: ToolRegistry;
  workspace: string;
  /** Active playbook text (built-in task-type skill or user-defined). */
  skillText: string;
  browserEnabled: boolean;
  permissionMode: PermissionMode;
  maxTurns: number;
  maxOutputTokens: number;
  contextLimit: number;
  emit: (event: ChatEvent) => void;
  requestApproval: (toolName: string, args: Record<string, unknown>, preview: string) => Promise<boolean>;
}

/**
 * The agentic loop. Cache discipline lives here: the system prompt is
 * built once per run from session-stable inputs, and `messages` is
 * append-only between turns (compaction being the deliberate exception),
 * so providers serve the prefix from cache on every turn.
 */
export class AgentRunner {
  private controller = new AbortController();
  readonly totals: Usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };

  constructor(
    private deps: RunnerDeps,
    private messages: AgentMessage[]
  ) {}

  get history(): AgentMessage[] {
    return this.messages;
  }

  abort(): void {
    this.controller.abort();
  }

  async run(userText: string): Promise<void> {
    const { deps } = this;
    const signal = this.controller.signal;
    const system = buildSystemPrompt({
      workspace: deps.workspace,
      skillText: deps.skillText,
      browserEnabled: deps.browserEnabled,
      platform: process.platform
    });

    this.messages.push({ role: 'user', content: userText });
    deps.emit({ type: 'run-start' });

    try {
      for (let turn = 0; turn < deps.maxTurns; turn++) {
        if (signal.aborted) break;

        if (needsCompaction(this.messages, deps.contextLimit)) {
          const noteId = randomUUID();
          deps.emit({ type: 'note', itemId: noteId, text: '上下文较长，正在压缩历史…' });
          this.messages = await compact(deps.provider, this.messages, deps.maxOutputTokens, signal);
        }

        const itemId = randomUUID();
        deps.emit({ type: 'assistant-start', itemId });

        const result = await deps.provider.chat({
          system,
          messages: this.messages,
          tools: deps.tools.defs,
          maxOutputTokens: deps.maxOutputTokens,
          signal,
          handlers: {
            onText: (t) => deps.emit({ type: 'text-delta', itemId, text: t }),
            onReasoning: (t) => deps.emit({ type: 'reasoning-delta', itemId, text: t })
          }
        });

        deps.emit({ type: 'assistant-end', itemId });
        this.addUsage(result.usage);
        deps.emit({ type: 'usage', usage: { ...this.totals }, lastTurn: result.usage });

        this.messages.push({
          role: 'assistant',
          content: result.text,
          toolCalls: result.toolCalls.length ? result.toolCalls : undefined
        });

        if (result.toolCalls.length === 0) {
          if (result.stopReason === 'max_tokens') {
            this.messages.push({ role: 'user', content: '(回复被截断，请继续)' });
            continue;
          }
          break;
        }

        for (const call of result.toolCalls) {
          if (signal.aborted) break;
          await this.executeToolCall(call);
        }
      }
      deps.emit(signal.aborted ? { type: 'aborted' } : { type: 'done' });
    } catch (err) {
      if (signal.aborted) {
        deps.emit({ type: 'aborted' });
      } else {
        const msg = err instanceof Error ? err.message : String(err);
        deps.emit({ type: 'error', message: msg });
      }
    }
  }

  private async executeToolCall(call: ToolCall): Promise<void> {
    const { deps } = this;
    const itemId = randomUUID();
    deps.emit({ type: 'tool-start', itemId, name: call.name, args: call.args });

    const pushResult = (content: string): void => {
      this.messages.push({ role: 'tool', toolCallId: call.id, name: call.name, content });
    };

    if (!deps.tools.allowedIn(call.name, deps.permissionMode)) {
      deps.emit({ type: 'tool-end', itemId, status: 'rejected', summary: '只读模式，已拒绝写入/执行' });
      pushResult('Rejected: the session is in read-only mode. Do not retry mutating tools; report what you would change instead.');
      return;
    }

    const needsGate =
      deps.permissionMode === 'approve' &&
      deps.tools.isMutating(call.name) &&
      !deps.tools.isMcpTool(call.name);

    if (needsGate) {
      const approved = await deps.requestApproval(call.name, call.args, previewOf(call));
      if (!approved) {
        deps.emit({ type: 'tool-end', itemId, status: 'rejected', summary: '用户拒绝了此操作' });
        pushResult('The user rejected this action. Ask what to do differently instead of retrying it.');
        return;
      }
    }

    const result = await deps.tools.execute(call.name, call.args);
    deps.emit({
      type: 'tool-end',
      itemId,
      status: result.ok ? 'ok' : 'error',
      summary: result.summary,
      output: result.content.slice(0, 4000),
      images: result.images?.map((i) => i.data)
    });
    this.messages.push({
      role: 'tool',
      toolCallId: call.id,
      name: call.name,
      content: result.content,
      images: result.images
    });
  }

  private addUsage(u: Usage): void {
    this.totals.inputTokens += u.inputTokens;
    this.totals.outputTokens += u.outputTokens;
    this.totals.cacheReadTokens += u.cacheReadTokens;
    this.totals.cacheWriteTokens += u.cacheWriteTokens;
  }
}

function previewOf(call: ToolCall): string {
  if (call.name === 'run_command') return String(call.args.command ?? '');
  if (call.name === 'write_file') {
    const content = String(call.args.content ?? '');
    return `${call.args.path}\n---\n${content.slice(0, 1500)}${content.length > 1500 ? '\n…' : ''}`;
  }
  if (call.name === 'edit_file') {
    return `${call.args.path}\n--- 删除\n${String(call.args.old_string ?? '').slice(0, 700)}\n+++ 替换为\n${String(call.args.new_string ?? '').slice(0, 700)}`;
  }
  return JSON.stringify(call.args, null, 2).slice(0, 1500);
}
