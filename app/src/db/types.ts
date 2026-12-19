/**
 * Domain types — aligned with Annex C of the investment proposal.
 *
 * Two rules from the proposal are encoded structurally here:
 *  1. Residency, not identity, is the binding key: every person sits in a
 *     household in a village. `nationalId` is an *optional attribute*.
 *  2. Attendance is never stored without its attestation level.
 */

export type Sex = 'F' | 'M';

/** A0 self-declaration · A1 peer · A2 official · A3 work-output · A4 spot audit */
export type AttestationLevel = 'A0' | 'A1' | 'A2' | 'A3' | 'A4';

export type Channel = 'ussd' | 'android' | 'web' | 'agent';

export type SyncState = 'pending' | 'synced' | 'conflict';

export interface Village {
  id: string;
  name: string;
  cellId: string;
  cell: string;
  sectorId: string;
  sector: string;
  districtId: string;
  district: string;
  provinceId: string;
  province: string;
}

export interface Household {
  id: string;
  villageId: string;
  headPersonId?: string;
}

export interface Person {
  id: string;
  /** Optional by design: unregistered participants must remain representable. */
  nationalId?: string;
  firstName: string;
  lastName: string;
  sex: Sex;
  birthYear?: number;
  disability: boolean;
  /** Exempt participants are recorded as exempt, never as absent. */
  exemption?: 'none' | 'age' | 'disability' | 'duty' | 'other';
  msisdn?: string;
  villageId: string;
  householdId: string;
  /** Archived people stay in the historical record but leave the live roster. */
  status?: 'active' | 'archived';
}

export type SessionStatus = 'planned' | 'open' | 'closed';

export interface Session {
  id: string;
  villageId: string;
  /** ISO date, e.g. 2026-12-26 */
  date: string;
  startTime: string;
  endTime: string;
  status: SessionStatus;
  expectedParticipants?: number;
}

export interface Attendance {
  id: string;
  sessionId: string;
  /**
   * Village the record belongs to. Required for scoping: the server refuses a
   * write it cannot place inside an officer's villages rather than guessing
   * from the person, who may not have reached the server yet.
   */
  villageId: string;
  personId: string;
  channel: Channel;
  level: AttestationLevel;
  attestedBy?: string;
  attestedAt?: string;
  /** True when a facilitator captured on the participant's behalf. */
  assisted: boolean;
  /**
   * The officer who captured this record on this device. The server refuses a
   * write whose capture is attributed to a different officer than the session,
   * so a queue left by one officer cannot be filed under another's name.
   */
  capturedBy?: string;
  createdAt: string;
  syncState: SyncState;
  /** Content hash, recomputed on sync (proposal §6.6). */
  hash?: string;
  /**
   * Supporting evidence, weakest-link authoritative (Annex D rule 1).
   * `level` is the materialised result of this list; older records without
   * evidence fall back to their stored level.
   */
  evidence?: Evidence[];
  /** The work output this record is linked to, when A3 applies. */
  workOutputId?: string;
}

/** A measured work output (A3). Photographs are deliberately out of scope. */
export interface WorkOutput {
  id: string;
  sessionId: string;
  villageId: string;
  personId: string;
  /** What was done, e.g. "Road maintenance". */
  task: string;
  /** Where, e.g. "Nyamabuye feeder road, sector 3". */
  site: string;
  quantity: number;
  /** Free-text unit: metres, trees, sacks, tonnes… */
  unit: string;
  recordedBy: string;
  createdAt: string;
  note?: string;
}

export interface AuditEvent {
  id: string;
  actor: string;
  action: string;
  entity: string;
  entityId: string;
  at: string;
  meta?: Record<string, unknown>;
}

/** A spot audit (attestation level A4) over a sampled subset of one session. */
export interface Audit {
  id: string;
  sessionId: string;
  villageId: string;
  createdAt: string;
  createdBy: string;
  /** Sampling seed, stored so the sample can be reproduced and defended. */
  seed: number;
  sampleSize: number;
  status: 'open' | 'closed';
  closedAt?: string;
  checkedCount?: number;
  presentCount?: number;
  accuracy?: number;
}

export interface AuditCheck {
  id: string;
  auditId: string;
  personId: string;
  /** null = not yet checked. */
  present: boolean | null;
  checkedAt?: string;
  checkedBy?: string;
}

/** A resolved identity conflict, so the queue does not resurface it. */
export interface DuplicateResolution {
  id: string;
  key: string;
  /** Village the conflict belongs to; the server scopes writes by it. */
  villageId: string;
  keptPersonId: string;
  archivedPersonIds: string[];
  at: string;
  actor: string;
}

/** Supporting evidence for a single attendance record (Annex D rule 1). */
export interface Evidence {
  level: AttestationLevel;
  actorId: string;
  at?: string;
}

/* ------------------------------------------------------------------ *
 * Sync (M3)
 * ------------------------------------------------------------------ */

export type SyncEntity =
  | 'person'
  | 'household'
  | 'attendance'
  | 'audit'
  | 'auditCheck'
  | 'resolution'
  | 'workOutput';

/**
 * A queued local change. The payload is snapshotted at queue time so a later
 * edit cannot rewrite what is about to be sent, and `baseHash` records the
 * server version this edit was made against — the basis for optimistic
 * concurrency, never last-write-wins.
 */
export interface OutboxItem {
  id: string;
  /** `${entity}:${entityId}` */
  key: string;
  entity: SyncEntity;
  entityId: string;
  op: 'upsert' | 'delete';
  payload: unknown;
  baseHash: string | null;
  hash: string;
  createdAt: string;
  attempts: number;
  /**
   * Who captured the change. A device can be handed from one officer to
   * another; a queued change must not be filed under the next session.
   */
  actorId?: string;
  lastError?: string;
}

/** The last change the server acknowledged for a record. */
export interface SyncMetaRow {
  key: string;
  hash: string;
  seq: number;
}

export type ConflictReason = 'stale' | 'local_pending' | 'rejected';

/** A record whose local and server versions disagree. Never auto-resolved. */
export interface SyncConflict {
  id: string;
  key: string;
  entity: SyncEntity;
  entityId: string;
  localPayload: unknown;
  remotePayload: unknown;
  remoteHash: string | null;
  remoteSeq: number | null;
  reason: ConflictReason;
  detail?: string;
  at: string;
}
