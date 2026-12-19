/* ============================================================
   Scoped report export (M6)

   The console summary is already the aggregate an officer is allowed to see.
   This module turns that same object into a CSV a district analyst can open,
   without widening what was authorised: the caller still passes the scoped
   summary, and no person-level field exists in it.

   Two rules are load-bearing:

   1. A cell that starts with =, +, -, @ or a control character is prefixed
      with an apostrophe. Village ids come from imported data, and a
      spreadsheet must never execute them as a formula.
   2. The TOTAL row is computed from the village rows it is printed with, and
      coverage is a weighted ratio (attested / attendance), never an average of
      percentages.
   ============================================================ */

export const REPORT_COLUMNS = [
  'village_id',
  'persons',
  'households',
  'attendance',
  'a0',
  'a1',
  'a2',
  'a3',
  'a4',
  'none',
  'coverage_pct',
  'open_audits',
  'closed_audits',
  'last_closed_accuracy_pct',
  'flagged',
];

const FORMULA_LEAD = /^[=+\-@\t\r]/;

/** One CSV field, quoted only when it must be, with formulas neutralised. */
export function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (FORMULA_LEAD.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
  return text;
}

function pct(ratio, digits = 1) {
  if (typeof ratio !== 'number' || Number.isNaN(ratio)) return '';
  return (Math.round(ratio * 100 * 10 ** digits) / 10 ** digits).toFixed(digits);
}

function levelCounts(levels = {}) {
  return ['A0', 'A1', 'A2', 'A3', 'A4', 'none'].map((key) => levels[key] ?? 0);
}

/**
 * @param {ReturnType<import('./store.mjs').Store['reportSummary']>} summary
 *   The scoped summary returned to this officer. Not a national one.
 */
export function summaryCsv(summary) {
  const villages = Array.isArray(summary?.villages) ? summary.villages : [];
  const rows = [REPORT_COLUMNS.join(',')];

  for (const row of villages) {
    rows.push(
      [
        row.villageId,
        row.persons,
        row.households,
        row.attendance,
        ...levelCounts(row.levels),
        pct(row.coverage),
        row.openAudits,
        row.closedAudits,
        row.lastClosedAccuracy === null || row.lastClosedAccuracy === undefined
          ? ''
          : pct(row.lastClosedAccuracy),
        row.flagged ? 'yes' : 'no',
      ]
        .map(csvCell)
        .join(','),
    );
  }

  // Recomputed from the rows above rather than trusted from `totals`, so the
  // file cannot disagree with itself if the two ever drift.
  const sum = (pick) => villages.reduce((n, row) => n + (pick(row) ?? 0), 0);
  const attendance = sum((row) => row.attendance);
  const attested = sum((row) => row.attested);
  const levels = [0, 0, 0, 0, 0, 0];
  for (const row of villages) {
    levelCounts(row.levels).forEach((n, i) => {
      levels[i] += n;
    });
  }

  rows.push(
    [
      'TOTAL',
      sum((row) => row.persons),
      sum((row) => row.households),
      attendance,
      ...levels,
      pct(attendance > 0 ? attested / attendance : 0),
      sum((row) => row.openAudits),
      sum((row) => row.closedAudits),
      '',
      '',
    ]
      .map(csvCell)
      .join(','),
  );

  return `${rows.join('\r\n')}\r\n`;
}

/** A filename that states the scope and the day the figures were taken. */
export function reportFilename(summary, scopeLevel = 'scoped') {
  const day = String(summary?.generatedAt ?? new Date().toISOString()).slice(0, 10);
  const scope = String(scopeLevel || 'scoped').replace(/[^a-z0-9_-]/gi, '');
  return `umuganda-summary-${scope}-${day}.csv`;
}
