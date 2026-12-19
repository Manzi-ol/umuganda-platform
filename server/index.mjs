#!/usr/bin/env node
/**
 * Local reference sync server.
 *
 *   npm run server
 *   npm run server -- --port 8787 --db server/data/umuganda.db
 *
 * Environment fallbacks: UMUGANDA_PORT, UMUGANDA_DB.
 *
 * The server starts empty. The first visit to the sign-in screen offers a
 * one-time setup form; the account it creates is the super administrator.
 * Until that form is completed, whoever reaches the server first could claim
 * it, so complete setup before exposing it. Set UMUGANDA_SETUP_TOKEN to
 * require a shared secret on that first call.
 *
 * Production deployment is the same HTTP contract against Postgres inside
 * Rwanda (server/schema.postgres.sql); nothing in the client knows the
 * difference.
 */
import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.mjs';
import { openStore } from './store.mjs';

const here = dirname(fileURLToPath(import.meta.url));

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const port = Number(arg('port', process.env.UMUGANDA_PORT ?? 8787));
const dbPath = resolve(arg('db', process.env.UMUGANDA_DB ?? resolve(here, 'data/umuganda.db')));

if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true });

const store = openStore(dbPath);

const app = createApp({
  store,
  log: (event, meta) => console.log(`[${new Date().toISOString()}] ${event}`, JSON.stringify(meta)),
});

const server = createServer(app);

server.listen(port, () => {
  const address = server.address();
  const shown = typeof address === 'object' && address ? address.port : port;
  const chain = store.verifyChain();
  console.log('');
  console.log('  Umuganda sync server');
  console.log(`  http://localhost:${shown}`);
  console.log(`  database   ${dbPath}`);
  console.log(`  officers   ${store.officerCount()} provisioned`);
  if (store.needsSetup()) {
    console.log('  setup      waiting — create the super administrator in the app');
  }
  console.log(`  chain      ${chain.ok ? `intact over ${chain.changes} change(s)` : `BROKEN at seq ${chain.brokenAt}`}`);
  console.log('');
});

function shutdown() {
  server.close(() => {
    store.close();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
