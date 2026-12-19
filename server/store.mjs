import { createHash, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { classOf } from './attestation.mjs';
import { stableStringify } from './canonical.mjs';
import { hashPassword, verifyPassword } from './officers.mjs';
import { attendancePermissionError, can, ENTITY_PERMISSION, ROLES } from './roles.mjs';
import {
  cellMeta,
  isValidTarget,
  sectorMeta,
  targetVillageIds,
  villageLabel,
  villageMeta,
} from './geography.mjs';

/**
 * Reference sync store.
 *
 * This is deliberately boring: one SQLite file, an append-only change log, and
 * a current-state table for optimistic concurrency. The HTTP contract is the
 * part that matters — server/schema.postgres.sql is the deployment equivalent
 * for a Postgres instance inside Rwanda.
 *
 * Guarantees encoded here (proposal §6.6):
 *  - Every write carries a content hash. The server recomputes it and rejects
 *    anything that does not match, so a modified payload cannot masquerade as
 *    an old one.
 *  - Writes are optimistic-concurrency, not last-write-wins. A stale write is
 *    rejected and returned as a conflict for a human to resolve.
 *  - Retries are idempotent: the same record with the same hash is a duplicate,
 *    not a new fact.
 *  - The change log is hash-chained, so silent edits to the database are
 *    detectable.
 */

export const ENTITIES = new Set([
  'person',
  'household',
  'attendance',
  'audit',
  'auditCheck',
  'resolution',
  'workOutput',
]);

const SCHEMA = `
CREATE TABLE IF NOT EXISTS devices (
  id          TEXT PRIMARY KEY,
  first_seen  TEXT NOT NULL,
  last_seen   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS officers (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  role          TEXT NOT NULL,
  scope_level   TEXT NOT NULL,
  scope_label   TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'active',
  created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS officer_villages (
  officer_id TEXT NOT NULL,
  village_id TEXT NOT NULL,
  PRIMARY KEY (officer_id, village_id)
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT PRIMARY KEY,
  officer_id  TEXT NOT NULL,
  device_id   TEXT NOT NULL,
  issued_at   TEXT NOT NULL,
  last_seen   TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  revoked_at  TEXT
);

CREATE TABLE IF NOT EXISTS entities (
  entity      TEXT NOT NULL,
  entity_id   TEXT NOT NULL,
  payload     TEXT,
  hash        TEXT NOT NULL,
  deleted     INTEGER NOT NULL DEFAULT 0,
  seq         INTEGER NOT NULL,
  village_id  TEXT,
  PRIMARY KEY (entity, entity_id)
);

CREATE TABLE IF NOT EXISTS changes (
  seq         INTEGER PRIMARY KEY AUTOINCREMENT,
  entity      TEXT NOT NULL,
  entity_id   TEXT NOT NULL,
  op          TEXT NOT NULL,
  payload     TEXT,
  hash        TEXT NOT NULL,
  device_id   TEXT NOT NULL,
  actor_id    TEXT NOT NULL DEFAULT 'unknown',
  village_id  TEXT,
  server_ts   TEXT NOT NULL,
  chain       TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS changes_seq ON changes(seq);

-- M5: a scheduled roster feed per village. A feed is an addition-only source:
-- clients apply rows they do not already hold and never overwrite a local edit.
CREATE TABLE IF NOT EXISTS roster_feeds (
  village_id  TEXT PRIMARY KEY,
  version     INTEGER NOT NULL,
  csv         TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  updated_by  TEXT NOT NULL
);

-- M11: public information. Announcements are server-authoritative governance
-- acts, not device-local records: a public notice must not exist only on one
-- phone. A NULL cell_id means the whole sector.
CREATE TABLE IF NOT EXISTS announcements (
  id              TEXT PRIMARY KEY,
  sector_id       TEXT NOT NULL,
  cell_id         TEXT,
  title           TEXT NOT NULL,
  body            TEXT NOT NULL,
  kind            TEXT NOT NULL DEFAULT 'notice',
  event_date      TEXT,
  status          TEXT NOT NULL DEFAULT 'published',
  created_by      TEXT NOT NULL,
  created_by_name TEXT NOT NULL,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  archived_at     TEXT
);

CREATE INDEX IF NOT EXISTS announcements_target ON announcements(sector_id, cell_id, status);

-- M11: fines for unjustified absence. Proposed by a leader, decided by a
-- different officer; never generated automatically. One fine per person per
-- session, whatever its later status.
CREATE TABLE IF NOT EXISTS fines (
  id              TEXT PRIMARY KEY,
  session_id      TEXT NOT NULL,
  session_date    TEXT NOT NULL,
  person_id       TEXT NOT NULL,
  person_name     TEXT NOT NULL,
  village_id      TEXT NOT NULL,
  village_label   TEXT NOT NULL,
  sector_id       TEXT NOT NULL,
  cell_id         TEXT NOT NULL,
  reason          TEXT NOT NULL,
  amount_rwf      INTEGER NOT NULL,
  status          TEXT NOT NULL DEFAULT 'proposed',
  proposed_by     TEXT NOT NULL,
  proposed_by_name TEXT NOT NULL,
  proposed_at     TEXT NOT NULL,
  decided_by      TEXT,
  decided_by_name TEXT,
  decided_at      TEXT,
  decision_note   TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS fines_once ON fines(session_id, person_id);
CREATE INDEX IF NOT EXISTS fines_scope ON fines(village_id, status);

-- M11: a plain audit trail for governance acts (setup, officers, notices,
-- fines). Separate from the hash-chained sync log, which covers records.
CREATE TABLE IF NOT EXISTS governance (
  seq         INTEGER PRIMARY KEY AUTOINCREMENT,
  action      TEXT NOT NULL,
  subject     TEXT NOT NULL,
  subject_id  TEXT NOT NULL,
  actor_id    TEXT NOT NULL,
  actor_name  TEXT NOT NULL,
  detail      TEXT,
  at          TEXT NOT NULL
);
`;

export function sha256Hex(input) {
  return createHash('sha256').update(input, 'utf8').digest('hex');
}

/** The hash a client must have computed for this exact write. */
export function writeHash(entity, id, op, payload) {
  return sha256Hex(stableStringify({ entity, id, op, payload: payload ?? null }));
}

export class Store {
  constructor(dbPath = ':memory:') {
    this.db = new DatabaseSync(dbPath);
    if (dbPath !== ':memory:') {
      this.db.exec('PRAGMA journal_mode = WAL');
    }
    this.db.exec('PRAGMA foreign_keys = ON');
    this.db.exec(SCHEMA);
    // Databases created before M4 predate attribution and scoping columns.
    this.ensureColumn('entities', 'village_id', 'TEXT');
    this.ensureColumn('changes', 'actor_id', "TEXT NOT NULL DEFAULT 'unknown'");
    this.ensureColumn('changes', 'village_id', 'TEXT');
  }

  ensureColumn(table, column, definition) {
    const columns = this.db.prepare(`PRAGMA table_info(${table})`).all();
    if (!columns.some((c) => c.name === column)) {
      this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  }

  close() {
    this.db.close();
  }

  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const out = fn();
      this.db.exec('COMMIT');
      return out;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  touchDevice(deviceId) {
    if (!deviceId) return;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO devices(id, first_seen, last_seen) VALUES(?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET last_seen = excluded.last_seen`,
      )
      .run(deviceId, now, now);
  }

  /* ---------------------------------------------------------------- *
   * Officers and sessions (M4)
   * ---------------------------------------------------------------- */

  /**
   * Provision an officer. Refuses to overwrite an existing id so that a
   * restart cannot silently reset a password.
   */
  createOfficer({ id, name, role, scopeLevel, scopeLabel, password, villages }) {
    const existing = this.getOfficer(id);
    if (existing) return false;
    this.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO officers(id, name, role, scope_level, scope_label, password_hash, status, created_at)
           VALUES(?, ?, ?, ?, ?, ?, 'active', ?)`,
        )
        .run(id, name, role, scopeLevel, scopeLabel, hashPassword(password), new Date().toISOString());
      if (Array.isArray(villages)) {
        const insert = this.db.prepare(
          'INSERT OR IGNORE INTO officer_villages(officer_id, village_id) VALUES(?, ?)',
        );
        for (const village of villages) insert.run(id, village);
      }
    });
    return true;
  }

  getOfficer(id) {
    return this.db
      .prepare(
        `SELECT id, name, role, scope_level, scope_label, password_hash, status
         FROM officers WHERE id = ?`,
      )
      .get(id);
  }

  officerCount() {
    return Number(this.db.prepare('SELECT COUNT(*) AS n FROM officers').get().n);
  }

  officerVillages(id) {
    const row = this.db
      .prepare('SELECT scope_level FROM officers WHERE id = ?')
      .get(id);
    if (!row || row.scope_level === 'national') return null;
    return this.db
      .prepare('SELECT village_id FROM officer_villages WHERE officer_id = ? ORDER BY village_id')
      .all(id)
      .map((r) => r.village_id);
  }

  verifyOfficerPassword(loginId, password) {
    const officer = this.getOfficer(loginId);
    if (!officer || officer.status !== 'active') {
      // Still run a hash so an unknown id costs the same time as a known one.
      verifyPassword(password, 'scrypt$0000$00');
      return null;
    }
    if (!verifyPassword(password, officer.password_hash)) return null;
    return officer;
  }

  setOfficerStatus(id, status) {
    this.db.prepare('UPDATE officers SET status = ? WHERE id = ?').run(status, id);
    if (status !== 'active') this.revokeOfficerSessions(id);
  }

  setOfficerPassword(id, password) {
    this.db
      .prepare('UPDATE officers SET password_hash = ? WHERE id = ?')
      .run(hashPassword(password), id);
    this.revokeOfficerSessions(id);
  }

  /** Issue an opaque session token. Only its SHA-256 is stored. */
  issueSession(officerId, deviceId, ttlMs, nowMs = Date.now()) {
    const token = randomBytes(32).toString('base64url');
    const now = new Date(nowMs);
    const expires = new Date(now.getTime() + ttlMs);
    this.db
      .prepare(
        `INSERT INTO sessions(token_hash, officer_id, device_id, issued_at, last_seen, expires_at, revoked_at)
         VALUES(?, ?, ?, ?, ?, ?, NULL)`,
      )
      .run(
        sha256Hex(token),
        officerId,
        deviceId,
        now.toISOString(),
        now.toISOString(),
        expires.toISOString(),
      );
    this.touchDevice(deviceId);
    return { token, expiresAt: expires.toISOString() };
  }

  /**
   * Resolve a bearer token. Returns `{ error }` rather than throwing so the
   * HTTP layer can distinguish expired from unauthorised.
   */
  resolveSession(token, { now = Date.now(), idleTtlMs = 30 * 60 * 1000 } = {}) {
    if (!token) return { error: 'unauthorized' };
    const row = this.db
      .prepare(
        `SELECT s.token_hash, s.officer_id, s.device_id, s.issued_at, s.last_seen, s.expires_at, s.revoked_at,
                o.name, o.role, o.scope_level, o.scope_label, o.status
         FROM sessions s JOIN officers o ON o.id = s.officer_id
         WHERE s.token_hash = ?`,
      )
      .get(sha256Hex(token));

    if (!row) return { error: 'unauthorized' };
    if (row.revoked_at) return { error: 'revoked' };
    if (row.status !== 'active') return { error: 'disabled' };
    if (Date.parse(row.expires_at) <= now) return { error: 'expired' };
    if (Date.parse(row.last_seen) + idleTtlMs <= now) return { error: 'idle' };

    this.db
      .prepare('UPDATE sessions SET last_seen = ? WHERE token_hash = ?')
      .run(new Date(now).toISOString(), row.token_hash);

    return {
      officer: {
        id: row.officer_id,
        name: row.name,
        role: row.role,
        scopeLevel: row.scope_level,
        scopeLabel: row.scope_label,
      },
      deviceId: row.device_id,
      expiresAt: row.expires_at,
      villages: this.officerVillages(row.officer_id),
    };
  }

  revokeSession(token) {
    this.db
      .prepare('UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL')
      .run(new Date().toISOString(), sha256Hex(token));
  }

  revokeOfficerSessions(officerId) {
    this.db
      .prepare('UPDATE sessions SET revoked_at = ? WHERE officer_id = ? AND revoked_at IS NULL')
      .run(new Date().toISOString(), officerId);
  }

  /* ---------------------------------------------------------------- *
   * M11: first-run setup and officer administration
   * ---------------------------------------------------------------- */

  needsSetup() {
    return this.officerCount() === 0;
  }

  /**
   * The one account that can create the rest. Only the first caller succeeds;
   * after that the endpoint closes for good. A pilot operator should complete
   * this before exposing the server, or set UMUGANDA_SETUP_TOKEN.
   */
  createSuperAdmin({ id, name, password }) {
    if (!this.needsSetup()) return { status: 'already_setup' };
    const loginId = String(id ?? '').trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9_.-]{2,31}$/.test(loginId)) {
      return { status: 'invalid', reason: 'invalid_id' };
    }
    if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 80) {
      return { status: 'invalid', reason: 'invalid_name' };
    }
    if (typeof password !== 'string' || password.length < 8 || password.length > 200) {
      return { status: 'invalid', reason: 'weak_password' };
    }
    const created = this.createOfficer({
      id: loginId,
      name: name.trim(),
      role: 'super_admin',
      scopeLevel: 'national',
      scopeLabel: 'National (MINALOC)',
      password,
      villages: null,
    });
    if (!created) return { status: 'already_setup' };
    this.logGovernance({
      action: 'setup.completed',
      subject: 'officer',
      subjectId: loginId,
      actorId: loginId,
      actorName: name.trim(),
    });
    return { status: 'created', officer: this.officerRow(loginId) };
  }

  officerRow(id) {
    const row = this.getOfficer(id);
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      role: row.role,
      scopeLevel: row.scope_level,
      scopeLabel: row.scope_label,
      status: row.status,
    };
  }

  listOfficers() {
    return this.db
      .prepare(
        `SELECT id, name, role, scope_level, scope_label, status, created_at
         FROM officers ORDER BY created_at ASC, id ASC`,
      )
      .all()
      .map((row) => ({
        id: row.id,
        name: row.name,
        role: row.role,
        scopeLevel: row.scope_level,
        scopeLabel: row.scope_label,
        status: row.status,
        createdAt: row.created_at,
      }));
  }

  /**
   * Provision a named officer. The role and the scope level must agree, so an
   * account cannot be labelled "sector" while holding a single village.
   */
  provisionOfficer({ id, name, role, scopeLevel, scopeLabel, villages, password, actorId, actorName }) {
    const loginId = String(id ?? '').trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9_.-]{2,31}$/.test(loginId)) {
      return { status: 'invalid', reason: 'invalid_id' };
    }
    if (!ROLES.includes(role) || role === 'super_admin') {
      return { status: 'invalid', reason: 'invalid_role' };
    }
    if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 80) {
      return { status: 'invalid', reason: 'invalid_name' };
    }
    if (typeof password !== 'string' || password.length < 8 || password.length > 200) {
      return { status: 'invalid', reason: 'weak_password' };
    }

    const expectedRole = {
      village: 'village_official',
      sector: 'sector_official',
      district: 'district_official',
      national: 'national_admin',
    }[scopeLevel];
    if (!expectedRole || expectedRole !== role) {
      return { status: 'invalid', reason: 'role_scope_mismatch' };
    }

    let list = null;
    let defaultLabel = 'National (MINALOC)';
    if (scopeLevel !== 'national') {
      if (!Array.isArray(villages) || villages.length === 0) {
        return { status: 'invalid', reason: 'villages_required' };
      }
      list = [...new Set(villages.map((value) => String(value)))];
      const unknown = list.find((village) => !villageMeta(village));
      if (unknown) return { status: 'invalid', reason: 'unknown_village', village: unknown };
      const first = villageMeta(list[0]);
      defaultLabel =
        scopeLevel === 'village'
          ? `${first.name} village`
          : scopeLevel === 'sector'
            ? `${first.sector} sector`
            : `${first.district} district`;
    }

    const label = String(scopeLabel ?? '').trim() || defaultLabel;
    const created = this.createOfficer({
      id: loginId,
      name: name.trim(),
      role,
      scopeLevel,
      scopeLabel: label,
      password,
      villages: list,
    });
    if (!created) return { status: 'exists' };

    this.logGovernance({
      action: 'officer.created',
      subject: 'officer',
      subjectId: loginId,
      actorId,
      actorName,
      detail: { role, scopeLevel, scopeLabel: label, villages: list?.length ?? null },
    });
    return { status: 'created', officer: this.officerRow(loginId) };
  }

  /** Disabling the last active super admin would lock the programme out. */
  setOfficerStatusChecked(id, status, { actorId, actorName }) {
    if (status !== 'active' && status !== 'disabled') {
      return { status: 'invalid', reason: 'invalid_status' };
    }
    const officer = this.getOfficer(id);
    if (!officer) return { status: 'missing' };
    if (id === actorId && status === 'disabled') {
      return { status: 'refused', reason: 'self_disable' };
    }
    if (status === 'disabled' && officer.role === 'super_admin') {
      const active = Number(
        this.db
          .prepare("SELECT COUNT(*) AS n FROM officers WHERE role = 'super_admin' AND status = 'active'")
          .get().n,
      );
      if (active <= 1) return { status: 'refused', reason: 'last_super_admin' };
    }
    this.setOfficerStatus(id, status);
    this.logGovernance({
      action: status === 'active' ? 'officer.reactivated' : 'officer.disabled',
      subject: 'officer',
      subjectId: id,
      actorId,
      actorName,
    });
    return { status: 'updated', officer: this.officerRow(id) };
  }

  resetOfficerPasswordChecked(id, password, { actorId, actorName }) {
    if (typeof password !== 'string' || password.length < 8 || password.length > 200) {
      return { status: 'invalid', reason: 'weak_password' };
    }
    if (!this.getOfficer(id)) return { status: 'missing' };
    this.setOfficerPassword(id, password);
    this.logGovernance({
      action: 'officer.password_reset',
      subject: 'officer',
      subjectId: id,
      actorId,
      actorName,
    });
    return { status: 'updated' };
  }

  /* ---------------------------------------------------------------- *
   * M11: public announcements
   * ---------------------------------------------------------------- */

  announcementRow(row) {
    if (!row) return null;
    const sector = sectorMeta(row.sector_id);
    const cell = row.cell_id ? cellMeta(row.cell_id) : null;
    return {
      id: row.id,
      sectorId: row.sector_id,
      cellId: row.cell_id,
      // Names are returned for display only; scope checks use the ids.
      sector: sector?.name ?? row.sector_id,
      cell: cell?.name ?? null,
      district: sector?.district ?? '',
      province: sector?.province ?? '',
      title: row.title,
      body: row.body,
      kind: row.kind,
      eventDate: row.event_date,
      status: row.status,
      createdBy: row.created_by,
      createdByName: row.created_by_name,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      archivedAt: row.archived_at,
    };
  }

  getAnnouncementRow(id) {
    return this.db.prepare('SELECT * FROM announcements WHERE id = ?').get(id) ?? null;
  }

  listAnnouncements({
    sectorId = null,
    cellId = null,
    includeSectorWide = false,
    includeArchived = false,
    sectors = null,
    limit = 100,
  } = {}) {
    const where = [];
    const args = [];
    if (sectorId) {
      where.push('sector_id = ?');
      args.push(sectorId);
    }
    if (Array.isArray(sectors)) {
      if (sectors.length === 0) return [];
      where.push(`sector_id IN (${sectors.map(() => '?').join(', ')})`);
      args.push(...sectors);
    }
    if (cellId !== null && cellId !== undefined) {
      if (includeSectorWide) {
        where.push('(cell_id = ? OR cell_id IS NULL)');
      } else {
        where.push('cell_id = ?');
      }
      args.push(cellId);
    }
    if (!includeArchived) where.push("status = 'published'");

    const rows = this.db
      .prepare(
        `SELECT * FROM announcements
         ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
         ORDER BY created_at DESC LIMIT ?`,
      )
      .all(...args, Math.min(Math.max(Number(limit) || 100, 1), 200));
    return rows.map((row) => this.announcementRow(row));
  }

  publishAnnouncement(
    { sectorId, cellId = null, title, body, kind = 'notice', eventDate = null, actorId, actorName },
    { villages = null } = {},
  ) {
    const cleanSector = String(sectorId ?? '').trim();
    const cleanCell = cellId === null || cellId === undefined || cellId === '' ? null : String(cellId).trim();
    if (!isValidTarget(cleanSector, cleanCell)) {
      return { status: 'invalid', reason: 'unknown_target' };
    }

    const cleanTitle = String(title ?? '').trim();
    const cleanBody = String(body ?? '').trim();
    if (cleanTitle.length < 3 || cleanTitle.length > 120) {
      return { status: 'invalid', reason: 'invalid_title' };
    }
    if (cleanBody.length < 3 || cleanBody.length > 2000) {
      return { status: 'invalid', reason: 'invalid_body' };
    }
    if (kind !== 'notice' && kind !== 'schedule') {
      return { status: 'invalid', reason: 'invalid_kind' };
    }

    let date = null;
    if (kind === 'schedule') {
      date = String(eventDate ?? '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) {
        return { status: 'invalid', reason: 'date_required' };
      }
    }

    // You may address only an audience you fully cover. A cell officer cannot
    // publish to the whole sector, even though they can see it.
    if (Array.isArray(villages)) {
      const audience = targetVillageIds(cleanSector, cleanCell);
      const allowed = new Set(villages);
      if (!audience.every((village) => allowed.has(village))) {
        return { status: 'refused', reason: 'out_of_scope' };
      }
    }

    const id = `ann_${randomBytes(6).toString('hex')}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO announcements(id, sector_id, cell_id, title, body, kind, event_date, status,
           created_by, created_by_name, created_at, updated_at, archived_at)
         VALUES(?, ?, ?, ?, ?, ?, ?, 'published', ?, ?, ?, ?, NULL)`,
      )
      .run(id, cleanSector, cleanCell, cleanTitle, cleanBody, kind, date, actorId, actorName, now, now);

    this.logGovernance({
      action: 'announcement.published',
      subject: 'announcement',
      subjectId: id,
      actorId,
      actorName,
      detail: { sectorId: cleanSector, cellId: cleanCell, kind, eventDate: date },
    });

    return { status: 'published', announcement: this.announcementRow(this.getAnnouncementRow(id)) };
  }

  archiveAnnouncement(id, { actorId, actorName }, { villages = null } = {}) {
    const row = this.getAnnouncementRow(id);
    if (!row) return { status: 'missing' };
    if (row.status !== 'published') return { status: 'already_archived' };
    if (Array.isArray(villages)) {
      const audience = targetVillageIds(row.sector_id, row.cell_id);
      const allowed = new Set(villages);
      if (!audience.every((village) => allowed.has(village))) {
        return { status: 'refused', reason: 'out_of_scope' };
      }
    }
    const now = new Date().toISOString();
    this.db
      .prepare("UPDATE announcements SET status = 'archived', archived_at = ?, updated_at = ? WHERE id = ?")
      .run(now, now, id);
    this.logGovernance({
      action: 'announcement.archived',
      subject: 'announcement',
      subjectId: id,
      actorId,
      actorName,
    });
    return { status: 'archived', announcement: this.announcementRow(this.getAnnouncementRow(id)) };
  }

  /* ---------------------------------------------------------------- *
   * M11: fines for unjustified absence
   * ---------------------------------------------------------------- */

  fineRow(row) {
    if (!row) return null;
    return {
      id: row.id,
      sessionId: row.session_id,
      sessionDate: row.session_date,
      personId: row.person_id,
      personName: row.person_name,
      villageId: row.village_id,
      villageLabel: row.village_label,
      sectorId: row.sector_id,
      cellId: row.cell_id,
      sector: sectorMeta(row.sector_id)?.name ?? row.sector_id,
      cell: cellMeta(row.cell_id)?.name ?? row.cell_id,
      reason: row.reason,
      amountRwf: Number(row.amount_rwf),
      status: row.status,
      proposedBy: row.proposed_by,
      proposedByName: row.proposed_by_name,
      proposedAt: row.proposed_at,
      decidedBy: row.decided_by,
      decidedByName: row.decided_by_name,
      decidedAt: row.decided_at,
      decisionNote: row.decision_note,
    };
  }

  getFineRow(id) {
    return this.db.prepare('SELECT * FROM fines WHERE id = ?').get(id) ?? null;
  }

  listFines({ villages = null, status = null, limit = 200 } = {}) {
    const where = [];
    const args = [];
    if (Array.isArray(villages)) {
      if (villages.length === 0) return [];
      where.push(`village_id IN (${villages.map(() => '?').join(', ')})`);
      args.push(...villages);
    }
    if (status) {
      where.push('status = ?');
      args.push(status);
    }
    const rows = this.db
      .prepare(
        `SELECT * FROM fines ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
         ORDER BY proposed_at DESC LIMIT ?`,
      )
      .all(...args, Math.min(Math.max(Number(limit) || 200, 1), 500));
    return rows.map((row) => this.fineRow(row));
  }

  proposeFine(
    {
      sessionId,
      sessionDate,
      personId,
      personName,
      villageId,
      reason,
      amountRwf,
      actorId,
      actorName,
    },
    { villages = null } = {},
  ) {
    const cleanSession = String(sessionId ?? '').trim();
    const cleanPerson = String(personId ?? '').trim();
    if (!cleanSession || !cleanPerson) return { status: 'invalid', reason: 'missing_record' };

    const meta = villageMeta(villageId);
    if (!meta) return { status: 'invalid', reason: 'unknown_village' };
    if (Array.isArray(villages) && !villages.includes(villageId)) {
      return { status: 'refused', reason: 'out_of_scope' };
    }

    const date = String(sessionDate ?? '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) {
      return { status: 'invalid', reason: 'invalid_date' };
    }

    const amount = Number(amountRwf);
    if (!Number.isInteger(amount) || amount < 500 || amount > 5000) {
      return { status: 'invalid', reason: 'amount_range' };
    }

    const cleanReason = String(reason ?? '').trim();
    if (cleanReason.length < 3 || cleanReason.length > 280) {
      return { status: 'invalid', reason: 'invalid_reason' };
    }

    const existing = this.db
      .prepare('SELECT id, status FROM fines WHERE session_id = ? AND person_id = ?')
      .get(cleanSession, cleanPerson);
    if (existing) {
      return { status: 'duplicate', fineId: existing.id, fineStatus: existing.status };
    }

    const id = `fine_${randomBytes(6).toString('hex')}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO fines(id, session_id, session_date, person_id, person_name, village_id,
           village_label, sector_id, cell_id, reason, amount_rwf, status, proposed_by, proposed_by_name,
           proposed_at, decided_by, decided_by_name, decided_at, decision_note)
         VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'proposed', ?, ?, ?, NULL, NULL, NULL, NULL)`,
      )
      .run(
        id,
        cleanSession,
        date,
        cleanPerson,
        String(personName ?? '').trim() || cleanPerson,
        villageId,
        villageLabel(villageId),
        meta.sectorId,
        meta.cellId,
        cleanReason,
        amount,
        actorId,
        actorName,
        now,
      );

    this.logGovernance({
      action: 'fine.proposed',
      subject: 'fine',
      subjectId: id,
      actorId,
      actorName,
      detail: { villageId, amountRwf: amount, sessionId: cleanSession },
    });

    return { status: 'proposed', fine: this.fineRow(this.getFineRow(id)) };
  }

  decideFine({ id, decision, note = null, actorId, actorName }, { villages = null } = {}) {
    const row = this.getFineRow(id);
    if (!row) return { status: 'missing' };
    if (row.status !== 'proposed') return { status: 'decided', fineStatus: row.status };
    if (Array.isArray(villages) && !villages.includes(row.village_id)) {
      return { status: 'refused', reason: 'out_of_scope' };
    }
    if (decision !== 'approved' && decision !== 'waived') {
      return { status: 'invalid', reason: 'invalid_decision' };
    }
    // The officer who proposed the fine may not also decide it. Separation is
    // the whole point of the two-step workflow.
    if (row.proposed_by === actorId) {
      return { status: 'refused', reason: 'same_officer' };
    }
    const cleanNote = note === null || note === undefined ? null : String(note).trim().slice(0, 280);
    if (decision === 'waived' && (!cleanNote || cleanNote.length < 3)) {
      return { status: 'invalid', reason: 'note_required' };
    }

    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE fines SET status = ?, decided_by = ?, decided_by_name = ?, decided_at = ?,
           decision_note = ? WHERE id = ?`,
      )
      .run(decision, actorId, actorName, now, cleanNote, id);

    this.logGovernance({
      action: decision === 'approved' ? 'fine.approved' : 'fine.waived',
      subject: 'fine',
      subjectId: id,
      actorId,
      actorName,
      detail: { note: cleanNote },
    });

    return { status: decision, fine: this.fineRow(this.getFineRow(id)) };
  }

  /* ---------------------------------------------------------------- *
   * M11: governance trail
   * ---------------------------------------------------------------- */

  logGovernance({ action, subject, subjectId, actorId, actorName, detail = null }) {
    this.db
      .prepare(
        `INSERT INTO governance(action, subject, subject_id, actor_id, actor_name, detail, at)
         VALUES(?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        String(action),
        String(subject),
        String(subjectId),
        String(actorId ?? 'unknown'),
        String(actorName ?? ''),
        detail === null ? null : JSON.stringify(detail),
        new Date().toISOString(),
      );
  }

  listGovernance(limit = 50) {
    return this.db
      .prepare('SELECT * FROM governance ORDER BY seq DESC LIMIT ?')
      .all(Math.min(Math.max(Number(limit) || 50, 1), 200))
      .map((row) => ({
        seq: Number(row.seq),
        action: row.action,
        subject: row.subject,
        subjectId: row.subject_id,
        actorId: row.actor_id,
        actorName: row.actor_name,
        detail: row.detail ? JSON.parse(row.detail) : null,
        at: row.at,
      }));
  }

  /* ---------------------------------------------------------------- *
   * Scope resolution
   * ---------------------------------------------------------------- */

  entityVillage(entity, id) {
    const row = this.db
      .prepare('SELECT village_id FROM entities WHERE entity = ? AND entity_id = ?')
      .get(entity, id);
    return row?.village_id ?? null;
  }

  /**
   * The village a record belongs to. Records that cannot be placed are
   * unscoped, and unscoped writes are refused for everyone but national
   * administrators — fail closed rather than leak across villages.
   */
  villageOf(entity, id, payload) {
    if (payload && typeof payload === 'object' && typeof payload.villageId === 'string') {
      return payload.villageId;
    }
    if (entity === 'attendance' && payload?.personId) {
      return this.entityVillage('person', payload.personId);
    }
    if (entity === 'auditCheck' && payload?.auditId) {
      return this.entityVillage('audit', payload.auditId);
    }
    if (entity === 'resolution' && payload?.villageId) return payload.villageId;
    return this.entityVillage(entity, id);
  }

  lastSeq() {
    const row = this.db.prepare('SELECT COALESCE(MAX(seq), 0) AS s FROM changes').get();
    return Number(row.s);
  }

  getEntity(entity, id) {
    return this.db
      .prepare('SELECT entity, entity_id, payload, hash, deleted, seq FROM entities WHERE entity = ? AND entity_id = ?')
      .get(entity, id);
  }

  /**
   * Apply one client write. `context` carries the authenticated officer:
   *
   *   { deviceId, officerId, role, villages }   villages === null means national
   *
   * Returns one of:
   *   { status: 'accepted',  seq, hash }
   *   { status: 'duplicate', seq, hash }
   *   { status: 'conflict',  seq, hash, server: { payload, hash, deleted } | null }
   *   { status: 'rejected',  reason, ... }
   *
   * Rejection reasons that matter:
   *   hash_mismatch              payload and hash disagree
   *   out_of_scope               the officer may not write this village
   *   forbidden                  the role may not perform this operation
   *   identity_attribute_locked  national ID changes route through NIDA
   *   forged_evidence            A2/A3 attributed to another officer
   *   foreign_capture            the record was captured by another officer
   *   attestation_separation     A2 by the officer who captured A0/A1
   */
  applyWrite(record, context = {}) {
    const { entity, id, op } = record;
    const payload = op === 'delete' ? null : record.payload ?? null;
    const { deviceId = 'unknown', officerId = 'unknown', role = null, villages = null } = context;

    if (!ENTITIES.has(entity)) {
      return { status: 'rejected', reason: 'unknown_entity' };
    }
    if (op !== 'upsert' && op !== 'delete') {
      return { status: 'rejected', reason: 'unknown_op' };
    }

    const current = this.getEntity(entity, id);

    // --- scope: which village does this record belong to? -----------------
    const village = this.villageOf(entity, id, payload);
    if (villages !== null) {
      if (!village) {
        return { status: 'rejected', reason: 'out_of_scope', detail: 'record has no resolvable village' };
      }
      if (!villages.includes(village)) {
        return { status: 'rejected', reason: 'out_of_scope', village };
      }
    }

    // --- role: may this officer perform this operation? -------------------
    if (role) {
      const permission =
        entity === 'attendance'
          ? attendancePermissionError(role, payload, op)
          : ENTITY_PERMISSION[entity] && !can(role, ENTITY_PERMISSION[entity])
            ? ENTITY_PERMISSION[entity]
            : null;
      if (permission) {
        return { status: 'rejected', reason: 'forbidden', permission };
      }
    }

    // --- identity attributes belong to the register, not to officers ------
    if (entity === 'person' && current && !current.deleted && op === 'upsert') {
      const before = JSON.parse(current.payload);
      const after = payload ?? {};
      if ((before.nationalId ?? null) !== (after.nationalId ?? null)) {
        return { status: 'rejected', reason: 'identity_attribute_locked' };
      }
    }

    // --- evidence must be attributed to the officer writing it -------------
    if (entity === 'attendance' && op === 'upsert' && payload && role) {
      // A record captured on this device by one officer must not be filed under
      // another officer's session. The client skips a foreign queue too; this
      // is the server-side half of the same rule.
      if (payload.capturedBy && payload.capturedBy !== officerId) {
        return { status: 'rejected', reason: 'foreign_capture', capturedBy: payload.capturedBy };
      }

      const before = current && !current.deleted ? JSON.parse(current.payload) : null;
      const known = new Set(
        (before?.evidence ?? []).map((e) => `${e.level}:${e.actorId}`),
      );
      const added = (payload.evidence ?? []).filter(
        (e) => e && !known.has(`${e.level}:${e.actorId}`),
      );

      const forged = added.find(
        (e) => (e.level === 'A2' || e.level === 'A3') && e.actorId !== officerId,
      );
      if (forged) {
        return { status: 'rejected', reason: 'forged_evidence', level: forged.level };
      }

      // Annex D rule 2: official attestation may not be performed by the
      // actor who captured the record's self- or peer attestation. The
      // capture may be in the same write (A0 upgraded to A2), so both the
      // stored evidence and the submitted evidence are considered.
      const addsA2 = added.some((e) => e.level === 'A2');
      if (addsA2) {
        const combined = [...(before?.evidence ?? []), ...(payload.evidence ?? [])];
        const sameActorCaptured = combined.some(
          (e) => (e.level === 'A0' || e.level === 'A1') && e.actorId === officerId,
        );
        if (sameActorCaptured) {
          return { status: 'rejected', reason: 'attestation_separation' };
        }
      }
    }

    const expected = writeHash(entity, id, op, payload);
    if (expected !== record.hash) {
      // The payload and its hash disagree: corruption or tampering.
      return { status: 'rejected', reason: 'hash_mismatch', expectedHash: expected };
    }

    const storedHash = current ? current.hash : null;

    // Idempotent retry of a write we already have.
    if (current && current.hash === expected) {
      return { status: 'duplicate', seq: Number(current.seq), hash: expected };
    }

    const base = record.baseHash ?? null;
    if (base !== storedHash) {
      return {
        status: 'conflict',
        seq: this.lastSeq(),
        hash: expected,
        server: current
          ? {
              payload: current.deleted ? null : JSON.parse(current.payload),
              hash: current.hash,
              deleted: Boolean(current.deleted),
            }
          : null,
      };
    }

    return this.transaction(() => {
      const seq = this.appendChange({
        entity,
        id,
        op,
        payload: op === 'delete' ? null : payload,
        hash: expected,
        deviceId,
        actorId: officerId,
        villageId: village,
      });

      this.db
        .prepare(
          `INSERT INTO entities(entity, entity_id, payload, hash, deleted, seq, village_id)
           VALUES(?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(entity, entity_id) DO UPDATE SET
             payload    = excluded.payload,
             hash       = excluded.hash,
             deleted    = excluded.deleted,
             seq        = excluded.seq,
             village_id = COALESCE(excluded.village_id, entities.village_id)`,
        )
        .run(
          entity,
          id,
          payload === null ? null : JSON.stringify(payload),
          expected,
          op === 'delete' ? 1 : 0,
          seq,
          village,
        );

      return { status: 'accepted', seq, hash: expected };
    });
  }

  appendChange({ entity, id, op, payload, hash, deviceId, actorId = 'unknown', villageId = null }) {
    const prev = this.db.prepare('SELECT chain FROM changes ORDER BY seq DESC LIMIT 1').get();
    const insert = this.db
      .prepare(
        `INSERT INTO changes(entity, entity_id, op, payload, hash, device_id, actor_id, village_id, server_ts, chain)
         VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, '')`,
      )
      .run(
        entity,
        id,
        op,
        payload === null ? null : JSON.stringify(payload),
        hash,
        deviceId ?? 'unknown',
        actorId,
        villageId,
        new Date().toISOString(),
      );

    const seq = Number(insert.lastInsertRowid);
    // The chain covers the actor as well as the content, so an attribution
    // cannot be rewritten without breaking the log.
    const chain = sha256Hex(
      `${prev?.chain ?? ''}${stableStringify({ seq, entity, id, op, hash, actor: actorId })}`,
    );
    this.db.prepare('UPDATE changes SET chain = ? WHERE seq = ?').run(chain, seq);
    return seq;
  }

  /* ---------------------------------------------------------------- *
   * M5: scheduled roster feed
   * ---------------------------------------------------------------- */

  listFeeds(villages = null) {
    const scoped = Array.isArray(villages);
    const filter = scoped
      ? `WHERE village_id IN (${villages.map(() => '?').join(', ') || "''"})`
      : '';
    const rows = this.db
      .prepare(
        `SELECT village_id, version, csv, updated_at, updated_by
         FROM roster_feeds ${filter} ORDER BY village_id`,
      )
      .all(...(scoped ? villages : []));

    return rows.map((r) => ({
      villageId: r.village_id,
      version: Number(r.version),
      csv: r.csv,
      updatedAt: r.updated_at,
      updatedBy: r.updated_by,
    }));
  }

  feedsEtag(feeds) {
    return `"${sha256Hex(feeds.map((f) => `${f.villageId}:${f.version}`).join('|')).slice(0, 32)}"`;
  }

  getRosterFeed(villages = null) {
    const feeds = this.listFeeds(villages);
    return { feeds, etag: this.feedsEtag(feeds) };
  }

  /**
   * Publish a new feed version. Versions are monotonic: re-publishing the
   * current version is idempotent only when the bytes are identical, and a
   * lower version is always refused. That is what lets a client trust a
   * version number as "this is newer than what I applied".
   */
  publishRosterFeed({ villageId, version, csv, updatedBy }, context = {}) {
    const { villages = null } = context;
    const id = String(villageId ?? '').trim();

    if (!id) return { status: 'rejected', reason: 'missing_village' };
    if (Array.isArray(villages) && !villages.includes(id)) {
      return { status: 'rejected', reason: 'out_of_scope', village: id };
    }
    if (!Number.isInteger(version) || version < 1) {
      return { status: 'rejected', reason: 'invalid_version' };
    }
    if (typeof csv !== 'string' || !csv.trim()) {
      return { status: 'rejected', reason: 'invalid_feed', detail: 'feed is empty' };
    }
    if (csv.length > 2_000_000) {
      return { status: 'rejected', reason: 'invalid_feed', detail: 'feed exceeds 2 MB' };
    }

    const header = csv
      .replace(/^\uFEFF/, '')
      .split(/\r?\n/, 1)[0]
      .toLowerCase()
      .split(',')
      .map((c) => c.trim());
    const missing = ['household_code', 'first_name', 'last_name', 'sex'].filter(
      (column) => !header.includes(column),
    );
    if (missing.length > 0) {
      return { status: 'rejected', reason: 'invalid_feed', missing };
    }

    const current = this.db
      .prepare('SELECT version, csv FROM roster_feeds WHERE village_id = ?')
      .get(id);

    if (current) {
      const currentVersion = Number(current.version);
      if (version < currentVersion) {
        return {
          status: 'rejected',
          reason: 'stale_version',
          currentVersion,
        };
      }
      if (version === currentVersion) {
        if (csv === current.csv) {
          return { status: 'unchanged', version, etag: this.feedsEtag(this.listFeeds(villages)) };
        }
        return { status: 'rejected', reason: 'stale_version', currentVersion };
      }
    }

    this.db
      .prepare(
        `INSERT INTO roster_feeds(village_id, version, csv, updated_at, updated_by)
         VALUES(?, ?, ?, ?, ?)
         ON CONFLICT(village_id) DO UPDATE SET
           version    = excluded.version,
           csv        = excluded.csv,
           updated_at = excluded.updated_at,
           updated_by = excluded.updated_by`,
      )
      .run(id, version, csv, new Date().toISOString(), String(updatedBy ?? 'unknown'));

    return {
      status: 'published',
      villageId: id,
      version,
      etag: this.feedsEtag(this.listFeeds(villages)),
    };
  }

  /* ---------------------------------------------------------------- *
   * M5: scoped reporting for the district and national console
   * ---------------------------------------------------------------- */

  /**
   * Aggregate current state per village. Attendance is reported as a
   * distribution and coverage, never as a bare count (Annex D rule 1).
   *
   * `villages === null` is the national view. A scoped officer only ever sees
   * the villages the session allows — the same allow-list that governs writes.
   */
  reportSummary(villages = null) {
    const allowed = Array.isArray(villages) ? new Set(villages) : null;

    const entityRows = this.db
      .prepare('SELECT entity, payload, deleted, village_id FROM entities')
      .all();
    const changeRows = this.db
      .prepare(
        `SELECT village_id, MAX(server_ts) AS last_at, COUNT(*) AS n
         FROM changes GROUP BY village_id`,
      )
      .all();
    const feedRows = this.db.prepare('SELECT village_id FROM roster_feeds').all();

    const byVillage = new Map();
    const audits = new Map();
    let unscoped = 0;

    const bucket = (villageId) => {
      if (allowed && !allowed.has(villageId)) return null;
      if (!byVillage.has(villageId)) {
        byVillage.set(villageId, {
          villageId,
          persons: 0,
          households: 0,
          attendance: 0,
          attested: 0,
          levels: { A0: 0, A1: 0, A2: 0, A3: 0, A4: 0, none: 0 },
          openAudits: 0,
          closedAudits: 0,
          lastClosedAccuracy: null,
          // The two most recent closed audits, so the console can explain a
          // flag instead of only announcing it.
          recentAudits: [],
          flagged: false,
          lastChangeAt: null,
        });
      }
      return byVillage.get(villageId);
    };

    for (const row of entityRows) {
      if (row.deleted) continue;
      const villageId = row.village_id;
      if (!villageId) {
        if (!allowed) unscoped += 1;
        continue;
      }
      const bucketRow = bucket(villageId);
      if (!bucketRow) continue;

      let payload = null;
      try {
        payload = row.payload ? JSON.parse(row.payload) : null;
      } catch {
        continue;
      }

      if (row.entity === 'person') bucketRow.persons += 1;
      else if (row.entity === 'household') bucketRow.households += 1;
      else if (row.entity === 'attendance') {
        bucketRow.attendance += 1;
        const level = classOf(payload) ?? 'none';
        bucketRow.levels[level] += 1;
        if (level === 'A2' || level === 'A3' || level === 'A4') bucketRow.attested += 1;
      } else if (row.entity === 'audit') {
        if (payload?.status === 'open') bucketRow.openAudits += 1;
        if (payload?.status === 'closed') {
          bucketRow.closedAudits += 1;
          if (!audits.has(villageId)) audits.set(villageId, []);
          audits.get(villageId).push({
            at: payload.closedAt ?? payload.createdAt ?? '',
            accuracy: typeof payload.accuracy === 'number' ? payload.accuracy : null,
          });
        }
      }
    }

    // A village with a feed but no records yet still belongs on the console:
    // an empty row is more honest than a village that silently disappears.
    for (const row of feedRows) bucket(row.village_id);
    for (const id of allowed ?? []) bucket(id);
    for (const row of changeRows) {
      if (row.village_id) bucket(row.village_id);
    }

    for (const row of changeRows) {
      if (!row.village_id) continue;
      const bucketRow = byVillage.get(row.village_id);
      if (bucketRow) bucketRow.lastChangeAt = row.last_at ?? null;
    }

    for (const [villageId, list] of audits) {
      const bucketRow = byVillage.get(villageId);
      if (!bucketRow) continue;
      const recent = list
        .slice()
        .sort((a, b) => String(b.at).localeCompare(String(a.at)))
        .slice(0, 2);
      bucketRow.lastClosedAccuracy = recent[0]?.accuracy ?? null;
      bucketRow.recentAudits = recent;
      bucketRow.flagged =
        recent.length === 2 &&
        recent.every((a) => typeof a.accuracy === 'number' && a.accuracy < 0.9);
    }

    const villagesOut = [...byVillage.values()]
      .map((row) => ({
        ...row,
        coverage: row.attendance > 0 ? row.attested / row.attendance : 0,
      }))
      .sort((a, b) => a.villageId.localeCompare(b.villageId));

    const totals = villagesOut.reduce(
      (acc, row) => {
        acc.persons += row.persons;
        acc.households += row.households;
        acc.attendance += row.attendance;
        acc.attested += row.attested;
        acc.openAudits += row.openAudits;
        for (const level of Object.keys(acc.levels)) acc.levels[level] += row.levels[level];
        if (row.flagged) acc.flagged += 1;
        return acc;
      },
      {
        persons: 0,
        households: 0,
        attendance: 0,
        attested: 0,
        openAudits: 0,
        flagged: 0,
        levels: { A0: 0, A1: 0, A2: 0, A3: 0, A4: 0, none: 0 },
      },
    );

    return {
      generatedAt: new Date().toISOString(),
      scope: allowed ? [...allowed].sort() : null,
      villages: villagesOut,
      totals: {
        ...totals,
        coverage: totals.attendance > 0 ? totals.attested / totals.attendance : 0,
        villages: villagesOut.length,
        changes: this.lastSeq(),
        unscoped,
      },
    };
  }

  /**
   * Incremental pull, filtered to the villages the officer may see.
   * `villages === null` means no filter (national administrator).
   */
  pull(cursor = 0, limit = 200, villages = null) {
    const scoped = Array.isArray(villages);
    const placeholders = scoped ? villages.map(() => '?').join(', ') : '';
    const filter = scoped
      ? `AND village_id IN (${placeholders || "''"})`
      : '';
    const args = scoped ? [cursor, ...villages] : [cursor];

    const rows = this.db
      .prepare(
        `SELECT seq, entity, entity_id, op, payload, hash, actor_id, village_id
         FROM changes WHERE seq > ? ${filter} ORDER BY seq ASC LIMIT ?`,
      )
      .all(...args, limit);

    const changes = rows.map((r) => ({
      seq: Number(r.seq),
      entity: r.entity,
      id: r.entity_id,
      op: r.op,
      payload: r.op === 'delete' ? null : JSON.parse(r.payload),
      hash: r.hash,
      actorId: r.actor_id,
      villageId: r.village_id,
    }));

    const lastSeq = changes.length ? changes[changes.length - 1].seq : cursor;
    const more = this.db
      .prepare(`SELECT COUNT(*) AS n FROM changes WHERE seq > ? ${filter}`)
      .get(...(scoped ? [lastSeq, ...villages] : [lastSeq]));

    return {
      changes,
      cursor: lastSeq,
      hasMore: Number(more.n) > 0,
    };
  }

  /** Recompute the chain and every payload hash; return the first bad seq. */
  verifyChain() {
    const rows = this.db
      .prepare(
        'SELECT seq, entity, entity_id, op, payload, hash, actor_id, chain FROM changes ORDER BY seq ASC',
      )
      .all();

    let prevChain = '';
    for (const r of rows) {
      const seq = Number(r.seq);

      // The payload must still hash to the hash that was chained.
      let payloadHash = null;
      try {
        payloadHash = writeHash(
          r.entity,
          r.entity_id,
          r.op,
          r.op === 'delete' ? null : JSON.parse(r.payload),
        );
      } catch {
        return { ok: false, changes: rows.length, brokenAt: seq, reason: 'unreadable_payload' };
      }
      if (payloadHash !== r.hash) {
        return { ok: false, changes: rows.length, brokenAt: seq, reason: 'payload_hash' };
      }

      const expected = sha256Hex(
        `${prevChain}${stableStringify({
          seq,
          entity: r.entity,
          id: r.entity_id,
          op: r.op,
          hash: r.hash,
          actor: r.actor_id,
        })}`,
      );
      if (expected !== r.chain) {
        return { ok: false, changes: rows.length, brokenAt: seq, reason: 'chain' };
      }
      prevChain = r.chain;
    }
    return { ok: true, changes: rows.length, brokenAt: null, reason: null };
  }

  stats() {
    return {
      changes: this.db.prepare('SELECT COUNT(*) AS n FROM changes').get().n,
      entities: this.db.prepare('SELECT COUNT(*) AS n FROM entities').get().n,
      devices: this.db.prepare('SELECT COUNT(*) AS n FROM devices').get().n,
      officers: this.db.prepare('SELECT COUNT(*) AS n FROM officers').get().n,
      feeds: this.db.prepare('SELECT COUNT(*) AS n FROM roster_feeds').get().n,
    };
  }
}

export function openStore(path) {
  return new Store(path);
}
