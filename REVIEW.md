# MINALOC technical review — quick start

This is the review entry point for the working prototype. It is deliberately short: the proposal, evidence grading and legal caveats live in `proposal.md`; operator detail lives in `app/README.md`.

**Repository:** <https://github.com/Manzi-ol/umuganda-platform>  
**Branch:** `main` · **Origin:** `origin/main` · **Verified on:** Node `v24.14.0`, npm `11.9.0`, Windows

> The GitHub repository contains **no operational sample data**. `server/data/` is ignored by Git. The sample records used during verification exist only on the local review machine. An optional, explicitly opt-in fixture is included so a reviewer can recreate that local state without putting demo records into the product by default.

## 1. What to read first

| File | Why |
|---|---|
| `proposal.md` | Investment case, E1–E4 evidence grading, Annex A placeholders, Annex C/D safeguards |
| `README.md` | Proposal summary and the two Gate 0 blockers |
| `app/README.md` | Architecture, geography provenance, operating model, offline/auth rules |
| `logframe.csv` | Machine-readable results framework |
| `server/schema.postgres.sql` | Postgres-ready residency contract (RISA-managed Postgres 16) |
| `app/src/db/geography.json` | Bundled NISR reference geography — read-only |

## 2. Run it locally

```bash
git clone https://github.com/Manzi-ol/umuganda-platform.git
cd umuganda-platform

# Reference server (no npm install needed; uses built-in node:sqlite)
cd server
node --disable-warning=ExperimentalWarning index.mjs

# In a second terminal: PWA
cd app
npm ci
npm run build
npm run preview -- --port 4173 --host 127.0.0.1
```

Open <http://127.0.0.1:4173/>. Health endpoints:

- <http://127.0.0.1:8787/api/health> → `{"ok":true,"service":"umuganda-sync",...}`
- <http://127.0.0.1:4173/> → HTTP 200

On a fresh database the UI asks for the **one-time super administrator**. That account is created locally; there is no shipped root password.

Before exposing the server to anyone else, set `UMUGANDA_SETUP_TOKEN` so the first-root-account form requires a shared secret. On an isolated local review machine, completing setup immediately is sufficient (`server/index.mjs:10-14`).

### Optional local sample fixture

Only after the single super admin has been created:

```bash
# Stop the reference server first, then:
cd app
npm run seed:review
# Restart the reference server
```

The script is guarded: it refuses unless explicitly invoked with `--local`, refuses to write outside `server/data/`, and never creates a second super admin. It is idempotent — rerunning it does not duplicate officers, people, announcements, fines, audits or the roster feed. `server/index.mjs` never imports it.

Local sample sign-ins after seeding:

| Officer | Sign-in id | Password | Scope |
|---|---|---|---|
| Super administrator | `admin_minaloc` | `Admin123!` | National |
| Village official | `off_village_gihuma` | `Village123!` | Gahogo cell villages, Nyamabuye |
| Sector officer | `off_sector_nyamabuye` | `Sector123!` | Nyamabuye sector |
| District officer | `off_district_muhanga` | `District123!` | Muhanga district |

These are synthetic review records, not real participants or real officials.

> If the browser shows an older `Gahanga, Kicukiro` dataset, clear **site data** (localStorage and IndexedDB) for `127.0.0.1:4173` and reload. The one-time M11 reset is versioned in localStorage; geography reseeds from the bundled NISR file.

## 3. Review paths worth clicking

1. **Sign in** as `admin_minaloc` / `Admin123!` → Sessions shell loads with no console errors.
2. **Administration** → 4 named officers, 9 governance acts, and reset/disable controls.
3. **Announcements** → 4 published items; sector-wide and cell-targeted.
4. **Fines** → 3 records: 2 proposed, 1 approved. The approved record shows a different deciding officer; nothing was auto-generated.
5. **Roster feeds** → v1 for Gihuma, 4 rows, additions-only contract.
6. **Console** → aggregate only; attendance shown as an A0/A1/A2/A3 distribution, never a bare total. **Download CSV** has village-level columns only — no person id, national id or phone.
7. **People** → residency/household is the key; missing national ID is a warning, not a block.
8. **Sign out**, then **Umuganda dates** (or `#/public`) → no login. Cascade Southern Province → Muhanga → Nyamabuye → Gahogo shows the next Umuganda date, 2 notices and the sector-wide notice.

## 4. Automated verification — all passing

Run from `app/`:

| Command | Result |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm run build` | exit 0 |
| `npm run test:server` | **68 passed, 0 failed** |
| `npm run test:roles` | **12** client/server role rules agree |
| `npm run test:attestation` | **16** attestation rules agree |
| `npm run test:hash` | **22** hash/canonical comparisons agree |
| `node scripts/audit-i18n.cjs` | rw 828 / fr 828 / used 742 / **0 missing** |

API smoke checks on the local seeded database:

- `/api/public/feed?sectorId=2708&cellId=270801` → 2 announcements; an invalid cell returns `400 unknown_target`.
- `/api/admin/governance` → `acts: 9`.
- `/api/reports/summary.csv` → HTTP 200; village aggregate header only.
- `/api/audit/verify` → `ok: true`, hash chain intact.

`npm run test:postgres` is intentionally **not** claimed as passing: it needs a real local PostgreSQL 16 instance. `server/schema.postgres.sql` is the reviewed contract for RISA-managed hosting.

## 5. Geography provenance

Source: NISR **Village Boundary 2022** open-data FeatureServer:

<https://gis-server.statistics.gov.rw/server/rest/services/Hosted/Village_Boundary_2022/FeatureServer/3>

Bundled counts, generated by `app/scripts/build-geography.mjs` and asserted by `server/test.mjs`:

- 5 provinces · 30 districts · 416 sectors · 2,148 cells · **14,823** villages
- NISR/MINALOC gazetted total is 14,837 → the 14-record gap is `[TBC: missing villages — MINALOC/NISR]`; no rows were invented.
- IDs are NISR codes (`vil_<village_id>`); names repeat nationwide, so labels are always disambiguated by cell, sector and district.
- NISR label `Estern Province` is normalised to `Eastern Province`; all other published names are kept as published.
- Legal reference: Ministerial Order N° 006/07.01 of 16/08/2006; 2022 census mapping; copyright NISR 2022.

## 6. Placeholders a reviewer should not miss

Full list: `proposal.md` Annex A and `logframe.csv`. The hard blockers before Gate 0 are:

- Governing legal instrument/article for Umuganda and admissibility of a digital record — `[TBC: … — MINALOC Legal Affairs]`
- Statutory fine procedure and ceiling (the UI cap of RWF 5,000 is marked `[TBC: … — MINALOC/Legal]`)
- Recurrent national-scale envelope — `[TBC: 400,000–700,000 USD per year — MINALOC/MINECOFIN]`
- 14 missing village records — `[TBC: missing villages — MINALOC/NISR]`

Swahili is intentionally absent pending professional translation; shipped languages are `rw` (default), `en` and `fr`.

## 7. Safeguards already encoded

- Household/village residency is the identity key; `nationalId` is optional and attribute-locked after creation.
- Attendance integrity is a distribution and an audited accuracy figure, not a headline count.
- Offline capture and attestation levels are scoped to agent/Android-style channels in the data model; USSD is capped at A0 by policy. This repository is the web/PWA reference build — see section 8.
- JWT/session token is a transport artifact, never an authentication factor. Opaque device-bound sessions: 12 h absolute / 30 min idle.
- Village scoping fails closed; A2/A3 evidence must be attributed to the writing officer.
- Duplicates are never auto-merged; merges are governance acts.
- Exports are person-level-free and use the same scoped summary the console renders.
- First run creates exactly one super admin. Public portal needs no account.
- Fines are leader-proposed, decided by a different officer, only for unjustified absence, and never automatic.
- Data stays on a local reference server inside Rwanda; the Postgres contract is for RISA-managed hosting. No foreign hosted runtime service is called.

## 8. Known limits — state these plainly to reviewers

These are honest scope boundaries, not hidden defects:

1. **This is the reference web PWA, not the Android/USSD deployment.** `app/` is React/Vite/PWA and `server/` is the local Node/SQLite reference. The proposal's Android wrapper and USSD gateway are deployment targets, not code in this repository. `channel: 'ussd'` in an A0 record is a data label only — there is no live USSD integration here, so do not present it as one.
2. **“Unjustified absence” is a workflow control, not a structured enum.** The UI requires the officer’s explicit checked statement and a reason; a different officer decides. The server does not classify the legal justification category. The statutory basis and ceiling remain `[TBC: … — MINALOC/Legal]`.
3. **Public notices need a connection.** Geography is bundled and local, but `/api/public/feed` is server-authoritative; an offline device cannot cache a new notice. This is deliberate — a stale public notice is worse than no notice.
4. **Session token storage is a known production hardening item.** The opaque bearer token is kept in browser localStorage; it is not a JWT and not an auth factor, but a production deployment should move it to secure storage / an HttpOnly cookie.
5. **Foreign-officer queue items are held, not auto-merged.** The sync engine refuses to send a queued write under another officer’s session (`held`). There is no reassignment UI yet; this preserves attribution but needs an operator follow-up path.
6. **Governance acts are append-only, not hash-chained.** Officer changes, notices and fine decisions have a plain governance table; record writes have the hash chain verified by `/api/audit/verify`. If MINALOC wants equal integrity for governance acts, that is a follow-up.
7. **No live NIDA integration.** Duplicate handling is local (national ID or name + household + birth year) and skips conflicts for human handling; it never merges them.
8. **Empty-page demo rows are UI-only fallbacks.** Four labelled example rows appear only when no real records exist. They are not written to IndexedDB, the SQLite server, or any API response. The local SQLite sample lives only under ignored `server/data/`; confirm with `git ls-files | Select-String 'server/data|app/dist|node_modules'` (no output expected).
