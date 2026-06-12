import OpenAI from 'openai';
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
 * OpenAI-compatible Chat Completions provider. Covers OpenAI, DeepSeek,
 * Moonshot/Kimi, vLLM, Ollama (/v1), LM Studio and most local servers.
 *
 * Caching note: these backends do automatic prefix caching (OpenAI ≥1024
 * tokens, DeepSeek context caching, vLLM APC). The loop keeps the prompt
 * prefix byte-stable across turns so those caches hit; we surface
 * `prompt_tokens_details.cached_tokens` when reported.
 */
export class OpenAICompatProvider implements LLMProvider {
  readonly model: string;
  private client: OpenAI;

  constructor(cfg: ProviderConfig) {
    this.model = cfg.model;
    this.client = new OpenAI({
      apiKey: cfg.apiKey || 'none',
      baseURL: normalizeOpenAIBaseUrl(cfg.baseUrl)
    });
  }

  async chat(req: ChatRequest): Promise<CompletionResult> {
    const messages = toOpenAIMessages(req.system, req.messages);
    const tools: OpenAI.ChatCompletionTool[] = req.tools.map((t) => ({
      type: 'function',
      function: { name: t.name, description: t.description, parameters: t.parameters }
    }));

    const params: OpenAI.ChatCompletionCreateParamsStreaming = {
      model: this.model,
      messages,
      stream: true,
      max_tokens: req.maxOutputTokens,
      stream_options: { include_usage: true },
      ...(tools.length > 0 ? { tools } : {})
    };

    let stream: AsyncIterable<OpenAI.ChatCompletionChunk>;
    try {
      stream = await this.client.chat.completions.create(params, { signal: req.signal });
    } catch (err) {
      // Some local servers reject stream_options — retry once without it.
      if (err instanceof Error && /stream_options/i.test(err.message)) {
        delete (params as unknown as Record<string, unknown>).stream_options;
        stream = await this.client.chat.completions.create(params, { signal: req.signal });
      } else {
        throw err;
      }
    }

    let text = '';
    let reasoning = '';
    let finishReason: string | null = null;
    let usage: OpenAI.CompletionUsage | undefined;
    const toolAcc = new Map<number, { id: string; name: string; args: string }>();

    for await (const chunk of stream) {
      if (chunk.usage) usage = chunk.usage;
      const choice = chunk.choices?.[0];
      if (!choice) continue;
      if (choice.finish_reason) finishReason = choice.finish_reason;

      const delta = choice.delta as OpenAI.ChatCompletionChunk.Choice.Delta & {
        reasoning_content?: string;
      };
      if (delta?.reasoning_content) {
        reasoning += delta.reasoning_content;
        req.handlers.onReasoning(delta.reasoning_content);
      }
      if (delta?.content) {
        text += delta.content;
        req.handlers.onText(delta.content);
      }
      for (const tc of delta?.tool_calls ?? []) {
        const slot = toolAcc.get(tc.index) ?? { id: '', name: '', args: '' };
        if (tc.id) slot.id = tc.id;
        if (tc.function?.name) slot.name += tc.function.name;
        if (tc.function?.arguments) slot.args += tc.function.arguments;
        toolAcc.set(tc.index, slot);
      }
    }

    const toolCalls: ToolCall[] = [...toolAcc.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([i, t]) => ({
        id: t.id || `call_${i}`,
        name: t.name,
        args: safeParseArgs(t.args)
      }))
      .filter((t) => t.name);

    const stopReason: StopReason =
      toolCalls.length > 0 || finishReason === 'tool_calls'
        ? 'tool_use'
        : finishReason === 'length'
          ? 'max_tokens'
          : finishReason === 'stop'
            ? 'end'
            : 'unknown';

    const cached =
      (usage as { prompt_tokens_details?: { cached_tokens?: number } } | undefined)
        ?.prompt_tokens_details?.cached_tokens ?? 0;

    return {
      text,
      reasoning,
      toolCalls,
      stopReason,
      usage: {
        inputTokens: Math.max(0, (usage?.prompt_tokens ?? 0) - cached),
        outputTokens: usage?.completion_tokens ?? 0,
        cacheReadTokens: cached,
        cacheWriteTokens: 0
      }
    };
  }
}

export function normalizeOpenAIBaseUrl(baseUrl: string): string {
  const trimmed = baseUrl.replace(/\/+$/, '');
  if (!trimmed) return 'https://api.openai.com/v1';
  // Most OpenAI-compatible servers want a /v1 suffix; add it if missing.
  return /\/v\d+$/.test(trimmed) ? trimmed : `${trimmed}/v1`;
}

function toOpenAIMessages(
  system: string,
  messages: AgentMessage[]
): OpenAI.ChatCompletionMessageParam[] {
  const out: OpenAI.ChatCompletionMessageParam[] = [{ role: 'system', content: system }];
  for (const m of messages) {
    if (m.role === 'user') {
      out.push({ role: 'user', content: m.content });
    } else if (m.role === 'assistant') {
      const msg: OpenAI.ChatCompletionAssistantMessageParam = {
        role: 'assistant',
        content: m.content || null
      };
      if (m.toolCalls && m.toolCalls.length > 0) {
        msg.tool_calls = m.toolCalls.map((tc) => ({
          id: tc.id,
          type: 'function',
          function: { name: tc.name, arguments: JSON.stringify(tc.args) }
        }));
      }
      out.push(msg);
    } else {
      const imageNote =
        m.images && m.images.length > 0 ? `\n[${m.images.length} screenshot(s) captured]` : '';
      out.push({
        role: 'tool',
        tool_call_id: m.toolCallId,
        content: (m.content || '(no output)') + imageNote
      });
    }
  }
  return out;
}

function safeParseArgs(raw: string): Record<string, unknown> {
  if (!raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null ? parsed : {};
  } catch {
    return { _raw: raw };
  }
}
