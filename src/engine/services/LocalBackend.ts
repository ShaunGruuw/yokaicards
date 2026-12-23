import { game } from '@game';
import { CARDS, getCard, getPack } from '../data/catalog';
import { achievementProgress, ACHIEVEMENTS, DAILY_MISSIONS, currentReward, getItem, ITEMS, DUPLICATE_CURRENCY, DUPLICATE_PAYOUT, DUPLICATES_PAY_POINTS, EXCHANGE, MILESTONES, levelCards, levelReward, PLAYER_LEVELS, playerLevel, getCurrency, countedStats, moveOldWallet, pointsKey, REPEAT_REWARDS, rewardCurrencies, SHOP, TIMER_ITEM, type Reward } from '../data/economy';
import { DEV_GIFTS, levelCardClaim } from './gifts';
import { cantUpgrade, levelOf, upgradeCost } from '../data/levels';
import type { CurrencyCode, PackResult, Payment } from '../data/types';
import {
  addToHistory,
  exchangeCards,
  exchangeCost,
  Listeners,
  milestoneState,
  type Backend,
  type BuyResult,
  type OpenResult,
  type PickResult,
  type PlayerState,
} from './Backend';
import { emptyCollection, LocalCollectionStore, type CollectionData, type CollectionStore } from './CollectionStore';
import { countDaily, dailyNow } from './daily';
import { adjustFreePacks, freePacksNow, nextFreePackAt, payWithTimer, skipFreePackTime, timerItemsNeeded, usefulItems } from './freePacks';
import { dealPick, feedPick, pickNow, pickWait, usefulTreats } from './pick';
import { guaranteeDue, hitsGuarantee, rollPack, type Rng } from './roll';
import { monthOf, shopKey, shopLeft } from './shop';
import { t } from '../text';

/**
 * Everything happens in this browser, with no PlayFab account. Two flavours:
 *
 *  - Dev mode (`unlimited: true`): packs are free and unlimited, for testing.
 *  - Guest (`unlimited: false`): the real rules — free packs on the 12-hour timer (this device's
 *    clock), currency prices, tokens — saved on this device only. Signing in starts a
 *    separate cloud collection; guest progress doesn't move to the server (a local save can be edited).
 *
 * Rolling, NEW badges, duplicate shells, bad-luck protection, milestones and history follow the
 * same rules as the server either way, so the UI behaves the same.
 */
export class LocalBackend implements Backend {
  readonly mode: 'dev' | 'guest';
  readonly unlimitedPacks: boolean;
  readonly status = 'ready';
  readonly error = null;
  readonly playerId = null;
  readonly account = null;
  private data: CollectionData;
  private listeners = new Listeners();

  constructor(
    private store: CollectionStore = new LocalCollectionStore(),
    private rng: Rng = Math.random,
    opts: { unlimited?: boolean; mode?: 'dev' | 'guest' } = {},
  ) {
    this.unlimitedPacks = opts.unlimited ?? true;
    this.mode = opts.mode ?? (this.unlimitedPacks ? 'dev' : 'guest');
    this.data = store.load();
  }

  get state(): PlayerState {
    const d = this.data;
    const fp = this.freeNow(d);
    return {
      owned: d.owned,
      packsOpened: d.packsOpened,
      balances: d.balances,
      free: this.unlimitedPacks ? 0 : fp.free,
      freeAt: this.unlimitedPacks ? null : nextFreePackAt(fp),
      giftPacks: d.giftPacks,
      giftPacksOf: d.giftPacksOf,
      tokens: d.tokens,
      items: d.items,
      shop: d.shop,
      inbox: [],
      giftsClaimed: d.giftsClaimed,
      pity: d.pity,
      claimed: d.claimed,
      history: d.history,
      flags: d.flags,
      levels: d.levels,
      stats: d.stats,
      daily: dailyNow(d.daily, Date.now()),
      pick: game.dailyPick ? pickNow(d.pick, Date.now()) : null,
    };
  }

  private freeNow(d: CollectionData) {
    return freePacksNow(d.free === null ? null : { free: d.free, freeAt: d.freeAt ?? undefined }, Date.now());
  }

  onChange(cb: () => void) {
    return this.listeners.add(cb);
  }

  async refresh() {
    this.data = this.store.load();
    this.listeners.emit();
  }

  async openPacks(packId: string, count: 1 | 10, pay: Payment): Promise<OpenResult> {
    const pack = getPack(packId);
    const data = this.store.load();

    // A special pack: bought, or given as a gift of that very pack.
    if (pack.shopOnly && (pay === 'free' || pay === 'timer' || (pay === 'gift' && !data.giftPacksOf[packId]))) throw new Error(t('errors.shopOnly'));

    // Dev mode charges nothing. Guests pay like on the server.
    // Gift packs are always used up (even with free packs on), so they're never opened twice.
    if (!this.unlimitedPacks || pay === 'gift') {
      const now = Date.now();
      if (pay === 'free') {
        if (count !== 1) throw new Error(t('errors.freeOneAtATime'));
        const fp = this.freeNow(data);
        if (count !== 1 || fp.free < 1) throw new Error(t('errors.noFreePack'));
        const after = adjustFreePacks(fp, -1, now);
        data.free = after.free;
        data.freeAt = after.freeAt ?? null;
      } else if (pay === 'timer') {
        // Waiting free packs first, and the timer item (Toki Lanterns) for the time the rest would take.
        if (!TIMER_ITEM) throw new Error(t('errors.noFreePack'));
        const { id, freePackHours } = TIMER_ITEM;
        const fp = this.freeNow(data);
        const need = timerItemsNeeded(fp, count, freePackHours, now);
        const have = data.items[id] ?? 0;
        if (have < need) throw new Error(t('errors.notEnough'));
        const after = payWithTimer(fp, count, need, freePackHours, now);
        data.free = after.free;
        data.freeAt = after.freeAt ?? null;
        data.items = { ...data.items, [id]: have - need };
        if (!data.items[id]) delete data.items[id];
      } else if (pay === 'gift') {
        // A gift pack of this pack first, else one of the player's choice. Never the free packs.
        if (count !== 1) throw new Error(t('errors.oneAtATime'));
        if ((data.giftPacksOf[packId] ?? 0) > 0) {
          data.giftPacksOf[packId] -= 1;
          if (!data.giftPacksOf[packId]) delete data.giftPacksOf[packId];
        } else if (data.giftPacks > 0) data.giftPacks -= 1;
        else throw new Error(t('errors.noGiftPack'));
      } else {
        const unit = pack.prices[pay];
        if (!unit) throw new Error(t('errors.cantBuyWith', { currency: getCurrency(pay).name }));
        const price = unit * count;
        if ((data.balances[pay] ?? 0) < price) throw new Error(t('errors.notEnough'));
        data.balances[pay] = (data.balances[pay] ?? 0) - price;
      }
    }

    const seen = new Set(data.seen);
    const packs: PackResult[] = [];
    let shellsEarned = 0;
    for (let i = 0; i < count; i++) {
      const pulled = rollPack(pack, !pack.shopOnly && guaranteeDue(data.pity), this.rng);
      if (!pack.shopOnly) data.pity = hitsGuarantee(pulled) ? 0 : data.pity + 1;
      const cards = pulled.map((card) => {
        const isNew = !seen.has(card.id);
        seen.add(card.id);
        data.owned[card.id] = (data.owned[card.id] ?? 0) + 1;
        const shells = isNew || pack.shopOnly ? 0 : DUPLICATE_PAYOUT[card.rarity] ?? 0;
        shellsEarned += shells;
        return { cardId: card.id, isNew, shells };
      });
      packs.push({ packId, cards });
    }

    if (!DUPLICATES_PAY_POINTS) data.balances[DUPLICATE_CURRENCY] = (data.balances[DUPLICATE_CURRENCY] ?? 0) + shellsEarned;
    const points = pointsKey(pack);
    if (!pack.shopOnly) data.tokens[points] = (data.tokens[points] ?? 0) + count * EXCHANGE.tokensPerPack + (DUPLICATES_PAY_POINTS ? shellsEarned : 0);
    data.seen = [...seen];
    data.packsOpened += count;
    data.daily = countDaily(data.daily, 'packsOpened', count, Date.now());
    data.history = addToHistory(data.history, packs);
    this.save(data);
    return { packs, shellsEarned };
  }

  async claimMilestone(id: string) {
    const def = MILESTONES.find((m) => m.id === id);
    if (!def) throw new Error(`Unknown reward ${id}`);
    const m = milestoneState(this.state, def);
    if (m.claimed) throw new Error(t('errors.claimed'));
    if (!m.reached) throw new Error(t('errors.collectFirst', { n: m.required }));
    const data = this.store.load();
    data.claimed.push(id);
    this.give(data, def.reward);
    this.save(data);
  }

  async claimGift(id: string) {
    const data = this.store.load();
    if (data.giftsClaimed.includes(id)) throw new Error(t('errors.claimed'));
    const [kind, ...rest] = id.split(':');
    const key = rest.join(':');
    let reward: Reward | undefined;
    if (kind === 'dev') {
      const g = DEV_GIFTS.find((x) => x.id === key);
      const now = Date.now();
      if (g && !(g.from && Date.parse(g.from) > now) && !(g.until && Date.parse(g.until) < now)) reward = g.reward;
    } else if (kind === 'ach') {
      const a = ACHIEVEMENTS.find((x) => x.id === key);
      if (a && achievementProgress(a, data) < a.target) throw new Error(t('missions.notYet'));
      reward = a?.reward;
    } else if (kind === 'day') {
      // Kept with the day's progress, not in giftsClaimed: it can be claimed again tomorrow.
      const m = DAILY_MISSIONS.find((x) => x.id === key);
      const today = dailyNow(data.daily, Date.now());
      if (m) {
        if (today.claimed.includes(key)) throw new Error(t('errors.claimed'));
        if ((today.counts[m.kind] ?? 0) < m.target) throw new Error(t('missions.notYet'));
        data.daily = { ...today, claimed: [...today.claimed, key] };
        reward = m.reward;
      }
    }
    else if ((kind === 'lvl' || kind === 'lvlc') && PLAYER_LEVELS) {
      const n = Number(rest[0]);
      const cards = levelCards(n);
      if (Number.isInteger(n) && n >= 2 && n <= playerLevel(data.stats).level) {
        if (kind === 'lvl') {
          reward = levelReward(n);
          data.giftsClaimed.push(...Object.keys(cards).map((card) => levelCardClaim(n, card)));
        } else if (cards[rest[1]] && data.giftsClaimed.includes(`lvl:${n}`)) {
          // "lvlc:<level>:<card>": just that card, for a level claimed before it gave it.
          reward = { cards: { [rest[1]]: cards[rest[1]] } };
        }
      }
    }
    if (!reward) throw new Error(t('errors.giftGone'));
    this.give(data, reward);
    if (kind !== 'day') data.giftsClaimed.push(id);
    this.save(data);
  }

  /** Adds everything a reward gives to the save. */
  private give(data: CollectionData, r: Reward) {
    const reward = currentReward(r);
    for (const [code, n] of rewardCurrencies(reward)) data.balances[code] = (data.balances[code] ?? 0) + n;
    if (reward.packs) data.giftPacks += reward.packs;
    for (const [packId, n] of Object.entries(reward.packsOf ?? {})) data.giftPacksOf[packId] = (data.giftPacksOf[packId] ?? 0) + n;
    for (const [packId, n] of Object.entries(reward.pts ?? {})) data.tokens[packId] = (data.tokens[packId] ?? 0) + n;
    for (const [itemId, n] of Object.entries(reward.items ?? {})) if (n > 0) data.items[itemId] = (data.items[itemId] ?? 0) + n;
    for (const [cardId, n] of Object.entries(reward.cards ?? {})) {
      data.owned[cardId] = (data.owned[cardId] ?? 0) + n;
      if (!data.seen.includes(cardId)) data.seen.push(cardId);
    }
    moveOldWallet(data.balances, data.tokens, data.items); // pts given by pack id go to the pack's points currency
  }

  async buyOffer(id: string, currency: CurrencyCode, count: number) {
    const offer = SHOP.find((o) => o.id === id);
    const price = offer?.prices.find((p) => p.currency === currency);
    if (!offer || !price || !(Number.isInteger(count) && count >= 1 && count <= 999)) throw new Error(t('errors.wrong'));
    const data = this.store.load();
    const now = Date.now();
    if (count > shopLeft(data.shop, offer, price, now, data.items)) throw new Error(t(offer.once ? 'errors.shopOwned' : 'errors.shopLimit'));
    const have = data.balances[currency] ?? 0;
    if (have < price.price * count) throw new Error(t('shop.short', { currency: getCurrency(currency).name }));
    data.balances[currency] = have - price.price * count;
    for (let i = 0; i < count; i++) this.give(data, offer.reward);
    if (price.perMonth) {
      const month = monthOf(now);
      const bought = data.shop.month === month ? data.shop.bought : {};
      const key = shopKey(offer, price);
      data.shop = { month, bought: { ...bought, [key]: (bought[key] ?? 0) + count } };
    }
    this.save(data);
  }

  async buyCard(packId: string, cardId: string): Promise<BuyResult> {
    const pack = getPack(packId);
    if (!exchangeCards(pack).some((c) => c.id === cardId)) throw new Error(t('errors.notInPack'));
    const cost = exchangeCost(getCard(cardId).rarity)!;
    const data = this.store.load();
    const points = pointsKey(pack);
    const have = data.tokens[points] ?? 0;
    if (have < cost) throw new Error(t('errors.notEnoughPts'));
    const isNew = !data.seen.includes(cardId);
    data.tokens[points] = have - cost;
    data.owned[cardId] = (data.owned[cardId] ?? 0) + 1;
    if (isNew) data.seen.push(cardId);
    this.save(data);
    return { isNew };
  }

  async dealPick() {
    const data = this.store.load();
    const current = pickNow(data.pick, Date.now());
    if (current.cards.length && !(this.unlimitedPacks && current.taken !== null)) return current;
    data.pick = dealPick(this.rng);
    this.save(data);
    return data.pick;
  }

  async takePick(): Promise<PickResult> {
    const data = this.store.load();
    const { cards, taken } = data.pick;
    if (!cards.length || taken !== null) throw new Error(t('errors.claimed'));
    const now = Date.now();
    const pick = { ...data.pick, taken: Math.floor(this.rng() * cards.length), nextAt: now + pickWait() };
    const cardId = cards[pick.taken];
    const isNew = !data.seen.includes(cardId);
    data.pick = pick;
    data.daily = countDaily(data.daily, 'picksMade', 1, now);
    this.give(data, { cards: { [cardId]: 1 } });
    this.save(data);
    return { pick, isNew };
  }

  async useItem(id: string, count: number) {
    const item = getItem(id);
    const data = this.store.load();
    const have = data.items[id] ?? 0;
    if (have < 1) throw new Error(t('errors.noItem'));
    if (item.pickHours) {
      const now = Date.now();
      const use = Math.min(Math.floor(count), have, usefulTreats(data.pick, item.pickHours, now));
      if (!(use >= 1)) throw new Error(t('errors.itemNotNeeded'));
      data.pick = feedPick(data.pick, use, item.pickHours, now);
      data.items = { ...data.items, [id]: have - use };
      if (!data.items[id]) delete data.items[id];
      this.save(data);
      return;
    }
    if (!item.freePackHours) throw new Error(t('errors.itemNotNeeded'));
    if (this.unlimitedPacks) throw new Error(t('errors.itemDevMode'));
    const now = Date.now();
    const fp = this.freeNow(data);
    const use = Math.min(Math.floor(count), have, usefulItems(fp, item.freePackHours, now));
    if (!(use >= 1)) throw new Error(t('errors.itemNotNeeded'));
    const after = skipFreePackTime(fp, use * item.freePackHours * 60 * 60 * 1000, now);
    data.free = after.free;
    data.freeAt = after.freeAt ?? null;
    data.items = { ...data.items, [id]: have - use };
    if (!data.items[id]) delete data.items[id];
    this.save(data);
  }

  async devGrant(what: CurrencyCode | 'free', amount: number) {
    const data = this.store.load();
    if (ITEMS.some((i) => i.id === what)) {
      data.items = { ...data.items, [what]: (data.items[what] ?? 0) + amount };
    } else if (what === 'free') {
      if (this.unlimitedPacks) return; // packs are already free and unlimited
      const after = adjustFreePacks(this.freeNow(data), amount, Date.now());
      data.free = after.free;
      data.freeAt = after.freeAt ?? null;
    } else {
      data.balances[what] = (data.balances[what] ?? 0) + amount;
    }
    this.save(data);
  }

  async devGrantAllCards(): Promise<number> {
    const data = this.store.load();
    const seen = new Set(data.seen);
    let added = 0;
    for (const card of CARDS) {
      const missing = Math.max(0, 3 - (data.owned[card.id] ?? 0));
      if (missing) data.owned[card.id] = (data.owned[card.id] ?? 0) + missing;
      added += missing;
      seen.add(card.id);
    }
    data.seen = [...seen];
    this.save(data);
    return added;
  }

  async upgradeCard(id: string) {
    const data = this.store.load();
    const reason = cantUpgrade(data, id);
    if (reason) throw new Error(reason);
    const level = levelOf(data, id);
    data.owned[id] -= upgradeCost(level)!;
    data.levels = { ...data.levels, [id]: level + 1 };
    this.save(data);
  }

  async addStat(stat: string) {
    if (!countedStats().has(stat)) return null;
    const data = this.store.load();
    const reward = data.stats[stat] ? (REPEAT_REWARDS[stat] ?? null) : null;
    data.stats = { ...data.stats, [stat]: (data.stats[stat] ?? 0) + 1 };
    data.daily = countDaily(data.daily, stat, 1, Date.now());
    if (reward) this.give(data, reward);
    this.save(data);
    return reward;
  }

  async setFlag(flag: string) {
    const data = this.store.load();
    if (data.flags.includes(flag)) return;
    data.flags = [...data.flags, flag];
    this.save(data);
  }

  async earn(code: CurrencyCode, amount: number) {
    if (getCurrency(code).paid) throw new Error(t('errors.notEarnable', { currency: getCurrency(code).name }));
    if (!(amount > 0)) return;
    const data = this.store.load();
    data.balances[code] = (data.balances[code] ?? 0) + Math.floor(amount);
    this.save(data);
  }

  devReset() {
    this.store.clear();
    this.data = emptyCollection();
    this.listeners.emit();
  }

  private save(data: CollectionData) {
    this.store.save(data);
    this.data = data;
    this.listeners.emit();
  }
}
