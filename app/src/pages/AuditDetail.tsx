import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import { navigate } from '../lib/router';
import { accuracyOf, closeAudit, recordCheck, ACCURACY_THRESHOLD } from '../lib/audit';
import { classOf, LEVEL_META } from '../lib/attestation';
import { can } from '../lib/auth/session';
import { formatDate } from '../lib/date';
import type { AttestationLevel } from '../db/types';

export function AuditDetail({ auditId }: { auditId: string }) {
  const data = useLiveQuery(async () => {
    const audit = await db.audits.get(auditId);
    if (!audit) return null;
    const checks = await db.auditChecks.where('auditId').equals(auditId).toArray();
    const session = await db.sessions.get(audit.sessionId);
    const people = await db.persons.bulkGet(checks.map((c) => c.personId));
    const attendance = await db.attendance
      .where('sessionId')
      .equals(audit.sessionId)
      .toArray();
    const levels = new Map<string, AttestationLevel>();
    attendance.forEach((a) => levels.set(a.personId, classOf(a)));
    return { audit, checks, session, people, levels };
  }, [auditId]);

  if (data === undefined) return <p className="muted pad">Loading…</p>;
  if (data === null) return <p className="muted pad">Audit not found.</p>;

  const { audit, checks, session, people, levels } = data;
  const result = accuracyOf(checks);
  const decided = checks.filter((c) => c.present !== null).length;
  const isClosed = audit.status === 'closed';
  const mayAudit = can('audit.run');

  async function finish() {
    await closeAudit(audit.id);
    navigate('#/integrity');
  }

  return (
    <div className="pad">
      <button className="btn btn-plain back" onClick={() => navigate('#/integrity')}>
        ← Integrity
      </button>

      <div className="page-head">
        <h1>Spot audit</h1>
        <p className="muted small">
          {session ? formatDate(session.date) : 'Session'} · sample of {checks.length} · seed{' '}
          <span className="mono">{audit.seed}</span>
        </p>
      </div>

      <section className="card block audit-progress">
        <div className="progress-row">
          <span>
            <strong>{decided}</strong>
            <span className="muted">/{checks.length} checked</span>
          </span>
          <span>
            {result ? (
              <strong className={result.accuracy >= ACCURACY_THRESHOLD ? 'ok' : 'bad'}>
                {Math.round(result.accuracy * 100)}% accurate
              </strong>
            ) : (
              <span className="muted small">not started</span>
            )}
          </span>
        </div>
        <div className="progress-track">
          <span
            className="progress-fill"
            style={{ width: `${(decided / Math.max(checks.length, 1)) * 100}%` }}
          />
        </div>
      </section>

      <p className="muted small audit-hint">
        Verify each person independently of the record. The seed reproduces this exact sample, so
        the audit can be re-run by someone else.
      </p>

      <ul className="list">
        {checks.map((check) => {
          const person = people.find((p) => p?.id === check.personId);
          const level = levels.get(check.personId);
          return (
            <li key={check.id}>
              <div className="card audit-person">
                <div className="row-main">
                  <span className="name">
                    {person ? `${person.lastName} ${person.firstName}` : check.personId}
                  </span>
                  <span className="muted small">
                    {person?.householdId.replace(/^hh_/, 'HH ') ?? '—'}
                    {level && (
                      <span className={`pill inline-pill tone-${LEVEL_META[level].tone}`}>
                        {level}
                      </span>
                    )}
                  </span>
                </div>
                <div className="check-buttons">
                  <button
                    className={`btn check-btn ${check.present === true ? 'is-yes' : ''}`}
                    disabled={isClosed || !mayAudit}
                    onClick={() => recordCheck(check, true)}
                    aria-pressed={check.present === true}
                  >
                    Present
                  </button>
                  <button
                    className={`btn check-btn ${check.present === false ? 'is-no' : ''}`}
                    disabled={isClosed || !mayAudit}
                    onClick={() => recordCheck(check, false)}
                    aria-pressed={check.present === false}
                  >
                    Not present
                  </button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      {isClosed ? (
        <p className="muted small">
          Audit closed at {audit.accuracy !== undefined && `${Math.round(audit.accuracy * 100)}%`} accuracy.
        </p>
      ) : !mayAudit ? (
        <p className="notice">
          This account can read the audit but not record checks. Audits are run by sector and
          district officers.
        </p>
      ) : (
        <div className="row-actions">
          <button className="btn btn-solid btn-inline" disabled={decided === 0} onClick={finish}>
            Close audit
          </button>
        </div>
      )}
    </div>
  );
}
