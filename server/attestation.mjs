/**
 * Attestation arithmetic — the server mirror of app/src/lib/attestation.ts.
 *
 * The console has to report integrity the same way the field app does. In
 * particular, Annex D rule 1 is not optional: a record's class is the weakest
 * level among its evidence, never the best one, and records with no evidence
 * are reported separately rather than folded into a total.
 */

export const LEVELS = ['A0', 'A1', 'A2', 'A3', 'A4'];

export function rank(level) {
  return LEVELS.indexOf(level);
}

export function evidenceOf(record) {
  if (Array.isArray(record?.evidence) && record.evidence.length > 0) return record.evidence;
  if (!record || typeof record.level !== 'string') return [];
  return [
    {
      level: record.level,
      actorId: record.attestedBy ?? 'unknown',
      at: record.createdAt,
    },
  ];
}

/** The weakest link wins. */
export function classOf(record) {
  const evidence = evidenceOf(record);
  if (evidence.length === 0) return null;
  return evidence.reduce(
    (lowest, e) => (rank(e.level) < rank(lowest) ? e.level : lowest),
    evidence[0].level,
  );
}

export function distribution(rows) {
  const out = { A0: 0, A1: 0, A2: 0, A3: 0, A4: 0, none: 0 };
  for (const row of rows) {
    const level = row.level ?? null;
    if (level === null || !LEVELS.includes(level)) out.none += 1;
    else out[level] += 1;
  }
  return out;
}

/** Share of records at A2 or above. Zero records means zero coverage. */
export function coverage(rows) {
  if (rows.length === 0) return 0;
  const attested = rows.filter(
    (row) => row.level !== null && rank(row.level) >= rank('A2'),
  ).length;
  return attested / rows.length;
}
