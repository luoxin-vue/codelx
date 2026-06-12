import Anthropic from '@anthropic-ai/sdk';
import type {
  AgentMessage,
  ChatRequest,
  CompletionResult,
  LLMProvider,
  StopReason,
  ToolCall
} from '../types';
import type { ProviderConfig } from '@shared/types';

/**
 * Anthropic Messages API provider with aggressive prompt caching:
 * cache breakpoints on the tool list, the system prompt and the last
 * message. Because the loop only ever appends messages, every turn after
 * the first reads the whole prefix from cache (90% input-cost discount).
 */
export class AnthropicProvider implements LLMProvider {
  readonly model: string;
  private client: Anthropic;

  constructor(cfg: ProviderConfig) {
    this.model = cfg.model;
    this.client = new Anthropic({
      apiKey: cfg.apiKey || 'none',
      baseURL: normalizeAnthropicBaseUrl(cfg.baseUrl)
    });
  }

  async chat(req: ChatRequest): Promise<CompletionResult> {
    const tools = req.tools.map((t, i) => ({
      name: t.name,
      description: t.description,
      input_schema: t.parameters as Anthropic.Tool.InputSchema,
      // Cache breakpoint after the (stable) tool list.
      ...(i === req.tools.length - 1 ? { cache_control: { type: 'ephemeral' as const } } : {})
    }));

    const messages = toAnthropicMessages(req.messages);
    markLastMessageCacheable(messages);

    const stream = this.client.messages.stream(
      {
        model: this.model,
        max_tokens: req.maxOutputTokens,
        system: [
          {
            type: 'text',
            text: req.system,
            cache_control: { type: 'ephemeral' }
          }
        ],
        tools: tools as Anthropic.ToolUnion[],
        messages
      },
      { signal: req.signal }
    );

    stream.on('text', (delta) => req.handlers.onText(delta));

    const final = await stream.finalMessage();

    let text = '';
    const toolCalls: ToolCall[] = [];
    for (const block of final.content) {
      if (block.type === 'text') {
        text += block.text;
      } else if (block.type === 'tool_use') {
        toolCalls.push({
          id: block.id,
          name: block.name,
          args: (block.input ?? {}) as Record<string, unknown>
        });
      }
    }

    const stopReason: StopReason =
      final.stop_reason === 'tool_use'
        ? 'tool_use'
        : final.stop_reason === 'max_tokens'
          ? 'max_tokens'
          : final.stop_reason === 'end_turn' || final.stop_reason === 'stop_sequence'
            ? 'end'
            : 'unknown';

    return {
      text,
      reasoning: '',
      toolCalls,
      stopReason,
      usage: {
        inputTokens: final.usage.input_tokens,
        outputTokens: final.usage.output_tokens,
        cacheReadTokens: final.usage.cache_read_input_tokens ?? 0,
        cacheWriteTokens: final.usage.cache_creation_input_tokens ?? 0
      }
    };
  }
}

/** The SDK appends /v1/messages itself — strip a trailing /v1 the user may have typed. */
export function normalizeAnthropicBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '').replace(/\/v1$/, '') || 'https://api.anthropic.com';
}

function toAnthropicMessages(messages: AgentMessage[]): Anthropic.MessageParam[] {
  const out: Anthropic.MessageParam[] = [];
  for (const m of messages) {
    if (m.role === 'user') {
      out.push({ role: 'user', content: [{ type: 'text', text: m.content }] });
    } else if (m.role === 'assistant') {
      const blocks: Anthropic.ContentBlockParam[] = [];
      if (m.content) blocks.push({ type: 'text', text: m.content });
      for (const tc of m.toolCalls ?? []) {
        blocks.push({ type: 'tool_use', id: tc.id, name: tc.name, input: tc.args });
      }
      if (blocks.length > 0) out.push({ role: 'assistant', content: blocks });
    } else {
      // tool results live in user-role messages; merge consecutive ones.
      const resultContent: Anthropic.ToolResultBlockParam['content'] = [
        { type: 'text', text: m.content || '(no output)' }
      ];
      for (const img of m.images ?? []) {
        resultContent.push({
          type: 'image',
          source: {
            type: 'base64',
            media_type: img.mimeType as 'image/png',
            data: img.data
          }
        });
      }
      const block: Anthropic.ToolResultBlockParam = {
        type: 'tool_result',
        tool_use_id: m.toolCallId,
        content: resultContent
      };
      const prev = out[out.length - 1];
      if (prev && prev.role === 'user' && Array.isArray(prev.content)) {
        const blocks = prev.content as Anthropic.ContentBlockParam[];
        if (blocks.some((b) => b.type === 'tool_result')) {
          blocks.push(block);
          continue;
        }
      }
      out.push({ role: 'user', content: [block] });
    }
  }
  return out;
}

/** Move the rolling cache breakpoint to the end of the conversation. */
function markLastMessageCacheable(messages: Anthropic.MessageParam[]): void {
  const last = messages[messages.length - 1];
  if (!last || !Array.isArray(last.content) || last.content.length === 0) return;
  const lastBlock = last.content[last.content.length - 1] as { cache_control?: unknown };
  lastBlock.cache_control = { type: 'ephemeral' };
}
