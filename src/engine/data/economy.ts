import { game } from '@game';
import type { CurrencyCode, PackDef, RarityId } from './types';
import type { CardBackStyle } from './game';
import type { DiceLook } from '../scene/dice';

export interface CurrencyDef {
  code: CurrencyCode;
  name: string;
  /** Path under public/. */
  icon: string;
  /** Bought with real money. */
  paid: boolean;
}

/** Free packs: one every `everyHours` (server clock), up to `max` waiting; new players start with `initial`. */
export interface FreePackRule {
  everyHours: number;
  max: number;
  initial: number;
}

/**
 * What a gift or achievement gives: currencies (by code, e.g. { "KB": 300 }), gift packs (open any
 * pack, no cap) and pack pts (by pack id, or a points currency's code).
 */
export interface Reward {
  /** Gift packs of the player's choice. */
  packs?: number;
  /** Gift packs of one pack: { packId: n }. */
  packsOf?: Record<string, number>;
  pts?: Record<string, number>;
  /** Cards: { cardId: copies }. */
  cards?: Record<string, number>;
  /** Inventory items (economy "items"): { itemId: n }. */
  items?: Record<string, number>;
  /** Any other key is a currency code. */
  [currency: string]: number | Record<string, number> | undefined;
}

const NON_CURRENCY = new Set(['packs', 'packsOf', 'pts', 'cards', 'items']);

/** The currency amounts in a reward, e.g. [["KB", 300]]. */
export function rewardCurrencies(r: Reward): [CurrencyCode, number][] {
  return Object.entries(r).filter((e): e is [CurrencyCode, number] => !NON_CURRENCY.has(e[0]) && typeof e[1] === 'number' && e[1] > 0);
}

/** Several rewards as one: 12 lanterns and 1 lantern are 13 lanterns. */
export function addRewards(rewards: Reward[]): Reward {
  const sum: Reward = {};
  for (const reward of rewards) {
    for (const [key, value] of Object.entries(currentReward(reward))) {
      if (typeof value === 'number') sum[key] = ((sum[key] as number | undefined) ?? 0) + value;
      else if (value) {
        const into = { ...(sum[key] as Record<string, number> | undefined) };
        for (const [id, n] of Object.entries(value)) into[id] = (into[id] ?? 0) + n;
        sum[key] = into;
      }
    }
  }
  return sum;
}

/** Takes the game's retired currencies (GameDef economy.retiredCurrencies) out of `amounts`; returns the items they're worth. */
function takeRetired(amounts: Record<string, unknown>): Record<string, number> {
  const retired = game.economy.retiredCurrencies;
  if (!retired) return {};
  let sum = 0;
  for (const code of retired.codes) {
    if (typeof amounts[code] === 'number') sum += amounts[code];
    delete amounts[code];
  }
  const n = Math.floor(sum / retired.per);
  return n > 0 ? { [retired.item]: n } : {};
}

/** A reward as it pays now: one written before a currency was retired gives items in its place. */
export function currentReward(r: Reward): Reward {
  const now = { ...r };
  const extra = takeRetired(now);
  for (const [id, n] of Object.entries(extra)) now.items = { ...now.items, [id]: (now.items?.[id] ?? 0) + n };
  return now;
}

/**
 * A mission: reach `target` to claim `reward` in the Missions list. `kind` is "packsOpened", "picksMade" (the daily pick; daily missions only), or the
 * name of a stat the game counts with Backend.addStat (e.g. "battlesWon"; the engine itself counts
 * "decksReady", a deck saved ready to play). `beginner` missions are listed first, for new players.
 */
export interface AchievementDef {
  id: string;
  title: string;
  description: string;
  kind: string;
  target: number;
  reward: Reward;
  beginner?: boolean;
  /** Where to do it, as a route ("/battle"): a Go button while it isn't done. */
  go?: string;
  /** Not in the Missions list: the game shows and claims it itself (e.g. a challenge's first-win reward). */
  hidden?: boolean;
}

/** A mission that starts over every day: `target` counts only what was done today. */
export type DailyMissionDef = Omit<AchievementDef, 'beginner' | 'hidden'>;

/** How far the player is towards a mission. */
export function achievementProgress(a: AchievementDef, state: { packsOpened: number; stats: Record<string, number> }): number {
  return a.kind === 'packsOpened' ? state.packsOpened : state.stats[a.kind] ?? 0;
}

/** The stats worth counting: some mission (daily ones too), the player's XP, a repeat reward or an emblem uses them. Others aren't recorded. */
export function countedStats(): Set<string> {
  return new Set([
    ...[...ACHIEVEMENTS, ...DAILY_MISSIONS].map((a) => a.kind).filter((k) => k !== 'packsOpened'),
    ...Object.keys(PLAYER_LEVELS?.xp ?? {}),
    ...Object.keys(REPEAT_REWARDS),
    // Emblems' (services/emblems.ts; read here from the game, as that module needs this one).
    ...(game.emblems ?? []).flatMap((e) => e.stats ?? []),
  ]);
}

/** Player levels: no top level (see playerLevel). */
export interface PlayerLevelsDef {
  /** The player's picture, under public/. */
  picture: string;
  /** XP for each time a stat is counted, e.g. { "battlesWon": 10 }. */
  xp: Record<string, number>;
  /** XP from level 1 to 2. */
  first: number;
  /** XP from level 2 to 3 (default: first + step); every level after costs `step` more than the one before. */
  next?: number;
  step: number;
  /** In Gifts at every level up (but see packEvery). */
  reward: Reward;
  /**
   * Spaces `reward` out once levels come quickly: past level `after`, only every `every` levels get it
   * (after 10, every 3: 13, 16, 19…); the levels in between give `between`. Unset: every level gets `reward`.
   * The server works it out the same way (levelBaseReward in docs/yokai/current code/cloudscript.js).
   */
  packEvery?: { after: number; every: number; between: Reward };
  /** Cards (ids) that reaching a level gives on top of `reward`, one copy of each: { "2": [...] }. */
  cardsAt?: Record<string, string[]>;
}

/** The extra cards for reaching level `n` (none: {}). */
export function levelCards(n: number): Record<string, number> {
  const cards: Record<string, number> = {};
  for (const id of PLAYER_LEVELS?.cardsAt?.[n] ?? []) cards[id] = (cards[id] ?? 0) + 1;
  return cards;
}

/** What reaching level `n` gives besides its cards: `reward`, or `between` on a level packEvery skips. */
export function levelBaseReward(n: number): Reward {
  const def = PLAYER_LEVELS!;
  const spaced = def.packEvery;
  return spaced && n > spaced.after && (n - spaced.after) % spaced.every !== 0 ? spaced.between : def.reward;
}

/** Everything reaching level `n` gives. */
export function levelReward(n: number): Reward {
  const cards = levelCards(n);
  const base = levelBaseReward(n);
  return Object.keys(cards).length ? { ...base, cards } : base;
}

export interface PlayerLevel {
  level: number;
  /** XP earned since reaching this level, and how much the next one takes. */
  into: number;
  need: number;
  /** All the XP ever earned. */
  xp: number;
}

/** The player's level, from what they've done (Backend.addStat). The server works it out the same way (docs/yokai/current code/cloudscript.js). */
export function playerLevel(stats: Record<string, number>): PlayerLevel {
  const def = PLAYER_LEVELS!;
  const xp = Object.entries(def.xp).reduce((sum, [stat, n]) => sum + n * (stats[stat] ?? 0), 0);
  let level = 1;
  let into = xp;
  let need = def.first;
  while (into >= need) {
    into -= need;
    level += 1;
    need = (def.next ?? def.first + def.step) + def.step * (level - 2);
  }
  return { level, into, need, xp };
}

/** A points currency shared by every pack of some sets (Yokai: the Jomon packs' Jomon Shells). */
export interface PointsDef {
  code: CurrencyCode;
  name: string;
  /** Path under public/. */
  icon: string;
  sets: string[];
}

/** Pack tokens ("points"): each pack opened gives `tokensPerPack` (see pointsKey); they buy that pack's cards at `costs[rarity]`. */
export interface ExchangeRule {
  tokensPerPack: number;
  costs: Partial<Record<RarityId, number>>;
}

/**
 * Something the player keeps in their inventory and uses later, e.g. Yokai's Toki Lantern. Not a
 * card (and nothing to do with the "item" card kind). What using one does is set by its fields.
 */
export interface ItemDef {
  id: string;
  name: string;
  /** What it does, for the inventory. */
  description: string;
  /** Path under public/. */
  icon: string;
  /** Using one takes this many hours off the free-pack countdown (docs/yokai/current code/cloudscript.js useItem does the same). */
  freePackHours?: number;
  /** Using one brings the next daily pick (services/pick.ts) this many hours sooner. */
  pickHours?: number;
  /**
   * A card sleeve: the back of a deck's cards in battle, picked per deck in the deck builder once owned. The game's
   * card back with these changes (drawn in code, so a sleeve needs no art). Cosmetics are kept, never used up,
   * and aren't listed in the inventory; the shop sells them once (ShopOffer.once).
   */
  sleeve?: Partial<CardBackStyle>;
  /** A dice look: a deck's dice in battle get this pattern, picked per deck like a sleeve. */
  dice?: DiceLook;
}

/** A cosmetic (sleeve or dice look): owned once, picked per deck. */
export const isCosmetic = (item: ItemDef) => !!(item.sleeve || item.dice);

/** Something the shop sells (GameDef economy.shop). */
export interface ShopOffer {
  id: string;
  /** What one purchase gives (currencies, items, gift packs; not cards: the server doesn't add them here). */
  reward: Reward;
  /** Ways to pay. `perMonth`: the most that can be bought that way in a calendar month; unset: no limit. */
  prices: ShopPrice[];
  /** Bought once: sold out while the player has its items (a cosmetic). The server checks the same. */
  once?: boolean;
}

export interface ShopPrice {
  currency: CurrencyCode;
  price: number;
  perMonth?: number;
}

/**
 * A collection reward: own `percent`% of a set's pullable cards to get `reward`. With `group`, only that group's cards
 * count (GameDef.collectionGroups, e.g. Yokai's elements and card kinds): a goal of its own, beside the set's bar.
 * Rewards are claimed by themselves once reached (ui/celebrate.ts), with a window that says why.
 */
export interface MilestoneDef {
  id: string;
  setId: string;
  percent: number;
  reward: Reward;
  group?: string;
  /** Its name, e.g. "Every Fire card" (default: "{percent}% of the set"). */
  title?: string;
  /** A picture for it, under public/<game>/ (e.g. the element's icon). */
  icon?: string;
}

const economy = game.economy;

export const CURRENCIES = economy.currencies;
/** What duplicates pay out (a currency code), unless DUPLICATES_PAY_POINTS. */
export const DUPLICATE_CURRENCY: CurrencyCode = economy.duplicateCurrency;
/** Duplicates pay the points of the pack they came from (Yokai: Jomon Shells), not a currency. */
export const DUPLICATES_PAY_POINTS = economy.duplicateCurrency === 'points';
/** Amount paid per duplicate pull, by rarity. Same table the server uses. */
export const DUPLICATE_PAYOUT: Record<RarityId, number> = economy.duplicatePayout;
/** Bad-luck protection: within `packs` packs, at least one card of `minRarity` or better. */
export const PITY: { packs: number; minRarity: RarityId } = economy.pity;
export const MILESTONES = economy.milestones;
export const FREE_PACKS = economy.freePacks;
export const EXCHANGE = economy.exchange;
/** What counting a stat again pays, e.g. another random battle won (the first time has its own mission). */
export const REPEAT_REWARDS: Record<string, Reward> = economy.repeatRewards ?? {};
/** What the shop sells (no shop: []). */
export const SHOP: ShopOffer[] = economy.shop ?? [];
export const ACHIEVEMENTS = economy.achievements;
/** Missions that start over every day (services/daily.ts); none: []. */
export const DAILY_MISSIONS: DailyMissionDef[] = economy.dailyMissions ?? [];
export const PLAYER_LEVELS = economy.playerLevels;
/** Inventory items the game has (none: []). */
export const ITEMS: ItemDef[] = economy.items ?? [];
/** The item that shortens the free-pack timer (Yokai: Toki Lantern), or null. It can also pay for packs (payment 'timer'). */
export const TIMER_ITEM: (ItemDef & { freePackHours: number }) | null =
  ITEMS.find((i): i is ItemDef & { freePackHours: number } => !!i.freePackHours) ?? null;
/** The item that brings the next daily pick sooner (Yokai: Kitsune Treat), or null. */
export const PICK_ITEM: (ItemDef & { pickHours: number }) | null =
  ITEMS.find((i): i is ItemDef & { pickHours: number } => !!i.pickHours) ?? null;
/** How many pulled cards the pull history keeps. */
export const HISTORY_SIZE = economy.historySize;

/** Order of the wallet pills and pay buttons: earned first, paid last. */
export const PAY_ORDER: CurrencyCode[] = economy.payOrder;

const POINTS: PointsDef[] = economy.points ?? [];

/** The points currency a pack's cards are bought with, or null: the pack has its own pts. */
export function packPoints(pack: PackDef): PointsDef | null {
  return POINTS.find((p) => p.sets.includes(pack.setId)) ?? null;
}

/** Where a pack's points are kept in PlayerState.tokens: its points currency's code, else its own id. */
export function pointsKey(pack: PackDef): string {
  return packPoints(pack)?.code ?? pack.id;
}

/** Turns an old save's retired currencies into items, and its per-pack points into the set's. Changes all three in place. */
export function moveOldWallet(balances: Partial<Record<CurrencyCode, number>>, tokens: Record<string, number>, items: Record<string, number>): void {
  for (const [id, n] of Object.entries(takeRetired(balances))) items[id] = (items[id] ?? 0) + n;
  for (const pack of game.packs) {
    const key = pointsKey(pack);
    if (key === pack.id) continue;
    if (tokens[pack.id]) tokens[key] = (tokens[key] ?? 0) + tokens[pack.id];
    delete tokens[pack.id];
  }
}

/** A currency or points currency: its name and icon. */
export function getCurrency(code: CurrencyCode): { code: CurrencyCode; name: string; icon: string; paid?: boolean } {
  const c = CURRENCIES.find((x) => x.code === code) ?? POINTS.find((x) => x.code === code);
  if (!c) throw new Error(`Unknown currency: ${code}`);
  return c;
}

/** An inventory item by id. */
export function getItem(id: string): ItemDef {
  const item = ITEMS.find((x) => x.id === id);
  if (!item) throw new Error(`Unknown item: ${id}`);
  return item;
}

export function isCurrencyCode(v: unknown): v is CurrencyCode {
  return CURRENCIES.some((c) => c.code === v);
}

/** "100 Koban". */
export function formatAmount(code: CurrencyCode, amount: number): string {
  return `${amount.toLocaleString()} ${getCurrency(code).name}`;
}
