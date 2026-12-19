import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import { useAuth } from '../lib/auth/useAuth';
import { can } from '../lib/auth/session';
import { navigate } from '../lib/router';
import { useT } from '../lib/i18n';
import { Icon } from '../components/Icon';
import { Meter, Ring, StatTile } from '../components/Visuals';
import {
  accuracy,
  describeConsoleError,
  fetchSummary,
  pct,
  type Summary,
  type VillageRow,
} from '../lib/report';

/**
 * Console drill-down (M7).
 *
 * The console flags a village on two poor audits but, until now, could not say
 * which audits. This view shows the same scoped aggregate for one village —
 * it does not fetch a wider dataset — and lists the two closed audits behind
 * the flag so the judgement can be read, not guessed.
 */

const CLASSES = ['A4', 'A3', 'A2', 'A1', 'A0', 'none'] as const;

const CLASS_TONE: Record<string, string> = {
  A4: 'audit',
  A3: 'good',
  A2: 'good',
  A1: 'mid',
  A0: 'low',
  none: 'none',
};

export function ConsoleVillage({ villageId }: { villageId: string }) {
  const t = useT();
  const auth = useAuth();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const villages = useLiveQuery(() => db.villages.toArray(), []);
  const permitted = can('report.read');

  const place = useMemo(() => {
    const found = (villages ?? []).find((v) => v.id === villageId);
    return found ? `${found.cell} cell · ${found.sector} sector · ${found.district} district` : '';
  }, [villages, villageId]);

  const name = useMemo(() => {
    const found = (villages ?? []).find((v) => v.id === villageId);
    return (
      found?.name ??
      villageId
        .replace(/^vil_/, '')
        .replace(/_/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase())
    );
  }, [villages, villageId]);

  async function load() {
    if (!permitted) return;
    setBusy(true);
    setError(null);
    try {
      setSummary(await fetchSummary());
    } catch (err) {
      setError(describeConsoleError(err, t));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [permitted, auth.officer?.id, villageId]);

  if (!permitted) {
    return (
      <div className="pad">
        <button className="btn btn-plain back" onClick={() => navigate('#/console')}>
          ← {t('Back to the console')}
        </button>
        <p className="notice">{t('This account may not read the district console.')}</p>
      </div>
    );
  }

  const row: VillageRow | undefined = summary?.villages.find((v) => v.villageId === villageId);
  const scopeCoverage = summary?.totals.coverage ?? 0;
  const delta = row ? row.coverage - scopeCoverage : 0;

  return (
    <div className="pad">
      <button className="btn btn-plain back" onClick={() => navigate('#/console')}>
        ← {t('Back to the console')}
      </button>

      <div className="page-head console-page-head">
        <div>
          <p className="dash-eyebrow">{t('Village in scope')}</p>
          <h1>{name}</h1>
          <p className="muted small">
            {place ? `${place} · ` : ''}
            {auth.officer?.scopeLabel} ·{' '}
            {t('Read-only view: this device does not store the district dataset.')}
          </p>
        </div>
        <button className="btn btn-ghost btn-inline" disabled={busy} onClick={load}>
          <Icon name="sync" size={16} />
          {busy ? t('Checking…') : t('Refresh')}
        </button>
      </div>

      {error && (
        <p className="warn-box" role="alert">
          {t('Could not load the console: {message}', { message: error })}
        </p>
      )}

      {!summary && !error && <p className="muted">{t('Loading…')}</p>}

      {summary && !row && <p className="notice">{t('Village not in your scope.')}</p>}

      {summary && row && (
        <>
          <section className={`card block village-hero ${row.flagged ? 'is-flagged' : ''}`}>
            <div className="village-score">
              <Ring
                value={row.coverage}
                size={118}
                stroke={11}
                caption={t('A2+')}
                label={t('Verified coverage')}
                tone={row.flagged ? 'amber' : 'green'}
              />
              <div>
                <p className="dash-eyebrow">{t('Verified coverage')}</p>
                <h2>{t('{n} of {total} records attested', {
                  n: row.attested,
                  total: row.attendance,
                })}</h2>
                <p className="muted small">
                  {Math.round(delta * 100) === 0
                    ? t('Level with the scope average ({value}).', {
                        value: pct(scopeCoverage),
                      })
                    : delta > 0
                      ? t('{n} points above the scope average ({value}).', {
                          n: Math.round(Math.abs(delta) * 100),
                          value: pct(scopeCoverage),
                        })
                      : t('{n} points below the scope average ({value}).', {
                          n: Math.round(Math.abs(delta) * 100),
                          value: pct(scopeCoverage),
                        })}
                </p>
              </div>
            </div>

            <div className="village-metrics">
              <StatTile label={t('People')} value={row.persons} note={t('Registered')} />
              <StatTile label={t('Households')} value={row.households} note={t('Residency key')} />
              <StatTile label={t('Attendance records')} value={row.attendance} note={t('All classes')} />
              <StatTile
                label={t('Open audits')}
                value={row.openAudits}
                note={t('A4 checks')}
                tone={row.openAudits > 0 ? 'warn' : 'good'}
              />
              <StatTile
                label={t('Last accuracy')}
                value={accuracy(row.lastClosedAccuracy)}
                note={row.closedAudits > 0 ? t('{n} closed', { n: row.closedAudits }) : t('No audit yet')}
                tone={
                  row.lastClosedAccuracy === null
                    ? 'neutral'
                    : row.lastClosedAccuracy >= 0.9
                      ? 'good'
                      : 'warn'
                }
              />
              <StatTile
                label={t('Flag')}
                value={row.flagged ? '⚠' : '—'}
                note={row.flagged ? t('Needs a review') : t('Not flagged')}
                tone={row.flagged ? 'bad' : 'good'}
              />
            </div>
          </section>

          {row.flagged && (
            <section className="card block flag-card">
              <h2 className="console-subtitle">{t('Why this village is flagged')}</h2>
              <p className="small">{t('The two most recent closed audits are both below 90%.')}</p>
              <p className="muted small">
                {t('A flag needs two consecutive closed audits below 90%; one poor audit is not enough.')}
              </p>
            </section>
          )}

          <div className="village-grid">
            <section className="card block">
              <div className="dash-card-head">
                <div>
                  <p className="dash-eyebrow">{t('Class distribution')}</p>
                  <h2 className="console-subtitle">{t('Evidence, weakest link wins')}</h2>
                </div>
                <span className="chip chip-done">{row.attendance}</span>
              </div>

              <ul className="level-bars">
                {CLASSES.map((cls) => {
                  const count = row.levels[cls] ?? 0;
                  const share = row.attendance > 0 ? count / row.attendance : 0;
                  return (
                    <li key={cls}>
                      <span className={`level-chip tone-${CLASS_TONE[cls]}`}>
                        {cls === 'none' ? t('None') : cls}
                      </span>
                      <span className="level-bar-wrap">
                        <Meter
                          value={share}
                          label={cls === 'none' ? t('No evidence') : cls}
                          tone={
                            cls === 'none'
                              ? 'red'
                              : cls === 'A0'
                                ? 'amber'
                                : cls === 'A1'
                                  ? 'gold'
                                  : 'green'
                          }
                          compact
                        />
                      </span>
                      <span className="level-count">{count}</span>
                      <span className="muted small level-pct">{pct(share)}</span>
                    </li>
                  );
                })}
              </ul>

              <p className="muted small">
                {t('Records with no evidence are counted, not hidden. Coverage counts A2 and above only.')}
              </p>
            </section>

            <section className="card block">
              <div className="dash-card-head">
                <div>
                  <p className="dash-eyebrow">{t('Audit history')}</p>
                  <h2 className="console-subtitle">{t('Closed audits')}</h2>
                </div>
                <Icon name="activity" size={20} className="muted" />
              </div>

              {row.recentAudits.length === 0 ? (
                <div className="demo-data">
                  <div className="dash-card-head">
                    <div>
                      <p className="dash-eyebrow">{t('Sample data')}</p>
                      <h2 className="console-subtitle">{t('Example audit history (demo)')}</h2>
                    </div>
                    <span className="muted small">{t('Real audits appear after spot audits are closed.')}</span>
                  </div>
                  <ol className="audit-timeline">
                    <li>
                      <span className="timeline-dot is-good" aria-hidden="true" />
                      <div>
                        <strong>At or above 90%</strong>
                        <span className="muted small">{new Date(Date.now() - 86400000 * 30).toLocaleString()}</span>
                      </div>
                      <span className="chip chip-done">{t('At or above 90%')}</span>
                    </li>
                    <li>
                      <span className="timeline-dot is-good" aria-hidden="true" />
                      <div>
                        <strong>At or above 90%</strong>
                        <span className="muted small">{new Date(Date.now() - 86400000 * 60).toLocaleString()}</span>
                      </div>
                      <span className="chip chip-done">{t('At or above 90%')}</span>
                    </li>
                    <li>
                      <span className="timeline-dot is-low" aria-hidden="true" />
                      <div>
                        <strong>Below 90%</strong>
                        <span className="muted small">{new Date(Date.now() - 86400000 * 90).toLocaleString()}</span>
                      </div>
                      <span className="chip chip-warn">{t('Below 90%')}</span>
                    </li>
                    <li>
                      <span className="timeline-dot is-good" aria-hidden="true" />
                      <div>
                        <strong>At or above 90%</strong>
                        <span className="muted small">{new Date(Date.now() - 86400000 * 120).toLocaleString()}</span>
                      </div>
                      <span className="chip chip-done">{t('At or above 90%')}</span>
                    </li>
                  </ol>
                </div>
              ) : (
                <ol className="audit-timeline">
                  {row.recentAudits.map((audit, index) => {
                    const low =
                      typeof audit.accuracy === 'number' && audit.accuracy < 0.9;
                    return (
                      <li key={`${audit.at}-${index}`}>
                        <span className={`timeline-dot ${low ? 'is-low' : 'is-good'}`} aria-hidden="true" />
                        <div>
                          <strong>{accuracy(audit.accuracy)}</strong>
                          <span className="muted small">
                            {new Date(audit.at).toLocaleString()}
                          </span>
                        </div>
                        <span className={`chip ${low ? 'chip-warn' : 'chip-done'}`}>
                          {low ? t('Below 90%') : t('At or above 90%')}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              )}

              <p className="muted small">
                {t('A flag needs two consecutive closed audits below 90%; one poor audit is not enough.')}
              </p>
            </section>
          </div>

          <p className="muted small console-generated">
            {t('Generated {time}', { time: new Date(summary.generatedAt).toLocaleString() })}
          </p>
        </>
      )}
    </div>
  );
}
