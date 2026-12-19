import { useMemo, useRef, useState } from 'react';
import { db } from '../db/db';
import { villageById } from '../db/geography';
import { can, currentOfficer } from '../lib/auth/session';
import { parseCsv } from '../lib/csv';
import { analyzeRoster, commitRoster, templateCsv, type ImportPlan } from '../lib/roster';
import { checkFeed, useFeedState } from '../lib/feed';
import { useT } from '../lib/i18n';
import { navigate } from '../lib/router';
import { toast } from '../lib/toast';
import { Icon } from '../components/Icon';
import { VillagePicker } from '../components/VillagePicker';

type IssueFilter = 'all' | 'error' | 'warning';

/**
 * Roster import.
 *
 * Validation is the feature: a missing name or sex blocks the import, while a
 * missing national ID or phone is a warning. The preview exists so an officer
 * sees the plan before writing anything to the device.
 */
export function Import() {
  const t = useT();
  const fileRef = useRef<HTMLInputElement>(null);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [fileName, setFileName] = useState('');
  const [result, setResult] = useState<{ inserted: number; households: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [issueFilter, setIssueFilter] = useState<IssueFilter>('all');
  const feed = useFeedState();
  const officer = currentOfficer();
  const [villageId, setVillageId] = useState(() => officer?.villages?.[0] ?? '');
  const village = villageId ? villageById(villageId) : undefined;

  const issues = useMemo(() => {
    if (!plan) return [];
    if (issueFilter === 'all') return plan.issues;
    return plan.issues.filter((issue) => issue.severity === issueFilter);
  }, [plan, issueFilter]);

  const preview = useMemo(
    () => (plan ? plan.persons.filter((person) => !person.skip).slice(0, 5) : []),
    [plan],
  );

  if (!can('roster.import')) {
    return (
      <div className="pad">
        <button className="btn btn-plain back" onClick={() => navigate('#/')}>
          ← {t('Sessions')}
        </button>
        <div className="page-head">
          <h1>{t('Import roster')}</h1>
        </div>
        <p className="notice">
          {t(
            'Bulk import is a sector- and district-level operation (Annex B). This account cannot replace a village roster; a village official receives updates through sync.',
          )}
        </p>
      </div>
    );
  }

  async function ingest(file: File) {
    setResult(null);
    const text = await file.text();
    const existing = await db.persons.toArray();
    setPlan(analyzeRoster(parseCsv(text), existing));
    setFileName(file.name);
    setIssueFilter('all');
  }

  async function commit() {
    if (!plan || !village) return;
    setBusy(true);
    const res = await commitRoster(plan, village.id);
    setResult(res);
    setPlan(null);
    setBusy(false);
    toast(t('Imported {n} people.', { n: res.inserted }));
  }

  function downloadTemplate() {
    const blob = new Blob([templateCsv()], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'umuganda-roster-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  const step = result ? 3 : plan ? 2 : 1;

  return (
    <div className="pad">
      <button className="btn btn-plain back" onClick={() => navigate('#/')}>
        ← {t('Sessions')}
      </button>

      <div className="page-head console-page-head">
        <div>
          <p className="dash-eyebrow">{t('Roster')}</p>
          <h1>{t('Import roster')}</h1>
          <p className="muted small">
            {t('Load a village roster from CSV. Rows are validated before anything is written.')}
          </p>
        </div>
        <button className="btn btn-ghost btn-inline" onClick={() => navigate('#/feeds')}>
          <Icon name="layers" size={16} />
          {t('Roster feeds')}
        </button>
      </div>

      <ol className="stepper" aria-label={t('Import steps')}>
        {[
          { n: 1, label: t('Upload') },
          { n: 2, label: t('Review') },
          { n: 3, label: t('Done') },
        ].map((entry) => (
          <li
            key={entry.n}
            className={`step ${step === entry.n ? 'is-current' : ''} ${step > entry.n ? 'is-done' : ''}`}
            aria-current={step === entry.n ? 'step' : undefined}
          >
            <span className="step-number">{step > entry.n ? <Icon name="check" size={15} /> : entry.n}</span>
            <span className="step-label">{entry.label}</span>
          </li>
        ))}
      </ol>

      <section className="card block feed-card" aria-live="polite">
        <div className="page-head console-head">
          <h2>{t('Scheduled roster feed')}</h2>
          <button
            className="btn btn-plain small"
            disabled={feed.status === 'checking'}
            onClick={() => void checkFeed(true)}
          >
            {feed.status === 'checking' ? t('Checking…') : t('Apply now')}
          </button>
        </div>
        <p className="muted small">
          {t('The feed adds new households only. It never overwrites a local edit.')}
        </p>
        {feed.version !== null && (
          <p className="muted small">
            {t('Version {version} · checked {time}', {
              version: feed.version,
              time: feed.checkedAt ? new Date(feed.checkedAt).toLocaleString() : '—',
            })}
          </p>
        )}
        {feed.status === 'applied' && (
          <p className="notice">{t('New people added: {n}', { n: feed.applied })}</p>
        )}
        {feed.status === 'failed' && feed.message && (
          <p className="warn-box" role="alert">
            {t('Feed check failed: {message}', { message: feed.message })}
          </p>
        )}
      </section>

      {result && (
        <section className="card block result done-card">
          <span className="done-icon" aria-hidden="true">
            <Icon name="check" size={26} />
          </span>
          <div>
            <strong>{t('Imported {n} people', { n: result.inserted })}</strong>{' '}
            <span className="muted">
              {t('across {n} households', { n: result.households })}.
            </span>
          </div>
          <button className="btn btn-plain small" onClick={() => navigate('#/people')}>
            {t('View people')} →
          </button>
        </section>
      )}

      {!plan && (
        <section className="card block import-target">
          <div className="section-head">
            <div>
              <h2 className="section-title">{t('Target village')}</h2>
              <p className="muted small">
                {t(
                  'The imported roster is attached to this village. Households keep their identity across imports.',
                )}
              </p>
            </div>
          </div>
          <VillagePicker
            villages={officer?.villages ?? null}
            value={villageId}
            onChange={setVillageId}
          />
        </section>
      )}

      {!plan && (
        <div
          className={`dropzone ${dragging ? 'is-over' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const f = e.dataTransfer.files?.[0];
            if (f) void ingest(f);
          }}
        >
          <span className="dropzone-icon" aria-hidden="true">
            <Icon name="upload" size={26} />
          </span>
          <p>
            <strong>{t('Drop a CSV here')}</strong> {t('or')}
          </p>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void ingest(f);
            }}
          />
          <button className="btn btn-solid btn-inline" onClick={() => fileRef.current?.click()}>
            {t('Choose file')}
          </button>
          <p className="muted small">
            {t('Expected columns')}: household_code, first_name, last_name, sex, birth_year,
            national_id, msisdn, disability, exemption, head
          </p>
          <div className="dropzone-actions">
            <button className="btn btn-plain small" onClick={downloadTemplate}>
              <Icon name="download" size={15} />
              {t('Download template')}
            </button>
            <button className="btn btn-plain small" onClick={() => navigate('#/feeds')}>
              {t('Publish a feed (sector or district)')} →
            </button>
          </div>
        </div>
      )}

      {!plan && !dragging && (
        <div className="demo-data">
          <div className="dash-card-head">
            <div>
              <p className="dash-eyebrow">{t('Sample data')}</p>
              <h2 className="console-subtitle">{t('Example import preview (demo)')}</h2>
            </div>
            <span className="muted small">{t('Real rows appear after you drop a CSV file.')}</span>
          </div>
          <div className="csv-preview">
            <p className="sheet-label">{t('Preview')}</p>
            <div className="console-scroll">
              <table className="console-table">
                <caption className="sr-only">{t('Preview')}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t('Name')}</th>
                    <th scope="col">{t('Household')}</th>
                    <th scope="col">{t('Sex')}</th>
                    <th scope="col">{t('National ID')}</th>
                    <th scope="col">{t('Phone')}</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    { firstName: 'Claudine', lastName: 'Ingabire', householdId: 'hh_demo_1', sex: 'F', nationalId: '1198470012345678', msisdn: '0788100203' },
                    { firstName: 'Jean', lastName: 'Ingabire', householdId: 'hh_demo_1', sex: 'M', nationalId: '1198070056781234', msisdn: '0788100204' },
                    { firstName: 'Emmanuel', lastName: 'Nsengimana', householdId: 'hh_demo_2', sex: 'M', nationalId: null, msisdn: '0788100205' },
                    { firstName: 'Alice', lastName: 'Uwimana', householdId: 'hh_demo_3', sex: 'F', nationalId: '1199070012345678', msisdn: '0788100206' },
                  ].map((person) => (
                    <tr key={`${person.householdId}-${person.firstName}`}>
                      <th scope="row">{person.lastName} {person.firstName}</th>
                      <td>{person.householdId.replace(/^hh_/, 'HH ')}</td>
                      <td>{person.sex}</td>
                      <td>{person.nationalId ?? t('—')}</td>
                      <td>{person.msisdn ?? t('—')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {plan && (
        <section className="card block plan-card">
          <div className="plan-head">
            <div>
              <p className="dash-eyebrow">{t('Review')}</p>
              <strong>{fileName}</strong>
              <span className="muted small"> · {t('{n} rows', { n: plan.stats.rows })}</span>
            </div>
            <button className="btn btn-plain small" onClick={() => setPlan(null)}>
              {t('Choose another file')}
            </button>
          </div>

          <div className="plan-stats">
            <Stat label={t('to add')} value={plan.stats.add} tone="good" />
            <Stat label={t('skipped')} value={plan.stats.skip} tone={plan.stats.skip ? 'warn' : 'mute'} />
            <Stat label={t('households')} value={plan.stats.households} tone="mute" />
            <Stat label={t('errors')} value={plan.stats.errors} tone={plan.stats.errors ? 'bad' : 'mute'} />
            <Stat label={t('warnings')} value={plan.stats.warnings} tone={plan.stats.warnings ? 'warn' : 'mute'} />
          </div>

          <div className="import-progress" aria-hidden="true">
            {plan.stats.errors > 0 && (
              <span className="is-error" style={{ flexGrow: plan.stats.errors }} />
            )}
            {plan.stats.skip > 0 && (
              <span className="is-skip" style={{ flexGrow: plan.stats.skip }} />
            )}
            <span className="is-good" style={{ flexGrow: plan.stats.add }} />
          </div>

          <p className={plan.stats.errors > 0 ? 'warn-box' : 'ok-box'}>
            {plan.stats.errors > 0
              ? t('{n} row(s) cannot be imported until the errors are fixed.', {
                  n: plan.stats.errors,
                })
              : t('{n} people are ready to import.', { n: plan.stats.add })}
          </p>

          {preview.length > 0 && (
            <div className="csv-preview">
              <p className="sheet-label">{t('Preview')}</p>
              <div className="console-scroll">
                <table className="console-table">
                  <caption className="sr-only">{t('Preview')}</caption>
                  <thead>
                    <tr>
                      <th scope="col">{t('Name')}</th>
                      <th scope="col">{t('Household')}</th>
                      <th scope="col">{t('Sex')}</th>
                      <th scope="col">{t('National ID')}</th>
                      <th scope="col">{t('Phone')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.map((person) => (
                      <tr key={`${person.row}-${person.householdId}`}>
                        <th scope="row">
                          {person.lastName} {person.firstName}
                        </th>
                        <td>{person.householdId.replace(/^hh_/, 'HH ')}</td>
                        <td>{person.sex}</td>
                        <td>{person.nationalId ?? t('—')}</td>
                        <td>{person.msisdn ?? t('—')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {plan.persons.filter((person) => !person.skip).length > preview.length && (
                <p className="muted small">
                  {t('…and {n} more.', {
                    n: plan.persons.filter((person) => !person.skip).length - preview.length,
                  })}
                </p>
              )}
            </div>
          )}

          {plan.issues.length > 0 && (
            <>
              <div className="issue-head">
                <p className="sheet-label">{t('Issues')}</p>
                <div className="issue-filters" role="group" aria-label={t('Filter issues')}>
                  {(
                    [
                      ['all', t('All'), plan.issues.length],
                      ['error', t('Errors'), plan.stats.errors],
                      ['warning', t('Warnings'), plan.stats.warnings],
                    ] as const
                  ).map(([value, label, count]) => (
                    <button
                      key={value}
                      type="button"
                      className="mini-filter"
                      aria-pressed={issueFilter === value}
                      onClick={() => setIssueFilter(value)}
                    >
                      {label} <span>{count}</span>
                    </button>
                  ))}
                </div>
              </div>

              {issues.length === 0 ? (
                <p className="muted small">{t('No issues in this filter.')}</p>
              ) : (
                <ul className="issues">
                  {issues.slice(0, 80).map((iss, i) => (
                    <li key={i} className={`issue issue-${iss.severity}`}>
                      <span className="issue-row">{iss.row === 0 ? '—' : `L${iss.row}`}</span>
                      <span>{iss.message}</span>
                    </li>
                  ))}
                </ul>
              )}
              {issues.length > 80 && (
                <p className="muted small">{t('…and {n} more.', { n: issues.length - 80 })}</p>
              )}
            </>
          )}

          <div className="row-actions">
            <button className="btn btn-plain" onClick={() => setPlan(null)}>
              {t('Discard')}
            </button>
            <button
              className="btn btn-solid btn-inline"
              disabled={busy || !village || plan.stats.errors > 0 || plan.stats.add === 0}
              onClick={commit}
            >
              {plan.stats.errors > 0
                ? t('Fix errors to import')
                : t('Import {n} people', { n: plan.stats.add })}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className={`plan-stat tone-text-${tone}`}>
      <span className="plan-stat-value">{value}</span>
      <span className="muted small">{label}</span>
    </div>
  );
}
