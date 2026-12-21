// Sends a gift to one player's Gifts inbox (e.g. compensation, a contest prize). The player claims it
// in the game; the server checks it's theirs and pays it once (docs/yokai/current code/cloudscript.js, claimGift).
// Gifts for everyone go in src/games/yokai/gifts.json instead (then `npm run playfab:deploy -- --only=titledata`).
//
// Usage:
//   npm run playfab:gift -- --player <PlayFabId> --title "Sorry about the outage" \
//     [--message "Here's something for the trouble."] [--packs 1] [--lanterns 6] [--zeni 10] [--shells 5] [--koban 50] \
//     [--pack set1-water=1] [--pts set1-fire=10] [--dry-run]
//
// --packs N: packs of the player's choice; --pack id=N: packs of one pack. Either way the player
// opens them right after claiming.
//
// Needs PLAYFAB_SECRET_KEY in .env.local (see playfab-deploy.mjs). The PlayFab ID is on the player's
// page in Game Manager.

import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  if (i >= 0) return args[i + 1];
  const eq = args.find((a) => a.startsWith(`--${name}=`));
  return eq ? eq.slice(name.length + 3) : undefined;
};
const all = (name) => args.flatMap((a, i) => (a === `--${name}` ? [args[i + 1]] : a.startsWith(`--${name}=`) ? [a.slice(name.length + 3)] : []));
const dryRun = args.includes('--dry-run');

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

const player = opt('player');
const title = opt('title');
if (!player || !title) {
  console.error('Usage: npm run playfab:gift -- --player <PlayFabId> --title "..." [--message "..."] [--packs N] [--lanterns N] [--zeni N] [--shells N] [--koban N] [--pts packId=N] [--dry-run]');
  process.exit(1);
}
const num = (v) => (v === undefined ? 0 : Math.max(0, Math.floor(Number(v))));
const reward = {};
if (num(opt('packs'))) reward.packs = num(opt('packs'));
if (num(opt('lanterns'))) reward.items = { 'toki-lantern': num(opt('lanterns')) };
if (num(opt('shells'))) (reward.pts ??= {}).JS = num(opt('shells'));
if (num(opt('zeni'))) reward.ZE = num(opt('zeni'));
if (num(opt('koban'))) reward.KB = num(opt('koban'));
for (const p of all('pack')) {
  const [packId, n] = String(p).split('=');
  if (packId && num(n)) (reward.packsOf ??= {})[packId] = num(n);
}
for (const p of all('pts')) {
  const [packId, n] = String(p).split('=');
  if (packId && num(n)) (reward.pts ??= {})[packId] = num(n);
}
if (!Object.keys(reward).length) {
  console.error('A gift needs something in it: --packs, --pack packId=N, --lanterns, --zeni, --shells, --koban or --pts packId=N.');
  process.exit(1);
}
const gift = { id: randomUUID().slice(0, 8), title, message: opt('message') ?? '', reward, sentAt: Date.now() };

async function server(api, body) {
  const res = await fetch(`https://${titleId}.playfabapi.com/Server/${api}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-SecretKey': env.PLAYFAB_SECRET_KEY },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) throw new Error(`${api} failed (${res.status}): ${json.errorMessage ?? json.error ?? res.statusText}`);
  return json.data ?? {};
}

console.log(`Gift for ${player} on title ${titleId}${dryRun ? ' (dry run)' : ''}:`, JSON.stringify(gift));
if (dryRun) process.exit(0);
if (!env.PLAYFAB_SECRET_KEY) {
  console.error('Missing PLAYFAB_SECRET_KEY in .env.local.');
  process.exit(1);
}
// Read the inbox first so an unknown id fails here (PlayFab answers AccountNotFound) instead of creating anything.
const data = await server('GetUserReadOnlyData', { PlayFabId: player, Keys: ['inbox'] });
let inbox = [];
try {
  inbox = data.Data?.inbox ? JSON.parse(data.Data.inbox.Value) : [];
} catch {
  inbox = [];
}
inbox.push(gift);
await server('UpdateUserReadOnlyData', { PlayFabId: player, Data: { inbox: JSON.stringify(inbox) } });
console.log(`Sent. The player now has ${inbox.length} gift${inbox.length === 1 ? '' : 's'} from you in their inbox (claimed ones included).`);
