import type { Reward } from '../../data/economy';
import type { CurrencyCode, Payment } from '../../data/types';
import { getPack } from '../../data/catalog';
import { countedStats, pointsKey } from '../../data/economy';
import { addToHistory, emptyState, Listeners, type Backend, type BuyResult, type OpenResult, type PlayerState } from '../Backend';
import * as api from './api';
import { CloudScriptError, playfab, PlayFabError, type PlayFabClient } from './client';
import { t } from '../../text';

/**
 * Signed in (Google or email): the player's cards and wallet live on PlayFab (title 139BC9). The
 * server charges, rolls and grants; this class keeps a local copy of the state for the screens and
 * updates it from each response. Only used once a player has signed in — never anonymously.
 */
export class PlayFabBackend implements Backend {
  readonly mode = 'playfab';
  readonly unlimitedPacks = false;
  status: Backend['status'] = 'loading';
  error: string | null = null;
  private s: PlayerState = emptyState();
  private loading: Promise<void> | null = null;
  private listeners = new Listeners();

  constructor(private client: PlayFabClient = playfab) {}

  get state() {
    return this.s;
  }

  get playerId() {
    return this.client.playFabId;
  }

  get account() {
    return this.client.account;
  }

  onChange(cb: () => void) {
    return this.listeners.add(cb);
  }

  /** One getCollection call. Concurrent calls share the request. */
  refresh(): Promise<void> {
    this.loading ??= this.load().finally(() => (this.loading = null));
    return this.loading;
  }

  private async load() {
    // Signed out (the sign-in expired): no PlayFab calls at all until the player signs in again.
    if (!this.client.loggedIn) {
      this.status = 'error';
      this.error = t('errors.expired');
      this.listeners.emit();
      return;
    }
    try {
      const r = await api.getCollection(this.client);
      this.s = {
        flags: this.s.flags,
        levels: this.s.levels,
        stats: r.stats ?? {},
        owned: r.owned,
        packsOpened: r.packsOpened,
        balances: r.balances,
        ...freeState(r.free),
        tokens: r.tokens ?? {},
        items: r.items ?? {},
        shop: r.shop ?? { month: '', bought: {} },
        inbox: r.inbox ?? [],
        giftsClaimed: r.giftsClaimed ?? [],
        pity: r.pity ?? 0,
        claimed: r.claimed ?? [],
        history: r.history ?? [],
        daily: null, // not on the server yet (docs/yokai/playfab-todo.md, section 3)
        pick: null, // the same
      };
      this.status = 'ready';
      this.error = null;
    } catch (e) {
      // Keep showing what we had if a later refresh fails.
      if (this.status !== 'ready') this.status = 'error';
      this.error = describe(e);
    }
    this.listeners.emit();
  }

  async openPacks(packId: string, count: 1 | 10, pay: Payment): Promise<OpenResult> {
    let r: api.OpenPacksResult;
    try {
      r = await api.openPacks(packId, count, pay, this.client);
    } catch (e) {
      // The wallet may be out of date (e.g. spent on another device); fetch it again.
      void this.refresh();
      throw new Error(describe(e));
    }
    const owned = { ...this.s.owned };
    for (const p of r.packs) for (const c of p.cards) owned[c.cardId] = (owned[c.cardId] ?? 0) + 1;
    this.s = {
      ...this.s,
      owned,
      balances: { ...this.s.balances, ...r.balances },
      ...freeState(r.free),
      items: r.items ?? this.s.items,
      tokens: { ...this.s.tokens, [pointsKey(getPack(packId))]: r.tokens },
      packsOpened: r.packsOpened,
      pity: r.pity,
      history: addToHistory(this.s.history, r.packs),
    };
    this.listeners.emit();
    // Pick up anything else that changed (e.g. spent on another device) in the background.
    void this.refresh();
    return { packs: r.packs, shellsEarned: r.shellsEarned };
  }

  async claimMilestone(id: string) {
    try {
      const r = await api.claimMilestone(id, this.client);
      this.s = { ...this.s, balances: { ...this.s.balances, ...r.balances }, items: r.items ?? this.s.items, claimed: r.claimed };
      this.listeners.emit();
    } catch (e) {
      throw new Error(describe(e));
    }
  }

  async claimGift(id: string) {
    try {
      const r = await api.claimGift(id, this.client);
      const owned = { ...this.s.owned };
      for (const [cardId, n] of Object.entries(r.cards ?? {})) owned[cardId] = (owned[cardId] ?? 0) + n;
      this.s = {
        ...this.s,
        owned,
        balances: { ...this.s.balances, ...r.balances },
        ...freeState(r.free),
        tokens: r.tokens,
        items: r.items ?? this.s.items,
        giftsClaimed: r.giftsClaimed,
      };
      this.listeners.emit();
    } catch (e) {
      void this.refresh();
      throw new Error(describe(e));
    }
  }

  /** Stats counted in this moment, sent together: the server takes one battle a call. */
  private batch: { stats: string[]; sent: Promise<Record<string, Reward>> } | null = null;
  /** Counted here, not yet answered by the server. */
  private unsent: string[] = [];
  private statQueue: Promise<unknown> = Promise.resolve();

  async addStat(stat: string) {
    if (!countedStats().has(stat)) return null;
    // Show it right away; the server's count replaces it.
    this.unsent.push(stat);
    this.s = { ...this.s, stats: { ...this.s.stats, [stat]: (this.s.stats[stat] ?? 0) + 1 } };
    if (!this.batch) {
      const stats: string[] = [];
      // One call at a time: each reads and saves every count, so two at once could lose one.
      const sent = this.statQueue.then(() => {
        this.batch = null;
        return this.sendStats(stats);
      });
      this.statQueue = sent;
      this.batch = { stats, sent };
    }
    const { stats, sent } = this.batch;
    stats.push(stat);
    this.listeners.emit();
    return (await sent)[stat] ?? null;
  }

  private async sendStats(list: string[]): Promise<Record<string, Reward>> {
    const answered = () => {
      for (const stat of list) this.unsent.splice(this.unsent.indexOf(stat), 1);
    };
    try {
      const r = await api.addStats(list, this.client);
      answered();
      // The server decides what counted; keep only what it hasn't been told yet.
      const stats = { ...r.stats };
      for (const stat of this.unsent) stats[stat] = (stats[stat] ?? 0) + 1;
      this.s = { ...this.s, stats, balances: { ...this.s.balances, ...r.balances }, items: r.items ?? this.s.items, ...(r.free ? freeState(r.free) : {}) };
      this.listeners.emit();
      return r.paid ?? {};
    } catch (e) {
      // Not worth bothering the player: the next load shows the server's count.
      answered();
      console.warn('[PlayFab] addStats', e);
      return {};
    }
  }

  async buyCard(packId: string, cardId: string): Promise<BuyResult> {
    try {
      const r = await api.buyCard(packId, cardId, this.client);
      this.s = {
        ...this.s,
        owned: { ...this.s.owned, [cardId]: r.owned },
        tokens: { ...this.s.tokens, [pointsKey(getPack(packId))]: r.tokens },
      };
      this.listeners.emit();
      return { isNew: r.isNew };
    } catch (e) {
      void this.refresh();
      throw new Error(describe(e));
    }
  }

  async buyOffer(id: string, currency: CurrencyCode, count: number) {
    try {
      const r = await api.buyOffer(id, currency, count, this.client);
      this.s = { ...this.s, balances: { ...this.s.balances, ...r.balances }, items: r.items, ...freeState(r.free), shop: r.shop };
      this.listeners.emit();
    } catch (e) {
      void this.refresh();
      throw new Error(describe(e));
    }
  }

  async useItem(id: string, count: number) {
    try {
      const r = await api.useItem(id, count, this.client);
      this.s = { ...this.s, items: r.items, ...freeState(r.free) };
      this.listeners.emit();
    } catch (e) {
      void this.refresh();
      throw new Error(describe(e));
    }
  }

  async devGrant(what: CurrencyCode | 'free', amount: number) {
    try {
      const r = await api.devGrantCurrency(what, amount, this.client);
      this.s = { ...this.s, balances: { ...this.s.balances, ...r.balances }, ...freeState(r.free), items: r.items ?? this.s.items };
      this.listeners.emit();
    } catch (e) {
      throw new Error(describe(e));
    }
  }
}

/**
 * Free packs waiting and when the next arrives (local time; null while full). Uses the server's
 * seconds-to-go rather than a timestamp, so a wrong device clock doesn't matter.
 */
function freeState(f: api.FreePackInfo | undefined): { free: number; freeAt: number | null; giftPacks: number; giftPacksOf: Record<string, number> } {
  if (!f) return { free: 0, freeAt: null, giftPacks: 0, giftPacksOf: {} };
  return {
    free: f.count,
    freeAt: f.count < f.max && f.secondsToNext !== undefined ? Date.now() + f.secondsToNext * 1000 : null,
    giftPacks: f.gift ?? 0,
    giftPacksOf: f.giftOf ?? {},
  };
}

/** A message a player (or tester) can act on. */
function describe(e: unknown): string {
  // Players only ever see the friendly text below; the real error is for the developer, in the console.
  console.warn('[PlayFab]', e instanceof PlayFabError || e instanceof CloudScriptError ? `${e.code}: ${e.message}` : e);
  if (e instanceof CloudScriptError) {
    // Server refusals the player can act on.
    if (e.code === 'InsufficientFunds') return t('errors.notEnough');
    if (e.code === 'NotEnoughTokens') return t('errors.notEnoughPts');
    if (e.code === 'UnknownGift') return t('errors.giftGone');
    if (e.code === 'KobanUnavailable') return t('errors.kobanDown');
    if (e.code === 'KobanShared') return t('errors.kobanShared');
    if (e.code === 'NoItem') return t('errors.noItem');
    if (e.code === 'LimitReached') return t('errors.shopLimit');
    if (e.code === 'NotNeeded') return t('errors.itemNotNeeded');
    if (e.code === 'NotReached') return t('errors.notReached');
    if (e.code === 'AlreadyClaimed') return t('errors.claimed');
    if (e.code === 'OpenFailed' || e.code === 'BuyFailed') return t('errors.notCharged');
    return t('errors.wrong');
  }
  if (e instanceof PlayFabError && (e.code === 'NotAuthenticated' || e.code === 'NotSignedIn' || e.status === 401)) {
    return t('errors.expired');
  }
  if (e instanceof TypeError) return t('errors.offline');
  return t('errors.serverDown');
}
