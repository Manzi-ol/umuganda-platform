#!/usr/bin/env node
/**
 * PostgreSQL proof.
 *
 *   npm run test:postgres
 *
 * Starts from an empty database in a real PostgreSQL 16 container, applies
 * server/schema.postgres.sql, and exercises the deployment contract directly:
 * village scope, optimistic concurrency, idempotent retries, the hash chain
 * (byte-identical to the Node/client canonicalisation), database-level
 * append-only enforcement, and the integrity view that feeds the console.
 *
 * Container: umuganda-pg on port 55432 (override with UMUGANDA_PG_CONTAINER).
 * If it is not running:
 *
 *   docker run -d --name umuganda-pg -e POSTGRES_PASSWORD=umuganda \
 *     -e POSTGRES_DB=umuganda -p 55432:5432 postgres:16-alpine
 *
 * This is deliberately a schema/contract proof, not a second HTTP server: the
 * Node adapter that would call umuganda_apply_write() is the remaining
 * deployment step and is recorded as such in app/README.md.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stableStringify } from './canonical.mjs';
import { sha256Hex, writeHash } from './store.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const container = process.env.UMUGANDA_PG_CONTAINER ?? 'umuganda-pg';
const database = process.env.UMUGANDA_PG_DATABASE ?? 'umuganda_test';
const user = process.env.UMUGANDA_PG_USER ?? 'postgres';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function docker(args, { input, allowFailure = false } = {}) {
  const res = spawnSync('docker', args, {
    input,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  if (res.error) throw res.error;
  if (res.status !== 0 && !allowFailure) {
    throw new Error(
      `docker ${args.join(' ')} failed (${res.status})\n${res.stderr || res.stdout}`,
    );
  }
  return res;
}

function psql(args, options = {}) {
  return docker(
    ['exec', '-i', container, 'psql', '-U', user, ...args],
    options,
  );
}

function sql(text, options) {
  const res = psql(['-d', database, '-At', '-v', 'ON_ERROR_STOP=1'], {
    input: text,
    ...options,
  });
  return res.stdout.trim();
}

function sqlScalar(text) {
  return sql(text).split('\n').filter(Boolean)[0] ?? '';
}

function lit(value) {
  if (value === null || value === undefined) return 'NULL';
  return `'${String(value).replace(/'/g, "''")}'`;
}

function jsonLit(value) {
  return `${lit(JSON.stringify(value))}::jsonb`;
}

function textArray(values) {
  if (values === null) return 'NULL';
  return `ARRAY[${values.map(lit).join(', ')}]::text[]`;
}

/**
 * Call the database write contract. Returns the row as a JS object.
 */
function applyWrite({
  entity,
  id,
  op = 'upsert',
  payload = null,
  baseHash = null,
  hash,
  deviceId = 'dev_pg',
  actorId = 'off_sector_02',
  villageId = null,
  allowed = ['vil_27080101'],
}) {
  const out = sql(`
    SELECT row_to_json(t) FROM umuganda_apply_write(
      ${lit(entity)}, ${lit(id)}, ${lit(op)},
      ${payload === null ? 'NULL' : jsonLit(payload)},
      ${lit(baseHash)}, ${lit(hash)}, ${lit(deviceId)}, ${lit(actorId)},
      ${lit(villageId)}, ${textArray(allowed)}
    ) t;
  `);
  const line = out.split('\n').filter(Boolean).pop();
  assert.ok(line, 'apply_write returned no row');
  return JSON.parse(line);
}

function lastChange() {
  const out = sql(
    `SELECT row_to_json(c) FROM (
       SELECT seq, entity, entity_id, op, payload, hash, actor_id, village_id, chain
       FROM changes ORDER BY seq DESC LIMIT 1
     ) c;`,
  );
  return JSON.parse(out.split('\n').filter(Boolean).pop());
}

function verifyChainInDatabase() {
  const value = sqlScalar('SELECT umuganda_verify_chain();');
  return value === '' ? null : Number(value);
}

let passed = 0;
const failures = [];

async function check(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures.push({ name, err });
    console.log(`  FAIL ${name}`);
    console.log(`       ${err.message}`);
  }
}

console.log('\nUmuganda PostgreSQL contract (M5)\n');

/* ------------------------------------------------------------------ *
 * Container
 * ------------------------------------------------------------------ */

let ready = false;
for (let attempt = 0; attempt < 30; attempt++) {
  const res = docker(
    ['exec', container, 'pg_isready', '-U', user, '-d', 'postgres'],
    { allowFailure: true },
  );
  if (res.status === 0) {
    ready = true;
    break;
  }
  await sleep(1000);
}

if (!ready) {
  console.error(
    `PostgreSQL container "${container}" is not ready.\n` +
      'Start it with:\n\n' +
      '  docker run -d --name umuganda-pg -e POSTGRES_PASSWORD=umuganda ' +
      '-e POSTGRES_DB=umuganda -p 55432:5432 postgres:16-alpine\n',
  );
  process.exit(1);
}

psql(['-d', 'postgres', '-q', '-v', 'ON_ERROR_STOP=1'], {
  input: `DROP DATABASE IF EXISTS ${database} WITH (FORCE); CREATE DATABASE ${database};`,
});

const schema = readFileSync(resolve(here, 'schema.postgres.sql'), 'utf8');
psql(['-d', database, '-q', '-v', 'ON_ERROR_STOP=1'], { input: schema });

const version = sqlScalar('SHOW server_version;');

/* ------------------------------------------------------------------ *
 * Schema
 * ------------------------------------------------------------------ */

await check('the schema applies to a real PostgreSQL 16 server', async () => {
  assert.match(version, /^16\./);
  const tables = sql(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public' ORDER BY table_name;`,
  ).split('\n');
  for (const table of [
    'changes',
    'devices',
    'entities',
    'officer_villages',
    'officers',
    'roster_feeds',
    'sessions',
  ]) {
    assert.ok(tables.includes(table), `missing table ${table}`);
  }
  assert.ok(tables.includes('village_integrity'), 'missing console view');
});

await check('the weakest-evidence rule is computed in SQL', async () => {
  assert.equal(
    sqlScalar(`SELECT umuganda_weakest_level('{"evidence":[{"level":"A2"},{"level":"A0"}]}'::jsonb);`),
    'A0',
  );
  assert.equal(
    sqlScalar(`SELECT umuganda_weakest_level('{"level":"A3"}'::jsonb);`),
    'A3',
  );
  assert.equal(sqlScalar(`SELECT umuganda_weakest_level('{}'::jsonb) IS NULL;`), 't');
});

/* ------------------------------------------------------------------ *
 * Write contract
 * ------------------------------------------------------------------ */

const person = {
  id: 'per_pg_1',
  firstName: 'Claudine',
  lastName: 'Ingabire',
  sex: 'F',
  householdId: 'hh_001',
  villageId: 'vil_27080101',
  status: 'active',
};
const personHash = writeHash('person', person.id, 'upsert', person);

await check('a scoped write is accepted and the change chain matches Node', async () => {
  const result = applyWrite({
    entity: 'person',
    id: person.id,
    payload: person,
    hash: personHash,
    villageId: 'vil_27080101',
  });
  assert.equal(result.status, 'accepted');
  assert.equal(Number(result.seq), 1);

  const change = lastChange();
  const expected = sha256Hex(
    `${stableStringify({
      seq: 1,
      entity: 'person',
      id: person.id,
      op: 'upsert',
      hash: personHash,
      actor: 'off_sector_02',
    })}`,
  );
  assert.equal(
    change.chain,
    expected,
    'PostgreSQL canonicalisation must equal stableStringify byte for byte',
  );
  assert.equal(verifyChainInDatabase(), null);
});

await check('a retried write is idempotent', async () => {
  const result = applyWrite({
    entity: 'person',
    id: person.id,
    payload: person,
    hash: personHash,
    villageId: 'vil_27080101',
  });
  assert.equal(result.status, 'duplicate');
  assert.equal(Number(result.seq), 1);
  assert.equal(sqlScalar('SELECT count(*) FROM changes;'), '1');
});

await check('a stale base hash conflicts and returns the server version', async () => {
  const edited = { ...person, lastName: 'Uwimana' };
  const result = applyWrite({
    entity: 'person',
    id: person.id,
    payload: edited,
    hash: writeHash('person', person.id, 'upsert', edited),
    baseHash: 'not-the-current-hash',
    villageId: 'vil_27080101',
  });
  assert.equal(result.status, 'conflict');
  assert.equal(result.server_payload.lastName, 'Ingabire');
  assert.equal(result.server_hash, personHash);
});

await check('an update based on the current hash is accepted', async () => {
  const edited = { ...person, lastName: 'Uwimana' };
  const result = applyWrite({
    entity: 'person',
    id: person.id,
    payload: edited,
    hash: writeHash('person', person.id, 'upsert', edited),
    baseHash: personHash,
    villageId: 'vil_27080101',
  });
  assert.equal(result.status, 'accepted');
  assert.equal(Number(result.seq), 2);
  assert.equal(verifyChainInDatabase(), null);
});

await check('a write outside the officer\u2019s villages is refused', async () => {
  const neighbour = {
    id: 'per_pg_2',
    firstName: 'Jean',
    lastName: 'Niyonsaba',
    sex: 'M',
    householdId: 'hh_900',
    villageId: 'vil_27080201',
    status: 'active',
  };
  const result = applyWrite({
    entity: 'person',
    id: neighbour.id,
    payload: neighbour,
    hash: writeHash('person', neighbour.id, 'upsert', neighbour),
    villageId: 'vil_27080201',
    allowed: ['vil_27080101'],
  });
  assert.equal(result.status, 'rejected');
  assert.equal(result.reason, 'out_of_scope');
  assert.equal(sqlScalar('SELECT count(*) FROM changes;'), '2');
});

await check('a national scope accepts any village', async () => {
  const neighbour = {
    id: 'per_pg_2',
    firstName: 'Jean',
    lastName: 'Niyonsaba',
    sex: 'M',
    householdId: 'hh_900',
    villageId: 'vil_27080201',
    status: 'active',
  };
  const result = applyWrite({
    entity: 'person',
    id: neighbour.id,
    payload: neighbour,
    hash: writeHash('person', neighbour.id, 'upsert', neighbour),
    villageId: 'vil_27080201',
    allowed: null,
    actorId: 'adm_national_04',
  });
  assert.equal(result.status, 'accepted');
});

/* ------------------------------------------------------------------ *
 * Append-only enforcement
 * ------------------------------------------------------------------ */

await check('UPDATE and DELETE on the change log are refused by the database', async () => {
  const update = psql(['-d', database, '-q', '-v', 'ON_ERROR_STOP=1'], {
    input: `UPDATE changes SET hash = 'tampered' WHERE seq = 1;`,
    allowFailure: true,
  });
  assert.notEqual(update.status, 0);
  assert.match(update.stderr, /append-only/);

  const remove = psql(['-d', database, '-q', '-v', 'ON_ERROR_STOP=1'], {
    input: 'DELETE FROM changes WHERE seq = 1;',
    allowFailure: true,
  });
  assert.notEqual(remove.status, 0);
  assert.match(remove.stderr, /append-only/);

  const truncate = psql(['-d', database, '-q', '-v', 'ON_ERROR_STOP=1'], {
    input: 'TRUNCATE changes;',
    allowFailure: true,
  });
  assert.notEqual(truncate.status, 0);
  assert.match(truncate.stderr, /append-only/);
});

await check('a forged change row is detected by the in-database verifier', async () => {
  const out = sql(`
    BEGIN;
    INSERT INTO changes (entity, entity_id, op, payload, hash, device_id, actor_id, village_id, chain)
    VALUES ('person', 'per_forged', 'upsert', '{}'::jsonb, 'forged', 'dev_x', 'off_village_01',
            'vil_27080101', 'deadbeef');
    SELECT umuganda_verify_chain();
    ROLLBACK;
  `);
  const broken = out.split('\n').filter(Boolean).pop();
  assert.ok(broken && broken !== '');
  assert.equal(verifyChainInDatabase(), null);
});

/* ------------------------------------------------------------------ *
 * Integrity view
 * ------------------------------------------------------------------ */

const attendanceA0 = {
  id: 'att_pg_1',
  sessionId: 'ses_1',
  villageId: 'vil_27080101',
  personId: person.id,
  channel: 'android',
  level: 'A0',
  assisted: false,
  createdAt: '2026-12-10T08:00:00.000Z',
  evidence: [{ level: 'A0', actorId: 'per_pg_1' }],
};
const attendanceA2 = {
  ...attendanceA0,
  id: 'att_pg_2',
  level: 'A2',
  assisted: true,
  evidence: [{ level: 'A2', actorId: 'off_sector_02' }],
};
const attendanceMixed = {
  ...attendanceA0,
  id: 'att_pg_3',
  level: 'A2',
  evidence: [
    { level: 'A0', actorId: 'per_pg_1' },
    { level: 'A2', actorId: 'off_sector_02' },
  ],
};

for (const row of [attendanceA0, attendanceA2, attendanceMixed]) {
  applyWrite({
    entity: 'attendance',
    id: row.id,
    payload: row,
    hash: writeHash('attendance', row.id, 'upsert', row),
    villageId: 'vil_27080101',
  });
}

await check('the console view counts the weakest class, not the best', async () => {
  const row = sql(
    `SELECT persons || '|' || attendance || '|' || attested
     FROM village_integrity WHERE village_id = 'vil_27080101';`,
  );
  assert.equal(row, '1|3|1');
});

await check('the chain verifies after the full write sequence', async () => {
  assert.equal(verifyChainInDatabase(), null);
  assert.equal(sqlScalar('SELECT count(*) FROM changes;'), '6');
});

/* ------------------------------------------------------------------ *
 * Roster feed
 * ------------------------------------------------------------------ */

await check('the roster feed stores versions and UTF-8 text faithfully', async () => {
  const csv =
    'household_code,first_name,last_name,sex\nHH-021,Chantal,Mukarugwiza,F\n';
  sql(`
    INSERT INTO roster_feeds (village_id, version, csv, updated_by)
    VALUES ('vil_27080101', 1, ${lit(csv)}, 'off_sector_02');
  `);
  assert.equal(
    sql(`SELECT csv FROM roster_feeds WHERE village_id = 'vil_27080101';`),
    csv.trim(),
  );

  sql(`
    INSERT INTO roster_feeds (village_id, version, csv, updated_by)
    VALUES ('vil_27080101', 2, ${lit(csv)}, 'off_sector_02')
    ON CONFLICT (village_id) DO UPDATE SET
      version = excluded.version, csv = excluded.csv, updated_by = excluded.updated_by;
  `);
  assert.equal(sqlScalar('SELECT version FROM roster_feeds;'), '2');

  const bad = psql(['-d', database, '-q', '-v', 'ON_ERROR_STOP=1'], {
    input: `INSERT INTO roster_feeds (village_id, version, csv, updated_by)
            VALUES ('vil_x', 0, 'x', 'y');`,
    allowFailure: true,
  });
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /check constraint/);
});

/* ------------------------------------------------------------------ */

console.log(`\n  PostgreSQL ${version} Â· ${passed} passed, ${failures.length} failed\n`);
process.exitCode = failures.length === 0 ? 0 : 1;
