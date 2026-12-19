import { useEffect, useState } from 'react';

export type Route =
  | { name: 'sessions' }
  | { name: 'session'; id: string }
  | { name: 'import' }
  | { name: 'people' }
  | { name: 'integrity' }
  | { name: 'sync' }
  | { name: 'console' }
  | { name: 'consoleVillage'; id: string }
  | { name: 'consoleReport' }
  | { name: 'feeds' }
  | { name: 'public' }
  | { name: 'announcements' }
  | { name: 'fines' }
  | { name: 'admin' }
  | { name: 'login' }
  | { name: 'account' }
  | { name: 'audit'; id: string };

/**
 * Hash routing keeps the app to a single bundle and works from `file://`
 * as well as a server — useful when officials sideload the PWA.
 */
export function useHashRoute(): string {
  const [hash, setHash] = useState(() => window.location.hash || '#/');
  useEffect(() => {
    const onChange = () => setHash(window.location.hash || '#/');
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return hash;
}

export function navigate(to: string): void {
  window.location.hash = to;
}

export function parseRoute(hash: string): Route {
  const session = hash.match(/^#\/session\/(.+)$/);
  if (session) return { name: 'session', id: session[1] };
  const audit = hash.match(/^#\/audit\/(.+)$/);
  if (audit) return { name: 'audit', id: audit[1] };
  if (/^#\/import/.test(hash)) return { name: 'import' };
  if (/^#\/people/.test(hash)) return { name: 'people' };
  if (/^#\/integrity/.test(hash)) return { name: 'integrity' };
  if (/^#\/sync/.test(hash)) return { name: 'sync' };
  if (/^#\/console\/print/.test(hash)) return { name: 'consoleReport' };
  const village = hash.match(/^#\/console\/village\/(.+)$/);
  if (village) return { name: 'consoleVillage', id: decodeURIComponent(village[1]) };
  if (/^#\/console/.test(hash)) return { name: 'console' };
  if (/^#\/feeds/.test(hash)) return { name: 'feeds' };
  if (/^#\/public/.test(hash)) return { name: 'public' };
  if (/^#\/announcements/.test(hash)) return { name: 'announcements' };
  if (/^#\/fines/.test(hash)) return { name: 'fines' };
  if (/^#\/admin/.test(hash)) return { name: 'admin' };
  if (/^#\/login/.test(hash)) return { name: 'login' };
  if (/^#\/account/.test(hash)) return { name: 'account' };
  return { name: 'sessions' };
}
