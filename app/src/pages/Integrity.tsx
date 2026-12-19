import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import { navigate } from '../lib/router';
import { coverage, classOf, distribution } from '../lib/attestation';
import { startAudit, villageIntegrity, ACCURACY_THRESHOLD } from '../lib/audit';
import { can, currentOfficer } from '../lib/auth/session';
import { findDuplicates, dismissDuplicates, mergePersons, type DuplicateGroup } from '../lib/duplicates';
import { resolveConflict, acknowledgeRejection, syncNow } from '../lib/sync/engine';
import { AttestationBar } from '../components/AttestationBar';
import { Icon } from '../components/Icon';
import { Ring, Sparkbars, StatTile } from '../components/Visuals';
import { useT } from '../lib/i18n';
import type { Person, SyncConflict } from '../db/types';
import { formatDate } from '../lib/date';

type IntegrityTab = 'overview' | 'audits' | 'identity' | 'sync';

const TABS: { id: IntegrityTab; label: string; icon: 'shield' | 'activity' | 'users' | 'sync' }[] = [
  { id: 'overview', label: 'Overview', icon: 'shield' },
  { id: 'audits', label: 'Spot audits', icon: 'activity' },
  { id: 'identity', label: 'Identity', icon: 'users' },
  { id: 'sync', label: 'Sync conflicts', icon: 'sync' },
];

/**
 * Integrity is read as evidence, not as a verdict.
 *
 * Coverage asks how records were attested; accuracy asks whether an audit
 * found them true. They are shown side by side because either one alone can
 * flatter a village. The tab split keeps the page usable on a phone without
 * hiding the queue behind a menu.
 */
export function Integrity() {
  const t = useT();
  const [tab, setTab] = useState<IntegrityTab>('overview');
  const [reviewing, setReviewing] = useState<DuplicateGroup | null>(null);

  const data = useLiveQuery(async () => {
    const officer = currentOfficer();
    const sessions = (await db.sessions.toArray()).sort((a, b) =>
      b.date.localeCompare(a.date),
    );
    const attendance = await db.attendance.toArray();
    const audits = await db.audits.toArray();
    const persons = await db.persons.toArray();
    const resolutions = await db.resolutions.toArray();
    const syncConflicts = await db.syncConflicts.toArray();
    const villageId =
      officer?.villages?.[0] ?? sessions[0]?.villageId ?? attendance[0]?.villageId;
    const village = villageId ? await db.villages.get(villageId) : undefined;
    if (!village) return null;
    return { village, sessions, attendance, audits, persons, resolutions, syncConflicts };
  }, []);

  if (!data) return <p className="muted pad">{t('Loading…')}</p>;

  const { village, sessions, attendance, audits, persons, resolutions, syncConflicts } = data;

  const villageRecords = attendance.filter((a) =>
    sessions.some((s) => s.id === a.sessionId),
  );
  const counts = distribution(villageRecords.map((r) => ({ level: classOf(r) })));
  const cov = coverage(villageRecords.map((r) => ({ level: classOf(r) })));
  const integrity = villageIntegrity(audits, village.id);
  const groups = findDuplicates(
    persons,
    new Set(resolutions.map((r) => r.key)),
  );

  const closed = audits
    .filter((a) => a.status === 'closed' && typeof a.accuracy === 'number')
    .sort((a, b) => (a.closedAt ?? '').localeCompare(b.closedAt ?? ''))
    .slice(-7);
  const trendValues = closed.map((a) => Math.round((a.accuracy ?? 0) * 100));
  const trendLabels = closed.map((a) => (a.closedAt ? formatDate(a.closedAt.slice(0, 10)) : ''));

  const recordsFor = (sessionId: string) => attendance.filter((a) => a.sessionId === sessionId);
  const auditsFor = (sessionId: string) =>
    audits.filter((a) => a.sessionId === sessionId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const mayAudit = can('audit.run');
  const mayResolve = can('identity.resolve');

  async function beginAudit(sessionId: string) {
    const session = sessions.find((s) => s.id === sessionId);
    if (!session) return;
    const id = await startAudit(session, recordsFor(sessionId));
    if (id) navigate(`#/audit/${id}`);
  }

  const countsByTab: Record<IntegrityTab, number | undefined> = {
    overview: undefined,
    audits: audits.filter((a) => a.status === 'open').length,
    identity: groups.length,
    sync: syncConflicts.length,
  };

  function onTabKey(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const next = event.key === 'ArrowRight' ? (index + 1) % TABS.length : (index - 1 + TABS.length) % TABS.length;
    setTab(TABS[next].id);
    document.getElementById(`integrity-tab-${TABS[next].id}`)?.focus();
  }

  return (
    <div className="pad">
      <button className="btn btn-plain back" onClick={() => navigate('#/')}>
        ← {t('Sessions')}
      </button>

      <div className="page-head">
        <h1>{t('Integrity')}</h1>
        <p className="muted small">{t('How well the records hold up when someone checks them.')}</p>
      </div>

      <div className="tabs" role="tablist" aria-label={t('Integrity sections')}>
        {TABS.map((entry, index) => (
          <button
            key={entry.id}
            id={`integrity-tab-${entry.id}`}
            type="button"
            role="tab"
            aria-selected={tab === entry.id}
            aria-controls={`integrity-panel-${entry.id}`}
            tabIndex={tab === entry.id ? 0 : -1}
            className="tab"
            onClick={() => setTab(entry.id)}
            onKeyDown={(event) => onTabKey(event, index)}
          >
            <Icon name={entry.icon} size={17} />
            <span>{t(entry.label)}</span>
            {countsByTab[entry.id] !== undefined && countsByTab[entry.id]! > 0 && (
              <span className="tab-count">{countsByTab[entry.id]}</span>
            )}
          </button>
        ))}
      </div>

      <section
        id="integrity-panel-overview"
        role="tabpanel"
        aria-labelledby="integrity-tab-overview"
        hidden={tab !== 'overview'}
      >
        <section className={`card block integrity-hero ${integrity.flagged ? 'is-flagged' : ''}`}>
          <div className="integrity-score">
            <Ring value={cov} size={104} stroke={10} caption={t('A2+')} label={t('Verified coverage')} tone="gold" />
            <div className="integrity-score-copy">
              <p className="dash-eyebrow">{t('Verified coverage')}</p>
              <h2>{t('{n}% attested at A2 or above', { n: Math.round(cov * 100) })}</h2>
              <p className="muted small">
                {t(
                  'Coverage asks how a record was attested. Accuracy asks whether an audit found it true. Neither replaces the other.',
                )}
              </p>
            </div>
          </div>

          <div className="integrity-metrics">
            <StatTile
              label={t('Audits completed')}
              value={integrity.completed}
              note={t('Closed A4 checks')}
              tone="neutral"
            />
            <StatTile
              label={t('Last audited accuracy')}
              value={
                integrity.lastAccuracy === undefined
                  ? '—'
                  : `${Math.round(integrity.lastAccuracy * 100)}%`
              }
              note={
                integrity.lastAccuracy !== undefined &&
                integrity.lastAccuracy < ACCURACY_THRESHOLD
                  ? t('Below threshold')
                  : t('Threshold {n}%', { n: Math.round(ACCURACY_THRESHOLD * 100) })
              }
              tone={
                integrity.lastAccuracy === undefined
                  ? 'neutral'
                  : integrity.lastAccuracy < ACCURACY_THRESHOLD
                    ? 'warn'
                    : 'good'
              }
            />
            <StatTile
              label={t('Identity queue')}
              value={groups.length}
              note={groups.length === 0 ? t('Nothing unresolved') : t('Never auto-merged')}
              tone={groups.length === 0 ? 'good' : 'warn'}
            />
            <StatTile
              label={t('Sync conflicts')}
              value={syncConflicts.length}
              note={syncConflicts.length === 0 ? t('All filed') : t('Needs a person')}
              tone={syncConflicts.length === 0 ? 'good' : 'warn'}
            />
          </div>

          {closed.length > 1 && (
            <div className="audit-trend">
              <div className="trend-head">
                <span className="muted small">{t('Audit accuracy trend')}</span>
                <span className="muted small">{t('Threshold {n}%', { n: Math.round(ACCURACY_THRESHOLD * 100) })}</span>
              </div>
              <Sparkbars
                values={trendValues}
                labels={trendLabels}
                tone="gold"
                ariaLabel={t('Accuracy across the last {n} closed audits', { n: closed.length })}
              />
            </div>
          )}

          {integrity.flagged ? (
            <p className="flag-banner">
              <strong>{t('Village flagged.')}</strong>{' '}
              {t('Audited accuracy fell below {n}% in {streak} consecutive audits.', {
                n: Math.round(ACCURACY_THRESHOLD * 100),
                streak: integrity.failureStreak,
              })}{' '}
              {t('Totals from this village should be read with that in mind.')}
            </p>
          ) : (
            <p className="muted small hero-note">
              {t('Flagging triggers at two consecutive audits below {n}% accuracy.', {
                n: Math.round(ACCURACY_THRESHOLD * 100),
              })}
            </p>
          )}
        </section>

        <section className="card block">
          <h2 className="console-subtitle">{t('Evidence distribution')}</h2>
          <AttestationBar counts={counts} total={villageRecords.length} />
          <p className="muted small section-note">
            {t(
              'The weakest piece of evidence sets the displayed class (Annex D rule 1). A record is never shown above what its evidence proves.',
            )}
          </p>
        </section>

        <div className="integrity-jumps">
          <button className="integrity-jump" onClick={() => setTab('audits')}>
            <Icon name="activity" size={19} />
            <span>
              <strong>{t('Run or resume a spot audit')}</strong>
              <em>{t('A4 verifies a random, reproducible sample.')}</em>
            </span>
            <Icon name="arrow-right" size={16} />
          </button>
          <button className="integrity-jump" onClick={() => setTab('identity')}>
            <Icon name="users" size={19} />
            <span>
              <strong>{t('Review possible duplicates')}</strong>
              <em>{t('A merge is a logged governance act, never automatic.')}</em>
            </span>
            <Icon name="arrow-right" size={16} />
          </button>
        </div>
      </section>

      <section
        id="integrity-panel-audits"
        role="tabpanel"
        aria-labelledby="integrity-tab-audits"
        hidden={tab !== 'audits'}
      >
        <h2 className="section-title">{t('Spot audits')}</h2>
        <p className="muted small section-note">
          {t(
            'Audits verify a random, reproducible sample of recorded attendance. Coverage and accuracy answer different questions: coverage asks how records were attested, accuracy asks whether they were true.',
          )}
        </p>

        {!mayAudit && (
          <p className="notice">
            {t(
              'Spot audits are performed by sector and district officers (Annex B). You can read the results here but cannot start one.',
            )}
          </p>
        )}

        <ul className="list">
          {sessions.map((s) => {
            const records = recordsFor(s.id);
            const list = auditsFor(s.id);
            const open = list.find((a) => a.status === 'open');
            const closedAudit = list.find((a) => a.status === 'closed');
            return (
              <li key={s.id}>
                <div className="card audit-row">
                  <div className="row-main">
                    <span className="date">{formatDate(s.date)}</span>
                    <span className="muted small">
                      {t('{n} recorded', { n: records.length })}
                    </span>
                  </div>
                  <div className="row-side">
                    {open && <span className="chip chip-open">{t('in progress')}</span>}
                    {!open && closedAudit && (
                      <span
                        className={`pill ${
                          (closedAudit.accuracy ?? 0) >= ACCURACY_THRESHOLD
                            ? 'tone-good'
                            : 'tone-none'
                        }`}
                      >
                        {Math.round((closedAudit.accuracy ?? 0) * 100)}%
                      </span>
                    )}
                    {!open && records.length > 0 && mayAudit && (
                      <button className="btn btn-solid btn-inline" onClick={() => beginAudit(s.id)}>
                        {closedAudit ? t('Audit again') : t('Start audit')}
                      </button>
                    )}
                    {open && mayAudit && (
                      <button
                        className="btn btn-ghost btn-inline"
                        onClick={() => navigate(`#/audit/${open.id}`)}
                      >
                        {t('Resume')}
                      </button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <section
        id="integrity-panel-identity"
        role="tabpanel"
        aria-labelledby="integrity-tab-identity"
        hidden={tab !== 'identity'}
      >
        <h2 className="section-title">{t('Identity conflicts')}</h2>
        <p className="muted small section-note">
          {t(
            'Records that may describe the same person. Nothing merges automatically — a merge is a governance act, and it is logged.',
          )}
        </p>

        {!mayResolve && (
          <p className="notice">
            {t(
              'Identity conflicts are resolved at sector level. This account can see the queue but not merge or dismiss it.',
            )}
          </p>
        )}

        {groups.length === 0 ? (
          <div className="empty-state is-small">
            <span className="empty-icon" aria-hidden="true">
              <Icon name="check" size={22} />
            </span>
            <strong>{t('No unresolved conflicts.')}</strong>
          </div>
        ) : (
          <ul className="list">
            {groups.map((g) => (
              <li key={g.key}>
                <div className="card audit-row">
                  <span className="row-icon" aria-hidden="true">
                    <Icon name="users" />
                  </span>
                  <div className="row-main">
                    <span className="date">{g.label}</span>
                    <span className="muted small">
                      {t('{n} records', { n: g.personIds.length })} ·{' '}
                      {g.reason === 'national_id'
                        ? t('same national ID')
                        : t('same name and household')}
                    </span>
                  </div>
                  <div className="row-side">
                    {mayResolve ? (
                      <button className="btn btn-ghost btn-inline" onClick={() => setReviewing(g)}>
                        {t('Review')}
                      </button>
                    ) : (
                      <span className="muted small">{t('read-only')}</span>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section
        id="integrity-panel-sync"
        role="tabpanel"
        aria-labelledby="integrity-tab-sync"
        hidden={tab !== 'sync'}
      >
        <h2 className="section-title">{t('Sync conflicts')}</h2>
        <p className="muted small section-note">
          {t(
            'Two devices changed the same record. Nothing is overwritten automatically — choose the version that is true. The choice is re-sent to the server on the next sync.',
          )}
        </p>

        {syncConflicts.length === 0 ? (
          <div className="empty-state is-small">
            <span className="empty-icon" aria-hidden="true">
              <Icon name="check" size={22} />
            </span>
            <strong>{t('No conflicts on this device.')}</strong>
            <button className="btn btn-plain small" onClick={() => navigate('#/sync')}>
              {t('Open sync')}
            </button>
          </div>
        ) : (
          <ul className="list">
            {syncConflicts.map((c) => (
              <li key={c.id}>
                <SyncConflictCard conflict={c} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {reviewing && (
        <MergeSheet
          group={reviewing}
          villageId={village.id}
          persons={persons.filter((p) => reviewing.personIds.includes(p.id))}
          onClose={() => setReviewing(null)}
        />
      )}
    </div>
  );
}

function MergeSheet({
  group,
  villageId,
  persons,
  onClose,
}: {
  group: DuplicateGroup;
  villageId: string;
  persons: Person[];
  onClose: () => void;
}) {
  const t = useT();
  const [keepId, setKeepId] = useState(persons[0]?.id ?? '');
  const [busy, setBusy] = useState(false);

  async function merge() {
    setBusy(true);
    await mergePersons(
      keepId,
      group.personIds.filter((id) => id !== keepId),
      group.key,
    );
    setBusy(false);
    onClose();
  }

  async function dismiss() {
    setBusy(true);
    await dismissDuplicates(group.key, villageId);
    setBusy(false);
    onClose();
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grip" />
        <h2 className="sheet-title">{t('Same person?')}</h2>
        <p className="muted small">{group.label}</p>

        <div className="merge-list">
          {persons.map((p) => (
            <label key={p.id} className={`merge-card ${keepId === p.id ? 'is-kept' : ''}`}>
              <input
                type="radio"
                name="keep"
                checked={keepId === p.id}
                onChange={() => setKeepId(p.id)}
              />
              <span>
                <strong>
                  {p.firstName} {p.lastName}
                </strong>
                <em>
                  {p.householdId.replace(/^hh_/, 'HH ')}
                  {p.nationalId ? ` · ${p.nationalId}` : ` · ${t('no national ID')}`}
                  {p.birthYear ? ` · b. ${p.birthYear}` : ''}
                </em>
              </span>
            </label>
          ))}
        </div>

        <p className="muted small">
          {t(
            'Keep the selected record; the others are archived. Missing fields are copied across. Past attendance stays attached to the record it was captured under.',
          )}
        </p>

        <div className="row-actions">
          <button className="btn btn-plain" disabled={busy} onClick={dismiss}>
            {t('Not duplicates')}
          </button>
          <button className="btn btn-solid btn-inline" disabled={busy} onClick={merge}>
            {t('Merge {n}', { n: persons.length - 1 })}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Sync conflicts
 * ------------------------------------------------------------------ */

function SyncConflictCard({ conflict }: { conflict: SyncConflict }) {
  const t = useT();
  const [busy, setBusy] = useState(false);

  async function choose(choice: 'local' | 'remote') {
    setBusy(true);
    await resolveConflict(conflict.id, choice);
    if (choice === 'local') await syncNow();
    setBusy(false);
  }

  async function acknowledge() {
    setBusy(true);
    await acknowledgeRejection(conflict.id);
    setBusy(false);
  }

  // A refusal is not a disagreement: there is no server version to keep, and
  // re-sending the same write would be refused again.
  if (conflict.reason === 'rejected') {
    return (
      <div className="card sync-conflict">
        <div className="row-main">
          <span className="date">{recordLabel(conflict, t)}</span>
          <span className="muted small">{describeConflict(conflict, t)}</span>
        </div>

        <div className="version-grid">
          <div className="version-box">
            <span className="sheet-label">{t('This device')}</span>
            <p className="small">{summarizePayload(conflict.localPayload, t)}</p>
          </div>
          <div className="version-box">
            <span className="sheet-label">{t('Server')}</span>
            <p className="small">{t('Refused — nothing was filed.')}</p>
          </div>
        </div>

        <p className="muted small">
          {t('The record stays on this device and is marked as unfiled; it is not counted as synced.')}
        </p>

        <div className="row-actions">
          <button className="btn btn-plain" disabled={busy} onClick={acknowledge}>
            {busy ? t('Acknowledging…') : t('Acknowledge')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="card sync-conflict">
      <div className="row-main">
        <span className="date">{recordLabel(conflict, t)}</span>
        <span className="muted small">{describeConflict(conflict, t)}</span>
      </div>

      <div className="version-grid">
        <div className="version-box">
          <span className="sheet-label">{t('This device')}</span>
          <p className="small">{summarizePayload(conflict.localPayload, t)}</p>
        </div>
        <div className="version-box">
          <span className="sheet-label">{t('Server')}</span>
          <p className="small">{summarizePayload(conflict.remotePayload, t)}</p>
        </div>
      </div>

      <div className="row-actions">
        <button className="btn btn-plain" disabled={busy} onClick={() => choose('remote')}>
          {t('Keep server')}
        </button>
        <button className="btn btn-solid btn-inline" disabled={busy} onClick={() => choose('local')}>
          {t('Keep this device')}
        </button>
      </div>
    </div>
  );
}

function recordLabel(
  conflict: SyncConflict,
  t: (text: string, vars?: Record<string, string | number>) => string,
): string {
  const payload = (conflict.localPayload ?? conflict.remotePayload) as Record<string, unknown> | null;
  const labels: Record<string, string> = {
    person: t('Person'),
    household: t('Household'),
    attendance: t('Attendance'),
    audit: t('Audit'),
    auditCheck: t('Audit check'),
    resolution: t('Resolution'),
  };
  const label = labels[conflict.entity] ?? conflict.entity;

  if (payload && typeof payload === 'object') {
    const name = [payload.firstName, payload.lastName].filter(Boolean).join(' ');
    if (name) return name;

    if (conflict.entity === 'attendance' && payload.sessionId) {
      const day = String(payload.sessionId).replace(/^ses_/, '').replace(/_/g, '-');
      return `${label} · ${day}`;
    }
  }

  return `${label} ${conflict.entityId}`;
}

const REJECTION_TEXT: Record<string, string> = {
  hash_mismatch: 'The payload and its hash disagree, so the server treated it as tampering.',
  out_of_scope: 'The record belongs to a village this officer is not responsible for.',
  forbidden: 'This role is not permitted to make this kind of change.',
  identity_attribute_locked: 'National ID changes are made by NIDA, never by an officer.',
  forged_evidence: 'The evidence was attributed to a different officer than the one signing in.',
  attestation_separation:
    'Official attestation must come from a different officer than the one who captured it (Annex D rule 2).',
  unknown_entity: 'The server does not accept records of this type.',
  unknown_op: 'The server does not accept this operation.',
  unknown_attestation_level: 'The attestation level is not one the server recognises.',
};

function rejectionAdvice(
  detail: string | undefined,
  t: (text: string, vars?: Record<string, string | number>) => string,
): string {
  if (!detail) return t('The server refused this change without a reason it exposes.');
  if (detail.startsWith('unknown_attestation_level:')) {
    return t('The attestation level {level} is not one the server recognises.', {
      level: detail.split(':')[1] ?? '',
    });
  }
  const known = REJECTION_TEXT[detail];
  return known
    ? t(known)
    : t('The server refused this change ({detail}).', { detail });
}

function describeConflict(
  conflict: SyncConflict,
  t: (text: string, vars?: Record<string, string | number>) => string,
): string {
  if (conflict.reason === 'local_pending') {
    return t('This device has an unsent edit for a record the server also changed.');
  }
  if (conflict.reason === 'rejected') {
    return rejectionAdvice(
      typeof conflict.detail === 'string' ? conflict.detail : undefined,
      t,
    );
  }
  return t('This edit was made against an older version of the record.');
}

/** Keys that are noise in a human comparison: they identify, not describe. */
const NOISE_KEYS = new Set([
  'id',
  'sessionId',
  'personId',
  'villageId',
  'householdId',
  'hash',
  'syncState',
]);

function summarizePayload(
  payload: unknown,
  t: (text: string, vars?: Record<string, string | number>) => string,
): string {
  if (payload == null) return t('No record — it was deleted.');
  if (typeof payload !== 'object') return String(payload);

  const entries = Object.entries(payload as Record<string, unknown>).filter(
    ([key, value]) =>
      !NOISE_KEYS.has(key) && value !== undefined && value !== null && typeof value !== 'object',
  );
  if (entries.length === 0) return t('No comparable fields.');

  return entries
    .slice(0, 6)
    .map(([key, value]) => `${key}: ${String(value)}`)
    .join(' · ');
}
