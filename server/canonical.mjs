/**
 * Canonical serialisation, shared in spirit with src/lib/sync/hash.ts.
 *
 * Object keys are sorted recursively and `undefined` members are dropped, so
 * the same logical record always produces the same bytes — on the client (pure
 * JS, works offline) and on the server (node:crypto). scripts/check-sync-parity.mjs
 * proves the two implementations agree.
 */

export function stableStringify(value) {
  if (value === undefined) return 'null';
  if (value === null) return 'null';

  const t = typeof value;
  if (t === 'number' || t === 'boolean') return JSON.stringify(value);
  if (t === 'string') return JSON.stringify(value);
  if (t === 'bigint') return JSON.stringify(String(value));

  if (Array.isArray(value)) {
    return `[${value.map((v) => stableStringify(v)).join(',')}]`;
  }

  if (t === 'object') {
    const obj = value;
    const keys = Object.keys(obj)
      .filter((k) => obj[k] !== undefined)
      .sort();
    return `{${keys
      .map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`)
      .join(',')}}`;
  }

  return 'null';
}
