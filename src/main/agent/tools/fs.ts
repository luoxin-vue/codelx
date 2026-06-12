import { promises as fs } from 'fs';
import * as path from 'path';
import type { ToolDef, ToolResult } from '../types';

const MAX_READ_CHARS = 60_000;

/** Resolve a user/model supplied path and refuse anything outside the workspace. */
export function resolveInWorkspace(workspace: string, p: string): string {
  const abs = path.resolve(workspace, p);
  const rel = path.relative(workspace, abs);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Path escapes the workspace: ${p}`);
  }
  return abs;
}

export const fsToolDefs: ToolDef[] = [
  {
    name: 'read_file',
    description:
      'Read a text file in the workspace. Returns content with line numbers. Use offset/limit for large files.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Path relative to the workspace root' },
        offset: { type: 'number', description: '1-based start line (optional)' },
        limit: { type: 'number', description: 'Max lines to read (optional)' }
      },
      required: ['path']
    }
  },
  {
    name: 'write_file',
    description: 'Create or overwrite a file in the workspace with the given content.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        content: { type: 'string' }
      },
      required: ['path', 'content']
    }
  },
  {
    name: 'edit_file',
    description:
      'Exact string replacement in a file. old_string must appear exactly once unless replace_all is true. Include enough surrounding lines to make it unique.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        old_string: { type: 'string' },
        new_string: { type: 'string' },
        replace_all: { type: 'boolean' }
      },
      required: ['path', 'old_string', 'new_string']
    }
  },
  {
    name: 'list_dir',
    description: 'List files and directories at a path (non-recursive).',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relative path, defaults to workspace root' }
      }
    }
  }
];

export async function readFileTool(
  workspace: string,
  args: { path: string; offset?: number; limit?: number }
): Promise<ToolResult> {
  const abs = resolveInWorkspace(workspace, args.path);
  const raw = await fs.readFile(abs, 'utf8');
  const lines = raw.split(/\r?\n/);
  const start = Math.max(1, args.offset ?? 1);
  const limit = args.limit ?? 2000;
  const slice = lines.slice(start - 1, start - 1 + limit);

  let body = slice.map((l, i) => `${start + i}→${l}`).join('\n');
  let truncated = '';
  if (body.length > MAX_READ_CHARS) {
    body = body.slice(0, MAX_READ_CHARS);
    truncated = '\n…(truncated — use offset/limit to read more)';
  } else if (start - 1 + limit < lines.length) {
    truncated = `\n…(${lines.length - (start - 1 + limit)} more lines — use offset to continue)`;
  }
  return {
    ok: true,
    content: body + truncated,
    summary: `read ${args.path} (${slice.length} lines)`
  };
}

export async function writeFileTool(
  workspace: string,
  args: { path: string; content: string }
): Promise<ToolResult> {
  const abs = resolveInWorkspace(workspace, args.path);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, args.content, 'utf8');
  const lineCount = args.content.split('\n').length;
  return {
    ok: true,
    content: `Wrote ${args.path} (${lineCount} lines).`,
    summary: `write ${args.path} (${lineCount} lines)`
  };
}

export async function editFileTool(
  workspace: string,
  args: { path: string; old_string: string; new_string: string; replace_all?: boolean }
): Promise<ToolResult> {
  const abs = resolveInWorkspace(workspace, args.path);
  const raw = await fs.readFile(abs, 'utf8');
  const count = countOccurrences(raw, args.old_string);
  if (count === 0) {
    return {
      ok: false,
      content: `old_string not found in ${args.path}. Re-read the file — whitespace must match exactly.`,
      summary: `edit ${args.path} failed: no match`
    };
  }
  if (count > 1 && !args.replace_all) {
    return {
      ok: false,
      content: `old_string appears ${count} times in ${args.path}. Add surrounding context to make it unique, or set replace_all.`,
      summary: `edit ${args.path} failed: ${count} matches`
    };
  }
  const next = args.replace_all
    ? raw.split(args.old_string).join(args.new_string)
    : raw.replace(args.old_string, () => args.new_string);
  await fs.writeFile(abs, next, 'utf8');
  return {
    ok: true,
    content: `Edited ${args.path} (${args.replace_all ? count : 1} replacement(s)).`,
    summary: `edit ${args.path}`
  };
}

export async function listDirTool(
  workspace: string,
  args: { path?: string }
): Promise<ToolResult> {
  const abs = resolveInWorkspace(workspace, args.path ?? '.');
  const entries = await fs.readdir(abs, { withFileTypes: true });
  const lines = entries
    .filter((e) => !['node_modules', '.git'].includes(e.name))
    .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))
    .map((e) => (e.isDirectory() ? `${e.name}/` : e.name));
  return {
    ok: true,
    content: lines.join('\n') || '(empty)',
    summary: `list ${args.path ?? '.'} (${lines.length} entries)`
  };
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let idx = 0;
  while ((idx = haystack.indexOf(needle, idx)) !== -1) {
    count++;
    idx += needle.length;
  }
  return count;
}
