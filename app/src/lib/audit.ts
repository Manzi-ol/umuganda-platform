import { db, newId } from '../db/db';
import type { Attendance, Audit, AuditCheck, Session } from '../db/types';
import { actorId } from './auth/session';
import { enqueue, prepareUpsert } from './sync/outbox';

/** How many attendance records a single spot audit verifies. */
export const SAMPLE_SIZE = 8;

/** A village is flagged when accuracy falls below this in consecutive audits. */
export const ACCURACY_THRESHOLD = 0.9;
export const CONSECUTIVE_FAILURES = 2;

/** Small deterministic PRNG (mulberry32) so samples are reproducible. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Stratified, reproducible sample. Input is sorted first so that the sample
 * depends only on the seed and the population, never on insertion order.
 */
export function buildSample(population: string[], seed: number, size = SAMPLE_SIZE): string[] {
  const arr = [...population].sort();
  const rnd = mulberry32(seed);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr.slice(0, Math.min(size, arr.length));
}

export interface Accuracy {
  checked: number;
  present: number;
  accuracy: number;
}

export function accuracyOf(checks: Pick<AuditCheck, 'present'>[]): Accuracy | null {
  const decided = checks.filter((c) => c.present !== null);
  if (decided.length === 0) return null;
  const present = decided.filter((c) => c.present === true).length;
  return { checked: decided.length, present, accuracy: present / decided.length };
}

export interface VillageIntegrity {
  completed: number;
  lastAccuracy?: number;
  failureStreak: number;
  flagged: boolean;
}

/** Flagging is derived from closed audits — never stored, so it cannot drift. */
export function villageIntegrity(audits: Audit[], villageId: string): VillageIntegrity {
  const closed = audits
    .filter((a) => a.villageId === villageId && a.status === 'closed' && typeof a.accuracy === 'number')
    .sort((a, b) => (b.closedAt ?? '').localeCompare(a.closedAt ?? ''));

  let streak = 0;
  for (const a of closed) {
    if ((a.accuracy ?? 1) < ACCURACY_THRESHOLD) streak++;
    else break;
  }

  return {
    completed: closed.length,
    lastAccuracy: closed[0]?.accuracy,
    failureStreak: streak,
    flagged: streak >= CONSECUTIVE_FAILURES,
  };
}

export async function startAudit(
  session: Session,
  records: Attendance[],
  actor = actorId(),
): Promise<string | null> {
  if (records.length === 0) return null;

  const seed = Math.floor(Math.random() * 2 ** 31);
  const sample = buildSample(
    records.map((r) => r.personId),
    seed,
  );

  const auditId = newId('aud');
  const now = new Date().toISOString();

  await db.transaction(
    'rw',
    [db.audits, db.auditChecks, db.audit, db.outbox, db.syncMeta],
    async () => {
      const audit = {
        id: auditId,
        sessionId: session.id,
        villageId: session.villageId,
        createdAt: now,
        createdBy: actor,
        seed,
        sampleSize: sample.length,
        status: 'open' as const,
      };
      await db.audits.put(audit);
      await enqueue(prepareUpsert('audit', auditId, audit));

      for (const personId of sample) {
        const check = {
          id: newId('chk'),
          auditId,
          personId,
          present: null,
        };
        await db.auditChecks.put(check);
        await enqueue(prepareUpsert('auditCheck', check.id, check));
      }

      await db.audit.add({
        id: newId('evt'),
        actor,
        action: 'audit.start',
        entity: 'audit',
        entityId: auditId,
        at: now,
        meta: { sessionId: session.id, sampleSize: sample.length, seed },
      });
    },
  );

  return auditId;
}

export async function recordCheck(
  check: AuditCheck,
  present: boolean,
  actor = actorId(),
): Promise<void> {
  const next: AuditCheck = {
    ...check,
    present,
    checkedAt: new Date().toISOString(),
    checkedBy: actor,
  };
  await db.transaction(
    'rw',
    [db.auditChecks, db.outbox, db.syncMeta],
    async () => {
      await db.auditChecks.put(next);
      await enqueue(prepareUpsert('auditCheck', next.id, next));
    },
  );
}

export async function closeAudit(auditId: string, actor = actorId()): Promise<Accuracy | null> {
  const checks = await db.auditChecks.where('auditId').equals(auditId).toArray();
  const result = accuracyOf(checks);
  if (!result) return null;

  await db.transaction('rw', [db.audits, db.audit, db.outbox, db.syncMeta], async () => {
    const audit = await db.audits.get(auditId);
    if (!audit) return;
    const closed = {
      ...audit,
      status: 'closed' as const,
      closedAt: new Date().toISOString(),
      checkedCount: result.checked,
      presentCount: result.present,
      accuracy: result.accuracy,
    };
    await db.audits.put(closed);
    await enqueue(prepareUpsert('audit', auditId, closed));
    await db.audit.add({
      id: newId('evt'),
      actor,
      action: 'audit.close',
      entity: 'audit',
      entityId: auditId,
      at: new Date().toISOString(),
      meta: { ...result },
    });
  });

  return result;
}
