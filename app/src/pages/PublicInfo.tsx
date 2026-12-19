import { useEffect, useMemo, useState } from 'react';
import {
  cellsIn,
  districtsIn,
  PROVINCES,
  sectorsIn,
} from '../db/geography';
import { navigate } from '../lib/router';
import { publicFeed, type PublicFeed } from '../lib/governance';
import { formatDate } from '../lib/date';
import { useT } from '../lib/i18n';
import { LanguageSwitch } from '../components/LanguageSwitch';
import { Icon } from '../components/Icon';

/**
 * The public portal.
 *
 * Anyone can see the next Umuganda date and the notices for their cell without
 * an account, a phone number or a national ID. The page shows no person-level
 * data at all: it is the public face of the programme, not a roster.
 *
 * The province, district, sector and cell lists come from the bundled
 * reference geography, so the picker works offline. Only the announcements
 * need the server; when it cannot be reached the page says so and keeps the
 * picker usable. Every value sent to the server is a NISR id, because names
 * such as Remera repeat across sectors and districts.
 */
export function PublicInfo({ standalone = false }: { standalone?: boolean }) {
  const t = useT();
  const [provinceId, setProvinceId] = useState('');
  const [districtId, setDistrictId] = useState('');
  const [sectorId, setSectorId] = useState('');
  const [cellId, setCellId] = useState('');
  const [feed, setFeed] = useState<PublicFeed | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const districts = useMemo(
    () => (provinceId ? districtsIn(provinceId) : []),
    [provinceId],
  );
  const sectors = useMemo(
    () => (districtId ? sectorsIn(districtId) : []),
    [districtId],
  );
  const cells = useMemo(() => (sectorId ? cellsIn(sectorId) : []), [sectorId]);

  const selectedProvince = provinceId
    ? PROVINCES.find((entry) => entry.id === provinceId)
    : undefined;
  const selectedDistrict = districts.find((entry) => entry.id === districtId);
  const selectedSector = sectors.find((entry) => entry.id === sectorId);
  const selectedCell = cells.find((entry) => entry.id === cellId);

  useEffect(() => {
    if (!sectorId || !cellId) {
      setFeed(null);
      setError(null);
      return;
    }
    let alive = true;
    setLoading(true);
    setError(null);
    publicFeed(sectorId, cellId)
      .then((body) => {
        if (alive) setFeed(body);
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setFeed(null);
        setError(err instanceof Error ? err.message : t('The public feed could not be loaded.'));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [sectorId, cellId, attempt, t]);

  const notices = feed?.announcements ?? [];
  const next = feed?.next ?? null;

  const body = (
    <div className={standalone ? 'public-body' : 'pad public-body'}>
      <div className="public-intro">
        <p className="dash-eyebrow">{t('Public information')}</p>
        <h1>{t('Umuganda dates and notices')}</h1>
        <p className="muted">
          {t(
            'Choose your province, district, sector and cell. You will see the next Umuganda date and every notice published for that cell. No account is needed.',
          )}
        </p>
      </div>

      <div className="card public-picker">
        <label className="field">
          <span className="field-label">{t('Province')}</span>
          <select
            className="input"
            value={provinceId}
            onChange={(event) => {
              setProvinceId(event.target.value);
              setDistrictId('');
              setSectorId('');
              setCellId('');
            }}
          >
            <option value="">{t('Choose a province')}</option>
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
            disabled={!provinceId}
            onChange={(event) => {
              setDistrictId(event.target.value);
              setSectorId('');
              setCellId('');
            }}
          >
            <option value="">{provinceId ? t('Choose a district') : t('Choose a province first')}</option>
            {districts.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span className="field-label">{t('Sector')}</span>
          <select
            className="input"
            value={sectorId}
            disabled={!districtId}
            onChange={(event) => {
              setSectorId(event.target.value);
              setCellId('');
            }}
          >
            <option value="">{districtId ? t('Choose a sector') : t('Choose a district first')}</option>
            {sectors.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span className="field-label">{t('Cell')}</span>
          <select
            className="input"
            value={cellId}
            disabled={!sectorId}
            onChange={(event) => setCellId(event.target.value)}
          >
            <option value="">{sectorId ? t('Choose a cell') : t('Choose a sector first')}</option>
            {cells.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {!sectorId || !cellId ? (
        <div className="empty-state">
          <span className="empty-icon" aria-hidden="true">
            <Icon name="calendar" size={24} />
          </span>
          <strong>{t('Choose a sector and a cell to see its Umuganda information.')}</strong>
        </div>
      ) : loading ? (
        <p className="muted pad-inline" role="status">
          {t('Loading…')}
        </p>
      ) : error ? (
        <div className="card public-offline" role="alert">
          <span className="row-icon" aria-hidden="true">
            <Icon name="alert" />
          </span>
          <div className="row-main">
            <strong>{t('Notices need a connection')}</strong>
            <span className="muted small">{error}</span>
          </div>
          <button className="btn btn-ghost btn-compact" onClick={() => setAttempt((n) => n + 1)}>
            {t('Try again')}
          </button>
        </div>
      ) : (
        <div className="public-results">
          <section className={`card public-next ${next ? '' : 'is-empty'}`}>
            <p className="dash-eyebrow">{t('Next Umuganda')}</p>
            {next ? (
              <>
                <strong className="public-next-date">
                  {next.eventDate ? formatDate(next.eventDate) : next.title}
                </strong>
                <span className="public-next-title">{next.title}</span>
                <span className="muted small">{next.body}</span>
              </>
            ) : (
              <span className="muted">
                {t('No date has been published for {cell} yet.', {
                  cell: selectedCell?.name ?? cellId,
                })}
              </span>
            )}
            <span className="muted small public-next-source">
              {t('{sector} sector · {cell} cell · {district} district, {province}', {
                sector: selectedSector?.name ?? sectorId,
                cell: selectedCell?.name ?? cellId,
                district: selectedDistrict?.name ?? districtId,
                province: selectedProvince?.name ?? provinceId,
              })}
            </span>
          </section>

          <div className="section-head">
            <h2 className="section-title">{t('Notices')}</h2>
            <span className="chip">{notices.length}</span>
          </div>

          {notices.length === 0 ? (
            <div className="empty-state is-small">
              <strong>{t('No notices have been published for this cell.')}</strong>
            </div>
          ) : (
            <ul className="list">
              {notices.map((notice) => (
                <li key={notice.id} className="card public-notice">
                  <div className="public-notice-head">
                    <strong>{notice.title}</strong>
                    {notice.cellId === null && (
                      <span className="chip chip-open">{t('Sector-wide')}</span>
                    )}
                  </div>
                  <p>{notice.body}</p>
                  <span className="muted small">
                    {formatDate(notice.createdAt.slice(0, 10))} · {notice.createdByName}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );

  if (!standalone) return body;

  return (
    <div className="public-portal">
      <header className="public-top">
        <button
          type="button"
          className="public-brand"
          onClick={() => navigate('#/')}
          aria-label={t('Back to homepage')}
        >
          <img src="/logo-emblem-192.png" alt="" width={36} height={36} aria-hidden="true" />
          <span>Umuganda</span>
          <em>• rw</em>
        </button>
        <div className="public-top-side">
          <LanguageSwitch />
          <button className="btn btn-ghost btn-compact" onClick={() => navigate('#/login')}>
            <Icon name="login" size={15} />
            {t('Officer sign in')}
          </button>
        </div>
      </header>
      <main id="public-main" tabIndex={-1} className="public-main">
        {body}
      </main>
      <footer className="public-foot">
        <span className="muted small">
          {t(
            'Public information · Announcements are published by sector and cell officers.',
          )}
        </span>
      </footer>
    </div>
  );
}
