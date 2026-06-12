import { useCallback, useEffect, useState } from 'react';
import type {
  ApprovalRequest,
  SessionData,
  SessionMeta,
  Settings,
  TaskType,
  Usage
} from '@shared/types';
import { applyEventToDisplay } from '@shared/display';
import Sidebar from './components/Sidebar';
import ChatView from './components/ChatView';
import HomeView from './components/HomeView';
import SettingsModal from './components/SettingsModal';

export default function App(): JSX.Element {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [sessions, setSessions] = useState<SessionMeta[]>([]);
  const [active, setActive] = useState<SessionData | null>(null);
  const [running, setRunning] = useState(false);
  const [approval, setApproval] = useState<ApprovalRequest | null>(null);
  const [runUsage, setRunUsage] = useState<Usage | null>(null);
  const [showSettings, setShowSettings] = useState(false);

  const refreshSessions = useCallback(async () => {
    setSessions(await window.codelx.listSessions());
  }, []);

  useEffect(() => {
    void window.codelx.getSettings().then(setSettings);
    void refreshSessions();
  }, [refreshSessions]);

  useEffect(() => {
    return window.codelx.onChatEvent(({ sessionId, event }) => {
      setActive((prev) =>
        prev && prev.id === sessionId
          ? { ...prev, display: applyEventToDisplay(prev.display, event) }
          : prev
      );
      switch (event.type) {
        case 'run-start':
          setRunning(true);
          setRunUsage(null);
          break;
        case 'usage':
          setRunUsage(event.usage);
          break;
        case 'approval-request':
          setApproval(event.request);
          break;
        case 'done':
        case 'aborted':
        case 'error':
          setRunning(false);
          setApproval(null);
          void refreshSessions();
          break;
        default:
          break;
      }
    });
  }, [refreshSessions]);

  const openSession = useCallback(async (id: string) => {
    const session = await window.codelx.getSession(id);
    if (session) {
      setActive(session);
      setRunUsage(null);
    }
  }, []);

  const createSession = useCallback(
    async (workspace: string, taskType: TaskType, customSkillId?: string) => {
      const session = await window.codelx.createSession(workspace, taskType, customSkillId);
      setActive(session);
      setRunUsage(null);
      await refreshSessions();
    },
    [refreshSessions]
  );

  const deleteSession = useCallback(
    async (id: string) => {
      await window.codelx.deleteSession(id);
      setActive((prev) => (prev?.id === id ? null : prev));
      await refreshSessions();
    },
    [refreshSessions]
  );

  const send = useCallback(
    async (text: string) => {
      if (!active || running) return;
      setActive((prev) =>
        prev
          ? {
              ...prev,
              display: [
                ...prev.display,
                { kind: 'user', id: `u-${Date.now()}`, text }
              ]
            }
          : prev
      );
      setRunning(true);
      try {
        await window.codelx.send(active.id, text);
      } catch (err) {
        setRunning(false);
        setActive((prev) =>
          prev
            ? {
                ...prev,
                display: [
                  ...prev.display,
                  {
                    kind: 'note',
                    id: `e-${Date.now()}`,
                    text: `发送失败：${err instanceof Error ? err.message : String(err)}`
                  }
                ]
              }
            : prev
        );
      }
    },
    [active, running]
  );

  const respondApproval = useCallback((requestId: string, ok: boolean) => {
    void window.codelx.approve(requestId, ok);
    setApproval(null);
  }, []);

  const hasProvider = Boolean(
    settings && settings.providers.some((p) => p.id === settings.activeProviderId && p.model)
  );

  return (
    <div className="app">
      <Sidebar
        sessions={sessions}
        activeId={active?.id ?? null}
        onOpen={openSession}
        onDelete={deleteSession}
        onNew={() => setActive(null)}
        onSettings={() => setShowSettings(true)}
      />
      <main className="main">
        {active ? (
          <ChatView
            session={active}
            running={running}
            approval={approval}
            runUsage={runUsage}
            hasProvider={hasProvider}
            onSend={send}
            onAbort={() => void window.codelx.abort(active.id)}
            onApprove={respondApproval}
            onOpenSettings={() => setShowSettings(true)}
          />
        ) : (
          <HomeView
            hasProvider={hasProvider}
            customSkills={settings?.skills ?? []}
            onCreate={createSession}
            onOpenSettings={() => setShowSettings(true)}
          />
        )}
      </main>
      {showSettings && settings && (
        <SettingsModal
          settings={settings}
          onClose={() => setShowSettings(false)}
          onSave={async (next) => {
            setSettings(next);
            await window.codelx.saveSettings(next);
          }}
        />
      )}
    </div>
  );
}
