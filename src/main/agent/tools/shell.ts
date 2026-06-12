import { spawn } from 'child_process';
import type { ToolDef, ToolResult } from '../types';

const MAX_OUTPUT_CHARS = 24_000;
const DEFAULT_TIMEOUT_MS = 120_000;

export const shellToolDefs: ToolDef[] = [
  {
    name: 'run_command',
    description:
      'Run a shell command in the workspace (PowerShell on Windows, bash elsewhere). Use for npm scripts, builds, tests, git. Never run watch/dev servers without a timeout — they block.',
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string' },
        timeout_ms: { type: 'number', description: `Default ${DEFAULT_TIMEOUT_MS}` }
      },
      required: ['command']
    }
  }
];

export function runCommandTool(
  workspace: string,
  args: { command: string; timeout_ms?: number }
): Promise<ToolResult> {
  return new Promise((resolve) => {
    const isWin = process.platform === 'win32';
    const child = isWin
      ? spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', args.command], {
          cwd: workspace,
          windowsHide: true
        })
      : spawn('bash', ['-lc', args.command], { cwd: workspace });

    let out = '';
    let killed = false;
    const append = (chunk: Buffer): void => {
      if (out.length < MAX_OUTPUT_CHARS * 2) out += chunk.toString('utf8');
    };
    child.stdout.on('data', append);
    child.stderr.on('data', append);

    const timeout = Math.min(args.timeout_ms ?? DEFAULT_TIMEOUT_MS, 600_000);
    const timer = setTimeout(() => {
      killed = true;
      child.kill('SIGTERM');
      setTimeout(() => child.kill('SIGKILL'), 2000).unref();
    }, timeout);

    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ ok: false, content: `Failed to start: ${err.message}`, summary: 'command failed to start' });
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      let content = out.trim();
      if (content.length > MAX_OUTPUT_CHARS) {
        content =
          content.slice(0, MAX_OUTPUT_CHARS / 2) +
          '\n…(output truncated)…\n' +
          content.slice(-MAX_OUTPUT_CHARS / 2);
      }
      if (killed) {
        resolve({
          ok: false,
          content: `Command timed out after ${timeout}ms.\n${content}`,
          summary: `$ ${truncate(args.command)} — timeout`
        });
      } else {
        resolve({
          ok: code === 0,
          content: `exit code: ${code}\n${content || '(no output)'}`,
          summary: `$ ${truncate(args.command)} — exit ${code}`
        });
      }
    });
  });
}

function truncate(cmd: string): string {
  return cmd.length > 60 ? cmd.slice(0, 57) + '…' : cmd;
}
