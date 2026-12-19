import { useEffect, useRef } from 'react';
import { can } from '../lib/auth/session';
import type { Officer } from '../lib/auth/session';
import { hasPermission, ROLE_META } from '../lib/auth/roles';
import type { Route } from '../lib/router';
import { navigate } from '../lib/router';
import { useT } from '../lib/i18n';
import { Icon, type IconName } from './Icon';

/** First letters of the first two names, for the avatar. */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0][0] ?? '';
  const second = parts.length > 1 ? (parts[parts.length - 1][0] ?? '') : '';
  return (first + second).toUpperCase();
}

interface NavEntry {
  key: string;
  label: string;
  icon: IconName;
  href: string;
  active: boolean;
  show: boolean;
}

export function Sidebar({
  officer,
  route,
  open,
  collapsed,
  onClose,
  onToggleCollapsed,
}: {
  officer: Officer;
  route: Route;
  open: boolean;
  collapsed: boolean;
  onClose: () => void;
  onToggleCollapsed: () => void;
}) {
  const t = useT();
  const role = ROLE_META[officer.role];
  const asideRef = useRef<HTMLElement>(null);

  // Opening the drawer should move keyboard focus into it, not leave it on
  // the menu button behind the scrim.
  useEffect(() => {
    if (!open) return;
    const aside = asideRef.current;
    if (!aside) return;
    const target =
      aside.querySelector<HTMLElement>('[aria-current="page"]') ??
      aside.querySelector<HTMLElement>('.nav-item');
    target?.focus();
  }, [open]);

  const items: NavEntry[] = [
    {
      key: 'sessions',
      label: t('Sessions'),
      icon: 'calendar',
      href: '#/',
      active: route.name === 'sessions' || route.name === 'session',
      show: true,
    },
    {
      key: 'people',
      label: t('People'),
      icon: 'users',
      href: '#/people',
      active: route.name === 'people',
      show: true,
    },
    {
      key: 'integrity',
      label: t('Integrity'),
      icon: 'shield',
      href: '#/integrity',
      active: route.name === 'integrity' || route.name === 'audit',
      show: true,
    },
    {
      key: 'public',
      label: t('Public information'),
      icon: 'sparkles',
      href: '#/public',
      active: route.name === 'public',
      show: true,
    },
    {
      key: 'announcements',
      label: t('Announcements'),
      icon: 'file',
      href: '#/announcements',
      active: route.name === 'announcements',
      show: can('announcement.publish'),
    },
    {
      key: 'fines',
      label: t('Fines'),
      icon: 'alert',
      href: '#/fines',
      active: route.name === 'fines',
      show: can('fine.propose') || can('fine.approve'),
    },
    {
      key: 'import',
      label: t('Import roster'),
      icon: 'upload',
      href: '#/import',
      active: route.name === 'import',
      show: can('roster.import'),
    },
    {
      key: 'feeds',
      label: t('Roster feeds'),
      icon: 'layers',
      href: '#/feeds',
      active: route.name === 'feeds',
      show: can('roster.import'),
    },
    {
      key: 'sync',
      label: t('Sync'),
      icon: 'sync',
      href: '#/sync',
      active: route.name === 'sync',
      show: true,
    },
    {
      key: 'console',
      label: t('Console'),
      icon: 'chart',
      href: '#/console',
      active:
        route.name === 'console' ||
        route.name === 'consoleVillage' ||
        route.name === 'consoleReport',
      show: hasPermission(officer.role, 'report.read'),
    },
    {
      key: 'account',
      label: t('Account'),
      icon: 'user',
      href: '#/account',
      active: route.name === 'account',
      show: true,
    },
  ];

  if (can('admin.manage')) {
    items.splice(items.length - 1, 0, {
      key: 'admin',
      label: t('Administration'),
      icon: 'lock',
      href: '#/admin',
      active: route.name === 'admin',
      show: true,
    });
  }

  return (
    <aside
      ref={asideRef}
      id="sidebar"
      className={`sidebar ${open ? 'is-open' : ''} ${collapsed ? 'is-collapsed' : ''}`}
      aria-label={t('Main navigation')}
    >
      <div className="sidebar-brand">
        <img
          className="brand-logo"
          src="/logo-emblem.png"
          alt=""
          width={40}
          height={40}
          aria-hidden="true"
        />
        <span className="sidebar-brand-text">
          <strong>Umuganda</strong>
          <em>{t('attendance')}</em>
        </span>
        <button
          type="button"
          className="sidebar-collapse"
          onClick={onToggleCollapsed}
          aria-label={collapsed ? t('Expand menu') : t('Collapse menu')}
          title={collapsed ? t('Expand menu') : t('Collapse menu')}
        >
          <Icon name={collapsed ? 'chevron-right' : 'chevron-left'} size={18} />
        </button>
      </div>

      <p className="sidebar-kicker">{t('Navigation')}</p>

      <nav className="sidebar-nav">
        {items
          .filter((item) => item.show)
          .map((item) => (
            <button
              key={item.key}
              type="button"
              className="nav-item"
              aria-current={item.active ? 'page' : undefined}
              aria-label={item.label}
              title={collapsed ? item.label : undefined}
              onClick={() => {
                navigate(item.href);
                onClose();
              }}
            >
              <Icon name={item.icon} className="nav-icon" />
              <span className="nav-label">{item.label}</span>
            </button>
          ))}
      </nav>

      <div className="sidebar-foot">
        <button
          type="button"
          className="sidebar-officer"
          onClick={() => {
            navigate('#/account');
            onClose();
          }}
          aria-label={t('Open account')}
        >
          <span className="avatar" aria-hidden="true">
            {initials(officer.name)}
          </span>
          <span className="sidebar-officer-text">
            <strong>{officer.name}</strong>
            <em>{t(role?.label ?? officer.role)}</em>
          </span>
        </button>
      </div>
    </aside>
  );
}
