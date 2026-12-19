#!/usr/bin/env node
/**
 * Client/server role parity.
 *
 *   npm run test:roles
 *
 * The UI must not offer an action the server will refuse, nor hide one it
 * would allow. The two permission tables are maintained separately (the client
 * cannot import server code at runtime), so they are compared here.
 */
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { LEVEL_PERMISSION, ROLE_PERMISSIONS, ROLES } from '../../server/roles.mjs';

const bundle = await build({
  entryPoints: ['src/lib/auth/roles.ts'],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  logLevel: 'silent',
});

const code = bundle.outputFiles[0].text;
const client = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

let checked = 0;

assert.deepEqual(client.ROLES, ROLES, 'role list differs between client and server');
checked += 1;

for (const role of ROLES) {
  assert.deepEqual(
    client.ROLE_PERMISSIONS[role],
    ROLE_PERMISSIONS[role],
    `permissions for ${role} differ`,
  );
  checked += 1;
}

assert.deepEqual(
  client.LEVEL_PERMISSION,
  LEVEL_PERMISSION,
  'attestation-level permissions differ',
);
checked += 1;

// The rule that must never be granted, on either side.
for (const role of ROLES) {
  assert.ok(
    !ROLE_PERMISSIONS[role].includes('identity.attribute'),
    `${role} must not be able to change identity attributes`,
  );
  checked += 1;
}

console.log(`  ${checked} role rules agree between client and server\n`);
