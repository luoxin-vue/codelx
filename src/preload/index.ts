import { contextBridge, ipcRenderer } from 'electron';
import type { CodelxApi } from '@shared/api';
import type {
  ChatEventEnvelope,
  ProbeResult,
  ProviderConfig,
  SessionData,
  SessionMeta,
  Settings,
  TaskType
} from '@shared/types';

const api = {
  getSettings: (): Promise<Settings> => ipcRenderer.invoke('settings:get'),
  saveSettings: (settings: Settings): Promise<void> =>
    ipcRenderer.invoke('settings:save', settings),
  probeProvider: (cfg: ProviderConfig): Promise<ProbeResult> =>
    ipcRenderer.invoke('providers:probe', cfg),
  chooseWorkspace: (): Promise<string | null> => ipcRenderer.invoke('workspace:choose'),
  openDataDir: (): Promise<void> => ipcRenderer.invoke('data:open'),

  listSessions: (): Promise<SessionMeta[]> => ipcRenderer.invoke('sessions:list'),
  createSession: (
    workspace: string,
    taskType: TaskType,
    customSkillId?: string
  ): Promise<SessionData> => ipcRenderer.invoke('sessions:create', workspace, taskType, customSkillId),
  getSession: (id: string): Promise<SessionData | null> => ipcRenderer.invoke('sessions:get', id),
  deleteSession: (id: string): Promise<void> => ipcRenderer.invoke('sessions:delete', id),

  send: (sessionId: string, text: string): Promise<void> =>
    ipcRenderer.invoke('chat:send', sessionId, text),
  abort: (sessionId: string): Promise<void> => ipcRenderer.invoke('chat:abort', sessionId),
  approve: (requestId: string, approved: boolean): Promise<void> =>
    ipcRenderer.invoke('chat:approve', requestId, approved),

  onChatEvent: (cb: (envelope: ChatEventEnvelope) => void): (() => void) => {
    const listener = (_e: Electron.IpcRendererEvent, envelope: ChatEventEnvelope): void =>
      cb(envelope);
    ipcRenderer.on('chat:event', listener);
    return () => ipcRenderer.removeListener('chat:event', listener);
  }
} satisfies CodelxApi;

contextBridge.exposeInMainWorld('codelx', api);
