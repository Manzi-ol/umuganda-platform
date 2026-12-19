import { useRef, useState } from 'react';
import { db, newId } from '../db/db';
import { attendanceHash } from '../lib/attendance';
import { blocksA2, classOf, LEVEL_META, peerEvidence } from '../lib/attestation';
import { actorId, can, currentOfficer } from '../lib/auth/session';
import { enqueue, prepareDelete, prepareUpsert } from '../lib/sync/outbox';
import { recordWorkOutput } from '../lib/work';
import { useSheetFocus } from '../lib/focus';
import { useT } from '../lib/i18n';
import type {
  AttestationLevel,
  Attendance,
  Channel,
  Evidence,
  Person,
  Session,
} from '../db/types';

interface Props {
  person: Person;
  session: Session;
  existing?: Attendance;
  /** Village roster, used to pick the two A1 confirmers. */
  roster: Person[];
  onClose: () => void;
}

const UNITS = ['metres', 'square metres', 'trees', 'sacks', 'tonnes', 'hours'];

type Step = 'levels' | 'peers' | 'work';

/**
 * Capture sheet.
 *
 * A0 is a self-declaration. A1 is peer attestation and refuses to record
 * without two distinct co-present confirmers. A2 is official attestation,
 * written under a different actor from the capture actor (Annex D rule 2).
 * A3 links the participant to a measured work output.
 */
export function RecordSheet({ person, session, existing, roster, onClose }: Props) {
  const t = useT();
  const sheetRef = useRef<HTMLDivElement>(null);
  useSheetFocus(sheetRef, onClose);
  const [saving, setSaving] = useState(false);
  const [step, setStep] = useState<Step>('levels');
  const [peerIds, setPeerIds] = useState<string[]>([]);
  const [peerQuery, setPeerQuery] = useState('');
  const [task, setTask] = useState('');
  const [site, setSite] = useState('');
  const [quantity, setQuantity] = useState('');
  const [unit, setUnit] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const hasPhone = Boolean(person.msisdn);
  const currentClass = existing ? classOf(existing) : null;
  const exemptionLabel = (value?: string) =>
    value && value !== 'none' ? t(value.charAt(0).toUpperCase() + value.slice(1)) : '';

  const officer = currentOfficer();
  const officerId = actorId();
  const canCapture = can('attendance.capture');
  const canAttest = can('attendance.attest');
  const canWork = can('work.capture');
  // Annex D rule 2: a different officer must perform A2.
  const a2Blocked = existing ? blocksA2(existing, officerId) : false;
  const a2Disabled = !canAttest || a2Blocked;

  const candidates = roster
    .filter((p) => p.id !== person.id)
    .filter((p) => {
      const q = peerQuery.trim().toLowerCase();
      if (!q) return true;
      return `${p.firstName} ${p.lastName}`.toLowerCase().includes(q);
    })
    .sort((a, b) => a.lastName.localeCompare(b.lastName));

  async function persist(opts: {
    level: AttestationLevel;
    evidence: Evidence[];
    assisted: boolean;
    channel: Channel;
    peers?: string[];
    attestedBy?: string;
  }) {
    setSaving(true);
    setError(null);

    const now = new Date().toISOString();
    const createdAt = existing?.createdAt ?? now;

    const hash = await attendanceHash({
      personId: person.id,
      sessionId: session.id,
      level: opts.level,
      channel: opts.channel,
      attestedBy: opts.attestedBy,
      createdAt,
      peers: opts.peers,
    });

    const row: Attendance = {
      id: existing?.id ?? newId('att'),
      sessionId: session.id,
      villageId: session.villageId,
      personId: person.id,
      channel: opts.channel,
      level: opts.level,
      attestedBy: opts.attestedBy,
      attestedAt: opts.attestedBy ? now : undefined,
      assisted: opts.assisted,
      capturedBy: officerId,
      createdAt,
      syncState: 'pending',
      hash,
      evidence: opts.evidence,
    };

    try {
      await db.transaction(
        'rw',
        [db.attendance, db.audit, db.outbox, db.syncMeta],
        async () => {
          await db.attendance.put(row);
          await enqueue(prepareUpsert('attendance', row.id, row));
          await db.audit.add({
            id: newId('aud'),
            actor: officerId,
            action: existing ? 'attendance.update' : 'attendance.create',
            entity: 'attendance',
            entityId: row.id,
            at: now,
            meta: {
              level: opts.level,
              channel: opts.channel,
              assisted: opts.assisted,
              peers: opts.peers,
            },
          });
        },
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Could not record attendance.'));
      setSaving(false);
    }
  }

  async function recordBasic(level: 'A0' | 'A2') {
    const now = new Date().toISOString();
    if (level === 'A0') {
      await persist({
        level,
        // A self-declaration is evidence by the participant. When a facilitator
        // records it on someone else's behalf, the officer is the actor.
        evidence: [{ level, actorId: hasPhone ? person.id : officerId, at: now }],
        assisted: !hasPhone,
        channel: hasPhone ? 'ussd' : 'agent',
      });
      return;
    }

    if (a2Blocked) {
      setError(
        t('A different officer must attest this record'),
      );
      return;
    }

    await persist({
      level,
      evidence: [{ level, actorId: officerId, at: now }],
      assisted: true,
      channel: 'agent',
      attestedBy: officerId,
    });
  }

  async function recordPeers() {
    const evidence = peerEvidence(peerIds);
    if (!evidence) {
      setError(t('Peer attestation needs two different participants.'));
      return;
    }
    await persist({
      level: 'A1',
      evidence,
      assisted: true,
      channel: 'agent',
      peers: peerIds,
    });
  }

  async function saveWorkOutput() {
    setError(null);
    const value = Number(quantity);
    if (!task.trim() || !site.trim()) {
      setError(t('Describe the task and the site.'));
      return;
    }
    if (!Number.isFinite(value) || value <= 0) {
      setError(t('Enter a measured quantity above zero.'));
      return;
    }
    if (!unit.trim()) {
      setError(t('Enter a unit (metres, trees, sacks…).'));
      return;
    }

    setSaving(true);
    try {
      await recordWorkOutput({
        session,
        person,
        task,
        site,
        quantity: value,
        unit,
        note,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Could not record the work output.'));
      setSaving(false);
    }
  }

  function togglePeer(id: string) {
    setError(null);
    setPeerIds((current) => {
      if (current.includes(id)) return current.filter((x) => x !== id);
      if (current.length >= 2) return current;
      return [...current, id];
    });
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        ref={sheetRef}
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={t('Record attendance for {name}', { name: `${person.firstName} ${person.lastName}` })}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-grip" />
        <h2 className="sheet-title">
          {person.firstName} {person.lastName}
        </h2>
        <p className="muted small">
          {t('Household {code}', { code: person.householdId.replace('hh_', '') })} ·{' '}
          {hasPhone ? person.msisdn : t('no registered phone')}
          {person.exemption && person.exemption !== 'none' && (
            <span className="chip chip-warn">
              {t('Exempt: {value}', { value: exemptionLabel(person.exemption) })}
            </span>
          )}
        </p>

        {currentClass && (
          <p className="muted small">
            {t('Currently recorded at {level}. Recording again replaces that attestation.', {
              level: currentClass,
            })}
          </p>
        )}

        {person.exemption && person.exemption !== 'none' && (
          <p className="notice">
            {t(
              'Marked exempt ({value}). Attendance is voluntary and will be reported separately, not counted as present or absent.',
              { value: exemptionLabel(person.exemption) },
            )}
          </p>
        )}

        {step === 'levels' && (
          <>
            <p className="sheet-label">{t('How was presence verified?')}</p>

            {officer && (
              <p className="muted small">
                {t('Recording as {name}. Evidence is attributed to this officer.', {
                  name: officer.name,
                })}
              </p>
            )}

            {!canCapture && (
              <p className="notice">
                {can('attendance.attest') || can('work.capture')
                  ? t(
                      'A0 and A1 are captured by the village official. You can attest A2 or record A3 work below.',
                    )
                  : t(
                      'This role reads the roster but does not capture attendance. Sign in as the village official for this village.',
                    )}
              </p>
            )}

            <div className="sheet-actions">
              <button
                className="btn btn-ghost"
                disabled={saving || !canCapture}
                onClick={() => recordBasic('A0')}
              >
                <strong>{LEVEL_META.A0.short}</strong>
                <span>{t(LEVEL_META.A0.label)}</span>
                <em>
                  {hasPhone ? t('Participant on own phone') : t('Facilitator records declaration')}
                </em>
              </button>
              <button
                className="btn btn-ghost"
                disabled={saving || !canCapture}
                onClick={() => setStep('peers')}
              >
                <strong>{LEVEL_META.A1.short}</strong>
                <span>{t(LEVEL_META.A1.label)}</span>
                <em>{t('Two co-present participants confirm')}</em>
              </button>
              <button
                className="btn btn-solid"
                disabled={saving || a2Disabled}
                onClick={() => recordBasic('A2')}
              >
                <strong>{LEVEL_META.A2.short}</strong>
                <span>{t(LEVEL_META.A2.label)}</span>
                <em>
                  {a2Blocked
                    ? t('A different officer must attest this record')
                    : t('Attested by {name}', { name: officer?.name ?? '' })}
                </em>
              </button>
            </div>

            {a2Blocked && (
              <p className="muted small">
                {t(
                  "You captured this person's self-declaration, so Annex D rule 2 prevents you from also giving it official attestation. Ask another officer to sign in.",
                )}
              </p>
            )}

            <p className="sheet-label sheet-label-spaced">{t('Or link a measured output')}</p>
            <div className="sheet-actions">
              <button
                className="btn btn-ghost"
                disabled={saving || !canWork}
                onClick={() => setStep('work')}
              >
                <strong>{LEVEL_META.A3.short}</strong>
                <span>{t(LEVEL_META.A3.label)}</span>
                <em>{t('Task, site and quantity recorded by the official')}</em>
              </button>
            </div>

            {existing && canCapture && (
              <button className="btn btn-danger-text" disabled={saving} onClick={remove}>
                {t('Remove record')}
              </button>
            )}

            <button className="btn btn-plain" onClick={onClose}>
              {t('Cancel')}
            </button>
          </>
        )}

        {step === 'peers' && (
          <>
            <p className="sheet-label">{t('Two co-present participants')}</p>
            <p className="muted small">
              {t('A1 is a peer attestation. Both confirmers must be different people who were present.')}
            </p>

            <input
              className="input"
              type="search"
              placeholder={t('Search participants')}
              aria-label={t('Search participants')}
              value={peerQuery}
              onChange={(e) => setPeerQuery(e.target.value)}
            />

            <div className="peer-pick">
              {candidates.map((p) => {
                const checked = peerIds.includes(p.id);
                return (
                  <label key={p.id} className="check peer-row">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!checked && peerIds.length >= 2}
                      onChange={() => togglePeer(p.id)}
                    />
                    <span>
                      {p.lastName} {p.firstName}
                      <em className="muted small">
                        {' '}
                        · {p.householdId.replace('hh_', 'HH ')}
                      </em>
                    </span>
                  </label>
                );
              })}
              {candidates.length === 0 && <p className="muted small">{t('No matching participant.')}</p>}
            </div>

            {error && <p className="field-error">{error}</p>}

            <p className="muted small">
              {t('{n} of 2 selected. Both confirmations are stored as evidence.', { n: peerIds.length })}
            </p>

            <div className="row-actions">
              <button className="btn btn-plain" disabled={saving} onClick={() => setStep('levels')}>
                {t('Back')}
              </button>
              <button
                className="btn btn-solid btn-inline"
                disabled={saving || peerIds.length !== 2}
                onClick={recordPeers}
              >
                {t('Record A1')}
              </button>
            </div>
          </>
        )}

        {step === 'work' && (
          <>
            <p className="sheet-label">{t('Work output')}</p>
            <p className="muted small">
              {t('A3 links this participant to a measured output. If a weaker attestation already exists, the weaker class is kept (Annex D rule 1).')}
            </p>

            <label className="field">
              <span className="field-label">{t('Task')}</span>
              <input
                className="input"
                placeholder="Road maintenance"
                value={task}
                onChange={(e) => setTask(e.target.value)}
              />
            </label>

            <label className="field">
              <span className="field-label">{t('Site')}</span>
              <input
                className="input"
                placeholder="Nyamabuye feeder road, sector 3"
                value={site}
                onChange={(e) => setSite(e.target.value)}
              />
            </label>

            <div className="work-grid">
              <label className="field">
                <span className="field-label">{t('Quantity')}</span>
                <input
                  className="input"
                  inputMode="decimal"
                  placeholder="120"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                />
              </label>
              <label className="field">
                <span className="field-label">{t('Unit')}</span>
                <input
                  className="input"
                  list="work-units"
                  placeholder="metres"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                />
                <datalist id="work-units">
                  {UNITS.map((u) => (
                    <option key={u} value={u} />
                  ))}
                </datalist>
              </label>
            </div>

            <label className="field">
              <span className="field-label">{t('Note (optional)')}</span>
              <input
                className="input"
                placeholder="Anything the next auditor should know"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>

            {error && <p className="field-error">{error}</p>}

            <div className="row-actions">
              <button className="btn btn-plain" disabled={saving} onClick={() => setStep('levels')}>
                {t('Back')}
              </button>
              <button className="btn btn-solid btn-inline" disabled={saving} onClick={saveWorkOutput}>
                {saving ? t('Saving') : t('Record A3')}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );

  async function remove() {
    if (!existing) return;
    setSaving(true);
    await db.transaction(
      'rw',
      [db.attendance, db.audit, db.outbox, db.syncMeta],
      async () => {
        await db.attendance.delete(existing.id);
        await enqueue(prepareDelete('attendance', existing.id));
        await db.audit.add({
          id: newId('aud'),
          actor: officerId,
          action: 'attendance.delete',
          entity: 'attendance',
          entityId: existing.id,
          at: new Date().toISOString(),
          meta: { previousLevel: existing.level },
        });
      },
    );
    setSaving(false);
    onClose();
  }
}
