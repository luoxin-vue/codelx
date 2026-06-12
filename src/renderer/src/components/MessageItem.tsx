import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { DisplayItem } from '@shared/types';
import DiffView from './DiffView';

export default function MessageItem({ item }: { item: DisplayItem }): JSX.Element {
  switch (item.kind) {
    case 'user':
      return (
        <div className="msg msg-user">
          <div className="msg-bubble">{item.text}</div>
        </div>
      );
    case 'assistant':
      return (
        <div className="msg msg-assistant">
          {item.reasoning && <ReasoningBlock text={item.reasoning} />}
          {item.text && (
            <div className="markdown">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{item.text}</ReactMarkdown>
            </div>
          )}
        </div>
      );
    case 'tool':
      return <ToolCard item={item} />;
    case 'note':
      return <div className="msg-note">{item.text}</div>;
  }
}

function ReasoningBlock({ text }: { text: string }): JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <div className="reasoning">
      <button className="reasoning-toggle" onClick={() => setOpen(!open)}>
        {open ? '▾' : '▸'} 思考过程
      </button>
      {open && <pre className="reasoning-body">{text}</pre>}
    </div>
  );
}

const STATUS_ICON: Record<string, string> = {
  running: '◌',
  ok: '✓',
  error: '✕',
  rejected: '⊘'
};

function ToolCard({ item }: { item: Extract<DisplayItem, { kind: 'tool' }> }): JSX.Element {
  const [open, setOpen] = useState(false);
  const argsPreview = formatArgs(item.name, item.args);
  return (
    <div className={`tool-card status-${item.status}`}>
      <button className="tool-head" onClick={() => setOpen(!open)}>
        <span className={`tool-status status-${item.status}`}>{STATUS_ICON[item.status]}</span>
        <span className="tool-name">{item.name}</span>
        <span className="tool-args" title={argsPreview}>
          {argsPreview}
        </span>
        {item.summary && <span className="tool-summary">{item.summary}</span>}
      </button>
      {open && (
        <div className="tool-body">
          {renderToolDetail(item)}
          {item.images?.map((img, i) => (
            <img key={i} className="tool-shot" src={`data:image/png;base64,${img}`} alt="screenshot" />
          ))}
        </div>
      )}
    </div>
  );
}

function renderToolDetail(item: Extract<DisplayItem, { kind: 'tool' }>): JSX.Element {
  if (item.name === 'edit_file') {
    return (
      <DiffView
        oldText={String(item.args.old_string ?? '')}
        newText={String(item.args.new_string ?? '')}
      />
    );
  }
  if (item.name === 'write_file') {
    return <DiffView oldText="" newText={String(item.args.content ?? '')} />;
  }
  return item.output ? <pre>{item.output}</pre> : <pre>{JSON.stringify(item.args, null, 2)}</pre>;
}

function formatArgs(name: string, args: Record<string, unknown>): string {
  const main =
    (args.path as string) ??
    (args.pattern as string) ??
    (args.command as string) ??
    (args.url as string) ??
    '';
  if (main) return String(main).slice(0, 80);
  const json = JSON.stringify(args);
  return json === '{}' ? '' : json.slice(0, 80);
}
