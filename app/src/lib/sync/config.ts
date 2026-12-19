/**
 * Per-device sync settings.
 *
 * The server URL and device id live in localStorage rather than IndexedDB:
 * they are device configuration, not programme data, and they must not travel
 * to another device through sync. The officer session is separate
 * (lib/auth/session.ts); M3's shared bearer token is gone.
 */

export interface SyncConfig {
  url: string;
  deviceId: string;
}

const CONFIG_KEY = 'umuganda.sync.v1';
const CURSOR_KEY = 'umuganda.sync.cursor.v1';

function uuid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export const DEFAULT_SYNC_URL = 'http://localhost:8787';

export function loadConfig(): SyncConfig {
  let raw: Partial<SyncConfig> = {};
  try {
    raw = JSON.parse(localStorage.getItem(CONFIG_KEY) ?? '{}') as Partial<SyncConfig>;
  } catch {
    raw = {};
  }

  const deviceId = raw.deviceId || `dev_${uuid()}`;
  const config: SyncConfig = {
    url: (raw.url ?? DEFAULT_SYNC_URL).trim().replace(/\/+$/, ''),
    deviceId,
  };

  // Persist the device id on first use so this device keeps one identity.
  // Written directly, not via saveConfig() — that would call loadConfig()
  // again and recurse forever.
  if (!raw.deviceId) {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
  }
  return config;
}

export function saveConfig(patch: Partial<SyncConfig>): SyncConfig {
  const next = { ...loadConfig(), ...patch };
  next.url = next.url.trim().replace(/\/+$/, '');
  localStorage.setItem(CONFIG_KEY, JSON.stringify(next));
  return next;
}

/** A server address is all the configuration sync needs; the token is auth. */
export function isConfigured(config: SyncConfig = loadConfig()): boolean {
  return Boolean(config.url);
}

export function loadCursor(): number {
  const n = Number(localStorage.getItem(CURSOR_KEY) ?? 0);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

export function saveCursor(cursor: number): void {
  localStorage.setItem(CURSOR_KEY, String(cursor));
}

export function resetCursor(): void {
  localStorage.removeItem(CURSOR_KEY);
}
