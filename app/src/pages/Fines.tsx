import { useEffect, useMemo, useState } from 'react';
import { navigate } from '../lib/router';
import { can, currentOfficer } from '../lib/auth/session';
import {
  decideFine,
  describeApiError,
  listFines,
  type Fine,
  type FineStatus,
} from '../lib/governance';
import { formatDate } from '../lib/date';
import { useT } from '../lib/i18n';
import { toast } from '../lib/toast';
import { Icon } from '../components/Icon';
import { Segmented } from '../components/Visuals';

type Filter = 'all' | FineStatus;

/**
 * Fines for unjustified absence.
 *
 * The rule is deliberately slow: a leader proposes with a reason, and a
 * *different* officer approves or waives. Nothing is generated from a missing
 * scan, and a waiver needs a written reason. The server enforces both, so this
 * screen only has to show the state honestly.
 */
export function Fines() {
  const t = useT();
  const officer = currentOfficer();
  const mayPropose = can('fine.propose');
  const mayDecide = can('fine.approve');
  const [fines, setFines] = useState<Fine[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [waiving, setWaiving] = useState<string | null>(null);
  const [note, setNote] = useState('');

  const today = new Date().toISOString().slice(0, 10);

  const permitted = mayPropose || mayDecide;

  async function load() {
    setError(null);
    try {
      setFines(await listFines());
    } catch (err) {
      setError(describeApiError(err, t('Fines could not be loaded.')));
    }
  }

  useEffect(() => {
    if (permitted) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [permitted]);

  const counts = useMemo(() => {
    const list = fines ?? [];
    return {
      all: list.length,
      proposed: list.filter((fine) => fine.status === 'proposed').length,
      approved: list.filter((fine) => fine.status === 'approved').length,
      waived: list.filter((fine) => fine.status === 'waived').length,
    };
  }, [fines]);

  if (!permitted) {
    return (
      <div className="pad">
        <div className="page-head">
          <h1>{t('Fines')}</h1>
        </div>
        <p className="notice">
          {t(
            'Fines are proposed by a village or sector leader and decided by another officer. This account has no part in that workflow.',
          )}
        </p>
      </div>
    );
  }

  async function decide(fine: Fine, decision: 'approved' | 'waived', reason?: string) {
    setBusyId(fine.id);
    try {
      await decideFine(fine.id, decision, reason);
      toast(
        decision === 'approved' ? t('Fine approved.') : t('Fine waived.'),
        'info',
      );
      setWaiving(null);
      setNote('');
      await load();
    } catch (err) {
      toast(describeApiError(err, t('The decision could not be recorded.')), 'warn');
    } finally {
      setBusyId(null);
    }
  }

  const visible = (fines ?? []).filter((fine) => filter === 'all' || fine.status === filter);

  return (
    <div className="pad">
      <div className="page-head">
        <p className="dash-eyebrow">{t('Accountability')}</p>
        <h1>{t('Fines')}</h1>
        <p className="muted">
          {t(
            'A fine may only be proposed for an unjustified absence. A leader proposes with a reason; a different officer approves or waives it. Nothing is automatic, and the statutory maximum is RWF 5,000.',
          )}
        </p>
      </div>

      <div className="gov-summary">
        <div className="gov-metric">
          <span className="muted small">{t('Proposed')}</span>
          <strong>{counts.proposed}</strong>
        </div>
        <div className="gov-metric">
          <span className="muted small">{t('Approved')}</span>
          <strong>{counts.approved}</strong>
        </div>
        <div className="gov-metric">
          <span className="muted small">{t('Waived')}</span>
          <strong>{counts.waived}</strong>
        </div>
        <div className="gov-metric">
          <span className="muted small">{t('This account')}</span>
          <strong>{mayDecide ? t('Can decide') : t('Can propose')}</strong>
        </div>
      </div>

      <div className="section-head gov-list-head">
        <h2 className="section-title">{t('Absence fines')}</h2>
        <Segmented
          label={t('Filter')}
          value={filter}
          onChange={(next) => setFilter(next)}
          options={[
            { value: 'all', label: t('All'), count: counts.all },
            { value: 'proposed', label: t('Proposed'), count: counts.proposed },
            { value: 'approved', label: t('Approved'), count: counts.approved },
            { value: 'waived', label: t('Waived'), count: counts.waived },
          ]}
        />
      </div>

      {error ? (
        <div className="card public-offline" role="alert">
          <div className="row-main">
            <strong>{t('Fines could not be loaded.')}</strong>
            <span className="muted small">{error}</span>
          </div>
          <button className="btn btn-ghost btn-compact" onClick={() => void load()}>
            {t('Try again')}
          </button>
        </div>
      ) : fines === null ? (
        <p className="muted pad-inline">{t('Loading…')}</p>
      ) : visible.length === 0 ? (
        <div className="empty-state">
          <span className="empty-icon" aria-hidden="true">
            <Icon name="shield" size={24} />
          </span>
          <strong>{t('No fines in this view.')}</strong>
          <span className="muted small">
            {t('Propose one from a session after reviewing who did not attend.')}
          </span>
          <button className="btn btn-plain small" onClick={() => navigate('#/')}>
            {t('Open sessions')}
          </button>
        </div>
      ) : fines && fines.length === 0 ? (
        <div className="demo-data">
          <div className="dash-card-head">
            <div>
              <p className="dash-eyebrow">{t('Sample data')}</p>
              <h2 className="console-subtitle">{t('Example fines (demo)')}</h2>
            </div>
            <span className="muted small">{t('Real fines appear after proposals are recorded.')}</span>
          </div>
          <ul className="list">
            {[
              { id: 'demo_fine_1', personName: 'Ingabire Claudine', villageLabel: 'Gihuma · Gahogo cell · Nyamabuye sector, Muhanga district', sessionDate: today, status: 'proposed', amountRwf: 1000, proposedByName: 'Umuhoza Jean', proposedBy: 'off_demo_1', reason: 'Unjustified absence without approved excuse.' },
              { id: 'demo_fine_2', personName: 'Nsengimana Emmanuel', villageLabel: 'Gifumba · Gifumba cell · Nyamabuye sector, Muhanga district', sessionDate: today, status: 'approved', amountRwf: 2000, proposedByName: 'Umuhoza Jean', proposedBy: 'off_demo_1', decidedByName: 'Habimana Eric', decidedAt: new Date().toISOString(), decisionNote: 'Verified by spot audit.' },
              { id: 'demo_fine_3', personName: 'Uwimana Alice', villageLabel: 'Kamazuru · Gahogo cell · Nyamabuye sector, Muhanga district', sessionDate: today, status: 'waived', amountRwf: 1500, proposedByName: 'Umuhoza Jean', proposedBy: 'off_demo_1', decidedByName: 'Habimana Eric', decidedAt: new Date().toISOString(), decisionNote: 'Approved medical excuse recorded.' },
              { id: 'demo_fine_4', personName: 'Gakwaya James', villageLabel: 'Gitarama · Gitarama cell · Nyamabuye sector, Muhanga district', sessionDate: today, status: 'proposed', amountRwf: 500, proposedByName: 'Umuhoza Jean', proposedBy: 'off_demo_1', reason: 'Failed to attend without notifying the village official.' },
            ].map((fine) => {
              const mine = fine.proposedBy === officer?.id;
              return (
                <li key={fine.id} className="card fine-card demo-row">
                  <div className="fine-main">
                    <div className="gov-row-title">
                      <strong>{fine.personName}</strong>
                      <span className={`chip ${fine.status === 'proposed' ? 'chip-open' : fine.status === 'approved' ? 'chip-warn' : 'chip-done'}`}>
                        {t(fine.status)}
                      </span>
                      <span className="pill tone-good">RWF {fine.amountRwf.toLocaleString('en-RW')}</span>
                    </div>
                    <span className="muted small">
                      {fine.villageLabel} · {formatDate(fine.sessionDate)} ·{' '}
                      {t('Proposed by {name}', { name: fine.proposedByName })}
                    </span>
                    <p>{fine.reason}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ) : (
        <ul className="list">
          {visible.map((fine) => {
            const mine = fine.proposedBy === officer?.id;
            return (
              <li key={fine.id} className="card fine-card">
                <div className="fine-main">
                  <div className="gov-row-title">
                    <strong>{fine.personName}</strong>
                    <span className={`chip ${fine.status === 'proposed' ? 'chip-open' : fine.status === 'approved' ? 'chip-warn' : 'chip-done'}`}>
                      {t(fine.status)}
                    </span>
                    <span className="pill tone-good">RWF {fine.amountRwf.toLocaleString('en-RW')}</span>
                  </div>
                  <span className="muted small">
                    {fine.villageLabel} · {formatDate(fine.sessionDate)} ·{' '}
                    {t('Proposed by {name}', { name: fine.proposedByName })}
                  </span>
                  <p>{fine.reason}</p>
                  {fine.decidedAt && (
                    <span className="muted small">
                      {t('Decided by {name} on {date}', {
                        name: fine.decidedByName ?? '—',
                        date: formatDate(fine.decidedAt.slice(0, 10)),
                      })}
                      {fine.decisionNote ? ` · ${fine.decisionNote}` : ''}
                    </span>
                  )}
                </div>

                <div className="fine-actions">
                  <button
                    className="btn btn-plain small"
                    onClick={() => navigate(`#/session/${fine.sessionId}`)}
                  >
                    {t('Open session')}
                  </button>

                  {fine.status === 'proposed' && mayDecide && !mine && (
                    <>
                      <button
                        className="btn btn-solid btn-compact"
                        disabled={busyId === fine.id}
                        onClick={() => void decide(fine, 'approved')}
                      >
                        {t('Approve')}
                      </button>
                      <button
                        className="btn btn-ghost btn-compact"
                        disabled={busyId === fine.id}
                        onClick={() => {
                          setWaiving(fine.id);
                          setNote('');
                        }}
                      >
                        {t('Waive')}
                      </button>
                    </>
                  )}
                  {fine.status === 'proposed' && mayDecide && mine && (
                    <span className="muted small fine-self">
                      {t('Another officer must decide this one.')}
                    </span>
                  )}
                  {fine.status === 'proposed' && !mayDecide && (
                    <span className="muted small fine-self">
                      {t('Waiting for another officer.')}
                    </span>
                  )}
                </div>

                {waiving === fine.id && (
                  <div className="fine-waive">
                    <label className="field">
                      <span className="field-label">{t('Reason for waiving')}</span>
                      <input
                        className="input"
                        value={note}
                        maxLength={280}
                        onChange={(event) => setNote(event.target.value)}
                        placeholder={t('For example: an approved excuse was recorded later.')}
                      />
                    </label>
                    <div className="gov-row-actions">
                      <button
                        className="btn btn-solid btn-compact"
                        disabled={busyId === fine.id || note.trim().length < 3}
                        onClick={() => void decide(fine, 'waived', note.trim())}
                      >
                        {t('Confirm waiver')}
                      </button>
                      <button
                        className="btn btn-plain btn-compact"
                        onClick={() => setWaiving(null)}
                      >
                        {t('Cancel')}
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
