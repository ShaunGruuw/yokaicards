// Builds everything PlayFab needs from this repo's data, into playfab/generated/:
//
//   title-data.json   title data keys "packs", "cardPool", "currencies", "freePacks", "items", "exchange", "points", "shop", "repeatRewards", "battles", "gifts", "achievements", "duplicateShells",
//                     "rules", "milestones", used by docs/yokai/current code/cloudscript.js
//
// No catalog or virtual currencies: PlayFab's legacy economy is disabled for this title, so the
// CloudScript keeps each player's cards and wallet in their read-only player data instead.
//
// Usage: npm run playfab:build      (playfab:deploy runs this first)

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'playfab/generated');
const readJson = async (p) => JSON.parse(await readFile(path.join(root, p), 'utf8'));

/**
 * Wallet rules from src/games/yokai/economy.json: each currency's starting amount, and the free-pack timer
 * (one every `everyHours`, up to `max`, new players start with `initial`). The CloudScript runs the
 * timer on the server's clock, so changing the device clock does nothing.
 */
const economy = await readJson('src/games/yokai/economy.json');
export const CURRENCIES = Object.fromEntries(economy.currencies.map((c) => [c.code, { initial: c.initial ?? 0 }]));
export const FREE_PACKS = {
  everyHours: economy.freePacks.everyHours,
  max: economy.freePacks.max,
  initial: economy.freePacks.initial,
};

/** Keep in step with TASK_IDS and TASK_REWARD in src/games/yokai/battle/taskStats.ts. */
const CHALLENGE_TASKS = ['weak', 'noRealm', 'setCards', 'clean'];
const CHALLENGE_TASK_REWARD = { ZE: 3 };

export async function build() {
  const cards = await readJson('src/games/yokai/cards.json');
  const packs = await readJson('src/games/yokai/packs.json');

  // The character challenges (battle/opponents.json, Mari's deck a set) after the sets' own. Their ids
  // have no set prefix ("mari", "mari_yayoi"), so the CloudScript doesn't chain them after anyone.
  const challenges = [...(await readJson('src/games/yokai/battle/challenges.json')), ...(await readJson('src/games/yokai/battle/opponents.json'))];
  const OPPONENT_SET = 'opponents';

  // Only what players can reach: a set opens here when it gets a pack in packs.json. Cards and challenges of
  // sets that aren't open would only cost space, and give a cheat more to claim.
  const openSets = new Set(packs.map((p) => p.setId));
  // A character's deck (opponents.json) opens with its unlockSet.
  const isOpen = (c) => openSets.has(c.setId === OPPONENT_SET ? c.unlockSet : c.setId);
  const openChallenges = challenges.filter(isOpen).map((c) => c.id);
  const closed = new Set(challenges.filter((c) => !isOpen(c)).map((c) => `challenge-${c.id}`));
  // The CloudScript tells a set's challenges by the text before the last "-", in the order listed.
  const setOf = {};
  for (const c of challenges) {
    const prefix = c.id.replace(/-[^-]*$/, '');
    if ((setOf[prefix] ??= c.setId) !== c.setId) throw new Error(`Challenge ${c.id}: "${prefix}-" is used by two sets`);
  }
  // Each open challenge's tasks: a mission each, paid the first time, as the client has (src/games/yokai/battle/taskStats.ts).
  const taskMissions = openChallenges.flatMap((id) => CHALLENGE_TASKS.map((task) => ({ id: `cht-${id}-${task}`, kind: `chTask-${id}-${task}`, target: 1, reward: CHALLENGE_TASK_REWARD })));
  const sets = {};
  for (const c of cards) if (!c.adminOnly) ((sets[c.setId] ??= {})[c.rarity] ??= []).push(c.id);

  const titleData = {
    cardPool: { sets },
    battles: { ...economy.battleReports, pointsToWin: 3, challenges: openChallenges },
    currencies: CURRENCIES,
    freePacks: FREE_PACKS,
    // Inventory items: what using one does (same fields as ItemDef in src/engine/data/economy.ts).
    items: Object.fromEntries((economy.items ?? []).map((i) => [i.id, { freePackHours: i.freePackHours }])),
    exchange: { tokensPerPack: economy.exchange.tokensPerPack, costs: economy.exchange.costs },
    // Packs whose set shares a points currency: { packId: code } (same as pointsKey in src/engine/data/economy.ts).
    points: Object.fromEntries(packs.flatMap((p) => (economy.points ?? []).filter((c) => c.sets.includes(p.setId)).map((c) => [p.id, c.code]))),
    shop: economy.shop,
    repeatRewards: economy.repeatRewards,
    gifts: (await readJson('src/games/yokai/gifts.json')).map(({ id, title, message, reward, from, until }) => ({ id, title, message, reward, from, until })),
    // Without the texts and links: only the client shows them.
    achievements: economy.achievements.filter((a) => !closed.has(a.kind)).map(({ id, kind, target, reward }) => ({ id, kind, target, reward })).concat(taskMissions),
    playerLevels: { xp: Object.fromEntries(Object.entries(economy.playerLevels.xp).filter(([stat]) => !closed.has(stat))), first: economy.playerLevels.first, next: economy.playerLevels.next, step: economy.playerLevels.step, reward: economy.playerLevels.reward, cardsAt: economy.playerLevels.cardsAt },
    duplicateShells: economy.duplicatePayout,
    rules: {
      pity: { packs: economy.pity.packs, minRarity: economy.pity.minRarity },
      historySize: economy.historySize,
    },
    milestones: economy.milestones,
    packs: Object.fromEntries(
      // A pack drops the cards whose "packs" names it, plus the ones with no "packs"
      // (the same rule as localPack in src/games/yokai/index.ts).
      packs.map((p) => [
        p.id,
        { setId: p.setId, name: p.name, ...(p.shopOnly ? { shopOnly: true } : {}), prices: p.prices, slots: p.slots, cards: cards.filter((c) => c.setId === p.setId && !c.adminOnly && (!c.packs || c.packs.includes(p.id))).map((c) => c.id) },
      ]),
    ),
  };

  await mkdir(outDir, { recursive: true });
  await writeFile(path.join(outDir, 'title-data.json'), JSON.stringify(titleData, null, 2) + '\n');

  return { titleData };
}

/** Each title data key's size in bytes, biggest first. */
export const sizes = (titleData) => Object.entries(titleData).map(([k, v]) => [k, Buffer.byteLength(JSON.stringify(v))]).sort((a, b) => b[1] - a[1]);

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { titleData } = await build();
  console.log(`cards: ${Object.values(titleData.cardPool.sets).flatMap(Object.values).flat().length}`);
  for (const [k, n] of sizes(titleData)) console.log(`  ${k}: ${(n / 1024).toFixed(1)} KB`);
  console.log(`packs: ${Object.keys(titleData.packs).join(', ')}`);
  console.log(`currencies: ${Object.keys(titleData.currencies).join(', ')}`);
  console.log(`written to ${path.relative(root, outDir)}/`);
}
