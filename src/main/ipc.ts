import { BrowserWindow, dialog, ipcMain, shell, app } from 'electron';
import { randomUUID } from 'crypto';
import type {
  ChatEvent,
  ChatEventEnvelope,
  DisplayItem,
  ProviderConfig,
  SessionData,
  Settings,
  TaskType,
  Usage
} from '@shared/types';
import { applyEventToDisplay } from '@shared/display';
import { AgentRunner } from './agent/loop';
import type { AgentMessage } from './agent/types';
import { createProvider, probeProvider } from './agent/providers/detect';
import { ToolRegistry } from './agent/tools/index';
import { CHROME_DEVTOOLS_COMMAND, McpClient } from './agent/mcp/client';
import { SKILLS } from './agent/prompts/skills';
import { logEvent } from './logger';
import * as store from './store';

interface ActiveRun {
  runner: AgentRunner;
  session: SessionData;
}

const activeRuns = new Map<string, ActiveRun>();
/** Conversation history kept in memory per session (display log is what we persist). */
const histories = new Map<string, AgentMessage[]>();
const pendingApprovals = new Map<string, (approved: boolean) => void>();
/** Running MCP clients keyed by config id ('chrome' for the built-in). */
const mcpRunning = new Map<string, { commandLine: string; client: McpClient }>();

export function registerIpc(getWindow: () => BrowserWindow | null): void {
  const send = (sessionId: string, event: ChatEvent): void => {
    const envelope: ChatEventEnvelope = { sessionId, event };
    getWindow()?.webContents.send('chat:event', envelope);
  };

  ipcMain.handle('settings:get', () => store.getSettings());
  ipcMain.handle('settings:save', (_e, settings: Settings) => store.saveSettings(settings));

  ipcMain.handle('providers:probe', (_e, cfg: ProviderConfig) => probeProvider(cfg));

  ipcMain.handle('workspace:choose', async () => {
    const win = getWindow();
    if (!win) return null;
    const result = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
    return result.canceled ? null : result.filePaths[0];
  });

  ipcMain.handle('data:open', () => shell.openPath(app.getPath('userData')));

  ipcMain.handle('sessions:list', () => store.listSessions());
  ipcMain.handle(
    'sessions:create',
    (_e, workspace: string, taskType: TaskType, customSkillId?: string) =>
      store.createSession(workspace, taskType, customSkillId)
  );
  ipcMain.handle('sessions:get', (_e, id: string) => store.getSession(id));
  ipcMain.handle('sessions:delete', async (_e, id: string) => {
    activeRuns.get(id)?.runner.abort();
    activeRuns.delete(id);
    histories.delete(id);
    await store.deleteSession(id);
  });

  ipcMain.handle('chat:send', async (_e, sessionId: string, text: string) => {
    if (activeRuns.has(sessionId)) {
      throw new Error('该会话正在运行中');
    }
    const session = await store.getSession(sessionId);
    if (!session) throw new Error('会话不存在');

    const settings = await store.getSettings();
    const providerCfg = settings.providers.find((p) => p.id === settings.activeProviderId);
    if (!providerCfg || !providerCfg.model) {
      send(sessionId, { type: 'error', message: '请先在设置中配置模型提供商' });
      return;
    }

    // Resolve protocol once if still on auto.
    if (providerCfg.protocol === 'auto' && !providerCfg.resolvedProtocol) {
      const probe = await probeProvider(providerCfg);
      if (probe.ok && probe.protocol) {
        providerCfg.resolvedProtocol = probe.protocol;
        providerCfg.models = probe.models;
        await store.saveSettings(settings);
      }
    }

    const note = (text2: string): void =>
      send(sessionId, { type: 'note', itemId: randomUUID(), text: text2 });
    const mcpClients = await syncMcpClients(settings, note);

    if (session.title === '新会话') {
      session.title = text.slice(0, 30) + (text.length > 30 ? '…' : '');
    }
    appendDisplay(session, { kind: 'user', id: randomUUID(), text });

    const history = histories.get(sessionId) ?? [];
    histories.set(sessionId, history);

    const skillText = resolveSkillText(session, settings);
    const browserActive = settings.browserEnabled && mcpRunning.has('chrome');

    logEvent('run.start', {
      sessionId,
      taskType: session.taskType,
      customSkillId: session.customSkillId,
      model: providerCfg.model,
      mcpServers: mcpClients.map((c) => c.serverName)
    });

    const runner = new AgentRunner(
      {
        provider: createProvider(providerCfg),
        tools: new ToolRegistry(session.workspace, mcpClients),
        workspace: session.workspace,
        skillText,
        browserEnabled: browserActive,
        permissionMode: settings.permissionMode,
        maxTurns: settings.maxTurns,
        maxOutputTokens: settings.maxOutputTokens,
        contextLimit: settings.contextLimit,
        emit: (event) => {
          session.display = applyEventToDisplay(session.display, event);
          if (event.type === 'tool-end') {
            logEvent('tool', { sessionId, status: event.status, summary: event.summary });
          } else if (event.type === 'error') {
            logEvent('run.error', { sessionId, message: event.message });
          }
          send(sessionId, event);
        },
        requestApproval: (toolName, args, preview) =>
          new Promise<boolean>((resolve) => {
            const requestId = randomUUID();
            pendingApprovals.set(requestId, resolve);
            send(sessionId, {
              type: 'approval-request',
              request: { requestId, sessionId, toolName, args, preview }
            });
          })
      },
      history
    );

    activeRuns.set(sessionId, { runner, session });
    void runner
      .run(text)
      .finally(async () => {
        histories.set(sessionId, runner.history);
        session.usage = accumulate(session.usage, runner.totals);
        activeRuns.delete(sessionId);
        await store.saveSession(session);
        logEvent('run.end', { sessionId, usage: runner.totals });
      });
  });

  ipcMain.handle('chat:abort', (_e, sessionId: string) => {
    activeRuns.get(sessionId)?.runner.abort();
  });

  ipcMain.handle('chat:approve', (_e, requestId: string, approved: boolean) => {
    pendingApprovals.get(requestId)?.(approved);
    pendingApprovals.delete(requestId);
  });
}

/**
 * Reconcile running MCP clients with settings: start newly enabled
 * servers, restart changed commands, stop disabled ones. The built-in
 * Chrome DevTools server rides the same mechanism under id 'chrome'.
 */
async function syncMcpClients(
  settings: Settings,
  note: (text: string) => void
): Promise<McpClient[]> {
  const desired = new Map<string, { name: string; commandLine: string }>();
  if (settings.browserEnabled) {
    desired.set('chrome', { name: 'browser', commandLine: CHROME_DEVTOOLS_COMMAND });
  }
  for (const cfg of settings.mcpServers) {
    if (cfg.enabled && cfg.command.trim()) {
      desired.set(cfg.id, { name: cfg.name || 'mcp', commandLine: cfg.command.trim() });
    }
  }

  // stop removed / changed servers
  for (const [id, running] of [...mcpRunning]) {
    const want = desired.get(id);
    if (!want || want.commandLine !== running.commandLine) {
      await running.client.stop();
      mcpRunning.delete(id);
      logEvent('mcp.stop', { id });
    }
  }

  // start missing servers
  const clients: McpClient[] = [];
  for (const [id, want] of desired) {
    const running = mcpRunning.get(id);
    if (running) {
      clients.push(running.client);
      continue;
    }
    const client = new McpClient(want.name, want.commandLine);
    try {
      await client.start();
      mcpRunning.set(id, { commandLine: want.commandLine, client });
      clients.push(client);
      logEvent('mcp.start', { id, name: want.name, tools: client.toolDefs.length });
      note(`已连接 MCP「${want.name}」（${client.toolDefs.length} 个工具）`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logEvent('mcp.error', { id, name: want.name, message: msg });
      note(`MCP「${want.name}」启动失败：${msg}`);
    }
  }
  return clients;
}

function resolveSkillText(session: SessionData, settings: Settings): string {
  if (session.customSkillId) {
    const skill = settings.skills.find((s) => s.id === session.customSkillId);
    if (skill) return `## Active skill: ${skill.name}\n\n${skill.content}`;
  }
  return SKILLS[session.taskType] ?? SKILLS.general;
}

export async function shutdownMcp(): Promise<void> {
  for (const [, running] of mcpRunning) {
    await running.client.stop();
  }
  mcpRunning.clear();
}

function accumulate(prev: Usage, run: Usage): Usage {
  return {
    inputTokens: prev.inputTokens + run.inputTokens,
    outputTokens: prev.outputTokens + run.outputTokens,
    cacheReadTokens: prev.cacheReadTokens + run.cacheReadTokens,
    cacheWriteTokens: prev.cacheWriteTokens + run.cacheWriteTokens
  };
}

function appendDisplay(session: SessionData, item: DisplayItem): void {
  session.display.push(item);
}
