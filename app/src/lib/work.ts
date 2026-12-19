import { db, newId } from '../db/db';
import type { Attendance, Person, Session, WorkOutput } from '../db/types';
import { attendanceHash } from './attendance';
import { effectiveLevel, evidenceOf, mergeEvidence } from './attestation';
import { actorId } from './auth/session';
import { enqueue, prepareUpsert } from './sync/outbox';

export interface WorkOutputInput {
  session: Session;
  person: Person;
  task: string;
  site: string;
  quantity: number;
  unit: string;
  note?: string;
  actor?: string;
}

function peersOf(evidence: { level: string; actorId: string }[]): string[] {
  return evidence.filter((e) => e.level === 'A1').map((e) => e.actorId);
}

/**
 * Record a measured work output and link it to the participant (A3).
 *
 * The attendance record is *merged*, not replaced: if the person already has
 * official attestation, the work output is added as supporting evidence and
 * Annex D rule 1 (weakest link wins) decides the displayed class. Writing A3
 * never upgrades a weaker record by itself.
 */
export async function recordWorkOutput(input: WorkOutputInput): Promise<WorkOutput> {
  const actor = input.actor ?? actorId();
  const now = new Date().toISOString();
  const { session, person } = input;

  if (!input.task.trim() || !input.site.trim()) {
    throw new Error('A work output needs a task and a site.');
  }
  if (!Number.isFinite(input.quantity) || input.quantity <= 0) {
    throw new Error('A work output needs a measured quantity above zero.');
  }
  if (!input.unit.trim()) {
    throw new Error('A work output needs a unit.');
  }

  const existing = await db.attendance
    .where('[sessionId+personId]')
    .equals([session.id, person.id])
    .first();

  const before = existing ? evidenceOf(existing) : [];
  const evidence = mergeEvidence(before, [{ level: 'A3', actorId: actor, at: now }]);
  const level = effectiveLevel(evidence) ?? 'A3';
  const channel = existing?.channel ?? 'agent';
  const createdAt = existing?.createdAt ?? now;

  const hash = await attendanceHash({
    personId: person.id,
    sessionId: session.id,
    level,
    channel,
    attestedBy: existing?.attestedBy,
    createdAt,
    peers: peersOf(evidence),
  });

  const output: WorkOutput = {
    id: newId('wo'),
    sessionId: session.id,
    villageId: session.villageId,
    personId: person.id,
    task: input.task.trim(),
    site: input.site.trim(),
    quantity: input.quantity,
    unit: input.unit.trim(),
    recordedBy: actor,
    createdAt: now,
    ...(input.note?.trim() ? { note: input.note.trim() } : {}),
  };

  const attendance: Attendance = {
    id: existing?.id ?? newId('att'),
    sessionId: session.id,
    villageId: session.villageId,
    personId: person.id,
    channel,
    level,
    attestedBy: existing?.attestedBy,
    attestedAt: existing?.attestedAt,
    assisted: existing?.assisted ?? true,
    capturedBy: existing?.capturedBy ?? actor,
    createdAt,
    syncState: 'pending',
    hash,
    evidence,
    workOutputId: output.id,
  };

  await db.transaction(
    'rw',
    [db.workOutputs, db.attendance, db.audit, db.outbox, db.syncMeta],
    async () => {
      await db.workOutputs.put(output);
      await enqueue(prepareUpsert('workOutput', output.id, output));

      await db.attendance.put(attendance);
      await enqueue(prepareUpsert('attendance', attendance.id, attendance));

      await db.audit.add({
        id: newId('aud'),
        actor,
        action: 'workoutput.create',
        entity: 'workOutput',
        entityId: output.id,
        at: now,
        meta: {
          sessionId: session.id,
          personId: person.id,
          task: output.task,
          quantity: output.quantity,
          unit: output.unit,
          attendanceLevel: level,
        },
      });
    },
  );

  return output;
}
