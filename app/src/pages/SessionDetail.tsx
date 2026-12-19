import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import { navigate } from '../lib/router';
import { distribution, classOf, LEVEL_META, rank } from '../lib/attestation';
import { AttestationBar } from '../components/AttestationBar';
import { RecordSheet } from '../components/RecordSheet';
import { AbsenceReview } from '../components/AbsenceReview';
import { Icon } from '../components/Icon';
import { Ring, Segmented, StatTile } from '../components/Visuals';
import type { Attendance, Person } from '../db/types';
import { formatDate } from '../lib/date';
import { useT } from '../lib/i18n';
import { can } from '../lib/auth/session';
import { toast } from '../lib/toast';

type CaptureFilter = 'all' | 'pending' | 'recorded' | 'exempt';

/**
 * One session's capture screen.
 *
 * The summary is a distribution, never a bare total (Annex D rule 6). Filters
 * are about the work left, not about ranking people: "not recorded" is a
 * to-do, not an absence judgement, and exempt participants are shown apart.
 */
export function SessionDetail({ sessionId }: { sessionId: string }) {
  const t = useT();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<CaptureFilter>('all');
  const [selected, setSelected] = useState<Person | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);

  const data = useLiveQuery(async () => {
    const session = await db.sessions.get(sessionId);
    if (!session) return null;
    const persons = await db.persons.where('villageId').equals(session.villageId).toArray();
    const records = await db.attendance.where('sessionId').equals(sessionId).toArray();
    const workOutputs = await db.workOutputs.where('sessionId').equals(sessionId).toArray();
    const village = await db.villages.get(session.villageId);
    return {
      session,
      persons: persons.filter((p) => p.status !== 'archived'),
      records,
      workOutputs,
      village,
    };
  }, [sessionId]);

  const byPerson = useMemo(() => {
    const m = new Map<string, Attendance>();
    data?.records.forEach((r) => m.set(r.personId, r));
    return m;
  }, [data]);

  if (data === undefined) return <p className="muted pad">{t('Loading…')}</p>;
  if (data === null) return <p className="muted pad">{t('Session not found.')}</p>;

  const { session, persons, records, workOutputs, village } = data;
  // Exempt participants are never counted as absent (proposal §13). They are
  // excluded from the denominator, but if they turn up voluntarily we say so
  // rather than silently inflating the eligible count.
  const isExempt = (p: Person) => Boolean(p.exemption && p.exemption !== 'none');
  const eligible = persons.filter((p) => !isExempt(p));
  const exemptIds = new Set(persons.filter(isExempt).map((p) => p.id));
  const recordedEligible = records.filter((r) => !exemptIds.has(r.personId));
  const voluntary = records.filter((r) => exemptIds.has(r.personId));
  const counts = distribution(records.map((r) => ({ level: classOf(r) })));
  const attested = records.filter((r) => rank(classOf(r)) >= rank('A2')).length;
  const coverage = records.length > 0 ? attested / records.length : 0;
  const recordedRatio =
    eligible.length > 0 ? Math.min(1, recordedEligible.length / eligible.length) : 0;

  /** Distinct A1 confirmers, so "A1 ×2" is shown only when it is true. */
  const peerCount = (rec: Attendance) =>
    new Set(
      (rec.evidence ?? [])
        .filter((e) => e.level === 'A1')
        .map((e) => e.actorId),
    ).size;

  const q = query.trim().toLowerCase();
  const filtered = persons
    .filter((p) => {
      const rec = byPerson.get(p.id);
      const exempt = isExempt(p);
      if (filter === 'exempt' && !exempt) return false;
      if (filter === 'recorded' && !rec) return false;
      if (filter === 'pending' && (rec || exempt)) return false;
      if (!q) return true;
      return `${p.firstName} ${p.lastName} ${p.householdId} ${p.nationalId ?? ''}`
        .toLowerCase()
        .includes(q);
    })
    .sort((a, b) => {
      const aRecorded = byPerson.has(a.id) ? 1 : 0;
      const bRecorded = byPerson.has(b.id) ? 1 : 0;
      return aRecorded - bRecorded || a.lastName.localeCompare(b.lastName);
    });

  const openFirst = () => {
    if (filtered.length > 0) setSelected(filtered[0]);
  };

  async function closeSession() {
    await db.sessions.update(sessionId, { status: 'closed' });
    setConfirmClose(false);
    toast(t('Session closed. Absence review is now available.'), 'info');
  }

  return (
    <div className="pad detail">
      <button className="btn btn-plain back" onClick={() => navigate('#/')}>
        ← {t('Sessions')}
      </button>

      <div className="page-head detail-head">
        <div>
          <h1>{village?.name ?? t('Village')}</h1>
          <p className="muted small">
            {formatDate(session.date)} · {session.startTime}–{session.endTime}
          </p>
        </div>
        <div className="detail-head-actions">
          <span className={`chip ${session.status === 'closed' ? 'chip-done' : 'chip-open'}`}>
            {t(session.status)}
          </span>
          {can('attendance.capture') &&
            session.status !== 'closed' &&
            (confirmClose ? (
              <>
                <button className="btn btn-danger btn-compact" onClick={() => void closeSession()}>
                  {t('Confirm close')}
                </button>
                <button className="btn btn-plain btn-compact" onClick={() => setConfirmClose(false)}>
                  {t('Cancel')}
                </button>
              </>
            ) : (
              <button className="btn btn-ghost btn-compact" onClick={() => setConfirmClose(true)}>
                {t('Close session')}
              </button>
            ))}
        </div>
      </div>

      <section className="card block capture-summary">
        <div className="capture-summary-main">
          <Ring
            value={recordedRatio}
            size={112}
            stroke={11}
            caption={t('recorded')}
            label={t('Eligible participants recorded')}
            tone="green"
          />
          <div className="capture-summary-copy">
            <div className="capture-numbers">
              <div>
                <strong>{recordedEligible.length}</strong>
                <span className="muted small"> / {eligible.length} {t('recorded')}</span>
              </div>
              <span className="muted small">
                {t('{n} eligible participants not yet recorded', {
                  n: Math.max(0, eligible.length - recordedEligible.length),
                })}
              </span>
              {voluntary.length > 0 && (
                <span className="muted small block-note">
                  {t('+{n} exempt attended voluntarily', { n: voluntary.length })}
                </span>
              )}
            </div>
            <div className="capture-tiles">
              <StatTile
                label={t('Verified coverage')}
                value={`${Math.round(coverage * 100)}%`}
                note={t('A2 or above')}
                tone={coverage >= 0.9 ? 'good' : coverage >= 0.5 ? 'neutral' : 'warn'}
              />
              <StatTile
                label={t('Evidence gaps')}
                value={records.length - attested}
                note={t('A0, A1 or none')}
                tone={records.length - attested === 0 ? 'good' : 'warn'}
              />
              <StatTile
                label={t('Work outputs')}
                value={workOutputs.length}
                note={t('A3 records')}
                tone="neutral"
              />
            </div>
          </div>
        </div>

        <AttestationBar counts={counts} total={records.length} />
      </section>

      <section className="card block capture-tools">
        <div className="capture-tools-top">
          <div>
            <h2 className="console-subtitle">{t('Participants')}</h2>
            <p className="muted small">
              {t('Search, then press Enter to open the first match.')}
            </p>
          </div>
          <Segmented
            label={t('Filter participants')}
            value={filter}
            onChange={(next) => setFilter(next)}
            options={[
              { value: 'all', label: t('All'), count: persons.length },
              {
                value: 'pending',
                label: t('Not recorded'),
                count: eligible.length - recordedEligible.length,
              },
              { value: 'recorded', label: t('Recorded'), count: records.length },
              {
                value: 'exempt',
                label: t('Exempt'),
                count: persons.length - eligible.length,
              },
            ]}
          />
        </div>

        <label className="search-field">
          <Icon name="search" size={18} />
          <input
            type="search"
            placeholder={t('Search name, household or national ID')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                openFirst();
              }
            }}
            aria-label={t('Search participants')}
          />
          {query && (
            <button
              type="button"
              className="search-clear"
              aria-label={t('Clear search')}
              onClick={() => setQuery('')}
            >
              <Icon name="x" size={15} />
            </button>
          )}
        </label>
      </section>

      {filtered.length === 0 ? (
        <div className="empty-state">
          <span className="empty-icon" aria-hidden="true">
            <Icon name="users" size={24} />
          </span>
          <strong>{t('No one matches this filter.')}</strong>
          <button
            className="btn btn-plain small"
            onClick={() => {
              setFilter('all');
              setQuery('');
            }}
          >
            {t('Clear filters')}
          </button>
        </div>
      ) : persons.length === 0 && session ? (
        <div className="demo-data">
          <div className="dash-card-head">
            <div>
              <p className="dash-eyebrow">{t('Sample data')}</p>
              <h2 className="console-subtitle">{t('Example participants (demo)')}</h2>
            </div>
            <span className="muted small">{t('Real participants appear after roster import.')}</span>
          </div>
          <ul className="list participants">
            {[
              { id: 'demo_p_1', firstName: 'Claudine', lastName: 'Ingabire', sex: 'F', householdId: 'hh_demo_1', nationalId: '1198470012345678', msisdn: '0788100203', disability: 'no', exemption: 'none', status: 'active' },
              { id: 'demo_p_2', firstName: 'Jean', lastName: 'Ingabire', sex: 'M', householdId: 'hh_demo_1', nationalId: '1198070056781234', msisdn: '0788100204', disability: 'no', exemption: 'none', status: 'active' },
              { id: 'demo_p_3', firstName: 'Emmanuel', lastName: 'Nsengimana', sex: 'M', householdId: 'hh_demo_2', nationalId: undefined, msisdn: '0788100205', disability: 'no', exemption: 'age', status: 'active' },
              { id: 'demo_p_4', firstName: 'Alice', lastName: 'Uwimana', sex: 'F', householdId: 'hh_demo_3', nationalId: '1199070012345678', msisdn: '0788100206', disability: 'no', exemption: 'none', status: 'active' },
            ].map((p) => (
              <li key={p.id}>
                <button
                  className={`card person capture-row`}
                  onClick={() => setSelected(null)}
                  disabled
                >
                  <span className="person-avatar" aria-hidden="true">
                    {(p.firstName[0] ?? '') + (p.lastName[0] ?? '')}
                  </span>
                  <div className="row-main">
                    <span className="name">
                      {p.lastName} {p.firstName}
                    </span>
                    <span className="muted small">
                      {p.householdId.replace('hh_', 'HH ')}
                      {!p.nationalId && ` · ${t('no national ID')}`}
                      {!p.msisdn && ` · ${t('no phone')}`}
                    </span>
                  </div>
                  <div className="row-side">
                    <span className="capture-add">
                      <Icon name="plus" size={15} />
                      {t('Record')}
                    </span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <ul className="list participants">
          {filtered.map((p) => {
            const rec = byPerson.get(p.id);
            const exempt = isExempt(p);
            const exemptionLabel =
              p.exemption === 'age'
                ? t('Age')
                : p.exemption === 'disability'
                  ? t('Disability')
                  : p.exemption === 'duty'
                    ? t('Duty')
                    : p.exemption === 'other'
                      ? t('Other')
                      : p.exemption;
            const level = rec ? classOf(rec) : null;
            return (
              <li key={p.id}>
                <button
                  className={`card person capture-row ${rec ? 'is-recorded' : ''}`}
                  onClick={() => setSelected(p)}
                >
                  <span className={`person-avatar ${rec ? 'is-done' : ''}`} aria-hidden="true">
                    {(p.firstName[0] ?? '') + (p.lastName[0] ?? '')}
                  </span>
                  <div className="row-main">
                    <span className="name">
                      {p.lastName} {p.firstName}
                    </span>
                    <span className="muted small">
                      {p.householdId.replace('hh_', 'HH ')}
                      {!p.nationalId && ` · ${t('no national ID')}`}
                      {!p.msisdn && ` · ${t('no phone')}`}
                    </span>
                  </div>
                  <div className="row-side">
                    {exempt && <span className="chip chip-warn">{t(exemptionLabel ?? '')}</span>}
                    {level ? (
                      <span className={`pill tone-${LEVEL_META[level].tone}`}>
                        {LEVEL_META[level].short}
                        {level === 'A1' && peerCount(rec!) >= 2 && <em> ×2</em>}
                        {rec?.assisted && <em> {t('assisted')}</em>}
                      </span>
                    ) : (
                      <span className="capture-add">
                        <Icon name="plus" size={15} />
                        {t('Record')}
                      </span>
                    )}
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {session.status === 'closed' && (
        <AbsenceReview
          session={session}
          persons={persons}
          recordedIds={new Set(records.map((record) => record.personId))}
          villageId={session.villageId}
          villageLabel={
            village
              ? `${village.name} · ${village.cell} · ${village.sector} · ${village.district}`
              : session.villageId
          }
        />
      )}

      <div className="section-head outputs-head">
        <h2 className="section-title">{t('Work outputs (A3)')}</h2>
        <span className="chip chip-done">{workOutputs.length}</span>
      </div>
      <p className="muted small section-note">
        {t('Measured output recorded at this session, linked to the participant who produced it.')}
      </p>

      {workOutputs.length === 0 ? (
        <div className="empty-state is-small">
          <span className="empty-icon" aria-hidden="true">
            <Icon name="activity" size={22} />
          </span>
          <strong>{t('No work output recorded for this session.')}</strong>
        </div>
      ) : (
        <ul className="list">
          {workOutputs.map((o) => {
            const owner = persons.find((p) => p.id === o.personId);
            return (
              <li key={o.id}>
                <div className="card audit-row output-row">
                  <span className="row-icon" aria-hidden="true">
                    <Icon name="activity" />
                  </span>
                  <div className="row-main">
                    <span className="date">{o.task}</span>
                    <span className="muted small">
                      {o.site}
                      {owner ? ` · ${owner.firstName} ${owner.lastName}` : ''}
                    </span>
                    {o.note && <span className="muted small">{o.note}</span>}
                  </div>
                  <div className="row-side">
                    <span className="pill tone-good">
                      {o.quantity} {o.unit}
                    </span>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {selected && (
        <RecordSheet
          person={selected}
          session={session}
          existing={byPerson.get(selected.id)}
          roster={persons}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}
