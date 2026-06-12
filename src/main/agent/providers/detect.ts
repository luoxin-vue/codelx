import type { ProbeResult, ProviderConfig } from '@shared/types';
import type { LLMProvider } from '../types';
import { AnthropicProvider, normalizeAnthropicBaseUrl } from './anthropic';
import { OpenAICompatProvider, normalizeOpenAIBaseUrl } from './openai';

/**
 * Protocol auto-detection: cheap heuristics first, then a /models probe.
 * Returns the resolved protocol plus the model list so the UI can offer a
 * dropdown instead of free-text model ids.
 */
export async function probeProvider(cfg: ProviderConfig): Promise<ProbeResult> {
  const order = guessOrder(cfg);
  const errors: string[] = [];

  for (const protocol of order) {
    try {
      const models =
        protocol === 'anthropic' ? await listAnthropicModels(cfg) : await listOpenAIModels(cfg);
      return { ok: true, protocol, models };
    } catch (err) {
      errors.push(`${protocol}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return { ok: false, error: errors.join(' | ') };
}

export function createProvider(cfg: ProviderConfig): LLMProvider {
  const protocol = cfg.protocol === 'auto' ? (cfg.resolvedProtocol ?? guessOrder(cfg)[0]) : cfg.protocol;
  return protocol === 'anthropic' ? new AnthropicProvider(cfg) : new OpenAICompatProvider(cfg);
}

function guessOrder(cfg: ProviderConfig): Array<'anthropic' | 'openai'> {
  const url = cfg.baseUrl.toLowerCase();
  const model = cfg.model.toLowerCase();
  if (url.includes('anthropic') || model.startsWith('claude')) return ['anthropic', 'openai'];
  return ['openai', 'anthropic'];
}

async function listOpenAIModels(cfg: ProviderConfig): Promise<string[]> {
  const base = normalizeOpenAIBaseUrl(cfg.baseUrl);
  const res = await fetchJson(`${base}/models`, {
    Authorization: `Bearer ${cfg.apiKey || 'none'}`
  });
  const data = (res as { data?: Array<{ id?: string }> }).data;
  if (!Array.isArray(data)) throw new Error('no model list in response');
  return data.map((m) => m.id ?? '').filter(Boolean).sort();
}

async function listAnthropicModels(cfg: ProviderConfig): Promise<string[]> {
  const base = normalizeAnthropicBaseUrl(cfg.baseUrl);
  const res = await fetchJson(`${base}/v1/models?limit=100`, {
    'x-api-key': cfg.apiKey,
    'anthropic-version': '2023-06-01'
  });
  const data = (res as { data?: Array<{ id?: string }> }).data;
  if (!Array.isArray(data)) throw new Error('no model list in response');
  return data.map((m) => m.id ?? '').filter(Boolean);
}

async function fetchJson(url: string, headers: Record<string, string>): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, { headers, signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}
