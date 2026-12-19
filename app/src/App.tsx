import { useEffect, useRef, useState } from 'react';
import { parseRoute, useHashRoute, navigate, type Route } from './lib/router';
import { useConnectivity } from './lib/useConnectivity';
import { startSyncLoop } from './lib/sync/engine';
import { startFeedLoop, useFeedState } from './lib/feed';
import { useAuth } from './lib/auth/useAuth';
import { useIdleLock } from './lib/lock';
import { hasPermission, ROLE_META } from './lib/auth/roles';
import { useT } from './lib/i18n';
import { Sessions } from './pages/Sessions';
import { SessionDetail } from './pages/SessionDetail';
import { Import } from './pages/Import';
import { People } from './pages/People';
import { Integrity } from './pages/Integrity';
import { AuditDetail } from './pages/AuditDetail';
import { Sync } from './pages/Sync';
import { Login } from './pages/Login';
import { Account } from './pages/Account';
import { Console } from './pages/Console';
import { ConsoleVillage } from './pages/ConsoleVillage';
import { ConsoleReport } from './pages/ConsoleReport';
import { Feeds } from './pages/Feeds';
import { Landing } from './pages/Landing';
import { PublicInfo } from './pages/PublicInfo';
import { Announcements } from './pages/Announcements';
import { Fines } from './pages/Fines';
import { Admin } from './pages/Admin';
import { LockScreen } from './components/LockScreen';
import { Sidebar, initials } from './components/Sidebar';
import { Icon } from './components/Icon';
import { CommandPalette } from './components/CommandPalette';
import { Toaster } from './components/Toaster';

function Page({ route }: { route: Route }) {
  switch (route.name) {
    case 'session':
      return <SessionDetail sessionId={route.id} />;
    case 'import':
      return <Import />;
    case 'people':
      return <People />;
    case 'integrity':
      return <Integrity />;
    case 'sync':
      return <Sync />;
    case 'console':
      return <Console />;
    case 'consoleVillage':
      return <ConsoleVillage villageId={route.id} />;
    case 'consoleReport':
      return <ConsoleReport />;
    case 'feeds':
      return <Feeds />;
    case 'public':
      return <PublicInfo />;
    case 'announcements':
      return <Announcements />;
    case 'fines':
      return <Fines />;
    case 'admin':
      return <Admin />;
    case 'login':
      return <Login />;
    case 'account':
      return <Account />;
    case 'audit':
      return <AuditDetail auditId={route.id} />;
    default:
      return <Sessions />;
  }
}

const SECTION: Record<Route['name'], string> = {
  sessions: 'Sessions',
  session: 'Sessions',
  import: 'Import roster',
  people: 'People',
  integrity: 'Integrity',
  audit: 'Integrity',
  sync: 'Sync',
  console: 'Console',
  consoleVillage: 'Console',
  consoleReport: 'Console',
  feeds: 'Import roster',
  public: 'Public information',
  announcements: 'Announcements',
  fines: 'Fines',
  admin: 'Administration',
  login: 'Account',
  account: 'Account',
};

function readCollapsed(): boolean {
  try {
    return localStorage.getItem('umuganda.sidebar.collapsed') === '1';
  } catch {
    return false;
  }
}

export default function App() {
  const t = useT();
  const route = parseRoute(useHashRoute());
  const { online, pending } = useConnectivity();
  const auth = useAuth();
  const feed = useFeedState();
  const officer = auth.officer;
  const [locked, unlock] = useIdleLock(Boolean(officer) && !auth.expired);
  const [menuOpen, setMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const menuBtn = useRef<HTMLButtonElement>(null);
  const menuWasOpen = useRef(false);

  const routeId = 'id' in route ? route.id : '';

  // Ctrl/⌘+K is the one shortcut officers ask for on a laptop. It opens the
  // same permission-filtered actions as the sidebar, never a hidden bypass.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // The shell has exactly one scroll container. A new page starts at its top;
  // scrolling `window` here would leave the real container where it was.
  useEffect(() => {
    document.getElementById('main')?.scrollTo({ top: 0, behavior: 'auto' });
    document.getElementById('public-main')?.scrollTo({ top: 0, behavior: 'auto' });
    setPaletteOpen(false);
  }, [route.name, routeId]);

  useEffect(() => {
    if (officer) return startSyncLoop();
  }, [officer?.id]);

  // The roster feed follows the same rule as sync: only a signed-in officer
  // with roster access may fetch it, and a failure never blocks capture.
  useEffect(() => {
    if (!officer || !hasPermission(officer.role, 'roster.read')) return;
    return startFeedLoop();
  }, [officer?.id]);

  // A drawer that survives navigation would hide the page it just opened.
  useEffect(() => {
    if (!menuWasOpen.current) return;
    menuWasOpen.current = false;
    setMenuOpen(false);
    requestAnimationFrame(() => document.getElementById('main')?.focus());
  }, [route.name, routeId]);

  // Dismissing the drawer (Escape, scrim) returns focus to the control that
  // opened it. A navigation is handled above and lands on the new page.
  useEffect(() => {
    if (menuOpen) {
      menuWasOpen.current = true;
      return;
    }
    if (!menuWasOpen.current) return;
    menuWasOpen.current = false;
    menuBtn.current?.focus();
  }, [menuOpen]);

  useEffect(() => {
    try {
      localStorage.setItem('umuganda.sidebar.collapsed', collapsed ? '1' : '0');
    } catch {
      /* storage unavailable: the preference simply does not persist */
    }
  }, [collapsed]);

  useEffect(() => {
    if (!menuOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  // No officer on this device means no roster, no records, no navigation.
  // Signed-out visitors get the public landing page, and `#/public` is the
  // portal anyone can read without an account.
  if (!officer) {
    if (route.name === 'login') return <Login />;
    if (route.name === 'public') return <PublicInfo standalone />;
    return <Landing />;
  }

  const role = ROLE_META[officer.role];

  const announcement =
    feed.status === 'applied'
      ? t('New people added: {n}', { n: feed.applied })
      : feed.status === 'failed' && feed.message
        ? t('Feed check failed: {message}', { message: feed.message })
        : feed.status === 'current'
          ? t('Up to date')
          : '';

  return (
    <>
      <div
        className={`app ${collapsed ? 'sidebar-collapsed' : ''} ${menuOpen ? 'menu-open' : ''}`}
        inert={locked ? true : undefined}
        aria-hidden={locked ? true : undefined}
      >
        <a
          className="skip-link"
          href="#main"
          onClick={(e) => {
            e.preventDefault();
            const main = document.getElementById('main');
            main?.focus();
            main?.scrollIntoView({ block: 'start' });
          }}
        >
          {t('Skip to main content')}
        </a>

        <Sidebar
          officer={officer}
          route={route}
          open={menuOpen}
          collapsed={collapsed}
          onClose={() => setMenuOpen(false)}
          onToggleCollapsed={() => setCollapsed((value) => !value)}
        />

        {menuOpen && (
          <button
            type="button"
            className="sidebar-scrim"
            aria-label={t('Close menu')}
            tabIndex={-1}
            onClick={() => setMenuOpen(false)}
          />
        )}

        <div className="app-main" inert={menuOpen ? true : undefined}>
          <header className="topbar">
            <button
              ref={menuBtn}
              type="button"
              className="menu-btn"
              aria-label={t('Open menu')}
              aria-controls="sidebar"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen(true)}
            >
              <Icon name="menu" />
            </button>

            <div className="topbar-context">
              <span className="topbar-eyebrow">{t('Umuganda attendance')}</span>
              <strong>{t(SECTION[route.name])}</strong>
            </div>

            <button
              type="button"
              className="topbar-search"
              onClick={() => setPaletteOpen(true)}
              aria-label={t('Search or jump to')}
              title={`${t('Search or jump to')} (Ctrl K)`}
            >
              <Icon name="search" size={17} />
              <span className="topbar-search-label">{t('Search')}</span>
              <kbd>Ctrl K</kbd>
            </button>

            <nav className="topbar-side" aria-label={t('Main navigation')}>
              <button
                className={`conn ${online ? 'conn-up' : 'conn-down'}`}
                title={online ? t('Online — open sync') : t('Offline — open sync')}
                aria-label={`${online ? t('Online') : t('Offline')}${
                  pending > 0 ? ' · ' + t('{n} pending', { n: pending }) : ''
                }`}
                onClick={() => navigate('#/sync')}
              >
                <i className="dot" aria-hidden="true" />
                <span className="conn-label">{online ? t('Online') : t('Offline')}</span>
                {pending > 0 && <span className="pending">{t('{n} pending', { n: pending })}</span>}
              </button>
              <button
                className={`officer-chip ${auth.expired ? 'is-expired' : ''}`}
                title={auth.expired ? t('Session ended — open account') : t('Open account')}
                onClick={() => navigate('#/account')}
              >
                <span className="avatar" aria-hidden="true">
                  {initials(officer.name)}
                </span>
                <span className="officer-id">
                  <span className="officer-name">{officer.name}</span>
                  <span className="officer-role">{t(role.label)}</span>
                </span>
              </button>
            </nav>
          </header>

          {auth.expired && (
            <div className="session-banner" role="status">
              <span>
                {t(
                  'Session ended. Records are still captured and attributed to {name}; syncing resumes after sign-in.',
                  { name: officer.name },
                )}
              </span>
              <button className="btn btn-ghost btn-compact" onClick={() => navigate('#/account')}>
                {t('Sign in')}
              </button>
            </div>
          )}

          <div className="sr-only" aria-live="polite" aria-atomic="true">
            {announcement}
          </div>

          <main id="main" tabIndex={-1}>
            <div className="page-enter" key={`${route.name}:${routeId}`}>
              <Page route={route} />
            </div>
          </main>

          <footer className="foot">
            <span className="muted small">
              {t('Signed in as {name} · {role}. Records are stored on this device until synced.', {
                name: officer.name,
                role: t(role?.label ?? officer.role),
              })}
            </span>
          </footer>
        </div>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <Toaster />
      {locked && <LockScreen officer={officer} onUnlocked={unlock} />}
    </>
  );
}
