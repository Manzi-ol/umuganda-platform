import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, newId } from '../db/db';
import { villageById } from '../db/geography';
import { navigate } from '../lib/router';
import { formatDate } from '../lib/date';
import { coverage, classOf, distribution, rank } from '../lib/attestation';
import { can, currentOfficer } from '../lib/auth/session';
import { useT } from '../lib/i18n';
import { toast } from '../lib/toast';
import { Icon } from '../components/Icon';
import { VillagePicker } from '../components/VillagePicker';
import { Meter, Ring, Segmented, Sparkbars } from '../components/Visuals';

type SessionFilter = 'all' | 'open' | 'closed';

/** Last Saturday of a month. Umuganda is held on that day, every month. */
function lastSaturday(year: number, month: number): string {
  const last = new Date(Date.UTC(year, month + 1, 0));
  const offset = (last.getUTCDay() + 1) % 7;
  last.setUTCDate(last.getUTCDate() - offset);
  return last.toISOString().slice(0, 10);
}

function nextUmugandaDate(): string {
  const today = new Date();
  const todayIso = today.toISOString().slice(0, 10);
  const current = lastSaturday(today.getUTCFullYear(), today.getUTCMonth());
  if (current >= todayIso) return current;
  return lastSaturday(today.getUTCFullYear(), today.getUTCMonth() + 1);
}

/**
 * The village dashboard.
 *
 * It answers one question before anything else: is this village ready for the
 * next Umuganda? Readiness is assembled from local facts only — roster gaps,
 * unattested records, the queue — never from a score or a ranking. Nothing on
 * this screen fines, shames or auto-acts on a villager.
 */
export function Sessions() {
  const t = useT();
  const [filter, setFilter] = useState<SessionFilter>('all');
  const [query, setQuery] = useState('');
  const [planOpen, setPlanOpen] = useState(false);
  const [planVillage, setPlanVillage] = useState(
    () => currentOfficer()?.villages?.[0] ?? '',
  );
  const [planDate, setPlanDate] = useState(nextUmugandaDate);
  const [planStart, setPlanStart] = useState('08:00');
  const [planEnd, setPlanEnd] = useState('11:00');
  const [planBusy, setPlanBusy] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const officer = currentOfficer();
  const firstName = officer?.name.trim().split(/\s+/)[0] ?? '';

  const data = useLiveQuery(async () => {
    const sessions = await db.sessions.orderBy('date').reverse().toArray();
    const villages = await db.villages.toArray();
    const attendance = await db.attendance.toArray();
    const active = (await db.persons.toArray()).filter((p) => p.status !== 'archived');
    const [pending, conflicts, openAudits] = await Promise.all([
      db.outbox.count(),
      db.syncConflicts.count(),
      db.audits.where('status').equals('open').count(),
    ]);

    const bySession = new Map<string, typeof attendance>();
    for (const record of attendance) {
      const list = bySession.get(record.sessionId);
      if (list) list.push(record);
      else bySession.set(record.sessionId, [record]);
    }

    const stats = new Map<
      string,
      { recorded: number; coverage: number; counts: ReturnType<typeof distribution> }
    >();
    for (const session of sessions) {
      const records = bySession.get(session.id) ?? [];
      const counts = distribution(records.map((record) => ({ level: classOf(record) })));
      stats.set(session.id, {
        recorded: records.length,
        coverage: coverage(records.map((record) => ({ level: classOf(record) }))),
        counts,
      });
    }

    const cov = coverage(attendance.map((record) => ({ level: classOf(record) })));
    const unattested = attendance.filter(
      (record) => rank(classOf(record)) < rank('A2'),
    ).length;

    return {
      sessions,
      villages,
      attendance,
      persons: active.length,
      households: new Set(active.map((p) => p.householdId)).size,
      missingId: active.filter((p) => !p.nationalId).length,
      missingPhone: active.filter((p) => !p.msisdn).length,
      cov,
      unattested,
      pending,
      conflicts,
      openAudits,
      stats,
      closed: sessions.filter((s) => s.status === 'closed').length,
    };
  }, []);

  const today = useMemo(() => {
    const now = new Date();
    const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
    return local.toISOString().slice(0, 10);
  }, []);

  if (!data) return <p className="muted pad">{t('Loading…')}</p>;

  const scopeMeta =
    villageById(officer?.villages?.[0] ?? '') ??
    villageById(data.sessions[0]?.villageId ?? '');
  const villageOf = (id: string) => data.villages.find((v) => v.id === id);
  const villageName = (id: string) => villageOf(id)?.name ?? '—';
  const villagePlace = (id: string) => {
    const village = villageOf(id);
    return village
      ? `${village.name} · ${village.cell}, ${village.sector}`
      : '—';
  };
  const canCapture = can('attendance.capture');
  const nextSession =
    data.sessions.find((s) => s.status === 'open') ??
    [...data.sessions]
      .reverse()
      .find((s) => s.status === 'planned' && s.date >= today) ??
    data.sessions.find((s) => s.status !== 'closed');
  const nextTarget = nextSession ? `#/session/${nextSession.id}` : '#/people';
  const planned = data.sessions.length - data.closed;
  const nextStats = nextSession ? data.stats.get(nextSession.id) : undefined;
  const nextExpected = nextSession?.expectedParticipants ?? 0;
  const nextRatio =
    nextExpected > 0 ? Math.min(1, (nextStats?.recorded ?? 0) / nextExpected) : 0;

  const trend = [...data.sessions].reverse().slice(-8);
  const trendValues = trend.map((s) => data.stats.get(s.id)?.recorded ?? 0);
  const trendLabels = trend.map((s) => formatDate(s.date));

  const q = query.trim().toLowerCase();
  const filtered = data.sessions.filter((s) => {
    if (filter === 'open' && s.status === 'closed') return false;
    if (filter === 'closed' && s.status !== 'closed') return false;
    if (!q) return true;
    return `${formatDate(s.date)} ${s.date} ${s.status} ${villageName(s.villageId)}`
      .toLowerCase()
      .includes(q);
  });

  const grouped = filtered.reduce<{ label: string; items: typeof filtered }[]>((groups, s) => {
    const label = formatDate(`${s.date.slice(0, 7)}-01`).split(' ').slice(1).join(' ');
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.items.push(s);
    else groups.push({ label, items: [s] });
    return groups;
  }, []);

  const readiness = [
    {
      key: 'roster',
      label: t('Roster'),
      value: t('{n} households · {people} people', {
        n: data.households,
        people: data.persons,
      }),
      note:
        data.missingId + data.missingPhone > 0
          ? t('{n} contact gaps', { n: data.missingId + data.missingPhone })
          : t('Complete'),
      tone:
        data.missingId + data.missingPhone > 0 ? ('warn' as const) : ('good' as const),
      href: '#/people',
      icon: 'users' as const,
    },
    {
      key: 'evidence',
      label: t('Evidence'),
      value: t('{n} below A2', { n: data.unattested }),
      note: data.unattested === 0 ? t('All attested') : t('Review integrity'),
      tone: data.unattested === 0 ? ('good' as const) : ('warn' as const),
      href: '#/integrity',
      icon: 'shield' as const,
    },
    {
      key: 'queue',
      label: t('Queue'),
      value: t('{n} waiting', { n: data.pending }),
      note:
        data.conflicts > 0
          ? t('{n} conflict(s)', { n: data.conflicts })
          : data.pending === 0
            ? t('All filed')
            : t('Open sync'),
      tone: data.conflicts > 0 ? ('warn' as const) : data.pending > 0 ? ('info' as const) : ('good' as const),
      href: '#/sync',
      icon: 'sync' as const,
    },
    {
      key: 'audits',
      label: t('Spot audits'),
      value: t('{n} open', { n: data.openAudits }),
      note: t('A4 evidence'),
      tone: data.openAudits > 0 ? ('info' as const) : ('good' as const),
      href: '#/integrity',
      icon: 'activity' as const,
    },
  ];

  async function planSession(event: React.FormEvent) {
    event.preventDefault();
    if (!planVillage) {
      setPlanError(t('Choose a village for this session.'));
      return;
    }
    setPlanBusy(true);
    setPlanError(null);
    try {
      await db.sessions.put({
        id: newId('ses'),
        villageId: planVillage,
        date: planDate,
        startTime: planStart,
        endTime: planEnd,
        status: 'planned',
        expectedParticipants: data ? data.persons : undefined,
      });
      setPlanOpen(false);
      toast(t('Session planned on this device.'), 'info');
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : t('The session could not be planned.'));
    } finally {
      setPlanBusy(false);
    }
  }

  return (
    <div className="pad">
      <section className="hero" aria-labelledby="welcome-title">
        <div className="hero-copy">
          <p className="hero-kicker">{t('Umuganda attendance')}</p>
          <h1 id="welcome-title">{t('Welcome back, {name}!', { name: firstName })}</h1>
          <p className="hero-sub">
            {scopeMeta?.sector
              ? t('Monthly community work · {sector}, {district}', {
                  sector: scopeMeta.sector,
                  district: scopeMeta.district,
                })
              : t('Monthly community work · Rwanda')}
          </p>
          <p className="hero-hint">
            <Icon name="sparkles" size={14} />
            {t('{n} sessions · {closed} closed · {planned} planned', {
              n: data.sessions.length,
              closed: data.closed,
              planned,
            })}
          </p>
        </div>
        <div className="hero-side">
          <Ring
            value={data.cov}
            size={82}
            stroke={8}
            caption={t('A2+')}
            label={t('Verified coverage')}
          />
          <div className="hero-actions">
            <button
              className="btn btn-neon"
              onClick={() => {
                // With nothing planned there is nowhere to capture, so the
                // primary action opens the planner instead of a dead link.
                if (!nextSession) {
                  setPlanOpen(true);
                  setPlanError(null);
                  return;
                }
                navigate(nextTarget);
              }}
            >
              <Icon name={canCapture ? 'plus' : 'users'} size={18} />
              {canCapture
                ? nextSession
                  ? t('Record attendance')
                  : t('Plan session')
                : t('Open the roster')}
            </button>
            {canCapture && nextSession && (
              <button
                className="btn btn-ghost btn-inline"
                onClick={() => {
                  setPlanOpen((open) => !open);
                  setPlanError(null);
                }}
              >
                <Icon name="calendar" size={17} />
                {t('Plan session')}
              </button>
            )}
          </div>
        </div>
      </section>

      {planOpen && (
        <form className="card block plan-session" onSubmit={planSession}>
          <div className="section-head">
            <div>
              <h2 className="section-title">{t('Plan an Umuganda session')}</h2>
              <p className="muted small">
                {t(
                  'The session is stored on this device for capture. Publish the date as an announcement so residents can see it without signing in.',
                )}
              </p>
            </div>
            <button
              type="button"
              className="btn btn-plain btn-compact"
              onClick={() => setPlanOpen(false)}
            >
              {t('Cancel')}
            </button>
          </div>

          <VillagePicker
            villages={officer?.villages ?? null}
            value={planVillage}
            onChange={setPlanVillage}
          />

          <div className="plan-session-times">
            <label className="field">
              <span className="field-label">{t('Date')}</span>
              <input
                className="input"
                type="date"
                required
                value={planDate}
                onChange={(event) => setPlanDate(event.target.value)}
              />
            </label>
            <label className="field">
              <span className="field-label">{t('Start')}</span>
              <input
                className="input"
                type="time"
                required
                value={planStart}
                onChange={(event) => setPlanStart(event.target.value)}
              />
            </label>
            <label className="field">
              <span className="field-label">{t('End')}</span>
              <input
                className="input"
                type="time"
                required
                value={planEnd}
                onChange={(event) => setPlanEnd(event.target.value)}
              />
            </label>
          </div>

          {planError && (
            <p className="field-error" role="alert">
              {planError}
            </p>
          )}

          <button className="btn btn-solid" disabled={planBusy || !planVillage}>
            {planBusy ? t('Planning…') : t('Plan session')}
          </button>
        </form>
      )}

      <section className="kpi-grid" aria-label={t('Sessions')}>
        <button className="kpi-card kpi-lime" onClick={() => navigate('#/people')}>
          <span className="kpi-icon" aria-hidden="true">
            <Icon name="users" />
          </span>
          <span className="kpi-label">{t('People')}</span>
          <span className="kpi-value">{data.persons}</span>
          <span className="kpi-note">{t('{n} households', { n: data.households })}</span>
          <Icon name="chevron-right" className="kpi-arrow" size={16} />
        </button>

        <button className="kpi-card kpi-gold" onClick={() => navigate('#/integrity')}>
          <span className="kpi-icon" aria-hidden="true">
            <Icon name="shield" />
          </span>
          <span className="kpi-label">{t('Coverage')}</span>
          <span className="kpi-value">{Math.round(data.cov * 100)}%</span>
          <span className="kpi-note">{t('Attested by an officer')}</span>
          <Icon name="chevron-right" className="kpi-arrow" size={16} />
        </button>

        <button className="kpi-card kpi-amber" onClick={() => navigate('#/integrity')}>
          <span className="kpi-icon" aria-hidden="true">
            <Icon name="alert" />
          </span>
          <span className="kpi-label">{t('Evidence gaps')}</span>
          <span className="kpi-value">{data.unattested}</span>
          <span className="kpi-note">{t('records below A2')}</span>
          <Icon name="chevron-right" className="kpi-arrow" size={16} />
        </button>

        <button className="kpi-card kpi-green" onClick={() => navigate('#/sync')}>
          <span className="kpi-icon" aria-hidden="true">
            <Icon name="sync" />
          </span>
          <span className="kpi-label">{t('Sync')}</span>
          <span className="kpi-value">{data.pending}</span>
          <span className="kpi-note">
            {data.conflicts > 0
              ? t('{n} conflict(s)', { n: data.conflicts })
              : t('Waiting to send')}
          </span>
          <Icon name="chevron-right" className="kpi-arrow" size={16} />
        </button>
      </section>

      <div className="dash-grid">
        <section className="card dash-card next-card" aria-labelledby="next-session-title">
          <div className="dash-card-head">
            <div>
              <p className="dash-eyebrow">{t('Next session')}</p>
              <h2 id="next-session-title">
                {nextSession ? formatDate(nextSession.date) : t('No upcoming session')}
              </h2>
            </div>
            {nextSession && (
              <span
                className={`chip ${
                  nextSession.date === today
                    ? 'chip-open'
                    : nextSession.status === 'closed'
                      ? 'chip-done'
                      : 'chip-open'
                }`}
              >
                {nextSession.date === today ? t('Today') : t(nextSession.status)}
              </span>
            )}
          </div>

          {nextSession ? (
            <>
              <p className="muted small">
                {villagePlace(nextSession.villageId)} · {nextSession.startTime}–
                {nextSession.endTime}
              </p>

              <div className="next-figure">
                <div className="next-date" aria-hidden="true">
                  <span>{nextSession.date.slice(8, 10)}</span>
                  <em>{formatDate(nextSession.date).split(' ')[1].slice(0, 3)}</em>
                </div>
                <div className="next-progress">
                  <div className="next-progress-top">
                    <strong>
                      {nextStats?.recorded ?? 0}
                      <span className="muted">
                        {' '}
                        / {nextExpected || '—'} {t('recorded')}
                      </span>
                    </strong>
                    <span className="muted small">
                      {Math.round((nextStats?.coverage ?? 0) * 100)}% {t('A2+')}
                    </span>
                  </div>
                  <Meter
                    value={nextRatio}
                    label={t('Attendance recorded')}
                    tone={nextRatio >= 0.9 ? 'green' : nextRatio >= 0.5 ? 'gold' : 'amber'}
                  />
                  <p className="muted small">
                    {nextExpected > 0
                      ? t('{n} people still to record', {
                          n: Math.max(0, nextExpected - (nextStats?.recorded ?? 0)),
                        })
                      : t('No expected headcount was set for this session.')}
                  </p>
                </div>
              </div>

              <div className="next-actions">
                <button className="btn btn-solid btn-inline" onClick={() => navigate(nextTarget)}>
                  {canCapture ? t('Continue capture') : t('Open session')}
                  <Icon name="arrow-right" size={16} />
                </button>
                <button className="btn btn-plain small" onClick={() => navigate('#/integrity')}>
                  {t('Check evidence')}
                </button>
              </div>

              {trend.length > 1 && (
                <div className="trend">
                  <div className="trend-head">
                    <span className="muted small">{t('Attendance trend')}</span>
                    <span className="muted small">
                      {t('Last {n}', { n: trend.length })}
                    </span>
                  </div>
                  <Sparkbars
                    values={trendValues}
                    labels={trendLabels}
                    ariaLabel={t('Attendance for the last {n} sessions', { n: trend.length })}
                  />
                  <div className="trend-foot muted small">
                    <span>{trend.length > 0 ? formatDate(trend[0].date) : ''}</span>
                    <span>
                      {trend.length > 0 ? formatDate(trend[trend.length - 1].date) : ''}
                    </span>
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              <p className="muted small">
                {t('No session has been planned on this device yet.')}
              </p>
              <div className="row-actions">
                {canCapture && (
                  <button className="btn btn-solid btn-inline" onClick={() => setPlanOpen(true)}>
                    {t('Plan session')}
                    <Icon name="plus" size={16} />
                  </button>
                )}
                <button className="btn btn-ghost btn-inline" onClick={() => navigate('#/people')}>
                  {t('Review the roster')}
                  <Icon name="arrow-right" size={16} />
                </button>
              </div>
            </>
          )}
        </section>

        <section className="card dash-card" aria-labelledby="readiness-title">
          <div className="dash-card-head">
            <div>
              <p className="dash-eyebrow">{t('Before the next session')}</p>
              <h2 id="readiness-title">{t('Readiness')}</h2>
            </div>
            <span className="chip chip-done">{t('Local only')}</span>
          </div>

          <ul className="ready-list">
            {readiness.map((item) => (
              <li key={item.key}>
                <button className="ready-row" onClick={() => navigate(item.href)}>
                  <span className={`ready-icon tone-${item.tone}`} aria-hidden="true">
                    <Icon name={item.icon} size={17} />
                  </span>
                  <span className="ready-copy">
                    <strong>{item.label}</strong>
                    <span className="muted small">{item.value}</span>
                  </span>
                  <span className={`ready-note ready-${item.tone}`}>{item.note}</span>
                  <Icon name="chevron-right" size={15} className="ready-arrow" />
                </button>
              </li>
            ))}
          </ul>

          {(data.missingId > 0 || data.missingPhone > 0) && (
            <p className="ready-foot muted small">
              {t('National ID and phone are optional; gaps are warnings, never blocks.')}
            </p>
          )}
        </section>
      </div>

      <div className="section-head calendar-head">
        <h2>{t('Session calendar')}</h2>
        {can('roster.import') && (
          <button className="btn btn-plain small" onClick={() => navigate('#/import')}>
            {t('Import roster')}
          </button>
        )}
      </div>

      <div className="calendar-tools">
        <Segmented
          label={t('Filter sessions')}
          value={filter}
          onChange={(next) => setFilter(next)}
          options={[
            { value: 'all', label: t('All'), count: data.sessions.length },
            {
              value: 'open',
              label: t('Open'),
              count: data.sessions.length - data.closed,
            },
            { value: 'closed', label: t('Closed'), count: data.closed },
          ]}
        />
        <label className="calendar-search">
          <Icon name="search" size={16} />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('Filter by date, village or status')}
            aria-label={t('Filter sessions')}
          />
        </label>
      </div>

      {filtered.length === 0 ? (
        <div className="empty-state">
          <span className="empty-icon" aria-hidden="true">
            <Icon name="calendar" size={24} />
          </span>
          <strong>{t('No sessions match this filter.')}</strong>
          <button className="btn btn-plain small" onClick={() => { setFilter('all'); setQuery(''); }}>
            {t('Clear filters')}
          </button>
        </div>
      ) : (
        grouped.map((group) => (
          <section key={group.label} className="month-group" aria-label={group.label}>
            <h3 className="month-label">{group.label}</h3>
            <ul className="list">
              {group.items.map((s) => {
                const stats = data.stats.get(s.id);
                const expected = s.expectedParticipants ?? 0;
                const ratio = expected > 0 ? Math.min(1, (stats?.recorded ?? 0) / expected) : 0;
                const counts = stats?.counts;
                return (
                  <li key={s.id}>
                    <button
                      className={`card row-card session-list-row ${
                        s.date === today ? 'is-today' : ''
                      }`}
                      onClick={() => navigate(`#/session/${s.id}`)}
                    >
                      <span className="row-icon" aria-hidden="true">
                        <Icon name="calendar" />
                      </span>
                      <div className="row-main">
                        <span className="date">
                          {formatDate(s.date)}
                          {s.date === today && <em className="today-tag">{t('Today')}</em>}
                        </span>
                        <span className="muted small">
                          {villageName(s.villageId)} · {s.startTime}–{s.endTime}
                        </span>
                        {counts && stats?.recorded ? (
                          <span
                            className="distribution"
                            role="img"
                            aria-label={t('Attestation distribution across {n} records', {
                              n: stats.recorded,
                            })}
                          >
                            {(['A4', 'A3', 'A2', 'A1', 'A0'] as const).map((level) =>
                              counts[level] > 0 ? (
                                <i
                                  key={level}
                                  className={`tone-${level === 'A0' ? 'low' : level === 'A1' ? 'mid' : 'good'}`}
                                  style={{ flexGrow: counts[level] }}
                                />
                              ) : null,
                            )}
                            {counts.none > 0 && (
                              <i
                                className="tone-none"
                                style={{ flexGrow: counts.none }}
                              />
                            )}
                          </span>
                        ) : (
                          <span className="distribution is-empty" aria-hidden="true" />
                        )}
                      </div>
                      <div className="row-side session-side">
                        <span className={`chip ${s.status === 'closed' ? 'chip-done' : 'chip-open'}`}>
                          {t(s.status)}
                        </span>
                        <span className="count">{stats?.recorded ?? 0}</span>
                        <span className="session-coverage">
                          {Math.round((stats?.coverage ?? 0) * 100)}%
                          <em>{t('A2+')}</em>
                        </span>
                      </div>
                      <Icon name="chevron-right" className="row-chevron" size={18} />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}

      {data.sessions.length === 0 && (
        <section className="card block demo-data">
          <div className="dash-card-head">
            <div>
              <p className="dash-eyebrow">{t('Sample data')}</p>
              <h2 className="console-subtitle">{t('Example sessions (demo)')}</h2>
            </div>
            <span className="muted small">{t('Real data appears after you plan a session.')}</span>
          </div>
          <ul className="list">
            {[
              { id: 'demo-1', villageId: 'vil_27080101', date: today, startTime: '08:00', endTime: '11:00', status: 'planned', expectedParticipants: 45 },
              { id: 'demo-2', villageId: 'vil_27080102', date: today, startTime: '08:00', endTime: '11:00', status: 'open', expectedParticipants: 38 },
              { id: 'demo-3', villageId: 'vil_27080201', date: today, startTime: '09:00', endTime: '12:00', status: 'planned', expectedParticipants: 52 },
              { id: 'demo-4', villageId: 'vil_27080301', date: today, startTime: '10:00', endTime: '13:00', status: 'closed', expectedParticipants: 60 },
            ].map((s) => {
              const v = data.villages.find((village) => village.id === s.villageId);
              const place = v ? `${v.name} · ${v.cell}, ${v.sector}, ${v.district}` : s.villageId;
              return (
                <li key={s.id} className="row-card">
                  <span className="row-icon" aria-hidden="true"><Icon name="calendar" /></span>
                  <div className="row-main">
                    <span className="date">{formatDate(s.date)}</span>
                    <span className="muted small">{place} · {s.startTime}–{s.endTime}</span>
                  </div>
                  <div className="row-side session-side">
                    <span className="chip chip-open">{t(s.status)}</span>
                    <span className="count">0</span>
                    <span className="session-coverage">0% <em>{t('A2+')}</em></span>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
