import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import type { ToolDef, ToolImage, ToolResult } from '../types';

const MAX_TEXT_CHARS = 20_000;

/** The built-in browser-control server (Google's official DevTools MCP). */
export const CHROME_DEVTOOLS_COMMAND = 'npx -y chrome-devtools-mcp@latest --isolated';

/**
 * Generic stdio MCP client. Wraps one server process and exposes its
 * tools to the agent loop. Used for the built-in Chrome DevTools server
 * and for any user-configured server from settings.
 */
export class McpClient {
  private client: Client | null = null;
  private tools: ToolDef[] = [];
  private names = new Set<string>();
  private starting: Promise<void> | null = null;

  constructor(
    readonly serverName: string,
    readonly commandLine: string
  ) {}

  get toolDefs(): ToolDef[] {
    return this.tools;
  }

  hasTool(name: string): boolean {
    return this.names.has(name);
  }

  /** Idempotent: concurrent callers share one startup. */
  start(): Promise<void> {
    if (!this.starting) {
      this.starting = this.doStart().catch((err) => {
        this.starting = null;
        throw err;
      });
    }
    return this.starting;
  }

  private async doStart(): Promise<void> {
    const argv = parseCommandLine(this.commandLine);
    if (argv.length === 0) throw new Error(`MCP "${this.serverName}": empty command`);

    const client = new Client({ name: 'codelx', version: '0.1.0' });
    // Route through cmd on Windows so .cmd shims (npx, uvx…) resolve.
    const isWin = process.platform === 'win32';
    const transport = new StdioClientTransport({
      command: isWin ? 'cmd' : argv[0],
      args: isWin ? ['/c', ...argv] : argv.slice(1),
      stderr: 'ignore'
    });
    await client.connect(transport);

    const { tools } = await client.listTools();
    this.tools = tools.map((t) => ({
      name: t.name,
      description: `[${this.serverName}] ${t.description ?? ''}`.trim(),
      parameters: (t.inputSchema as Record<string, unknown>) ?? { type: 'object', properties: {} }
    }));
    this.names = new Set(this.tools.map((t) => t.name));
    this.client = client;
  }

  async call(name: string, args: Record<string, unknown>): Promise<ToolResult> {
    if (!this.client) await this.start();
    const result = await this.client!.callTool({ name, arguments: args });

    let text = '';
    const images: ToolImage[] = [];
    for (const block of (result.content ?? []) as Array<Record<string, unknown>>) {
      if (block.type === 'text') {
        text += (block.text as string) + '\n';
      } else if (block.type === 'image') {
        images.push({ data: block.data as string, mimeType: (block.mimeType as string) || 'image/png' });
      }
    }
    if (text.length > MAX_TEXT_CHARS) {
      text = text.slice(0, MAX_TEXT_CHARS) + '\n…(truncated)';
    }

    const isError = result.isError === true;
    return {
      ok: !isError,
      content: text.trim() || (images.length ? '(image attached)' : '(no output)'),
      summary: `${name}${isError ? ' — error' : ''}`,
      images: images.length ? images : undefined
    };
  }

  async stop(): Promise<void> {
    try {
      await this.client?.close();
    } catch {
      // already gone
    }
    this.client = null;
    this.starting = null;
    this.tools = [];
    this.names.clear();
  }
}

/** Minimal shell-style tokenizer: whitespace-separated, quotes respected. */
export function parseCommandLine(line: string): string[] {
  const out: string[] = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line)) !== null) {
    out.push(m[1] ?? m[2] ?? m[3]);
  }
  return out;
}
