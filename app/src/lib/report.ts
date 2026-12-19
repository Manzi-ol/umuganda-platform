import { apiGet, apiGetText } from './sync/engine';

export interface VillageRow {
  villageId: string;
  persons: number;
  households: number;
  attendance: number;
  attested: number;
  levels: Record<'A0' | 'A1' | 'A2' | 'A3' | 'A4' | 'none', number>;
  coverage: number;
  openAudits: number;
  closedAudits: number;
  lastClosedAccuracy: number | null;
  /** The two most recent closed audits — the evidence behind a flag. */
  recentAudits: { at: string; accuracy: number | null }[];
  flagged: boolean;
  lastChangeAt: string | null;
}

export interface Summary {
  generatedAt: string;
  scope: string[] | null;
  villages: VillageRow[];
  totals: {
    persons: number;
    households: number;
    attendance: number;
    attested: number;
    openAudits: number;
    flagged: number;
    villages: number;
    coverage: number;
    changes: number;
    unscoped: number;
    levels: Record<'A0' | 'A1' | 'A2' | 'A3' | 'A4' | 'none', number>;
  };
}

/** The scoped aggregate the server is willing to give this officer. */
export async function fetchSummary(): Promise<Summary> {
  return apiGet<Summary & { ok: boolean }>('/api/reports/summary');
}

/**
 * The CSV is built server-side from that same aggregate, so the file and the
 * screen cannot disagree. The filename here is cosmetic: the server already
 * states the scope in `Content-Disposition`, which the browser cannot read
 * across origins, so the client names the blob the same way.
 */
export async function downloadCsv(summary: Summary, scopeLevel: string): Promise<void> {
  const text = await apiGetText('/api/reports/summary.csv');
  downloadText(summaryFilename(summary, scopeLevel), text);
}

export function summaryFilename(summary: Summary, scopeLevel: string): string {
  const day = (summary.generatedAt || new Date().toISOString()).slice(0, 10);
  const scope = (scopeLevel || 'scoped').replace(/[^a-z0-9_-]/gi, '');
  return `umuganda-summary-${scope}-${day}.csv`;
}

export function downloadText(
  filename: string,
  text: string,
  type = 'text/csv;charset=utf-8',
): void {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 0.4231 → "42.3%", 1 → "100%" — the same value the CSV carries. */
export function pct(value: number): string {
  const n = Math.round(value * 1000) / 10;
  return Number.isInteger(n) ? `${n}%` : `${n.toFixed(1)}%`;
}

/** 0.875 → "87.5%", null → em dash. */
export function accuracy(value: number | null): string {
  return value === null || value === undefined ? '—' : pct(value);
}

/**
 * Turn the engine's English failure text into the officer's language.
 *
 * The engine deliberately keeps stable English sentences so logs and tests can
 * assert on them. The console is the one place a person reads the message, so
 * it maps the few sentences that can realistically reach the screen. Anything
 * unknown is shown unchanged rather than hidden.
 */
export function describeConsoleError(
  err: unknown,
  t: (text: string) => string,
): string {
  const message = err instanceof Error ? err.message : String(err);
  if (message === 'Sign in to sync.' || message.includes('rejected this session')) {
    return t('Session ended — sign in to continue syncing.');
  }
  if (message.includes('may not sync these records')) {
    return t('This officer may not sync these records. They are out of scope for the role.');
  }
  if (
    message.includes('Could not reach the sync server.') ||
    message.includes('did not respond in time') ||
    message.startsWith('Server returned')
  ) {
    return t('The server could not be reached.');
  }
  return message;
}
