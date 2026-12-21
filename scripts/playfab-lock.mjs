// Stops anyone making PlayFab accounts without signing in. The game never does, but the title ID is public, so
// a script could call PlayFab's anonymous logins (LoginWithCustomID and the like) itself, and every account made
// counts towards the title's player limit. This adds "deny" rules to the title's API policy.
//
// Usage:
//   npm run playfab:lock                      show what would be added, change nothing
//   npm run playfab:lock -- --apply           add the rules to the live title
//   npm run playfab:lock -- --google-only     also stop email sign-up (a script can invent emails); add --apply
//
// Signing in to an account that already exists keeps working. To undo one: Game Manager, or Admin/UpdatePolicy.
// Needs PLAYFAB_SECRET_KEY in .env.local (see playfab-deploy.mjs).

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const env = {};
for (const line of (await readFile(path.join(root, '.env.local'), 'utf8').catch(() => '')).split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}
Object.assign(env, process.env);
const titleId = env.VITE_PLAYFAB_TITLE_ID || '139BC9';
if (!env.PLAYFAB_SECRET_KEY) {
  console.error('Missing PLAYFAB_SECRET_KEY in .env.local.');
  process.exit(1);
}

/** Every login that can make an account, except the ones the game uses (Google, and email sign-up). */
const LOGINS = ['CustomID', 'AndroidDeviceID', 'IOSDeviceID', 'Apple', 'Facebook', 'FacebookInstantGamesId', 'GameCenter', 'GooglePlayGamesServices', 'Kongregate', 'NintendoServiceAccount', 'NintendoSwitchDeviceId', 'OpenIdConnect', 'PSN', 'Steam', 'Twitch', 'Xbox'];
const deny = [...LOGINS.map((l) => `Client/LoginWith${l}`), 'PlayerIdentity/*', ...(args.includes('--google-only') ? ['Client/RegisterPlayFabUser'] : [])];

async function admin(api, body) {
  const res = await fetch(`https://${titleId}.playfabapi.com/Admin/${api}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-SecretKey': env.PLAYFAB_SECRET_KEY },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) throw new Error(`Admin/${api} failed (${res.status}): ${json.errorMessage ?? res.statusText} ${JSON.stringify(json.errorDetails ?? '')}`);
  return json.data;
}

const policy = await admin('GetPolicy', { PolicyName: 'ApiPolicy' });
const has = (resource) => policy.Statements.some((s) => s.Resource === resource && s.Effect === 'Deny' && s.Principal === '*');
const add = deny
  .map((api) => `pfrn:api--/${api}`)
  .filter((resource) => !has(resource))
  .map((Resource) => ({ Resource, Action: '*', Effect: 'Deny', Principal: '*', Comment: 'No accounts without signing in (scripts/playfab-lock.mjs)' }));

console.log(`PlayFab title ${titleId}: ${policy.Statements.length} rules now, ${add.length} to add`);
for (const s of add) console.log(`  deny ${s.Resource}`);
if (!add.length) console.log('Already locked.');
else if (!args.includes('--apply')) console.log('Nothing changed. Add --apply to do it.');
else {
  // OverwritePolicy false: the rules are added to the ones there.
  await admin('UpdatePolicy', { PolicyName: 'ApiPolicy', OverwritePolicy: false, PolicyVersion: policy.PolicyVersion, Statements: add });
  const after = await admin('GetPolicy', { PolicyName: 'ApiPolicy' });
  console.log(`Done: ${after.Statements.length} rules.`);
}
