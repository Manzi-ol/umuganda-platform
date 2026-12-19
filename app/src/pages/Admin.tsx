import { useEffect, useMemo, useState } from 'react';
import {
  PROVINCES,
  districtById,
  districtsIn,
  sectorById,
  sectorsIn,
  villagesIn,
  villagesInDistrict,
} from '../db/geography';
import { can, currentOfficer } from '../lib/auth/session';
import { ROLE_META, type Role } from '../lib/auth/roles';
import {
  createOfficer,
  describeApiError,
  listOfficers,
  resetOfficerPassword,
  setOfficerStatus,
  type GovernanceAct,
  type OfficerRow,
} from '../lib/governance';
import { ageOf } from '../lib/date';
import { useT } from '../lib/i18n';
import { toast } from '../lib/toast';
import { Icon } from '../components/Icon';
import { VillagePicker } from '../components/VillagePicker';

const PROVISIONABLE: Role[] = [
  'village_official',
  'sector_official',
  'district_official',
  'national_admin',
];

const ROLE_SCOPE: Record<string, string> = {
  village_official: 'village',
  sector_official: 'sector',
  district_official: 'district',
  national_admin: 'national',
};

/**
 * Officer administration.
 *
 * The super administrator is created once, by the first-run setup screen, and
 * cannot be minted again from here. Every other account is named: no shared
 * logins, no role that is really a password everybody knows.
 */
export function Admin() {
  const t = useT();
  const permitted = can('admin.manage');
  const [officers, setOfficers] = useState<OfficerRow[] | null>(null);
  const [acts, setActs] = useState<GovernanceAct[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<Role>('village_official');
  const [provinceId, setProvinceId] = useState(PROVINCES[0]?.id ?? '');
  const [districtId, setDistrictId] = useState(
    () => districtsIn(PROVINCES[0]?.id ?? '')[0]?.id ?? '',
  );
  const [sectorId, setSectorId] = useState(
    () =>
      sectorsIn(districtsIn(PROVINCES[0]?.id ?? '')[0]?.id ?? '')[0]?.id ?? '',
  );
  const [village, setVillage] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [resetFor, setResetFor] = useState<string | null>(null);
  const [resetPassword, setResetPassword] = useState('');

  const scopeLevel = ROLE_SCOPE[role] ?? 'village';
  const districtOptions = useMemo(() => districtsIn(provinceId), [provinceId]);
  const sectorOptions = useMemo(() => sectorsIn(districtId), [districtId]);
  const scopedVillages = useMemo<string[] | null>(() => {
    if (scopeLevel === 'national') return null;
    if (scopeLevel === 'district') return villagesInDistrict(districtId).map((entry) => entry.id);
    if (scopeLevel === 'sector') return villagesIn(sectorId).map((entry) => entry.id);
    return village ? [village] : [];
  }, [scopeLevel, districtId, sectorId, village]);

  function chooseProvince(next: string) {
    const nextDistrict = districtsIn(next)[0]?.id ?? '';
    setProvinceId(next);
    setDistrictId(nextDistrict);
    setSectorId(sectorsIn(nextDistrict)[0]?.id ?? '');
  }

  function chooseDistrict(next: string) {
    setDistrictId(next);
    setSectorId(sectorsIn(next)[0]?.id ?? '');
  }

  async function load() {
    setError(null);
    try {
      const data = await listOfficers();
      setOfficers(data.officers);
      setActs(data.governance);
    } catch (err) {
      setError(describeApiError(err, t('Officers could not be loaded.')));
    }
  }

  useEffect(() => {
    if (permitted) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [permitted]);

  if (!permitted) {
    return (
      <div className="pad">
        <div className="page-head">
          <h1>{t('Administration')}</h1>
        </div>
        <p className="notice">
          {t(
            'Officer accounts are created by the super administrator. This account cannot provision or disable officers.',
          )}
        </p>
      </div>
    );
  }

  async function provision(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setFormError(null);
    try {
      await createOfficer({
        id: loginId.trim(),
        name: name.trim(),
        role,
        scopeLevel,
        villages: scopedVillages,
        password,
      });
      toast(t('Officer created.'), 'info');
      setName('');
      setLoginId('');
      setPassword('');
      setVillage('');
      await load();
    } catch (err) {
      setFormError(describeApiError(err, t('The officer could not be created.')));
    } finally {
      setBusy(false);
    }
  }

  async function toggleStatus(officer: OfficerRow) {
    try {
      await setOfficerStatus(officer.id, officer.status === 'active' ? 'disabled' : 'active');
      toast(
        officer.status === 'active' ? t('Officer disabled.') : t('Officer re-enabled.'),
        'info',
      );
      await load();
    } catch (err) {
      toast(describeApiError(err, t('The officer could not be updated.')), 'warn');
    }
  }

  async function savePassword(officer: OfficerRow) {
    try {
      await resetOfficerPassword(officer.id, resetPassword);
      setResetFor(null);
      setResetPassword('');
      toast(t('Password reset. Existing sessions were revoked.'), 'info');
      await load();
    } catch (err) {
      toast(describeApiError(err, t('The password could not be reset.')), 'warn');
    }
  }

  const me = currentOfficer();

  return (
    <div className="pad">
      <div className="page-head">
        <p className="dash-eyebrow">{t('Programme administration')}</p>
        <h1>{t('Administration')}</h1>
        <p className="muted">
          {t(
            'Create a named account for each officer. A role only grants the actions listed for it, and every account is attributed in the audit trail.',
          )}
        </p>
      </div>

      <form className="card block gov-form" onSubmit={provision}>
        <h2 className="section-title">{t('New officer')}</h2>

        <div className="gov-form-grid">
          <label className="field">
            <span className="field-label">{t('Full name')}</span>
            <input
              className="input"
              value={name}
              required
              autoComplete="off"
              onChange={(event) => setName(event.target.value)}
            />
          </label>

          <label className="field">
            <span className="field-label">{t('Sign-in id')}</span>
            <input
              className="input"
              value={loginId}
              required
              autoComplete="off"
              spellCheck={false}
              placeholder="off_muhanga_01"
              onChange={(event) => setLoginId(event.target.value)}
            />
          </label>

          <label className="field">
            <span className="field-label">{t('Role')}</span>
            <select
              className="input"
              value={role}
              onChange={(event) => {
                setRole(event.target.value as Role);
                setVillage('');
              }}
            >
              {PROVISIONABLE.map((entry) => (
                <option key={entry} value={entry}>
                  {t(ROLE_META[entry].label)}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span className="field-label">{t('Temporary password')}</span>
            <input
              className="input"
              type="password"
              value={password}
              required
              minLength={8}
              autoComplete="new-password"
              onChange={(event) => setPassword(event.target.value)}
            />
            <span className="field-hint">{t('At least 8 characters. Ask the officer to change it after first sign-in.')}</span>
          </label>
        </div>

        {scopeLevel === 'village' && (
          <VillagePicker villages={null} value={village} onChange={setVillage} />
        )}

        {(scopeLevel === 'sector' || scopeLevel === 'district') && (
          <div className="village-picker">
            <label className="field">
              <span className="field-label">{t('Province')}</span>
              <select
                className="input"
                value={provinceId}
                onChange={(event) => chooseProvince(event.target.value)}
              >
                {PROVINCES.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="field">
              <span className="field-label">{t('District')}</span>
              <select
                className="input"
                value={districtId}
                onChange={(event) => chooseDistrict(event.target.value)}
              >
                {districtOptions.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name}
                  </option>
                ))}
              </select>
            </label>

            {scopeLevel === 'sector' && (
              <label className="field">
                <span className="field-label">{t('Sector')}</span>
                <select
                  className="input"
                  value={sectorId}
                  onChange={(event) => setSectorId(event.target.value)}
                >
                  {sectorOptions.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}

        {scopeLevel === 'sector' && (
          <span className="field-hint">
            {t('Covers all {n} villages of the sector.', {
              n: villagesIn(sectorId).length,
            })}
          </span>
        )}

        {scopeLevel === 'district' && (
          <p className="notice">
            {t('Covers the whole district of {district} ({n} villages).', {
              district: districtById(districtId)?.name ?? '',
              n: villagesInDistrict(districtId).length,
            })}
          </p>
        )}

        {scopeLevel === 'national' && (
          <p className="notice">
            {t('National scope. Identity attribute changes remain with NIDA.')}
          </p>
        )}

        {formError && (
          <p className="field-error" role="alert">
            {formError}
          </p>
        )}

        <button className="btn btn-solid" disabled={busy}>
          <Icon name="plus" size={16} />
          {busy ? t('Creating…') : t('Create officer')}
        </button>
      </form>

      <div className="section-head gov-list-head">
        <h2 className="section-title">{t('Officers')}</h2>
        <span className="chip">{officers?.length ?? 0}</span>
      </div>

      {error ? (
        <div className="card public-offline" role="alert">
          <div className="row-main">
            <strong>{t('Officers could not be loaded.')}</strong>
            <span className="muted small">{error}</span>
          </div>
          <button className="btn btn-ghost btn-compact" onClick={() => void load()}>
            {t('Try again')}
          </button>
        </div>
      ) : officers === null ? (
        <p className="muted pad-inline">{t('Loading…')}</p>
      ) : officers.length === 0 ? (
        <div className="demo-data">
          <div className="dash-card-head">
            <div>
              <p className="dash-eyebrow">{t('Sample data')}</p>
              <h2 className="console-subtitle">{t('Example officers (demo)')}</h2>
            </div>
            <span className="muted small">{t('Real officers appear after first-run setup and provisioning.')}</span>
          </div>
          <ul className="list">
            {[
              { id: 'off_demo_1', name: 'Umuhoza Jean', role: 'village_official', status: 'active', scopeLabel: 'Gihuma village', villages: ['vil_27080101', 'vil_27080102'] },
              { id: 'off_demo_2', name: 'Habimana Eric', role: 'sector_official', status: 'active', scopeLabel: 'Nyamabuye sector', villages: ['vil_27080101', 'vil_27080102', 'vil_27080201', 'vil_27080202'] },
              { id: 'off_demo_3', name: 'Mukamana Solange', role: 'district_official', status: 'active', scopeLabel: 'Muhanga district', villages: ['vil_27080101'] },
              { id: 'off_demo_4', name: 'Kamana Grace', role: 'national_admin', status: 'active', scopeLabel: 'National (MINALOC)', villages: null },
            ].map((officer) => (
              <li key={officer.id} className="card gov-row demo-row">
                <div className="gov-row-main">
                  <div className="gov-row-title">
                    <strong>{officer.name}</strong>
                    <span className="muted small mono">{officer.id}</span>
                    <span className="chip chip-open">{t('Active')}</span>
                  </div>
                  <span className="muted small">
                    {t(ROLE_META[officer.role as Role]?.label ?? officer.role)} · {officer.scopeLabel}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <ul className="list">
          {officers.map((officer) => (
            <li key={officer.id} className="card gov-row">
              <div className="gov-row-main">
                <div className="gov-row-title">
                  <strong>{officer.name}</strong>
                  <span className="muted small mono">{officer.id}</span>
                  <span className={`chip ${officer.status === 'active' ? 'chip-open' : 'chip-done'}`}>
                    {officer.status === 'active' ? t('Active') : t('Disabled')}
                  </span>
                </div>
                <span className="muted small">
                  {t(ROLE_META[officer.role as Role]?.label ?? officer.role)} · {officer.scopeLabel}
                </span>
                {resetFor === officer.id && (
                  <div className="inline-reset">
                    <input
                      className="input"
                      type="password"
                      value={resetPassword}
                      minLength={8}
                      placeholder={t('New password (8+ characters)')}
                      onChange={(event) => setResetPassword(event.target.value)}
                    />
                    <button
                      className="btn btn-solid btn-compact"
                      disabled={resetPassword.length < 8}
                      onClick={() => void savePassword(officer)}
                    >
                      {t('Save password')}
                    </button>
                    <button
                      className="btn btn-plain btn-compact"
                      onClick={() => {
                        setResetFor(null);
                        setResetPassword('');
                      }}
                    >
                      {t('Cancel')}
                    </button>
                  </div>
                )}
              </div>

              <div className="gov-row-actions">
                <button
                  className="btn btn-ghost btn-compact"
                  onClick={() => {
                    setResetFor(officer.id);
                    setResetPassword('');
                  }}
                >
                  {t('Reset password')}
                </button>
                <button
                  className={`btn btn-compact ${officer.status === 'active' ? 'btn-danger' : 'btn-plain'}`}
                  disabled={officer.id === me?.id}
                  onClick={() => void toggleStatus(officer)}
                >
                  {officer.status === 'active' ? t('Disable') : t('Re-enable')}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="section-head gov-list-head">
        <h2 className="section-title">{t('Governance trail')}</h2>
        <span className="chip">{acts.length}</span>
      </div>
      <p className="muted small section-note">
        {t(
          'Setups, officer changes, notices and fine decisions. Record changes themselves are in the hash-chained sync log.',
        )}
      </p>

      {acts.length === 0 ? (
        <div className="empty-state is-small">
          <strong>{t('No governance acts yet.')}</strong>
        </div>
      ) : (
        <ul className="list">
          {acts.map((act) => {
            const age = ageOf(act.at);
            const when =
              age.unit === 'minute'
                ? age.value === 0
                  ? t('just now')
                  : t('{n} min ago', { n: age.value })
                : age.unit === 'hour'
                  ? t('{n} h ago', { n: age.value })
                  : t('{n} d ago', { n: age.value });
            return (
              <li key={act.seq} className="card audit-row">
                <span className="row-icon" aria-hidden="true">
                  <Icon name="shield" />
                </span>
                <div className="row-main">
                  <span className="date">{t(ACT_LABELS[act.action] ?? act.action)}</span>
                  <span className="muted small mono">{act.subjectId}</span>
                  <span className="muted small">
                    {act.actorName} · {when}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

const ACT_LABELS: Record<string, string> = {
  'setup.completed': 'Super administrator created',
  'officer.created': 'Officer created',
  'officer.disabled': 'Officer disabled',
  'officer.reactivated': 'Officer re-enabled',
  'officer.password_reset': 'Password reset',
  'announcement.published': 'Notice published',
  'announcement.archived': 'Notice archived',
  'fine.proposed': 'Fine proposed',
  'fine.approved': 'Fine approved',
  'fine.waived': 'Fine waived',
};
