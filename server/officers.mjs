import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

/**
 * Officer credentials.
 *
 * Passwords are stored as scrypt hashes with a per-officer salt; verification
 * is constant-time. This is a reference implementation: a production
 * deployment puts officer identity behind MINALOC's identity provider and does
 * not keep local passwords at all (proposal §6.5, §7.3).
 */

const KEYLEN = 64;

export function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const hash = scryptSync(password, salt, KEYLEN).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password, stored) {
  if (typeof stored !== 'string') return false;
  const [algo, salt, hash] = stored.split('$');
  if (algo !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'hex');
  const actual = scryptSync(password, salt, expected.length);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/**
 * Test fixtures, not a deployment default.
 *
 * `server/index.mjs` never provisions these. They exist so `server/test.mjs`
 * can exercise scoping (a village officer may write Gihuma and must be
 * refused Gifumba) without shipping demo accounts to a real server. The ids
 * are NISR village ids, so they are unambiguous across the country.
 */
export const TEST_OFFICERS = [
  {
    id: 'off_village_01',
    name: 'Aline Mukamana',
    role: 'village_official',
    scopeLevel: 'village',
    scopeLabel: 'Gihuma village',
    villages: ['vil_27080101'],
    password: 'village123',
  },
  {
    id: 'off_sector_02',
    name: 'Jean-Paul Habimana',
    role: 'sector_official',
    scopeLevel: 'sector',
    scopeLabel: 'Nyamabuye sector',
    villages: ['vil_27080101', 'vil_27080201'],
    password: 'sector123',
  },
  {
    id: 'off_district_03',
    name: 'Claudine Uwase',
    role: 'district_official',
    scopeLevel: 'district',
    scopeLabel: 'Muhanga district',
    villages: ['vil_27080101', 'vil_27080201'],
    password: 'district123',
  },
  {
    id: 'adm_national_04',
    name: 'Eric Nkurunziza',
    role: 'national_admin',
    scopeLevel: 'national',
    scopeLabel: 'National (MINALOC)',
    villages: null,
    password: 'admin123',
  },
];

/**
 * A roster feed fixture used by the M5 tests. It deliberately uses household
 * codes the local seed does not reach, so applying it is a visible addition
 * and never a silent overwrite of an edited local record.
 */
export const TEST_ROSTER_FEED = {
  villageId: 'vil_27080101',
  version: 1,
  updatedBy: 'off_sector_02',
  csv: [
    'household_code,first_name,last_name,sex,birth_year,national_id,msisdn,disability,exemption,head',
    'HH-021,Chantal,Mukarugwiza,F,1991,,0788123021,no,none,yes',
    'HH-021,Emmanuel,Nsengimana,M,1988,,,no,none,no',
    'HH-022,Josiane,Uwimana,F,1975,,0788123022,yes,disability,yes',
  ].join('\n'),
};
