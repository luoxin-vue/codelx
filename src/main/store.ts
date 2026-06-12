import { app, safeStorage } from 'electron';
import { promises as fs } from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';
import {
  DEFAULT_SETTINGS,
  EMPTY_USAGE,
  type SessionData,
  type SessionMeta,
  type Settings,
  type TaskType
} from '@shared/types';

function dataDir(): string {
  return app.getPath('userData');
}

function sessionsDir(): string {
  return path.join(dataDir(), 'sessions');
}

// ---------- settings ----------

/**
 * API keys are encrypted at rest with Electron safeStorage (DPAPI on
 * Windows, Keychain on macOS, libsecret on Linux). In memory and over IPC
 * they stay plaintext — the renderer needs them for the settings form.
 * Falls back to plaintext on systems without an OS keystore.
 */
const ENC_PREFIX = 'enc:v1:';

function encryptKey(plain: string): string {
  if (!plain || !safeStorage.isEncryptionAvailable()) return plain;
  try {
    return ENC_PREFIX + safeStorage.encryptString(plain).toString('base64');
  } catch {
    return plain;
  }
}

function decryptKey(stored: string): string {
  if (!stored || !stored.startsWith(ENC_PREFIX)) return stored;
  try {
    return safeStorage.decryptString(Buffer.from(stored.slice(ENC_PREFIX.length), 'base64'));
  } catch {
    // Key was encrypted by another OS user / machine — force re-entry.
    return '';
  }
}

let settingsCache: Settings | null = null;

export async function getSettings(): Promise<Settings> {
  if (settingsCache) return settingsCache;
  let loaded: Settings;
  try {
    const raw = await fs.readFile(path.join(dataDir(), 'settings.json'), 'utf8');
    loaded = { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    loaded = { ...DEFAULT_SETTINGS };
  }
  const hadPlaintext = loaded.providers.some((p) => p.apiKey && !p.apiKey.startsWith(ENC_PREFIX));
  loaded.providers = loaded.providers.map((p) => ({ ...p, apiKey: decryptKey(p.apiKey) }));
  settingsCache = loaded;
  // Migrate pre-encryption settings files on first load.
  if (hadPlaintext && safeStorage.isEncryptionAvailable()) {
    await persistSettings(loaded);
  }
  return settingsCache!;
}

export async function saveSettings(settings: Settings): Promise<void> {
  settingsCache = settings;
  await persistSettings(settings);
}

async function persistSettings(settings: Settings): Promise<void> {
  const onDisk: Settings = {
    ...settings,
    providers: settings.providers.map((p) => ({ ...p, apiKey: encryptKey(p.apiKey) }))
  };
  await fs.mkdir(dataDir(), { recursive: true });
  await fs.writeFile(path.join(dataDir(), 'settings.json'), JSON.stringify(onDisk, null, 2), 'utf8');
}

// ---------- sessions ----------

export async function listSessions(): Promise<SessionMeta[]> {
  await fs.mkdir(sessionsDir(), { recursive: true });
  const files = (await fs.readdir(sessionsDir())).filter((f) => f.endsWith('.json'));
  const metas: SessionMeta[] = [];
  for (const f of files) {
    try {
      const data = JSON.parse(await fs.readFile(path.join(sessionsDir(), f), 'utf8')) as SessionData;
      const { display: _display, ...meta } = data;
      metas.push(meta);
    } catch {
      // skip corrupt session files
    }
  }
  return metas.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function createSession(
  workspace: string,
  taskType: TaskType,
  customSkillId?: string
): Promise<SessionData> {
  const now = Date.now();
  const session: SessionData = {
    id: randomUUID(),
    title: '新会话',
    workspace,
    taskType,
    customSkillId,
    createdAt: now,
    updatedAt: now,
    usage: { ...EMPTY_USAGE },
    display: []
  };
  await saveSession(session);
  return session;
}

export async function getSession(id: string): Promise<SessionData | null> {
  try {
    return JSON.parse(
      await fs.readFile(path.join(sessionsDir(), `${id}.json`), 'utf8')
    ) as SessionData;
  } catch {
    return null;
  }
}

export async function saveSession(session: SessionData): Promise<void> {
  await fs.mkdir(sessionsDir(), { recursive: true });
  session.updatedAt = Date.now();
  await fs.writeFile(
    path.join(sessionsDir(), `${session.id}.json`),
    JSON.stringify(session),
    'utf8'
  );
}

export async function deleteSession(id: string): Promise<void> {
  try {
    await fs.unlink(path.join(sessionsDir(), `${id}.json`));
  } catch {
    // already gone
  }
}
