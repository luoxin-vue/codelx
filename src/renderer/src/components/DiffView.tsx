import { diffLines } from 'diff';

interface Props {
  oldText: string;
  newText: string;
}

type Row = { type: 'add' | 'del' | 'ctx' | 'skip'; text: string };

const CONTEXT_LINES = 3;

/** Line diff with long unchanged runs collapsed, git-style. */
export default function DiffView({ oldText, newText }: Props): JSX.Element {
  const rows = buildRows(oldText, newText);
  const added = rows.filter((r) => r.type === 'add').length;
  const removed = rows.filter((r) => r.type === 'del').length;

  return (
    <div className="diffview">
      <div className="diff-stat">
        <span className="diff-stat-add">+{added}</span>
        <span className="diff-stat-del">−{removed}</span>
      </div>
      <pre className="diff-body">
        {rows.map((row, i) =>
          row.type === 'skip' ? (
            <div key={i} className="diff-line diff-skip">
              {row.text}
            </div>
          ) : (
            <div key={i} className={`diff-line diff-${row.type}`}>
              <span className="diff-sign">
                {row.type === 'add' ? '+' : row.type === 'del' ? '-' : ' '}
              </span>
              {row.text}
            </div>
          )
        )}
      </pre>
    </div>
  );
}

function buildRows(oldText: string, newText: string): Row[] {
  const parts = diffLines(oldText, newText);
  const rows: Row[] = [];
  parts.forEach((part, idx) => {
    const lines = part.value.replace(/\n$/, '').split('\n');
    const type: Row['type'] = part.added ? 'add' : part.removed ? 'del' : 'ctx';
    if (type === 'ctx' && lines.length > CONTEXT_LINES * 2 + 2) {
      const isFirst = idx === 0;
      const isLast = idx === parts.length - 1;
      const head = isFirst ? [] : lines.slice(0, CONTEXT_LINES);
      const tail = isLast ? [] : lines.slice(-CONTEXT_LINES);
      const hidden = lines.length - head.length - tail.length;
      head.forEach((text) => rows.push({ type, text }));
      rows.push({ type: 'skip', text: `⋯ ${hidden} 行未变更 ⋯` });
      tail.forEach((text) => rows.push({ type, text }));
    } else {
      lines.forEach((text) => rows.push({ type, text }));
    }
  });
  return rows;
}
