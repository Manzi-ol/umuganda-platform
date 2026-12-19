/**
 * Roles and permissions — the client mirror of server/roles.mjs.
 *
 * `npm run test:roles` compares the two files, so the UI cannot offer an
 * action the server refuses, or hide one it would allow. Keep the arrays in
 * the same order; the parity test compares them literally.
 */

export type Role =
  | 'village_official'
  | 'sector_official'
  | 'district_official'
  | 'national_admin'
  | 'super_admin';

export type Permission =
  | 'attendance.capture'
  | 'attendance.attest'
  | 'work.capture'
  | 'roster.read'
  | 'roster.edit'
  | 'roster.import'
  | 'report.read'
  | 'audit.run'
  | 'identity.resolve'
  | 'conflict.resolve'
  | 'export.data'
  | 'identity.attribute'
  | 'announcement.publish'
  | 'fine.propose'
  | 'fine.approve'
  | 'admin.manage';

export const ROLES: Role[] = [
  'village_official',
  'sector_official',
  'district_official',
  'national_admin',
  'super_admin',
];

export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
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

export const LEVEL_PERMISSION: Record<string, Permission> = {
  A0: 'attendance.capture',
  A1: 'attendance.capture',
  A2: 'attendance.attest',
  A3: 'work.capture',
  A4: 'audit.run',
};

export const ROLE_META: Record<Role, { label: string; short: string; blurb: string }> = {
  village_official: {
    label: 'Village official',
    short: 'Village',
    blurb: 'Captures attendance and work outputs for one village.',
  },
  sector_official: {
    label: 'Sector officer',
    short: 'Sector',
    blurb: 'Attests, audits and reconciles across the villages in a sector.',
  },
  district_official: {
    label: 'District officer',
    short: 'District',
    blurb: 'Reviews audits and reads district totals. Does not capture.',
  },
  national_admin: {
    label: 'National administrator',
    short: 'National',
    blurb: 'Programme administration. Identity attributes remain with NIDA.',
  },
  super_admin: {
    label: 'Super administrator',
    short: 'Super admin',
    blurb: 'Creates officers, publishes public information and decides fines.',
  },
};

export function hasPermission(role: Role | null | undefined, permission: Permission): boolean {
  if (!role) return false;
  return (ROLE_PERMISSIONS[role] ?? []).includes(permission);
}
