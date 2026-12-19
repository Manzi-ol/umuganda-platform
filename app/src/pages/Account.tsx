import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import { navigate } from '../lib/router';
import { useAuth } from '../lib/auth/useAuth';
import { signOut } from '../lib/auth/session';
import { ROLE_META, ROLE_PERMISSIONS } from '../lib/auth/roles';
import { loadConfig } from '../lib/sync/config';
import { useT } from '../lib/i18n';
import { LanguageSwitch } from '../components/LanguageSwitch';
import { Icon } from '../components/Icon';
import { StatTile } from '../components/Visuals';

const PERMISSION_LABELS: Record<string, string> = {
  'attendance.capture': 'Capture attendance (A0–A1)',
  'attendance.attest': 'Attest attendance (A2)',
  'work.capture': 'Record work outputs (A3)',
  'roster.read': 'Read the village roster',
  'roster.edit': 'Add and edit people',
  'roster.import': 'Bulk-import a roster',
  'report.read': 'Read the district console',
  'audit.run': 'Run spot audits (A4)',
  'identity.resolve': 'Resolve identity conflicts',
  'conflict.resolve': 'Resolve sync conflicts',
  'export.data': 'Export data',
  'identity.attribute': 'Change identity attributes (never granted)',
  'announcement.publish': 'Publish public notices',
  'fine.propose': 'Propose a fine for unjustified absence',
  'fine.approve': 'Approve or waive a fine',
  'admin.manage': 'Create and manage officers',
};

function remaining(expiresAt: string | undefined, now: number): string {
  if (!expiresAt) return '—';
  const ms = Math.max(0, new Date(expiresAt).getTime() - now);
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  const seconds = Math.floor((ms % 60_000) / 1000);
  return `${hours}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`;
}

export function Account() {
  const t = useT();
  const { officer, session, expired } = useAuth();
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const queue = useLiveQuery(async () => {
    const rows = await db.outbox.toArray();
    const mine = rows.filter((row) => !row.actorId || row.actorId === officer?.id).length;
    return { mine, total: rows.length };
  }, [officer?.id]);

  if (!officer) {
    return (
      <div className="pad">
        <p className="notice">{t('No officer is signed in on this device.')}</p>
        <button className="btn btn-solid btn-inline" onClick={() => navigate('#/login')}>
          {t('Sign in')}
        </button>
      </div>
    );
  }

  const meta = ROLE_META[officer.role];
  const permissions = ROLE_PERMISSIONS[officer.role] ?? [];
  const countdown = remaining(session?.expiresAt, now);

  async function leave() {
    setBusy(true);
    await signOut(loadConfig().url);
    setBusy(false);
    navigate('#/login');
  }

  return (
    <div className="pad">
      <button className="btn btn-plain back" onClick={() => navigate('#/')}>
        ← {t('Sessions')}
      </button>

      <div className="page-head people-head">
        <div>
          <p className="dash-eyebrow">{t('This device')}</p>
          <h1>{t('Account')}</h1>
          <p className="muted small">
            {t('Who this device is acting as, and what that allows.')}
          </p>
        </div>
        <span className={`chip ${expired ? 'chip-warn' : 'chip-done'}`}>
          {expired ? t('session ended') : t('signed in')}
        </span>
      </div>

      <section className="card block account-hero">
        <div className="account-head">
          <div className="avatar account-avatar" aria-hidden="true">
            {officer.name
              .split(' ')
              .map((part) => part[0])
              .slice(0, 2)
              .join('')}
          </div>
          <div className="account-identity">
            <strong>{officer.name}</strong>
            <div className="muted small">
              {t(meta.label)} · {officer.scopeLabel}
            </div>
            <div className="muted small mono">{officer.id}</div>
          </div>
          <div className="account-session">
            <span className="muted small">{expired ? t('Session ended') : t('Session ends in')}</span>
            <strong className={countdown === '0h 00m 00s' ? 'is-expired' : ''}>
              {expired ? '—' : countdown}
            </strong>
            <span className="muted small">{t('12 hours absolute, 30 minutes idle.')}</span>
          </div>
        </div>

        <p className="muted small">{t(meta.blurb)}</p>

        <div className="account-tiles">
          <StatTile
            label={t('Role')}
            value={t(meta.short)}
            note={t('Annex B')}
          />
          <StatTile
            label={t('Queue')}
            value={queue?.mine ?? '—'}
            note={t('Own records waiting')}
            tone={queue && queue.mine > 0 ? 'warn' : 'good'}
          />
          <StatTile
            label={t('Held')}
            value={queue ? queue.total - queue.mine : '—'}
            note={t('Another officer')}
            tone={queue && queue.total > queue.mine ? 'warn' : 'good'}
          />
          <StatTile
            label={t('Scope')}
            value={officer.scopeLevel === 'national' ? t('National') : officer.scopeLabel}
            note={t('Fails closed')}
          />
        </div>

        <dl className="account-facts">
          <div>
            <dt>{t('Device')}</dt>
            <dd className="mono">{session?.deviceId ?? loadConfig().deviceId}</dd>
          </div>
          <div>
            <dt>{t('Session ends')}</dt>
            <dd>{session ? new Date(session.expiresAt).toLocaleString() : '—'}</dd>
          </div>
          <div>
            <dt>{t('Scope')}</dt>
            <dd>{officer.scopeLabel}</dd>
          </div>
        </dl>

        {expired && (
          <p className="notice">
            {t(
              'The session has ended. Records captured now are attributed to {name} and stay queued; syncing resumes after you sign in again.',
              { name: officer.name },
            )}
          </p>
        )}
      </section>

      <div className="account-grid">
        <section className="card block">
          <div className="page-head console-head">
            <h2>{t('Language')}</h2>
          </div>
          <LanguageSwitch />
          <p className="muted small lang-note">
            {t('Kinyarwanda is the default. Swahili is pending professional translation.')}
          </p>
        </section>

        <section className="card block">
          <div className="page-head console-head">
            <h2>{t('This role may')}</h2>
            <span className="chip chip-done">{permissions.length}</span>
          </div>
          <ul className="permission-list">
            {permissions.map((permission) => (
              <li key={permission} className="permission-item">
                <span className="permission-check" aria-hidden="true">
                  <Icon name="check" size={13} />
                </span>
                {t(PERMISSION_LABELS[permission] ?? permission)}
              </li>
            ))}
          </ul>
          <p className="muted small">
            {t(
              'Annex B: an operation cannot exceed the channel and role it is assigned to. National ID changes are performed by NIDA, not by any officer.',
            )}
          </p>
        </section>
      </div>

      {queue && queue.total > 0 && (
        <div className="card block">
          {queue.mine > 0 && (
            <p className="notice">
              {t('{n} record(s) have not been filed yet. They stay on this device after you sign out.', {
                n: queue.mine,
              })}
            </p>
          )}
          {queue.total > queue.mine && (
            <p className="notice">
              {t('{n} record(s) belong to another officer and stay queued for that officer.', {
                n: queue.total - queue.mine,
              })}
            </p>
          )}
        </div>
      )}

      <div className="row-actions">
        <button className="btn btn-plain" disabled={busy} onClick={() => navigate('#/sync')}>
          {t('Sync settings')}
        </button>
        <button className="btn btn-danger-text" disabled={busy} onClick={leave}>
          {busy ? t('Signing out…') : expired ? t('Sign in again') : t('Sign out')}
        </button>
      </div>
    </div>
  );
}
