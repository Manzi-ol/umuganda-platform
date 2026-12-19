import Dexie, { type Table } from 'dexie';
import type {
  Attendance,
  Audit,
  AuditCheck,
  AuditEvent,
  DuplicateResolution,
  Household,
  OutboxItem,
  Person,
  Session,
  SyncConflict,
  SyncMetaRow,
  Village,
  WorkOutput,
} from './types';

export class UmugandaDB extends Dexie {
  villages!: Table<Village, string>;
  households!: Table<Household, string>;
  persons!: Table<Person, string>;
  sessions!: Table<Session, string>;
  attendance!: Table<Attendance, string>;
  audit!: Table<AuditEvent, string>;
  audits!: Table<Audit, string>;
  auditChecks!: Table<AuditCheck, string>;
  resolutions!: Table<DuplicateResolution, string>;
  outbox!: Table<OutboxItem, string>;
  syncMeta!: Table<SyncMetaRow, string>;
  syncConflicts!: Table<SyncConflict, string>;
  workOutputs!: Table<WorkOutput, string>;

  constructor() {
    super('umuganda');
    this.version(1).stores({
      villages: 'id, district',
      households: 'id, villageId',
      persons: 'id, villageId, householdId, nationalId, lastName',
      sessions: 'id, villageId, date, status',
      attendance: 'id, sessionId, personId, [sessionId+personId], syncState',
      audit: 'id, at, entity, entityId',
    });

    // v2 adds the integrity layer: spot audits, their checks, and identity
    // conflict resolutions.
    this.version(2).stores({
      villages: 'id, district',
      households: 'id, villageId',
      persons: 'id, villageId, householdId, nationalId, lastName',
      sessions: 'id, villageId, date, status',
      attendance: 'id, sessionId, personId, [sessionId+personId], syncState',
      audit: 'id, at, entity, entityId',
      audits: 'id, sessionId, villageId, status',
      auditChecks: 'id, auditId, personId, [auditId+personId]',
      resolutions: 'id, key, at',
    });

    // v3 adds the sync layer: a durable outbox, the last server version per
    // record, and conflicts awaiting a human decision.
    this.version(3).stores({
      villages: 'id, district',
      households: 'id, villageId',
      persons: 'id, villageId, householdId, nationalId, lastName',
      sessions: 'id, villageId, date, status',
      attendance: 'id, sessionId, personId, [sessionId+personId], syncState',
      audit: 'id, at, entity, entityId',
      audits: 'id, sessionId, villageId, status',
      auditChecks: 'id, auditId, personId, [auditId+personId]',
      resolutions: 'id, key, at',
      outbox: 'id, key, entity, createdAt',
      syncMeta: 'key',
      syncConflicts: 'id, key, at',
    });

    // v4 adds work outputs (A3) and the evidence list on attendance.
    this.version(4).stores({
      villages: 'id, district',
      households: 'id, villageId',
      persons: 'id, villageId, householdId, nationalId, lastName',
      sessions: 'id, villageId, date, status',
      attendance: 'id, sessionId, personId, [sessionId+personId], syncState',
      audit: 'id, at, entity, entityId',
      audits: 'id, sessionId, villageId, status',
      auditChecks: 'id, auditId, personId, [auditId+personId]',
      resolutions: 'id, key, at',
      outbox: 'id, key, entity, createdAt',
      syncMeta: 'key',
      syncConflicts: 'id, key, at',
      workOutputs: 'id, sessionId, personId, [sessionId+personId]',
    });

    // v5 puts the village on each attendance record. The server scopes writes
    // by village and fails closed when a record cannot be placed; deriving it
    // from the person would fail on a device whose roster has not synced yet.
    this.version(5)
      .stores({
        villages: 'id, district',
        households: 'id, villageId',
        persons: 'id, villageId, householdId, nationalId, lastName',
        sessions: 'id, villageId, date, status',
        attendance: 'id, sessionId, villageId, personId, [sessionId+personId], syncState',
        audit: 'id, at, entity, entityId',
        audits: 'id, sessionId, villageId, status',
        auditChecks: 'id, auditId, personId, [auditId+personId]',
        resolutions: 'id, key, at',
        outbox: 'id, key, entity, createdAt',
        syncMeta: 'key',
        syncConflicts: 'id, key, at',
        workOutputs: 'id, sessionId, personId, [sessionId+personId]',
      })
      .upgrade(async (tx) => {
        const sessions = await tx.table('sessions').toArray();
        const villages = new Map<string, string>(sessions.map((s) => [s.id, s.villageId]));
        await tx
          .table('attendance')
          .toCollection()
          .modify((row: { villageId?: string; sessionId: string }) => {
            if (!row.villageId) row.villageId = villages.get(row.sessionId) ?? '';
          });
      });
  }
}

export const db = new UmugandaDB();

export function newId(prefix: string): string {
  const uuid =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${uuid}`;
}
