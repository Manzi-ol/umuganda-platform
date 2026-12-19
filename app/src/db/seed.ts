import { db } from './db';
import { VILLAGES } from './geography';

/**
 * M11: the app starts clean.
 *
 * The earlier milestones shipped a demo village so every screen had something
 * to show. That is no longer acceptable: an officer must never wonder whether
 * a person on screen is real. The only thing seeded is *reference* geography —
 * the published sectors, cells and villages of the district. People, sessions,
 * attendance, audits, queues and the sync cursor are all emptied once.
 *
 * The reset is versioned in localStorage so it runs exactly once per browser,
 * including browsers that already held the M10 demo database. After that,
 * `seedIfEmpty()` is idempotent and the reset key is never revisited.
 */

const RESET_KEY = 'umuganda.m11.reset.v1';

/** Session, cursor and feed state belong to the device, not to IndexedDB. */
const DEVICE_KEYS = [
  'umuganda.session.v1',
  'umuganda.sync.cursor.v1',
  'umuganda.feed.state.v1',
  'umuganda.feed.applied.v1',
  'umuganda.feed.etag.v1',
];

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function resetAlreadyRan(): boolean {
  const store = storage();
  // Without storage we cannot prove the reset is ours to run. Clearing on every
  // launch would destroy real records, so we leave the database alone.
  if (!store) return true;
  return store.getItem(RESET_KEY) === '1';
}

function markReset(): void {
  try {
    storage()?.setItem(RESET_KEY, '1');
  } catch {
    /* private mode: the reset simply runs once more on the next launch */
  }
}

async function clearOperationalData(): Promise<void> {
  // Every table except reference geography. `db.tables` is used so a table
  // added by a later milestone cannot be silently left behind.
  const operational = db.tables.filter((table) => table.name !== 'villages');
  await db.transaction('rw', operational, async () => {
    await Promise.all(operational.map((table) => table.clear()));
  });
}

async function seedGeography(): Promise<void> {
  const count = await db.villages.count();
  if (count === VILLAGES.length) return;
  await db.transaction('rw', db.villages, async () => {
    await db.villages.clear();
    await db.villages.bulkPut(VILLAGES);
  });
}

export async function seedIfEmpty(): Promise<void> {
  if (!resetAlreadyRan()) {
    const store = storage();
    await clearOperationalData();
    for (const key of DEVICE_KEYS) store?.removeItem(key);
    markReset();
  }
  await seedGeography();
}
