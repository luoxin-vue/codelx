/** Shared types across main / preload / renderer. */

export type Protocol = 'auto' | 'anthropic' | 'openai';

export interface ProviderConfig {
  id: string;
  name: string;
  /** 'auto' probes the endpoint and picks anthropic / openai-compatible. */
  protocol: Protocol;
  /** e.g. https://api.openai.com/v1 | https://api.anthropic.com | http://localhost:11434/v1 */
  baseUrl: string;
  apiKey: string;
  model: string;
  /** Cached model list from the last successful probe. */
  models?: string[];
  /** Resolved protocol after auto-detection. */
  resolvedProtocol?: Exclude<Protocol, 'auto'>;
}

export type PermissionMode = 'readonly' | 'approve' | 'auto';

/** A user-added MCP server, launched over stdio. */
export interface McpServerConfig {
  id: string;
  name: string;
  /** Full command line, e.g. `npx -y @modelcontextprotocol/server-filesystem D:\proj` */
  command: string;
  enabled: boolean;
}

/** A user-defined skill playbook, selectable like the built-in task types. */
export interface SkillConfig {
  id: string;
  name: string;
  icon: string;
  description: string;
  /** Markdown appended to the system prompt when the skill is active. */
  content: string;
}

export interface Settings {
  providers: ProviderConfig[];
  activeProviderId: string;
  permissionMode: PermissionMode;
  /** Launch chrome-devtools-mcp and expose browser tools to the agent. */
  browserEnabled: boolean;
  mcpServers: McpServerConfig[];
  skills: SkillConfig[];
  maxTurns: number;
  maxOutputTokens: number;
  /** Rough context budget (tokens). Compaction triggers above ~70% of this. */
  contextLimit: number;
  language: 'zh' | 'en';
}

export const DEFAULT_SETTINGS: Settings = {
  providers: [],
  activeProviderId: '',
  permissionMode: 'approve',
  browserEnabled: false,
  mcpServers: [],
  skills: [],
  maxTurns: 40,
  maxOutputTokens: 8192,
  contextLimit: 128000,
  language: 'zh'
};

export type TaskType = 'feature' | 'bugfix' | 'ui' | 'perf' | 'general';

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export const EMPTY_USAGE: Usage = {
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0
};

export interface SessionMeta {
  id: string;
  title: string;
  workspace: string;
  taskType: TaskType;
  /** When set, this custom skill's content replaces the built-in playbook. */
  customSkillId?: string;
  createdAt: number;
  updatedAt: number;
  usage: Usage;
}

/** Items rendered in the chat transcript (persisted per session). */
export type DisplayItem =
  | { kind: 'user'; id: string; text: string }
  | { kind: 'assistant'; id: string; text: string; reasoning?: string }
  | {
      kind: 'tool';
      id: string;
      name: string;
      args: Record<string, unknown>;
      status: 'running' | 'ok' | 'error' | 'rejected';
      summary?: string;
      output?: string;
      images?: string[]; // base64 png
    }
  | { kind: 'note'; id: string; text: string };

export interface SessionData extends SessionMeta {
  display: DisplayItem[];
}

export interface ApprovalRequest {
  requestId: string;
  sessionId: string;
  toolName: string;
  args: Record<string, unknown>;
  preview: string;
}

/** Streamed from main to renderer during an agent run. */
export type ChatEvent =
  | { type: 'run-start' }
  | { type: 'assistant-start'; itemId: string }
  | { type: 'text-delta'; itemId: string; text: string }
  | { type: 'reasoning-delta'; itemId: string; text: string }
  | { type: 'assistant-end'; itemId: string }
  | { type: 'tool-start'; itemId: string; name: string; args: Record<string, unknown> }
  | {
      type: 'tool-end';
      itemId: string;
      status: 'ok' | 'error' | 'rejected';
      summary: string;
      output?: string;
      images?: string[];
    }
  | { type: 'approval-request'; request: ApprovalRequest }
  | { type: 'approval-resolved'; requestId: string }
  | { type: 'note'; itemId: string; text: string }
  | { type: 'usage'; usage: Usage; lastTurn: Usage }
  | { type: 'done' }
  | { type: 'aborted' }
  | { type: 'error'; message: string };

export interface ChatEventEnvelope {
  sessionId: string;
  event: ChatEvent;
}

export interface ProbeResult {
  ok: boolean;
  protocol?: 'anthropic' | 'openai';
  models?: string[];
  error?: string;
}

export const TASK_TYPE_LABELS: Record<TaskType, { zh: string; en: string }> = {
  general: { zh: '通用', en: 'General' },
  feature: { zh: '开发需求', en: 'Feature' },
  bugfix: { zh: '修复 Bug', en: 'Bug fix' },
  ui: { zh: 'UI 样式', en: 'UI styling' },
  perf: { zh: '性能优化', en: 'Performance' }
};
