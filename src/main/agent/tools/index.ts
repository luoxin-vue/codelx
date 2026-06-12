import type { PermissionMode } from '@shared/types';
import type { ToolDef, ToolResult } from '../types';
import {
  editFileTool,
  fsToolDefs,
  listDirTool,
  readFileTool,
  writeFileTool
} from './fs';
import { globFilesTool, searchTextTool, searchToolDefs } from './search';
import { runCommandTool, shellToolDefs } from './shell';
import type { McpClient } from '../mcp/client';

/** Built-in tools that change state and therefore go through the approval gate. */
const MUTATING_TOOLS = new Set(['write_file', 'edit_file', 'run_command']);

export class ToolRegistry {
  constructor(
    private workspace: string,
    private mcpClients: McpClient[]
  ) {}

  get defs(): ToolDef[] {
    const defs = [...fsToolDefs, ...searchToolDefs, ...shellToolDefs];
    const seen = new Set(defs.map((d) => d.name));
    for (const client of this.mcpClients) {
      for (const def of client.toolDefs) {
        if (seen.has(def.name)) continue; // first server wins on collisions
        seen.add(def.name);
        defs.push(def);
      }
    }
    return defs;
  }

  isMutating(name: string): boolean {
    return MUTATING_TOOLS.has(name);
  }

  /** MCP tools (browser & user servers) run ungated — they live outside the workspace sandbox. */
  isMcpTool(name: string): boolean {
    return this.mcpClients.some((c) => c.hasTool(name));
  }

  allowedIn(name: string, mode: PermissionMode): boolean {
    if (mode === 'readonly') return !this.isMutating(name);
    return true;
  }

  async execute(name: string, args: Record<string, unknown>): Promise<ToolResult> {
    try {
      switch (name) {
        case 'read_file':
          return await readFileTool(this.workspace, args as never);
        case 'write_file':
          return await writeFileTool(this.workspace, args as never);
        case 'edit_file':
          return await editFileTool(this.workspace, args as never);
        case 'list_dir':
          return await listDirTool(this.workspace, args as never);
        case 'glob_files':
          return await globFilesTool(this.workspace, args as never);
        case 'search_text':
          return await searchTextTool(this.workspace, args as never);
        case 'run_command':
          return await runCommandTool(this.workspace, args as never);
        default: {
          const client = this.mcpClients.find((c) => c.hasTool(name));
          if (client) return await client.call(name, args);
          return { ok: false, content: `Unknown tool: ${name}`, summary: `unknown tool ${name}` };
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, content: `Tool error: ${msg}`, summary: `${name} failed: ${msg.slice(0, 80)}` };
    }
  }
}
