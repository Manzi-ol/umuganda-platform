import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import { villageById } from '../db/geography';
import { navigate, useHashRoute } from '../lib/router';
import { can, currentOfficer } from '../lib/auth/session';
import { PersonSheet } from '../components/PersonSheet';
import { Icon } from '../components/Icon';
import { Segmented, StatTile } from '../components/Visuals';
import { useT } from '../lib/i18n';
import type { Person } from '../db/types';

type PeopleFilter = 'all' | 'missing-id' | 'missing-phone' | 'exempt' | 'archived';
type SortKey = 'name' | 'household';

/**
 * The village roster.
 *
 * Identity is the household, so the roster can be read either as a list of
 * people or as households. Missing national IDs and phone numbers are shown as
 * warnings — they block nothing, because residency is the binding key.
 */
export function People() {
  const t = useT();
  const hash = useHashRoute();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<PeopleFilter>('all');
  const [sort, setSort] = useState<SortKey>('name');
  const [grouped, setGrouped] = useState(false);
  const [editing, setEditing] = useState<Person | null | undefined>(undefined);

  // The command palette can deep-link "find this person" without a person
  // route: the roster opens with the search already filled in.
  useEffect(() => {
    const match = hash.match(/[?&]q=([^&]+)/);
    if (match) setQuery(decodeURIComponent(match[1]));
  }, [hash]);

  const data = useLiveQuery(async () => {
    const persons = await db.persons.toArray();
    // The roster is scoped by the officer's villages, not by whichever unit
    // happens to sort first in the reference table.
    const officer = currentOfficer();
    const villageId =
      officer?.villages?.[0] ??
      persons.find((person) => person.status !== 'archived')?.villageId;
    const village = villageId ? villageById(villageId) : undefined;
    return { persons, village };
  }, []);

  const active = useMemo(
    () => (data?.persons ?? []).filter((p) => p.status !== 'archived'),
    [data],
  );

  if (!data) return <p className="muted pad">{t('Loading…')}</p>;
  if (!data.village) return <p className="muted pad">{t('No village configured.')}</p>;

  const households = new Set(active.map((p) => p.householdId)).size;
  const missingId = active.filter((p) => !p.nationalId).length;
  const missingPhone = active.filter((p) => !p.msisdn).length;
  const archived = data.persons.length - active.length;
  const exempt = active.filter((p) => p.exemption && p.exemption !== 'none').length;
  const mayEdit = can('roster.edit');

  const q = query.trim().toLowerCase();
  const list = data.persons
    .filter((p) => {
      const isArchived = p.status === 'archived';
      if (filter === 'archived' && !isArchived) return false;
      if (filter !== 'archived' && isArchived) return false;
      if (filter === 'missing-id' && p.nationalId) return false;
      if (filter === 'missing-phone' && p.msisdn) return false;
      if (filter === 'exempt' && !(p.exemption && p.exemption !== 'none')) return false;
      if (!q) return true;
      return `${p.firstName} ${p.lastName} ${p.householdId} ${p.nationalId ?? ''} ${p.msisdn ?? ''}`
        .toLowerCase()
        .includes(q);
    })
    .sort((a, b) => {
      if (grouped || sort === 'household') {
        return (
          a.householdId.localeCompare(b.householdId, undefined, { numeric: true }) ||
          a.lastName.localeCompare(b.lastName)
        );
      }
      return a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName);
    });

  const householdGroups = list.reduce<{ id: string; members: Person[] }[]>((groups, person) => {
    const last = groups[groups.length - 1];
    if (last && last.id === person.householdId) last.members.push(person);
    else groups.push({ id: person.householdId, members: [person] });
    return groups;
  }, []);

  return (
    <div className="pad">
      <button className="btn btn-plain back" onClick={() => navigate('#/')}>
        ← {t('Sessions')}
      </button>

      <div className="page-head people-head">
        <div>
          <h1>{t('People')}</h1>
          <p className="muted small">
            {t('{n} active · {households} households', {
              n: active.length,
              households,
            })}
            {archived > 0 ? ` · ${t('{n} archived', { n: archived })}` : ''} ·{' '}
            {data.village.name} · {data.village.cell}, {data.village.sector},{' '}
            {data.village.district}
          </p>
        </div>
        {mayEdit && (
          <button className="btn btn-neon" onClick={() => setEditing(null)}>
            <Icon name="plus" size={18} />
            {t('Add person')}
          </button>
        )}
      </div>

      <section className="people-stats" aria-label={t('Roster summary')}>
        <StatTile label={t('Active')} value={active.length} note={t('On the roster')} tone="good" />
        <StatTile
          label={t('Households')}
          value={households}
          note={t('Residency is the key')}
        />
        <StatTile
          label={t('Missing national ID')}
          value={missingId}
          note={t('Optional, warned')}
          tone={missingId > 0 ? 'warn' : 'good'}
        />
        <StatTile
          label={t('Missing phone')}
          value={missingPhone}
          note={t('Optional, warned')}
          tone={missingPhone > 0 ? 'warn' : 'good'}
        />
      </section>

      <div className="toolbar people-toolbar">
        <label className="search-field grow">
          <Icon name="search" size={18} />
          <input
            type="search"
            placeholder={t('Search name, household or national ID')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label={t('Search people')}
          />
          {query && (
            <button
              type="button"
              className="search-clear"
              aria-label={t('Clear search')}
              onClick={() => setQuery('')}
            >
              <Icon name="x" size={15} />
            </button>
          )}
        </label>

        <label className="select-field">
          <span className="sr-only">{t('Sort')}</span>
          <select
            className="input"
            value={sort}
            onChange={(event) => setSort(event.target.value as SortKey)}
          >
            <option value="name">{t('Name A–Z')}</option>
            <option value="household">{t('Household code')}</option>
          </select>
        </label>

        <button
          type="button"
          className={`btn toggle-btn ${grouped ? 'is-on' : ''}`}
          aria-pressed={grouped}
          onClick={() => setGrouped((value) => !value)}
        >
          <Icon name="layers" size={17} />
          {t('Group by household')}
        </button>
      </div>

      <div className="people-filters">
        <Segmented
          label={t('Filter people')}
          value={filter}
          onChange={(next) => setFilter(next)}
          options={[
            { value: 'all', label: t('All'), count: active.length },
            { value: 'missing-id', label: t('Missing national ID'), count: missingId },
            { value: 'missing-phone', label: t('Missing phone'), count: missingPhone },
            { value: 'exempt', label: t('Exempt'), count: exempt },
            { value: 'archived', label: t('Archived'), count: archived },
          ]}
        />
      </div>

      {!mayEdit && (
        <p className="notice">
          {t(
            'This role reads the roster but does not change it. Roster edits are limited to the village official and above.',
          )}
        </p>
      )}

      {list.length === 0 ? (
        <div className="empty-state">
          <span className="empty-icon" aria-hidden="true">
            <Icon name="users" size={24} />
          </span>
          <strong>{t('No one matches this filter.')}</strong>
          <button
            className="btn btn-plain small"
            onClick={() => {
              setFilter('all');
              setQuery('');
            }}
          >
            {t('Clear filters')}
          </button>
        </div>
      ) : active.length === 0 && data.village ? (
        <div className="demo-data">
          <div className="dash-card-head">
            <div>
              <p className="dash-eyebrow">{t('Sample data')}</p>
              <h2 className="console-subtitle">{t('Example people (demo)')}</h2>
            </div>
            <span className="muted small">{t('Real people appear after roster import or sync.')}</span>
          </div>
          <ul className="list">
            {[
              { id: 'demo_p_1', firstName: 'Claudine', lastName: 'Ingabire', sex: 'F', nationalId: '1198470012345678', msisdn: '0788100203', disability: 'no', exemption: 'none', status: 'active', householdId: 'hh_demo_1', villageId: 'vil_27080101' },
              { id: 'demo_p_2', firstName: 'Jean', lastName: 'Ingabire', sex: 'M', nationalId: '1198070056781234', msisdn: '0788100204', disability: 'no', exemption: 'none', status: 'active', householdId: 'hh_demo_1', villageId: 'vil_27080101' },
              { id: 'demo_p_3', firstName: 'Emmanuel', lastName: 'Nsengimana', sex: 'M', nationalId: undefined, msisdn: '0788100205', disability: 'no', exemption: 'age', status: 'active', householdId: 'hh_demo_2', villageId: 'vil_27080201' },
              { id: 'demo_p_4', firstName: 'Alice', lastName: 'Uwimana', sex: 'F', nationalId: '1199070012345678', msisdn: '0788100206', disability: 'no', exemption: 'none', status: 'active', householdId: 'hh_demo_3', villageId: 'vil_27080301' },
            ].map((p) => (
              <li key={p.id}>
                <PersonRow p={p as unknown as Person} mayEdit={mayEdit} onOpen={() => setEditing(undefined as unknown as Person | null | undefined)} t={t} />
              </li>
            ))}
          </ul>
        </div>
      ) : grouped ? (
        householdGroups.map((group) => (
          <section className="household-block" key={group.id}>
            <header className="household-head">
              <span className="household-badge" aria-hidden="true">
                <Icon name="layers" size={16} />
              </span>
              <div>
                <strong>
                  {t('Household {code}', {
                    code: group.id.replace(/^hh_/, ''),
                  })}
                </strong>
                <span className="muted small">
                  {t('{n} member(s)', { n: group.members.length })}
                </span>
              </div>
              <span className="muted small household-gaps">
                {group.members.filter((p) => !p.nationalId).length > 0 &&
                  t('{n} missing ID', {
                    n: group.members.filter((p) => !p.nationalId).length,
                  })}
              </span>
            </header>
            <ul className="list">
              {group.members.map((p) => (
                <li key={p.id}>
                  <PersonRow p={p} mayEdit={mayEdit} onOpen={() => setEditing(p)} t={t} />
                </li>
              ))}
            </ul>
          </section>
        ))
      ) : (
        <ul className="list">
          {list.map((p) => (
            <li key={p.id}>
              <PersonRow p={p} mayEdit={mayEdit} onOpen={() => setEditing(p)} t={t} />
            </li>
          ))}
        </ul>
      )}

      {editing !== undefined && (
        <PersonSheet
          person={editing ?? undefined}
          villageId={data.village.id}
          onClose={() => setEditing(undefined)}
        />
      )}
    </div>
  );
}

function PersonRow({
  p,
  mayEdit,
  onOpen,
  t,
}: {
  p: Person;
  mayEdit: boolean;
  onOpen: () => void;
  t: (text: string, vars?: Record<string, string | number>) => string;
}) {
  const archived = p.status === 'archived';
  const exempt = p.exemption && p.exemption !== 'none';
  const exemptionLabel =
    p.exemption === 'age'
      ? 'Age'
      : p.exemption === 'disability'
        ? 'Disability'
        : p.exemption === 'duty'
          ? 'Duty'
          : p.exemption === 'other'
            ? 'Other'
            : p.exemption;
  return (
    <button
      className={`card person roster-row ${archived ? 'is-archived' : ''}`}
      disabled={!mayEdit}
      onClick={onOpen}
      title={mayEdit ? t('Edit person') : undefined}
    >
      <span className="person-avatar" aria-hidden="true">
        {(p.firstName[0] ?? '') + (p.lastName[0] ?? '')}
      </span>
      <div className="row-main">
        <span className="name">
          {p.lastName} {p.firstName}
        </span>
        <span className="muted small">
          {t('Household {code}', { code: p.householdId.replace(/^hh_/, '') })}
          {!p.nationalId && ` · ${t('no national ID')}`}
          {!p.msisdn && ` · ${t('no phone')}`}
        </span>
      </div>
      <div className="row-side">
        {archived && <span className="chip">{t('Archived')}</span>}
        {exempt && <span className="chip chip-warn">{t(exemptionLabel ?? '')}</span>}
        {p.disability && (
          <span className="chip" title={t('Lives with a disability')}>
            ♿
          </span>
        )}
        {!archived && !p.nationalId && (
          <span className="warn-dot" title={t('Missing national ID')} aria-label={t('Missing national ID')} />
        )}
        {!archived && !p.msisdn && (
          <span className="warn-dot warn-dot-soft" title={t('Missing phone')} aria-label={t('Missing phone')} />
        )}
      </div>
    </button>
  );
}
