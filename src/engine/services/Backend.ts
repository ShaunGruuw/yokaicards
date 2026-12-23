import { game } from '@game';
import type { Reward } from '../data/economy';
import type { DailyState } from './daily';
import type { PickState } from './pick';
import type { ShopState } from './shop';
import { PACKS, CARDS, getPack } from '../data/catalog';
import { EXCHANGE, getCurrency, HISTORY_SIZE, MILESTONES, pointsKey, TIMER_ITEM, type MilestoneDef } from '../data/economy';
import { RARITIES } from '../data/rarities';
import type { CardDef, CurrencyCode, HistoryEntry, PackDef, PackResult, Payment, RarityId } from '../data/types';
import { timerItemsNeeded, timerOf } from './freePacks';
import { packCards, packPool } from './roll';
import type { MailGift } from './gifts';
import { lang, t } from '../text';

/**
 * Everything the screens need from "the server": the player's cards and wallet, opening packs,
 * claiming rewards. Picked at start-up:
 *
 *  - LocalBackend, Dev mode    everything in this browser, packs free and unlimited (dev builds only)
 *  - LocalBackend, guest       not signed in: the real rules, saved on this device, no PlayFab at all
 *  - PlayFabBackend            signed in (Google / email): the server charges, rolls and grants
 */
export interface Backend {
  readonly mode: 'dev' | 'guest' | 'playfab';
  /** Who's signed in (PlayFab), or null for Dev mode and guests. */
  readonly account: AccountInfo | null;
  /** Dev mode: every pack is free and unlimited (no timer). */
  readonly unlimitedPacks: boolean;
  /** Latest known player state (always available; empty until the first load finishes). */
  readonly state: PlayerState;
  readonly status: 'loading' | 'ready' | 'error';
  /** Why the last load failed (status 'error'). */
  readonly error: string | null;
  /** PlayFab player id, once logged in. */
  readonly playerId: string | null;

  /** Re-reads the player's state (PlayFab: one getCollection call). */
  refresh(): Promise<void>;
  /** Charges (or uses a free pack), rolls and records `count` packs. Rejects with a readable message on failure. */
  openPacks(packId: string, count: 1 | 10, pay: Payment): Promise<OpenResult>;
  claimMilestone(id: string): Promise<void>;
  /** Claims a gift ("dev:…", "mail:…", "ach:…", "day:…", "lvl:…"). Rejects with a readable message on failure. */
  claimGift(id: string): Promise<void>;
  /** Spends the pack's tokens on one of its cards. Rejects with a readable message on failure. */
  buyCard(packId: string, cardId: string): Promise<BuyResult>;
  /** Called whenever state, status or error change. Returns an unsubscribe function. */
  onChange(cb: () => void): () => void;

  /**
   * Uses `count` of an inventory item (economy "items"), e.g. Toki Lanterns on the free-pack timer.
   * Uses no more than can help: never past full free packs. Rejects with a readable message on failure.
   */
  useItem(id: string, count: number): Promise<void>;
  /** Buys a shop offer (economy "shop") `count` times with one of its currencies. Rejects with a readable message on failure. */
  buyOffer(id: string, currency: CurrencyCode, count: number): Promise<void>;
  /** Testing: add currency, free packs or an inventory item by id (PlayFab: only if the title's devToolsEnabled flag is on). */
  devGrant(what: CurrencyCode | 'free', amount: number): Promise<void>;
  /** Dev mode only: make sure the local collection has at least three copies of every card; returns copies added. */
  devGrantAllCards?(): Promise<number>;
  /**
   * Earned currency from playing (e.g. a run). Only for non-paid currencies.
   * Offline (Dev mode, guests) only for now: a game that's online needs a CloudScript check first,
   * so PlayFabBackend doesn't offer it.
   */
  earn?(code: CurrencyCode, amount: number): Promise<void>;
  /**
   * Counts one of something the player did, for missions (e.g. "battlesWon"). Ignored unless a
   * mission counts that stat. The server takes at most 1 per call. Gives what it paid (economy
   * "repeatRewards": each time after the first), or null.
   */
  addStat(stat: string): Promise<Reward | null>;
  /** Saves an onboarding milestone (GameDef.onboarding) in the player's save. Offline only for now. */
  setFlag?(flag: string): Promise<void>;
  /** Upgrades a card one level, using duplicate copies (GameDef.upgrades). Offline only for now. */
  upgradeCard?(id: string): Promise<void>;
  /**
   * The daily pick (GameDef.dailyPick): deals the cards, or returns the ones already dealt (Dev
   * mode with unlimited packs: new ones once the last were chosen from). Offline only for now.
   */
  dealPick?(): Promise<PickState>;
  /** Keeps one of the dealt cards, at random. Rejects with a readable message on failure. */
  takePick?(): Promise<PickResult>;
  /** Testing: wipe the local collection (Dev mode only). */
  devReset?(): void;
}

export type Balances = Partial<Record<CurrencyCode, number>>;

export interface AccountInfo {
  /** Display name, or the email for email accounts. */
  name: string;
  provider: 'google' | 'email';
}

export interface PlayerState {
  /** Card id → copies owned. */
  owned: Record<string, number>;
  packsOpened: number;
  balances: Balances;
  /** Free packs waiting to be opened (0..FREE_PACKS.max). */
  free: number;
  /** When the next free pack arrives (ms since epoch, this device's clock); null when full or unknown. */
  freeAt: number | null;
  /** Gift packs to open now, of the player's choice (never mixed with the 12-hour free packs). */
  giftPacks: number;
  /** Gift packs to open now, of one pack: { packId: n }. */
  giftPacksOf: Record<string, number>;
  /** Points key (economy.ts pointsKey: the set's points currency, or the pack id) → points, one per pack opened, spent on cards. */
  tokens: Record<string, number>;
  /** Inventory: item id → how many (economy "items"). */
  items: Record<string, number>;
  /** Shop purchases this month, for the offers with a limit. */
  shop: ShopState;
  /** Gifts the dev sent to this player. */
  inbox: MailGift[];
  /** Claimed gift ids ("dev:…", "mail:…", "ach:…", "lvl:…"). */
  giftsClaimed: string[];
  /** Packs in a row without an Epic or better (bad-luck protection counter). */
  pity: number;
  /** Claimed milestone ids. */
  claimed: string[];
  /** Last pulled cards, newest first. */
  history: HistoryEntry[];
  /** Milestones the game tracks for onboarding, e.g. "deck-built". */
  flags: string[];
  /** Card id → upgrade level (missing = 1). */
  levels: Record<string, number>;
  /** Stat → count, for missions (Backend.addStat). */
  stats: Record<string, number>;
  /** Today's progress on the daily missions; null: this backend has none (PlayFab, until the server counts them). */
  daily: DailyState | null;
  /** The daily pick as it is now; null: this game or backend has none (PlayFab, until the server deals it). */
  pick: PickState | null;
}

export interface PickResult {
  /** The pick, with `taken` filled in. */
  pick: PickState;
  /** The kept card wasn't in the collection before. */
  isNew: boolean;
}

export interface BuyResult {
  /** The card wasn't in the collection before. */
  isNew: boolean;
}

export interface OpenResult {
  packs: PackResult[];
  /** Duplicate currency paid for duplicates in this opening. */
  shellsEarned: number;
}

export const emptyState = (): PlayerState => ({
  owned: {},
  packsOpened: 0,
  balances: {},
  free: 0,
  freeAt: null,
  giftPacks: 0,
  giftPacksOf: {},
  tokens: {},
  items: {},
  shop: { month: '', bought: {} },
  inbox: [],
  giftsClaimed: [],
  pity: 0,
  claimed: [],
  history: [],
  flags: [],
  levels: {},
  stats: {},
  daily: null,
  pick: null,
});

/** Small change-notification helper shared by both backends. */
export class Listeners {
  private set = new Set<() => void>();
  add(cb: () => void) {
    this.set.add(cb);
    return () => void this.set.delete(cb);
  }
  emit() {
    for (const cb of [...this.set]) cb();
  }
}

/** Adds an opening's cards to the front of the history (newest first), trimmed to HISTORY_SIZE. */
export function addToHistory(history: HistoryEntry[], packs: PackResult[], now = Date.now()): HistoryEntry[] {
  const pulled: HistoryEntry[] = [];
  for (const p of packs) for (const c of p.cards) pulled.push(c.isNew ? { t: now, p: p.packId, c: c.cardId, n: 1 } : { t: now, p: p.packId, c: c.cardId });
  return [...pulled.reverse(), ...history].slice(0, HISTORY_SIZE);
}

// ------------------------------------------------------------------ prices

export interface PriceCheck {
  price: number;
  ok: boolean;
  /** Why not, e.g. "Not enough Koban". */
  reason?: string;
}

/**
 * Can the player open `count` packs paying with `pay`? Dev mode always can. A free pack opens any
 * pack, one at a time. 'timer' (waiting free packs, and the timer item for the rest) is priced in items.
 */
export function checkPrice(backend: Backend, packId: string, count: number, pay: Payment): PriceCheck {
  if (backend.unlimitedPacks) return { price: 0, ok: true };
  if (getPack(packId).shopOnly && (pay === 'free' || pay === 'timer' || (pay === 'gift' && !backend.state.giftPacksOf[packId])))
    return { price: 0, ok: false, reason: t('errors.shopOnly') };
  if (pay === 'free' || pay === 'gift') {
    if (count !== 1) return { price: 0, ok: false, reason: t('packs.oneAtATime') };
    if (backend.status !== 'ready') return { price: 0, ok: false };
    const s = backend.state;
    const have = pay === 'gift' ? (s.giftPacksOf[packId] ?? 0) + s.giftPacks : s.free;
    return have > 0 ? { price: 0, ok: true } : { price: 0, ok: false, reason: t('packs.noFreePack') };
  }
  if (pay === 'timer') {
    if (!TIMER_ITEM) return { price: 0, ok: false };
    const need = timerItemsNeeded(timerOf(backend.state), count, TIMER_ITEM.freePackHours, Date.now());
    return { price: need, ok: backend.status === 'ready' && (backend.state.items[TIMER_ITEM.id] ?? 0) >= need };
  }
  const currency = pay;
  const unit = getPack(packId).prices[currency];
  if (!unit) return { price: 0, ok: false, reason: t('packs.cantBuyWith', { currency: getCurrency(currency).name }) };
  const price = unit * count;
  if (backend.status !== 'ready') return { price, ok: false };
  const have = backend.state.balances[currency] ?? 0;
  return have >= price ? { price, ok: true } : { price, ok: false, reason: t('packs.notEnough', { currency: getCurrency(currency).name }) };
}

/**
 * A gift pack waiting to be opened right now: a specific pack ({ packId }), or one of the player's
 * choice ({ packId: null }); null when none.
 */
export function pendingGiftPack(state: PlayerState): { packId: string | null } | null {
  const specific = Object.keys(state.giftPacksOf).find((id) => state.giftPacksOf[id] > 0);
  if (specific) return { packId: specific };
  return state.giftPacks > 0 ? { packId: null } : null;
}

/**
 * How many of the cards a pack can give the player owns (at least one copy). A card that's in more
 * than one pack counts in each: it's the same card.
 */
export function packOwned(pack: PackDef, owned: Record<string, number>): { have: number; total: number } {
  const cards = packCards(pack);
  return { have: cards.filter((c) => (owned[c.id] ?? 0) > 0).length, total: cards.length };
}

// ------------------------------------------------------------------ token exchange

/** Tokens a card of this rarity costs (null: can't be bought, e.g. unique). */
export function exchangeCost(rarity: RarityId): number | null {
  return EXCHANGE.costs[rarity] ?? null;
}

/** The packs whose points are shared with this one's, itself included (Yokai: every Jomon pack). */
function packsSharingPoints(pack: PackDef): PackDef[] {
  return PACKS.filter((p) => pointsKey(p) === pointsKey(pack));
}

/** Cards a pack's points can buy: everything that can drop from it or a pack sharing its points, rarest first. */
export function exchangeCards(pack: PackDef): CardDef[] {
  return [...new Set(packsSharingPoints(pack).flatMap(packCards))]
    .filter((c) => exchangeCost(c.rarity) !== null)
    .sort((a, b) => RARITIES[b.rarity].order - RARITIES[a.rarity].order || a.number - b.number);
}

// ------------------------------------------------------------------ collection milestones

export interface MilestoneState {
  def: MilestoneDef;
  /** Distinct cards of its pool owned, and in it. */
  have: number;
  total: number;
  /** Distinct cards needed. */
  required: number;
  reached: boolean;
  claimed: boolean;
}

export interface SetProgress {
  setId: string;
  /** Distinct pullable cards owned / in the set (unique cards don't count). */
  have: number;
  total: number;
  /** The set-wide ones (25/50/75/100%), in order; the group goals are groupMilestones. */
  milestones: MilestoneState[];
}

/**
 * The cards collection rewards count in a set: its pullable cards, without the admin-only test cards an admin's
 * catalog also shows (the server never counts those, so neither do admins here).
 */
function collectionPool(setId: string): CardDef[] {
  return packPool(setId).filter((c) => !c.adminOnly);
}

/** The cards a milestone counts: its set's pullable cards, or only its group's. */
export function milestonePool(def: MilestoneDef): CardDef[] {
  const pool = collectionPool(def.setId);
  return def.group ? pool.filter((c) => game.collectionGroups?.(c).includes(def.group!)) : pool;
}

export function milestoneState(state: PlayerState, def: MilestoneDef): MilestoneState {
  const pool = milestonePool(def);
  const have = pool.filter((c) => (state.owned[c.id] ?? 0) > 0).length;
  const required = Math.ceil((pool.length * def.percent) / 100);
  return { def, have, total: pool.length, required, reached: pool.length > 0 && have >= required, claimed: state.claimed.includes(def.id) };
}

export function setProgress(state: PlayerState, setId: string): SetProgress {
  const pool = collectionPool(setId);
  const have = pool.filter((c) => (state.owned[c.id] ?? 0) > 0).length;
  const milestones = MILESTONES.filter((m) => m.setId === setId && !m.group)
    .sort((a, b) => a.percent - b.percent)
    .map((def) => milestoneState(state, def));
  return { setId, have, total: pool.length, milestones };
}

/** A set's group goals (every Fire card, every Supply…), in the game's order. */
export function groupMilestones(state: PlayerState, setId: string): MilestoneState[] {
  return MILESTONES.filter((m) => m.setId === setId && m.group).map((def) => milestoneState(state, def));
}

/** Every set that has milestones. */
export function milestoneSets(): string[] {
  return [...new Set(MILESTONES.map((m) => m.setId))].filter((s) => CARDS.some((c) => c.setId === s));
}

/** Every collection reward reached and not claimed yet, set-wide ones first. */
export function milestonesToClaim(state: PlayerState): MilestoneState[] {
  const sets = new Set(milestoneSets());
  return MILESTONES.filter((m) => sets.has(m.setId))
    .sort((a, b) => Number(!!a.group) - Number(!!b.group))
    .map((def) => milestoneState(state, def))
    .filter((m) => m.reached && !m.claimed);
}

export function claimableCount(state: PlayerState): number {
  return milestonesToClaim(state).length;
}

/** "100 Koban + 5 …": currencies only (giftRewardText in gifts.ts: everything a reward gives). */
export function rewardText(reward: Balances): string {
  return (Object.entries(reward) as [CurrencyCode, number][])
    .map(([code, n]) => `${n.toLocaleString(lang())} ${getCurrency(code).name}`)
    .join(' + ');
}

/** "3:05:09" / "4:59". */
export function formatCountdown(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return `${h ? `${h}:` : ''}${mm}:${String(sec).padStart(2, '0')}`;
}
