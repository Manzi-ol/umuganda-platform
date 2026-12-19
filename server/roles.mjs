/**
 * Roles and permissions (proposal §6.5, §7.3, Annex B).
 *
 * Kept dependency-free and mirrored in app/src/lib/auth/roles.ts. The two
 * lists are compared by `npm run test:roles`, so the UI cannot offer an action
 * the server will refuse, or hide one it would allow.
 *
 * Two rules from Annex B are encoded here rather than in prose:
 *  - an operation's required assurance must not exceed the channel's ceiling;
 *  - identity attributes are changed by the register (NIDA), never by an
 *    officer, so no role is granted `identity.attribute`.
 */

export const ROLES = [
  'village_official',
  'sector_official',
  'district_official',
  'national_admin',
  'super_admin',
];

export const PERMISSIONS = [
  'attendance.capture', // A0/A1 on the Android or agent channel
  'attendance.attest', // A2 official attestation
  'work.capture', // A3 work-output linkage
  'roster.read',
  'roster.edit',
  'roster.import', // bulk import, web console
  'report.read', // district and national console
  'audit.run', // A4 spot audits
  'identity.resolve', // duplicate merge / dismiss
  'conflict.resolve', // device-local sync conflicts
  'export.data',
  'identity.attribute', // intentionally never granted
  'announcement.publish', // public notices and session dates
  'fine.propose', // record an unjustified absence for review
  'fine.approve', // approve or waive a proposed fine
  'admin.manage', // officers and programme setup
];

export const ROLE_PERMISSIONS = {
  village_official: [
    'attendance.capture',
    'attendance.attest',
    'work.capture',
    'roster.read',
    'roster.edit',
    'conflict.resolve',
    'fine.propose',
  ],
  sector_official: [
    'attendance.attest',
    'work.capture',
    'roster.read',
    'roster.edit',
    'roster.import',
    'report.read',
    'audit.run',
    'identity.resolve',
    'conflict.resolve',
    'export.data',
    'announcement.publish',
    'fine.propose',
    'fine.approve',
  ],
  district_official: [
    'roster.read',
    'report.read',
    'audit.run',
    'identity.resolve',
    'conflict.resolve',
    'export.data',
    'announcement.publish',
    'fine.approve',
  ],
  national_admin: [
    'attendance.capture',
    'attendance.attest',
    'work.capture',
    'roster.read',
    'roster.edit',
    'roster.import',
    'report.read',
    'audit.run',
    'identity.resolve',
    'conflict.resolve',
    'export.data',
    'announcement.publish',
    'fine.approve',
  ],
  super_admin: [
    'attendance.capture',
    'attendance.attest',
    'work.capture',
    'roster.read',
    'roster.edit',
    'roster.import',
    'report.read',
    'audit.run',
    'identity.resolve',
    'conflict.resolve',
    'export.data',
    'announcement.publish',
    'fine.propose',
    'fine.approve',
    'admin.manage',
  ],
};

/** What each attestation level requires. A4 is an audit, not a capture. */
export const LEVEL_PERMISSION = {
  A0: 'attendance.capture',
  A1: 'attendance.capture',
  A2: 'attendance.attest',
  A3: 'work.capture',
  A4: 'audit.run',
};

/** Entities whose permission does not depend on the payload's content. */
export const ENTITY_PERMISSION = {
  person: 'roster.edit',
  household: 'roster.edit',
  workOutput: 'work.capture',
  audit: 'audit.run',
  auditCheck: 'audit.run',
  resolution: 'identity.resolve',
};

export function can(role, permission) {
  return (ROLE_PERMISSIONS[role] ?? []).includes(permission);
}

/** Levels a record claims, including its evidence list when present. */
export function levelsOf(payload) {
  if (!payload || typeof payload !== 'object') return [];
  const levels = new Set();
  if (Array.isArray(payload.evidence)) {
    for (const e of payload.evidence) if (e && typeof e.level === 'string') levels.add(e.level);
  }
  if (levels.size === 0 && typeof payload.level === 'string') levels.add(payload.level);
  return [...levels];
}

/**
 * An attendance write needs every permission implied by the levels it claims.
 * Pushing a record that carries A2 evidence therefore requires the A2 right,
 * not merely the capture right.
 */
export function attendancePermissionError(role, payload, op) {
  if (op === 'delete') return can(role, 'attendance.capture') ? null : 'attendance.capture';
  const levels = levelsOf(payload);
  if (levels.length === 0) return can(role, 'attendance.capture') ? null : 'attendance.capture';
  for (const level of levels) {
    const permission = LEVEL_PERMISSION[level];
    if (!permission) return `unknown_attestation_level:${level}`;
    if (!can(role, permission)) return permission;
  }
  return null;
}
