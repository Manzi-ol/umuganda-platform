#!/usr/bin/env node
/**
 * Rules that decide what a record is allowed to claim.
 *
 *   npm run test:attestation
 *
 * These are the easiest rules to break with a plausible-looking UI: a single
 * peer confirmation saved as A1, or a work output silently upgrading a record
 * that was only self-declared.
 */
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const bundle = await build({
  entryPoints: ['src/lib/attestation.ts'],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  logLevel: 'silent',
});

const code = bundle.outputFiles[0].text;
const mod = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

let checked = 0;

// --- weakest link wins --------------------------------------------------
assert.equal(
  mod.classOf({
    level: 'A2',
    evidence: [
      { level: 'A2', actorId: 'off_sector_02' },
      { level: 'A3', actorId: 'off_village_01' },
    ],
  }),
  'A2',
  'A3 must not upgrade an A2 record',
);
checked++;

assert.equal(
  mod.classOf({
    level: 'A3',
    evidence: [
      { level: 'A3', actorId: 'off_village_01' },
      { level: 'A0', actorId: 'per_1' },
    ],
  }),
  'A0',
  'self-declaration must pull the class down',
);
checked++;

assert.equal(mod.effectiveLevel([]), null);
checked++;

// --- legacy records keep their stored level ------------------------------
assert.equal(mod.classOf({ level: 'A2', attestedBy: 'off_sector_02' }), 'A2');
checked++;

assert.equal(mod.classOf({ level: 'A1', evidence: [] }), 'A1');
checked++;

// --- A1 needs exactly two distinct confirmers ---------------------------
assert.equal(mod.peerEvidence([]), null, 'no peers');
checked++;

assert.equal(mod.peerEvidence(['per_a']), null, 'one peer');
checked++;

assert.equal(mod.peerEvidence(['per_a', 'per_a']), null, 'the same peer twice is one confirmation');
checked++;

assert.equal(mod.peerEvidence(['per_a', 'per_b', 'per_c']), null, 'three is not two');
checked++;

const two = mod.peerEvidence(['per_a', 'per_b'], '2026-12-10T08:00:00.000Z');
assert.equal(two.length, 2);
assert.deepEqual(
  two.map((e) => [e.level, e.actorId]),
  [
    ['A1', 'per_a'],
    ['A1', 'per_b'],
  ],
);
checked++;

// --- merging evidence does not duplicate a confirmation ------------------
const merged = mod.mergeEvidence(two, [
  { level: 'A1', actorId: 'per_a' },
  { level: 'A3', actorId: 'off_village_01' },
]);
assert.equal(merged.length, 3, 'duplicate peer confirmation must not be added twice');
assert.deepEqual(
  merged.map((e) => e.level),
  ['A1', 'A1', 'A3'],
);
checked++;

assert.deepEqual(mod.mergeEvidence(undefined, two).length, 2, 'missing evidence list is empty');
checked++;

// --- Annex D rule 2: A2 needs a different officer --------------------------
assert.equal(
  mod.blocksA2({ level: 'A0', evidence: [{ level: 'A0', actorId: 'off_village_01' }] }, 'off_village_01'),
  true,
  'the officer who captured A0 cannot attest A2',
);
checked++;

assert.equal(
  mod.blocksA2(
    {
      level: 'A2',
      evidence: [
        { level: 'A0', actorId: 'per_9' },
        { level: 'A2', actorId: 'off_village_01' },
      ],
    },
    'off_village_01',
  ),
  false,
  'a participant self-declaration does not block the officer',
);
checked++;

assert.equal(
  mod.blocksA2({ level: 'A0', evidence: [{ level: 'A0', actorId: 'off_village_02' }] }, 'off_village_01'),
  false,
  'another officer\'s capture does not block A2',
);
checked++;

// --- coverage only counts A2 and above ----------------------------------
assert.equal(mod.coverage([]), 0);
assert.equal(
  mod.coverage([{ level: 'A2' }, { level: 'A1' }, { level: 'A3' }, { level: null }]),
  0.5,
);
checked++;

console.log(`  ${checked} attestation rules agree\n`);
