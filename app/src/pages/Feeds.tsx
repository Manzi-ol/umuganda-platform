import { useEffect, useMemo, useState } from 'react';
import { VILLAGES, villageById, type GeoVillage } from '../db/geography';
import { VillagePicker } from '../components/VillagePicker';
import { can, currentOfficer } from '../lib/auth/session';
import { apiGet, apiPost } from '../lib/sync/engine';
import { parseCsv } from '../lib/csv';
import { templateCsv } from '../lib/roster';
import { navigate } from '../lib/router';
import { useT } from '../lib/i18n';
import { describeConsoleError } from '../lib/report';
import { toast } from '../lib/toast';
import { Icon } from '../components/Icon';

/**
 * Feed publishing (M7).
 *
 * The M5 feed existed only as an API. A sector or district officer now has a
 * screen for it: pick a village, state the next version, publish the CSV. The
 * screen is deliberately explicit about two things — a version may not go
 * backwards, and publishing is not importing: officers apply the feed on
 * their next check, additions only.
 */

interface FeedRow {
  villageId: string;
  version: number;
  csv: string;
  updatedAt: string;
  updatedBy: string;
}

interface PublishResult {
  ok: boolean;
  status: 'published' | 'unchanged' | 'rejected';
  version?: number;
  reason?: string;
  currentVersion?: number;
  missing?: string[];
}

const REQUIRED = ['household_code', 'first_name', 'last_name', 'sex'] as const;

export function Feeds() {
  const t = useT();
  const [feeds, setFeeds] = useState<FeedRow[] | null>(null);
  const [villageId, setVillageId] = useState('');
  const [version, setVersion] = useState('1');
  const [csv, setCsv] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null);

  const scopedVillages = useMemo(() => currentOfficer()?.villages ?? null, []);
  const villages = useMemo(() => {
    if (scopedVillages === null) return VILLAGES;
    return scopedVillages
      .map((id) => villageById(id))
      .filter((village): village is GeoVillage => Boolean(village));
  }, [scopedVillages]);
  const permitted = can('roster.import');

  async function load() {
    try {
      const res = await apiGet<{ feeds: FeedRow[] }>('/api/roster/feed');
      setFeeds(res.feeds);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Could not load the current feeds.'));
    }
  }

  useEffect(() => {
    if (permitted) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [permitted]);

  useEffect(() => {
    if (!villageId && villages && villages.length > 0) setVillageId(villages[0].id);
  }, [villages, villageId]);

  const current = feeds?.find((feed) => feed.villageId === villageId);
  const currentVersion = current?.version ?? 0;

  useEffect(() => {
    setVersion(String(currentVersion + 1));
  }, [currentVersion]);

  const parsed = useMemo(() => (csv.trim() ? parseCsv(csv) : null), [csv]);
  const missing = useMemo(
    () => (parsed ? REQUIRED.filter((column) => !parsed.header.includes(column)) : []),
    [parsed],
  );
  const csvRows = parsed?.rows.length ?? 0;
  const versionNumber = Number(version);
  const versionValid = Number.isInteger(versionNumber) && versionNumber > currentVersion;
  const csvValid = Boolean(parsed) && missing.length === 0 && csvRows > 0;
  const canPublish = versionValid && csvValid && Boolean(villageId);

  const nameFor = (id: string) => {
    const found = (villages ?? []).find((v) => v.id === id) ?? villageById(id);
    return found ? `${found.name} · ${found.cell}, ${found.sector}` : id;
  };

  async function publish(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const response = await apiPost<PublishResult>('/api/roster/feed', {
        villageId,
        version: Number(version),
        csv,
      });
      if (response.status === 'published') {
        setResult({
          tone: 'ok',
          text: t('Published version {n}.', { n: response.version ?? version }),
        });
        toast(t('Feed version {n} published.', { n: response.version ?? version }));
        await load();
      } else if (response.status === 'unchanged') {
        setResult({
          tone: 'warn',
          text: t('Version {n} is already published with the same content.', { n: version }),
        });
      } else {
        setResult({ tone: 'warn', text: rejectText(response) });
      }
    } catch (err) {
      setError(describeConsoleError(err, t));
    } finally {
      setBusy(false);
    }
  }

  function rejectText(response: PublishResult): string {
    switch (response.reason) {
      case 'stale_version':
        return t('Version {n} is not newer than the current version {current}.', {
          n: version,
          current: response.currentVersion ?? '—',
        });
      case 'invalid_feed':
        return t('The feed needs household_code, first_name, last_name and sex.');
      case 'invalid_version':
        return t('Version must be a whole number of 1 or more.');
      case 'out_of_scope':
        return t('That village is outside your scope.');
      case 'missing_village':
        return t('Choose a village.');
      default:
        return t('The server refused the feed.');
    }
  }

  if (!permitted) {
    return (
      <div className="pad">
        <button className="btn btn-plain back" onClick={() => navigate('#/import')}>
          ← {t('Import roster')}
        </button>
        <p className="notice">
          {t('Publishing a feed needs roster import rights (sector or district).')}
        </p>
      </div>
    );
  }

  return (
    <div className="pad">
      <button className="btn btn-plain back" onClick={() => navigate('#/import')}>
        ← {t('Import roster')}
      </button>

      <div className="page-head console-page-head">
        <div>
          <p className="dash-eyebrow">{t('Scheduled roster feed')}</p>
          <h1>{t('Publish a roster feed')}</h1>
          <p className="muted small">
            {t(
              'The feed adds new households to each village. Officers apply it on their next check; a local edit is never overwritten.',
            )}
          </p>
        </div>
        <button className="btn btn-ghost btn-inline" onClick={() => void load()}>
          <Icon name="sync" size={16} />
          {t('Refresh')}
        </button>
      </div>

      {error && (
        <p className="warn-box" role="alert">
          {error}
        </p>
      )}

      <div className="feeds-grid">
        <section className="card block">
          <div className="dash-card-head">
            <div>
              <p className="dash-eyebrow">{t('Versions')}</p>
              <h2 className="console-subtitle">{t('Current feed versions')}</h2>
            </div>
            <Icon name="layers" size={20} className="muted" />
          </div>

          {feeds === null ? (
            <p className="muted small">{t('Loading…')}</p>
          ) : feeds.length === 0 ? (
            <div className="demo-data">
              <div className="dash-card-head">
                <div>
                  <p className="dash-eyebrow">{t('Sample data')}</p>
                  <h2 className="console-subtitle">{t('Example feed versions (demo)')}</h2>
                </div>
                <span className="muted small">{t('Real feeds appear after publishing a roster feed.')}</span>
              </div>
              <ul className="feed-list">
                {[
                  { villageId: 'vil_27080101', version: 1, updatedAt: new Date().toISOString(), updatedBy: 'Umuhoza Jean' },
                  { villageId: 'vil_27080102', version: 1, updatedAt: new Date().toISOString(), updatedBy: 'Umuhoza Jean' },
                  { villageId: 'vil_27080201', version: 2, updatedAt: new Date().toISOString(), updatedBy: 'Habimana Eric' },
                  { villageId: 'vil_27080301', version: 1, updatedAt: new Date().toISOString(), updatedBy: 'Mukamana Solange' },
                ].map((feed) => (
                  <li key={feed.villageId}>
                    <button className="feed-row" disabled>
                      <span className="feed-version">v{feed.version}</span>
                      <span className="feed-copy">
                        <strong>{nameFor(feed.villageId)}</strong>
                        <em className="muted small">
                          {t('{n} rows', { n: 4 })} ·{' '}
                          {new Date(feed.updatedAt).toLocaleString()} · {feed.updatedBy}
                        </em>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <ul className="feed-list">
              {feeds.map((feed) => {
                const rows = parseCsv(feed.csv).rows.length;
                const isCurrent = feed.villageId === villageId;
                return (
                  <li key={feed.villageId}>
                    <button
                      className={`feed-row ${isCurrent ? 'is-current' : ''}`}
                      onClick={() => setVillageId(feed.villageId)}
                      aria-current={isCurrent ? 'true' : undefined}
                    >
                      <span className="feed-version">v{feed.version}</span>
                      <span className="feed-copy">
                        <strong>{nameFor(feed.villageId)}</strong>
                        <em className="muted small">
                          {t('{n} rows', { n: rows })} ·{' '}
                          {new Date(feed.updatedAt).toLocaleString()} · {feed.updatedBy}
                        </em>
                      </span>
                      <Icon name="chevron-right" size={16} className="muted" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <form className="card block publish-card" onSubmit={publish}>
          <div className="dash-card-head">
            <div>
              <p className="dash-eyebrow">{t('Publish')}</p>
              <h2 className="console-subtitle">{t('Publish a new version')}</h2>
            </div>
            <span className="chip chip-done">{t('Additions only')}</span>
          </div>

          <VillagePicker
            villages={scopedVillages}
            value={villageId}
            onChange={setVillageId}
          />

          <label className="field">
            <span className="field-label">{t('Version')}</span>
            <div className="version-field">
              <button
                type="button"
                className="version-step"
                aria-label={t('Decrease version')}
                onClick={() => setVersion(String(Math.max(1, versionNumber - 1)))}
              >
                −
              </button>
              <input
                className="input"
                inputMode="numeric"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
              />
              <button
                type="button"
                className="version-step"
                aria-label={t('Increase version')}
                onClick={() => setVersion(String((Number.isFinite(versionNumber) ? versionNumber : 0) + 1))}
              >
                +
              </button>
            </div>
            <span className="field-hint">
              {t('Current version: {n}. Versions only move forward.', { n: currentVersion || '—' })}
            </span>
          </label>

          <label className="field">
            <span className="field-label">{t('Feed CSV')}</span>
            <textarea
              className="input mono feed-csv"
              rows={9}
              value={csv}
              onChange={(e) => setCsv(e.target.value)}
              placeholder="household_code,first_name,last_name,sex,birth_year,national_id,msisdn,disability,exemption,head"
            />
            <span className="field-hint">
              {t('The header must include household_code, first_name, last_name and sex.')}
            </span>
          </label>

          <div className="csv-check" aria-live="polite">
            {!parsed ? (
              <p className="muted small">{t('Paste or load a CSV to validate it before publishing.')}</p>
            ) : (
              <>
                <span className={`check-pill ${missing.length === 0 ? 'is-good' : 'is-bad'}`}>
                  <Icon name={missing.length === 0 ? 'check' : 'alert'} size={15} />
                  {missing.length === 0
                    ? t('Required columns present')
                    : t('Missing columns: {list}', { list: missing.join(', ') })}
                </span>
                <span className={`check-pill ${csvRows > 0 ? 'is-good' : 'is-bad'}`}>
                  <Icon name="file" size={15} />
                  {t('{n} data row(s)', { n: csvRows })}
                </span>
                {!versionValid && (
                  <span className="check-pill is-bad">
                    <Icon name="alert" size={15} />
                    {t('Version must be newer than {n}.', { n: currentVersion })}
                  </span>
                )}
              </>
            )}
          </div>

          {parsed && missing.length === 0 && csvRows > 0 && (
            <div className="csv-preview">
              <p className="sheet-label">{t('Preview')}</p>
              <div className="console-scroll">
                <table className="console-table">
                  <caption className="sr-only">{t('Preview')}</caption>
                  <thead>
                    <tr>
                      {parsed.header.slice(0, 6).map((column) => (
                        <th key={column} scope="col">
                          {column}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {parsed.rows.slice(0, 4).map((row, index) => (
                      <tr key={index}>
                        {parsed.header.slice(0, 6).map((_, cell) => (
                          <td key={cell}>{row[cell] ?? ''}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {csvRows > 4 && (
                <p className="muted small">{t('…and {n} more row(s).', { n: csvRows - 4 })}</p>
              )}
            </div>
          )}

          <div className="row-actions">
            <button
              type="button"
              className="btn btn-plain small"
              onClick={() => setCsv(templateCsv())}
            >
              {t('Use the template')}
            </button>
            <button
              className="btn btn-solid btn-inline"
              disabled={busy || !canPublish}
              title={!canPublish ? t('Fix the version and CSV first.') : undefined}
            >
              {busy ? t('Publishing…') : t('Publish')}
            </button>
          </div>

          {result && (
            <p className={result.tone === 'ok' ? 'ok-box' : 'warn-box'} role="status">
              {result.text}
            </p>
          )}
        </form>
      </div>
    </div>
  );
}
