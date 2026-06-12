import { promises as fs } from 'fs';
import * as path from 'path';
import fg from 'fast-glob';
import type { ToolDef, ToolResult } from '../types';

const IGNORE = ['**/node_modules/**', '**/.git/**', '**/dist/**', '**/out/**', '**/build/**', '**/.next/**', '**/coverage/**'];
const MAX_MATCHES = 200;
const MAX_FILE_BYTES = 1_000_000;

export const searchToolDefs: ToolDef[] = [
  {
    name: 'glob_files',
    description:
      'Find files by glob pattern, e.g. "src/**/*.tsx" or "**/*.css". Returns relative paths.',
    parameters: {
      type: 'object',
      properties: {
        pattern: { type: 'string' }
      },
      required: ['pattern']
    }
  },
  {
    name: 'search_text',
    description:
      'Regex search across workspace files. Returns "file:line: text" matches. Scope with the glob parameter, e.g. "src/**/*.ts".',
    parameters: {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: 'JavaScript regular expression' },
        glob: { type: 'string', description: 'Limit to files matching this glob (optional)' },
        case_sensitive: { type: 'boolean' }
      },
      required: ['pattern']
    }
  }
];

export async function globFilesTool(
  workspace: string,
  args: { pattern: string }
): Promise<ToolResult> {
  const files = await fg(args.pattern, {
    cwd: workspace,
    ignore: IGNORE,
    dot: false,
    onlyFiles: true,
    suppressErrors: true
  });
  const shown = files.slice(0, MAX_MATCHES);
  const more = files.length > shown.length ? `\n…(${files.length - shown.length} more)` : '';
  return {
    ok: true,
    content: shown.join('\n') + more || 'No files matched.',
    summary: `glob ${args.pattern} → ${files.length} files`
  };
}

export async function searchTextTool(
  workspace: string,
  args: { pattern: string; glob?: string; case_sensitive?: boolean }
): Promise<ToolResult> {
  let regex: RegExp;
  try {
    regex = new RegExp(args.pattern, args.case_sensitive ? '' : 'i');
  } catch (err) {
    return {
      ok: false,
      content: `Invalid regex: ${err instanceof Error ? err.message : String(err)}`,
      summary: 'search failed: bad regex'
    };
  }

  const files = await fg(args.glob ?? '**/*', {
    cwd: workspace,
    ignore: IGNORE,
    dot: false,
    onlyFiles: true,
    suppressErrors: true,
    stats: true
  });

  const matches: string[] = [];
  for (const entry of files) {
    if (matches.length >= MAX_MATCHES) break;
    if ((entry.stats?.size ?? 0) > MAX_FILE_BYTES) continue;
    if (isBinaryPath(entry.path)) continue;
    let content: string;
    try {
      content = await fs.readFile(path.join(workspace, entry.path), 'utf8');
    } catch {
      continue;
    }
    if (content.includes('\0')) continue;
    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length && matches.length < MAX_MATCHES; i++) {
      if (regex.test(lines[i])) {
        matches.push(`${entry.path}:${i + 1}: ${lines[i].trim().slice(0, 250)}`);
      }
    }
  }

  return {
    ok: true,
    content: matches.join('\n') || 'No matches.',
    summary: `search /${args.pattern}/ → ${matches.length} matches`
  };
}

const BINARY_EXT = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.woff', '.woff2', '.ttf', '.otf',
  '.eot', '.mp4', '.mp3', '.zip', '.gz', '.pdf', '.exe', '.dll', '.node', '.wasm'
]);

function isBinaryPath(p: string): boolean {
  return BINARY_EXT.has(path.extname(p).toLowerCase());
}
