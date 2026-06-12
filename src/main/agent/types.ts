import type { Usage } from '@shared/types';

/** Provider-neutral conversation message. */
export type AgentMessage =
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string; toolCalls?: ToolCall[] }
  | { role: 'tool'; toolCallId: string; name: string; content: string; images?: ToolImage[] };

export interface ToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface ToolImage {
  /** base64 without data: prefix */
  data: string;
  mimeType: string;
}

export interface ToolDef {
  name: string;
  description: string;
  /** JSON Schema for the arguments object. */
  parameters: Record<string, unknown>;
}

export interface ToolResult {
  ok: boolean;
  /** Text fed back to the model. Keep it tight — it costs tokens. */
  content: string;
  /** One-line human summary for the UI. */
  summary: string;
  images?: ToolImage[];
}

export interface StreamHandlers {
  onText(delta: string): void;
  onReasoning(delta: string): void;
}

export type StopReason = 'end' | 'tool_use' | 'max_tokens' | 'unknown';

export interface CompletionResult {
  text: string;
  reasoning: string;
  toolCalls: ToolCall[];
  usage: Usage;
  stopReason: StopReason;
}

export interface ChatRequest {
  system: string;
  messages: AgentMessage[];
  tools: ToolDef[];
  maxOutputTokens: number;
  signal: AbortSignal;
  handlers: StreamHandlers;
}

export interface LLMProvider {
  readonly model: string;
  chat(req: ChatRequest): Promise<CompletionResult>;
}

/** ~chars per token heuristic for budget estimates (mixed zh/en/code). */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3.2);
}

export function estimateMessagesTokens(messages: AgentMessage[]): number {
  let total = 0;
  for (const m of messages) {
    total += estimateTokens(m.content);
    if (m.role === 'assistant' && m.toolCalls) {
      total += estimateTokens(JSON.stringify(m.toolCalls));
    }
  }
  return total;
}
