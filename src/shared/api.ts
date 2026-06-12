import type {
  ChatEventEnvelope,
  ProbeResult,
  ProviderConfig,
  SessionData,
  SessionMeta,
  Settings,
  TaskType
} from './types';

/** The preload bridge surface, shared so renderer code gets full typing. */
export interface CodelxApi {
  getSettings(): Promise<Settings>;
  saveSettings(settings: Settings): Promise<void>;
  probeProvider(cfg: ProviderConfig): Promise<ProbeResult>;
  chooseWorkspace(): Promise<string | null>;
  /** Open the local data directory (settings / sessions / logs) in the file manager. */
  openDataDir(): Promise<void>;

  listSessions(): Promise<SessionMeta[]>;
  createSession(
    workspace: string,
    taskType: TaskType,
    customSkillId?: string
  ): Promise<SessionData>;
  getSession(id: string): Promise<SessionData | null>;
  deleteSession(id: string): Promise<void>;

  send(sessionId: string, text: string): Promise<void>;
  abort(sessionId: string): Promise<void>;
  approve(requestId: string, approved: boolean): Promise<void>;

  onChatEvent(cb: (envelope: ChatEventEnvelope) => void): () => void;
}
