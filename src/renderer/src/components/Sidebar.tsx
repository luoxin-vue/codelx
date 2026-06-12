import type { SessionMeta } from '@shared/types';
import { TASK_TYPE_LABELS } from '@shared/types';

interface Props {
  sessions: SessionMeta[];
  activeId: string | null;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
  onNew: () => void;
  onSettings: () => void;
}

export default function Sidebar({
  sessions,
  activeId,
  onOpen,
  onDelete,
  onNew,
  onSettings
}: Props): JSX.Element {
  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <div className="logo">
          <span className="logo-mark">◈</span> Codelx
        </div>
        <button className="btn btn-primary btn-block" onClick={onNew}>
          ＋ 新建任务
        </button>
      </div>

      <div className="session-list">
        {sessions.length === 0 && <div className="empty-hint">还没有会话</div>}
        {sessions.map((s) => (
          <div
            key={s.id}
            className={`session-item ${s.id === activeId ? 'active' : ''}`}
            onClick={() => onOpen(s.id)}
          >
            <div className="session-title" title={s.title}>
              {s.title}
            </div>
            <div className="session-meta">
              <span className="chip">{TASK_TYPE_LABELS[s.taskType].zh}</span>
              <span className="session-ws" title={s.workspace}>
                {basename(s.workspace)}
              </span>
              <button
                className="icon-btn session-del"
                title="删除会话"
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete(s.id);
                }}
              >
                ✕
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="sidebar-footer">
        <button className="btn btn-ghost btn-block" onClick={onSettings}>
          ⚙ 设置
        </button>
      </div>
    </aside>
  );
}

function basename(p: string): string {
  const parts = p.replace(/[\\/]+$/, '').split(/[\\/]/);
  return parts[parts.length - 1] || p;
}
