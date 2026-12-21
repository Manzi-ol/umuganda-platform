#!/usr/bin/env node
/**
 * Optional, local-only review fixture.
 *
 * This script is never called by `server/index.mjs`. It exists so a reviewer
 * can populate an already-set-up local reference server with a coherent,
 * governance-respecting sample: named officers, households and people,
 * attendance with evidence, work outputs, spot audits, a roster feed,
 * announcements and human-proposed/human-decided fines.
 *
 * It is deliberately opt-in (`--local`) and confined to `server/data/`.
 * A fresh database must still complete the one-time super admin setup in the
 * UI first; this script refuses to create a second root account.
 */
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore, writeHash } from './store.mjs';
import { villagesIn } from './geography.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = resolve(here, 'data');
const argDb = process.argv.find((arg) => arg.startsWith('--db='));
const dbPath = argDb ? resolve(argDb.slice(5)) : resolve(dataDir, 'umuganda.db');

if (!process.argv.includes('--local')) {
  console.error('Refusing to seed without --local. Use: npm run seed:review');
  process.exit(2);
}
if (!dbPath.startsWith(dataDir)) {
  console.error(`Refusing to seed outside ${dataDir}: ${dbPath}`);
  process.exit(2);
}

const store = openStore(dbPath);
const superAdmin = store.db
  .prepare("SELECT id, name FROM officers WHERE role = 'super_admin' AND status = 'active' ORDER BY created_at LIMIT 1")
  .get();
if (!superAdmin) {
  console.error('Create the single super administrator in the app first, then run this seed.');
  store.close();
  process.exit(3);
}

const now = new Date().toISOString();
const today = now.slice(0, 10);
const sectorId = '2708'; // Nyamabuye
const cellIds = ['270801', '270802', '270803', '270804'];
const sectorVillages = villagesIn(sectorId).map((v) => v.id);
const gihumaVillages = villagesIn(sectorId, '270801').map((v) => v.id);

const officers = [
  {
    id: 'off_village_gihuma',
    name: 'Umuhoza Jean',
    role: 'village_official',
    scopeLevel: 'village',
    scopeLabel: 'Gahogo cell villages, Nyamabuye sector',
    password: 'Village123!',
    villages: gihumaVillages,
  },
  {
    id: 'off_sector_nyamabuye',
    name: 'Habimana Eric',
    role: 'sector_official',
    scopeLevel: 'sector',
    scopeLabel: 'Nyamabuye sector, Muhanga',
    password: 'Sector123!',
    villages: sectorVillages,
  },
  {
    id: 'off_district_muhanga',
    name: 'Mukamana Solange',
    role: 'district_official',
    scopeLevel: 'district',
    scopeLabel: 'Muhanga district, Southern Province',
    password: 'District123!',
    villages: sectorVillages,
  },
];

for (const officer of officers) {
  const created = store.createOfficer(officer);
  if (created) console.log(`officer created: ${officer.id}`);
  // Keep the allow-list deterministic on repeat runs.
  store.db.prepare('DELETE FROM officer_villages WHERE officer_id = ?').run(officer.id);
  const insert = store.db.prepare(
    'INSERT OR IGNORE INTO officer_villages(officer_id, village_id) VALUES(?, ?)',
  );
  for (const village of officer.villages) insert.run(officer.id, village);
}

function context(officerId, role, villages) {
  return { deviceId: 'dev_review_seed', officerId, role, villages };
}

/** Idempotent: an existing record with the same id is never rewritten. */
function put(entity, id, payload, ctx) {
  if (store.getEntity(entity, id)) return 'exists';
  const record = {
    entity,
    id,
    op: 'upsert',
    payload,
    baseHash: null,
    hash: writeHash(entity, id, 'upsert', payload),
  };
  const result = store.applyWrite(record, ctx);
  if (result.status !== 'accepted' && result.status !== 'duplicate') {
    throw new Error(`${entity}/${id}: ${result.reason ?? result.status}`);
  }
  return result.status;
}

const sectorCtx = context('off_sector_nyamabuye', 'sector_official', sectorVillages);
const villageCtx = context('off_village_gihuma', 'village_official', gihumaVillages);
const nationalCtx = context(superAdmin.id, 'super_admin', null);

const households = [
  { id: 'hh_001', villageId: 'vil_27080101', headPersonId: 'per_001' },
  { id: 'hh_002', villageId: 'vil_27080101', headPersonId: 'per_003' },
  { id: 'hh_003', villageId: 'vil_27080201', headPersonId: 'per_004' },
  { id: 'hh_004', villageId: 'vil_27080102', headPersonId: 'per_005' },
  { id: 'hh_005', villageId: 'vil_27080301', headPersonId: 'per_006' },
];

const people = [
  { id: 'per_001', nationalId: '1198470012345601', firstName: 'Claudine', lastName: 'Ingabire', sex: 'F', birthYear: 1984, disability: false, exemption: 'none', msisdn: '0788100201', villageId: 'vil_27080101', householdId: 'hh_001', status: 'active' },
  { id: 'per_002', nationalId: '1198070056781202', firstName: 'Jean', lastName: 'Ingabire', sex: 'M', birthYear: 1980, disability: false, exemption: 'none', msisdn: '0788100202', villageId: 'vil_27080101', householdId: 'hh_001', status: 'active' },
  { id: 'per_003', nationalId: '1200070012345603', firstName: 'Alice', lastName: 'Uwimana', sex: 'F', birthYear: 2000, disability: false, exemption: 'none', msisdn: '0788100203', villageId: 'vil_27080101', householdId: 'hh_002', status: 'active' },
  { id: 'per_004', nationalId: null, firstName: 'Emmanuel', lastName: 'Nsengimana', sex: 'M', birthYear: 1962, disability: false, exemption: 'age', msisdn: '0788100204', villageId: 'vil_27080201', householdId: 'hh_003', status: 'active' },
  { id: 'per_005', nationalId: '1199270012345605', firstName: 'Marie', lastName: 'Mukamana', sex: 'F', birthYear: 1992, disability: false, exemption: 'none', msisdn: '0788100205', villageId: 'vil_27080102', householdId: 'hh_004', status: 'active' },
  { id: 'per_006', nationalId: '1198870012345606', firstName: 'Patrick', lastName: 'Habimana', sex: 'M', birthYear: 1988, disability: false, exemption: 'none', msisdn: '0788100206', villageId: 'vil_27080301', householdId: 'hh_005', status: 'active' },
];

for (const household of households) put('household', household.id, household, sectorCtx);
for (const person of people) put('person', person.id, person, sectorCtx);

const attendances = [
  { id: 'att_001', sessionId: 'sess_2026_12_19_gihuma', villageId: 'vil_27080101', personId: 'per_001', channel: 'agent', level: 'A1', attestedBy: 'off_village_gihuma', attestedAt: now, assisted: true, capturedBy: 'off_village_gihuma', createdAt: now, syncState: 'synced', evidence: [{ level: 'A1', actorId: 'off_village_gihuma', at: now }] },
  { id: 'att_002', sessionId: 'sess_2026_12_19_gihuma', villageId: 'vil_27080101', personId: 'per_002', channel: 'agent', level: 'A1', attestedBy: 'off_village_gihuma', attestedAt: now, assisted: true, capturedBy: 'off_village_gihuma', createdAt: now, syncState: 'synced', evidence: [{ level: 'A1', actorId: 'off_village_gihuma', at: now }] },
  { id: 'att_003', sessionId: 'sess_2026_12_19_gihuma', villageId: 'vil_27080101', personId: 'per_003', channel: 'agent', level: 'A0', assisted: false, capturedBy: 'off_village_gihuma', createdAt: now, syncState: 'synced', evidence: [{ level: 'A0', actorId: 'per_003', at: now }] },
  { id: 'att_004', sessionId: 'sess_2026_12_19_gifumba', villageId: 'vil_27080201', personId: 'per_004', channel: 'web', level: 'A2', attestedBy: superAdmin.id, attestedAt: now, assisted: true, capturedBy: superAdmin.id, createdAt: now, syncState: 'synced', evidence: [{ level: 'A0', actorId: 'per_004', at: now }, { level: 'A2', actorId: superAdmin.id, at: now }] },
  { id: 'att_005', sessionId: 'sess_2026_12_19_kamazuru', villageId: 'vil_27080102', personId: 'per_005', channel: 'agent', level: 'A0', assisted: false, capturedBy: 'off_village_gihuma', createdAt: now, syncState: 'synced', evidence: [{ level: 'A0', actorId: 'per_005', at: now }] },
];
for (const attendance of attendances) {
  const ctx = attendance.capturedBy === superAdmin.id ? nationalCtx : villageCtx;
  put('attendance', attendance.id, attendance, ctx);
}

const workOutputs = [
  { id: 'wo_001', sessionId: 'sess_2026_12_19_gihuma', villageId: 'vil_27080101', personId: 'per_001', task: 'Road maintenance', site: 'Gihuma feeder road, sector 3', quantity: 120, unit: 'metres', recordedBy: 'off_sector_nyamabuye', createdAt: now, note: 'Drainage cleared on both sides.' },
  { id: 'wo_002', sessionId: 'sess_2026_12_19_gifumba', villageId: 'vil_27080201', personId: 'per_004', task: 'Tree planting', site: 'Gifumba hillside', quantity: 35, unit: 'trees', recordedBy: 'off_sector_nyamabuye', createdAt: now, note: 'Indigenous trees planted along an erosion line.' },
];
for (const work of workOutputs) put('workOutput', work.id, work, sectorCtx);

// Two closed audits below 90% make the console flag explainable, not asserted.
const audits = [
  { id: 'audit_review_001', sessionId: 'sess_2026_12_19_gihuma', villageId: 'vil_27080101', createdAt: now, createdBy: 'off_sector_nyamabuye', seed: 20261219, sampleSize: 5, status: 'closed', closedAt: now, checkedCount: 5, presentCount: 4, accuracy: 0.8 },
  { id: 'audit_review_002', sessionId: 'sess_2026_12_19_gihuma', villageId: 'vil_27080101', createdAt: now, createdBy: 'off_district_muhanga', seed: 20261220, sampleSize: 5, status: 'closed', closedAt: now, checkedCount: 5, presentCount: 3, accuracy: 0.6 },
];
for (const audit of audits) {
  put('audit', audit.id, audit, context(audit.createdBy, audit.createdBy === 'off_district_muhanga' ? 'district_official' : 'sector_official', sectorVillages));
}
const auditPersons = ['per_001', 'per_002', 'per_003', 'per_005', 'per_006'];
for (const audit of audits) {
  auditPersons.forEach((personId, index) => {
    const present = index < (audit.accuracy === 0.8 ? 4 : 3);
    put(
      'auditCheck',
      `${audit.id}_check_${index + 1}`,
      { id: `${audit.id}_check_${index + 1}`, auditId: audit.id, personId, present, checkedAt: now, checkedBy: audit.createdBy },
      context(audit.createdBy, audit.createdBy === 'off_district_muhanga' ? 'district_official' : 'sector_official', sectorVillages),
    );
  });
}

const rosterCsv = [
  'household_code,first_name,last_name,sex,birth_year,national_id,msisdn,disability,exemption,head',
  'HH-101,Clarisse,Mukamana,F,1991,1199170012345701,0788200101,no,none,yes',
  'HH-101,Olivier,Habimana,M,1989,1198970056781202,0788200102,no,none,no',
  'HH-102,Beatrice,Uwamahoro,F,1978,,0788200103,no,none,yes',
  'HH-103,Samuel,Niyonzima,M,1995,1199570012345704,0788200104,no,none,yes',
].join('\n');
const feed = store.publishRosterFeed(
  { villageId: 'vil_27080101', version: 1, csv: rosterCsv, updatedBy: 'off_sector_nyamabuye' },
  { villages: sectorVillages },
);
console.log(`roster feed: ${feed.status}`);

const announcementFixtures = [
  { cellId: null, title: 'Sector community meeting', body: 'All village leaders are invited to Nyamabuye sector office on Monday at 14:00 for quarterly planning.', kind: 'notice', eventDate: null },
  { cellId: '270801', title: 'Umuganda this Saturday', body: 'Meet at Gahogo cell office at 07:00. Bring hoes and gloves. Work will focus on the feeder road drainage.', kind: 'schedule', eventDate: '2026-12-26' },
  { cellId: '270802', title: 'Health outreach day', body: 'Mobile clinic at Gifumba cell office from 09:00. Bring health insurance cards.', kind: 'notice', eventDate: null },
  { cellId: '270803', title: 'Road repair schedule', body: 'Gitarama cell residents: feeder road repair starts at 07:30 near the market. Tools will be provided.', kind: 'schedule', eventDate: '2026-12-27' },
];
const existingAnnouncements = new Set(store.listAnnouncements({ sectors: [sectorId], includeArchived: true, limit: 200 }).map((a) => a.title));
for (const fixture of announcementFixtures) {
  if (existingAnnouncements.has(fixture.title)) {
    console.log(`announcement exists: ${fixture.title}`);
    continue;
  }
  const result = store.publishAnnouncement(
    { ...fixture, sectorId, actorId: 'off_sector_nyamabuye', actorName: 'Habimana Eric' },
    { villages: sectorVillages },
  );
  console.log(`announcement ${fixture.title}: ${result.status}${result.reason ? ` (${result.reason})` : ''}`);
}

const fineFixtures = [
  { sessionId: 'sess_2026_12_19_gihuma', sessionDate: today, personId: 'per_003', personName: 'Uwimana Alice', villageId: 'vil_27080101', reason: 'Unjustified absence without approved excuse.', amountRwf: 1500, proposer: 'off_village_gihuma', proposerName: 'Umuhoza Jean', decision: 'approved', note: 'Confirmed absent by village roll call.' },
  { sessionId: 'sess_2026_12_19_gihuma', sessionDate: today, personId: 'per_002', personName: 'Ingabire Jean', villageId: 'vil_27080101', reason: 'No-show and no prior notice to village official.', amountRwf: 2000, proposer: 'off_village_gihuma', proposerName: 'Umuhoza Jean', decision: null },
  { sessionId: 'sess_2026_12_19_kamazuru', sessionDate: today, personId: 'per_005', personName: 'Mukamana Marie', villageId: 'vil_27080102', reason: 'Left before work session ended without permission.', amountRwf: 1000, proposer: 'off_village_gihuma', proposerName: 'Umuhoza Jean', decision: null },
];
for (const fixture of fineFixtures) {
  const existing = store.db.prepare('SELECT id, status FROM fines WHERE session_id = ? AND person_id = ?').get(fixture.sessionId, fixture.personId);
  if (existing) {
    console.log(`fine exists: ${fixture.personId} (${existing.status})`);
    continue;
  }
  const result = store.proposeFine(
    {
      sessionId: fixture.sessionId,
      sessionDate: fixture.sessionDate,
      personId: fixture.personId,
      personName: fixture.personName,
      villageId: fixture.villageId,
      reason: fixture.reason,
      amountRwf: fixture.amountRwf,
      actorId: fixture.proposer,
      actorName: fixture.proposerName,
    },
    { villages: gihumaVillages },
  );
  console.log(`fine proposed: ${fixture.personId} (${result.status})`);
  if (result.status === 'proposed' && fixture.decision) {
    const decided = store.decideFine(
      { id: result.fine.id, decision: fixture.decision, note: fixture.note, actorId: 'off_sector_nyamabuye', actorName: 'Habimana Eric' },
      { villages: sectorVillages },
    );
    console.log(`fine decided: ${fixture.personId} (${decided.status})`);
  }
}

console.log('Review seed complete. Database:', dbPath);
store.close();
