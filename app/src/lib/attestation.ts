import type {
  Attendance,
  AttestationLevel,
  Evidence,
} from '../db/types';

/**
 * Attestation ladder — proposal §6.4 and Annex D.
 *
 * Annex D rule 1: a record's displayed class is the LOWEST attestation level
 * among its supporting evidence. Missing evidence means no class at all.
 */
export const LEVELS: AttestationLevel[] = ['A0', 'A1', 'A2', 'A3', 'A4'];

export const LEVEL_META: Record<
  AttestationLevel,
  { label: string; short: string; tone: string }
> = {
  A0: { label: 'Self-declaration', short: 'A0', tone: 'low' },
  A1: { label: 'Peer attestation', short: 'A1', tone: 'mid' },
  A2: { label: 'Official attestation', short: 'A2', tone: 'good' },
  A3: { label: 'Work-output linkage', short: 'A3', tone: 'good' },
  A4: { label: 'Spot audit', short: 'A4', tone: 'audit' },
};

export function rank(level: AttestationLevel): number {
  return LEVELS.indexOf(level);
}

/** The weakest link wins. */
export function effectiveLevel(evidence: Evidence[]): AttestationLevel | null {
  if (evidence.length === 0) return null;
  return evidence.reduce<AttestationLevel>(
    (lowest, e) => (rank(e.level) < rank(lowest) ? e.level : lowest),
    evidence[0].level,
  );
}

/**
 * Evidence for a record, including records written before evidence lists
 * existed. Legacy rows fall back to their stored level and attesting actor.
 */
export function evidenceOf(record: {
  level: AttestationLevel;
  evidence?: Evidence[];
  attestedBy?: string;
  createdAt?: string;
}): Evidence[] {
  if (record.evidence && record.evidence.length > 0) return record.evidence;
  return [{ level: record.level, actorId: record.attestedBy ?? 'unknown', at: record.createdAt }];
}

/** The class a record must be displayed and counted at (Annex D rule 1). */
export function classOf(record: Attendance): AttestationLevel {
  return effectiveLevel(evidenceOf(record)) ?? record.level;
}

/**
 * A1 requires two distinct co-present peers. Returns `null` otherwise, so the
 * caller cannot accidentally record a single confirmation as peer attestation.
 */
export function peerEvidence(
  peerIds: string[],
  at = new Date().toISOString(),
): Evidence[] | null {
  const unique = [...new Set(peerIds.filter((id) => Boolean(id)))];
  if (unique.length !== 2) return null;
  return unique.map((actorId) => ({ level: 'A1' as const, actorId, at }));
}

/**
 * Annex D rule 2: official attestation may not be performed by the same actor
 * who captured the record's self- or peer attestation. A2 therefore needs a
 * different officer, not merely a different tap on the same screen.
 */
export function blocksA2(
  record: {
    level: AttestationLevel;
    evidence?: Evidence[];
    attestedBy?: string;
    createdAt?: string;
  },
  officerId: string,
): boolean {
  return evidenceOf(record).some(
    (e) => (e.level === 'A0' || e.level === 'A1') && e.actorId === officerId,
  );
}

/** Append evidence without duplicating an identical level+actor pair. */
export function mergeEvidence(current: Evidence[] | undefined, extra: Evidence[]): Evidence[] {
  const merged = current ? [...current] : [];
  const seen = new Set(merged.map((e) => `${e.level}:${e.actorId}`));
  for (const e of extra) {
    const key = `${e.level}:${e.actorId}`;
    if (seen.has(key)) continue;
    merged.push(e);
    seen.add(key);
  }
  return merged;
}

/**
 * Annex D rule 2: official attestation (A2) may not be performed by the same
 * actor who captured the record (A0).
 */
export function separationOfDutiesViolated(
  capturedBy: string,
  attestedBy: string,
): boolean {
  return capturedBy === attestedBy;
}

/** Count records per level for the integrity bar. Records with no evidence
 * are reported separately as "unattested" — never folded into a total. */
export function distribution(
  rows: { level: AttestationLevel | null }[],
): Record<AttestationLevel | 'none', number> {
  const out: Record<AttestationLevel | 'none', number> = {
    A0: 0,
    A1: 0,
    A2: 0,
    A3: 0,
    A4: 0,
    none: 0,
  };
  for (const r of rows) {
    if (r.level === null) out.none += 1;
    else out[r.level] += 1;
  }
  return out;
}

/**
 * Attestation coverage — the headline integrity metric.
 * Share of records at A2 or above.
 */
export function coverage(rows: { level: AttestationLevel | null }[]): number {
  if (rows.length === 0) return 0;
  const attested = rows.filter((r) => r.level !== null && rank(r.level) >= rank('A2'));
  return attested.length / rows.length;
}
