import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import { can } from '../lib/auth/session';
import { useAuth } from '../lib/auth/useAuth';
import { navigate } from '../lib/router';
import { useT } from '../lib/i18n';
import { toast } from '../lib/toast';
import { Icon, type IconName } from '../components/Icon';
import { Meter } from '../components/Visuals';
import {
  accuracy,
  describeConsoleError,
  downloadCsv,
  fetchSummary,
  pct,
  type Summary,
} from '../lib/report';

type SortKey = 'name' | 'persons' | 'households' | 'attendance' | 'coverage' | 'openAudits' | 'accuracy' | 'flagged';

const LEVEL_TONES: Record<string, string> = {
  A0: 'low',
  A1: 'mid',
  A2: 'good',
  A3: 'good',
  A4: 'audit',
  none: 'none',
};

/**
 * District and national console (M5).
 *
 * The data is a scoped aggregate fetched from the server, not the local
 * roster: a district officer must not be handed the whole district's records
 * just to read a total. The table is read-only and states that plainly.
 */
export function Console() {
  const t = useT();
  const auth = useAuth();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const villages = useLiveQuery(() => db.villages.toArray(), []);
  const permitted = can('report.read');
  const scopeLevel = auth.officer?.scopeLevel ?? 'scoped';

  const nameFor = useMemo(() => {
    const names = new Map(
      (villages ?? []).map((v) => [
        v.id,
        `${v.name} · ${v.cell}, ${v.sector}, ${v.district}`,
      ]),
    );
    return (id: string) =>
      names.get(id) ??
      id
        .replace(/^vil_/, '')
        .replace(/_/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase());
  }, [villages]);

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

  async function exportCsv() {
    if (!summary) return;
    setExporting(true);
    setExportError(null);
    try {
      await downloadCsv(summary, scopeLevel);
      toast(t('CSV downloaded. It contains aggregate counts only.'));
    } catch (err) {
      setExportError(describeConsoleError(err, t));
    } finally {
      setExporting(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [permitted, auth.officer?.id]);

  const rows = useMemo(() => {
    const list = [...(summary?.villages ?? [])];
    const q = query.trim().toLowerCase();
    const filtered = q
      ? list.filter(
          (row) =>
            nameFor(row.villageId).toLowerCase().includes(q) ||
            row.villageId.toLowerCase().includes(q),
        )
      : list;
    const direction = sortDir === 'asc' ? 1 : -1;
    return filtered.sort((a, b) => {
      switch (sortKey) {
        case 'name':
          return nameFor(a.villageId).localeCompare(nameFor(b.villageId)) * direction;
        case 'accuracy':
          return ((a.lastClosedAccuracy ?? -1) - (b.lastClosedAccuracy ?? -1)) * direction;
        case 'flagged':
          return (Number(a.flagged) - Number(b.flagged)) * direction;
        case 'coverage':
          return (a.coverage - b.coverage) * direction;
        case 'openAudits':
          return (a.openAudits - b.openAudits) * direction;
        case 'households':
          return (a.households - b.households) * direction;
        case 'attendance':
          return (a.attendance - b.attendance) * direction;
        default:
          return (a.persons - b.persons) * direction;
      }
    });
  }, [summary, query, sortKey, sortDir, nameFor]);

  if (!permitted) {
    return (
      <div className="pad">
        <button className="btn btn-plain back" onClick={() => navigate('#/')}>
          ← {t('Sessions')}
        </button>
        <div className="page-head">
          <h1>{t('District console')}</h1>
        </div>
        <p className="notice">{t('This account may not read the district console.')}</p>
      </div>
    );
  }

  const title =
    auth.officer?.scopeLevel === 'national'
      ? t('National console')
      : auth.officer?.scopeLevel === 'sector'
        ? t('Sector console')
        : t('District console');

  const time = (value: string | null) =>
    value ? new Date(value).toLocaleString() : '—';

  const totalLevels = summary?.totals.levels;
  const totalRecords = summary?.totals.attendance ?? 0;

  function toggleSort(next: SortKey) {
    if (next === sortKey) setSortDir((dir) => (dir === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(next);
      setSortDir(next === 'name' ? 'asc' : 'desc');
    }
  }

  return (
    <div className="pad">
      <button className="btn btn-plain back" onClick={() => navigate('#/')}>
        ← {t('Sessions')}
      </button>

      <div className="page-head console-page-head">
        <div>
          <p className="dash-eyebrow">{t('Scoped aggregate')}</p>
          <h1>{title}</h1>
          <p className="muted small">
            {auth.officer?.scopeLabel} ·{' '}
            {t('Read-only view: this device does not store the district dataset.')}
          </p>
        </div>
        <div className="console-actions">
          <button className="btn btn-ghost btn-inline" disabled={busy || exporting} onClick={exportCsv}>
            <Icon name="download" size={16} />
            {exporting ? t('Preparing…') : t('Download CSV')}
          </button>
          <button
            className="btn btn-ghost btn-inline"
            disabled={!summary}
            onClick={() => navigate('#/console/print')}
          >
            <Icon name="file" size={16} />
            {t('Print view')}
          </button>
          <button className="btn btn-plain small" disabled={busy} onClick={load}>
            {busy ? t('Checking…') : t('Refresh')}
          </button>
        </div>
      </div>

      {error && (
        <p className="warn-box" role="alert">
          {t('Could not load the console: {message}', { message: error })}
        </p>
      )}

      {!summary && !error && (
        <div className="console-skeleton" aria-label={t('Loading…')}>
          <span />
          <span />
          <span />
          <span />
        </div>
      )}

      {summary && (
        <>
          <section className="console-kpi-grid" aria-label={t('Console data')}>
            <ConsoleKpi
              icon="layers"
              label={t('Villages in scope')}
              value={summary.totals.villages}
              note={summary.scope === null ? t('National') : t('Scoped')}
            />
            <ConsoleKpi
              icon="users"
              label={t('People registered')}
              value={summary.totals.persons}
              note={t('{n} households', { n: summary.totals.households })}
            />
            <ConsoleKpi
              icon="calendar"
              label={t('Attendance records')}
              value={summary.totals.attendance}
              note={t('{n} changes', { n: summary.totals.changes })}
            />
            <ConsoleKpi
              icon="shield"
              label={t('Verified coverage')}
              value={pct(summary.totals.coverage)}
              note={t('A2 and above')}
              tone={summary.totals.coverage >= 0.9 ? 'good' : 'warn'}
              progress={summary.totals.coverage}
            />
            <ConsoleKpi
              icon="activity"
              label={t('Open audits')}
              value={summary.totals.openAudits}
              note={t('A4 checks')}
              tone={summary.totals.openAudits > 0 ? 'warn' : 'good'}
            />
            <ConsoleKpi
              icon="alert"
              label={t('Flagged villages')}
              value={summary.totals.flagged}
              note={summary.totals.flagged > 0 ? t('Needs a review') : t('None flagged')}
              tone={summary.totals.flagged > 0 ? 'bad' : 'good'}
            />
          </section>

          <section className="card block distribution-card">
            <div className="dash-card-head">
              <div>
                <p className="dash-eyebrow">{t('Attendance by class')}</p>
                <h2 className="console-subtitle">{t('Evidence across the scope')}</h2>
              </div>
              <span className="muted small">
                {t('{n} records', { n: totalRecords })}
              </span>
            </div>

            {totalRecords === 0 ? (
              <p className="muted small">{t('No records yet.')}</p>
            ) : (
              <>
                <div
                  className="level-stack"
                  role="img"
                  aria-label={t('Attestation distribution across {n} records', { n: totalRecords })}
                >
                  {(['A4', 'A3', 'A2', 'A1', 'A0', 'none'] as const).map((level) =>
                    totalLevels && totalLevels[level] > 0 ? (
                      <span
                        key={level}
                        className={`tone-${LEVEL_TONES[level]}`}
                        style={{ flexGrow: totalLevels[level] }}
                        title={`${level === 'none' ? t('No evidence') : level}: ${totalLevels[level]}`}
                      />
                    ) : null,
                  )}
                </div>
                <div className="level-legend">
                  {(['A4', 'A3', 'A2', 'A1', 'A0', 'none'] as const).map((level) =>
                    totalLevels && totalLevels[level] > 0 ? (
                      <span key={level} className="level-key">
                        <i className={`dot tone-${LEVEL_TONES[level]}`} />
                        {level === 'none' ? t('No evidence') : level} · {totalLevels[level]}
                        <em>{pct(totalLevels[level] / totalRecords)}</em>
                      </span>
                    ) : null,
                  )}
                </div>
              </>
            )}
            <p className="muted small distribution-note">
              {t('Records with no evidence are counted, not hidden. Coverage counts A2 and above only.')}
            </p>
          </section>

          <section className="card block console-table-card">
            <div className="console-table-head">
              <div>
                <p className="dash-eyebrow">{t('Villages in scope')}</p>
                <h2 className="console-subtitle">{t('Compare villages')}</h2>
              </div>
              <label className="search-field compact">
                <Icon name="search" size={16} />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={t('Search villages')}
                  aria-label={t('Search villages')}
                />
                {query && (
                  <button
                    type="button"
                    className="search-clear"
                    aria-label={t('Clear search')}
                    onClick={() => setQuery('')}
                  >
                    <Icon name="x" size={14} />
                  </button>
                )}
              </label>
            </div>

            <div className="console-scroll">
              <table className="console-table sortable-table">
                <caption className="sr-only">{t('Console data')}</caption>
                <thead>
                  <tr>
                    <SortHeader label={t('Village')} active={sortKey} dir={sortDir} sortKey="name" onSort={toggleSort} />
                    <SortHeader label={t('People')} active={sortKey} dir={sortDir} sortKey="persons" onSort={toggleSort} numeric />
                    <SortHeader label={t('Households')} active={sortKey} dir={sortDir} sortKey="households" onSort={toggleSort} numeric />
                    <SortHeader label={t('Attendance records')} active={sortKey} dir={sortDir} sortKey="attendance" onSort={toggleSort} numeric />
                    <SortHeader label={t('Verified coverage')} active={sortKey} dir={sortDir} sortKey="coverage" onSort={toggleSort} numeric />
                    <SortHeader label={t('Open audits')} active={sortKey} dir={sortDir} sortKey="openAudits" onSort={toggleSort} numeric />
                    <SortHeader label={t('Last closed audit')} active={sortKey} dir={sortDir} sortKey="accuracy" onSort={toggleSort} numeric />
                    <SortHeader label={t('Flag')} active={sortKey} dir={sortDir} sortKey="flagged" onSort={toggleSort} />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.villageId} className={row.flagged ? 'is-flagged' : undefined}>
                      <th scope="row">
                        <button
                          className="link-button"
                          onClick={() => navigate(`#/console/village/${encodeURIComponent(row.villageId)}`)}
                          title={t('Open the village')}
                        >
                          {nameFor(row.villageId)}
                        </button>
                        <div className="muted small mono">{row.villageId}</div>
                      </th>
                      <td>{row.persons}</td>
                      <td>{row.households}</td>
                      <td>
                        {row.attendance}
                        <div className="muted small level-split">
                          {(['A4', 'A3', 'A2', 'A1', 'A0'] as const)
                            .filter((level) => row.levels[level] > 0)
                            .map((level) => `${row.levels[level]}${level}`)
                            .join(' · ') || '—'}
                        </div>
                      </td>
                      <td className="coverage-cell">
                        <span>{pct(row.coverage)}</span>
                        <Meter
                          value={row.coverage}
                          compact
                          label={t('Verified coverage')}
                          tone={row.coverage >= 0.9 ? 'green' : row.coverage >= 0.5 ? 'gold' : 'amber'}
                        />
                      </td>
                      <td>{row.openAudits}</td>
                      <td>{row.lastClosedAccuracy === null ? t('No audit yet') : accuracy(row.lastClosedAccuracy)}</td>
                      <td>
                        {row.flagged ? (
                          <span className="flag">⚠ {t('Two most recent audits below 90%')}</span>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {rows.length === 0 && (
                <div className="empty-state is-small">
                  <span className="empty-icon" aria-hidden="true">
                    <Icon name="search" size={22} />
                  </span>
                  <strong>{t('No village matches.')}</strong>
                  <button className="btn btn-plain small" onClick={() => setQuery('')}>
                    {t('Clear search')}
                  </button>
                </div>
              )}

              {!summary?.villages?.length && !query && (
                <div className="demo-data">
                  <div className="dash-card-head">
                    <div>
                      <p className="dash-eyebrow">{t('Sample data')}</p>
                      <h2 className="console-subtitle">{t('Example villages (demo)')}</h2>
                    </div>
                    <span className="muted small">{t('Real data appears after sync.')}</span>
                  </div>
                  <ul className="list">
                    {[
                      { id: 'vil_27080101', persons: 45, households: 12, attendance: 40, coverage: 0.89, openAudits: 0, lastClosedAccuracy: null, flagged: false, levels: { A2: 25, A1: 10, A0: 5 } },
                      { id: 'vil_27080102', persons: 38, households: 10, attendance: 32, coverage: 0.84, openAudits: 1, lastClosedAccuracy: 0.72, flagged: false, levels: { A2: 20, A1: 8, A0: 4 } },
                      { id: 'vil_27080201', persons: 52, households: 14, attendance: 48, coverage: 0.92, openAudits: 0, lastClosedAccuracy: null, flagged: false, levels: { A2: 30, A1: 12, A0: 6 } },
                      { id: 'vil_27080301', persons: 40, households: 11, attendance: 35, coverage: 0.81, openAudits: 2, lastClosedAccuracy: 0.85, flagged: true, levels: { A2: 18, A1: 10, A0: 7 } },
                    ].map((row) => {
                      const v = (villages ?? []).find((village) => village.id === row.id);
                      const name = v ? `${v.name} · ${v.cell}, ${v.sector}, ${v.district}` : row.id;
                      return (
                        <li key={row.id} className="row-card demo-row">
                          <span className="row-icon" aria-hidden="true"><Icon name="users" /></span>
                          <div className="row-main">
                            <strong>{name}</strong>
                            <div className="muted small mono">{row.id}</div>
                          </div>
                          <div className="row-side session-side">
                            <span className="count">{row.persons}</span>
                            <span className="session-coverage">{Math.round(row.coverage * 100)}% <em>{t('A2+')}</em></span>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>

            {summary.totals.unscoped > 0 && (
              <p className="muted small">
                {t('Attendance records')}: {summary.totals.unscoped} ·{' '}
                {t('No evidence: {n}', { n: summary.totals.unscoped })}
              </p>
            )}
            {exportError && (
              <p className="warn-box" role="alert">
                {t('Export failed: {message}', { message: exportError })}
              </p>
            )}
            <p className="muted small console-generated">
              {t('Generated {time}', { time: time(summary.generatedAt) })}
            </p>
          </section>
        </>
      )}
    </div>
  );
}

function ConsoleKpi({
  icon,
  label,
  value,
  note,
  tone = 'neutral',
  progress,
}: {
  icon: IconName;
  label: string;
  value: number | string;
  note?: string;
  tone?: 'neutral' | 'good' | 'warn' | 'bad';
  progress?: number;
}) {
  return (
    <div className={`console-kpi-card tone-edge-${tone}`}>
      <span className={`console-kpi-icon tone-${tone === 'neutral' ? 'mid' : tone === 'good' ? 'good' : tone === 'warn' ? 'low' : 'none'}`} aria-hidden="true">
        <Icon name={icon} size={18} />
      </span>
      <span className="console-kpi-label">{label}</span>
      <strong className="console-kpi-number">{value}</strong>
      {note && <span className="muted small">{note}</span>}
      {progress !== undefined && <Meter value={progress} compact label={label} tone={progress >= 0.9 ? 'green' : 'gold'} />}
    </div>
  );
}

function SortHeader({
  label,
  sortKey,
  active,
  dir,
  onSort,
  numeric = false,
}: {
  label: string;
  sortKey: SortKey;
  active: SortKey;
  dir: 'asc' | 'desc';
  onSort: (key: SortKey) => void;
  numeric?: boolean;
}) {
  const isActive = active === sortKey;
  return (
    <th
      scope="col"
      aria-sort={isActive ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={numeric ? 'is-numeric' : undefined}
    >
      <button type="button" className="sort-button" onClick={() => onSort(sortKey)}>
        {label}
        <span className={`sort-caret ${isActive ? 'is-active' : ''}`} aria-hidden="true">
          {isActive && dir === 'asc' ? '▲' : '▼'}
        </span>
      </button>
    </th>
  );
}
