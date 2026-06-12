import { app } from 'electron';
import { createWriteStream, mkdirSync, type WriteStream } from 'fs';
import * as path from 'path';

/**
 * Local-only JSONL activity log under userData/logs/, one file per day.
 * Privacy by design: we log event metadata (tool names, summaries, error
 * messages, token counts) but never file contents, prompts or API keys.
 * Nothing here ever leaves the machine.
 */
let stream: WriteStream | null = null;
let streamDate = '';

export function logEvent(category: string, data: Record<string, unknown> = {}): void {
  try {
    const now = new Date();
    const day = now.toISOString().slice(0, 10);
    if (!stream || streamDate !== day) {
      stream?.end();
      const dir = path.join(app.getPath('userData'), 'logs');
      mkdirSync(dir, { recursive: true });
      stream = createWriteStream(path.join(dir, `codelx-${day}.log`), { flags: 'a' });
      streamDate = day;
    }
    stream.write(JSON.stringify({ ts: now.toISOString(), category, ...data }) + '\n');
  } catch {
    // logging must never break the app
  }
}

export function closeLogger(): void {
  stream?.end();
  stream = null;
}
