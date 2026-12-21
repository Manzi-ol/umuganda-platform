# Umuganda PWA

Offline-first attendance and work-output capture for Rwanda's Umuganda programme.

This is the **M0 + M1 + M1.5 + M2 + M3 + M4 + M5 + M6 + M7 + M8 + M9 + M10 + M11** slice of the build described in `../proposal.md` §6:

- **M0** — installable PWA shell, IndexedDB persistence, explicit connectivity state.
- **M1** — village roster, monthly session view, attendance capture across attestation levels A0–A3.
- **M1.5** — CSV roster import with validation and duplicate handling, plus person add/edit/archive.
- **M2** — attestation integrity console: reproducible spot audits, accuracy tracking, village flagging, and a disambiguation queue for identity conflicts.
- **M3** — sync engine and reference server: durable outbox, hashed writes, optimistic concurrency, idempotent retries, and human-resolved conflicts.
- **M2 follow-ups** — A1 peer attestation now requires two distinct confirmers, and A3 work-output capture links a participant to a measured output.
- **M4** — named officers, scrypt password hashes, device-bound sessions with absolute and idle expiry, role permissions, village scoping, and evidence attributed to the authenticated officer.
- **M5** — scheduled roster feed (additions only, versioned, ETag-aware), a scoped district/national console, Kinyarwanda/English/French localisation for participant-facing flows, and keyboard/screen-reader accessibility for the sheets.
- **M6** — hand-over artifacts for the console: a scoped CSV export built from the same aggregate the officer sees, and a printable report that states its scope, its generated time and what it excludes.
- **M7** — the operational gaps around those flows: shared-device queue attribution, an idle privacy lock that keeps offline capture working, village drill-down from a console flag, and a screen for publishing roster feeds.
- **M8** — the branded shell: the supplied Umuganda Management System mark, a fixed sidebar, a white top bar, and a dashboard home built from a hero and four KPI cards in the logo's forest/neon-green/gold palette.
- **M9** — the public landing page: a warm-paper front door for visitors with the emblem, language pills, a light/dark preference, a serif hero, the capture → attest → oversight steps and four truthful programme stats.
- **M10** — the interaction pass: a permission-filtered command palette, toast confirmations, progress rings, meters and sparkbars, segmented filters, and richer dashboards on every screen — with no new totals and no change to the integrity rules.
- **M11** — the production shape: a public no-login portal for dates and notices, a single super administrator created by first-run setup, named officer provisioning, session planning, absence review with *human-proposed, human-approved* fines, one scroll container from 320 px to ultrawide, and a runtime database with no demo people in it.

## Run it

```bash
npm install
npm run make:icons   # only needed once; writes public/icons/*.png
npm run dev          # http://localhost:5173

npm run server       # sync server on http://localhost:8787, starts empty
npm run test:server  # 68 contract tests against a temp database
npm run test:postgres # 13 schema/guarantee checks against a real PostgreSQL 16
npm run test:hash    # client/server hash parity
npm run test:attestation  # weakest-link and A1 rules
npm run test:roles   # client/server role and permission parity

npm run build        # typecheck + production build
npm run preview      # serve the built PWA
```

Open in Chrome, then **Install app** from the address bar. To exercise the offline path, open DevTools → Network → Offline. The app keeps working; the header switches to `Offline` and new records are marked pending.

**First run creates the only root account.** A fresh server has zero officers, so `#/login` offers the setup form instead of a sign-in form. It asks for a name, a sign-in id, a password and — if the operator set `UMUGANDA_SETUP_TOKEN` on the server — that token. The call is refused with `409` once any officer exists, so the door closes permanently behind the first person through it. Nothing is shipped with a published password.

**Nothing else is pre-populated.** The app seeds *reference geography only*: all 5 provinces, 30 districts, 416 sectors, 2,148 cells and 14,823 villages mapped in Rwanda's NISR 2022 Village Boundary open data (see **Reference geography** below). The same real unit set drives the public portal and every picker. People, households, sessions, attendance, audits, the outbox and the sync cursor start empty, and a one-time reset (`umuganda.m11.reset.v1`) clears the demo rows an earlier build left in a browser. To get data in, either import a roster CSV (`#/import`) or publish a roster feed (`#/feeds`), then plan a session.

To try sync, sign in, open `#/sync` (or tap the connectivity chip), confirm the server address and press **Sync now**. There is no token to paste any more: the session issued at sign-in is the credential.

## The public portal (M11)

`#/public` is readable by anyone, signed in or not, and is linked from the landing page header and footer.

**Province, district, sector, then cell.** The picker walks Rwanda's full published administrative hierarchy and then calls `GET /api/public/feed?sectorId=…&cellId=…`, which returns the cell's notices, the sector-wide notices that also apply to it, and the next scheduled Umuganda date. The response contains no person-level data: no names, no households, no counts of who attended. The server rejects a sector or a cell that does not exist, and a cell that does not belong to the chosen sector.

**The lists work offline; the notices do not.** Geography is bundled, so the pickers stay usable on a cold device. Notices are shared facts, so they need the server; when it cannot be reached the page says so and offers **Try again** rather than inventing a date.

## Reference geography

The bundled `src/db/geography.json` is generated — never hand-edited — from the National Institute of Statistics of Rwanda (NISR) **Village Boundary 2022** open-data FeatureServer (`https://gis-server.statistics.gov.rw/server/rest/services/Hosted/Village_Boundary_2022/FeatureServer/3`), the 2022 census-mapping layer under the administrative structure in force since 2006 (Ministerial Order N° 006/07.01 of 16/08/2006; © NISR 2022). Run `node scripts/build-geography.mjs` from `app/` to rebuild it: the script fetches every page without geometry, normalises the source's `"Estern Province"` spelling to `"Eastern Province"` (recorded in the file's provenance notes), validates parent integrity, rejects partial fetches, and writes the file read by both the browser and the server.

| Level | Unit count | Source code | App id |
|---|---|---|---|
| Province | 5 | NISR `province_id` | `province.id` |
| District | 30 | NISR `district_id` | `district.id` |
| Sector | 416 | NISR `sector_id` | `sector.id` |
| Cell | 2,148 | NISR `cell_id` | `cell.id` |
| Village (umudugudu) | 14,823 mapped | NISR `village_id` | `vil_<village_id>` |

**The count is stated honestly.** NISR and MINALOC put the gazetted total at 14,837 villages; the open boundary layer contains 14,823 mapped records. The 14-village difference is a source gap (`[TBC: missing villages — MINALOC/NISR]`), not a licence to invent rows, and the provenance notes repeat it. `server/test.mjs` asserts the counts, the source URL and the gap.

**Ids are the identity, names are display labels.** Sector and cell names repeat across Rwanda (the source layer contains 34 duplicate sector-name groups and 286 duplicate cell names). Every lookup, picker value, scope, public-feed query, announcement and fine is keyed by NISR id; announcements and fines persist `sector_id`/`cell_id`, and the server resolves names for display. A `villageLabel()` helper prints `village · cell · sector · district` so two villages with the same name are still distinguishable.

## Notices, fines and officers (M11)

**Announcements are server-authoritative.** A sector, district or national officer publishes a notice or a schedule for a sector, or for one cell inside a sector they cover. The server re-checks that the target is real and that the publisher covers the whole audience, so a stale client cannot widen its own reach. Archiving removes it from the public feed but keeps the record.

**A fine is never automatic.** This is the rule the programme is judged on. Closing a session opens *Absence review*: the unrecorded, non-exempt participants, each with an explicit statement the officer must tick — "I checked that this person did not attend and that no approved excuse was recorded" — plus a reason and an amount between RWF 500 and 5,000. That creates a *proposal*. A **different** officer approves or waives it; the proposer cannot decide their own fine, a waiver needs a written reason, and the same absence cannot be fined twice. Every step lands in the governance trail. The statutory ceiling is marked `[TBC: … — MINALOC]` in the proposal because the figure needs legal confirmation.

**Administration is one root plus named accounts.** The super administrator (`admin.manage`) creates a named account per officer, choosing a role and a scope: one village, a whole sector, the district, or national. Roles are mirrored in `server/roles.mjs` and `src/lib/auth/roles.ts` and compared by `npm run test:roles`. Accounts can be disabled, re-enabled and given a new password (which revokes their sessions). The same screen shows the governance trail. Nobody can mint a second super administrator.

**Layout: one scrollbar.** The shell is fixed to the viewport: sidebar, top bar and footer stay put and only `main` scrolls. Route changes reset that container, not `window`, so a long report cannot leave the next screen halfway down. The same rule holds from 320 px (drawer navigation) to an ultrawide monitor (centred 1480 px content column).

## What the data looks like

Everything lives in IndexedDB under the database `umuganda`. The only seeded table is `villages` (14,823 reference units, with cell, sector, district and province ids and names denormalised on each row). Every other table starts empty and belongs to the officer who captured it. `seedGeography()` re-seeds when the local count differs from the bundled file, so a browser that still holds an earlier Muhanga-only database picks up the full set on next load.

For a **local review only**, `npm run seed:review` (from `app/`, after the one-time super admin exists and with the reference server stopped) can populate `server/data/umuganda.db` with synthetic officers, households, attendance, audits, notices and human-decided fines. It is opt-in, idempotent, never imported by `server/index.mjs`, and described in `../REVIEW.md`.

## Roster import (M1.5)

`#/import` accepts a CSV matching `TEMPLATE_COLUMNS` in `src/lib/roster.ts`. A template is downloadable from the import screen.

**Validation philosophy.** Errors block the import; warnings do not. A row missing a first name or carrying an unparseable sex is an error — importing it would corrupt the roster. A row with no national ID, no phone, or a malformed ID is a warning — because those are normal states in a real village, and refusing them would exclude exactly the people the system is meant to reach.

**Duplicate handling is deliberately conservative.** A row is skipped if its national ID already exists, or if the same name+household+birth year already exists. Nothing is merged automatically: reconciling two identity records is a governance decision (Annex C, disambiguation queue), not an import convenience.

**Import is idempotent.** Household ids are derived from the household code, so re-importing the same file adds nothing and reports each skip with a reason. Verified: a second import of a 4-row file yielded `0 to add, 4 skipped`.

## Attestation integrity console (M2)

`#/integrity` is where the system stops trusting its own numbers.

**Coverage and accuracy are different questions.** Coverage asks *how* a record was attested (A2-or-above share). Accuracy asks *whether it was true*, measured by an independent spot audit. The console shows both, and never collapses them into one figure.

**Spot audits sample reproducibly.** `Start audit` draws 8 attendance records using a seeded PRNG (mulberry32). The seed is stored on the audit and shown in the UI, so anyone can re-derive the same sample. The population is sorted before shuffling, so the sample does not depend on insertion order. A session can be audited again after its first audit closes — otherwise the consecutive-failure flag would be unreachable.

**Flagging is derived, not stored.** `villageIntegrity()` recomputes the failure streak from closed audits every render. A village is flagged at two consecutive audits below 90% accuracy. Because it is derived, it cannot drift from the audit record.

**Identity conflicts are a queue, not a merge button.** The console lists records that share a national ID, or the same name + household + birth year. `Review` opens a side-by-side sheet; keeping one record archives the others and logs `person.merge`. Attendance is never reassigned — history stays attached to the record it was captured under. `Not duplicates` dismisses the pair so it does not resurface.

## Peer attestation and work output

**A1 now means what it says.** Choosing A1 opens a picker of the village roster; the record button stays disabled until two *different* participants are selected. A single confirmation cannot be saved as peer attestation — `peerEvidence()` returns `null` unless it receives exactly two distinct ids, and the rule is covered by `npm run test:attestation`. The session list renders such records as `A1 ×2`, and only when the evidence really contains two confirmers.

**A3 links a person to a measured output.** Recording a work output captures the task, site, quantity, unit and an optional note, and writes both a `WorkOutput` and the linked attendance record in one transaction. The session page lists the outputs with who produced them, so a total can be traced back to the work that justified it.

**Adding evidence never upgrades a record.** Attendance now stores an evidence list, and the displayed class is the lowest level in it (Annex D rule 1). A participant with official attestation (A2) who is also linked to a work output (A3) remains A2 — the work output is supporting evidence, not a promotion. `classOf()` applies the same rule everywhere: capture pills, session distribution, coverage, and the integrity console.

**Legacy records still render.** Records written before evidence lists existed fall back to their stored level. Seeded demo records carry explicit evidence, including two named confirmers for every A1.

## Officers, roles and sign-in (M4)

**Identity is a named officer, not a device token.** The M3 shared bearer token is gone. Signing in exchanges an officer id and password for an opaque session token: 32 random bytes, stored by the server only as a SHA-256, bound to the device id that signed in, and expiring after 12 hours absolute or 30 minutes idle. Signing out revokes it server-side; a revoked, idle or expired token is refused with a distinct reason so the UI can say which happened.

**Passwords are scrypt hashes with a per-officer salt**, compared in constant time. Five failed attempts lock that login id for 60 seconds. This is a reference implementation: a production deployment puts officer identity behind MINALOC's identity provider instead of keeping local passwords.

**The role table is enforced twice.** `server/roles.mjs` decides what the server accepts; `src/lib/auth/roles.ts` decides what the UI offers. They are maintained separately and compared by `npm run test:roles`, so the UI cannot offer an action the server refuses, or hide one it would allow. Notably, no role is granted `identity.attribute`: national ID changes route through NIDA, and the server rejects any person update that changes `nationalId`.

**Village scoping fails closed.** A village officer's token carries exactly the villages they are responsible for. Push rejects a record it cannot place in one of them (`out_of_scope`); pull filters by village, so another village's records are never returned. Attendance records now carry their own `villageId` — deriving it from the person failed when the roster had not synced yet. A record with no resolvable village is refused for everyone except a national administrator.

**Attribution is split honestly.** The change log records the officer the server authenticated. The payload records who the evidence claims tapped the screen. A2 and A3 evidence attributed to anyone other than the writing officer is refused (`forged_evidence`), and Annex D rule 2 is enforced on both sides: the officer who captured a self- or peer declaration cannot also give it official attestation. The client disables the A2 button for that officer; the server refuses it if the client is bypassed.

**Offline capture survives expiry, with a banner.** Capture keeps working after the session expires; records remain attributed to the last signed-in officer, the header says so, and syncing waits for a new sign-in. That is a deliberate trade: refusing capture would push a village back to paper over a 12-hour clock.

**A refusal is not a conflict.** The server can reject a write for scope, role, evidence or hash reasons. These appear in `#/integrity` as refusals with a plain-language cause and a single **Acknowledge** action; they are not dressed up as a two-version disagreement, and the record is marked unfiled rather than retried forever.

## Sync (M3)

`#/sync` is where local records are filed — and where the system refuses to guess.

**Pending means queued, not saved.** Every write that must reach the server also writes an outbox entry *in the same IndexedDB transaction*. The header badge is `db.outbox.count()`, so it cannot claim a record is filed, and it cannot forget one that is not. A record that is edited three times before syncing produces one queued change, not three.

**Writes are hashed twice, and the server recomputes.** Each change carries `sha256(stableStringify({entity, id, op, payload}))`. The server hashes the payload it received and rejects the write if the two disagree — a modified payload cannot masquerade as the one that was signed. The hash implementation on the client is plain synchronous JavaScript, for two reasons: `crypto.subtle` does not exist on a plain-HTTP LAN, and awaiting a native promise inside a Dexie transaction can let the transaction auto-commit. `scripts/check-sync-parity.mjs` proves the client and `node:crypto` agree byte-for-byte.

**There is no last-write-wins.** Each queued change records the server version it was based on (`baseHash`). If the server has moved on, the push is rejected as a *conflict*, both versions are returned, and the disagreement appears in `#/integrity`. The pull side has the same rule in reverse: an incoming change is not applied if the record is already in dispute. Nothing is overwritten while a human is looking at it.

**Retries are idempotent.** Re-sending a write the server already has returns `duplicate` with the original sequence number, not a second fact. The change log is append-only and hash-chained; `GET /api/audit/verify` recomputes it and reports the first sequence number that does not match.

**Conflicts are resolved by a person, then re-sent.** `Keep this device` rewrites the local version on top of the server's current hash and re-queues it; `Keep server` adopts the server version and clears the local edit. Either choice is a logged sync action, not a silent merge.

**Residency is not an exception.** The reference server (`server/`) is zero-dependency Node — `node:http`, `node:sqlite`, `node:crypto` — so the protocol can be exercised and attacked locally. `server/schema.postgres.sql` is the same schema for PostgreSQL inside Rwanda. Hosting is a deployment step, not a rewrite; nothing in the client knows which one it is talking to.

## Scheduled roster feed and district console (M5)

**The feed is a scheduled publication, not a second sync channel.** A sector or district officer publishes one CSV per village to `/api/roster/feed` with a monotonically increasing version. Every signed-in device checks on start, on reconnect, and every five minutes. The ETag makes an unchanged check a `304` with no parsing.

**Additions only, never overwrite.** Applying a feed runs the same `analyzeRoster`/`commitRoster` path as a manual import. A person or household that already exists is skipped, so a local edit always wins over a feed row that was written earlier. The applied version is persisted per village; a version that has already been applied is not processed again.

**Version discipline is enforced server-side.** Publishing requires `roster.import`. The same version with identical bytes is `unchanged`; a lower version, or the same version with different bytes, is `stale_version` and is refused. A feed row without a name or with an invalid sex is rejected before it is stored.

**The console is an aggregate, not the dataset.** `GET /api/reports/summary` requires `report.read` (sector, district and national; deliberately withheld from village officials) and returns per-village counts, an attestation-class distribution, coverage, open audits and the last closed audit. It never returns person records. A village is flagged when its last two closed audits are both below 90% — a rule the client cannot loosen. The table is read-only and says so.

**Localisation is staged, not faked.** Kinyarwanda is the default for participant-facing flows (shell, sign-in, sessions, record sheet, person sheet, account, sync and feed labels); English and French are complete for the same screens. English source strings are the lookup keys, so an untranslated string falls back to readable English instead of a raw key. Officer analysis pages (`#/people`, `#/integrity`) remain English pending professional translation. Swahili is not guessed: it is absent until MINALOC supplies a reviewed translation.

**The sheets meet the keyboard contract.** Both record and person sheets are labelled `role="dialog"` with focus moved in on open, Tab cycled inside, Escape to close, and focus returned to the control that opened them. A skip link moves focus to `main` without changing the route. Sync and feed outcomes are announced through a polite live region. `<html lang>` follows the chosen language.

**PostgreSQL is proved, not promised.** `npm run test:postgres` starts from an empty `postgres:16-alpine` database, applies `server/schema.postgres.sql`, and asserts the deployment guarantees directly: the canonical change bytes match `stableStringify` and the client hash chain, `UPDATE`/`DELETE`/`TRUNCATE` on `changes` raise at the database boundary, optimistic concurrency and scope behave as in the SQLite store, and the integrity view reports the weakest attestation class. The remaining deployment step — an async Node adapter that calls `umuganda_apply_write()` instead of `Store.applyWrite()` — is recorded as a gap rather than hidden.

## Handing the report over (M6)

**The export is the same aggregate, not a second query.** `GET /api/reports/summary.csv` requires `report.read`, calls `store.reportSummary(villages)` with the session's allow-list, and serialises exactly what the console rendered. There is no export-only query that could drift, and no way to ask for a wider scope than the session already holds.

**The file says what it is.** The filename states the scope and the day (`umuganda-summary-district-2026-12-11.csv`); the header is village ids and counts, never a person field; the `TOTAL` row is recomputed from the rows printed above it, and coverage is `attested / attendance`, not an average of village percentages. The route logs `report.export` with the officer and village count.

**A spreadsheet is not a trusted renderer.** Any cell beginning `=`, `+`, `-`, `@` or a control character is prefixed with an apostrophe, because village ids come from imported data. `test:server` proves `=cmd|calc` is written as `'=cmd|calc`.

**The print view is a sheet, not a screenshot.** `#/console/print` renders the same summary with its scope, generated time, the officer it was prepared for, a plain statement that it contains counts and not names, the village table with a total row, and the attestation-class table. `@media print` removes the app chrome so the page that comes out is the page that was signed.

## Shared devices, idle lock and the missing console screens (M7)

**A queued record belongs to the officer who captured it.** On a shared village tablet, one officer may capture a visit and hand the device to another before syncing. Each outbox item stores `actorId` at enqueue time, and the push loop only sends items whose actor matches the signed-in officer. The rest are reported as *held*, with the capturing officer's id and a plain explanation. The server enforces the same rule independently: an attendance record whose `capturedBy` is another officer is refused as `foreign_capture`. Held records are never deleted or re-attributed; they are filed when that officer signs in.

**The queue is visible before sign-out.** `#/sync` shows held records separately from the officer's own queue, and the account page says what will stay on the device: the officer's unfiled records and any that belong to someone else. Sign-out still works — the warning informs, it does not block or silently discard.

**Idle lock is a privacy screen, not a new lock-out.** After 30 minutes without input the app covers itself, marks the covered app `inert`, and requires the officer's password. Unlocking re-authenticates and resets the server session. Offline, where re-authentication is impossible, the screen offers an explicit **Continue offline** so capture is not broken, and states that syncing will need a sign-in. The lock is not device encryption and does not pretend to be. `VITE_IDLE_LOCK_MS` exists only to exercise the behaviour in a short automated check.

**A flag can be inspected.** `#/console/village/<id>` reuses the same scoped summary as the console table, so it cannot widen the allow-list, and shows the two closed audits that produced the flag, the attestation-class distribution with a total, and the village's counts. A village the summary does not contain renders "Village not in your scope"; an account without `report.read` is refused before any request is made.

**Feed publishing has a screen.** `#/feeds`, linked from Import for sector and district officers, lists current per-village versions and publishes a new CSV through the existing `POST /api/roster/feed`. Version rules are unchanged: forward only, identical bytes are *unchanged*, a lower or reused version is refused. Publishing is not importing — devices apply the feed on their next check, additions only.

## The branded shell (M8)

**The logo supplies the palette, not just a badge.** The supplied Umuganda Management System mark is cropped to the emblem for the sidebar and sign-in surfaces (`public/logo-emblem*.png`); the same crop is used for the installable PWA icons and favicon. The chrome is a near-black forest ground, the accent is the mark's neon leaf green, and the sun's gold carries the second highlight. Lime is used for the primary action and focus ring; text stays on deep green or ink so contrast does not depend on the glow. The full lockup is not shrunk to 40px — it would be unreadable — so the wordmark remains live text next to the emblem.

**The shell follows the dashboard reference.** A fixed left sidebar (264px, or an 88px icon rail when collapsed) holds the brand, permission-filtered navigation, and the signed-in officer. A white translucent top bar carries the section name, connectivity state, and account chip. On narrow screens the sidebar becomes an off-canvas drawer with a scrim; the page behind it is `inert`, and closing with Escape or the scrim returns focus to the menu button. The collapse preference is stored locally; navigation is filtered by the same `can()` and permission checks the pages already enforce, so the Menu never offers a page the officer cannot open.

**The home screen states the work, not the software.** The hero greets the officer and offers the next capture action. Four KPI cards — People, Coverage, Sync queue, Sessions — are links to the screen that explains each number. Coverage is still the A2-or-above share, never a bare attendance total; the queue count is still the outbox, not something the UI can mark as filed. The session list keeps the recorded/expected pair and the status chip.

**Motion is decoration.** The hero aurora and hover lifts are disabled under `prefers-reduced-motion`; the focus ring, 48px navigation rows, and the skip link remain. The desktop collapse control, mobile menu, drawer, officer chip and KPI cards all use the shared `:focus-visible` treatment.

## The public landing page (M9)

**Signed-out visitors get a front door, not a login wall.** `#/` renders `Landing` while no officer session exists; `#/login` still renders the officer sign-in, and the sign-in card carries a **Back to homepage** control. A signed-in officer at `#/` still lands on Sessions. The landing is a page, not a router route, so it cannot be reached with a stale session or bypass the permission-checked shell.

**The design follows the supplied reference.** A cream ground, a white sticky header with the emblem and `Umuganda • rw`, RW/EN/FR pills, a dark-mode switch and a green **Login**; a serif hero with a gold-underlined *Umuganda*, a `COMMUNITY FIRST` pill, **Get Started** / **How it works**, the emblem on a sunrise tile, and a two-tone green wave into the content. Below it: three role cards (village official → sector officer → district and national), a “What is Umuganda?” section with four stat cards, and a forest footer. The serif is a system stack — Georgia/Times — so the public page never waits on a font download. The display cap is set per language, so the longer Kinyarwanda and French headlines hold the same two-line shape on desktop instead of breaking mid-phrase.

**The copy is the product, not a brochure.** The hero says what the system does: confirm attendance, manage community work, keep records. **How it works** is the real chain — capture by the village official, attestation by the sector officer, scoped oversight at district and national. The four stats are `3 Steps`, `12 Sessions a year`, `0 Automated fines` and `100% Attributable records`. The reference's 5,000 RWF fine card is deliberately replaced: the platform produces evidence and does not fine anyone. There is no villager RSVP, no self-service check-in and no open-data claim on the page.

**Language and theme are page preferences.** The language pills switch copy and `<html lang>` live, without reload, and the hero word order follows the language (`Digital Umuganda`, `Umuganda wa digitale`, `Umuganda numérique`). The theme switch is a real `role="switch"` with `aria-checked`, stored at `umuganda.landing.theme`; the light paper surface is the default, and the choice does not leak into the dark sign-in backdrop or the app shell. On phones the wordmark hides below 520px, the Login label collapses to its icon below 380px, and no control drops below a 48px target.

## The interaction pass (M10)

**Every screen got a working surface, not a skin.** The pass added a command palette, a shared visual vocabulary and per-page dashboards, because the earlier pages were correct but flat: tables with no way to narrow them, sessions with no sense of what is next, and sync with no clear statement of where the queue stands.

**The palette is the fast path, not a second menu.** `Ctrl`/`Cmd`+`K` (and the Search control in the top bar) opens a dialog listing only the pages and actions the signed-in officer may use — the same `can()` calls the sidebar uses, so it cannot become a privilege bypass. Typing filters on the translated label; `↑`/`↓` move, `Enter` navigates, `Escape` closes and returns focus to the trigger. It is a labelled `role="dialog"` with its own focus trap, and the result count is announced.

**One visual language, three truthful shapes.** `Ring`, `Meter`, `Sparkbars`, `Segmented` and `StatTile` live in `src/components/Visuals.tsx`. A ring is always a share of a stated whole (`recorded / eligible`, `A2+ / all records`); a meter is a bar with a number beside it; a sparkbar is a labelled count per session or record. None of them invents a trend line from a handful of points, and every one carries an accessible label describing the number it draws. Segmented filters show their counts, so the control explains the data before it filters it.

**Sessions** opens with the next session and a readiness checklist (roster, households, capture state), then the trend of recorded participants, then segmented `All / Open / Closed` filters, a search field and month grouping. **Session detail** keeps the capture row as the primary action: a coverage ring, the recorded/expected pair, filter chips, and `Enter` on the search field opens the first matching participant instead of losing the keystroke. **People** groups by household, keeps the KPI strip (`31 people · 23 households · 8 without national ID · 9 without phone`) and the filter counts, and translates exemption chips rather than printing `disability` at a Kinyarwanda reader.

**Integrity** is now four tabs — Overview, Spot audits, Identity, Sync conflicts — with arrow-key tab switching and a count on the tab that has work in it. The conflict cards still show both versions side by side; a refusal still shows one cause and one **Acknowledge**, because a refusal is not a disagreement. Rejection causes are translated from the server's stable code, with the raw code as the last resort rather than an untranslated sentence. **Sync** leads with a status headline that names the real state (`0 queued`, `{n} conflicts to resolve`, `offline`), then the metric row, then the queue timeline, then the server settings collapsed behind a details control. **Account** shows a live session countdown, permission chips, queue attribution and the sign-out control.

**Console, drill-down, feeds and import** carry the same treatment. The console has six icon KPI cards, a distribution bar, and a sortable, searchable village table; the drill-down reuses the scoped summary and states its delta from the scope average; **Feeds** walks version → village → CSV with validation chips and a preview; **Import** shows a three-step Upload → Review → Done strip and a centred drop zone. The printable report gained the emblem masthead and a prepared-by/signature block, and its tables shrink in print so the columns fit the sheet.

**The rules did not move.** No page gained an attendance total without its distribution, no chart is built from unlabelled data, held queue items are still shown rather than deleted, and the console still reports server-side aggregates while the village dashboard reports device-local data — a difference the UI states rather than hides. All new strings exist in Kinyarwanda and French; `scripts/audit-i18n.cjs` reports `0` missing in both.

## Reviewing the earlier prototype

A separate, unconnected Umuganda prototype was reviewed for ideas worth taking. What was taken is narrow and what was refused is recorded, because "we looked at prior art" is only useful if the judgement is visible. The refusals are also part of the donor proposal (`../proposal.md` §6.9), so they are commitments rather than engineering notes.

**Taken.** The scoped export and print view (M6). The prototype's "method breakdown" became our attestation-class table: the class is the integrity fact, and the device that captured it is not.

**Refused, with reasons.**

- **Automatic 5,000 RWF absence charges and a payment ledger.** The proposal says the platform produces evidence and the legally defined process decides. Wiring a fine to a missed session would put a punitive rule inside the capture tool.
- **Villager leaderboards and attendance forecasts from a handful of sessions.** Ranking people on a small, non-random sample is noise presented as judgement, and a forecast with no interval invites false confidence.
- **Self-service QR/GPS check-in.** In the prototype the QR is a decorative pattern, not a real code, and a self-assertion is A0 at best. Our A0 is a USSD/agent declaration; attendance that claims more must carry evidence the officer wrote.
- **Client-side role login with plaintext demo credentials in the bundle.** That is the failure M4 exists to fix.
- **CDN chart and map libraries, and records in `localStorage`.** Both break the offline and residency requirements the proposal commits to.

**Not taken yet, but worth a second look.** A participant-facing "my attendance" view would answer a real accountability question; it needs the USSD/participant channel rather than widening the officer PWA by accident.

## Verified behaviour

Checked against a running build, not just the type checker:

| Check | Result |
|---|---|
| Session list renders with counts | ✅ `0/27 · 21/26 · 0/26` after reset |
| Attestation distribution renders | ✅ segments + legend + coverage % |
| Record capture (A2) writes and closes sheet | ✅ `0/24 → 1/24`, coverage `100%` |
| Exempt participant is flagged before capture | ✅ notice shown in sheet |
| Exempt capture does not inflate denominator | ✅ stat stays `0/24`, separate `+1 exempt attended voluntarily` |
| Pending counter increments | ✅ `3 → 4` |
| Reset restores seeded state | ✅ all sessions back to zero |
| Import rejects bad rows | ✅ 2 errors, 2 warnings, button disabled: `Fix errors to import` |
| Import commits clean rows | ✅ `4 to add` → 31 people, households created, head assigned |
| Re-import is idempotent | ✅ `0 to add, 4 skipped`, reasons shown per row |
| Household codes normalise | ✅ `HH-004` → `hh_004`, displayed `HH 004` |
| Edit person persists | ✅ phone saved, no duplicate household |
| Archive removes from live roster | ✅ `30 active · 1 archived` |
| Audit sample is reproducible | ✅ 8 checks drawn, seed shown (`608138479`) |
| Audit accuracy recomputes live | ✅ 100% → 75% as checks are marked absent |
| Audit closes and stores accuracy | ✅ `1 audit completed · last accuracy 75%` |
| Village flagging triggers at 2 fails | ✅ second audit at 63% → `Village flagged` |
| Flag clears when a later audit passes | derived state — see `villageIntegrity()` |
| Duplicate detection finds conflicts | ✅ same name + household group surfaced |
| Merge archives the duplicate | ✅ `29 → 28 active`, `1 archived`, group cleared |
| A1 refuses a single confirmer | ✅ `Record A1` disabled at 1 of 2 selected |
| A1 stores two confirmations | ✅ pill `A1 ×2`, two distinct actor ids in evidence |
| A third peer cannot be added | ✅ remaining checkboxes disabled at 2 |
| A3 capture writes a measured output | ✅ `Road maintenance · Nyamabuye feeder road · 120 metres` |
| A3 never upgrades a weaker record | ✅ A2 + A3 stays `A2`, evidence is `A2 + A3` |
| A3 alone displays as A3 | ✅ `A3 assisted`, distribution `A0 8 · A1 4 · A2 9 · A3 1` |
| Work outputs sync | ✅ server log contains `workOutput` entities with payloads |
| Attestation rules | ✅ 16 rules agree (`test:attestation`) |
| Role and permission parity | ✅ 12 rules agree between client and server (`test:roles`) |
| Reset is atomic | ✅ no partial village rendered mid-reset; chip 28→27 in ~180 ms, DB correct throughout |
| Device configuration | ✅ `Connected. Server holds 0 change(s) and its hash chain is intact.` |
| Capture queues one change | ✅ header `1 pending`, Sync chip `1` |
| Sync files the record | ✅ pending `0`, acknowledged `1`, server `changes: 1` |
| Stale write becomes a conflict | ✅ local `A1` vs server `A0`, shown side by side with a reason |
| Conflict is not auto-resolved | ✅ pull advanced its cursor but kept the disputed record |
| `Keep this device` | ✅ server seq 3 = `A1`, conflicts `0`, outbox `0` |
| `Keep server` | ✅ local and server both `A3` at seq 4, outbox `0` |
| Hash chain survives four writes | ✅ `{ ok: true, changes: 4 }` |
| Client/server hash parity | ✅ 22 comparisons agree |
| Server contract tests | ✅ 68/68 (includes NISR geography counts, ID-keyed portal/notices/fines) |
| PostgreSQL contract | ✅ 13/13 on PostgreSQL 16.16 (schema, chain parity, append-only, scope) |
| Weakest class computed in SQL | ✅ `A0 + A2` row counts as `A0` in `village_integrity` |
| Wrong password is refused | ✅ `Wrong officer id or password.` |
| Sign-in shows the officer, not a token | ✅ chip `Aline Mukamana · Village` |
| Village official sees no bulk import | ✅ `Import roster` absent from Sessions |
| A2 blocked after own capture | ✅ notice cites Annex D rule 2, A2 button disabled |
| A2 allowed for a fresh participant | ✅ `Mukamana Solange HH 013 A2 assisted` |
| Sector officer cannot capture | ✅ A0/A1 disabled, A2/A3 enabled, `Remove record` absent |
| Account page states role and scope | ✅ `Kigabiro village`, `off_village_01`, session expiry |
| Sign-out returns to sign-in | ✅ `#/login`, officer chip gone |
| Sync attributes the change to the officer | ✅ server log `off_village_01`, `changes.actor_id = off_village_01` |
| Sync carries the village | ✅ `changes.village_id = vil_kigabiro`, pull filtered to it |
| Local v4 database migrates to v5 | ✅ 22 records backfilled, `missingVillage: 0` |
| Refusal is explained, not called a conflict | ✅ `out_of_scope` card, one **Acknowledge**, card dismissed |
| Scheduled feed applies on sign-in | ✅ `3` people across `2` households added, `version 1` |
| Feed re-check is cheap and idempotent | ✅ preflight fixed for `if-none-match`, `304`, status `Up to date`, people stay `30` |
| Feed is addition-only by construction | ✅ applies through `analyzeRoster`/`commitRoster`, which skips existing people |
| Feed publish is permissioned | ✅ `roster.import` required; stale/lower versions refused (`test:server`) |
| Console is scoped to the role | ✅ district sees `2` villages; village official has no Console entry |
| Console reflects a live push | ✅ pulled from `0` to `1` attendance, coverage `0% → 100%` after an A2 sync |
| Console states its own limits | ✅ caption and `scope="col"` headers, read-only note |
| Scoped CSV export downloads | ✅ `umuganda-summary-district-2026-12-11.csv`, 3 rows, live `2 A2 / 100%` |
| Export cannot widen or hide scope | ✅ header is ids + counts only; `test:server` asserts no person column, village officer `403` |
| Export totals are internally consistent | ✅ total row recomputed from the rows above; coverage is weighted, not averaged |
| Export is formula-injection safe | ✅ `=cmd\|calc` written as `'=cmd\|calc` |
| Printable report carries its provenance | ✅ scope, `Generated`, `Prepared by Claudine Uwase`, exclusion note, class table with totals |
| Print stylesheet isolates the sheet | ✅ `@media print` present; chrome, footer and action bar marked to hide |
| Report surfaces are translated | ✅ Kinyarwanda and French render on CSV/print actions and labels, `<html lang>` follows |
| Held queue is not filed under another officer | ✅ item captured by `off_village_01` shown as held to `off_sector_02`; sync `sent 0 · 1 held`; row retained |
| Foreign capture is refused server-side | ✅ `test:server` rejects `capturedBy` mismatch with `foreign_capture` |
| Held queue is explained, not deleted | ✅ card names the capturing officer and says nothing was deleted |
| Sign-out states what stays on the device | ✅ notice for another officer's queue; own queue uses the same filter |
| Idle lock covers the app | ✅ 12 s test build: overlay after idle, app `inert`, focus in the password field |
| Unlock re-authenticates | ✅ session expiry moved forward, same officer, overlay cleared |
| Offline lock keeps capture working | ✅ **Continue offline** under emulated offline; A2 captured and queued, filed on reconnect |
| Console drill-down explains a flag | ✅ Kigabiro: two closed audits, class table with total, district scope |
| Drill-down cannot widen scope | ✅ same summary call; village official is refused before any request |
| Feed publishing UI works | ✅ version 2 published as sector; device applied it on its schedule (31 people incl. feed row) |
| Feed publisher is permissioned | ✅ village official sees the import-rights notice and no publish form |
| Branded shell renders at 1440px | ✅ fixed sidebar, white top bar, hero, four KPI cards, forest/neon-green/gold palette |
| Branded shell renders at 390px | ✅ off-canvas sidebar, 48px menu, 2×2 KPI grid, compact connectivity button |
| Navigation is permission-filtered | ✅ district has no Import/Feeds; sector has Import and Console; village has no Console |
| Drawer isolates the page behind it | ✅ `app-main` is `inert`, focus lands on the active nav item, Escape returns focus to the menu button |
| Collapse preference survives reload | ✅ 264px → 88px rail, restored from `umuganda.sidebar.collapsed` |
| Logo and install icons share the mark | ✅ cropped emblem in sidebar/sign-in; favicon and PWA icons copied from the same crop by `make:icons` |
| Palette passes AA for body text | ✅ measured 4.92:1 minimum (coverage value on white); ink 17.98:1, nav 9.56:1, hero CTA 10.62:1 |
| Sync signed-in block is one row | ✅ name/role left, status chip right (grid regression fixed after the shell change) |
| Kinyarwanda is the default | ✅ sign-in and sessions render in Kinyarwanda on first load |
| English and French render | ✅ account and shell switch fully; `<html lang>` follows |
| Sheet focus is trapped and restored | ✅ focus enters the dialog, Escape closes, focus returns to the row |
| Skip link moves focus, not the route | ✅ focus lands on `main`, hash unchanged |
| Landing is the signed-out front door | ✅ `#/` shows the landing; `#/login` keeps the officer card and a **Back to homepage** control |
| Landing renders the reference layout | ✅ cream ground, white header, serif hero, gold underline, sunrise tile, wave, three cards, four stats, forest footer |
| Landing fits phones | ✅ 390px and 360px: `scrollWidth = clientWidth`, wordmark hidden ≤520px, Login icon-only ≤380px |
| Landing controls meet 48px | ✅ brand, language, theme, Login and both CTAs measured 48–52px; skip link 48px tall |
| Language pills switch live | ✅ RW/EN/FR update copy and `<html lang>` without reload; hero order follows each language |
| Theme switch persists | ✅ `data-theme` + `aria-checked` toggle, stored in `umuganda.landing.theme`, survives reload |
| How it works moves and focuses | ✅ button focuses `#how-it-works` and lands it 88px below the sticky header on a 390px screen |
| Landing copy stays truthful | ✅ 3 steps / 12 sessions / 0 automated fines / 100% attributable; no RSVP or fine promises |
| Landing contrast passes AA | ✅ body 6.83:1, muted 4.81:1, primary 6.65:1, ghost 5.95:1; dark theme 6.52–16.8:1 |
| Demo sign-in works from the landing | ✅ `off_village_01` signs in to `Murakaza neza, Aline!` with the sidebar |
| Command palette opens from the keyboard | ✅ `Ctrl+K` opens a labelled dialog with 42 permission-filtered entries |
| Palette filters and navigates | ✅ typing `abantu` narrows the list; `Enter` closes the palette and lands on `#/people` |
| Palette closes without navigating | ✅ `Escape` dismisses it and returns focus to the Search trigger |
| Sessions leads with the next action | ✅ next-session spotlight, readiness checklist, trend, `All 3 · Open 1 · Closed 2` filters and month grouping |
| Session search opens the first match | ✅ typing `Ingabire` + `Enter` opened `Claudine Ingabire`'s capture sheet instead of swallowing the key |
| Session detail shows its coverage ring | ✅ `3 / 27 recorded`, `11%`, `100% A2+` at desktop and 390px |
| People dashboards agree with the roster | ✅ KPI strip `31 · 23 · 8 · 9`; filters `31 / 8 / 9 / 4 / 0` |
| Exemption chips are translated | ✅ `Ubumuga`, `Akazi` in Kinyarwanda instead of raw `disability` / `duty` |
| Integrity is tabbed and keyboard-navigable | ✅ Overview, Spot audits, Identity, Sync conflicts (`5`); arrow keys move tabs, `aria-selected` follows |
| Refusal cause is translated | ✅ `Uru ruhare ntirwemerewe gukora iri hinduka.` with one **Emera**; raw code only as fallback |
| Sync headline names the queue state | ✅ `0 bitegereje koherezwa` when clear; conflict count when not |
| Console gives six KPI cards and a sortable table | ✅ 2 villages, sortable headers, coverage meters, no horizontal page overflow |
| Drill-down states its delta honestly | ✅ `Level with the scope average (0%).` at parity; above/below phrased separately |
| Feed validation explains itself | ✅ template produces `Required columns present` + `3 rows`, publish enabled; village officer sees the rights notice |
| Import shows a three-step strip | ✅ `1 Upload · 2 Review · 3 Done`; centred drop zone; `Choose file` sizes to its label |
| Account warns before the session ends | ✅ live `11h 46m` countdown, 6 permission chips, `Sohoka` sized to its label |
| Console report carries its masthead | ✅ emblem, scope, generated time, prepared-by and three signature cells |
| New pages fit 390px | ✅ Sessions, SessionDetail, People, Integrity, Sync, Account, Feeds, Import, Console: `scrollWidth = clientWidth` |
| Wide console tables scroll inside their card | ✅ 468px of table overflow stays inside `.console-scroll`, not the page |
| Table controls meet touch size | ✅ sort headers and village links raised to 44px at ≤760px; only the off-screen skip link is 43px |
| New strings are fully translated | ✅ `audit-i18n.cjs`: rw 643 / fr 643, used 568, missing 0 in both |
| No replacement characters in the source | ✅ scanned 62 files, 0 hits for U+FFFD |
| Console errors | none |

Not yet verified: the native print dialog (the sheet and print stylesheet are verified; the dialog would block the automation), the install prompt on a physical Android device, and the lock under a real screen-off/background suspension (the timer compares wall-clock time, but that was exercised with the tab open). Offline behaviour was exercised with CDP network emulation, not by pulling a device's connection.

## Import format

```csv
household_code,first_name,last_name,sex,birth_year,national_id,msisdn,disability,exemption,head
HH-001,Claudine,Ingabire,F,1984,1198470012345678,0788100203,no,none,yes
```

- `national_id` — optional, 16 digits when present. Blank is valid and meaningful.
- `msisdn` — optional; `+250…`, `250…`, `07…` and `7…` forms are normalised to `07XXXXXXXX`.
- `exemption` — `none | age | disability | duty | other`.
- `head` — `yes` on one row per household sets `headPersonId`.
- Delimiter is auto-detected (`,` `;` or tab), so francophone Excel exports work.

## Design decisions worth knowing

**Residency is the key, not national ID.** `Person.nationalId` is optional. `Person.villageId` and `Person.householdId` are required. This is the structural fix from the proposal review: a citizen with a valid ID but no village record must still be representable.

**Attendance is never stored without a level.** The `Attendance` record carries `level` (A0–A3 in this slice), `channel`, `assisted`, its evidence list, its own `villageId`, and a content hash. The UI refuses to show an attendance total without the distribution next to it (Annex D rule 6).

**Attestation display is the weakest link.** `classOf()` in `src/lib/attestation.ts` implements Annex D rule 1 over the record's evidence list. A record supported by both A2 and A3 displays as A2; a self-declaration alongside official attestation pulls it down to A0. Every consumer — pills, distribution, coverage, integrity console — reads the same function, so the rule cannot be applied in one place and forgotten in another.

**Separation of duties is enforced, not advised.** The A2 control is disabled for the officer who captured the A0/A1 evidence, with the reason shown; the server independently refuses `attestation_separation` if the client is bypassed. A2/A3 evidence may only be attributed to the officer writing it (`forged_evidence`), so one officer cannot file another's attestation under their own name.

**Assisted capture is flagged, never hidden.** Records captured by a facilitator carry `assisted: true` and are rendered with an `assisted` marker. The proposal's equity indicators depend on this distinction surviving into reporting.

**Offline is a first-class state.** Records are written to IndexedDB first and queued in the outbox. The header count is the queue, so nothing in the UI claims a record is filed when it is only stored locally.

## Structure

```
src/
  db/
    types.ts        domain model (Annex C) + audits, evidence, work outputs, sync types
    db.ts           Dexie schema v5 (adds attendance.villageId and backfills it)
    geography.ts    bundled reference geography: NISR ids, hierarchy lookups, scope helpers
    geography.json  generated Rwanda-wide reference (5/30/416/2,148/14,823) + provenance
    seed.ts         one-time M11 reset + reference-geography seeding (no demo people)
  lib/
    attestation.ts  ladder, evidence merge, weakest-link class, coverage, A2 separation
    attendance.ts   attendance content hash (includes peer confirmers)
    work.ts         record a measured work output and link it (A3)
    audit.ts        sampling, accuracy, village flagging
    duplicates.ts   conflict detection, merge, dismiss
    crypto.ts       content hashing with a secure-context fallback
    csv.ts          tolerant CSV parser (BOM, CRLF, quotes, ; delimiter)
    roster.ts       validation, duplicate detection, commit, template
    router.ts       hash routing (login, account and print routes)
    date.ts
    report.ts       scoped summary types, CSV download, print filename
    lock.ts         idle-lock timer (30 min, wall-clock, test override)
    governance.ts   server-authoritative announcements, fines and officer calls
    toast.ts        small toast store behind the Toaster
    useConnectivity.ts
    auth/
      roles.ts      client mirror of the role/permission table
      session.ts    token storage, sign-in/out, expiry, actor id, can()
      useAuth.ts    subscription hook
    sync/
      hash.ts       synchronous SHA-256 + canonical form (parity-tested)
      contract.ts   wire types shared with the server
      config.ts     device url / id, pull cursor (no token)
      outbox.ts     queueing, coalescing, device-local field stripping
      engine.ts     push, pull, conflict resolution, refusals, auto-sync loop
  components/
    AttestationBar.tsx
    CommandPalette.tsx  Ctrl/Cmd+K launcher, filtered by the same can() checks
    AbsenceReview.tsx  session-close review: confirmed absence → fine proposal
    Icon.tsx          inline line icons for the shell (no icon CDN)
    LockScreen.tsx    idle overlay: password unlock, explicit offline continue
    RecordSheet.tsx   A0–A3 capture, A1 peer picker, A3 work-output form, role gating
    PersonSheet.tsx   add/edit/archive with zod validation
    Sidebar.tsx       fixed navigation, officer card, collapse and mobile drawer
    VillagePicker.tsx province → district → sector → cell → village, limited to the officer's scope
    Toaster.tsx       polite live-region confirmations with a dismiss control
    Visuals.tsx       Ring, Meter, Sparkbars, Segmented, StatTile primitives
  pages/
    Sessions.tsx
    SessionDetail.tsx  roster, attestation bar, work outputs, capture sheet
    Landing.tsx       public front door: hero, steps, stats, theme and language
    Import.tsx
    People.tsx
    Integrity.tsx     coverage, audits, flag banner, identity and sync conflicts
    AuditDetail.tsx   check-by-check audit runner
    Sync.tsx          server address, counters, held queue, session state, manual sync
    Login.tsx         first-run super-admin setup or officer sign-in
    Account.tsx       officer, scope, capabilities, queue warning, sign out
    PublicInfo.tsx    no-login portal: province → district → sector → cell dates and notices (M11)
    Announcements.tsx publish and archive notices and Umuganda dates (M11)
    Fines.tsx         proposed/approved/waived absence fines (M11)
    Admin.tsx         officer provisioning, status, password reset, audit trail (M11)
    Console.tsx       scoped district/national table with drill-down links
    ConsoleVillage.tsx village detail behind a console flag (M7)
    ConsoleReport.tsx printable scoped report (M6)
    Feeds.tsx         roster feed publishing (M7)
public/
  logo-emblem.png     cropped Umuganda Management System emblem (sidebar, sign-in)
  logo-emblem-*.png   source sizes for the PWA icons and favicon
scripts/
  build-geography.mjs    fetches NISR Village Boundary 2022, validates, writes geography.json
  check-sync-parity.mjs   client/server hash equality
  check-attestation.mjs   weakest-link, A1 and A2 separation rules
  check-roles.mjs         client/server role and permission parity
  audit-i18n.cjs          lists source strings with no rw/fr translation
  make-icons.mjs          copies the emblem crops into the PWA icon sizes

../server/
  index.mjs          reference HTTP server (node:sqlite); starts with zero officers
  app.mjs            routes, setup, sign-in, sessions, scoped push/pull, public feed
  store.mjs          writes, baseHash check, chain, scope, officers, notices, fines
  geography.mjs      loads the same geography.json; id lookups, scope checks, label printing
  roles.mjs          server role/permission matrix
  officers.mjs       scrypt hashing and constant-time comparison (no fixtures)
  canonical.mjs      canonical serialisation (node:crypto)
  report.mjs         scoped CSV export, formula-safe cells, filename
  schema.postgres.sql  production DDL — exercised by test-postgres.mjs
  test.mjs           68 contract tests (fixtures are test-only)
  test-postgres.mjs  13 schema/guarantee checks against real PostgreSQL
```

## Known gaps after M11

| Gap | Milestone |
|---|---|
| No async Node adapter that calls `umuganda_apply_write()`; the Postgres proof exercises the SQL contract, not the HTTP server on Postgres | deployment |
| The session token lives in `localStorage` and is readable by any script on the origin | security review |
| The idle lock is a privacy screen, not device encryption; the offline "continue" is not written to the action log | security review |
| No MFA; a super administrator's password is the only root credential | pilot ops |
| Held records assume the capturing officer still has an account; a departed officer's queue needs an administrative decision | pilot ops |
| A1 confirmers are picked by the capturing official, not confirmed on the peers' own devices | participant channel |
| Work outputs cannot be edited or withdrawn; a mistake is corrected by a new record | product decision |
| No photo evidence; work output is a measured quantity only | M2 follow-up |
| Spot audits sample attendance only, not work outputs or households | M2 follow-up |
| The local action log (`audit` events) is not synced; the server change log is the remote history | next |
| The command palette launches pages and a few actions only; it does not search people or records | next |
| Compiled engine sentences that are not in the console's message map still surface in English | translation |
| Dark mode is a landing-page preference; the officer shell ships one light theme | design follow-up |
| Swahili is absent until a professional translation exists | translation |
| The exported CSV carries village ids, not names; the print view is the human-readable form | M6 follow-up |
| No scheduled delivery of the report (email, shared drive); it is a download and a print | M6 follow-up |
| The native print dialog is not exercised in automation — the sheet and print stylesheet are verified, the dialog is not | device test |
| Offline and lock behaviour were exercised with network emulation, not on a physical Android device; suspension with the screen off is untested | device test |
| The brand mark arrived as a raster PNG, so the cropped emblem and icons have no vector source and will soften at very large sizes | brand asset |
| The NISR boundary layer maps 14,823 villages against 14,837 gazetted, leaving 14 villages out of the reference set until MINALOC/NISR publishes them | geography source gap |
| Existing databases created before the geography change keep their old name-column announcements/fines schema; there is no in-place migration (dev databases are recreated) | schema migration |
| Fines are recorded, not collected: there is no payment ledger and no receipt | M12 |
| The RWF 5,000 ceiling and any procedural duty to notify are statutory figures awaiting MINALOC legal confirmation | legal |
| Notices and fines need a connection; there is deliberately no offline queue for governance acts | product decision |

## Accessibility notes

Tap targets are 48px minimum for primary actions and navigation (the menu button, sidebar rows and landing header controls included); dense top-bar chips are secondary status controls. Contrast passes AA on the palette used — the lowest measured pair is 4.81:1 for the landing's secondary text on the paper ground. `prefers-reduced-motion` is respected, including the hero aurora and the landing tile's float. Sheets are labelled `role="dialog"` with a backdrop dismiss, focus moved in on open, Tab trapped inside, Escape to close, and focus restored to the opening control. The mobile sidebar marks the page behind it `inert` and returns focus to the menu button when dismissed. A skip link moves focus to `main` without changing the route, on both the app and the landing. The landing's theme control is a labelled `role="switch"` with `aria-checked`, its language pills are a labelled group with `aria-pressed` and per-button `lang`, and **How it works** focuses the section heading it scrolls to. Sync and feed outcomes are announced through a polite live region, and `<html lang>` follows the chosen language. The console table has a caption and `scope` headers. The logo is decorative (`alt=""`) because the adjacent wordmark carries the name. The M10 visual primitives are not colour-only: rings, meters and sparkbars each carry a `role="img"` label naming the figure and its denominator, segmented filters expose `aria-pressed` with their counts, and the Integrity tabs use `aria-selected` with arrow-key movement. The command palette is a labelled dialog with its own trap and focus return, and toast confirmations are announced through a polite live region. Sortable console headers and village links grow to 44px at phone widths so the table stays usable by touch. Screen-reader testing on a low-end Android device is still outstanding.
