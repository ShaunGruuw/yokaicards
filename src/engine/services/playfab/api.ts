/**
 * Typed wrappers for our CloudScript functions (docs/yokai/current code/cloudscript.js).
 * PlayFabBackend uses these; screens never call them directly.
 */
import type { CurrencyCode, HistoryEntry, PackResult, Payment } from '../../data/types';
import type { Reward } from '../../data/economy';
import type { MailGift } from '../gifts';
import type { ShopState } from '../shop';
import type { Balances } from '../Backend';
import { playfab, type PlayFabClient } from './client';

/** Free packs waiting, and seconds until the next one (absent while full), on the server's clock. */
export interface FreePackInfo {
  count: number;
  max: number;
  secondsToNext?: number;
  /** Gift packs to open now: of the player's choice / of one pack. */
  gift?: number;
  giftOf?: Record<string, number>;
}

export interface OpenPacksResult {
  packs: PackResult[];
  /** Paid for duplicates in this opening (the pack's points), already in `tokens`. */
  shellsEarned: number;
  /** Only the currencies that changed. */
  balances: Balances;
  /** Free packs after this opening. */
  free: FreePackInfo;
  /** Inventory after this opening. */
  items?: Record<string, number>;
  /** This pack's tokens after the opening. */
  tokens: number;
  packsOpened: number;
  /** Bad-luck counter after this opening. */
  pity: number;
}

export interface CollectionResult {
  /** Card id → copies owned. */
  owned: Record<string, number>;
  balances: Balances;
  free: FreePackInfo;
  /** Points key (economy.ts pointsKey) → points. */
  tokens: Record<string, number>;
  inbox?: MailGift[];
  giftsClaimed?: string[];
  packsOpened: number;
  pity: number;
  /** Claimed milestone ids. */
  claimed: string[];
  history: HistoryEntry[];
  /** Stat → count, for missions. */
  stats?: Record<string, number>;
  /** Inventory: item id → how many. */
  items?: Record<string, number>;
  /** Shop purchases this month. */
  shop?: ShopState;
}

/** Buy from the shop. */
export function buyOffer(id: string, currency: CurrencyCode, count: number, client: PlayFabClient = playfab) {
  return client.cloudScript<{ balances: Balances; items: Record<string, number>; free: FreePackInfo; shop: ShopState }>('buyOffer', { id, currency, count });
}

export function openPacks(packId: string, count: 1 | 10, pay: Payment, client: PlayFabClient = playfab) {
  return client.cloudScript<OpenPacksResult>('openPacks', { packId, count, currency: pay });
}

export function getCollection(client: PlayFabClient = playfab) {
  return client.cloudScript<CollectionResult>('getCollection');
}

export function claimMilestone(id: string, client: PlayFabClient = playfab) {
  return client.cloudScript<{ balances: Balances; claimed: string[]; items?: Record<string, number> }>('claimMilestone', { id });
}

export function claimGift(id: string, client: PlayFabClient = playfab) {
  return client.cloudScript<{ balances: Balances; free: FreePackInfo; tokens: Record<string, number>; giftsClaimed: string[]; cards?: Record<string, number>; items?: Record<string, number> }>('claimGift', { id });
}

/**
 * Count what the player did, for missions: everything one battle counted, or a one-off like the tutorial.
 * `counted` is false when the server didn't accept the battle (too soon after the last, or over the day's limit).
 */
export function addStats(stats: string[], client: PlayFabClient = playfab) {
  return client.cloudScript<{ stats: Record<string, number>; counted: boolean; paid: Record<string, Reward>; balances?: Balances; items?: Record<string, number>; free?: FreePackInfo }>('addStats', { stats });
}

/** Move a guest's progress into this account: once, and only while the account is new. */
export function importGuest(guest: { cards: Record<string, number>; packsOpened: number; stats: Record<string, number> }, client: PlayFabClient = playfab) {
  return client.cloudScript<unknown>('importGuest', guest);
}

/** Spend a pack's tokens on one of its cards. */
export function buyCard(packId: string, cardId: string, client: PlayFabClient = playfab) {
  return client.cloudScript<{ isNew: boolean; tokens: number; owned: number }>('buyCard', { packId, cardId });
}

/** Use inventory items (e.g. Toki Lanterns on the free-pack timer). */
export function useItem(id: string, count: number, client: PlayFabClient = playfab) {
  return client.cloudScript<{ items: Record<string, number>; used: number; free: FreePackInfo }>('useItem', { id, count });
}

/** Development only; the server refuses unless the title's devToolsEnabled flag is on. `what` may also be an item id. */
export function devGrantCurrency(what: CurrencyCode | 'free', amount: number, client: PlayFabClient = playfab) {
  return client.cloudScript<{ balances: Balances; free: FreePackInfo; items?: Record<string, number> }>('devGrantCurrency', { currency: what, amount });
}
