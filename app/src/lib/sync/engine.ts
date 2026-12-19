import type { Table } from 'dexie';
import { db, newId } from '../../db/db';
import type {
  Attendance,
  SyncConflict,
  SyncEntity,
} from '../../db/types';
import { isConfigured, loadConfig, loadCursor, saveCursor } from './config';
import { isExpired, loadSession, markSessionRejected, sessionToken } from '../auth/session';
import type {
  PullResponse,
  PushResponse,
  PushResult,
  VerifyResponse,
} from './contract';
import { enqueue, prepareDelete, prepareUpsert } from './outbox';

const TABLES: Record<SyncEntity, string> = {
  person: 'persons',
  household: 'households',
  attendance: 'attendance',
  audit: 'audits',
  auditCheck: 'auditChecks',
  resolution: 'resolutions',
  workOutput: 'workOutputs',
};

function tableFor(entity: SyncEntity): Table<{ id: string }, string> {
  return db.table(TABLES[entity]) as unknown as Table<{ id: string }, string>;
}

export interface SyncOutcome {
  ok: boolean;
  reason?: 'not_configured' | 'signed_out' | 'offline' | 'network' | 'unauthorized' | 'forbidden' | 'server';
  message?: string;
  pushed: number;
  pulled: number;
  conflicts: number;
  /** Queued changes captured by a different officer; never sent under this one. */
  held: number;
  at: string;
}

let inFlight: Promise<SyncOutcome> | null = null;

class SyncError extends Error {
  constructor(
    public kind: NonNullable<SyncOutcome['reason']>,
    message: string,
  ) {
    super(message);
  }
}

const BATCH = 100;
const PAGE = 200;

async function requestResponse(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<Response> {
  const config = loadConfig();
  const token = sessionToken();
  if (!token) throw new SyncError('signed_out', 'Sign in to sync.');

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 12000);

  try {
    const res = await fetch(`${config.url}${path}`, {
      method: init.method ?? 'GET',
      headers: {
        authorization: `Bearer ${token}`,
        'x-device-id': config.deviceId,
        ...(init.body ? { 'content-type': 'application/json' } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
      signal: controller.signal,
    });

    if (res.status === 401) {
      markSessionRejected();
      throw new SyncError('unauthorized', 'The server rejected this session. Sign in again.');
    }
    if (res.status === 403) {
      throw new SyncError('forbidden', 'This officer or device may not sync these records.');
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new SyncError('server', `Server returned ${res.status}. ${text.slice(0, 160)}`);
    }
    return res;
  } catch (err) {
    if (err instanceof SyncError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new SyncError('network', 'The server did not respond in time.');
    }
    throw new SyncError('network', 'Could not reach the sync server.');
  } finally {
    window.clearTimeout(timer);
  }
}

async function request<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  const res = await requestResponse(path, init);
  return (await res.json()) as T;
}

/* ------------------------------------------------------------------ *
 * Conflicts
 * ------------------------------------------------------------------ */

async function recordConflict(
  conflict: Omit<SyncConflict, 'id' | 'at'>,
): Promise<boolean> {
  const existing = await db.syncConflicts.where('key').equals(conflict.key).toArray();
  const duplicate = existing.some(
    (c) => c.reason === conflict.reason && c.remoteHash === conflict.remoteHash,
  );
  if (duplicate) return false;

  await db.syncConflicts.put({
    ...conflict,
    id: newId('cf'),
    at: new Date().toISOString(),
  });
  return true;
}

/* ------------------------------------------------------------------ *
 * Push
 * ------------------------------------------------------------------ */

async function pushAll(): Promise<{ pushed: number; conflicts: number; held: number }> {
  const config = loadConfig();
  const owner = loadSession()?.officer.id ?? '';
  let pushed = 0;
  let conflicts = 0;

  // A shared device: a queue left by the previous officer must not be filed
  // under this session. The server would record the wrong actor, so these are
  // counted and skipped rather than sent.
  const held = (await db.outbox.toArray()).filter(
    (item) => item.actorId && item.actorId !== owner,
  ).length;

  for (let guard = 0; guard < 50; guard++) {
    const batch = (await db.outbox.orderBy('createdAt').limit(BATCH).toArray()).filter(
      (item) => !item.actorId || item.actorId === owner,
    );
    if (batch.length === 0) break;

    const response = await request<PushResponse>('/api/sync/push', {
      method: 'POST',
      body: {
        deviceId: config.deviceId,
        records: batch.map((item) => ({
          entity: item.entity,
          id: item.entityId,
          op: item.op,
          payload: item.payload,
          baseHash: item.baseHash,
          hash: item.hash,
        })),
      },
    });

    for (let i = 0; i < batch.length; i++) {
      const item = batch[i];
      const result: PushResult | undefined = response.results[i];
      if (!result) continue;

      if (result.status === 'accepted' || result.status === 'duplicate') {
        await db.syncMeta.put({ key: item.key, hash: item.hash, seq: result.seq });
        if (item.entity === 'attendance') {
          await db.attendance.update(item.entityId, { syncState: 'synced' });
        }
        await db.outbox.delete(item.id);
        pushed += 1;
        continue;
      }

      if (result.status === 'conflict') {
        const added = await recordConflict({
          key: item.key,
          entity: item.entity,
          entityId: item.entityId,
          localPayload: item.payload,
          remotePayload: result.server?.payload ?? null,
          remoteHash: result.server?.hash ?? null,
          remoteSeq: result.seq ?? null,
          reason: 'stale',
          detail: result.server?.deleted ? 'The server record was deleted.' : undefined,
        });
        if (added) conflicts += 1;
        if (item.entity === 'attendance') {
          await db.attendance.update(item.entityId, { syncState: 'conflict' });
        }
        await db.outbox.delete(item.id);
        continue;
      }

      // Rejected: the server refused the write (scope, role, evidence, or a
      // hash mismatch). Keep the local record, but stop presenting it as
      // queued — it will never be filed until an officer fixes the cause.
      const added = await recordConflict({
        key: item.key,
        entity: item.entity,
        entityId: item.entityId,
        localPayload: item.payload,
        remotePayload: null,
        remoteHash: null,
        remoteSeq: null,
        reason: 'rejected',
        detail: result.reason,
      });
      if (added) conflicts += 1;
      if (item.entity === 'attendance') {
        await db.attendance.update(item.entityId, { syncState: 'conflict' });
      }
      await db.outbox.delete(item.id);
    }
  }

  return { pushed, conflicts, held };
}

/* ------------------------------------------------------------------ *
 * Pull
 * ------------------------------------------------------------------ */

function applyPayload(entity: SyncEntity, payload: unknown, state: 'synced' | 'pending') {
  if (!payload || typeof payload !== 'object') return payload;
  if (entity !== 'attendance') return payload;
  return { ...(payload as Attendance), syncState: state };
}

async function pullAll(): Promise<{ pulled: number; conflicts: number }> {
  let cursor = loadCursor();
  let pulled = 0;
  let conflicts = 0;

  for (let guard = 0; guard < 100; guard++) {
    const page = await request<PullResponse>(
      `/api/sync/pull?cursor=${cursor}&limit=${PAGE}`,
    );

    for (const change of page.changes) {
      const key = `${change.entity}:${change.id}`;

      // A local edit that has not been sent yet takes precedence over an
      // incoming version: do not overwrite it, surface the disagreement.
      const pending = await db.outbox.where('key').equals(key).count();
      if (pending > 0) {
        const added = await recordConflict({
          key,
          entity: change.entity,
          entityId: change.id,
          localPayload: (await db.outbox.where('key').equals(key).first())?.payload ?? null,
          remotePayload: change.payload,
          remoteHash: change.hash,
          remoteSeq: change.seq,
          reason: 'local_pending',
          detail: 'This device has an unsent edit for the same record.',
        });
        if (added) conflicts += 1;
        continue;
      }

      const table = tableFor(change.entity);

      // A record already in dispute must not be silently overwritten by the
      // server version either — that would resolve the conflict by fiat.
      const inDispute = await db.syncConflicts.where('key').equals(key).count();
      if (inDispute > 0) continue;

      if (change.op === 'delete') {
        await table.delete(change.id);
        await db.syncMeta.delete(key);
      } else {
        await table.put(applyPayload(change.entity, change.payload, 'synced') as { id: string });
        await db.syncMeta.put({ key, hash: change.hash, seq: change.seq });
      }

      pulled += 1;
    }

    cursor = page.cursor;
    saveCursor(cursor);
    if (!page.hasMore) break;
  }

  return { pulled, conflicts };
}

/* ------------------------------------------------------------------ *
 * Public entry points
 * ------------------------------------------------------------------ */

export function syncNow(): Promise<SyncOutcome> {
  if (inFlight) return inFlight;

  inFlight = run().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function run(): Promise<SyncOutcome> {
  const at = new Date().toISOString();
  const config = loadConfig();

  if (!isConfigured(config)) {
    return { ok: false, reason: 'not_configured', pushed: 0, pulled: 0, conflicts: 0, held: 0, at };
  }

  const session = loadSession();
  if (!session) {
    return {
      ok: false,
      reason: 'signed_out',
      message: 'Sign in before syncing.',
      pushed: 0,
      pulled: 0,
      conflicts: 0,
      held: 0,
      at,
    };
  }
  if (isExpired(session)) {
    return {
      ok: false,
      reason: 'unauthorized',
      message: 'The session has ended. Sign in to sync.',
      pushed: 0,
      pulled: 0,
      conflicts: 0,
      held: 0,
      at,
    };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, reason: 'offline', pushed: 0, pulled: 0, conflicts: 0, held: 0, at };
  }

  try {
    const pushed = await pushAll();
    const pulled = await pullAll();
    return {
      ok: true,
      pushed: pushed.pushed,
      pulled: pulled.pulled,
      conflicts: pushed.conflicts + pulled.conflicts,
      held: pushed.held,
      at,
    };
  } catch (err) {
    const kind = err instanceof SyncError ? err.kind : 'server';
    return {
      ok: false,
      reason: kind,
      message: err instanceof Error ? err.message : String(err),
      pushed: 0,
      pulled: 0,
      conflicts: 0,
      held: 0,
      at,
    };
  }
}

export async function testConnection(): Promise<VerifyResponse & { version?: string }> {
  const health = await request<VerifyResponse & { version?: string }>('/api/audit/verify');
  return health;
}

/**
 * Authenticated GET against the reference server, for read-only console data.
 * Kept as a thin export of the same request path so auth, device binding and
 * 401 handling cannot drift between sync and reporting.
 */
export async function apiGet<T>(path: string): Promise<T> {
  return request<T>(path);
}

/** Authenticated POST for the M5 feed publisher and any future console write. */
export async function apiPost<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, { method: 'POST', body });
}

/**
 * Authenticated GET that returns the body verbatim — for the scoped CSV
 * export, where parsing JSON would be the wrong thing to do.
 */
export async function apiGetText(path: string): Promise<string> {
  const res = await requestResponse(path);
  return res.text();
}

/** Resolve one conflict. `local` re-queues the local version on top of the server's. */
export async function resolveConflict(
  conflictId: string,
  choice: 'local' | 'remote',
): Promise<void> {
  const conflict = await db.syncConflicts.get(conflictId);
  if (!conflict) return;

  const table = tableFor(conflict.entity);

  await db.transaction(
    'rw',
    [db.outbox, db.syncMeta, db.syncConflicts, table],
    async () => {
      if (choice === 'remote') {
        if (conflict.remotePayload == null) {
          await table.delete(conflict.entityId);
          await db.syncMeta.delete(conflict.key);
        } else {
          await table.put(
            applyPayload(conflict.entity, conflict.remotePayload, 'synced') as { id: string },
          );
          if (conflict.remoteHash) {
            await db.syncMeta.put({
              key: conflict.key,
              hash: conflict.remoteHash,
              seq: conflict.remoteSeq ?? 0,
            });
          }
        }
      } else {
        // Rewrite the local version on top of what the server currently holds,
        // so the push is accepted rather than conflicting again.
        if (conflict.remoteHash) {
          await db.syncMeta.put({
            key: conflict.key,
            hash: conflict.remoteHash,
            seq: conflict.remoteSeq ?? 0,
          });
        } else {
          await db.syncMeta.delete(conflict.key);
        }

        if (conflict.localPayload == null) {
          await table.delete(conflict.entityId);
          if (conflict.remoteHash) {
            await enqueue(prepareDelete(conflict.entity, conflict.entityId));
          }
        } else {
          await table.put(
            applyPayload(conflict.entity, conflict.localPayload, 'pending') as { id: string },
          );
          await enqueue(
            prepareUpsert(conflict.entity, conflict.entityId, conflict.localPayload),
          );
          if (conflict.entity === 'attendance') {
            await db.attendance.update(conflict.entityId, { syncState: 'pending' });
          }
        }
      }

      await db.syncConflicts.delete(conflictId);
    },
  );
}

/**
 * Acknowledge a refusal. Unlike a conflict, there are not two versions to
 * choose between: the server will not accept this write from this officer.
 * The local record is kept and marked, and the card is dismissed.
 */
export async function acknowledgeRejection(conflictId: string): Promise<void> {
  const conflict = await db.syncConflicts.get(conflictId);
  if (!conflict || conflict.reason !== 'rejected') return;
  await db.transaction('rw', [db.syncConflicts, db.attendance], async () => {
    if (conflict.entity === 'attendance') {
      await db.attendance.update(conflict.entityId, { syncState: 'conflict' });
    }
    await db.syncConflicts.delete(conflictId);
  });
}

/**
 * Sync automatically while online. A 15-second interval is deliberate: it is
 * cheap, it survives a flaky connection without a queue of timers, and it
 * never claims a record is filed sooner than it is.
 */
export function startSyncLoop(intervalMs = 15000): () => void {
  let stopped = false;

  const tick = () => {
    if (stopped) return;
    if (!isConfigured()) return;
    if (!sessionToken()) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    void syncNow().catch(() => undefined);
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
