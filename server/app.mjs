/**
 * Reference HTTP API. Zero dependencies: node:http, node:sqlite, node:crypto.
 *
 *   POST /api/auth/login       { loginId, password, deviceId }
 *   POST /api/auth/logout
 *   GET  /api/auth/me
 *   POST /api/sync/push        { deviceId, records[] }
 *   GET  /api/sync/pull?cursor=N&limit=N
 *   GET  /api/roster/feed      ETag-aware scheduled feed (M5)
 *   POST /api/roster/feed      { villageId, version, csv }
 *   GET  /api/reports/summary  scoped district/national console
 *   GET  /api/reports/summary.csv  the same scoped aggregate as a CSV file
 *   GET  /api/audit/verify
 *   GET  /api/health
 *
 * M4 replaces the shared bearer token with named officers. The bearer value is
 * now an opaque session token: 32 random bytes, stored only as a SHA-256, bound
 * to the device that logged in, expiring absolutely and after idleness.
 *
 * What the server can and cannot know: it knows which officer synced a change,
 * because that is authenticated. It cannot prove who tapped a screen offline;
 * the change log therefore records both the claimed evidence actors (in the
 * payload) and the authenticated actor (in the log). A2/A3 evidence attributed
 * to someone other than the writing officer is refused, and Annex D rule 2 is
 * enforced where the evidence allows it.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { can } from './roles.mjs';
import { cellMeta, isValidTarget, publicGeography, scopeOf, sectorMeta } from './geography.mjs';
import { reportFilename, summaryCsv } from './report.mjs';

const MAX_BODY = 5 * 1024 * 1024;
const MAX_BATCH = 200;

const HOUR = 60 * 60 * 1000;
const MINUTE = 60 * 1000;

function digest(input) {
  return createHash('sha256').update(input).digest();
}

function json(res, status, body, headers = {}) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(text),
    'access-control-allow-origin': process.env.UMUGANDA_ORIGIN ?? '*',
    'access-control-allow-headers': 'authorization, content-type, x-device-id, if-none-match',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-expose-headers': 'etag',
    'cache-control': 'no-store',
    ...headers,
  });
  res.end(text);
}

function notModified(res, etag) {
  res.writeHead(304, {
    etag,
    'access-control-allow-origin': process.env.UMUGANDA_ORIGIN ?? '*',
    'access-control-expose-headers': 'etag',
    'cache-control': 'no-store',
  });
  res.end();
}

function requirePermission(res, role, permission) {
  if (can(role, permission)) return true;
  json(res, 403, { ok: false, error: 'forbidden', permission });
  return false;
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw Object.assign(new Error('payload too large'), { status: 413 });
    chunks.push(chunk);
  }
  if (size === 0) return {};
  const raw = Buffer.concat(chunks).toString('utf8');
  try {
    return JSON.parse(raw);
  } catch {
    throw Object.assign(new Error('invalid json'), { status: 400 });
  }
}

function bearer(req) {
  const auth = req.headers.authorization ?? '';
  return auth.startsWith('Bearer ') ? auth.slice(7) : '';
}

function publicOfficer(officer, villages) {
  return {
    id: officer.id,
    name: officer.name,
    role: officer.role,
    scopeLevel: officer.scopeLevel ?? officer.scope_level,
    scopeLabel: officer.scopeLabel ?? officer.scope_label,
    villages,
  };
}

export function createApp({
  store,
  log = () => {},
  sessionTtlMs = 12 * HOUR,
  idleTtlMs = 30 * MINUTE,
  maxLoginFailures = 5,
  lockoutMs = 60 * 1000,
  now = () => Date.now(),
}) {
  /** Failed logins are held in memory; a restart clears them. */
  const failures = new Map();

  function lockedUntil(loginId) {
    const entry = failures.get(loginId);
    if (!entry) return 0;
    if (entry.until > now()) return entry.until;
    if (entry.until) failures.delete(loginId);
    return 0;
  }

  function noteFailure(loginId) {
    const entry = failures.get(loginId) ?? { count: 0, until: 0 };
    entry.count += 1;
    if (entry.count >= maxLoginFailures) {
      entry.until = now() + lockoutMs;
      entry.count = 0;
    }
    failures.set(loginId, entry);
    return entry.until;
  }

  function authenticate(req) {
    const token = bearer(req);
    const resolved = store.resolveSession(token, { now: now(), idleTtlMs });
    if (resolved.error) return { error: resolved.error };

    const headerDevice = String(req.headers['x-device-id'] ?? '');
    if (headerDevice && resolved.deviceId && headerDevice !== resolved.deviceId) {
      return { error: 'device_mismatch' };
    }
    return resolved;
  }

  return async function handler(req, res) {
    const url = new URL(req.url, 'http://localhost');

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'access-control-allow-origin': process.env.UMUGANDA_ORIGIN ?? '*',
        'access-control-allow-headers': 'authorization, content-type, x-device-id, if-none-match',
        'access-control-allow-methods': 'GET, POST, OPTIONS',
        'access-control-max-age': '600',
      });
      res.end();
      return;
    }

    try {
      if (url.pathname === '/api/health') {
        json(res, 200, {
          ok: true,
          service: 'umuganda-sync',
          version: '0.6.0',
          serverTime: new Date(now()).toISOString(),
          needsSetup: store.needsSetup(),
          ...store.stats(),
        });
        return;
      }

      /* ------------------------------------------------------------ *
       * First-run setup and public information (no session)
       * ------------------------------------------------------------ */

      if (url.pathname === '/api/setup/status' && req.method === 'GET') {
        json(res, 200, { ok: true, needsSetup: store.needsSetup() });
        return;
      }

      if (url.pathname === '/api/setup/superadmin' && req.method === 'POST') {
        const expectedToken = process.env.UMUGANDA_SETUP_TOKEN;
        const body = await readJson(req);
        if (expectedToken && String(body.setupToken ?? '') !== expectedToken) {
          json(res, 403, {
            ok: false,
            error: 'setup_token',
            message: 'The setup token is missing or wrong.',
          });
          return;
        }
        const deviceId = String(body.deviceId ?? '').trim();
        if (!deviceId) {
          json(res, 400, { ok: false, error: 'missing_device', message: 'A device id is required.' });
          return;
        }

        const result = store.createSuperAdmin({
          id: body.loginId,
          name: body.name,
          password: body.password,
        });

        if (result.status === 'already_setup') {
          json(res, 409, {
            ok: false,
            error: 'already_setup',
            message: 'This server already has an administrator. Sign in instead.',
          });
          return;
        }
        if (result.status !== 'created') {
          const messages = {
            invalid_id:
              'Choose a sign-in id of 3–32 letters, numbers, dots, dashes or underscores.',
            invalid_name: 'Enter the administrator’s full name.',
            weak_password: 'Use a password of at least 8 characters.',
          };
          json(res, 400, {
            ok: false,
            error: result.reason,
            message: messages[result.reason] ?? 'The setup details are not valid.',
          });
          return;
        }

        const session = store.issueSession(result.officer.id, deviceId, sessionTtlMs, now());
        const villages = store.officerVillages(result.officer.id);
        log('setup.completed', { officerId: result.officer.id, deviceId });
        json(res, 201, {
          ok: true,
          token: session.token,
          expiresAt: session.expiresAt,
          officer: publicOfficer(result.officer, villages),
        });
        return;
      }

      if (url.pathname === '/api/public/geography' && req.method === 'GET') {
        json(res, 200, { ok: true, ...publicGeography() });
        return;
      }

      if (url.pathname === '/api/public/feed' && req.method === 'GET') {
        const sectorId = String(url.searchParams.get('sectorId') ?? '').trim();
        const cellId = String(url.searchParams.get('cellId') ?? '').trim();
        if (!sectorId || !cellId || !isValidTarget(sectorId, cellId)) {
          json(res, 400, {
            ok: false,
            error: 'unknown_target',
            message: 'Choose a sector and a cell from the published list.',
          });
          return;
        }

        const announcements = store.listAnnouncements({
          sectorId,
          cellId,
          includeSectorWide: true,
          includeArchived: false,
          limit: 100,
        });
        const today = new Date(now()).toISOString().slice(0, 10);
        const upcoming = announcements
          .filter((entry) => entry.kind === 'schedule' && entry.eventDate && entry.eventDate >= today)
          .sort((a, b) => String(a.eventDate).localeCompare(String(b.eventDate)));
        const sector = sectorMeta(sectorId);
        const cell = cellMeta(cellId);
        json(res, 200, {
          ok: true,
          sectorId,
          cellId,
          sector: sector?.name ?? sectorId,
          cell: cell?.name ?? cellId,
          district: sector?.district ?? '',
          province: sector?.province ?? '',
          announcements,
          next: upcoming[0] ?? null,
        });
        return;
      }

      /* ------------------------------------------------------------ *
       * Authentication
       * ------------------------------------------------------------ */

      if (url.pathname === '/api/auth/login' && req.method === 'POST') {
        const body = await readJson(req);
        const loginId = String(body.loginId ?? '').trim();
        const password = String(body.password ?? '');
        const deviceId = String(body.deviceId ?? '').trim();

        if (!loginId || !password) {
          json(res, 400, { ok: false, error: 'missing_credentials', message: 'Officer id and password are required.' });
          return;
        }
        if (!deviceId) {
          json(res, 400, { ok: false, error: 'missing_device', message: 'A device id is required.' });
          return;
        }

        const until = lockedUntil(loginId);
        if (until) {
          const seconds = Math.ceil((until - now()) / 1000);
          json(res, 429, {
            ok: false,
            error: 'locked',
            message: `Too many failed attempts. Try again in ${seconds}s.`,
          });
          return;
        }

        const officer = store.verifyOfficerPassword(loginId, password);
        if (!officer) {
          const lock = noteFailure(loginId);
          log('auth.failure', { loginId, deviceId });
          json(res, 401, {
            ok: false,
            error: 'bad_credentials',
            message: lock
              ? `Too many failed attempts. Locked for ${Math.ceil(lockoutMs / 1000)}s.`
              : 'Wrong officer id or password.',
          });
          return;
        }

        failures.delete(loginId);
        const session = store.issueSession(officer.id, deviceId, sessionTtlMs, now());
        const villages = store.officerVillages(officer.id);
        log('auth.login', { officerId: officer.id, role: officer.role, deviceId });
        json(res, 200, {
          ok: true,
          token: session.token,
          expiresAt: session.expiresAt,
          officer: publicOfficer(officer, villages),
        });
        return;
      }

      /* Everything below requires a live session. */
      const auth = authenticate(req);

      if (auth.error) {
        const status = auth.error === 'device_mismatch' ? 403 : 401;
        json(res, status, {
          ok: false,
          error: auth.error,
          message:
            auth.error === 'device_mismatch'
              ? 'This session was issued to a different device.'
              : 'Sign in again.',
        });
        return;
      }

      const { officer, deviceId: sessionDevice, villages } = auth;

      if (url.pathname === '/api/auth/me' && req.method === 'GET') {
        json(res, 200, {
          ok: true,
          officer: publicOfficer(officer, villages),
          deviceId: sessionDevice,
          expiresAt: auth.expiresAt,
        });
        return;
      }

      if (url.pathname === '/api/auth/logout' && req.method === 'POST') {
        store.revokeSession(bearer(req));
        log('auth.logout', { officerId: officer.id });
        json(res, 200, { ok: true });
        return;
      }

      /* ------------------------------------------------------------ *
       * Sync
       * ------------------------------------------------------------ */

      if (url.pathname === '/api/sync/push' && req.method === 'POST') {
        const body = await readJson(req);
        const deviceId = String(body.deviceId ?? req.headers['x-device-id'] ?? sessionDevice);
        const records = Array.isArray(body.records) ? body.records : [];

        if (records.length > MAX_BATCH) {
          json(res, 413, { ok: false, error: `batch exceeds ${MAX_BATCH} records` });
          return;
        }

        store.touchDevice(deviceId);

        const context = {
          deviceId,
          officerId: officer.id,
          role: officer.role,
          villages,
        };

        const results = records.map((record) => {
          const result = store.applyWrite(record, context);
          return { key: `${record.entity}:${record.id}`, ...result };
        });

        const accepted = results.filter((r) => r.status === 'accepted').length;
        log('push', { officerId: officer.id, deviceId, count: records.length, accepted, cursor: store.lastSeq() });
        json(res, 200, { ok: true, results, cursor: store.lastSeq() });
        return;
      }

      if (url.pathname === '/api/sync/pull' && req.method === 'GET') {
        const cursor = Number(url.searchParams.get('cursor') ?? 0) || 0;
        const limit = Math.min(Number(url.searchParams.get('limit') ?? 200) || 200, 500);
        store.touchDevice(sessionDevice);
        json(res, 200, { ok: true, ...store.pull(cursor, limit, villages) });
        return;
      }

      /* ------------------------------------------------------------ *
       * Scheduled roster feed (M5)
       * ------------------------------------------------------------ */

      if (url.pathname === '/api/roster/feed' && req.method === 'GET') {
        if (!requirePermission(res, officer.role, 'roster.read')) return;
        const { feeds, etag } = store.getRosterFeed(villages);
        if (req.headers['if-none-match'] === etag) {
          notModified(res, etag);
          return;
        }
        json(res, 200, { ok: true, feeds, etag }, { etag });
        return;
      }

      if (url.pathname === '/api/roster/feed' && req.method === 'POST') {
        if (!requirePermission(res, officer.role, 'roster.import')) return;
        const body = await readJson(req);
        const result = store.publishRosterFeed(
          {
            villageId: body.villageId,
            version: Number(body.version),
            csv: body.csv,
            updatedBy: officer.id,
          },
          { villages },
        );
        if (result.status === 'published' || result.status === 'unchanged') {
          log('roster.feed', { officerId: officer.id, status: result.status, villageId: result.villageId, version: result.version });
          json(res, 200, { ok: true, ...result });
        } else {
          json(res, 409, { ok: false, ...result });
        }
        return;
      }

      /* ------------------------------------------------------------ *
       * Public announcements and fines (M11)
       * ------------------------------------------------------------ */

      if (url.pathname === '/api/announcements' && req.method === 'GET') {
        if (!requirePermission(res, officer.role, 'announcement.publish')) return;
        const sectors = villages === null ? null : scopeOf(villages).sectors;
        json(res, 200, {
          ok: true,
          announcements: store.listAnnouncements({
            sectors,
            includeArchived: true,
            limit: 200,
          }),
        });
        return;
      }

      if (url.pathname === '/api/announcements' && req.method === 'POST') {
        if (!requirePermission(res, officer.role, 'announcement.publish')) return;
        const body = await readJson(req);
        const result = store.publishAnnouncement(
          {
            sectorId: body.sectorId,
            cellId: body.cellId ?? null,
            title: body.title,
            body: body.body,
            kind: body.kind,
            eventDate: body.eventDate ?? null,
            actorId: officer.id,
            actorName: officer.name,
          },
          { villages },
        );
        if (result.status === 'published') {
          log('announcement.published', {
            officerId: officer.id,
            announcementId: result.announcement.id,
            sectorId: result.announcement.sectorId,
            cellId: result.announcement.cellId,
          });
          json(res, 201, { ok: true, ...result });
          return;
        }
        const messages = {
          unknown_target: 'Choose a real sector and cell from the published list.',
          invalid_title: 'The title must be 3–120 characters.',
          invalid_body: 'The message must be 3–2000 characters.',
          invalid_kind: 'Choose a notice or a session date.',
          date_required: 'A session date is required for a schedule entry.',
          out_of_scope: 'You can only address a sector or cell you cover.',
        };
        json(res, result.reason === 'out_of_scope' ? 403 : 400, {
          ok: false,
          error: result.reason,
          message: messages[result.reason] ?? 'The announcement could not be published.',
        });
        return;
      }

      const archiveMatch = url.pathname.match(/^\/api\/announcements\/([^/]+)\/archive$/);
      if (archiveMatch && req.method === 'POST') {
        if (!requirePermission(res, officer.role, 'announcement.publish')) return;
        const result = store.archiveAnnouncement(
          decodeURIComponent(archiveMatch[1]),
          { actorId: officer.id, actorName: officer.name },
          { villages },
        );
        if (result.status === 'archived' || result.status === 'already_archived') {
          json(res, 200, { ok: true, ...result });
          return;
        }
        const status = result.status === 'missing' ? 404 : result.status === 'refused' ? 403 : 409;
        json(res, status, {
          ok: false,
          error: result.reason ?? result.status,
          message:
            result.status === 'refused'
              ? 'You can only archive a notice inside your scope.'
              : 'That announcement no longer exists.',
        });
        return;
      }

      if (url.pathname === '/api/fines' && req.method === 'GET') {
        // Either side of the two-step workflow may read the queue: the leader
        // who proposes and the officer who decides. Reading is not deciding.
        if (!can(officer.role, 'fine.approve') && !can(officer.role, 'fine.propose')) {
          json(res, 403, { ok: false, error: 'forbidden', permission: 'fine.propose' });
          return;
        }
        json(res, 200, { ok: true, fines: store.listFines({ villages }) });
        return;
      }

      if (url.pathname === '/api/fines' && req.method === 'POST') {
        if (!requirePermission(res, officer.role, 'fine.propose')) return;
        const body = await readJson(req);
        const result = store.proposeFine(
          {
            sessionId: body.sessionId,
            sessionDate: body.sessionDate,
            personId: body.personId,
            personName: body.personName,
            villageId: body.villageId,
            reason: body.reason,
            amountRwf: body.amountRwf,
            actorId: officer.id,
            actorName: officer.name,
          },
          { villages },
        );
        if (result.status === 'proposed') {
          log('fine.proposed', {
            officerId: officer.id,
            fineId: result.fine.id,
            villageId: result.fine.villageId,
            amountRwf: result.fine.amountRwf,
          });
          json(res, 201, { ok: true, ...result });
          return;
        }
        const messages = {
          missing_record: 'Choose the participant and the session.',
          unknown_village: 'That village is not in the reference geography.',
          out_of_scope: 'That village is outside your scope.',
          invalid_date: 'The session date is not valid.',
          amount_range: 'A fine must be a whole amount between RWF 500 and RWF 5,000.',
          invalid_reason: 'Describe the circumstances in 3–280 characters.',
        };
        const status =
          result.status === 'duplicate'
            ? 409
            : result.reason === 'out_of_scope'
              ? 403
              : 400;
        json(res, status, {
          ok: false,
          error: result.reason ?? result.status,
          message:
            result.status === 'duplicate'
              ? 'A fine already exists for this participant and session.'
              : (messages[result.reason] ?? 'The fine could not be proposed.'),
          ...(result.status === 'duplicate' ? { fineId: result.fineId } : {}),
        });
        return;
      }

      const decideMatch = url.pathname.match(/^\/api\/fines\/([^/]+)\/decide$/);
      if (decideMatch && req.method === 'POST') {
        if (!requirePermission(res, officer.role, 'fine.approve')) return;
        const body = await readJson(req);
        const result = store.decideFine(
          {
            id: decodeURIComponent(decideMatch[1]),
            decision: body.decision,
            note: body.note ?? null,
            actorId: officer.id,
            actorName: officer.name,
          },
          { villages },
        );
        if (result.status === 'approved' || result.status === 'waived') {
          log('fine.decided', {
            officerId: officer.id,
            fineId: result.fine.id,
            decision: result.status,
          });
          json(res, 200, { ok: true, ...result });
          return;
        }
        const messages = {
          out_of_scope: 'That fine is outside your scope.',
          same_officer: 'Another officer must decide this fine.',
          invalid_decision: 'Choose approve or waive.',
          note_required: 'Give a reason for waiving the fine.',
        };
        const status =
          result.status === 'missing'
            ? 404
            : result.status === 'refused' || result.reason === 'same_officer'
              ? 409
              : result.status === 'decided'
                ? 409
                : 400;
        json(res, status, {
          ok: false,
          error: result.reason ?? result.status,
          message:
            result.status === 'decided'
              ? 'This fine has already been decided.'
              : (messages[result.reason] ?? 'The decision could not be recorded.'),
        });
        return;
      }

      /* ------------------------------------------------------------ *
       * Officer administration (M11)
       * ------------------------------------------------------------ */

      if (url.pathname === '/api/admin/officers' && req.method === 'GET') {
        if (!requirePermission(res, officer.role, 'admin.manage')) return;
        json(res, 200, {
          ok: true,
          officers: store.listOfficers(),
          geography: publicGeography(),
          governance: store.listGovernance(30),
        });
        return;
      }

      if (url.pathname === '/api/admin/officers' && req.method === 'POST') {
        if (!requirePermission(res, officer.role, 'admin.manage')) return;
        const body = await readJson(req);
        const result = store.provisionOfficer({
          id: body.id,
          name: body.name,
          role: body.role,
          scopeLevel: body.scopeLevel,
          scopeLabel: body.scopeLabel,
          villages: body.villages,
          password: body.password,
          actorId: officer.id,
          actorName: officer.name,
        });
        if (result.status === 'created') {
          log('officer.created', { officerId: officer.id, created: result.officer.id });
          json(res, 201, { ok: true, ...result });
          return;
        }
        const messages = {
          invalid_id: 'Choose a sign-in id of 3–32 letters, numbers, dots, dashes or underscores.',
          invalid_role: 'That role cannot be created here.',
          invalid_name: 'Enter the officer’s full name.',
          weak_password: 'Use a password of at least 8 characters.',
          role_scope_mismatch: 'The role and the scope level do not match.',
          villages_required: 'Choose at least one village for this officer.',
          unknown_village: 'One of the chosen villages is not in the reference geography.',
        };
        json(res, result.status === 'exists' ? 409 : 400, {
          ok: false,
          error: result.reason ?? result.status,
          message:
            result.status === 'exists'
              ? 'That sign-in id is already in use.'
              : (messages[result.reason] ?? 'The officer could not be created.'),
        });
        return;
      }

      if (url.pathname === '/api/admin/officers/status' && req.method === 'POST') {
        if (!requirePermission(res, officer.role, 'admin.manage')) return;
        const body = await readJson(req);
        const result = store.setOfficerStatusChecked(String(body.id ?? ''), body.status, {
          actorId: officer.id,
          actorName: officer.name,
        });
        if (result.status === 'updated') {
          json(res, 200, { ok: true, ...result });
          return;
        }
        const messages = {
          self_disable: 'You cannot disable the account you are using.',
          last_super_admin: 'The last active super administrator cannot be disabled.',
          invalid_status: 'Choose active or disabled.',
        };
        json(res, result.status === 'missing' ? 404 : 409, {
          ok: false,
          error: result.reason ?? result.status,
          message: messages[result.reason] ?? 'The officer could not be updated.',
        });
        return;
      }

      if (url.pathname === '/api/admin/officers/password' && req.method === 'POST') {
        if (!requirePermission(res, officer.role, 'admin.manage')) return;
        const body = await readJson(req);
        const result = store.resetOfficerPasswordChecked(String(body.id ?? ''), body.password, {
          actorId: officer.id,
          actorName: officer.name,
        });
        if (result.status === 'updated') {
          json(res, 200, { ok: true });
          return;
        }
        json(res, result.status === 'missing' ? 404 : 400, {
          ok: false,
          error: result.reason ?? result.status,
          message:
            result.reason === 'weak_password'
              ? 'Use a password of at least 8 characters.'
              : 'That officer no longer exists.',
        });
        return;
      }

      if (url.pathname === '/api/admin/governance' && req.method === 'GET') {
        if (!requirePermission(res, officer.role, 'admin.manage')) return;
        json(res, 200, { ok: true, acts: store.listGovernance(100) });
        return;
      }

      /* ------------------------------------------------------------ *
       * District / national console (M5)
       * ------------------------------------------------------------ */

      if (url.pathname === '/api/reports/summary' && req.method === 'GET') {
        if (!requirePermission(res, officer.role, 'report.read')) return;
        json(res, 200, { ok: true, ...store.reportSummary(villages) });
        return;
      }

      // The export is built from the same scoped summary the console renders,
      // so a scope mistake would already be visible in the JSON. Nothing here
      // re-queries or widens the allow-list.
      if (url.pathname === '/api/reports/summary.csv' && req.method === 'GET') {
        if (!requirePermission(res, officer.role, 'report.read')) return;
        const summary = store.reportSummary(villages);
        const csv = summaryCsv(summary);
        const scopeLevel = officer.scopeLevel ?? officer.scope_level ?? 'scoped';
        log('report.export', {
          officerId: officer.id,
          scopeLevel,
          villages: summary.villages.length,
        });
        res.writeHead(200, {
          'content-type': 'text/csv; charset=utf-8',
          'content-length': Buffer.byteLength(csv),
          'content-disposition': `attachment; filename="${reportFilename(summary, scopeLevel)}"`,
          'cache-control': 'no-store',
          'access-control-allow-origin': process.env.UMUGANDA_ORIGIN ?? '*',
          'access-control-expose-headers': 'content-disposition',
        });
        res.end(csv);
        return;
      }

      if (url.pathname === '/api/audit/verify' && req.method === 'GET') {
        json(res, 200, { ok: true, ...store.verifyChain() });
        return;
      }

      json(res, 404, { ok: false, error: 'not_found' });
    } catch (err) {
      const status = err?.status ?? 500;
      if (status >= 500) log('error', { message: String(err?.stack ?? err) });
      json(res, status, { ok: false, error: String(err?.message ?? err) });
    }
  };
}

/** Constant-time comparison kept for callers that need it. */
export function safeEqual(a, b) {
  const left = digest(String(a ?? ''));
  const right = digest(String(b ?? ''));
  return timingSafeEqual(left, right);
}
