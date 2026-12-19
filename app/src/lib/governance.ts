import { sessionToken } from './auth/session';
import { loadConfig } from './sync/config';

/**
 * Server-authoritative governance calls (M11).
 *
 * Announcements, fines and officer administration are not device-local data.
 * They are acts that must be visible to every officer and to the public, so
 * they go to the server and fail loudly when it cannot be reached. Attendance
 * capture stays offline-first; this module is deliberately the opposite.
 *
 * The sync engine's `apiPost` collapses a refused request into a generic
 * "Server returned N" string. These screens need the server's own reason
 * ("another officer must decide this fine"), so the JSON error body is kept.
 */

export class ApiError extends Error {
  constructor(
    message: string,
    public code: string,
    public status: number,
  ) {
    super(message);
  }
}

async function call<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const config = loadConfig();
  const token = sessionToken();
  if (!token) throw new ApiError('Sign in to continue.', 'signed_out', 0);

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetch(`${config.url}${path}`, {
      method: init.method ?? 'GET',
      headers: {
        authorization: `Bearer ${token}`,
        'x-device-id': config.deviceId,
        ...(init.body ? { 'content-type': 'application/json' } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => null)) as
      | ({ ok?: boolean; error?: string; message?: string } & Record<string, unknown>)
      | null;
    if (!res.ok || !body?.ok) {
      throw new ApiError(
        body?.message ?? `The server refused the request (${res.status}).`,
        body?.error ?? 'request_failed',
        res.status,
      );
    }
    return body as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError('The server did not respond in time.', 'network', 0);
    }
    throw new ApiError('Could not reach the server. Check the connection.', 'network', 0);
  } finally {
    window.clearTimeout(timer);
  }
}

/* ------------------------------------------------------------------ *
 * Public portal — no session
 * ------------------------------------------------------------------ */

export interface Announcement {
  id: string;
  /** NISR ids are the identity; names are for display only. */
  sectorId: string;
  cellId: string | null;
  sector: string;
  cell: string | null;
  district: string;
  province: string;
  title: string;
  body: string;
  kind: 'notice' | 'schedule';
  eventDate: string | null;
  status: 'published' | 'archived';
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export interface PublicFeed {
  ok: true;
  sectorId: string;
  cellId: string;
  sector: string;
  cell: string;
  district: string;
  province: string;
  announcements: Announcement[];
  next: Announcement | null;
}

/**
 * The public feed uses the same server address the device is configured with,
 * but no token: its audience is a resident with a phone and no account.
 */
export async function publicFeed(sectorId: string, cellId: string): Promise<PublicFeed> {
  const config = loadConfig();
  const query = `?sectorId=${encodeURIComponent(sectorId)}&cellId=${encodeURIComponent(cellId)}`;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(`${config.url}/api/public/feed${query}`, {
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => null)) as
      | ({ ok?: boolean; error?: string; message?: string } & Partial<PublicFeed>)
      | null;
    if (!res.ok || !body?.ok) {
      throw new ApiError(
        body?.message ?? 'The public feed could not be loaded.',
        body?.error ?? 'request_failed',
        res.status,
      );
    }
    return body as PublicFeed;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(
      'The public feed needs a connection to the district server.',
      'network',
      0,
    );
  } finally {
    window.clearTimeout(timer);
  }
}

/* ------------------------------------------------------------------ *
 * Announcements
 * ------------------------------------------------------------------ */

export async function listAnnouncements(): Promise<Announcement[]> {
  const body = await call<{ announcements: Announcement[] }>('/api/announcements');
  return body.announcements;
}

export async function publishAnnouncement(input: {
  sectorId: string;
  cellId: string | null;
  title: string;
  body: string;
  kind: 'notice' | 'schedule';
  eventDate?: string | null;
}): Promise<Announcement> {
  const body = await call<{ announcement: Announcement }>('/api/announcements', {
    method: 'POST',
    body: input,
  });
  return body.announcement;
}

export async function archiveAnnouncement(id: string): Promise<Announcement> {
  const body = await call<{ announcement: Announcement }>(
    `/api/announcements/${encodeURIComponent(id)}/archive`,
    { method: 'POST' },
  );
  return body.announcement;
}

/* ------------------------------------------------------------------ *
 * Fines for unjustified absence
 * ------------------------------------------------------------------ */

export type FineStatus = 'proposed' | 'approved' | 'waived';

export interface Fine {
  id: string;
  sessionId: string;
  sessionDate: string;
  personId: string;
  personName: string;
  villageId: string;
  villageLabel: string;
  sectorId: string;
  cellId: string;
  sector: string;
  cell: string;
  reason: string;
  amountRwf: number;
  status: FineStatus;
  proposedBy: string;
  proposedByName: string;
  proposedAt: string;
  decidedBy: string | null;
  decidedByName: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
}

export async function listFines(): Promise<Fine[]> {
  const body = await call<{ fines: Fine[] }>('/api/fines');
  return body.fines;
}

export async function proposeFine(input: {
  sessionId: string;
  sessionDate: string;
  personId: string;
  personName: string;
  villageId: string;
  reason: string;
  amountRwf: number;
}): Promise<Fine> {
  const body = await call<{ fine: Fine }>('/api/fines', { method: 'POST', body: input });
  return body.fine;
}

export async function decideFine(
  id: string,
  decision: 'approved' | 'waived',
  note?: string,
): Promise<Fine> {
  const body = await call<{ fine: Fine }>(`/api/fines/${encodeURIComponent(id)}/decide`, {
    method: 'POST',
    body: { decision, note: note ?? null },
  });
  return body.fine;
}

/* ------------------------------------------------------------------ *
 * Officer administration
 * ------------------------------------------------------------------ */

export interface OfficerRow {
  id: string;
  name: string;
  role: string;
  scopeLevel: string;
  scopeLabel: string;
  status: 'active' | 'disabled';
  createdAt?: string;
}

export interface GovernanceAct {
  seq: number;
  action: string;
  subject: string;
  subjectId: string;
  actorId: string;
  actorName: string;
  detail: Record<string, unknown> | null;
  at: string;
}

export async function listOfficers(): Promise<{
  officers: OfficerRow[];
  governance: GovernanceAct[];
}> {
  return call<{ officers: OfficerRow[]; governance: GovernanceAct[] }>('/api/admin/officers');
}

export async function createOfficer(input: {
  id: string;
  name: string;
  role: string;
  scopeLevel: string;
  scopeLabel?: string;
  villages: string[] | null;
  password: string;
}): Promise<OfficerRow> {
  const body = await call<{ officer: OfficerRow }>('/api/admin/officers', {
    method: 'POST',
    body: input,
  });
  return body.officer;
}

export async function setOfficerStatus(id: string, status: 'active' | 'disabled'): Promise<void> {
  await call(`/api/admin/officers/status`, { method: 'POST', body: { id, status } });
}

export async function resetOfficerPassword(id: string, password: string): Promise<void> {
  await call('/api/admin/officers/password', { method: 'POST', body: { id, password } });
}

export async function listGovernance(): Promise<GovernanceAct[]> {
  const body = await call<{ acts: GovernanceAct[] }>('/api/admin/governance');
  return body.acts;
}

/** The message a screen should show for a refused governance call. */
export function describeApiError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}
