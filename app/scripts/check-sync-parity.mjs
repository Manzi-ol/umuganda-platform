#!/usr/bin/env node
/**
 * Proves the client's pure-JS SHA-256 and canonical serialisation produce
 * exactly the same bytes as the server's node:crypto implementation.
 *
 *   npm run test:hash
 *
 * If these ever diverge, every write would be rejected as tampered — which is
 * a safe failure, but a silent one. So it is tested directly.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';
import { stableStringify as serverStringify } from '../../server/canonical.mjs';

const bundle = await build({
  entryPoints: ['src/lib/sync/hash.ts'],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  logLevel: 'silent',
});

const code = bundle.outputFiles[0].text;
const mod = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

const nodeHash = (s) => createHash('sha256').update(s, 'utf8').digest('hex');

const vectors = [
  '',
  'a',
  'abc',
  'The quick brown fox jumps over the lazy dog',
  'amahoro',
  'Umuganda — umusanzu w’abaturage',
  'x'.repeat(55),
  'x'.repeat(56),
  'x'.repeat(63),
  'x'.repeat(64),
  'x'.repeat(65),
  'x'.repeat(1000),
];

const objects = [
  { b: 1, a: 2 },
  { a: { z: 1, y: [1, 2, 3] }, b: null },
  { payload: { id: 'per_1', firstName: 'Claudine', nested: { two: 2, one: 1 } } },
  { arr: [{ k: 'v' }, undefined, null, false, 0] },
  { unicode: 'Kigali · Muhanga · ǹ', empty: {}, list: [] },
  { entity: 'attendance', id: 'att_1', op: 'upsert', payload: { level: 'A2', assisted: false } },
  { n: 1.5, neg: -0, big: 9007199254740991 },
];

let checked = 0;

for (const v of vectors) {
  assert.equal(mod.sha256Hex(v), nodeHash(v), `sha256 mismatch for ${JSON.stringify(v.slice(0, 24))}`);
  checked++;
}

for (const o of objects) {
  assert.equal(
    mod.stableStringify(o),
    serverStringify(o),
    `canonical form mismatch for ${JSON.stringify(o)}`,
  );
  checked++;
}

// The full write-hash path, including undefined handling.
const cases = [
  ['person', 'per_1', 'upsert', { id: 'per_1', lastName: 'Ingabire', status: 'active' }],
  ['attendance', 'att_9', 'upsert', { level: 'A1', assisted: true, note: undefined }],
  ['person', 'per_1', 'delete', null],
];

for (const [entity, id, op, payload] of cases) {
  const client = mod.writeHash(entity, id, op, payload);
  const server = nodeHash(
    serverStringify({ entity, id, op, payload: payload ?? null }),
  );
  assert.equal(client, server, `writeHash mismatch for ${entity}:${id}:${op}`);
  checked++;
}

console.log(`  ${checked} hash/canonical comparisons agree between client and server\n`);
