// Pushes the game's backend to PlayFab through the Admin API:
//   title data → CloudScript (published as the live revision)
// (No catalog or currencies: the legacy economy is disabled for this title; see playfab-build.mjs.)
//
// Usage:
//   npm run playfab:deploy                      everything
//   npm run playfab:deploy -- --only=cloudscript    one part: titledata | koban | cloudscript
//   npm run playfab:deploy -- --dev-tools=on    also enable devGrantCurrency (=off to disable)
//   npm run playfab:deploy -- --dry-run         show what would be sent, send nothing
//
// Needs the title SECRET key in .env.local (gitignored), never in the repo or the client:
//   PLAYFAB_SECRET_KEY=xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
//   VITE_PLAYFAB_TITLE_ID=139BC9            (optional, defaults to 139BC9)
//
// Shared Koban (optional): Koban lives in Yokai Idle's PlayFab currency and the CloudScript spends it
// there. Give it a secret key for Yokai Idle's title (ideally limited to GetUserInventory,
// AddUserVirtualCurrency and SubtractUserVirtualCurrency); it's stored in this title's internal
// data (never sent to players) by `--only=koban` or a full deploy:
//   IDLE_PLAYFAB_SECRET_KEY=xxxxxxxx
//   IDLE_PLAYFAB_TITLE_ID=1DDE45            (optional, defaults to 1DDE45)

import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from './playfab-build.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (name) => args.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
const flagValue = (name) => flag(name)?.split('=')[1];
const dryRun = !!flag('dry-run');
const only = flagValue('only');
const devTools = flagValue('dev-tools');

// .env.local, then real environment variables win.
const env = {};
const envFile = path.join(root, '.env.local');
if (existsSync(envFile)) {
  for (const line of (await readFile(envFile, 'utf8')).split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
Object.assign(env, process.env);

const titleId = env.VITE_PLAYFAB_TITLE_ID || '139BC9';
const secret = env.PLAYFAB_SECRET_KEY;
if (!secret && !dryRun) {
  console.error('Missing PLAYFAB_SECRET_KEY. Put it in .env.local (see the top of this script), or use --dry-run.');
  process.exit(1);
}

async function admin(api, body) {
  if (dryRun) {
    const size = JSON.stringify(body).length;
    console.log(`  [dry run] Admin/${api} (${(size / 1024).toFixed(1)} KB)`);
    return {};
  }
  const res = await fetch(`https://${titleId}.playfabapi.com/Admin/${api}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-SecretKey': secret },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) {
    throw new Error(`Admin/${api} failed (${res.status}): ${json.errorMessage ?? json.error ?? res.statusText}`);
  }
  return json.data ?? {};
}

const want = (part) => !only || only === part;
const { titleData } = await build();
console.log(`PlayFab title ${titleId}${dryRun ? ' (dry run)' : ''}`);
let failed = 0;

async function step(name, fn) {
  try {
    console.log(`${name}…`);
    await fn();
    console.log(`  ok`);
  } catch (e) {
    failed++;
    console.error(`  ${e.message}`);
  }
}

if (want('titledata')) {
  for (const [Key, value] of Object.entries(titleData)) {
    await step(`title data "${Key}"`, () => admin('SetTitleData', { Key, Value: JSON.stringify(value) }));
  }
}

if (want('koban') && env.IDLE_PLAYFAB_SECRET_KEY) {
  const idleTitle = env.IDLE_PLAYFAB_TITLE_ID || '1DDE45';
  await step(`shared Koban (Koban lives on Yokai Idle, title ${idleTitle})`, () =>
    admin('SetTitleInternalData', { Key: 'sharedKoban', Value: JSON.stringify({ titleId: idleTitle, secretKey: env.IDLE_PLAYFAB_SECRET_KEY }) }),
  );
} else if (only === 'koban') {
  console.error('Missing IDLE_PLAYFAB_SECRET_KEY in .env.local (a secret key for Yokai Idle\'s title).');
  failed++;
}

if (devTools === 'on' || devTools === 'off') {
  await step(`dev tools ${devTools}`, () =>
    admin('SetTitleInternalData', { Key: 'devToolsEnabled', Value: devTools === 'on' ? 'true' : 'false' }),
  );
}

if (want('cloudscript')) {
  const FileContents = await readFile(path.join(root, 'docs/yokai/current code/cloudscript.js'), 'utf8');
  await step('CloudScript (publish as live)', async () => {
    const r = await admin('UpdateCloudScript', { Files: [{ Filename: 'cloudscript.js', FileContents }], Publish: true });
    if (r.Revision) console.log(`  revision ${r.Revision}`);
  });
}

process.exit(failed ? 1 : 0);
