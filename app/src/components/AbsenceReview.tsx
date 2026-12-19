import { useEffect, useMemo, useState } from 'react';
import type { Person, Session } from '../db/types';
import { can, currentOfficer } from '../lib/auth/session';
import {
  describeApiError,
  listFines,
  proposeFine,
  type Fine,
} from '../lib/governance';
import { useT } from '../lib/i18n';
import { toast } from '../lib/toast';
import { Icon } from './Icon';

const DEFAULT_AMOUNT = 5000;
const MIN_AMOUNT = 500;
const MAX_AMOUNT = 5000;

/**
 * Absence review.
 *
 * "Not recorded" is a to-do, not a verdict, so this section never converts a
 * missing scan into a fine. It lists unrecorded, non-exempt participants and
 * asks the officer to confirm, person by person, that the absence was real and
 * unjustified. The proposal then waits for a different officer to decide it.
 */
export function AbsenceReview({
  session,
  persons,
  recordedIds,
  villageId,
  villageLabel,
}: {
  session: Session;
  persons: Person[];
  recordedIds: Set<string>;
  villageId: string;
  villageLabel: string;
}) {
  const t = useT();
  const permitted = can('fine.propose');
  const [fines, setFines] = useState<Fine[] | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [amount, setAmount] = useState(String(DEFAULT_AMOUNT));
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    try {
      const rows = await listFines();
      setFines(rows.filter((fine) => fine.sessionId === session.id));
      setUnavailable(false);
    } catch {
      setUnavailable(true);
    }
  }

  useEffect(() => {
    if (permitted) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.id, permitted]);

  const fined = useMemo(
    () => new Set((fines ?? []).map((fine) => fine.personId)),
    [fines],
  );

  const candidates = useMemo(
    () =>
      persons
        .filter((person) => !recordedIds.has(person.id))
        .filter((person) => !person.exemption || person.exemption === 'none')
        .filter((person) => !fined.has(person.id))
        .sort((a, b) => a.lastName.localeCompare(b.lastName)),
    [persons, recordedIds, fined],
  );

  if (!permitted) return null;

  async function submit(person: Person) {
    setBusy(true);
    setError(null);
    try {
      await proposeFine({
        sessionId: session.id,
        sessionDate: session.date,
        personId: person.id,
        personName: `${person.firstName} ${person.lastName}`,
        villageId,
        reason: reason.trim(),
        amountRwf: Number(amount),
      });
      toast(t('Fine proposed. Another officer must decide it.'), 'info');
      setOpenId(null);
      setReason('');
      setAmount(String(DEFAULT_AMOUNT));
      setConfirmed(false);
      await load();
    } catch (err) {
      setError(describeApiError(err, t('The fine could not be proposed.')));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card block absence-review">
      <div className="section-head outputs-head">
        <div>
          <h2 className="section-title">{t('Absence review')}</h2>
          <p className="muted small">
            {t(
              'A fine is never automatic. Confirm an unjustified absence here and another officer decides it.',
            )}
          </p>
        </div>
        <span className="chip">{candidates.length}</span>
      </div>

      {(fines ?? []).length > 0 && (
        <ul className="plain-list absence-fines">
          {(fines ?? []).map((fine) => (
            <li key={fine.id}>
              <span>
                <strong>{fine.personName}</strong> · RWF {fine.amountRwf.toLocaleString('en-RW')}
              </span>
              <span className={`chip ${fine.status === 'proposed' ? 'chip-open' : fine.status === 'approved' ? 'chip-warn' : 'chip-done'}`}>
                {t(fine.status)}
              </span>
            </li>
          ))}
        </ul>
      )}

      {unavailable ? (
        <p className="muted small">
          {t('Fine proposals need a connection to the server. The session record is unaffected.')}
        </p>
      ) : candidates.length === 0 ? (
        <p className="muted small">
          {t('No unrecorded participant is waiting for an absence review.')}
        </p>
      ) : (
        <ul className="list absence-list">
          {candidates.map((person) => (
            <li key={person.id} className="absence-row">
              <div className="absence-person">
                <span className="person-avatar" aria-hidden="true">
                  {(person.firstName[0] ?? '') + (person.lastName[0] ?? '')}
                </span>
                <div className="row-main">
                  <span className="name">
                    {person.lastName} {person.firstName}
                  </span>
                  <span className="muted small">
                    {person.householdId.replace('hh_', 'HH ')} · {villageLabel}
                  </span>
                </div>
                {openId !== person.id && (
                  <button
                    className="btn btn-ghost btn-compact"
                    onClick={() => {
                      setOpenId(person.id);
                      setReason('');
                      setAmount(String(DEFAULT_AMOUNT));
                      setConfirmed(false);
                      setError(null);
                    }}
                  >
                    {t('Review absence')}
                  </button>
                )}
              </div>

              {openId === person.id && (
                <form
                  className="absence-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (confirmed) void submit(person);
                  }}
                >
                  <div className="absence-form-grid">
                    <label className="field">
                      <span className="field-label">{t('Amount (RWF)')}</span>
                      <input
                        className="input"
                        type="number"
                        min={MIN_AMOUNT}
                        max={MAX_AMOUNT}
                        step={500}
                        required
                        value={amount}
                        onChange={(event) => setAmount(event.target.value)}
                      />
                      <span className="field-hint">
                        {t('Between RWF 500 and RWF 5,000.')}
                      </span>
                    </label>

                    <label className="field">
                      <span className="field-label">{t('Reason')}</span>
                      <input
                        className="input"
                        required
                        maxLength={280}
                        value={reason}
                        placeholder={t('What was checked at the session')}
                        onChange={(event) => setReason(event.target.value)}
                      />
                    </label>
                  </div>

                  <label className="checkline">
                    <input
                      type="checkbox"
                      checked={confirmed}
                      onChange={(event) => setConfirmed(event.target.checked)}
                    />
                    <span>
                      {t(
                        'I checked that this person did not attend and that no approved excuse was recorded.',
                      )}
                    </span>
                  </label>

                  {error && (
                    <p className="field-error" role="alert">
                      {error}
                    </p>
                  )}

                  <div className="gov-row-actions">
                    <button
                      className="btn btn-solid btn-compact"
                      disabled={busy || !confirmed || reason.trim().length < 3}
                    >
                      <Icon name="alert" size={15} />
                      {busy ? t('Proposing…') : t('Propose fine')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-plain btn-compact"
                      onClick={() => setOpenId(null)}
                    >
                      {t('Cancel')}
                    </button>
                  </div>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}

      <p className="muted small section-note">
        {t(
          'A waiver needs a written reason. The statutory maximum is RWF 5,000; the figure is marked for confirmation in the proposal.',
        )}
      </p>
    </section>
  );
}
