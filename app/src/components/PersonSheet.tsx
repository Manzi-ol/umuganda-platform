import { useRef, useState } from 'react';
import { z } from 'zod';
import { db, newId } from '../db/db';
import type { Person, Sex } from '../db/types';
import { actorId } from '../lib/auth/session';
import { householdIdFor } from '../lib/roster';
import { enqueue, prepareUpsert } from '../lib/sync/outbox';
import { useSheetFocus } from '../lib/focus';
import { useT } from '../lib/i18n';

const schema = z.object({
  firstName: z.string().trim().min(1, 'Required'),
  lastName: z.string().trim().min(1, 'Required'),
  sex: z.enum(['F', 'M']),
  householdCode: z.string().trim().min(1, 'Required'),
  birthYear: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || (/^\d{4}$/.test(v) && Number(v) >= 1900 && Number(v) <= new Date().getFullYear() - 15), {
      message: 'Use a 4-digit year between 1900 and 2009.',
    }),
  nationalId: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || /^\d{16}$/.test(v), { message: 'Must be 16 digits, or blank.' }),
  msisdn: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || /^07\d{8}$/.test(v), { message: 'Use 07XXXXXXXX, or blank.' }),
});

type Errors = Partial<Record<string, string>>;

export function PersonSheet({
  person,
  villageId,
  onClose,
}: {
  person?: Person;
  villageId: string;
  onClose: () => void;
}) {
  const t = useT();
  const sheetRef = useRef<HTMLDivElement>(null);
  useSheetFocus(sheetRef, onClose);
  const [firstName, setFirstName] = useState(person?.firstName ?? '');
  const [lastName, setLastName] = useState(person?.lastName ?? '');
  const [sex, setSex] = useState<Sex>(person?.sex ?? 'F');
  const [householdCode, setHouseholdCode] = useState(
    person?.householdId.replace(/^hh_/, '') ?? '',
  );
  const [birthYear, setBirthYear] = useState(person?.birthYear ? String(person.birthYear) : '');
  const [nationalId, setNationalId] = useState(person?.nationalId ?? '');
  const [msisdn, setMsisdn] = useState(person?.msisdn ?? '');
  const [disability, setDisability] = useState(person?.disability ?? false);
  const [exemption, setExemption] = useState<NonNullable<Person['exemption']>>(
    person?.exemption ?? 'none',
  );
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);

  async function save() {
    const parsed = schema.safeParse({
      firstName,
      lastName,
      sex,
      householdCode,
      birthYear: birthYear || undefined,
      nationalId: nationalId || undefined,
      msisdn: msisdn || undefined,
    });
    if (!parsed.success) {
      const next: Errors = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] = issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    setBusy(true);

    const householdId = householdIdFor(householdCode);
    const row: Person = {
      id: person?.id ?? newId('per'),
      nationalId: parsed.data.nationalId || undefined,
      firstName: parsed.data.firstName,
      lastName: parsed.data.lastName,
      sex: parsed.data.sex,
      birthYear: parsed.data.birthYear ? Number(parsed.data.birthYear) : undefined,
      disability,
      exemption: exemption as Person['exemption'],
      msisdn: parsed.data.msisdn || undefined,
      villageId,
      householdId,
      status: person?.status ?? 'active',
    };

    await db.transaction(
      'rw',
      [db.persons, db.households, db.audit, db.outbox, db.syncMeta],
      async () => {
        if (!(await db.households.get(householdId))) {
          const household = { id: householdId, villageId };
          await db.households.put(household);
          await enqueue(prepareUpsert('household', householdId, household));
        }
        await db.persons.put(row);
        await enqueue(prepareUpsert('person', row.id, row));
        await db.audit.add({
          id: newId('aud'),
          actor: actorId(),
          action: person ? 'person.update' : 'person.create',
          entity: 'person',
          entityId: row.id,
          at: new Date().toISOString(),
        });
      },
    );

    setBusy(false);
    onClose();
  }

  async function toggleArchive() {
    if (!person) return;
    setBusy(true);
    const next = person.status === 'archived' ? 'active' : 'archived';
    const updated = { ...person, status: next } as Person;
    await db.transaction(
      'rw',
      [db.persons, db.audit, db.outbox, db.syncMeta],
      async () => {
        await db.persons.put(updated);
        await enqueue(prepareUpsert('person', person.id, updated));
        await db.audit.add({
          id: newId('aud'),
          actor: actorId(),
          action: 'person.archive',
          entity: 'person',
          entityId: person.id,
          at: new Date().toISOString(),
          meta: { status: next },
        });
      },
    );
    setBusy(false);
    onClose();
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        ref={sheetRef}
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={person ? t('Edit person') : t('Add person')}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-grip" />
        <h2 className="sheet-title">{person ? t('Edit person') : t('Add person')}</h2>

        <div className="form">
          <Field label={t('First name')} error={errors.firstName && t(errors.firstName)}>
            <input className="input" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
          </Field>
          <Field label={t('Last name')} error={errors.lastName && t(errors.lastName)}>
            <input className="input" value={lastName} onChange={(e) => setLastName(e.target.value)} />
          </Field>

          <div className="field-row">
            <Field label={t('Sex')}>
              <select className="input" value={sex} onChange={(e) => setSex(e.target.value as Sex)}>
                <option value="F">{t('Female')}</option>
                <option value="M">{t('Male')}</option>
              </select>
            </Field>
            <Field label={t('Household')} error={errors.householdCode && t(errors.householdCode)}>
              <input
                className="input"
                placeholder="001"
                value={householdCode}
                onChange={(e) => setHouseholdCode(e.target.value)}
              />
            </Field>
          </div>

          <div className="field-row">
            <Field label={t('Birth year')} error={errors.birthYear && t(errors.birthYear)}>
              <input
                className="input"
                inputMode="numeric"
                placeholder="1984"
                value={birthYear}
                onChange={(e) => setBirthYear(e.target.value)}
              />
            </Field>
            <Field label={t('Exemption')}>
              <select
                className="input"
                value={exemption}
                onChange={(e) => setExemption(e.target.value as NonNullable<Person['exemption']>)}
              >
                <option value="none">{t('None')}</option>
                <option value="age">{t('Age')}</option>
                <option value="disability">{t('Disability')}</option>
                <option value="duty">{t('Duty')}</option>
                <option value="other">{t('Other')}</option>
              </select>
            </Field>
          </div>

          <Field
            label={t('National ID')}
            error={errors.nationalId && t(errors.nationalId)}
            hint={t('Optional — leave blank if unregistered')}
          >
            <input
              className="input"
              inputMode="numeric"
              value={nationalId}
              onChange={(e) => setNationalId(e.target.value)}
            />
          </Field>
          <Field label={t('Phone')} error={errors.msisdn && t(errors.msisdn)} hint={t('Optional')}>
            <input
              className="input"
              inputMode="tel"
              placeholder="0788 000 000"
              value={msisdn}
              onChange={(e) => setMsisdn(e.target.value)}
            />
          </Field>

          <label className="check">
            <input
              type="checkbox"
              checked={disability}
              onChange={(e) => setDisability(e.target.checked)}
            />
            {t('Lives with a disability')}
          </label>
        </div>

        <div className="row-actions">
          {person && (
            <button className="btn btn-danger-text" disabled={busy} onClick={toggleArchive}>
              {person.status === 'archived' ? t('Restore') : t('Archive')}
            </button>
          )}
          <button className="btn btn-solid btn-inline" disabled={busy} onClick={save}>
            {person ? t('Save changes') : t('Add person')}
          </button>
        </div>
      </div>
    </div>
  );
}

function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && !error && <span className="field-hint">{hint}</span>}
      {error && <span className="field-error">{error}</span>}
    </label>
  );
}
