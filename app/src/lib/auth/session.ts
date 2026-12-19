import type { Permission, Role } from './roles';
import { hasPermission, ROLE_META } from './roles';

/**
 * Officer session on this device.
 *
 * M4 replaces the shared bearer token with a named officer. What is stored
 * here is an opaque session token, the officer's identity and the server's
 * expiry. It is device configuration, not programme data, so it lives in
 * localStorage and is never synced.
 *
 * Offline behaviour is deliberate: once a device has been signed in, capture
 * keeps working without a network. The session may expire while offline; the
 * records are still attributed to the last signed-in officer and the UI says
 * so. Syncing requires a live session, so an expired token is refused by the
 * server and the officer is asked to sign in again.
 *
 * Known limitation: a token in localStorage is readable by any script running
 * on this origin. A production deployment serves the console from a trusted
 * origin and considers httpOnly session cookies; that is recorded in the README.
 */

export interface Officer {
  id: string;
  name: string;
  role: Role;
  scopeLevel: string;
  scopeLabel: string;
  villages: string[] | null;
}

export interface Session {
  token: string;
  officer: Officer;
  /** The id typed at sign-in; kept so a lock can re-authenticate the same officer. */
  loginId?: string;
  deviceId: string;
  issuedAt: string;
  expiresAt: string;
  /** Set when the server refused the token before its stated expiry. */
  rejected?: boolean;
}

export interface AuthSnapshot {
  session: Session | null;
  officer: Officer | null;
  expired: boolean;
}

const KEY = 'umuganda.session.v1';

export class AuthError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

function hasStorage(): boolean {
  return typeof localStorage !== 'undefined';
}

export function loadSession(): Session | null {
  if (!hasStorage()) return null;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Session>;
    if (!parsed.token || !parsed.officer?.id) return null;
    return parsed as Session;
  } catch {
    return null;
  }
}

export function isExpired(session: Session | null = loadSession()): boolean {
  if (!session) return false;
  if (session.rejected) return true;
  const at = Date.parse(session.expiresAt);
  return Number.isFinite(at) ? at <= Date.now() : true;
}

export function currentOfficer(): Officer | null {
  return loadSession()?.officer ?? null;
}

/** Actor id for audit events and evidence. Never the old hard-coded string. */
export function actorId(): string {
  return loadSession()?.officer.id ?? 'unknown';
}

export function sessionToken(): string {
  const session = loadSession();
  return session && !isExpired(session) ? session.token : '';
}

export function can(permission: Permission): boolean {
  return hasPermission(currentOfficer()?.role, permission);
}

export function officerLabel(officer: Officer | null = currentOfficer()): string {
  if (!officer) return 'Signed out';
  return `${officer.name} · ${ROLE_META[officer.role]?.short ?? officer.role}`;
}

/* ------------------------------------------------------------------ *
 * Snapshot + subscription
 * ------------------------------------------------------------------ */

function buildSnapshot(): AuthSnapshot {
  const session = loadSession();
  return {
    session,
    officer: session?.officer ?? null,
    expired: isExpired(session),
  };
}

let snapshot: AuthSnapshot = buildSnapshot();
const listeners = new Set<() => void>();

function refresh(): void {
  snapshot = buildSnapshot();
  for (const listener of listeners) listener();
}

export function getAuthSnapshot(): AuthSnapshot {
  return snapshot;
}

export function subscribeAuth(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/* ------------------------------------------------------------------ *
 * Network
 * ------------------------------------------------------------------ */

function baseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function persistSession(
  body: { token: string; expiresAt?: string; officer: Officer },
  loginId: string,
  deviceId: string,
): Session {
  const session: Session = {
    token: body.token,
    officer: body.officer,
    loginId: loginId.trim(),
    deviceId,
    issuedAt: new Date().toISOString(),
    expiresAt: body.expiresAt ?? new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString(),
  };
  if (hasStorage()) localStorage.setItem(KEY, JSON.stringify(session));
  refresh();
  return session;
}

/**
 * First-run state of a server. A server that has never had an officer offers
 * the one-time super-administrator setup instead of a sign-in form.
 */
export async function getSetupStatus(url: string): Promise<boolean> {
  let res: Response;
  try {
    res = await fetch(`${baseUrl(url)}/api/setup/status`);
  } catch {
    throw new AuthError('Could not reach the server. Check the address and the connection.', 0);
  }
  const body = (await res.json().catch(() => null)) as
    | { ok?: boolean; needsSetup?: boolean }
    | null;
  if (!res.ok || !body?.ok) {
    throw new AuthError('The server did not answer the setup check.', res.status);
  }
  return body.needsSetup === true;
}

/**
 * Create the single super administrator. The server refuses this once any
 * officer exists, so a stolen device cannot mint a second root account.
 */
export async function setupSuperAdmin(
  url: string,
  input: { name: string; loginId: string; password: string; setupToken?: string },
  deviceId: string,
): Promise<Session> {
  let res: Response;
  try {
    res = await fetch(`${baseUrl(url)}/api/setup/superadmin`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: input.name,
        loginId: input.loginId,
        password: input.password,
        deviceId,
        setupToken: input.setupToken || undefined,
      }),
    });
  } catch {
    throw new AuthError('Could not reach the server. Check the address and the connection.', 0);
  }

  const body = (await res.json().catch(() => null)) as
    | {
        token?: string;
        expiresAt?: string;
        officer?: Officer;
        message?: string;
        error?: string;
      }
    | null;

  if (res.status === 409) {
    throw new AuthError(
      body?.message ?? 'This server already has an administrator. Sign in instead.',
      409,
    );
  }
  if (!res.ok || !body?.token || !body.officer) {
    throw new AuthError(body?.message ?? `Setup failed (${res.status}).`, res.status);
  }

  return persistSession(
    { token: body.token, officer: body.officer, expiresAt: body.expiresAt },
    input.loginId,
    deviceId,
  );
}

export async function signIn(
  url: string,
  loginId: string,
  password: string,
  deviceId: string,
): Promise<Session> {
  let res: Response;
  try {
    res = await fetch(`${baseUrl(url)}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ loginId: loginId.trim(), password, deviceId }),
    });
  } catch {
    throw new AuthError('Could not reach the server. Check the address and the connection.', 0);
  }

  const body = (await res.json().catch(() => null)) as
    | { token?: string; expiresAt?: string; officer?: Officer; message?: string }
    | null;

  if (!res.ok || !body?.token || !body.officer) {
    throw new AuthError(body?.message ?? `Sign-in failed (${res.status}).`, res.status);
  }

  return persistSession(
    { token: body.token, officer: body.officer, expiresAt: body.expiresAt },
    loginId,
    deviceId,
  );
}

/** Best-effort server-side revocation. The local session is cleared either way. */
export async function signOut(url: string): Promise<void> {
  const session = loadSession();
  if (session) {
    try {
      await fetch(`${baseUrl(url)}/api/auth/logout`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${session.token}`,
          'x-device-id': session.deviceId,
        },
      });
    } catch {
      /* offline: the server keeps the session until it idles out */
    }
  }
  if (hasStorage()) localStorage.removeItem(KEY);
  refresh();
}

/**
 * The server refused the token (expired, revoked, or idle). Keep the officer
 * identity for offline attribution, but stop claiming the session is live.
 */
export function markSessionRejected(): void {
  const session = loadSession();
  if (!session) return;
  if (hasStorage()) {
    localStorage.setItem(KEY, JSON.stringify({ ...session, rejected: true }));
  }
  refresh();
}

/** Re-check expiry, e.g. when the tab regains focus. */
export function refreshSessionState(): void {
  refresh();
}
