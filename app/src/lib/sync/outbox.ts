import Dexie, { type Table } from 'dexie';
import { db, newId } from '../../db/db';
import type { Attendance, OutboxItem, SyncEntity, SyncMetaRow } from '../../db/types';
import { actorId } from '../auth/session';
import { writeHash } from './hash';

/**
 * The outbox is the local source of truth for "what the server has not seen".
 *
 * Queueing happens inside the same IndexedDB transaction as the write it
 * describes, so a record can never be committed without its change being
 * queued — and a queued change can never describe a write that was rolled
 * back.
 */

export interface PreparedChange {
  entity: SyncEntity;
  entityId: string;
  op: 'upsert' | 'delete';
  payload: unknown;
  hash: string;
}

/**
 * Device-local fields must not travel. `syncState` describes this device's
 * relationship to the server, not the record itself; syncing it would make
 * every other device show "pending" for a record that is already filed.
 */
function sanitize(entity: SyncEntity, payload: unknown): unknown {
  if (entity !== 'attendance' || !payload || typeof payload !== 'object') return payload;
  const { syncState: _ignored, ...rest } = payload as Attendance;
  return rest;
}

export function prepareUpsert(entity: SyncEntity, id: string, payload: unknown): PreparedChange {
  const clean = sanitize(entity, payload);
  return {
    entity,
    entityId: id,
    op: 'upsert',
    payload: clean,
    hash: writeHash(entity, id, 'upsert', clean),
  };
}

export function prepareDelete(entity: SyncEntity, id: string): PreparedChange {
  return {
    entity,
    entityId: id,
    op: 'delete',
    payload: null,
    hash: writeHash(entity, id, 'delete', null),
  };
}

/**
 * Queue a change. Must be called inside a Dexie transaction that includes the
 * `outbox` and `syncMeta` tables.
 *
 * Coalescing: repeated edits to one record replace the queued change but keep
 * the *oldest* base hash, because that is still the server version the
 * combined edit was made against.
 */
export async function enqueue(change: PreparedChange): Promise<void> {
  const tx = Dexie.currentTransaction;
  if (!tx) {
    throw new Error('enqueue() must run inside a Dexie transaction');
  }

  const key = `${change.entity}:${change.entityId}`;
  const outbox = tx.table('outbox') as Table<OutboxItem, string>;
  const syncMeta = tx.table('syncMeta') as Table<SyncMetaRow, string>;

  const existing = await outbox.where('key').equals(key).toArray();
  const meta = await syncMeta.get(key);

  // A record deleted before it ever reached the server needs no tombstone.
  if (change.op === 'delete' && existing.length === 0 && !meta) {
    return;
  }

  const baseHash = existing.length > 0 ? existing[0].baseHash : (meta?.hash ?? null);

  await outbox.where('key').equals(key).delete();
  await outbox.put({
    id: newId('out'),
    key,
    entity: change.entity,
    entityId: change.entityId,
    op: change.op,
    payload: change.payload,
    baseHash,
    hash: change.hash,
    createdAt: new Date().toISOString(),
    attempts: 0,
    actorId: actorId(),
  });
}

export async function outboxCount(): Promise<number> {
  return db.outbox.count();
}
