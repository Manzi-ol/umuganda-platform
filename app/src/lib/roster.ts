import { db, newId } from '../db/db';
import type { Person, Sex } from '../db/types';
import { actorId } from './auth/session';
import type { CsvTable } from './csv';
import { toCsv } from './csv';
import { enqueue, prepareUpsert } from './sync/outbox';

/* ------------------------------------------------------------------ *
 * Validation
 * ------------------------------------------------------------------ */

export type Severity = 'error' | 'warning';

export interface Issue {
  row: number;
  severity: Severity;
  field?: string;
  message: string;
}

export type Exemption = 'none' | 'age' | 'disability' | 'duty' | 'other';

export interface PlannedPerson {
  row: number;
  householdCode: string;
  householdId: string;
  firstName: string;
  lastName: string;
  sex: Sex;
  birthYear?: number;
  nationalId?: string;
  msisdn?: string;
  disability: boolean;
  exemption: Exemption;
  head: boolean;
  skip: boolean;
}

export interface ImportPlan {
  persons: PlannedPerson[];
  householdCodes: string[];
  issues: Issue[];
  stats: {
    rows: number;
    add: number;
    skip: number;
    errors: number;
    warnings: number;
    households: number;
  };
}

const REQUIRED = ['household_code', 'first_name', 'last_name', 'sex'] as const;

export const TEMPLATE_COLUMNS = [
  'household_code',
  'first_name',
  'last_name',
  'sex',
  'birth_year',
  'national_id',
  'msisdn',
  'disability',
  'exemption',
  'head',
] as const;

/** Deterministic household id so re-importing the same roster is idempotent. */
export function householdIdFor(code: string): string {
  const slug = code.trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
  // "HH-004" and "hh_004" and "4" must all resolve to the same household.
  const core = slug.replace(/^hh(?=\d)/, '');
  return `hh_${core || slug}`;
}

function normSex(v: string): Sex | null {
  const s = v.trim().toLowerCase();
  if (['m', 'male', 'gabo', 'h', 'homme'].includes(s)) return 'M';
  if (['f', 'female', 'gore', 'femme'].includes(s)) return 'F';
  return null;
}

function normBool(v: string): boolean {
  const s = v.trim().toLowerCase();
  return ['yes', 'y', '1', 'true', 'ego', 'oui'].includes(s);
}

function normPhone(v: string): string | undefined {
  const digits = v.replace(/[^\d+]/g, '');
  if (!digits) return undefined;
  const bare = digits.replace(/^\+/, '');
  if (bare.startsWith('250')) return `0${bare.slice(3)}`;
  if (bare.startsWith('0')) return bare;
  if (bare.length === 9 && bare.startsWith('7')) return `0${bare}`;
  return undefined;
}

function normExemption(v: string): Exemption | null {
  const s = v.trim().toLowerCase();
  if (!s || s === 'none') return 'none';
  if (['age', 'umusaza', 'elderly'].includes(s)) return 'age';
  if (['disability', 'ubumuga'].includes(s)) return 'disability';
  if (['duty', 'akazi', 'service'].includes(s)) return 'duty';
  if (['other', 'bundi'].includes(s)) return 'other';
  return null;
}

const currentYear = new Date().getFullYear();

/* ------------------------------------------------------------------ *
 * Analysis — pure, so it can be unit-tested and previewed without writing
 * ------------------------------------------------------------------ */

export function analyzeRoster(table: CsvTable, existing: Person[]): ImportPlan {
  const issues: Issue[] = [];
  const persons: PlannedPerson[] = [];
  const householdCodes = new Set<string>();

  const missing = REQUIRED.filter((c) => !table.header.includes(c));
  if (missing.length > 0) {
    return {
      persons: [],
      householdCodes: [],
      issues: [
        {
          row: 0,
          severity: 'error',
          message: `Missing required column(s): ${missing.join(', ')}. A template is available for download.`,
        },
      ],
      stats: { rows: table.rows.length, add: 0, skip: 0, errors: 1, warnings: 0, households: 0 },
    };
  }

  const col = (row: string[], name: string): string => {
    const i = table.header.indexOf(name);
    return i === -1 ? '' : (row[i] ?? '').trim();
  };

  const seenNid = new Set<string>();
  const seenKey = new Set<string>();
  const existingNid = new Set(
    existing.map((p) => p.nationalId).filter((v): v is string => Boolean(v)),
  );
  const existingKey = new Set(
    existing.map((p) =>
      [p.lastName.toLowerCase(), p.firstName.toLowerCase(), p.householdId, p.birthYear ?? ''].join('|'),
    ),
  );

  table.rows.forEach((row, idx) => {
    const line = idx + 2; // header is line 1
    const householdCode = col(row, 'household_code');
    const firstName = col(row, 'first_name');
    const lastName = col(row, 'last_name');
    const rawSex = col(row, 'sex');

    let rowFailed = false;
    const error = (field: string, message: string) => {
      issues.push({ row: line, severity: 'error', field, message });
      rowFailed = true;
    };
    const warn = (field: string, message: string) => {
      issues.push({ row: line, severity: 'warning', field, message });
    };

    if (!householdCode) error('household_code', 'Household code is required.');
    if (!firstName) error('first_name', 'First name is required.');
    if (!lastName) error('last_name', 'Last name is required.');

    const sex = normSex(rawSex);
    if (!sex) error('sex', `Sex must be M or F (got "${rawSex}").`);

    const rawYear = col(row, 'birth_year');
    let birthYear: number | undefined;
    if (rawYear) {
      const n = Number(rawYear);
      if (!Number.isInteger(n) || n < 1900 || n > currentYear - 15) {
        warn('birth_year', `Birth year "${rawYear}" is implausible; left blank.`);
      } else {
        birthYear = n;
      }
    }

    const rawNid = col(row, 'national_id').replace(/\s+/g, '');
    let nationalId: string | undefined;
    if (!rawNid) {
      // Not an error: unregistered participants must remain representable.
    } else if (!/^\d{16}$/.test(rawNid)) {
      warn('national_id', `National ID "${rawNid}" is not 16 digits; imported without it.`);
    } else {
      nationalId = rawNid;
    }

    const rawPhone = col(row, 'msisdn');
    let msisdn: string | undefined;
    if (rawPhone) {
      msisdn = normPhone(rawPhone);
      if (!msisdn) warn('msisdn', `Phone "${rawPhone}" is not a recognisable Rwandan number.`);
    }

    const rawExemption = col(row, 'exemption');
    const exemption = normExemption(rawExemption);
    if (exemption === null) {
      warn('exemption', `Unknown exemption "${rawExemption}"; recorded as "other".`);
    }

    if (rowFailed || !sex || !householdCode) {
      return;
    }

    const householdId = householdIdFor(householdCode);
    const key = [lastName.toLowerCase(), firstName.toLowerCase(), householdId, birthYear ?? ''].join('|');

    let skip = false;
    if (nationalId) {
      if (existingNid.has(nationalId)) {
        warn('national_id', 'Already registered under this national ID; row skipped.');
        skip = true;
      } else if (seenNid.has(nationalId)) {
        warn('national_id', 'Duplicate national ID within this file; row skipped.');
        skip = true;
      }
      seenNid.add(nationalId);
    } else if (existingKey.has(key)) {
      warn('first_name', 'A person with this name and household already exists; row skipped.');
      skip = true;
    } else if (seenKey.has(key)) {
      warn('first_name', 'Duplicate person within this file; row skipped.');
      skip = true;
    }
    seenKey.add(key);

    householdCodes.add(householdCode);
    persons.push({
      row: line,
      householdCode,
      householdId,
      firstName,
      lastName,
      sex,
      birthYear,
      nationalId,
      msisdn,
      disability: normBool(col(row, 'disability')),
      exemption: exemption ?? 'other',
      head: normBool(col(row, 'head')),
      skip,
    });
  });

  const errors = issues.filter((i) => i.severity === 'error').length;
  const warnings = issues.filter((i) => i.severity === 'warning').length;
  const add = persons.filter((p) => !p.skip).length;

  return {
    persons,
    householdCodes: [...householdCodes],
    issues,
    stats: {
      rows: table.rows.length,
      add,
      skip: persons.length - add,
      errors,
      warnings,
      households: householdCodes.size,
    },
  };
}

/* ------------------------------------------------------------------ *
 * Commit
 * ------------------------------------------------------------------ */

export async function commitRoster(
  plan: ImportPlan,
  villageId: string,
  actor = actorId(),
): Promise<{ inserted: number; households: number }> {
  const toAdd = plan.persons.filter((p) => !p.skip);
  if (toAdd.length === 0) return { inserted: 0, households: 0 };

  await db.transaction(
    'rw',
    [db.households, db.persons, db.audit, db.outbox, db.syncMeta],
    async () => {
      for (const code of plan.householdCodes) {
        const id = householdIdFor(code);
        if (!(await db.households.get(id))) {
          const household = { id, villageId };
          await db.households.put(household);
          await enqueue(prepareUpsert('household', id, household));
        }
      }

      const headByHousehold = new Map<string, string>();

      for (const p of toAdd) {
        const personId = newId('per');
        const person: Person = {
          id: personId,
          nationalId: p.nationalId,
          firstName: p.firstName,
          lastName: p.lastName,
          sex: p.sex,
          birthYear: p.birthYear,
          disability: p.disability,
          exemption: p.exemption,
          msisdn: p.msisdn,
          villageId,
          householdId: p.householdId,
          status: 'active',
        };
        await db.persons.put(person);
        await enqueue(prepareUpsert('person', personId, person));
        if (p.head) headByHousehold.set(p.householdId, personId);
      }

      for (const [householdId, headPersonId] of headByHousehold) {
        const hh = await db.households.get(householdId);
        if (hh) {
          const next = { ...hh, headPersonId };
          await db.households.put(next);
          await enqueue(prepareUpsert('household', householdId, next));
        }
      }

      await db.audit.add({
        id: newId('aud'),
        actor,
        action: 'roster.import',
        entity: 'person',
        entityId: villageId,
        at: new Date().toISOString(),
        meta: {
          inserted: toAdd.length,
          households: plan.householdCodes.length,
          skipped: plan.stats.skip,
          warnings: plan.stats.warnings,
        },
      });
    },
  );

  return { inserted: toAdd.length, households: plan.householdCodes.length };
}

/* ------------------------------------------------------------------ *
 * Template
 * ------------------------------------------------------------------ */

export function templateCsv(): string {
  return toCsv([
    TEMPLATE_COLUMNS as unknown as string[],
    ['HH-001', 'Claudine', 'Ingabire', 'F', '1984', '1198470012345678', '0788100203', 'no', 'none', 'yes'],
    ['HH-001', 'Jean', 'Ingabire', 'M', '1980', '1198070056781234', '0788100204', 'no', 'none', 'no'],
    ['HH-002', 'Uwase', 'Mukamana', 'F', '1962', '', '', 'yes', 'disability', 'yes'],
  ]);
}
