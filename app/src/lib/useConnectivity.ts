import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';

/**
 * Offline status + pending-sync count.
 *
 * Proposal §6.6: the UI must show connection state explicitly and must never
 * imply that an unsynced record is filed.
 */
export function useConnectivity() {
  const [online, setOnline] = useState(() => navigator.onLine);

  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);

  // "Pending" means "queued for the server", not "ever touched". The outbox is
  // the single source of truth, so the badge cannot drift from what will
  // actually be sent.
  const pending = useLiveQuery(() => db.outbox.count(), [], 0);

  return { online, pending: pending ?? 0 };
}
