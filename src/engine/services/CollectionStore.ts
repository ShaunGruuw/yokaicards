import type { CurrencyCode, HistoryEntry } from '../data/types';
import { moveOldWallet } from '../data/economy';
import type { DailyState } from './daily';
import { emptyPick, type PickState } from './pick';
import type { ShopState } from './shop';
import { storageKey } from './storage';

/** What Dev mode and guests keep in this browser (PlayFab keeps the same things server-side). */
export interface CollectionData {
  /** Card id -> number owned. */
  owned: Record<string, number>;
  /** Card ids the player has already been shown (drives the NEW badge). */
  seen: string[];
  packsOpened: number;
  /** Offline wallet. Packs are free in Dev mode; shells from duplicates and rewards still add up here. */
  balances: Partial<Record<CurrencyCode, number>>;
  /** Packs in a row without an Epic or better. */
  pity: number;
  /** Points key (economy.ts pointsKey: the set's points currency, or the pack id) → points, spent on cards. */
  tokens: Record<string, number>;
  /** Guest free packs waiting (null = never played: starts with FREE_PACKS.initial). */
  free: number | null;
  /** When the guest's current free-pack countdown started (null while full). */
  freeAt: number | null;
  /** Inventory: item id → how many. */
  items: Record<string, number>;
  /** Shop purchases this month, for the offers with a limit. */
  shop: ShopState;
  /** Gift packs to open now, of the player's choice / of one pack. */
  giftPacks: number;
  giftPacksOf: Record<string, number>;
  /** Claimed gift ids. */
  giftsClaimed: string[];
  /** Claimed milestone ids. */
  claimed: string[];
  /** Last pulled cards, newest first. */
  history: HistoryEntry[];
  /** Milestones the game tracks for onboarding, e.g. "deck-built". */
  flags: string[];
  /** Card id → upgrade level (missing = 1). */
  levels: Record<string, number>;
  /** Stat → count, for missions. */
  stats: Record<string, number>;
  /** Progress on the daily missions, on the day it names. */
  daily: DailyState;
  /** The daily pick: the cards dealt and when the next is ready. */
  pick: PickState;
}

/** Swappable storage for the local (Dev mode) collection. */
export interface CollectionStore {
  load(): CollectionData;
  save(data: CollectionData): void;
  clear(): void;
}

/** Dev mode's save. */
export const DEV_KEY = storageKey('collection:v1');
/** A guest's save (no account): separate from Dev mode's. */
export const GUEST_KEY = storageKey('guest:v1');

export const emptyCollection = (): CollectionData => ({
  owned: {},
  seen: [],
  packsOpened: 0,
  balances: {},
  pity: 0,
  tokens: {},
  free: null,
  freeAt: null,
  items: {},
  shop: { month: '', bought: {} },
  giftPacks: 0,
  giftPacksOf: {},
  giftsClaimed: [],
  claimed: [],
  history: [],
  flags: [],
  levels: {},
  stats: {},
  daily: { day: '', counts: {}, claimed: [] },
  pick: emptyPick(),
});

export class LocalCollectionStore implements CollectionStore {
  constructor(private key: string = DEV_KEY) {}

  load(): CollectionData {
    try {
      const raw = localStorage.getItem(this.key);
      if (!raw) return emptyCollection();
      // Older saves lack the newer fields; fill them in.
      const data = { ...emptyCollection(), ...(JSON.parse(raw) as Partial<CollectionData>) };
      moveOldWallet(data.balances, data.tokens, data.items);
      return data;
    } catch {
      return emptyCollection();
    }
  }

  save(data: CollectionData): void {
    try {
      localStorage.setItem(this.key, JSON.stringify(data));
    } catch {
      // Storage unavailable (private mode etc.) — the session still works, it just won't persist.
    }
  }

  clear(): void {
    try {
      localStorage.removeItem(this.key);
    } catch {
      /* ignore */
    }
  }
}
