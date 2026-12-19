import { useEffect, useMemo, useState } from 'react';
import {
  cellById,
  scopeCells,
  scopeSectors,
  sectorById,
  type GeoCell,
  type GeoSector,
} from '../db/geography';
import { currentOfficer, can } from '../lib/auth/session';
import {
  archiveAnnouncement,
  describeApiError,
  listAnnouncements,
  publishAnnouncement,
  type Announcement,
} from '../lib/governance';
import { formatDate } from '../lib/date';
import { useT } from '../lib/i18n';
import { toast } from '../lib/toast';
import { Icon } from '../components/Icon';
import { Segmented } from '../components/Visuals';

type Filter = 'published' | 'archived' | 'all';

/**
 * Publish the notices a resident sees in the public portal.
 *
 * The scope is not a text field: an officer picks from the sectors and cells
 * they actually cover, and the server re-checks the same allow-list. A sector
 * officer cannot address a neighbouring sector by typing it.
 */
export function Announcements() {
  const t = useT();
  const officer = currentOfficer();
  const villages = officer?.villages ?? null;
  // Scope helpers return NISR ids; names repeat nationwide, so only ids are
  // sent to the server and only ids decide which audience is addressable.
  const sectors = useMemo(() => scopeSectors(villages), [villages]);
  const sectorOptions = useMemo(
    () =>
      sectors
        .map((id) => sectorById(id))
        .filter((entry): entry is GeoSector => Boolean(entry)),
    [sectors],
  );

  const [sectorId, setSectorId] = useState(sectors[0] ?? '');
  const [cellId, setCellId] = useState('');
  const [kind, setKind] = useState<'notice' | 'schedule'>('notice');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [list, setList] = useState<Announcement[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('published');
  const [archiveId, setArchiveId] = useState<string | null>(null);

  const cells = useMemo(() => scopeCells(villages, sectorId), [villages, sectorId]);
  const cellOptions = useMemo(
    () =>
      cells
        .map((id) => cellById(id))
        .filter((entry): entry is GeoCell => Boolean(entry)),
    [cells],
  );
  const sectorName = sectorId ? (sectorById(sectorId)?.name ?? '') : '';

  async function load() {
    setListError(null);
    try {
      setList(await listAnnouncements());
    } catch (err) {
      setListError(describeApiError(err, t('Announcements could not be loaded.')));
    }
  }

  useEffect(() => {
    if (can('announcement.publish')) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!can('announcement.publish')) {
    return (
      <div className="pad">
        <div className="page-head">
          <h1>{t('Announcements')}</h1>
        </div>
        <p className="notice">
          {t(
            'Public notices are published by sector, district and national officers. This account can read them in the public portal but cannot publish.',
          )}
        </p>
      </div>
    );
  }

  async function publish(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await publishAnnouncement({
        sectorId,
        cellId: cellId || null,
        title: title.trim(),
        body: body.trim(),
        kind,
        eventDate: kind === 'schedule' ? eventDate : null,
      });
      setTitle('');
      setBody('');
      setEventDate('');
      toast(t('Published to the public portal.'), 'info');
      await load();
    } catch (err) {
      setError(describeApiError(err, t('The announcement could not be published.')));
    } finally {
      setBusy(false);
    }
  }

  const visible = (list ?? []).filter((entry) => {
    if (filter === 'all') return true;
    return entry.status === filter;
  });

  return (
    <div className="pad">
      <div className="page-head">
        <p className="dash-eyebrow">{t('Public information')}</p>
        <h1>{t('Announcements')}</h1>
        <p className="muted">
          {t(
            'A notice here appears in the public portal for the chosen audience. It needs a connection because it is shared, not stored on this device.',
          )}
        </p>
      </div>

      <form className="card block gov-form" onSubmit={publish}>
        <div className="gov-form-grid">
          <label className="field">
            <span className="field-label">{t('Sector')}</span>
            <select
              className="input"
              value={sectorId}
              onChange={(event) => {
                setSectorId(event.target.value);
                setCellId('');
              }}
            >
              {sectorOptions.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {t('{sector} · {district}', {
                    sector: entry.name,
                    district: entry.district,
                  })}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span className="field-label">{t('Audience')}</span>
            <select
              className="input"
              value={cellId}
              onChange={(event) => setCellId(event.target.value)}
            >
              <option value="">{t('All cells in {sector}', { sector: sectorName })}</option>
              {cellOptions.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {t('{cell} cell', { cell: entry.name })}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span className="field-label">{t('Type')}</span>
            <select
              className="input"
              value={kind}
              onChange={(event) => setKind(event.target.value as 'notice' | 'schedule')}
            >
              <option value="notice">{t('Notice')}</option>
              <option value="schedule">{t('Umuganda date')}</option>
            </select>
          </label>

          {kind === 'schedule' && (
            <label className="field">
              <span className="field-label">{t('Date')}</span>
              <input
                className="input"
                type="date"
                required
                value={eventDate}
                onChange={(event) => setEventDate(event.target.value)}
              />
            </label>
          )}
        </div>

        <label className="field">
          <span className="field-label">{t('Title')}</span>
          <input
            className="input"
            value={title}
            maxLength={120}
            required
            placeholder={t('Umuganda wo ku wa gatandatu')}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>

        <label className="field">
          <span className="field-label">{t('Message')}</span>
          <textarea
            className="input"
            rows={3}
            value={body}
            maxLength={2000}
            required
            placeholder={t('Where to meet, what to bring, and anything else residents should know.')}
            onChange={(event) => setBody(event.target.value)}
          />
        </label>

        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}

        <button className="btn btn-solid" disabled={busy || !sectorId || !title.trim() || !body.trim()}>
          <Icon name="plus" size={16} />
          {busy ? t('Publishing…') : t('Publish')}
        </button>
      </form>

      <div className="section-head gov-list-head">
        <h2 className="section-title">{t('Published notices')}</h2>
        <Segmented
          label={t('Filter')}
          value={filter}
          onChange={(next) => setFilter(next)}
          options={[
            { value: 'published', label: t('Published') },
            { value: 'archived', label: t('Archived') },
            { value: 'all', label: t('All') },
          ]}
        />
      </div>

      {listError ? (
        <div className="card public-offline" role="alert">
          <div className="row-main">
            <strong>{t('Announcements could not be loaded.')}</strong>
            <span className="muted small">{listError}</span>
          </div>
          <button className="btn btn-ghost btn-compact" onClick={() => void load()}>
            {t('Try again')}
          </button>
        </div>
      ) : list === null ? (
        <p className="muted pad-inline">{t('Loading…')}</p>
      ) : visible.length === 0 ? (
        <div className="empty-state is-small">
          <strong>{t('Nothing here yet.')}</strong>
        </div>
      ) : list && list.length === 0 ? (
        <div className="demo-data">
          <div className="dash-card-head">
            <div>
              <p className="dash-eyebrow">{t('Sample data')}</p>
              <h2 className="console-subtitle">{t('Example announcements (demo)')}</h2>
            </div>
            <span className="muted small">{t('Real announcements appear after publishing.')}</span>
          </div>
          <ul className="list">
            {[
              { id: 'demo_ann_1', title: 'Umuganda this Saturday', body: 'Meet at the cell office at 08:00. Bring hoes and gloves.', kind: 'schedule' as const, eventDate: '2026-12-26', status: 'published', cellId: '270801', sector: 'Nyamabuye', cell: 'Gahogo', district: 'Muhanga', province: 'Southern Province', createdByName: 'Umuhoza Jean' },
              { id: 'demo_ann_2', title: 'Road maintenance', body: 'Community work on the feeder road from Gahogo to Gitarama.', kind: 'notice' as const, eventDate: null, status: 'published', cellId: null, sector: 'Nyamabuye', cell: null, district: 'Muhanga', province: 'Southern Province', createdByName: 'Habimana Eric' },
              { id: 'demo_ann_3', title: 'Health center visit', body: 'Mobile clinic at the village hall from 14:00.', kind: 'notice' as const, eventDate: null, status: 'published', cellId: '270802', sector: 'Nyamabuye', cell: 'Gifumba', district: 'Muhanga', province: 'Southern Province', createdByName: 'Umuhoza Jean' },
              { id: 'demo_ann_4', title: 'Village meeting', body: 'Quarterly village assembly at the chief\'s office.', kind: 'notice' as const, eventDate: null, status: 'published', cellId: '270803', sector: 'Nyamabuye', cell: 'Gitarama', district: 'Muhanga', province: 'Southern Province', createdByName: 'Mukamana Solange' },
            ].map((entry) => (
              <li key={entry.id} className="card gov-row demo-row">
                <div className="gov-row-main">
                  <div className="gov-row-title">
                    <strong>{entry.title}</strong>
                    <span className={`chip ${entry.status === 'published' ? 'chip-open' : 'chip-done'}`}>
                      {entry.status === 'published' ? t('Published') : t('Archived')}
                    </span>
                    {entry.kind === 'schedule' && entry.eventDate && (
                      <span className="chip chip-done">{formatDate(entry.eventDate)}</span>
                    )}
                  </div>
                  <p>{entry.body}</p>
                  <span className="muted small">
                    {entry.cellId
                      ? t('{cell} cell · {sector} sector · {district}', {
                          cell: entry.cell ?? '',
                          sector: entry.sector,
                          district: entry.district,
                        })
                      : t('All cells in {sector} · {district}', {
                          sector: entry.sector,
                          district: entry.district,
                        })}{' '}
                    · {entry.createdByName}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <ul className="list">
          {visible.map((entry) => (
            <li key={entry.id} className="card gov-row">
              <div className="gov-row-main">
                <div className="gov-row-title">
                  <strong>{entry.title}</strong>
                  <span className={`chip ${entry.status === 'published' ? 'chip-open' : 'chip-done'}`}>
                    {entry.status === 'published' ? t('Published') : t('Archived')}
                  </span>
                  {entry.kind === 'schedule' && entry.eventDate && (
                    <span className="chip chip-done">{formatDate(entry.eventDate)}</span>
                  )}
                </div>
                <p>{entry.body}</p>
                <span className="muted small">
                  {entry.cellId
                    ? t('{cell} cell · {sector} sector · {district}', {
                        cell: entry.cell ?? '',
                        sector: entry.sector,
                        district: entry.district,
                      })
                    : t('All cells in {sector} · {district}', {
                        sector: entry.sector,
                        district: entry.district,
                      })}{' '}
                  · {entry.createdByName}
                </span>
              </div>
              {entry.status === 'published' &&
                (archiveId === entry.id ? (
                  <div className="gov-row-actions">
                    <button
                      className="btn btn-danger btn-compact"
                      onClick={async () => {
                        try {
                          await archiveAnnouncement(entry.id);
                          setArchiveId(null);
                          toast(t('Notice archived.'), 'info');
                          await load();
                        } catch (err) {
                          toast(
                            describeApiError(err, t('The notice could not be archived.')),
                            'warn',
                          );
                        }
                      }}
                    >
                      {t('Archive')}
                    </button>
                    <button className="btn btn-plain btn-compact" onClick={() => setArchiveId(null)}>
                      {t('Cancel')}
                    </button>
                  </div>
                ) : (
                  <button
                    className="btn btn-ghost btn-compact"
                    onClick={() => setArchiveId(entry.id)}
                  >
                    {t('Archive')}
                  </button>
                ))}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
