import { db, newId } from '../db/db';
import type { Person } from '../db/types';
import { actorId } from './auth/session';
import { enqueue, prepareUpsert } from './sync/outbox';

export type DuplicateReason = 'national_id' | 'name_household';

export interface DuplicateGroup {
  key: string;
  reason: DuplicateReason;
  personIds: string[];
  label: string;
}

function groupKey(reason: DuplicateReason, ids: string[]): string {
  return `${reason}:${[...ids].sort().join('|')}`;
}

/**
 * Candidate duplicates among active people.
 *
 * Two signals only, and both are conservative:
 *  - the same national ID on two records (near-certain duplicate);
 *  - the same name, household and birth year (probable duplicate).
 *
 * This is a review queue, not an automatic merge. See proposal Annex C.
 */
export function findDuplicates(persons: Person[], resolved: Set<string>): DuplicateGroup[] {
  const active = persons.filter((p) => p.status !== 'archived');
  const groups: DuplicateGroup[] = [];
  const seen = new Set<string>();

  const push = (reason: DuplicateReason, members: Person[], label: string) => {
    if (members.length < 2) return;
    const ids = members.map((m) => m.id);
    const key = groupKey(reason, ids);
    if (seen.has(key) || resolved.has(key)) return;
    seen.add(key);
    groups.push({ key, reason, personIds: ids, label });
  };

  const byNid = new Map<string, Person[]>();
  for (const p of active) {
    if (!p.nationalId) continue;
    const list = byNid.get(p.nationalId) ?? [];
    list.push(p);
    byNid.set(p.nationalId, list);
  }
  for (const [nid, members] of byNid) {
    push('national_id', members, `Same national ID · ${nid}`);
  }

  const byName = new Map<string, Person[]>();
  for (const p of active) {
    const key = [
      p.lastName.toLowerCase().trim(),
      p.firstName.toLowerCase().trim(),
      p.householdId,
      p.birthYear ?? '',
    ].join('|');
    const list = byName.get(key) ?? [];
    list.push(p);
    byName.set(key, list);
  }
  for (const [, members] of byName) {
    push(
      'name_household',
      members,
      `Same name and household · ${members[0].firstName} ${members[0].lastName}`,
    );
  }

  return groups.sort((a, b) => b.personIds.length - a.personIds.length);
}

export async function dismissDuplicates(
  key: string,
  villageId: string,
  actor = actorId(),
): Promise<void> {
  const resolution = {
    id: newId('res'),
    key,
    villageId,
    keptPersonId: '',
    archivedPersonIds: [],
    at: new Date().toISOString(),
    actor,
  };
  await db.transaction(
    'rw',
    [db.resolutions, db.outbox, db.syncMeta],
    async () => {
      await db.resolutions.put(resolution);
      await enqueue(prepareUpsert('resolution', resolution.id, resolution));
    },
  );
}

/**
 * Merge: keep `keepId`, archive the rest, and backfill any field the kept
 * record is missing. Attendance is deliberately NOT reassigned — a person who
 * was recorded in a past session stays attached to that record. Merging is a
 * forward-looking fix to the roster, not a rewrite of history.
 */
export async function mergePersons(
  keepId: string,
  otherIds: string[],
  key: string,
  actor = actorId(),
): Promise<void> {
  await db.transaction(
    'rw',
    [db.persons, db.resolutions, db.audit, db.outbox, db.syncMeta],
    async () => {
      const keep = await db.persons.get(keepId);
      if (!keep) return;

      const others = (await db.persons.bulkGet(otherIds)).filter(
        (p): p is Person => Boolean(p),
      );

      const merged: Person = { ...keep };
      for (const o of others) {
        // The national ID is an identity attribute held by the register
        // (Annex B). Merging local records may fill contact fields, but it
        // must not create or change a national ID — that routes through NIDA.
        merged.msisdn ??= o.msisdn;
        merged.birthYear ??= o.birthYear;
        merged.disability = merged.disability || o.disability;
      }

      await db.persons.put(merged);
      await enqueue(prepareUpsert('person', merged.id, merged));
      for (const o of others) {
        const archived = { ...o, status: 'archived' } as Person;
        await db.persons.put(archived);
        await enqueue(prepareUpsert('person', archived.id, archived));
      }

      const resolution = {
        id: newId('res'),
        key,
        villageId: keep.villageId,
        keptPersonId: keepId,
        archivedPersonIds: others.map((o) => o.id),
        at: new Date().toISOString(),
        actor,
      };
      await db.resolutions.put(resolution);
      await enqueue(prepareUpsert('resolution', resolution.id, resolution));

      await db.audit.add({
        id: newId('evt'),
        actor,
        action: 'person.merge',
        entity: 'person',
        entityId: keepId,
        at: new Date().toISOString(),
        meta: { archived: others.map((o) => o.id), key },
      });
    },
  );
}
