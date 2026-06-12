import { useEffect, useRef, useState } from 'react';
import type { ApprovalRequest, SessionData, Usage } from '@shared/types';
import { TASK_TYPE_LABELS } from '@shared/types';
import MessageItem from './MessageItem';
import DiffView from './DiffView';

interface Props {
  session: SessionData;
  running: boolean;
  approval: ApprovalRequest | null;
  runUsage: Usage | null;
  hasProvider: boolean;
  onSend: (text: string) => void;
  onAbort: () => void;
  onApprove: (requestId: string, ok: boolean) => void;
  onOpenSettings: () => void;
}

export default function ChatView({
  session,
  running,
  approval,
  runUsage,
  hasProvider,
  onSend,
  onAbort,
  onApprove,
  onOpenSettings
}: Props): JSX.Element {
  const [draft, setDraft] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);

  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [session.display]);

  const handleScroll = (): void => {
    const el = scrollRef.current;
    if (el) stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  const submit = (): void => {
    const text = draft.trim();
    if (!text || running) return;
    setDraft('');
    onSend(text);
  };

  return (
    <div className="chat">
      <header className="chat-header">
        <span className="chip chip-accent">{TASK_TYPE_LABELS[session.taskType].zh}</span>
        <span className="chat-ws" title={session.workspace}>
          {session.workspace}
        </span>
        {runUsage && <UsageBadge usage={runUsage} />}
      </header>

      <div className="transcript" ref={scrollRef} onScroll={handleScroll}>
        {session.display.length === 0 && (
          <div className="transcript-empty">
            描述你的{TASK_TYPE_LABELS[session.taskType].zh}任务，例如：
            <ul>
              <li>「商品列表页加一个按价格排序的筛选器」</li>
              <li>「点击登录按钮控制台报 Cannot read properties of undefined」</li>
              <li>「把首页 hero 区在移动端的间距调小一点」</li>
              <li>「首屏加载太慢，帮我找原因并优化」</li>
            </ul>
          </div>
        )}
        {session.display.map((item) => (
          <MessageItem key={item.id} item={item} />
        ))}
        {running && !approval && <div className="thinking">思考中…</div>}
      </div>

      {approval && (
        <div className="approval">
          <div className="approval-title">
            ⚠ Agent 请求执行 <code>{approval.toolName}</code>
            {typeof approval.args.path === 'string' && (
              <span className="approval-path">{approval.args.path}</span>
            )}
          </div>
          <ApprovalPreview approval={approval} />
          <div className="approval-actions">
            <button className="btn btn-primary" onClick={() => onApprove(approval.requestId, true)}>
              允许
            </button>
            <button className="btn btn-ghost" onClick={() => onApprove(approval.requestId, false)}>
              拒绝
            </button>
          </div>
        </div>
      )}

      <footer className="composer">
        {!hasProvider && (
          <div className="banner">
            还没有配置模型。
            <button className="link-btn" onClick={onOpenSettings}>
              去设置 →
            </button>
          </div>
        )}
        <div className="composer-box">
          <textarea
            className="composer-input"
            placeholder={running ? 'Agent 正在工作…' : '描述任务，Enter 发送，Shift+Enter 换行'}
            value={draft}
            disabled={running}
            rows={3}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
          />
          {running ? (
            <button className="btn btn-danger" onClick={onAbort}>
              停止
            </button>
          ) : (
            <button className="btn btn-primary" disabled={!draft.trim() || !hasProvider} onClick={submit}>
              发送
            </button>
          )}
        </div>
      </footer>
    </div>
  );
}

function ApprovalPreview({ approval }: { approval: ApprovalRequest }): JSX.Element {
  if (approval.toolName === 'edit_file') {
    return (
      <DiffView
        oldText={String(approval.args.old_string ?? '')}
        newText={String(approval.args.new_string ?? '')}
      />
    );
  }
  if (approval.toolName === 'write_file') {
    return <DiffView oldText="" newText={String(approval.args.content ?? '')} />;
  }
  return <pre className="approval-preview">{approval.preview}</pre>;
}

function UsageBadge({ usage }: { usage: Usage }): JSX.Element {
  const cachedPct = cacheHitRate(usage);
  return (
    <span className="usage-badge" title="本次运行 token 用量">
      ↑{fmt(usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens)} ↓
      {fmt(usage.outputTokens)} · 缓存命中 {cachedPct}%
    </span>
  );
}

function cacheHitRate(u: Usage): number {
  const totalInput = u.inputTokens + u.cacheReadTokens + u.cacheWriteTokens;
  return totalInput === 0 ? 0 : Math.round((u.cacheReadTokens / totalInput) * 100);
}

function fmt(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}
