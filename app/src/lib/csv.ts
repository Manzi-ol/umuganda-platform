/**
 * Minimal CSV parser. Handles the things real ministry exports contain:
 * a UTF-8 BOM, CRLF line endings, quoted fields, escaped quotes, and
 * semicolon delimiters (common in francophone Excel locales).
 */

export interface CsvTable {
  header: string[];
  rows: string[][];
  delimiter: string;
}

function detectDelimiter(line: string): string {
  const candidates = [',', ';', '\t'];
  let best = ',';
  let bestCount = -1;
  for (const d of candidates) {
    // Count only outside quotes.
    let count = 0;
    let inQuotes = false;
    for (const ch of line) {
      if (ch === '"') inQuotes = !inQuotes;
      else if (ch === d && !inQuotes) count++;
    }
    if (count > bestCount) {
      bestCount = count;
      best = d;
    }
  }
  return best;
}

export function parseCsv(input: string): CsvTable {
  let text = input.replace(/^\uFEFF/, '');
  const firstBreak = text.search(/\r?\n/);
  const delimiter = detectDelimiter(
    firstBreak === -1 ? text : text.slice(0, firstBreak),
  );

  const records: string[][] = [];
  let field = '';
  let record: string[] = [];
  let inQuotes = false;

  const pushField = () => {
    record.push(field);
    field = '';
  };
  const pushRecord = () => {
    pushField();
    // Drop a single trailing empty record produced by a final newline.
    if (!(record.length === 1 && record[0] === '')) records.push(record);
    record = [];
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      pushField();
    } else if (ch === '\n') {
      pushRecord();
    } else if (ch === '\r') {
      // handled by the following \n
    } else {
      field += ch;
    }
  }

  if (field !== '' || record.length > 0) pushRecord();

  const [header = [], ...rows] = records;
  return {
    header: header.map((h) => h.trim().toLowerCase()),
    rows: rows.filter((r) => r.some((c) => c.trim() !== '')),
    delimiter,
  };
}

export function toCsv(rows: (string | number | undefined)[][]): string {
  const escape = (v: string | number | undefined) => {
    const s = v === undefined ? '' : String(v);
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(escape).join(',')).join('\r\n');
}
