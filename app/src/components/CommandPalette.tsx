import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import { can } from '../lib/auth/session';
import { navigate } from '../lib/router';
import { useT } from '../lib/i18n';
import { formatDate } from '../lib/date';
import { syncNow } from '../lib/sync/engine';
import { useSheetFocus } from '../lib/focus';
import { toast } from '../lib/toast';
import { Icon, type IconName } from './Icon';

interface Item {
  id: string;
  label: string;
  hint?: string;
  group: string;
  icon: IconName;
  keywords?: string;
  run: () => void;
}

/**
 * Command palette (Ctrl/⌘ + K).
 *
 * Officers work at speed with a keyboard, often on a laptop at the sector
 * office. The palette is a second route into the same permission-filtered
 * actions, never a way around them: every entry is built from `can()`.
 */
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  useSheetFocus(panelRef, onClose);

  const data = useLiveQuery(async () => {
    const [sessions, villages, persons] = await Promise.all([
      db.sessions.orderBy('date').reverse().limit(12).toArray(),
      db.villages.toArray(),
      db.persons.limit(400).toArray(),
    ]);
    return { sessions, villages, persons };
  }, []);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActive(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 30);
    return () => window.clearTimeout(timer);
  }, [open]);

  const items = useMemo<Item[]>(() => {
    const list: Item[] = [];
    const close = () => onClose();
    const go = (href: string) => {
      close();
      navigate(href);
    };

    list.push({
      id: 'go-sessions',
      label: t('Sessions'),
      group: t('Go to'),
      icon: 'calendar',
      run: () => go('#/'),
    });
    list.push({
      id: 'go-people',
      label: t('People'),
      group: t('Go to'),
      icon: 'users',
      run: () => go('#/people'),
    });
    list.push({
      id: 'go-integrity',
      label: t('Integrity'),
      group: t('Go to'),
      icon: 'shield',
      run: () => go('#/integrity'),
    });
    list.push({
      id: 'go-sync',
      label: t('Sync'),
      group: t('Go to'),
      icon: 'sync',
      run: () => go('#/sync'),
    });
    if (can('roster.import')) {
      list.push({
        id: 'go-import',
        label: t('Import roster'),
        group: t('Go to'),
        icon: 'upload',
        run: () => go('#/import'),
      });
      list.push({
        id: 'go-feeds',
        label: t('Roster feeds'),
        group: t('Go to'),
        icon: 'layers',
        run: () => go('#/feeds'),
      });
    }
    if (can('report.read')) {
      list.push({
        id: 'go-console',
        label: t('Console'),
        group: t('Go to'),
        icon: 'chart',
        run: () => go('#/console'),
      });
    }
    list.push({
      id: 'go-public',
      label: t('Public information'),
      group: t('Go to'),
      icon: 'sparkles',
      run: () => go('#/public'),
    });
    if (can('announcement.publish')) {
      list.push({
        id: 'go-announcements',
        label: t('Announcements'),
        group: t('Go to'),
        icon: 'file',
        run: () => go('#/announcements'),
      });
    }
    if (can('fine.propose') || can('fine.approve')) {
      list.push({
        id: 'go-fines',
        label: t('Fines'),
        group: t('Go to'),
        icon: 'alert',
        run: () => go('#/fines'),
      });
    }
    if (can('admin.manage')) {
      list.push({
        id: 'go-admin',
        label: t('Administration'),
        group: t('Go to'),
        icon: 'lock',
        run: () => go('#/admin'),
      });
    }
    list.push({
      id: 'go-account',
      label: t('Account'),
      group: t('Go to'),
      icon: 'user',
      run: () => go('#/account'),
    });

    const next = data?.sessions.find((session) => session.status !== 'closed');
    if (can('attendance.capture')) {
      list.push({
        id: 'act-capture',
        label: t('Record attendance'),
        hint: next ? formatDate(next.date) : t('Roster first'),
        group: t('Quick actions'),
        icon: 'plus',
        keywords: 'capture attendance session',
        run: () => go(next ? `#/session/${next.id}` : '#/people'),
      });
    }
    list.push({
      id: 'act-sync',
      label: t('Sync now'),
      group: t('Quick actions'),
      icon: 'sync',
      keywords: 'send queue upload',
      run: async () => {
        close();
        const result = await syncNow();
        if (result.ok) {
          toast(
            t('Synced {sent} sent, {pulled} received.', {
              sent: result.pushed,
              pulled: result.pulled,
            }),
          );
        } else {
          toast(t('Sync did not complete. The queue is safe.'), 'warn');
        }
      },
    });
    if (can('roster.import')) {
      list.push({
        id: 'act-feed',
        label: t('Publish a roster feed'),
        group: t('Quick actions'),
        icon: 'layers',
        run: () => go('#/feeds'),
      });
    }
    if (can('report.read')) {
      list.push({
        id: 'act-print',
        label: t('Print view'),
        group: t('Quick actions'),
        icon: 'file',
        run: () => go('#/console/print'),
      });
    }

    if (data) {
      const villageName = (id: string) =>
        data.villages.find((village) => village.id === id)?.name ?? id;
      for (const session of data.sessions) {
        list.push({
          id: `session-${session.id}`,
          label: `${formatDate(session.date)} · ${villageName(session.villageId)}`,
          hint: `${session.startTime}–${session.endTime} · ${t(session.status)}`,
          group: t('Sessions'),
          icon: 'calendar',
          keywords: `${session.date} ${session.status} ${villageName(session.villageId)}`,
          run: () => go(`#/session/${session.id}`),
        });
      }
      for (const person of data.persons) {
        if (person.status === 'archived') continue;
        list.push({
          id: `person-${person.id}`,
          label: `${person.lastName} ${person.firstName}`,
          hint: `${person.householdId.replace(/^hh_/, 'HH ')} · ${villageName(person.villageId)}`,
          group: t('People'),
          icon: 'user',
          keywords: `${person.firstName} ${person.lastName} ${person.nationalId ?? ''}`,
          run: () => go(`#/people?q=${encodeURIComponent(`${person.lastName} ${person.firstName}`)}`),
        });
      }
    }

    return list;
  }, [data, onClose, t]);

  const normalized = query.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!normalized) return items;
    return items.filter((item) =>
      `${item.label} ${item.hint ?? ''} ${item.group} ${item.keywords ?? ''}`
        .toLowerCase()
        .includes(normalized),
    );
  }, [items, normalized]);

  useEffect(() => {
    setActive(0);
  }, [normalized]);

  useEffect(() => {
    const node = listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`);
    node?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  if (!open) return null;

  let lastGroup = '';

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((index) => (filtered.length === 0 ? 0 : (index + 1) % filtered.length));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((index) =>
        filtered.length === 0 ? 0 : (index - 1 + filtered.length) % filtered.length,
      );
    } else if (event.key === 'Enter') {
      event.preventDefault();
      filtered[active]?.run();
    }
  }

  return (
    <div className="cmdk-backdrop" onClick={onClose}>
      <div
        ref={panelRef}
        className="cmdk"
        role="dialog"
        aria-modal="true"
        aria-label={t('Search or jump to')}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="cmdk-field">
          <Icon name="search" size={19} />
          <input
            ref={inputRef}
            type="text"
            className="cmdk-input"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder={t('Search pages, sessions and people…')}
            aria-label={t('Search or jump to')}
            aria-controls="cmdk-results"
            aria-activedescendant={filtered[active] ? `cmdk-${filtered[active].id}` : undefined}
            autoComplete="off"
            spellCheck={false}
          />
          <kbd className="cmdk-esc">Esc</kbd>
        </div>

        <ul className="cmdk-results" id="cmdk-results" role="listbox" ref={listRef}>
          {filtered.length === 0 && (
            <li className="cmdk-empty">{t('No matches.')}</li>
          )}
          {filtered.map((item, index) => {
            const showGroup = item.group !== lastGroup;
            lastGroup = item.group;
            return (
              <li key={item.id}>
                {showGroup && <p className="cmdk-group">{item.group}</p>}
                <button
                  type="button"
                  id={`cmdk-${item.id}`}
                  data-index={index}
                  role="option"
                  aria-selected={index === active}
                  className={`cmdk-item ${index === active ? 'is-active' : ''}`}
                  onMouseEnter={() => setActive(index)}
                  onClick={item.run}
                >
                  <span className="cmdk-icon" aria-hidden="true">
                    <Icon name={item.icon} size={17} />
                  </span>
                  <span className="cmdk-copy">
                    <strong>{item.label}</strong>
                    {item.hint && <em>{item.hint}</em>}
                  </span>
                  <Icon name="arrow-right" size={15} className="cmdk-arrow" />
                </button>
              </li>
            );
          })}
        </ul>

        <div className="cmdk-foot">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> {t('to move')}
          </span>
          <span>
            <kbd>↵</kbd> {t('to open')}
          </span>
        </div>
      </div>
    </div>
  );
}
