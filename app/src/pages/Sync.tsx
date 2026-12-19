import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import { navigate } from '../lib/router';
import { isConfigured, loadConfig, loadCursor, saveConfig, DEFAULT_SYNC_URL } from '../lib/sync/config';
import { syncNow, testConnection, type SyncOutcome } from '../lib/sync/engine';
import { useAuth } from '../lib/auth/useAuth';
import { ROLE_META } from '../lib/auth/roles';
import { useT } from '../lib/i18n';
import { ageOf } from '../lib/date';
import { toast } from '../lib/toast';
import { Icon } from '../components/Icon';
import { StatTile } from '../components/Visuals';
import type { OutboxItem } from '../db/types';

/**
 * Filing the queue.
 *
 * The page is honest about direction: records are captured locally, then
 * queued, then filed. A queue is never described as "synced", and a record
 * captured by another officer is never sent under the current name.
 */
export function Sync() {
  const t = useT();
  const auth = useAuth();
  const [config, setConfig] = useState(() => loadConfig());
  const [url, setUrl] = useState(config.url || DEFAULT_SYNC_URL);
  const [busy, setBusy] = useState<'save' | 'test' | 'sync' | null>(null);
  const [outcome, setOutcome] = useState<SyncOutcome | null>(null);
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null);

  const counts = useLiveQuery(async () => {
    const [pending, conflicts, sent, queued] = await Promise.all([
      db.outbox.count(),
      db.syncConflicts.count(),
      db.syncMeta.count(),
      db.outbox.toArray(),
    ]);
    const officer = auth.officer?.id ?? '';
    const held = queued.filter((item) => item.actorId && item.actorId !== officer);
    return {
      pending,
      conflicts,
      sent,
      queued: queued.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      held,
      heldOwners: [...new Set(held.map((item) => item.actorId))].sort(),
    };
  }, [auth.officer?.id]);

  useEffect(() => {
    setConfig(loadConfig());
  }, []);

  const configured = isConfigured(config);
  const signedIn = Boolean(auth.officer) && !auth.expired;
  const ready = configured && signedIn;

  async function save() {
    setBusy('save');
    const next = saveConfig({ url });
    setConfig(next);
    setTest(null);
    setBusy(null);
    toast(t('Server address saved.'));
  }

  async function runTest() {
    setBusy('test');
    setTest(null);
    try {
      const result = await testConnection();
      setTest(
        result.ok
          ? {
              ok: true,
              text: t('Connected. Server holds {n} change(s) and its hash chain is intact.', {
                n: result.changes ?? 0,
              }),
            }
          : {
              ok: false,
              text: t('Server responded, but its audit chain is broken at change {n}.', {
                n: result.brokenAt ?? '—',
              }),
            },
      );
    } catch (err) {
      setTest({
        ok: false,
        text: err instanceof Error ? err.message : t('Could not reach the server.'),
      });
    }
    setBusy(null);
  }

  async function runSync() {
    setBusy('sync');
    try {
      const result = await syncNow();
      setOutcome(result);
      if (result.ok) {
        toast(
          t('Synced {sent} sent, {pulled} received, {conflicts} conflict(s).', {
            sent: result.pushed,
            pulled: result.pulled,
            conflicts: result.conflicts,
          }),
        );
      } else {
        toast(describeFailure(result, t), 'warn');
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : t('Sync did not complete.'), 'warn');
    }
    setBusy(null);
  }

  const role = auth.officer ? ROLE_META[auth.officer.role] : null;
  const mine = (counts?.queued ?? []).filter(
    (item) => !item.actorId || item.actorId === auth.officer?.id,
  );
  const foreign = (counts?.queued ?? []).filter(
    (item) => item.actorId && item.actorId !== auth.officer?.id,
  );

  return (
    <div className="pad">
      <button className="btn btn-plain back" onClick={() => navigate('#/')}>
        ← {t('Sessions')}
      </button>

      <div className="page-head">
        <h1>{t('Sync')}</h1>
        <p className="muted small">
          {t('Records are captured on this device first. This is where they are filed.')}
        </p>
      </div>

      <section className="card block sync-hero" aria-labelledby="sync-status-title">
        <div className="sync-hero-top">
          <div className="sync-queue">
            <span
              className={`sync-dot ${auth.expired || (counts?.conflicts ?? 0) > 0 ? 'is-warn' : ''}`}
              aria-hidden="true"
            />
            <div>
              <p className="dash-eyebrow">{t('Queue')}</p>
              <h2 id="sync-status-title">
                {(counts?.conflicts ?? 0) > 0
                  ? t('{n} conflict(s) to resolve', { n: counts?.conflicts ?? 0 })
                  : counts?.pending === 0
                    ? t('Everything is filed')
                    : t('{n} waiting to send', { n: counts?.pending ?? 0 })}
              </h2>
              <p className="muted small">
                {auth.officer
                  ? auth.expired
                    ? t('Session ended — sign in to continue syncing.')
                    : t('Acting as {name}.', { name: auth.officer.name })
                  : t('No officer is signed in.')}
              </p>
            </div>
          </div>

          <div className="sync-metrics">
            <StatTile
              label={t('Waiting')}
              value={counts?.pending ?? '—'}
              note={t('Local queue')}
              tone={counts && counts.pending > 0 ? 'warn' : 'good'}
            />
            <StatTile
              label={t('Conflicts')}
              value={counts?.conflicts ?? '—'}
              note={t('Need a person')}
              tone={counts && counts.conflicts > 0 ? 'bad' : 'good'}
            />
            <StatTile
              label={t('Acknowledged')}
              value={counts?.sent ?? '—'}
              note={t('Filed by server')}
              tone="good"
            />
          </div>
        </div>

        <div className="sync-actions">
          <button
            className="btn btn-neon"
            disabled={busy !== null || !ready}
            onClick={runSync}
            title={!ready ? t('Set the server address and sign in first.') : undefined}
          >
            <Icon name="sync" size={18} />
            {busy === 'sync' ? t('Syncing…') : t('Sync now')}
          </button>
          <button className="btn btn-ghost btn-inline" disabled={busy !== null} onClick={runTest}>
            {busy === 'test' ? t('Testing…') : t('Test connection')}
          </button>
          {counts && counts.conflicts > 0 && (
            <button className="btn btn-plain small" onClick={() => navigate('#/integrity')}>
              {t('Review {n} conflict(s)', { n: counts.conflicts })}
            </button>
          )}
        </div>

        <p className="muted small sync-cursor">
          {t('Local cursor')}: <span className="mono">{loadCursor()}</span> ·{' '}
          {auth.officer
            ? auth.expired
              ? t('session ended')
              : t('signed in as {name}', { name: auth.officer.name })
            : t('signed out')}
        </p>

        {outcome && (
          <p
            className={`sync-outcome ${outcome.ok ? 'ok-box' : 'warn-box'}`}
            role={outcome.ok ? 'status' : 'alert'}
          >
            {outcome.ok
              ? t(
                  'Synced at {time} — sent {sent}, received {pulled}, {conflicts} conflict(s){held}.',
                  {
                    time: new Date(outcome.at).toLocaleTimeString(),
                    sent: outcome.pushed,
                    pulled: outcome.pulled,
                    conflicts: outcome.conflicts,
                    held: outcome.held
                      ? ` · ${t('{n} held for another officer', { n: outcome.held })}`
                      : '',
                  },
                )
              : describeFailure(outcome, t)}
          </p>
        )}

        {test && (
          <p className={`sync-outcome ${test.ok ? 'ok-box' : 'warn-box'}`} role="status">
            {test.text}
          </p>
        )}
      </section>

      <div className="sync-grid">
        <section className="card block queue-card">
          <div className="dash-card-head">
            <div>
              <p className="dash-eyebrow">{t('This device')}</p>
              <h2 className="console-subtitle">{t('Pending changes')}</h2>
            </div>
            {mine.length > 0 && <span className="chip chip-open">{mine.length}</span>}
          </div>

          {mine.length === 0 ? (
            <div className="empty-state is-small">
              <span className="empty-icon" aria-hidden="true">
                <Icon name="check" size={22} />
              </span>
              <strong>{t('No queued changes.')}</strong>
            </div>
          ) : (
            <ul className="queue-list">
              {mine.slice(0, 6).map((item) => (
                <QueueRow key={item.id} item={item} t={t} current={Boolean(item.actorId && item.actorId === auth.officer?.id)} />
              ))}
            </ul>
          )}
          {mine.length > 6 && (
            <p className="muted small queue-more">
              {t('…and {n} more in the queue.', { n: mine.length - 6 })}
            </p>
          )}
        </section>

        <section className="card block session-card">
          <p className="sheet-label">{t('Signed in')}</p>
          {auth.officer ? (
            <>
              <div className="session-row">
                <div>
                  <strong>{auth.officer.name}</strong>
                  <div className="muted small">
                    {t(role?.label ?? auth.officer.role)} · {auth.officer.scopeLabel}
                  </div>
                </div>
                <span className={`chip ${auth.expired ? 'chip-warn' : 'chip-done'}`}>
                  {auth.expired ? t('session ended') : t('signed in')}
                </span>
              </div>
              <p className="muted small">
                {auth.session
                  ? t('Session valid until {time}.', {
                      time: new Date(auth.session.expiresAt).toLocaleString(),
                    })
                  : ''}{' '}
                {t('12 hours absolute, 30 minutes idle.')}
              </p>
              {/* The 30-minute idle lock is a privacy screen; the 12-hour
                  session is what the server enforces. */}
              {auth.expired && (
                <button className="btn btn-solid btn-inline" onClick={() => navigate('#/login')}>
                  {t('Sign in again')}
                </button>
              )}
            </>
          ) : (
            <button className="btn btn-solid btn-inline" onClick={() => navigate('#/login')}>
              {t('Sign in')}
            </button>
          )}
        </section>
      </div>

      {foreign.length > 0 && (
        <section className="card block sync-conflict-note">
          <strong>{t('Held for another officer')}</strong>
          <p className="muted small">
            {t(
              '{n} record(s) on this device were captured by {officers}. They are not sent under your name.',
              { n: foreign.length, officers: counts?.heldOwners.join(', ') ?? '' },
            )}
          </p>
          <p className="muted small">{t('Sign in as that officer to file them. Nothing has been deleted.')}</p>
        </section>
      )}

      <details className="card block settings-card">
        <summary>
          <span>
            <Icon name="lock" size={17} />
            {t('Connection settings')}
          </span>
          <span className="muted small">{configured ? t('Configured') : t('Not configured')}</span>
        </summary>

        <div className="sync-form">
          <label className="field">
            <span className="field-label">{t('Server URL')}</span>
            <input
              className="input"
              inputMode="url"
              placeholder={DEFAULT_SYNC_URL}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
            <span className="field-hint">
              {t('Sign-in uses a named officer; there is no shared device token to paste.')}
            </span>
          </label>

          <label className="field">
            <span className="field-label">{t('Device id')}</span>
            <input className="input mono" value={config.deviceId} readOnly />
            <span className="field-hint">
              {t(
                'The session is bound to this device. Every accepted change is attributed to the officer who synced it.',
              )}
            </span>
          </label>

          <div className="row-actions">
            <button className="btn btn-ghost btn-inline" disabled={busy !== null} onClick={save}>
              {busy === 'save' ? t('Saving…') : t('Save')}
            </button>
          </div>
        </div>
      </details>

      <details className="card block sync-notes">
        <summary className="console-subtitle">{t('What this does')}</summary>
        <ul className="plain-list">
          <li>
            <strong>{t('Queued, not assumed.')}</strong>{' '}
            {t('A record is captured locally, then queued. The header count is the queue, so it never claims more than it can prove.')}
          </li>
          <li>
            <strong>{t('Hashed end to end.')}</strong>{' '}
            {t('Each change carries a SHA-256 of its content. The server recomputes it and rejects anything that does not match.')}
          </li>
          <li>
            <strong>{t('No last-write-wins.')}</strong>{' '}
            {t('If two devices change the same record, both versions are kept and the disagreement is put in front of a person.')}
          </li>
          <li>
            <strong>{t('Attributed.')}</strong>{' '}
            {t('A village officer’s writes are limited to their own village; another village’s records are neither returned nor accepted.')}
          </li>
          <li>
            <strong>{t('Residency.')}</strong>{' '}
            {t('The reference server runs locally. Production is the same contract against PostgreSQL inside Rwanda — no foreign hosting is required.')}
          </li>
        </ul>
      </details>
    </div>
  );
}

function QueueRow({
  item,
  t,
  current,
}: {
  item: OutboxItem;
  t: (text: string, vars?: Record<string, string | number>) => string;
  current: boolean;
}) {
  const age = ageOf(item.createdAt);
  const ageText =
    age.value === 0
      ? t('just now')
      : age.unit === 'minute'
        ? t('{n} min ago', { n: age.value })
        : age.unit === 'hour'
          ? t('{n} h ago', { n: age.value })
          : t('{n} d ago', { n: age.value });

  return (
    <li className="queue-row">
      <span className="queue-icon" aria-hidden="true">
        <Icon name={item.entity === 'attendance' ? 'calendar' : item.entity === 'person' ? 'user' : 'file'} size={16} />
      </span>
      <span className="queue-copy">
        <strong>{queueLabel(item, t)}</strong>
        <em className="muted small">
          {item.op} · {ageText}
          {item.attempts > 0 ? ` · ${t('{n} attempt(s)', { n: item.attempts })}` : ''}
          {item.lastError ? ` · ${item.lastError}` : ''}
        </em>
      </span>
      <span className={`chip ${current ? 'chip-open' : 'chip-warn'}`}>
        {current || !item.actorId ? t('This session') : t('Held')}
      </span>
    </li>
  );
}

function queueLabel(
  item: OutboxItem,
  t: (text: string, vars?: Record<string, string | number>) => string,
): string {
  const payload = item.payload as Record<string, unknown> | null;
  if (payload && typeof payload === 'object') {
    const name = [payload.firstName, payload.lastName].filter(Boolean).join(' ');
    if (name) return name;
    if (typeof payload.task === 'string') return payload.task;
    if (typeof payload.level === 'string' && item.entity === 'attendance') {
      return `${t('Attendance')} · ${payload.level}`;
    }
  }
  const labels: Record<string, string> = {
    person: t('Person'),
    household: t('Household'),
    attendance: t('Attendance'),
    audit: t('Audit'),
    auditCheck: t('Audit check'),
    resolution: t('Resolution'),
    workOutput: t('Work output'),
  };
  return labels[item.entity] ?? item.entity;
}

function describeFailure(
  outcome: SyncOutcome,
  t: (text: string, vars?: Record<string, string | number>) => string,
): string {
  switch (outcome.reason) {
    case 'not_configured':
      return t('Set the server address first.');
    case 'signed_out':
      return t('Sign in before syncing.');
    case 'offline':
      return t('This device is offline. Changes stay queued.');
    case 'unauthorized':
      return outcome.message ?? t('The session has ended. Sign in again.');
    case 'forbidden':
      return t('This officer may not sync these records. They are out of scope for the role.');
    case 'network':
      return outcome.message ?? t('The server could not be reached.');
    default:
      return outcome.message ?? t('Sync failed.');
  }
}
