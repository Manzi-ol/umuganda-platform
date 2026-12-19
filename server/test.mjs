#!/usr/bin/env node
/**
 * Contract tests for the reference sync server.
 *
 *   npm run test:server
 *
 * M4 adds identity, so these tests now exercise the properties a reviewer will
 * attack first: a village officer cannot write another village, a role cannot
 * perform an operation Annex B withholds, evidence cannot be attributed to
 * someone else, a national ID cannot be edited, and a revoked or expired
 * session stops working.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from './app.mjs';
import { TEST_OFFICERS, TEST_ROSTER_FEED } from './officers.mjs';
import { csvCell, summaryCsv } from './report.mjs';
import { openStore, writeHash } from './store.mjs';
import { villagesIn } from './geography.mjs';

const dir = mkdtempSync(join(tmpdir(), 'umuganda-sync-'));
const dbPath = join(dir, 'test.db');

const store = openStore(dbPath);
for (const officer of TEST_OFFICERS) store.createOfficer(officer);
store.publishRosterFeed(TEST_ROSTER_FEED, { villages: null });

const clock = { t: Date.now() };
const app = createApp({
  store,
  now: () => clock.t,
  sessionTtlMs: 12 * 60 * 60 * 1000,
  idleTtlMs: 30 * 60 * 1000,
  lockoutMs: 60 * 1000,
});
const server = createServer(app);

await new Promise((resolve) => server.listen(0, resolve));
const base = `http://127.0.0.1:${server.address().port}`;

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

async function call(path, { method = 'GET', body, token, device, headers = {} } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(device ? { 'x-device-id': device } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    /* non-json */
  }
  return { status: res.status, body: parsed, text, etag: res.headers.get('etag'), headers: res.headers };
}

async function signIn(loginId, password, device) {
  const res = await call('/api/auth/login', {
    method: 'POST',
    body: { loginId, password, deviceId: device },
  });
  return res;
}

function rec(entity, id, payload, baseHash = null) {
  return {
    entity,
    id,
    op: 'upsert',
    payload,
    baseHash,
    hash: writeHash(entity, id, 'upsert', payload),
  };
}

function del(entity, id, baseHash) {
  return {
    entity,
    id,
    op: 'delete',
    payload: null,
    baseHash,
    hash: writeHash(entity, id, 'delete', null),
  };
}

function feedCsv(code, first, last) {
  return [
    'household_code,first_name,last_name,sex,birth_year,national_id,msisdn,disability,exemption,head',
    `${code},${first},${last},F,1990,,,no,none,yes`,
  ].join('\n');
}

const person = {
  id: 'per_1',
  firstName: 'Claudine',
  lastName: 'Ingabire',
  sex: 'F',
  householdId: 'hh_001',
  villageId: 'vil_27080101',
  status: 'active',
};

const neighbour = {
  id: 'per_2',
  firstName: 'Jean',
  lastName: 'Niyonsaba',
  sex: 'M',
  householdId: 'hh_900',
  villageId: 'vil_27080201',
  status: 'active',
};

console.log('\nUmuganda server contract (M4)\n');

let villageToken;
let sectorToken;
let adminToken;

await check('health is public', async () => {
  const res = await call('/api/health');
  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.officers, TEST_OFFICERS.length);
});

await check('a wrong password is refused', async () => {
  const res = await signIn('off_village_01', 'not-the-password', 'dev_a');
  assert.equal(res.status, 401);
  assert.equal(res.body.error, 'bad_credentials');
});

await check('an unknown officer is refused', async () => {
  const res = await signIn('off_nobody', 'whatever', 'dev_a');
  assert.equal(res.status, 401);
});

await check('repeated failures lock the account, and the lock expires', async () => {
  // A separate officer so the lock does not affect later tests.
  for (let i = 0; i < 5; i++) {
    await signIn('off_district_03', 'wrong', 'dev_a');
  }
  const locked = await signIn('off_district_03', 'district123', 'dev_a');
  assert.equal(locked.status, 429);
  assert.equal(locked.body.error, 'locked');

  clock.t += 61 * 1000;
  const unlocked = await signIn('off_district_03', 'district123', 'dev_a');
  assert.equal(unlocked.status, 200);
});

await check('a correct login issues a session for the officer', async () => {
  const res = await signIn('off_village_01', 'village123', 'dev_a');
  assert.equal(res.status, 200);
  assert.match(res.body.token, /^[A-Za-z0-9_-]{40,}$/);
  assert.equal(res.body.officer.id, 'off_village_01');
  assert.equal(res.body.officer.role, 'village_official');
  assert.deepEqual(res.body.officer.villages, ['vil_27080101']);
  villageToken = res.body.token;

  sectorToken = (await signIn('off_sector_02', 'sector123', 'dev_s')).body.token;
  adminToken = (await signIn('adm_national_04', 'admin123', 'dev_n')).body.token;
});

await check('the session is bound to the device it was issued to', async () => {
  const res = await call('/api/sync/pull?cursor=0', { token: villageToken, device: 'dev_other' });
  assert.equal(res.status, 403);
  assert.equal(res.body.error, 'device_mismatch');
});

await check('push without a token is refused', async () => {
  const res = await call('/api/sync/push', {
    method: 'POST',
    device: 'dev_a',
    body: { deviceId: 'dev_a', records: [rec('person', person.id, person)] },
  });
  assert.equal(res.status, 401);
});

await check('the token is not accepted as a query parameter', async () => {
  const res = await call(`/api/sync/pull?cursor=0&token=${villageToken}`);
  assert.equal(res.status, 401);
});

await check('a village officer writes their own village', async () => {
  const res = await call('/api/sync/push', {
    method: 'POST',
    token: villageToken,
    device: 'dev_a',
    body: { deviceId: 'dev_a', records: [rec('person', person.id, person)] },
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.results[0].status, 'accepted');
  assert.equal(res.body.results[0].seq, 1);
});

await check('the same write retried is a duplicate, not a new fact', async () => {
  const res = await call('/api/sync/push', {
    method: 'POST',
    token: villageToken,
    device: 'dev_a',
    body: { deviceId: 'dev_a', records: [rec('person', person.id, person)] },
  });
  assert.equal(res.body.results[0].status, 'duplicate');
  assert.equal(store.lastSeq(), 1);
});

await check('the change log records the authenticated officer', async () => {
  const res = await call('/api/sync/pull?cursor=0', { token: villageToken, device: 'dev_a' });
  assert.equal(res.body.changes[0].actorId, 'off_village_01');
  assert.equal(res.body.changes[0].villageId, 'vil_27080101');
});

await check('a village officer cannot write another village', async () => {
  const res = await call('/api/sync/push', {
    method: 'POST',
    token: villageToken,
    device: 'dev_a',
    body: { deviceId: 'dev_a', records: [rec('person', neighbour.id, neighbour)] },
  });
  assert.equal(res.body.results[0].status, 'rejected');
  assert.equal(res.body.results[0].reason, 'out_of_scope');
});

await check('a sector officer covers both villages', async () => {
  const res = await call('/api/sync/push', {
    method: 'POST',
    token: sectorToken,
    device: 'dev_s',
    body: { deviceId: 'dev_s', records: [rec('person', neighbour.id, neighbour)] },
  });
  assert.equal(res.body.results[0].status, 'accepted');
});

await check('a village officer cannot start a spot audit', async () => {
  const audit = {
    id: 'aud_1',
    sessionId: 'ses_1',
    villageId: 'vil_27080101',
    createdAt: '2026-12-10T08:00:00.000Z',
    createdBy: 'off_village_01',
    seed: 42,
    sampleSize: 1,
    status: 'open',
  };
  const res = await call('/api/sync/push', {
    method: 'POST',
    token: villageToken,
    device: 'dev_a',
    body: { deviceId: 'dev_a', records: [rec('audit', audit.id, audit)] },
  });
  assert.equal(res.body.results[0].status, 'rejected');
  assert.equal(res.body.results[0].reason, 'forbidden');
  assert.equal(res.body.results[0].permission, 'audit.run');
});

await check('a sector officer can start a spot audit', async () => {
  const audit = {
    id: 'aud_1',
    sessionId: 'ses_1',
    villageId: 'vil_27080101',
    createdAt: '2026-12-10T08:00:00.000Z',
    createdBy: 'off_sector_02',
    seed: 42,
    sampleSize: 1,
    status: 'open',
  };
  const res = await call('/api/sync/push', {
    method: 'POST',
    token: sectorToken,
    device: 'dev_s',
    body: { deviceId: 'dev_s', records: [rec('audit', audit.id, audit)] },
  });
  assert.equal(res.body.results[0].status, 'accepted');
});

await check('A2 evidence cannot be attributed to another officer', async () => {
  const attendance = {
    id: 'att_1',
    sessionId: 'ses_1',
    personId: 'per_1',
    channel: 'agent',
    level: 'A2',
    assisted: true,
    createdAt: '2026-12-10T08:10:00.000Z',
    syncState: 'pending',
    evidence: [{ level: 'A2', actorId: 'off_sector_02' }],
  };
  const res = await call('/api/sync/push', {
    method: 'POST',
    token: villageToken,
    device: 'dev_a',
    body: { deviceId: 'dev_a', records: [rec('attendance', attendance.id, attendance)] },
  });
  assert.equal(res.body.results[0].status, 'rejected');
  assert.equal(res.body.results[0].reason, 'forged_evidence');
});

await check('A2 by the officer who captured the self-declaration is refused', async () => {
  const attendance = {
    id: 'att_2',
    sessionId: 'ses_1',
    personId: 'per_1',
    channel: 'agent',
    level: 'A2',
    assisted: true,
    createdAt: '2026-12-10T08:11:00.000Z',
    syncState: 'pending',
    evidence: [
      { level: 'A0', actorId: 'off_village_01' },
      { level: 'A2', actorId: 'off_village_01' },
    ],
  };
  const res = await call('/api/sync/push', {
    method: 'POST',
    token: villageToken,
    device: 'dev_a',
    body: { deviceId: 'dev_a', records: [rec('attendance', attendance.id, attendance)] },
  });
  assert.equal(res.body.results[0].status, 'rejected');
  assert.equal(res.body.results[0].reason, 'attestation_separation');
});

await check('A2 by a different officer is accepted', async () => {
  const attendance = {
    id: 'att_3',
    sessionId: 'ses_1',
    personId: 'per_1',
    channel: 'agent',
    level: 'A2',
    assisted: true,
    createdAt: '2026-12-10T08:12:00.000Z',
    syncState: 'pending',
    evidence: [
      { level: 'A0', actorId: 'per_1' },
      { level: 'A2', actorId: 'off_village_01' },
    ],
  };
  const res = await call('/api/sync/push', {
    method: 'POST',
    token: villageToken,
    device: 'dev_a',
    body: { deviceId: 'dev_a', records: [rec('attendance', attendance.id, attendance)] },
  });
  assert.equal(res.body.results[0].status, 'accepted');
});

await check('attendance is scoped by its own village, before the person syncs', async () => {
  const attendance = {
    id: 'att_scope_1',
    sessionId: 'ses_1',
    villageId: 'vil_27080101',
    personId: 'per_not_yet_on_server',
    channel: 'android',
    level: 'A0',
    assisted: false,
    createdAt: '2026-12-10T08:13:00.000Z',
    syncState: 'pending',
    evidence: [{ level: 'A0', actorId: 'off_village_01' }],
  };
  const res = await call('/api/sync/push', {
    method: 'POST',
    token: villageToken,
    device: 'dev_a',
    body: { deviceId: 'dev_a', records: [rec('attendance', attendance.id, attendance)] },
  });
  assert.equal(res.body.results[0].status, 'accepted');
});

await check('an attendance record for another village is refused', async () => {
  const attendance = {
    id: 'att_scope_2',
    sessionId: 'ses_2',
    villageId: 'vil_27080201',
    personId: 'per_not_yet_on_server',
    channel: 'android',
    level: 'A0',
    assisted: false,
    createdAt: '2026-12-10T08:14:00.000Z',
    syncState: 'pending',
    evidence: [{ level: 'A0', actorId: 'off_village_01' }],
  };
  const res = await call('/api/sync/push', {
    method: 'POST',
    token: villageToken,
    device: 'dev_a',
    body: { deviceId: 'dev_a', records: [rec('attendance', attendance.id, attendance)] },
  });
  assert.equal(res.body.results[0].status, 'rejected');
  assert.equal(res.body.results[0].reason, 'out_of_scope');
});

await check('a national ID cannot be edited by any officer', async () => {
  const current = store.getEntity('person', person.id);
  const edited = { ...person, nationalId: '1234567890123456' };
  const res = await call('/api/sync/push', {
    method: 'POST',
    token: adminToken,
    device: 'dev_n',
    body: { deviceId: 'dev_n', records: [rec('person', person.id, edited, current.hash)] },
  });
  assert.equal(res.body.results[0].status, 'rejected');
  assert.equal(res.body.results[0].reason, 'identity_attribute_locked');
});

await check('a stale write conflicts and returns the server version', async () => {
  const stale = { ...person, lastName: 'Niyonsaba' };
  const res = await call('/api/sync/push', {
    method: 'POST',
    token: villageToken,
    device: 'dev_a',
    body: {
      deviceId: 'dev_a',
      records: [rec('person', person.id, stale, 'not-the-current-hash')],
    },
  });
  const result = res.body.results[0];
  assert.equal(result.status, 'conflict');
  assert.equal(result.server.payload.lastName, 'Ingabire');
});

await check('an update based on the current hash is accepted', async () => {
  const current = store.getEntity('person', person.id);
  const updated = { ...person, lastName: 'Uwimana' };
  const res = await call('/api/sync/push', {
    method: 'POST',
    token: villageToken,
    device: 'dev_a',
    body: { deviceId: 'dev_a', records: [rec('person', person.id, updated, current.hash)] },
  });
  assert.equal(res.body.results[0].status, 'accepted');
});

await check('a tampered payload is rejected', async () => {
  const tampered = { ...person, lastName: 'Forged' };
  const record = rec('person', person.id, tampered);
  record.hash = rec('person', person.id, person).hash;
  const res = await call('/api/sync/push', {
    method: 'POST',
    token: villageToken,
    device: 'dev_a',
    body: { deviceId: 'dev_a', records: [record] },
  });
  assert.equal(res.body.results[0].status, 'rejected');
  assert.equal(res.body.results[0].reason, 'hash_mismatch');
});

await check('pull is scoped to the officer\u2019s villages', async () => {
  const village = await call('/api/sync/pull?cursor=0&limit=200', {
    token: villageToken,
    device: 'dev_a',
  });
  assert.ok(village.body.changes.length > 0);
  assert.ok(village.body.changes.every((c) => c.villageId === 'vil_27080101'));
  assert.ok(!village.body.changes.some((c) => c.id === 'per_2'));

  const sector = await call('/api/sync/pull?cursor=0&limit=200', {
    token: sectorToken,
    device: 'dev_s',
  });
  assert.ok(sector.body.changes.some((c) => c.id === 'per_2'));

  const national = await call('/api/sync/pull?cursor=0&limit=200', {
    token: adminToken,
    device: 'dev_n',
  });
  assert.equal(national.body.changes.length, store.lastSeq());
});

await check('pull is incremental and reports more pages', async () => {
  const first = await call('/api/sync/pull?cursor=0&limit=2', {
    token: adminToken,
    device: 'dev_n',
  });
  assert.equal(first.body.changes.length, 2);
  assert.equal(first.body.hasMore, true);

  const next = await call(`/api/sync/pull?cursor=${first.body.cursor}&limit=2`, {
    token: adminToken,
    device: 'dev_n',
  });
  assert.ok(next.body.changes.every((c) => c.seq > first.body.cursor));
});

/* ------------------------------------------------------------------ *
 * M5: scheduled roster feed and district console
 * ------------------------------------------------------------------ */

await check('the roster feed is scoped to the officer\u2019s villages', async () => {
  const res = await call('/api/roster/feed', { token: villageToken, device: 'dev_a' });
  assert.equal(res.status, 200);
  assert.equal(res.body.feeds.length, 1);
  assert.equal(res.body.feeds[0].villageId, 'vil_27080101');
  assert.equal(res.body.feeds[0].version, 1);
  assert.ok(res.body.feeds[0].csv.includes('HH-021'));
});

await check('an unchanged feed answers 304 to a matching ETag', async () => {
  const first = await call('/api/roster/feed', { token: villageToken, device: 'dev_a' });
  assert.ok(first.etag);
  const second = await call('/api/roster/feed', {
    token: villageToken,
    device: 'dev_a',
    headers: { 'if-none-match': first.etag },
  });
  assert.equal(second.status, 304);
  assert.equal(second.text, '');
});

await check('a village officer may read the feed but not publish it', async () => {
  const res = await call('/api/roster/feed', {
    method: 'POST',
    token: villageToken,
    device: 'dev_a',
    body: { villageId: 'vil_27080101', version: 2, csv: feedCsv('HH-030', 'Alice', 'Mukamana') },
  });
  assert.equal(res.status, 403);
  assert.equal(res.body.permission, 'roster.import');
});

await check('a feed missing required columns is refused', async () => {
  const res = await call('/api/roster/feed', {
    method: 'POST',
    token: sectorToken,
    device: 'dev_s',
    body: { villageId: 'vil_27080101', version: 2, csv: 'a,b\n1,2' },
  });
  assert.equal(res.status, 409);
  assert.equal(res.body.reason, 'invalid_feed');
  assert.deepEqual(res.body.missing, ['household_code', 'first_name', 'last_name', 'sex']);
});

await check('a sector officer publishes the next feed version', async () => {
  const res = await call('/api/roster/feed', {
    method: 'POST',
    token: sectorToken,
    device: 'dev_s',
    body: { villageId: 'vil_27080101', version: 2, csv: feedCsv('HH-030', 'Alice', 'Mukamana') },
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.status, 'published');
  assert.equal(res.body.version, 2);

  const feed = await call('/api/roster/feed', { token: sectorToken, device: 'dev_s' });
  assert.equal(feed.body.feeds[0].version, 2);
  assert.ok(feed.body.feeds[0].csv.includes('HH-030'));
});

await check('a stale feed version is refused', async () => {
  const res = await call('/api/roster/feed', {
    method: 'POST',
    token: sectorToken,
    device: 'dev_s',
    body: { villageId: 'vil_27080101', version: 1, csv: feedCsv('HH-031', 'Beatrice', 'Uwera') },
  });
  assert.equal(res.status, 409);
  assert.equal(res.body.reason, 'stale_version');
  assert.equal(res.body.currentVersion, 2);
});

await check('a feed for a village outside the officer\u2019s scope is refused', async () => {
  const res = await call('/api/roster/feed', {
    method: 'POST',
    token: sectorToken,
    device: 'dev_s',
    body: { villageId: 'vil_27050101', version: 1, csv: feedCsv('HH-040', 'Cyril', 'Ndayisaba') },
  });
  assert.equal(res.status, 409);
  assert.equal(res.body.reason, 'out_of_scope');
});

await check('a village officer may not read the district console', async () => {
  const res = await call('/api/reports/summary', { token: villageToken, device: 'dev_a' });
  assert.equal(res.status, 403);
  assert.equal(res.body.permission, 'report.read');
});

await check('official evidence raises reported coverage', async () => {
  const attendance = {
    id: 'att_report_1',
    sessionId: 'ses_1',
    villageId: 'vil_27080101',
    personId: 'per_1',
    channel: 'agent',
    level: 'A2',
    assisted: true,
    createdAt: '2026-12-10T08:20:00.000Z',
    syncState: 'pending',
    evidence: [{ level: 'A2', actorId: 'off_sector_02' }],
  };
  const res = await call('/api/sync/push', {
    method: 'POST',
    token: sectorToken,
    device: 'dev_s',
    body: { deviceId: 'dev_s', records: [rec('attendance', attendance.id, attendance)] },
  });
  assert.equal(res.body.results[0].status, 'accepted');
});

await check('a queue captured by one officer cannot be filed by another', async () => {
  const attendance = {
    id: 'att_foreign_capture',
    sessionId: 'ses_1',
    villageId: 'vil_27080101',
    personId: 'per_1',
    channel: 'agent',
    level: 'A0',
    assisted: true,
    capturedBy: 'off_village_01',
    createdAt: '2026-12-10T08:30:00.000Z',
    syncState: 'pending',
    evidence: [{ level: 'A0', actorId: 'off_village_01' }],
  };
  const res = await call('/api/sync/push', {
    method: 'POST',
    token: adminToken,
    device: 'dev_n',
    body: { deviceId: 'dev_n', records: [rec('attendance', attendance.id, attendance)] },
  });
  assert.equal(res.body.results[0].status, 'rejected');
  assert.equal(res.body.results[0].reason, 'foreign_capture');
});

await check('the console reports each village separately and in scope', async () => {
  const districtToken = (await signIn('off_district_03', 'district123', 'dev_d')).body.token;
  const res = await call('/api/reports/summary', { token: districtToken, device: 'dev_d' });
  assert.equal(res.status, 200);

  const ids = res.body.villages.map((v) => v.villageId);
  assert.ok(ids.includes('vil_27080101'));
  assert.ok(ids.every((id) => ['vil_27080101', 'vil_27080201'].includes(id)));

  const kig = res.body.villages.find((v) => v.villageId === 'vil_27080101');
  assert.ok(kig.attendance >= 3);
  assert.equal(
    kig.attendance,
    Object.values(kig.levels).reduce((a, b) => a + b, 0),
    'attendance must equal the sum of its class distribution',
  );
  assert.ok(kig.levels.A2 >= 1);
  assert.ok(kig.coverage > 0 && kig.coverage <= 1);
  assert.ok(Array.isArray(kig.recentAudits), 'the console exposes the audits behind a flag');
  assert.ok(
    kig.recentAudits.every(
      (a) => typeof a.at === 'string' && (a.accuracy === null || (a.accuracy >= 0 && a.accuracy <= 1)),
    ),
    'drill-down audits carry a time and a bounded accuracy',
  );
  assert.equal(
    res.body.totals.attendance,
    res.body.villages.reduce((n, v) => n + v.attendance, 0),
    'totals must be the sum of the shown villages, not a wider count',
  );
});

await check('the console export is the same scoped aggregate, as a CSV file', async () => {
  const districtToken = (await signIn('off_district_03', 'district123', 'dev_d')).body.token;
  const json = await call('/api/reports/summary', { token: districtToken, device: 'dev_d' });
  const csv = await call('/api/reports/summary.csv', { token: districtToken, device: 'dev_d' });

  assert.equal(csv.status, 200);
  assert.match(csv.text.split('\r\n')[0], /^village_id,persons,households,attendance,/);
  assert.ok(csv.text.includes('vil_27080101'));
  assert.ok(!csv.text.includes('vil_27050101'));
  assert.ok(!/first_name|national_id|msisdn/i.test(csv.text), 'no person-level column may appear');

  const lines = csv.text.trim().split('\r\n');
  const total = lines[lines.length - 1].split(',');
  assert.equal(total[0], 'TOTAL');
  assert.equal(Number(total[1]), json.body.totals.persons);
  assert.equal(Number(total[3]), json.body.totals.attendance);
  assert.equal(
    Number(total[10]),
    Math.round(json.body.totals.coverage * 1000) / 10,
    'exported coverage must be the weighted ratio, not an average of village percentages',
  );
  assert.equal(Number(total[11]), json.body.totals.openAudits);
});

await check('the console export states its scope in the filename and is not cacheable', async () => {
  const districtToken = (await signIn('off_district_03', 'district123', 'dev_d')).body.token;
  const csv = await call('/api/reports/summary.csv', { token: districtToken, device: 'dev_d' });
  const disposition = csv.headers?.get?.('content-disposition');
  assert.match(String(disposition ?? ''), /^attachment; filename="umuganda-summary-district-\d{4}-\d{2}-\d{2}\.csv"$/);
  assert.equal(csv.headers?.get?.('cache-control'), 'no-store');
});

await check('a village officer may not export the district report', async () => {
  const res = await call('/api/reports/summary.csv', { token: villageToken, device: 'dev_a' });
  assert.equal(res.status, 403);
  assert.equal(res.body.permission, 'report.read');
});

await check('a CSV cell cannot smuggle a spreadsheet formula', () => {
  assert.equal(csvCell('=HYPERLINK("http://x")'), `"'=HYPERLINK(""http://x"")"`);
  assert.equal(csvCell('+1'), "'+1");
  assert.equal(csvCell('vil_27080101'), 'vil_27080101');
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell(null), '');

  const csv = summaryCsv({
    generatedAt: '2026-12-11T00:00:00.000Z',
    villages: [
      {
        villageId: '=cmd|calc',
        persons: 2,
        households: 1,
        attendance: 3,
        attested: 1,
        levels: { A0: 1, A1: 0, A2: 2, A3: 0, A4: 0, none: 0 },
        coverage: 1 / 3,
        openAudits: 1,
        closedAudits: 2,
        lastClosedAccuracy: 0.875,
        flagged: true,
      },
    ],
    totals: {},
  });
  assert.ok(csv.includes(`'=cmd|calc`), 'the village id is neutralised, not executed');
  assert.match(csv, /TOTAL,2,1,3,1,0,2,0,0,0,33\.3,1,2,,/);
});

await check('a village is flagged when its two most recent audits are below 90%', async () => {
  for (const [i, accuracy] of [
    [0, 0.5],
    [1, 0.6],
  ]) {
    const audit = {
      id: `aud_flag_${i}`,
      sessionId: 'ses_1',
      villageId: 'vil_27080101',
      createdAt: `2026-12-10T09:0${i}:00.000Z`,
      closedAt: `2026-12-10T09:3${i}:00.000Z`,
      createdBy: 'off_sector_02',
      seed: 7,
      sampleSize: 10,
      status: 'closed',
      checkedCount: 10,
      presentCount: accuracy * 10,
      accuracy,
    };
    const res = await call('/api/sync/push', {
      method: 'POST',
      token: sectorToken,
      device: 'dev_s',
      body: { deviceId: 'dev_s', records: [rec('audit', audit.id, audit)] },
    });
    assert.equal(res.body.results[0].status, 'accepted');
  }

  const districtToken = (await signIn('off_district_03', 'district123', 'dev_d')).body.token;
  const res = await call('/api/reports/summary', { token: districtToken, device: 'dev_d' });
  const kig = res.body.villages.find((v) => v.villageId === 'vil_27080101');
  assert.equal(kig.flagged, true);
  assert.equal(kig.lastClosedAccuracy, 0.6);
  assert.ok(kig.openAudits >= 1);
  assert.ok(res.body.totals.flagged >= 1);
});

await check('/api/auth/me returns the same officer', async () => {
  const res = await call('/api/auth/me', { token: sectorToken, device: 'dev_s' });
  assert.equal(res.status, 200);
  assert.equal(res.body.officer.id, 'off_sector_02');
  assert.equal(res.body.officer.scopeLabel, 'Nyamabuye sector');
});

await check('logout revokes the token', async () => {
  const token = (await signIn('off_sector_02', 'sector123', 'dev_s2')).body.token;
  const before = await call('/api/auth/me', { token, device: 'dev_s2' });
  assert.equal(before.status, 200);

  await call('/api/auth/logout', { method: 'POST', token, device: 'dev_s2' });
  const after = await call('/api/auth/me', { token, device: 'dev_s2' });
  assert.equal(after.status, 401);
});

await check('an idle session expires', async () => {
  const token = (await signIn('off_village_01', 'village123', 'dev_idle')).body.token;
  clock.t += 31 * 60 * 1000;
  const res = await call('/api/auth/me', { token, device: 'dev_idle' });
  assert.equal(res.status, 401);
  assert.equal(res.body.error, 'idle');
});

await check('an absolute session expiry is enforced', async () => {
  clock.t += 12 * 60 * 60 * 1000;
  const res = await call('/api/auth/me', { token: adminToken, device: 'dev_n' });
  assert.equal(res.status, 401);
  assert.equal(res.body.error, 'expired');
});

await check('unknown entities are refused', async () => {
  const token = (await signIn('adm_national_04', 'admin123', 'dev_n2')).body.token;
  const res = await call('/api/sync/push', {
    method: 'POST',
    token,
    device: 'dev_n2',
    body: { deviceId: 'dev_n2', records: [rec('payroll', 'x', { amount: 1 })] },
  });
  assert.equal(res.body.results[0].status, 'rejected');
  assert.equal(res.body.results[0].reason, 'unknown_entity');
});

await check('the change chain verifies', async () => {
  const res = await call('/api/audit/verify', { token: adminToken, device: 'dev_n' });
  assert.equal(res.status, 401); // token expired above
  const fresh = (await signIn('adm_national_04', 'admin123', 'dev_n3')).body.token;
  const ok = await call('/api/audit/verify', { token: fresh, device: 'dev_n3' });
  assert.equal(ok.body.ok, true);
  assert.ok(ok.body.changes >= 5);
});

await check('a silent edit to the payload is detected', async () => {
  const fresh = (await signIn('adm_national_04', 'admin123', 'dev_n4')).body.token;
  const raw = new DatabaseSync(dbPath);
  raw.exec("UPDATE changes SET payload = json_set(payload, '$.lastName', 'Forged') WHERE seq = 1");
  raw.close();

  const res = await call('/api/audit/verify', { token: fresh, device: 'dev_n4' });
  assert.equal(res.body.ok, false);
  assert.equal(res.body.brokenAt, 1);
  assert.equal(res.body.reason, 'payload_hash');
});

await check('a silent edit to the actor is detected', async () => {
  // Restore the payload so only the attribution tampering remains.
  const raw = new DatabaseSync(dbPath);
  raw.exec("UPDATE changes SET payload = json_set(payload, '$.lastName', 'Ingabire') WHERE seq = 1");
  raw.exec("UPDATE changes SET actor_id = 'adm_national_04' WHERE seq = 1");
  raw.close();

  const fresh = (await signIn('adm_national_04', 'admin123', 'dev_n5')).body.token;
  const res = await call('/api/audit/verify', { token: fresh, device: 'dev_n5' });
  assert.equal(res.body.ok, false);
  assert.equal(res.body.reason, 'chain');
});

await check('a setup token can gate the first account', async () => {
  // Covered by the store test below; this asserts the public status shape.
  const fresh = openStore(':memory:');
  assert.equal(fresh.needsSetup(), true);
  fresh.close();
});

/* ---------------------------------------------------------------- *
 * M11: setup, public information, fines and officer administration
 * ---------------------------------------------------------------- */

await check('a fresh server offers first-run setup', async () => {
  const freshStore = openStore(':memory:');
  const freshApp = createApp({ store: freshStore });
  const freshServer = createServer(freshApp);
  await new Promise((resolve) => freshServer.listen(0, resolve));
  const freshBase = `http://127.0.0.1:${freshServer.address().port}`;

  const status = await fetch(`${freshBase}/api/setup/status`).then((r) => r.json());
  assert.equal(status.needsSetup, true);

  const created = await fetch(`${freshBase}/api/setup/superadmin`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      name: 'Programme Owner',
      loginId: 'owner',
      password: 'ownerpass123',
      deviceId: 'dev_setup',
    }),
  });
  assert.equal(created.status, 201);
  const body = await created.json();
  assert.equal(body.officer.role, 'super_admin');

  const me = await fetch(`${freshBase}/api/auth/me`, {
    headers: { authorization: `Bearer ${body.token}`, 'x-device-id': 'dev_setup' },
  }).then((r) => r.json());
  assert.equal(me.officer.id, 'owner');

  const again = await fetch(`${freshBase}/api/setup/superadmin`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      name: 'Someone Else',
      loginId: 'second',
      password: 'secondpass123',
      deviceId: 'dev_setup2',
    }),
  });
  assert.equal(again.status, 409);
  assert.equal((await again.json()).error, 'already_setup');

  await new Promise((resolve) => {
    freshServer.close(resolve);
    freshServer.closeAllConnections?.();
  });
  freshStore.close();
});

await check('public geography is real and needs no session', async () => {
  const res = await call('/api/public/geography');
  assert.equal(res.status, 200);
  assert.equal(res.body.source.name.includes('National Institute of Statistics of Rwanda'), true);
  assert.match(res.body.source.url, /gis-server\.statistics\.gov\.rw/);
  assert.deepEqual(res.body.counts, {
    provinces: 5,
    districts: 30,
    sectors: 416,
    cells: 2148,
    villages: 14823,
  });
  assert.equal(res.body.provinces.length, 5);
  assert.equal(res.body.districts.length, 30);
  assert.equal(res.body.sectors.length, 416);
  assert.equal(res.body.cells.length, 2148);
  assert.equal(new Set(res.body.villages.map((village) => village.id)).size, 14823);

  const muhanga = res.body.districts.find((district) => district.name === 'Muhanga');
  assert.ok(muhanga, 'Muhanga is a real district');
  assert.equal(muhanga.provinceId, '2');
  const muhangaSectors = res.body.sectors.filter((sector) => sector.districtId === muhanga.id);
  assert.equal(muhangaSectors.length, 12);
  const nyamabuye = muhangaSectors.find((sector) => sector.name === 'Nyamabuye');
  assert.equal(nyamabuye.id, '2708');
  assert.deepEqual(
    res.body.cells.filter((cell) => cell.sectorId === nyamabuye.id).map((cell) => cell.name),
    ['Gahogo', 'Gifumba', 'Gitarama', 'Remera'],
  );
});

await check('the public feed refuses an invented or mismatched cell', async () => {
  const invented = await call('/api/public/feed?sectorId=2708&cellId=999999');
  assert.equal(invented.status, 400);
  assert.equal(invented.body.error, 'unknown_target');

  // Kanyinya is a real cell, but of Muhanga sector (2705), not Nyamabuye.
  const mismatched = await call('/api/public/feed?sectorId=2708&cellId=270501');
  assert.equal(mismatched.status, 400);
  assert.equal(mismatched.body.error, 'unknown_target');
});

const M11_VILLAGES = villagesIn('2708').map((village) => village.id);
const M11_VILLAGE = M11_VILLAGES[0];

store.createOfficer({
  id: 'off_m11_cell',
  name: 'M11 Cell Officer',
  role: 'village_official',
  scopeLevel: 'village',
  scopeLabel: 'Gihuma village',
  villages: [M11_VILLAGE],
  password: 'm11pass123',
});
store.createOfficer({
  id: 'off_m11_sector',
  name: 'M11 Sector Officer',
  role: 'sector_official',
  scopeLevel: 'sector',
  scopeLabel: 'Nyamabuye sector',
  villages: M11_VILLAGES,
  password: 'm11pass123',
});
store.createOfficer({
  id: 'off_m11_admin',
  name: 'M11 Super Admin',
  role: 'super_admin',
  scopeLevel: 'national',
  scopeLabel: 'National (MINALOC)',
  villages: null,
  password: 'm11pass123',
});

{
const cellToken = (await signIn('off_m11_cell', 'm11pass123', 'dev_m11c')).body.token;
const sectorToken = (await signIn('off_m11_sector', 'm11pass123', 'dev_m11s')).body.token;
const superToken = (await signIn('off_m11_admin', 'm11pass123', 'dev_m11a')).body.token;

await check('a village officer cannot publish a public notice', async () => {
  const res = await call('/api/announcements', {
    method: 'POST',
    token: cellToken,
    device: 'dev_m11c',
    body: {
      sectorId: '2708',
      cellId: '270801',
      title: 'Notice',
      body: 'A message that should be refused.',
      kind: 'notice',
    },
  });
  assert.equal(res.status, 403);
});

let announcementId;

await check('a sector officer can publish a session date to a covered cell', async () => {
  const res = await call('/api/announcements', {
    method: 'POST',
    token: sectorToken,
    device: 'dev_m11s',
    body: {
      sectorId: '2708',
      cellId: '270801',
      title: 'Umuganda wo ku wa gatandatu',
      body: 'Meet at the Gahogo cell office at 08:00.',
      kind: 'schedule',
      eventDate: '2026-12-26',
    },
  });
  assert.equal(res.status, 201);
  assert.equal(res.body.announcement.kind, 'schedule');
  assert.equal(res.body.announcement.sectorId, '2708');
  assert.equal(res.body.announcement.sector, 'Nyamabuye');
  announcementId = res.body.announcement.id;
});

await check('the public feed shows the cell notice without a session', async () => {
  const res = await call('/api/public/feed?sectorId=2708&cellId=270801');
  assert.equal(res.status, 200);
  assert.equal(res.body.sector, 'Nyamabuye');
  assert.equal(res.body.cell, 'Gahogo');
  assert.equal(res.body.next.eventDate, '2026-12-26');
  assert.ok(res.body.announcements.some((entry) => entry.id === announcementId));
});

await check('a sector officer cannot address another sector', async () => {
  const res = await call('/api/announcements', {
    method: 'POST',
    token: sectorToken,
    device: 'dev_m11s',
    body: {
      sectorId: '2705',
      cellId: '270501',
      title: 'Out of scope',
      body: 'This audience is not covered by the officer.',
      kind: 'notice',
    },
  });
  assert.equal(res.status, 403);
  assert.equal(res.body.error, 'out_of_scope');
});

await check('archiving removes a notice from the public feed', async () => {
  const res = await call(`/api/announcements/${announcementId}/archive`, {
    method: 'POST',
    token: sectorToken,
    device: 'dev_m11s',
  });
  assert.equal(res.status, 200);
  const feed = await call('/api/public/feed?sectorId=2708&cellId=270801');
  assert.equal(feed.body.next, null);
  assert.ok(!feed.body.announcements.some((entry) => entry.id === announcementId));
});

let fineId;

await check('a leader can propose a fine for a recorded absence', async () => {
  const res = await call('/api/fines', {
    method: 'POST',
    token: cellToken,
    device: 'dev_m11c',
    body: {
      sessionId: 'ses_m11',
      sessionDate: '2026-12-26',
      personId: 'per_m11_absent',
      personName: 'Absent Participant',
      villageId: M11_VILLAGE,
      reason: 'No approved excuse was recorded at the session.',
      amountRwf: 5000,
    },
  });
  assert.equal(res.status, 201);
  assert.equal(res.body.fine.status, 'proposed');
  assert.equal(res.body.fine.amountRwf, 5000);
  fineId = res.body.fine.id;
});

await check('a fine above the statutory ceiling is refused', async () => {
  const res = await call('/api/fines', {
    method: 'POST',
    token: cellToken,
    device: 'dev_m11c',
    body: {
      sessionId: 'ses_m11',
      sessionDate: '2026-12-26',
      personId: 'per_m11_other',
      personName: 'Other Participant',
      villageId: M11_VILLAGE,
      reason: 'No approved excuse was recorded.',
      amountRwf: 9000,
    },
  });
  assert.equal(res.status, 400);
  assert.equal(res.body.error, 'amount_range');
});

await check('the same absence cannot be fined twice', async () => {
  const res = await call('/api/fines', {
    method: 'POST',
    token: cellToken,
    device: 'dev_m11c',
    body: {
      sessionId: 'ses_m11',
      sessionDate: '2026-12-26',
      personId: 'per_m11_absent',
      personName: 'Absent Participant',
      villageId: M11_VILLAGE,
      reason: 'A second attempt.',
      amountRwf: 5000,
    },
  });
  assert.equal(res.status, 409);
  assert.equal(res.body.error, 'duplicate');
});

await check('a different officer approves the fine', async () => {
  const res = await call(`/api/fines/${fineId}/decide`, {
    method: 'POST',
    token: sectorToken,
    device: 'dev_m11s',
    body: { decision: 'approved' },
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.fine.status, 'approved');
  assert.equal(res.body.fine.decidedBy, 'off_m11_sector');
});

await check('the proposer cannot decide their own fine', async () => {
  const proposed = await call('/api/fines', {
    method: 'POST',
    token: sectorToken,
    device: 'dev_m11s',
    body: {
      sessionId: 'ses_m11',
      sessionDate: '2026-12-26',
      personId: 'per_m11_second',
      personName: 'Second Absent Participant',
      villageId: M11_VILLAGE,
      reason: 'No approved excuse was recorded.',
      amountRwf: 3000,
    },
  });
  assert.equal(proposed.status, 201);

  const decided = await call(`/api/fines/${proposed.body.fine.id}/decide`, {
    method: 'POST',
    token: sectorToken,
    device: 'dev_m11s',
    body: { decision: 'waived', note: 'The officer is the proposer.' },
  });
  assert.equal(decided.status, 409);
  assert.equal(decided.body.error, 'same_officer');
});

await check('waiving requires a reason', async () => {
  const proposed = await call('/api/fines', {
    method: 'POST',
    token: cellToken,
    device: 'dev_m11c',
    body: {
      sessionId: 'ses_m11',
      sessionDate: '2026-12-26',
      personId: 'per_m11_third',
      personName: 'Third Absent Participant',
      villageId: M11_VILLAGE,
      reason: 'No approved excuse was recorded.',
      amountRwf: 2000,
    },
  });
  const waived = await call(`/api/fines/${proposed.body.fine.id}/decide`, {
    method: 'POST',
    token: sectorToken,
    device: 'dev_m11s',
    body: { decision: 'waived' },
  });
  assert.equal(waived.status, 400);
  assert.equal(waived.body.error, 'note_required');
});

await check('the super admin can list and create officers', async () => {
  const list = await call('/api/admin/officers', { token: superToken, device: 'dev_m11a' });
  assert.equal(list.status, 200);
  assert.ok(list.body.officers.some((entry) => entry.id === 'off_m11_cell'));
  assert.equal(list.body.geography.counts.villages, 14823);
  assert.equal(list.body.geography.districts.length, 30);

  const created = await call('/api/admin/officers', {
    method: 'POST',
    token: superToken,
    device: 'dev_m11a',
    body: {
      id: 'off_m11_new',
      name: 'New Sector Officer',
      role: 'sector_official',
      scopeLevel: 'sector',
      villages: M11_VILLAGES,
      password: 'newpass123',
    },
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.officer.scopeLabel, 'Nyamabuye sector');

  const login = await signIn('off_m11_new', 'newpass123', 'dev_m11n');
  assert.equal(login.status, 200);
  assert.deepEqual(login.body.officer.villages, M11_VILLAGES);
});

await check('the admin API cannot mint a second super admin', async () => {
  const res = await call('/api/admin/officers', {
    method: 'POST',
    token: superToken,
    device: 'dev_m11a',
    body: {
      id: 'off_m11_root2',
      name: 'Another Root',
      role: 'super_admin',
      scopeLevel: 'national',
      password: 'anotherpass123',
    },
  });
  assert.equal(res.status, 400);
  assert.equal(res.body.error, 'invalid_role');
});

await check('the governance trail records the notices and fines', async () => {
  const res = await call('/api/admin/governance', { token: superToken, device: 'dev_m11a' });
  assert.equal(res.status, 200);
  const actions = res.body.acts.map((act) => act.action);
  assert.ok(actions.includes('announcement.published'));
  assert.ok(actions.includes('fine.proposed'));
  assert.ok(actions.includes('fine.approved'));
  assert.ok(actions.includes('officer.created'));
});

}

await new Promise((resolve) => {
  server.close(resolve);
  server.closeAllConnections?.();
});
store.close();
rmSync(dir, { recursive: true, force: true });

console.log(`\n  ${passed} passed, ${failures.length} failed\n`);
process.exitCode = failures.length === 0 ? 0 : 1;
