import { useSyncExternalStore } from 'react';
import { db } from '../db/db';
import { can, currentOfficer, markSessionRejected, sessionToken } from './auth/session';
import { parseCsv } from './csv';
import { analyzeRoster, commitRoster } from './roster';
import { isConfigured, loadConfig } from './sync/config';
import { syncNow } from './sync/engine';

/**
 * Scheduled roster feed (M5).
 *
 * The server publishes one CSV per village with a monotonic version. A client
 * applies only versions it has not applied, and the import path is
 * addition-only: existing people and households are never overwritten, so a
 * local edit wins even if the feed was written before it.
 *
 * An ETag means an unchanged feed costs a 304 and no parsing. The applied
 * version is persisted separately from the ETag: losing the ETag only causes
 * one redundant download, while losing the version causes a harmless re-scan
 * that still refuses to duplicate people.
 */

export type FeedStatus = 'idle' | 'checking' | 'applied' | 'current' | 'failed' | 'signed_out';

export interface FeedState {
  status: FeedStatus;
  applied: number;
  households: number;
  villages: number;
  version: number | null;
  checkedAt: string | null;
  message?: string;
}

interface FeedRow {
  villageId: string;
  version: number;
  csv: string;
  updatedAt: string;
  updatedBy: string;
}

interface FeedResponse {
  ok: boolean;
  feeds: FeedRow[];
  etag: string;
}

const STATE_KEY = 'umuganda.feed.state.v1';
const APPLIED_KEY = 'umuganda.feed.applied.v1';
const ETAG_KEY = 'umuganda.feed.etag.v1';

function readJson<T>(key: string, fallback: T): T {
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full: the next check will simply re-scan */
  }
}

function initialState(): FeedState {
  return readJson<FeedState>(STATE_KEY, {
    status: 'idle',
    applied: 0,
    households: 0,
    villages: 0,
    version: null,
    checkedAt: null,
  });
}

let state: FeedState = initialState();
const listeners = new Set<() => void>();

function setState(next: FeedState): void {
  state = next;
  writeJson(STATE_KEY, next);
  for (const listener of listeners) listener();
}

export function getFeedState(): FeedState {
  return state;
}

export function subscribeFeed(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useFeedState(): FeedState {
  return useSyncExternalStore(subscribeFeed, getFeedState, getFeedState);
}

function appliedVersions(): Record<string, number> {
  return readJson<Record<string, number>>(APPLIED_KEY, {});
}

let inFlight: Promise<FeedState> | null = null;

export function checkFeed(force = false): Promise<FeedState> {
  if (inFlight) return inFlight;
  inFlight = run(force).finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function run(force: boolean): Promise<FeedState> {
  const officer = currentOfficer();
  if (!officer || !can('roster.read')) {
    const next: FeedState = { ...state, status: 'signed_out' };
    setState(next);
    return next;
  }

  const config = loadConfig();
  if (!isConfigured(config)) {
    const next: FeedState = { ...state, status: 'idle' };
    setState(next);
    return next;
  }

  const token = sessionToken();
  if (!token) {
    const next: FeedState = { ...state, status: 'signed_out' };
    setState(next);
    return next;
  }

  if (!force && typeof navigator !== 'undefined' && navigator.onLine === false) {
    return state;
  }

  setState({ ...state, status: 'checking' });

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 12000);

  let response: Response;
  try {
    const etag = localStorage.getItem(ETAG_KEY);
    response = await fetch(`${config.url.replace(/\/+$/, '')}/api/roster/feed`, {
      headers: {
        authorization: `Bearer ${token}`,
        'x-device-id': config.deviceId,
        ...(etag ? { 'if-none-match': etag } : {}),
      },
      signal: controller.signal,
    });
  } catch (err) {
    window.clearTimeout(timer);
    console.warn('[feed] check failed', err);
    const message =
      err instanceof DOMException && err.name === 'AbortError'
        ? 'The server did not respond in time.'
        : 'Could not reach the feed.';
    const next: FeedState = { ...state, status: 'failed', message, checkedAt: new Date().toISOString() };
    setState(next);
    return next;
  }
  window.clearTimeout(timer);

  if (response.status === 304) {
    const next: FeedState = {
      ...state,
      status: 'current',
      checkedAt: new Date().toISOString(),
      message: undefined,
    };
    setState(next);
    return next;
  }

  if (response.status === 401) {
    markSessionRejected();
    const next: FeedState = {
      ...state,
      status: 'failed',
      message: 'The server rejected this session. Sign in again.',
      checkedAt: new Date().toISOString(),
    };
    setState(next);
    return next;
  }

  if (!response.ok) {
    const next: FeedState = {
      ...state,
      status: 'failed',
      message: `The server returned ${response.status}.`,
      checkedAt: new Date().toISOString(),
    };
    setState(next);
    return next;
  }

  let body: FeedResponse;
  try {
    body = (await response.json()) as FeedResponse;
  } catch {
    const next: FeedState = {
      ...state,
      status: 'failed',
      message: 'The feed response was not readable.',
      checkedAt: new Date().toISOString(),
    };
    setState(next);
    return next;
  }

  const applied = appliedVersions();
  const failures: string[] = [];
  let addedPeople = 0;
  let addedHouseholds = 0;
  let changedVillages = 0;
  let highest = Math.max(0, ...Object.values(applied));

  for (const feed of [...(body.feeds ?? [])].sort((a, b) => a.villageId.localeCompare(b.villageId))) {
    if (officer.villages && !officer.villages.includes(feed.villageId)) continue;
    if ((applied[feed.villageId] ?? 0) >= feed.version) continue;

    const table = parseCsv(feed.csv);
    const existing = await db.persons.where('villageId').equals(feed.villageId).toArray();
    const plan = analyzeRoster(table, existing);
    if (plan.stats.errors > 0) {
      failures.push(`${feed.villageId}: the feed has ${plan.stats.errors} invalid row(s).`);
      continue;
    }

    try {
      const result = await commitRoster(plan, feed.villageId);
      addedPeople += result.inserted;
      addedHouseholds += result.households;
      applied[feed.villageId] = feed.version;
      highest = Math.max(highest, feed.version);
      changedVillages += 1;
    } catch (err) {
      failures.push(`${feed.villageId}: ${err instanceof Error ? err.message : 'apply failed'}`);
    }
  }

  writeJson(APPLIED_KEY, applied);
  if (body.etag) localStorage.setItem(ETAG_KEY, body.etag);

  const checkedAt = new Date().toISOString();
  const next: FeedState =
    changedVillages > 0
      ? {
          status: 'applied',
          applied: addedPeople,
          households: addedHouseholds,
          villages: changedVillages,
          version: highest || null,
          checkedAt,
        }
      : {
          ...state,
          status: failures.length > 0 ? 'failed' : 'current',
          applied: 0,
          households: 0,
          villages: 0,
          version: highest || null,
          checkedAt,
          message:
            failures.length > 0
              ? failures.join(' ')
              : state.status === 'applied'
                ? undefined
                : state.message,
        };

  setState(next);

  if (changedVillages > 0) {
    // File the additions promptly; failure here leaves them queued, not lost.
    void syncNow().catch(() => undefined);
  }

  return next;
}

/**
 * Check on start, on reconnect, and every five minutes while this officer has
 * roster access. Five minutes is a schedule, not a poll: the ETag makes an
 * unchanged check nearly free.
 */
export function startFeedLoop(intervalMs = 5 * 60 * 1000): () => void {
  let stopped = false;

  const tick = () => {
    if (stopped) return;
    const officer = currentOfficer();
    if (!officer || !can('roster.read')) return;
    if (!sessionToken()) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    void checkFeed().catch(() => undefined);
  };

  const timer = window.setInterval(tick, intervalMs);
  window.addEventListener('online', tick);
  tick();

  return () => {
    stopped = true;
    window.clearInterval(timer);
    window.removeEventListener('online', tick);
  };
}

/** Read the highest version this device has applied, for the settings view. */
export function appliedFeedVersion(): number | null {
  const values = Object.values(appliedVersions());
  return values.length > 0 ? Math.max(...values) : null;
}
