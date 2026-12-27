// Runs docs/yokai/current code/cloudscript.js locally against a fake PlayFab server, so the handlers can be
// checked without deploying or a secret key.
//
// Usage: npm run playfab:test

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build, sizes } from './playfab-build.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { titleData } = await build();
const source = await readFile(path.join(root, 'docs/yokai/current code/cloudscript.js'), 'utf8');
const HOUR = 60 * 60 * 1000;
const FREE = titleData.freePacks;
const SAVE_VERSION = JSON.parse(await readFile(path.join(root, 'src/games/yokai/meta.json'), 'utf8')).saveVersion;

/**
 * A tiny in-memory stand-in for the PlayFab server API, for one player.
 * `balances` seeds a saved wallet (as if the player had played before); without it the player is new.
 */
function fakePlayFab({ balances, devTools = false, failSave = false, random = Math.random, sharedKoban = null } = {}) {
  // Every fake player is on the current save version; the wipe test removes it to play an old save.
  const state = { readOnly: { saveVersion: String(SAVE_VERSION) }, calls: 0, now: Date.UTC(2026, 0, 1) };
  // sharedKoban: { kb, exists = true, down = false } — Yokai Idle's title, reached over http.
  // throws: http.request throws on non-200 instead of returning the error body (we can't be sure
  // which classic CloudScript does, so both must work).
  const idle = sharedKoban
    ? { kb: sharedKoban.kb ?? 0, exists: sharedKoban.exists ?? true, down: sharedKoban.down ?? false, throws: sharedKoban.throws ?? false, calls: [] }
    : null;
  state.idle = idle;
  if (balances) state.readOnly.wallet = JSON.stringify({ b: balances, free: FREE.max });
  state.userData = {};
  if (devTools) state.readOnly.admin = 'true';
  const count = (fn) => (...a) => {
    state.calls++;
    return fn(...a);
  };
  const server = {
    GetTitleData: count(({ Keys }) => ({
      Data: Object.fromEntries(Keys.filter((k) => titleData[k]).map((k) => [k, JSON.stringify(titleData[k])])),
    })),
    GetTitleInternalData: count(({ Keys }) => {
      const all = {
        ...(devTools ? { devToolsEnabled: 'true' } : {}),
        ...(idle ? { sharedKoban: JSON.stringify({ titleId: '1DDE45', secretKey: 'test-secret' }) } : {}),
      };
      return { Data: Object.fromEntries(Keys.filter((k) => k in all).map((k) => [k, all[k]])) };
    }),
    GetUserReadOnlyData: count(({ Keys }) => ({
      Data: Object.fromEntries(Keys.filter((k) => k in state.readOnly).map((k) => [k, { Value: state.readOnly[k] }])),
    })),
    UpdateUserReadOnlyData: count(({ Data, KeysToRemove }) => {
      if (failSave) throw new Error('save failed');
      for (const v of Object.values(Data)) assert.equal(typeof v, 'string', 'player data values must be strings');
      Object.assign(state.readOnly, Data ?? {});
      for (const k of KeysToRemove ?? []) delete state.readOnly[k];
      return {};
    }),
    UpdateUserData: count(({ Data, KeysToRemove }) => {
      Object.assign(state.userData, Data ?? {});
      for (const k of KeysToRemove ?? []) delete state.userData[k];
      return {};
    }),
  };
  // Classic CloudScript's http.request, answering as Yokai Idle's Server API.
  const http = {
    request(url, method, content, contentType, headers) {
      state.calls++;
      assert.ok(idle, 'http used without a shared Koban title');
      assert.equal(headers['X-SecretKey'], 'test-secret');
      const api = url.match(/^https:\/\/1DDE45\.playfabapi\.com\/Server\/(\w+)$/)?.[1];
      assert.ok(api, `unexpected url ${url}`);
      const body = JSON.parse(content);
      assert.equal(body.PlayFabId, 'TESTPLAYER');
      idle.calls.push(api);
      if (idle.down) throw new Error('connection refused');
      if (!idle.exists) {
        if (idle.throws) throw new Error('HTTP request failed: 400');
        return JSON.stringify({ code: 400, error: 'AccountNotFound', errorMessage: 'User not found' });
      }
      if (api === 'GetUserInventory') return JSON.stringify({ code: 200, data: { VirtualCurrency: { KB: idle.kb } } });
      assert.equal(body.VirtualCurrency, 'KB');
      if (api === 'AddUserVirtualCurrency') idle.kb += body.Amount;
      else if (api === 'SubtractUserVirtualCurrency') idle.kb -= body.Amount;
      else throw new Error(`unexpected api ${api}`);
      return JSON.stringify({ code: 200, data: { Balance: idle.kb } });
    },
  };
  const handlers = {};
  const log = { debug() {}, info() {}, error() {} };
  // Math with a swappable random(), so tests can force rolls; Date with a clock tests can move.
  const math = Object.create(Math);
  math.random = random;
  class FakeDate extends Date {
    static now() {
      return state.now;
    }
  }
  vm.runInNewContext(source, { handlers, server, http, log, currentPlayerId: 'TESTPLAYER', JSON, Math: math, Object, String, parseInt, Date: FakeDate, Array });
  const call = (name, args) => {
    state.calls = 0;
    return JSON.parse(JSON.stringify(handlers[name](args)));
  };
  const wallet = () => (state.readOnly.wallet ? JSON.parse(state.readOnly.wallet).b : {});
  const freeLeft = () => (state.readOnly.wallet ? JSON.parse(state.readOnly.wallet).free : undefined);
  /** One battle's report, a minute after the last. */
  const battle = (...stats) => {
    state.now += 60 * 1000;
    return call('addStats', { stats: ['battlesPlayed', ...stats] });
  };
  const cards = () => (state.readOnly.cards ? JSON.parse(state.readOnly.cards) : {});
  const setCards = (owned) => (state.readOnly.cards = JSON.stringify(owned));
  return { state, battle, call, wallet, freeLeft, cards, setCards };
}

// No collection reward pays Koban now; the server still can, so the shared Koban tests claim this one.
const kobanReward = { id: 'test-koban', setId: 'set1', percent: 100, reward: { KB: 500 } };
titleData.milestones.push(kobanReward);

// No normal booster is sold for Koban (only what is in the shop); the server still can, so the tests below that pay for packs use this price.
const packsForKoban = Object.keys(titleData.packs).filter((id) => !titleData.packs[id].shopOnly && titleData.packs[id].prices?.KB);
for (const pack of Object.values(titleData.packs)) if (!pack.shopOnly) pack.prices = { ...pack.prices, KB: 100 };

let passed = 0;
const failures = [];
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (e) {
    failures.push(name);
    console.log(`FAIL  ${name}\n      ${e.stack}`);
  }
}

const RANK = ['common', 'normal', 'rare', 'epic', 'legendary', 'mythic', 'unique'];
/** Every card the server knows. */
const POOL = Object.entries(titleData.cardPool.sets).flatMap(([setId, by]) => Object.entries(by).flatMap(([rarity, ids]) => ids.map((id) => ({ id, rarity, setId }))));
const rarityOf = Object.fromEntries(POOL.map((c) => [c.id, c.rarity]));
const total = (owned) => Object.values(owned).reduce((a, b) => a + b, 0);

test('cloudscript SAVE_VERSION matches meta.json saveVersion', () => {
  assert.equal(Number(source.match(/var SAVE_VERSION = (\d+);/)[1]), SAVE_VERSION);
});

test('a save from before SAVE_VERSION is wiped (play tests), a current one is kept', () => {
  const pf = fakePlayFab();
  delete pf.state.readOnly.saveVersion;
  pf.state.readOnly.cards = JSON.stringify({ kasha: 3 });
  pf.state.readOnly.packsOpened = '40';
  pf.state.readOnly.wallet = JSON.stringify({ b: { JS: 999 }, free: 0 });
  pf.state.userData.decks = '[]';
  pf.state.userData.wishlist = '[]';
  pf.call('getCollection');
  assert.deepEqual(pf.cards(), {});
  assert.equal(pf.state.readOnly.packsOpened, undefined);
  assert.equal(pf.state.readOnly.saveVersion, String(SAVE_VERSION));
  assert.equal(pf.state.userData.decks, undefined);
  assert.equal(pf.state.userData.wishlist, undefined);
  pf.setCards({ kappa: 1 });
  pf.call('getCollection');
  assert.deepEqual(pf.cards(), { kappa: 1 });
});

test('a new player starts with 2 free packs and an empty collection', () => {
  const pf = fakePlayFab();
  const r = pf.call('getCollection');
  assert.equal(r.success, true);
  assert.equal(r.free.count, FREE.initial);
  assert.equal(r.free.max, FREE.max);
  assert.equal(r.free.secondsToNext, undefined, 'no countdown while full');
  assert.equal(r.balances.KB, 0);
  assert.equal(r.balances.ZN, undefined, 'no Zeni');
  assert.equal(r.balances.JS, undefined, 'shells are points, not a balance');
  assert.deepEqual(r.owned, {});
});

test('open a free pack: any pack, one at a time, starts the 12-hour countdown', () => {
  const pf = fakePlayFab();
  const r = pf.call('openPacks', { packId: 'set1-fire', count: 1, currency: 'free' });
  assert.equal(r.success, true);
  assert.equal(r.packs[0].cards.length, 5);
  assert.equal(r.free.count, FREE.initial - 1);
  assert.equal(r.free.secondsToNext, FREE.everyHours * 3600);
  assert.equal(pf.freeLeft(), FREE.initial - 1);
  assert.deepEqual(r.balances.KB, undefined, 'nothing charged');
  assert.equal(r.packsOpened, 1);
  assert.equal(total(pf.cards()), 5);
  assert.ok(r.packs[0].cards.every((c) => rarityOf[c.cardId] !== 'unique'));
  // Reveal order: never goes down in rarity.
  const ranks = r.packs[0].cards.map((c) => RANK.indexOf(rarityOf[c.cardId]));
  assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b));
  // Any pack.
  assert.equal(pf.call('openPacks', { packId: 'set1-water', count: 1, currency: 'free' }).success, true);
  assert.equal(pf.call('openPacks', { packId: 'set1-fire', count: 1, currency: 'free' }).error, 'NoFreePack');
  assert.equal(pf.call('openPacks', { packId: 'set1-fire', count: 10, currency: 'free' }).error, 'BadCount');
  assert.ok(pf.state.calls <= 3, `too many server calls: ${pf.state.calls}`);
});

test('a special pack (shopOnly): only bought, one card, no guarantee and no points', () => {
  const card = POOL.find((c) => c.rarity === 'epic').id;
  titleData.packs.special = { setId: 'set1', name: 'Special', shopOnly: true, prices: { ZE: 36 }, slots: [{ count: 1, odds: { epic: 100 } }], cards: [card] };
  try {
    const pf = fakePlayFab();
    const open = (currency) => pf.call('openPacks', { packId: 'special', count: 1, currency });
    for (const way of ['free', 'gift', 'timer']) assert.equal(open(way).error, 'ShopOnly', way);
    assert.equal(open('ZE').error, 'InsufficientFunds');
    pf.state.readOnly.wallet = JSON.stringify({ ...JSON.parse(pf.state.readOnly.wallet ?? '{}'), b: { ZE: 72 } });
    pf.state.readOnly.pity = '4';
    const first = open('ZE');
    assert.equal(first.success, true, first.error);
    assert.deepEqual([first.balances.ZE, first.packs[0].cards.map((c) => c.cardId), first.pity, first.tokens], [36, [card], 4, 0]);
    const again = open('ZE');
    assert.deepEqual([again.balances.ZE, again.shellsEarned, again.tokens, again.pity], [0, 0, 0, 4], 'a duplicate');
  } finally {
    delete titleData.packs.special;
  }
});

test('free packs: one every 12 hours, up to 2', () => {
  assert.equal(FREE.everyHours, 12);
  assert.equal(FREE.max, 2);
  const pf = fakePlayFab();
  const free = () => pf.call('getCollection').free;
  pf.call('openPacks', { packId: 'set1-fire', count: 1, currency: 'free' });
  pf.call('openPacks', { packId: 'set1-fire', count: 1, currency: 'free' });
  assert.equal(free().count, 0);
  pf.state.now += 12 * HOUR - 1000;
  assert.equal(free().count, 0);
  assert.equal(free().secondsToNext, 1);
  pf.state.now += 1000;
  assert.equal(free().count, 1, '+1 after 12 hours');
  assert.equal(free().secondsToNext, 12 * 3600, 'the next countdown starts straight away');
  pf.state.now += 12 * HOUR;
  assert.equal(free().count, 2, '+1 more after 24 hours');
  pf.state.now += 48 * HOUR;
  assert.equal(free().count, 2, 'never more than 2 waiting');
  assert.equal(free().secondsToNext, undefined);

  // Use one 5 hours into a countdown: the running countdown carries on, it doesn't restart.
  const pf2 = fakePlayFab();
  pf2.call('openPacks', { packId: 'set1-fire', count: 1, currency: 'free' });
  pf2.state.now += 5 * HOUR;
  pf2.call('openPacks', { packId: 'set1-fire', count: 1, currency: 'free' });
  pf2.state.now += 7 * HOUR;
  assert.equal(pf2.call('getCollection').free.count, 1);
});

test('open 10 packs with Koban; NEW only on first copy; collection stacks', () => {
  const pf = fakePlayFab({ balances: { KB: 1000 } });
  const r = pf.call('openPacks', { packId: 'set1-fire', count: 10, currency: 'KB' });
  assert.equal(r.success, true);
  assert.equal(r.packs.length, 10);
  assert.equal(pf.wallet().KB, 0);
  const all = r.packs.flatMap((p) => p.cards);
  assert.equal(all.length, 50);
  const firsts = new Set();
  for (const c of all) {
    assert.equal(c.isNew, !firsts.has(c.cardId), `isNew wrong for ${c.cardId}`);
    firsts.add(c.cardId);
  }
  assert.equal(total(pf.cards()), 50);
  // Duplicates pay the pack's points by rarity, on top of one a pack; new cards pay nothing.
  const shellTable = titleData.duplicateShells;
  let expected = 0;
  for (const c of all) {
    assert.equal(c.shells, c.isNew ? 0 : shellTable[rarityOf[c.cardId]]);
    expected += c.shells;
  }
  assert.equal(r.shellsEarned, expected);
  assert.ok(expected > 0, 'ten packs have duplicates');
  assert.equal(r.tokens, 10 * titleData.exchange.tokensPerPack + expected);
  // Title data, player data, the Koban config check, one save.
  assert.ok(pf.state.calls <= 4, `too many server calls: ${pf.state.calls}`);

  // A second opening: cards already owned are not NEW.
  pf.state.readOnly.wallet = JSON.stringify({ b: { ...pf.wallet(), KB: 100 }, at: {} });
  const r2 = pf.call('openPacks', { packId: 'set1-fire', count: 1, currency: 'KB' });
  for (const c of r2.packs[0].cards) if (firsts.has(c.cardId)) assert.equal(c.isNew, false);
  assert.equal(total(pf.cards()), 55);
});

test('not enough currency: nothing charged, nothing granted', () => {
  const pf = fakePlayFab({ balances: { KB: 50 } });
  const r = pf.call('openPacks', { packId: 'set1-fire', count: 1, currency: 'KB' });
  assert.equal(r.success, false);
  assert.equal(r.error, 'InsufficientFunds');
  assert.equal(pf.wallet().KB, 50);
  assert.deepEqual(pf.cards(), {});
});

test('a pack only drops its own cards (Fire, Water, Wood packs)', () => {
  for (const [packId, pack] of Object.entries(titleData.packs)) {
    assert.ok(pack.cards?.length, `${packId} lists its cards`);
    const only = new Set(pack.cards);
    const pf = fakePlayFab({ balances: { KB: 100000, ZE: 100000 } });
    for (let i = 0; i < 10; i++) pf.call('openPacks', { packId, count: 10, currency: pack.prices.KB ? 'KB' : 'ZE' });
    const got = Object.keys(pf.cards());
    assert.ok(got.length > 10);
    assert.deepEqual(got.filter((id) => !only.has(id)), [], `${packId} dropped cards it doesn't hold`);
  }
});

test('bad requests are rejected', () => {
  const pf = fakePlayFab({ balances: { KB: 10000, ZN: 10000 } });
  assert.equal(pf.call('openPacks', { packId: 'set1-fire', count: 3, currency: 'KB' }).error, 'BadCount');
  assert.equal(pf.call('openPacks', { packId: 'nope', count: 1, currency: 'KB' }).error, 'UnknownPack');
  assert.equal(pf.call('openPacks', { packId: 'set1-fire', count: 1, currency: 'XX' }).error, 'BadCurrency');
  assert.equal(pf.call('openPacks', { packId: 'set1-fire', count: 1, currency: 'JS' }).error, 'BadCurrency', 'shells are points');
  assert.equal(pf.call('openPacks', { packId: 'set1-fire', count: 1, currency: 'ZN' }).error, 'BadCurrency', 'Zeni is gone');
});

test('a failed save charges nothing and grants nothing', () => {
  const pf = fakePlayFab({ balances: { KB: 100 }, failSave: true });
  const r = pf.call('openPacks', { packId: 'set1-fire', count: 1, currency: 'KB' });
  assert.equal(r.success, false);
  assert.equal(r.error, 'OpenFailed');
  assert.equal(pf.wallet().KB, 100);
  assert.deepEqual(pf.cards(), {});
});

test('getCollection returns owned counts, balances and free packs', () => {
  const pf = fakePlayFab({ balances: { KB: 200 } });
  pf.call('openPacks', { packId: 'set1-fire', count: 1, currency: 'KB' });
  const r = pf.call('getCollection');
  assert.equal(r.success, true);
  assert.equal(total(r.owned), 5);
  assert.equal(r.balances.KB, 100);
  assert.equal(r.packsOpened, 1);
  assert.equal(r.free.count, FREE.max);
});

test('devGrantCurrency is off unless enabled', () => {
  assert.equal(fakePlayFab().call('devGrantCurrency', { currency: 'KB', amount: 500 }).error, 'Disabled');
  const player = fakePlayFab({ devTools: true });
  delete player.state.readOnly.admin;
  assert.equal(player.call('devGrantCurrency', { currency: 'KB', amount: 500 }).error, 'Disabled', 'admins only');
  const pf = fakePlayFab({ devTools: true });
  const r = pf.call('devGrantCurrency', { currency: 'KB', amount: 500 });
  assert.equal(r.success, true);
  assert.equal(r.balances.KB, 500);
  assert.equal(pf.wallet().KB, 500);
  assert.equal(pf.freeLeft(), FREE.initial, 'a new player still gets the starting free packs');
  assert.equal(pf.call('devGrantCurrency', { currency: 'XX', amount: 5 }).error, 'BadCurrency');
  pf.call('openPacks', { packId: 'set1-fire', count: 1, currency: 'free' });
  assert.equal(pf.call('devGrantCurrency', { currency: 'free', amount: 5 }).free.count, FREE.max, 'free packs capped at the max');
});

test('Toki Lanterns: each takes an hour off the free-pack timer, never past full', () => {
  const LANTERN = 'toki-lantern';
  assert.equal(titleData.items[LANTERN].freePackHours, 1);
  const pf = fakePlayFab({ devTools: true });
  const items = () => (pf.state.readOnly.wallet ? JSON.parse(pf.state.readOnly.wallet).i ?? {} : {});
  assert.equal(pf.call('useItem', { id: LANTERN, count: 1 }).error, 'NoItem');
  assert.equal(pf.call('devGrantCurrency', { currency: LANTERN, amount: 30 }).items[LANTERN], 30);
  assert.equal(pf.call('getCollection').items[LANTERN], 30);
  assert.equal(pf.call('useItem', { id: LANTERN, count: 1 }).error, 'NotNeeded', 'free packs are full');
  assert.equal(pf.call('useItem', { id: 'nope', count: 1 }).error, 'UnknownItem');

  pf.call('openPacks', { packId: 'set1-fire', count: 1, currency: 'free' });
  pf.state.now += 2 * HOUR;
  let r = pf.call('useItem', { id: LANTERN, count: 3 });
  assert.equal(r.success, true);
  assert.equal(r.used, 3);
  assert.equal(r.items[LANTERN], 27);
  assert.equal(r.free.secondsToNext, (FREE.everyHours - 5) * 3600, '2 hours waited + 3 lanterns');
  assert.equal(items()[LANTERN], 27, 'saved');

  // Opening packs and claiming gifts keep the inventory.
  pf.call('openPacks', { packId: 'set1-fire', count: 1, currency: 'free' });
  assert.equal(items()[LANTERN], 27);

  // 0 waiting, 5h into the countdown: 7h to the next pack, then 12h more to full = 19 lanterns at most.
  r = pf.call('useItem', { id: LANTERN, count: 100 });
  assert.equal(r.used, 19, 'only what it takes to fill up');
  assert.equal(r.free.count, FREE.max);
  assert.equal(r.free.secondsToNext, undefined);
  assert.equal(r.items[LANTERN], 8);

  // Using the last one removes it from the inventory.
  pf.call('openPacks', { packId: 'set1-fire', count: 1, currency: 'free' });
  pf.call('devGrantCurrency', { currency: LANTERN, amount: 1 });
  const left = pf.call('getCollection').items[LANTERN];
  assert.equal(pf.call('useItem', { id: LANTERN, count: left }).items[LANTERN], undefined);
});

test('paying with the timer: waiting packs and time counted down first, lanterns for the rest', () => {
  const LANTERN = 'toki-lantern';
  const open = (wallet, count, after = 0) => {
    const pf = fakePlayFab({ random: () => 0 });
    pf.state.readOnly.wallet = JSON.stringify({ b: {}, ...(wallet.freeAt !== undefined ? { freeAt: pf.state.now } : {}), t: {}, free: wallet.free, i: { [LANTERN]: wallet.n } });
    pf.state.now += after;
    return { pf, r: pf.call('openPacks', { packId: 'set1-fire', count, currency: 'timer' }) };
  };
  // Nothing waiting, 4.5h into 12h: 7.5h to go = 8 lanterns, and the spare half hour stays on the timer.
  let { pf, r } = open({ free: 0, freeAt: 0, n: 8 }, 1, 4.5 * HOUR);
  assert.equal(r.success, true);
  assert.equal(r.packs.length, 1);
  assert.equal(r.free.count, 0);
  assert.equal(r.free.secondsToNext, 11.5 * 3600);
  assert.equal(pf.call('getCollection').items[LANTERN], undefined, 'all 8 used');
  ({ pf, r } = open({ free: 0, freeAt: 0, n: 7 }, 1, 4.5 * HOUR));
  assert.equal(r.error, 'InsufficientFunds');
  assert.deepEqual(pf.cards(), {}, 'nothing granted');
  assert.equal(pf.call('getCollection').items[LANTERN], 7, 'nothing taken');
  // Ten packs with 2 waiting: 8 x 12 = 96.
  ({ r } = open({ free: 2, n: 100 }, 10));
  assert.equal(r.packs.length, 10);
  assert.equal(r.items[LANTERN], 4);
  assert.equal(r.free.count, 0);
  assert.equal(r.free.secondsToNext, 12 * 3600);
  assert.equal(open({ free: 2, n: 95 }, 10).r.error, 'InsufficientFunds');
  // A waiting pack costs none.
  ({ r } = open({ free: 2, n: 3 }, 1));
  assert.equal(r.items[LANTERN], 3);
  assert.equal(r.free.count, 1);
});

test('Koban buys everything in the shop, never a normal booster', () => {
  assert.deepEqual(packsForKoban, []);
  const pf = fakePlayFab({ balances: { KB: 1000 } });
  let left = 1000;
  for (const [packId, pack] of Object.entries(titleData.packs).filter(([, p]) => p.shopOnly)) {
    left -= pack.prices.KB;
    assert.equal(pf.call('openPacks', { packId, count: 1, currency: 'KB' }).balances?.KB, left, packId);
  }
  for (const offer of titleData.shop) {
    left -= offer.prices.find((p) => p.currency === 'KB').price;
    assert.equal(pf.call('buyOffer', { id: offer.id, currency: 'KB', count: 1 }).balances?.KB, left, offer.id);
    if (offer.once) assert.equal(pf.call('buyOffer', { id: offer.id, currency: 'ZE', count: 1 }).error, 'AlreadyOwned', 'one, whichever currency');
  }
});

test('shop: lanterns for Zeni, so many a month; for Koban, no limit', () => {
  const LANTERN = 'toki-lantern';
  const pf = fakePlayFab({ balances: { ZE: 1000, KB: 60 } });
  const buy = (id, currency, count = 1) => pf.call('buyOffer', { id, currency, count });
  const r = buy('lantern-1', 'ZE', 4);
  assert.equal(r.success, true);
  assert.deepEqual([r.items[LANTERN], r.balances.ZE, r.shop.bought['lantern-1:ZE']], [4, 1000 - 12, 4]);
  assert.equal(buy('lantern-1', 'ZE', 7).error, 'LimitReached');
  assert.equal(buy('lantern-1', 'ZE', 6).items[LANTERN], 10);
  assert.equal(buy('lantern-1', 'ZE').error, 'LimitReached');
  assert.equal(buy('lantern-30', 'ZE').items[LANTERN], 40, 'each offer has its own limit');
  // Koban: past ten is fine, until it runs out.
  assert.equal(buy('lantern-1', 'KB', 12).items[LANTERN], 52);
  assert.equal(buy('lantern-30', 'KB').balances.KB, 60 - 12 - 25);
  assert.equal(buy('lantern-30', 'KB').error, 'InsufficientFunds');
  assert.equal(pf.call('getCollection').items[LANTERN], 82);
  for (const count of [0, -1, 1000, 'x']) assert.equal(buy('lantern-1', 'KB', count).error, 'BadCount', String(count));
  assert.equal(buy('nope', 'KB').error, 'UnknownOffer');
  assert.equal(buy('lantern-1', 'ZN').error, 'BadCurrency');
  // Opening a pack in between keeps the count; the 1st of the next month starts it over.
  assert.equal(pf.call('openPacks', { packId: 'set1-fire', count: 1, currency: 'free' }).success, true);
  assert.equal(pf.call('getCollection').shop.bought['lantern-1:ZE'], 10);
  const d = new Date(pf.state.now);
  const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
  pf.state.now = next - 1;
  assert.equal(buy('lantern-1', 'ZE').error, 'LimitReached');
  pf.state.now = next;
  assert.deepEqual(pf.call('getCollection').shop, { month: new Date(next).toISOString().slice(0, 7), bought: {} });
  assert.equal(buy('lantern-1', 'ZE').success, true);

  // Koban shared with Yokai Idle is spent there, and given back when the save fails.
  const shared = fakePlayFab({ sharedKoban: { kb: 30 } });
  assert.equal(shared.call('buyOffer', { id: 'lantern-30', currency: 'KB', count: 1 }).balances.KB, 5);
  assert.equal(shared.state.idle.kb, 5);
  const broken = fakePlayFab({ sharedKoban: { kb: 30 }, failSave: true });
  assert.equal(broken.call('buyOffer', { id: 'lantern-30', currency: 'KB', count: 1 }).error, 'BuyFailed');
  assert.equal(broken.state.idle.kb, 30);
});

test('random battles: the first win pays by its mission, every later one pays Zeni', () => {
  const pf = fakePlayFab();
  const stat = 'randomWins-advanced';
  const n = titleData.repeatRewards[stat].ZE;
  assert.ok(n > 0);
  let r = pf.battle('battlesWon', stat);
  assert.deepEqual(r.paid, {});
  assert.equal(pf.call('getCollection').balances.ZE, 0);
  assert.equal(pf.call('claimGift', { id: 'ach:rb-advanced-win' }).items['toki-lantern'], 12);
  r = pf.battle('battlesWon', stat);
  assert.deepEqual([r.stats[stat], r.balances.ZE, r.paid], [2, n, { [stat]: { ZE: n } }]);
  pf.battle('battlesWon', stat);
  const after = pf.call('getCollection');
  assert.deepEqual([after.balances.ZE, after.items['toki-lantern']], [2 * n, 12], 'the rest of the wallet is kept');
  r = pf.battle(...Array(9).fill('randomPoints-advanced'), stat);
  assert.deepEqual([r.paid, r.stats['randomPoints-advanced'], r.stats[stat]], [{}, 3, 3], 'points pay by missions only, 3 a battle; no win without winning');
});

test('a reward can give items', () => {
  const pf = fakePlayFab();
  pf.state.readOnly.inbox = JSON.stringify([{ id: 'm1', title: 'Hi', message: '', reward: { ZE: 3, items: { 'toki-lantern': 4 } }, sentAt: 0 }]);
  const r = pf.call('claimGift', { id: 'mail:m1' });
  assert.equal(r.success, true);
  assert.equal(r.items['toki-lantern'], 4);
  assert.equal(r.balances.ZE, 3);
  assert.equal(pf.call('openPacks', { packId: 'set1-fire', count: 1, currency: 'ZE' }).error, 'BadCurrency', 'Zeni is for the shop');
});

test('bad-luck protection: 10th pack without an epic gets one, then the counter resets', () => {
  // random() = 0 always picks the first (lowest) rarity in each slot, so nothing epic+ drops by luck.
  const pf = fakePlayFab({ balances: { KB: 100 * 12 }, random: () => 0 });
  const best = (p) => Math.max(...p.cards.map((c) => RANK.indexOf(rarityOf[c.cardId])));
  const r = pf.call('openPacks', { packId: 'set1-fire', count: 10, currency: 'KB' });
  r.packs.slice(0, 9).forEach((p, i) => assert.ok(best(p) < RANK.indexOf('epic'), `pack ${i + 1} should miss`));
  assert.ok(best(r.packs[9]) >= RANK.indexOf('epic'), '10th pack must have an epic or better');
  assert.equal(r.pity, 0);
  assert.equal(pf.state.readOnly.pity, '0');
  const r2 = pf.call('openPacks', { packId: 'set1-fire', count: 1, currency: 'KB' });
  assert.equal(r2.pity, 1);
  assert.equal(pf.call('getCollection').pity, 1);
});

test('pull history: newest first, capped', () => {
  const pf = fakePlayFab({ balances: { KB: 100 * 20 } });
  const r = pf.call('openPacks', { packId: 'set1-fire', count: 1, currency: 'KB' });
  const h = pf.call('getCollection').history;
  assert.equal(h.length, 5);
  assert.deepEqual(h.map((e) => e.c), r.packs[0].cards.map((c) => c.cardId).reverse());
  assert.ok(h.every((e) => e.p === 'set1-fire' && typeof e.t === 'number'));
  assert.equal(h.filter((e) => e.n).length, r.packs[0].cards.filter((c) => c.isNew).length);
  pf.call('openPacks', { packId: 'set1-fire', count: 10, currency: 'KB' });
  pf.call('openPacks', { packId: 'set1-fire', count: 1, currency: 'KB' });
  assert.equal(pf.call('getCollection').history.length, titleData.rules.historySize);
});

test('collection milestones: claim once reached, only once', () => {
  const pf = fakePlayFab();
  const setCards = POOL.filter((c) => c.setId === 'set1' && c.rarity !== 'unique');
  const m25 = titleData.milestones.find((m) => m.percent === 25);
  const m50 = titleData.milestones.find((m) => m.percent === 50);
  const need = Math.ceil((setCards.length * 25) / 100);
  pf.setCards(Object.fromEntries(setCards.slice(0, need - 1).map((c) => [c.id, 1])));
  assert.equal(pf.call('claimMilestone', { id: m25.id }).error, 'NotReached');
  pf.setCards({ ...pf.cards(), [setCards[need - 1].id]: 2 });
  const r = pf.call('claimMilestone', { id: m25.id });
  assert.equal(r.success, true);
  assert.deepEqual(r.items, m25.reward.items);
  assert.deepEqual(pf.call('getCollection').items, m25.reward.items, 'saved');
  assert.deepEqual(r.claimed, [m25.id]);
  assert.equal(pf.call('claimMilestone', { id: m25.id }).error, 'AlreadyClaimed');
  assert.equal(pf.call('claimMilestone', { id: m50.id }).error, 'NotReached');
  assert.equal(pf.call('claimMilestone', { id: 'nope' }).error, 'UnknownMilestone');
  assert.deepEqual(pf.call('getCollection').claimed, [m25.id]);
});

test('pack tokens: every pack opened earns the shells the Jomon packs share, free ones included', () => {
  const pf = fakePlayFab({ balances: { KB: 1250 } });
  const per = titleData.exchange.tokensPerPack;
  // Duplicates add to the same points.
  let paid = 0;
  const open = (packId, count, currency) => {
    const r = pf.call('openPacks', { packId, count, currency });
    paid += r.shellsEarned;
    return r;
  };
  assert.equal(open('set1-fire', 10, 'KB').tokens, 10 * per + paid);
  pf.state.readOnly.wallet = JSON.stringify({ ...JSON.parse(pf.state.readOnly.wallet), free: 1 });
  assert.equal(open('set1-fire', 1, 'free').tokens, 11 * per + paid);
  assert.deepEqual(pf.call('getCollection').tokens, { JS: 11 * per + paid });
  // The other Jomon packs add to the same shells.
  open('set1-water', 1, 'KB');
  assert.equal(pf.call('getCollection').tokens.JS, 12 * per + paid);
});

test('an old wallet moves over: Zeni and shells to lanterns, 50 each; each pack\'s points to Jomon Shells', () => {
  const pf = fakePlayFab();
  pf.state.readOnly.wallet = JSON.stringify({ b: { KB: 100, ZN: 320, JS: 700 }, i: { 'toki-lantern': 2 }, free: 0, t: { 'set1-fire': 3, 'set1-water': 4 } });
  for (let i = 0; i < 2; i++) {
    const r = pf.call('getCollection');
    assert.equal(r.items['toki-lantern'], 22, '1,020 / 50 = 20, on top of 2');
    assert.equal(r.balances.ZN, undefined);
    assert.equal(r.balances.ZE, 0, 'the new Zeni starts at 0');
    assert.equal(r.balances.JS, undefined);
    assert.deepEqual(r.tokens, { JS: 7 });
  }
  const o = pf.call('openPacks', { packId: 'set1-wood', count: 1, currency: 'KB' });
  assert.equal(o.tokens, 7 + titleData.exchange.tokensPerPack + o.shellsEarned);
  const r = pf.call('getCollection');
  assert.equal(r.items['toki-lantern'], 22, 'moved once, not twice');
  assert.deepEqual(r.tokens, { JS: o.tokens });
});

test('buy a card with tokens: priced by rarity, any card from the packs sharing them', () => {
  const pf = fakePlayFab({ balances: {} });
  const costs = titleData.exchange.costs;
  const inFire = new Set(titleData.packs['set1-fire'].cards);
  const epic = POOL.find((c) => inFire.has(c.id) && c.rarity === 'epic');
  const common = POOL.find((c) => c.setId === 'set1' && c.rarity === 'common');
  const setTokens = (n) =>
    (pf.state.readOnly.wallet = JSON.stringify({ b: {}, free: FREE.max, t: { JS: n } }));

  setTokens(costs.epic - 1);
  assert.equal(pf.call('buyCard', { packId: 'set1-fire', cardId: epic.id }).error, 'NotEnoughTokens');
  assert.deepEqual(pf.cards(), {}, 'nothing granted');

  setTokens(costs.epic + costs.common);
  const r = pf.call('buyCard', { packId: 'set1-fire', cardId: epic.id });
  assert.equal(r.success, true);
  assert.equal(r.isNew, true);
  assert.equal(r.tokens, costs.common);
  assert.equal(r.owned, 1);
  assert.equal(pf.cards()[epic.id], 1);
  const r2 = pf.call('buyCard', { packId: 'set1-fire', cardId: common.id });
  assert.equal(r2.tokens, 0);
  assert.equal(pf.call('getCollection').tokens.JS, 0);

  setTokens(1000);
  assert.equal(pf.call('buyCard', { packId: 'set1-fire', cardId: epic.id }).isNew, false, 'a second copy is not new');
  assert.equal(pf.cards()[epic.id], 2);
  const notInFire = POOL.find((c) => !inFire.has(c.id) && titleData.packs['set1-water'].cards.includes(c.id));
  assert.equal(pf.call('buyCard', { packId: 'set1-fire', cardId: notInFire.id }).success, true, 'one shop for the whole set');
  assert.equal(pf.call('buyCard', { packId: 'set1-fire', cardId: 'nope' }).error, 'NotInPack');
  assert.equal(pf.call('buyCard', { packId: 'nope', cardId: epic.id }).error, 'UnknownPack');
  // The Jomon packs share their shells: the same ones buy from another of them.
  assert.equal(pf.call('buyCard', { packId: 'set1-water', cardId: titleData.packs['set1-water'].cards[0] }).success, true);
});

test('shared Koban: read, spent and paid on Yokai Idle\'s title, never in the card game wallet', () => {
  const pf = fakePlayFab({ sharedKoban: { kb: 250 } });
  assert.equal(pf.call('getCollection').balances.KB, 250, 'shows the Yokai Idle balance');

  const r = pf.call('openPacks', { packId: 'set1-fire', count: 1, currency: 'KB' });
  assert.equal(r.success, true);
  assert.equal(r.balances.KB, 150);
  assert.equal(pf.state.idle.kb, 150, 'taken from Yokai Idle');
  assert.equal(pf.wallet().KB ?? 0, 0, 'never stored in the card game wallet');

  assert.equal(pf.call('openPacks', { packId: 'set1-fire', count: 10, currency: 'KB' }).error, 'InsufficientFunds');
  assert.equal(pf.state.idle.kb, 150, 'a refused opening takes nothing');

  // Daily login Koban earned in Yokai Idle shows up here.
  pf.state.idle.kb += 1;
  assert.equal(pf.call('getCollection').balances.KB, 151);

  // Free packs never touch Yokai Idle.
  const before = pf.state.idle.calls.length;
  pf.call('openPacks', { packId: 'set1-fire', count: 1, currency: 'free' });
  assert.equal(pf.state.idle.calls.length, before);
});

test('shared Koban: a failed save gives the Koban back; outages charge nothing', () => {
  const pf = fakePlayFab({ sharedKoban: { kb: 100 }, failSave: true });
  assert.equal(pf.call('openPacks', { packId: 'set1-fire', count: 1, currency: 'KB' }).error, 'OpenFailed');
  assert.equal(pf.state.idle.kb, 100, 'refunded on Yokai Idle');
  assert.deepEqual(pf.cards(), {});

  // Yokai Idle unreachable: falls back to this game's wallet (empty for someone whose Koban moved),
  // so nothing is taken from anywhere and the collection still loads.
  const down = fakePlayFab({ sharedKoban: { kb: 100, down: true } });
  assert.equal(down.call('openPacks', { packId: 'set1-fire', count: 1, currency: 'KB' }).error, 'InsufficientFunds');
  assert.equal(down.call('getCollection').balances.KB ?? 0, 0, 'the collection still loads');
  assert.deepEqual(down.cards(), {});
  assert.equal(down.state.idle.kb, 100, 'nothing taken on Yokai Idle');

  // Never played Yokai Idle and no Koban here either: 0. Same whether PlayFab hands back the
  // AccountNotFound body or http.request just throws.
  for (const throws of [false, true]) {
    const fresh = fakePlayFab({ sharedKoban: { exists: false, throws } });
    assert.equal(fresh.call('getCollection').balances.KB ?? 0, 0);
    assert.equal(fresh.call('openPacks', { packId: 'set1-fire', count: 1, currency: 'KB' }).error, 'InsufficientFunds');
  }
  const local = fakePlayFab({ sharedKoban: { exists: false, throws: true }, balances: { KB: 100 } });
  assert.equal(local.call('openPacks', { packId: 'set1-fire', count: 1, currency: 'KB' }).success, true, 'spends its own Koban');
  assert.equal(local.wallet().KB, 0);
});

test('shared Koban: no Yokai Idle account keeps Koban in this game; it moves over once they have one', () => {
  const pf = fakePlayFab({ sharedKoban: { exists: false }, balances: { KB: 300 } });
  assert.equal(pf.call('getCollection').balances.KB, 300, "this game's own Koban");
  const r = pf.call('openPacks', { packId: 'set1-fire', count: 1, currency: 'KB' });
  assert.equal(r.success, true);
  assert.equal(r.balances.KB, 200);
  assert.equal(pf.wallet().KB, 200, 'spent from this wallet');

  // The set reward pays here too.
  const all = POOL.filter((c) => c.setId === 'set1' && c.rarity !== 'unique');
  pf.setCards(Object.fromEntries(all.map((c) => [c.id, 1])));
  const m100 = kobanReward;
  assert.equal(pf.call('claimMilestone', { id: m100.id }).balances.KB, 200 + m100.reward.KB);
  assert.equal(pf.wallet().KB, 200 + m100.reward.KB);

  // They start playing Yokai Idle (which has its own daily Koban): everything moves there, once.
  pf.state.idle.exists = true;
  pf.state.idle.kb = 3;
  const total = 3 + 200 + m100.reward.KB;
  assert.equal(pf.call('getCollection').balances.KB, total);
  assert.equal(pf.state.idle.kb, total);
  assert.equal(pf.wallet().KB, 0, 'nothing left behind here');
  assert.equal(pf.call('getCollection').balances.KB, total, 'not moved twice');
  assert.equal(pf.state.idle.kb, total);

  // And it's spent there from now on.
  pf.call('openPacks', { packId: 'set1-fire', count: 1, currency: 'KB' });
  assert.equal(pf.state.idle.kb, total - 100);
  assert.equal(pf.wallet().KB, 0);
});

test('shared Koban: Koban saved here moves over when they pay, and stays put if the move fails', () => {
  const pf = fakePlayFab({ sharedKoban: { kb: 20 }, balances: { KB: 90 } });
  // 20 on Yokai Idle + 90 here = enough for a 100 Koban pack once moved.
  const r = pf.call('openPacks', { packId: 'set1-fire', count: 1, currency: 'KB' });
  assert.equal(r.success, true);
  assert.equal(pf.state.idle.kb, 10);
  assert.equal(pf.wallet().KB, 0);

  const down = fakePlayFab({ sharedKoban: { kb: 20, down: true }, balances: { KB: 90 } });
  assert.equal(down.call('getCollection').balances.KB, 90, "shows this game's Koban while Yokai Idle is unreachable");
  assert.equal(down.wallet().KB, 90, 'nothing lost');

  // The move itself fails halfway (Yokai Idle read works, the add doesn't): Koban stays here.
  const half = fakePlayFab({ sharedKoban: { kb: 20 }, balances: { KB: 90 } });
  const realAdd = half.state.idle;
  let reads = 0;
  half.state.idle = new Proxy(realAdd, {});
  const origDown = Object.getOwnPropertyDescriptor(realAdd, 'down');
  Object.defineProperty(realAdd, 'down', { get: () => reads++ > 0, configurable: true }); // first call (read) ok, then down
  assert.equal(half.call('getCollection').success, true);
  Object.defineProperty(realAdd, 'down', origDown);
  assert.equal(half.wallet().KB, 90, 'put back when the move fails');
  assert.equal(realAdd.kb, 20);
});

test('shared Koban: the 100% reward pays on Yokai Idle; dev tools never mint it', () => {
  const pf = fakePlayFab({ sharedKoban: { kb: 7 }, devTools: true });
  const all = POOL.filter((c) => c.setId === 'set1' && c.rarity !== 'unique');
  pf.setCards(Object.fromEntries(all.map((c) => [c.id, 1])));
  const m100 = kobanReward;
  const r = pf.call('claimMilestone', { id: m100.id });
  assert.equal(r.success, true);
  assert.equal(pf.state.idle.kb, 7 + m100.reward.KB);
  assert.equal(r.balances.KB, 7 + m100.reward.KB);
  assert.equal(pf.wallet().KB ?? 0, 0);
  assert.equal(pf.call('claimMilestone', { id: m100.id }).error, 'AlreadyClaimed');
  assert.equal(pf.call('devGrantCurrency', { currency: 'KB', amount: 500 }).error, 'KobanShared');
  assert.equal(pf.state.idle.kb, 7 + m100.reward.KB);

  // If Yokai Idle can't be reached, the reward waits in this game's wallet and moves over later.
  const down = fakePlayFab({ sharedKoban: { kb: 4, down: true } });
  down.setCards(Object.fromEntries(all.map((c) => [c.id, 1])));
  assert.equal(down.call('claimMilestone', { id: m100.id }).success, true);
  assert.equal(down.wallet().KB, m100.reward.KB, 'kept here meanwhile');
  down.state.idle.down = false;
  assert.equal(down.call('getCollection').balances.KB, 4 + m100.reward.KB, 'moved to Yokai Idle once it is back');
  assert.equal(down.wallet().KB, 0);
  assert.equal(down.state.idle.kb, 4 + m100.reward.KB);
});

test('gifts: for everyone, sent to one player, and achievements; each claimed once', () => {
  const pf = fakePlayFab({ balances: { KB: 1000 } });
  const welcome = titleData.gifts.find((g) => g.id === 'welcome');
  assert.ok(welcome, 'welcome gift in title data');

  // For everyone.
  const r = pf.call('claimGift', { id: 'dev:welcome' });
  assert.equal(r.success, true);
  assert.equal(r.free.gift, welcome.reward.packs ?? 0);
  assert.equal(pf.call('claimGift', { id: 'dev:welcome' }).error, 'AlreadyClaimed');
  assert.deepEqual(pf.call('getCollection').giftsClaimed, ['dev:welcome']);

  // Sent to this player (as scripts/playfab-gift.mjs writes it).
  pf.state.readOnly.inbox = JSON.stringify([{ id: 'sorry-1', title: 'Sorry!', message: 'Server hiccup', reward: { JS: 250, pts: { 'set1-fire': 5 } }, sentAt: 1 }]);
  assert.equal(pf.call('getCollection').inbox.length, 1);
  const m = pf.call('claimGift', { id: 'mail:sorry-1' });
  assert.equal(m.items['toki-lantern'], 5, 'an old gift of 250 shells pays lanterns');
  assert.equal(m.tokens.JS, 5);
  assert.equal(pf.call('claimGift', { id: 'mail:sorry-1' }).error, 'AlreadyClaimed');
  assert.equal(pf.call('claimGift', { id: 'mail:nope' }).error, 'UnknownGift');

  // Achievements: only once the goal is reached.
  const ach = titleData.achievements.find((a) => a.kind === 'packsOpened' && a.target === 10);
  assert.equal(pf.call('claimGift', { id: `ach:${ach.id}` }).error, 'NotReached');
  pf.call('openPacks', { packId: 'set1-fire', count: 10, currency: 'KB' });
  const a = pf.call('claimGift', { id: `ach:${ach.id}` });
  assert.equal(a.success, true);
  assert.equal(a.free.gift, (welcome.reward.packs ?? 0) + (ach.reward.packs ?? 0));
  assert.equal(pf.call('claimGift', { id: 'bogus' }).error, 'UnknownGift');
});

test('missions that count stats: only known stats, one per call, claimed once reached', () => {
  const pf = fakePlayFab();
  const ach = titleData.achievements.find((a) => a.kind === 'battlesWon' && a.target > 1);
  assert.ok(ach, 'a stat mission with a target above 1 in title data');
  assert.deepEqual(pf.battle('packsOpened', 'nope', 'hasOwnProperty').stats, { battlesPlayed: 1 });
  assert.deepEqual(pf.call('addStats', { stats: ['battlesWon'] }).stats, { battlesPlayed: 1 }, 'no win without a battle');
  for (let i = 0; i < 3; i++) assert.equal(pf.call('addStats', { stats: ['decksReady', 'tutorialDone'] }).stats.tutorialDone, 1, 'one-offs count once');
  assert.equal(pf.call('claimGift', { id: `ach:${ach.id}` }).error, 'NotReached');
  let r;
  for (let i = 0; i < ach.target; i++) r = pf.battle(ach.kind, ach.kind, 'battlesDrawn');
  assert.equal(r.stats[ach.kind], ach.target, 'one per battle, whatever the client asks');
  assert.equal(r.stats.battlesDrawn, undefined, 'won, so not drawn');
  assert.equal(pf.call('getCollection').stats[ach.kind], ach.target);
  assert.equal(pf.call('claimGift', { id: `ach:${ach.id}` }).success, true);
  assert.equal(pf.call('claimGift', { id: `ach:${ach.id}` }).error, 'AlreadyClaimed');
});

test('player levels: XP from wins and draws, one gift per level, each claimed once', () => {
  const pf = fakePlayFab();
  const { xp, first, step, next = first + step, reward } = titleData.playerLevels;
  assert.equal(pf.call('claimGift', { id: 'lvl:2' }).error, 'NotReached');
  for (const id of ['lvl:1', 'lvl:0', 'lvl:2x', 'lvl:']) assert.equal(pf.call('claimGift', { id }).error, 'UnknownGift', id);
  assert.equal(pf.battle('battlesDrawn').stats.battlesDrawn, 1, 'draws are counted');
  const setXp = (n) => (pf.state.readOnly.stats = JSON.stringify({ battlesWon: n / xp.battlesWon }));
  setXp(first - xp.battlesWon);
  assert.equal(pf.call('claimGift', { id: 'lvl:2' }).error, 'NotReached');
  setXp(first);
  assert.equal(pf.call('claimGift', { id: 'lvl:2' }).free.gift, reward.packs);
  assert.equal(pf.call('claimGift', { id: 'lvl:2' }).error, 'AlreadyClaimed');
  // Level 3 costs `next` more.
  setXp(first + next - xp.battlesWon);
  assert.equal(pf.call('claimGift', { id: 'lvl:3' }).error, 'NotReached');
  setXp(first + next);
  assert.equal(pf.call('claimGift', { id: 'lvl:3' }).free.gift, reward.packs * 2);
});

test('player levels: cards on top of the pack, and for levels claimed before they gave that card', () => {
  const pf = fakePlayFab();
  const { xp, first, step, next = first + step, cardsAt } = titleData.playerLevels;
  const ids = new Set(POOL.map((c) => c.id));
  const copies = {};
  for (const list of Object.values(cardsAt)) for (const id of list) {
    assert.ok(ids.has(id), `${id} is a card`);
    // Only the shop's Level-up pack sells them; no normal pack drops them.
    for (const [packId, p] of Object.entries(titleData.packs)) if (!p.shopOnly) assert.ok(!p.cards.includes(id), `${id} isn't in ${packId}`);
    copies[id] = (copies[id] ?? 0) + 1;
  }
  assert.ok(Object.values(copies).every((n) => n === 2), 'two copies of each in all');
  pf.state.readOnly.stats = JSON.stringify({ battlesWon: (first + next) / xp.battlesWon });
  const got = Object.fromEntries(cardsAt[2].map((id) => [id, 1]));
  const r = pf.call('claimGift', { id: 'lvl:2' });
  assert.deepEqual(r.cards, got);
  assert.deepEqual(pf.cards(), got);
  const card = (n) => `lvlc:${n}:${cardsAt[n][0]}`;
  assert.equal(pf.call('claimGift', { id: card(2) }).error, 'AlreadyClaimed');
  assert.equal(pf.call('claimGift', { id: card(3) }).error, 'UnknownGift', 'level 3 itself comes first');
  // Level 3 was claimed when it gave another card ("lvlc:3" is how that was saved before).
  pf.state.readOnly.giftsClaimed = JSON.stringify(['lvl:3', 'lvlc:3', 'lvlc:3:rice-bowl']);
  assert.equal(pf.call('claimGift', { id: 'lvlc:3:gold-needle' }).error, 'UnknownGift', "not that level's card");
  const late = pf.call('claimGift', { id: card(3) });
  assert.equal(late.free.gift, r.free.gift, 'no second pack');
  assert.deepEqual(late.cards, Object.fromEntries(cardsAt[3].map((id) => [id, 1])));
  assert.equal(pf.call('claimGift', { id: card(3) }).error, 'AlreadyClaimed');
  assert.equal(pf.call('claimGift', { id: card(4) }).error, 'NotReached');
});

test('gift packs: opened with "gift", never touching the 12-hour free packs', () => {
  const pf = fakePlayFab();
  pf.state.readOnly.wallet = JSON.stringify({ b: {}, free: 2, gift: 1, giftOf: { 'set1-water': 1 }, t: {} });
  // A gift of a specific pack opens that pack first.
  let r = pf.call('openPacks', { packId: 'set1-water', count: 1, currency: 'gift' });
  assert.equal(r.success, true);
  assert.deepEqual(r.free.giftOf, {});
  assert.equal(r.free.gift, 1);
  assert.equal(r.free.count, 2, 'free packs untouched');
  // An any-pack gift opens whichever pack they pick.
  r = pf.call('openPacks', { packId: 'set1-fire', count: 1, currency: 'gift' });
  assert.equal(r.free.gift, 0);
  assert.equal(r.free.count, 2, 'free packs untouched');
  assert.equal(r.free.secondsToNext, undefined, 'timer not started');
  assert.equal(pf.call('openPacks', { packId: 'set1-fire', count: 1, currency: 'gift' }).error, 'NoGiftPack');
  assert.equal(pf.call('openPacks', { packId: 'set1-fire', count: 10, currency: 'gift' }).error, 'BadCount');
  // And "free" never uses gift packs.
  pf.state.readOnly.wallet = JSON.stringify({ b: {}, free: 0, gift: 3, t: {} });
  assert.equal(pf.call('openPacks', { packId: 'set1-fire', count: 1, currency: 'free' }).error, 'NoFreePack');
});

test('gift rewards can be packs of one pack', () => {
  const pf = fakePlayFab();
  pf.state.readOnly.inbox = JSON.stringify([{ id: 'np', title: 'Night Parade!', reward: { packsOf: { 'set1-water': 2 } }, sentAt: 1 }]);
  const r = pf.call('claimGift', { id: 'mail:np' });
  assert.deepEqual(r.free.giftOf, { 'set1-water': 2 });
});

test('gifts for everyone respect their dates', () => {
  const pf = fakePlayFab();
  titleData.gifts.push({ id: 'later', title: 'Later', reward: { JS: 1 }, from: '2027-01-01T00:00:00Z' }, { id: 'over', title: 'Over', reward: { JS: 1 }, until: '2025-01-01T00:00:00Z' });
  try {
    assert.equal(pf.call('claimGift', { id: 'dev:later' }).error, 'UnknownGift');
    assert.equal(pf.call('claimGift', { id: 'dev:over' }).error, 'UnknownGift');
    pf.state.now = Date.UTC(2027, 1, 1);
    assert.equal(pf.call('claimGift', { id: 'dev:later' }).success, true);
  } finally {
    titleData.gifts.splice(-2);
  }
});

test('player data stays well under PlayFab size limits after a full collection and history', () => {
  const pf = fakePlayFab({ balances: { KB: 100 * 400 } });
  for (let i = 0; i < 40; i++) pf.call('openPacks', { packId: 'set1-fire', count: 10, currency: 'KB' });
  // Every mission and challenge done, 500 wins, and every level claimed.
  const stats = { battlesWon: 500 };
  for (const a of titleData.achievements) stats[a.kind] = Math.max(stats[a.kind] ?? 0, a.target);
  const save = fakePlayFab();
  save.call('importGuest', { cards: Object.fromEntries(POOL.map((c) => [c.id, 20])), packsOpened: 2000, stats });
  for (const [k, v] of [...Object.entries(pf.state.readOnly), ...Object.entries(save.state.readOnly)]) assert.ok(v.length < (k === 'giftsClaimed' ? 12000 : 10000), `${k} is ${v.length} bytes`);
});

test('title data: small keys, and only the sets that are open', () => {
  for (const [k, n] of sizes(titleData)) assert.ok(n < 20000, `${k} is ${n} bytes`);
  assert.ok(titleData.battles.challenges.length > 0);
  assert.equal(titleData.achievements.filter((a) => a.kind.startsWith('challenge-')).length, titleData.battles.challenges.length);
  for (const p of Object.values(titleData.packs)) for (const id of p.cards) assert.ok(rarityOf[id], `${id} is in the card pool`);
});

test('player levels: past packEvery.after, a pack only every few levels; "between" on the others', () => {
  const pf = fakePlayFab();
  const { xp, first, step, next = first + step, reward, packEvery } = titleData.playerLevels;
  assert.ok(packEvery, 'Yokai spaces its level packs out');
  // XP to reach level n (step 0 or not).
  const xpFor = (n) => {
    let total = 0;
    for (let l = 2; l <= n; l++) total += l === 2 ? first : next + step * (l - 3);
    return total;
  };
  const last = packEvery.after + packEvery.every * 2;
  pf.state.readOnly.stats = JSON.stringify({ battlesWon: Math.ceil(xpFor(last) / xp.battlesWon) });
  let packs = 0;
  for (let n = 2; n <= last; n++) {
    const r = pf.call('claimGift', { id: `lvl:${n}` });
    assert.equal(r.success, true, `level ${n}`);
    const paysPack = n <= packEvery.after || (n - packEvery.after) % packEvery.every === 0;
    if (paysPack) packs += reward.packs;
    else packs += packEvery.between.packs ?? 0;
    assert.equal(r.free.gift, packs, `level ${n}: ${paysPack ? 'a pack' : 'between'}`);
  }
  const between = packEvery.between;
  const skipped = packEvery.every - 1;
  assert.equal(JSON.parse(pf.state.readOnly.wallet).b.ZE, (between.ZE ?? 0) * skipped * 2, 'Zeni from the levels in between');
});

test('collection goals: a group goal counts only its own cards', () => {
  const pf = fakePlayFab();
  const goals = titleData.milestones.filter((m) => m.cards);
  assert.ok(goals.length >= 13, 'ten elements and three kinds');
  const ids = new Set(POOL.map((c) => c.id));
  for (const g of goals) for (const id of g.cards) assert.ok(ids.has(id), `${g.id}: ${id} is in the pool`);
  const fire = goals.find((g) => g.id === 'set1-fire');
  pf.setCards(Object.fromEntries(fire.cards.slice(1).map((id) => [id, 1])));
  assert.equal(pf.call('claimMilestone', { id: fire.id }).error, 'NotReached');
  pf.setCards({ ...pf.cards(), [fire.cards[0]]: 1 });
  const r = pf.call('claimMilestone', { id: fire.id });
  assert.equal(r.success, true);
  assert.equal(JSON.parse(pf.state.readOnly.wallet).gift, fire.reward.packs);
  assert.equal(pf.call('claimMilestone', { id: fire.id }).error, 'AlreadyClaimed');
  assert.equal(pf.call('claimMilestone', { id: 'set1-water' }).error, 'NotReached', 'another element');
});

test('cosmetics: bought once, never while owned', () => {
  const pf = fakePlayFab({ balances: { ZE: 500 } });
  const offer = titleData.shop.find((o) => o.once);
  assert.ok(offer, 'a once-only offer');
  const price = offer.prices[0];
  assert.equal(pf.call('buyOffer', { id: offer.id, currency: price.currency, count: 2 }).error, 'BadCount');
  const r = pf.call('buyOffer', { id: offer.id, currency: price.currency, count: 1 });
  assert.equal(r.success, true);
  assert.equal(r.items[offer.id], 1);
  assert.equal(r.balances.ZE, 500 - price.price);
  assert.equal(pf.call('buyOffer', { id: offer.id, currency: price.currency, count: 1 }).error, 'AlreadyOwned');
});

test('battle reports: element wins and win streaks, only with a win', () => {
  const pf = fakePlayFab();
  let r = pf.battle('wonWith-Fire', 'randomPoints-expert', 'streak3-expert');
  assert.deepEqual([r.stats['wonWith-Fire'], r.stats['streak3-expert']], [undefined, undefined], 'lost');
  r = pf.battle('battlesWon', 'wonWith-Fire', 'wonWith-Water', 'wonWith-Wood', 'wonWith-Ice', 'randomWins-expert', 'streak3-expert', 'streak5-beginner');
  assert.deepEqual([r.stats['wonWith-Fire'], r.stats['wonWith-Wood'], r.stats['wonWith-Ice']], [1, 1, undefined], 'three elements at most');
  assert.equal(r.stats['streak3-expert'], 1);
  assert.equal(r.stats['streak5-beginner'], undefined, "another level's streak");
  r = pf.battle('battlesWon', 'streak5-expert');
  assert.equal(r.stats['streak5-expert'], undefined, 'only in a random battle');
  r = pf.battle('battlesWon', 'randomWins-expert', 'streak5-expert');
  assert.equal(r.stats['streak5-expert'], 1);
  r = pf.battle('battlesWon', 'randomWins-expert', 'streak5-expert');
  assert.deepEqual(r.paid['streak5-expert'], titleData.repeatRewards['streak5-expert'], 'Zeni each time after the first');
  const ach = titleData.achievements.find((a) => a.kind === 'streak3-expert');
  assert.equal(pf.call('claimGift', { id: `ach:${ach.id}` }).success, true);
});

test('the Level-up pack: sold in the shop, drops only level and promo cards, no points or bad-luck count', () => {
  const pack = titleData.packs['level-up'];
  assert.ok(pack?.shopOnly, 'a shop pack');
  const levelCards = new Set(Object.values(titleData.playerLevels.cardsAt).flat());
  assert.deepEqual(new Set(pack.cards), levelCards, 'exactly the cards levels give');
  const pf = fakePlayFab({ balances: { ZE: 100 } });
  assert.equal(pf.call('openPacks', { packId: 'level-up', count: 1, currency: 'free' }).success, false, 'never a free pack');
  for (let i = 0; i < 3; i++) {
    const r = pf.call('openPacks', { packId: 'level-up', count: 1, currency: 'ZE' });
    assert.equal(r.success, true);
    for (const c of r.packs[0].cards) assert.ok(levelCards.has(c.cardId), `${c.cardId} is a level card`);
  }
  assert.equal(pf.call('openPacks', { packId: 'level-up', count: 1, currency: 'ZE' }).error, 'InsufficientFunds');
  const col = pf.call('getCollection');
  assert.deepEqual([col.balances.ZE ?? 0, col.pity, col.tokens['level-up'] ?? 0, col.tokens.JS ?? 0], [100 - 90, 0, 0, 0]);
});

test('battle reports: not too soon, so many a day, challenges in order and once', () => {
  const pf = fakePlayFab();
  const { perDay, minSeconds, challenges } = titleData.battles;
  assert.equal(pf.battle('battlesWon').counted, true);
  pf.state.now += (minSeconds - 1) * 1000;
  let r = pf.call('addStats', { stats: ['battlesPlayed', 'battlesWon'] });
  assert.deepEqual([r.counted, r.stats.battlesWon], [false, 1]);
  const ch = (i) => `challenge-${challenges[i]}`;
  assert.equal(pf.battle('battlesWon', ch(1)).stats[ch(1)], undefined, 'the one before comes first');
  assert.equal(pf.battle(ch(0)).stats[ch(0)], undefined, 'lost');
  assert.equal(pf.battle('battlesWon', 'challengesReplayed').stats.challengesReplayed, undefined, 'none beaten yet');
  assert.equal(pf.battle('battlesWon', ch(0)).stats[ch(0)], 1);
  r = pf.battle('battlesWon', ch(0), ch(1));
  assert.deepEqual([r.stats[ch(0)], r.stats[ch(1)]], [1, undefined], 'once, and one a battle');
  assert.equal(pf.battle('battlesWon', 'challengesReplayed').stats.challengesReplayed, 1);
  assert.equal(pf.battle('battlesWon', 'challenge-c2-01').stats['challenge-c2-01'], undefined, "a set that isn't open");
  while (pf.battle('battlesWon').counted);
  assert.equal(JSON.parse(pf.state.readOnly.battle).n, perDay);
  assert.equal(pf.battle('battlesWon', ch(1)).stats[ch(1)], 1, 'a new challenge counts past the limit');
  pf.state.now += 24 * HOUR;
  assert.equal(pf.battle('battlesWon').counted, true, 'a new day');
});

test('challenge tasks: only in a win, after the challenge is beaten, one challenge, each once and paid once', () => {
  const pf = fakePlayFab();
  const { minSeconds, challenges } = titleData.battles;
  const report = (...stats) => {
    pf.state.now += minSeconds * 1000;
    return pf.call('addStats', { stats: ['battlesPlayed', ...stats] });
  };
  const [a, b] = challenges;
  const task = (id, t) => `chTask-${id}-${t}`;
  assert.ok(!titleData.achievements.some((m) => m.kind.startsWith('chTask-')), 'the server makes task missions; title data does not list them');
  assert.deepEqual(titleData.battles.taskReward, { ZE: 3 });
  assert.equal(report(task(a, 'weak')).stats[task(a, 'weak')], undefined, 'not beaten, no win');
  assert.equal(report('battlesWon', 'challengesReplayed', task(a, 'weak')).stats[task(a, 'weak')], undefined, 'not beaten yet');
  assert.equal(report(`challenge-${a}`, task(a, 'weak')).stats[task(a, 'weak')], undefined, 'lost');
  let r = report('battlesWon', `challenge-${a}`, task(a, 'weak'), task(a, 'nope'));
  assert.deepEqual([r.stats[`challenge-${a}`], r.stats[task(a, 'weak')], r.stats[task(a, 'nope')]], [1, 1, undefined], 'with the first win; unknown tasks dropped');
  r = report('battlesWon', 'challengesReplayed', task(a, 'weak'), task(a, 'clean'), task(b, 'clean'));
  assert.deepEqual([r.stats[task(a, 'weak')], r.stats[task(a, 'clean')], r.stats[task(b, 'clean')]], [1, 1, undefined], 'once each, and one challenge a battle');
  assert.equal(report('battlesWon', `challenge-${b}`, task(b, 'clean')).stats[task(b, 'clean')], 1, 'the next challenge');
  assert.equal(report('battlesWon', task(a, 'noRealm')).stats[task(a, 'noRealm')], undefined, 'not a challenge battle');
  const ze = pf.call('getCollection').balances.ZE;
  assert.equal(pf.call('claimGift', { id: `ach:cht-${a}-weak` }).success, true);
  assert.equal(pf.call('getCollection').balances.ZE, ze + 3);
  assert.equal(pf.call('claimGift', { id: `ach:cht-${a}-weak` }).error, 'AlreadyClaimed');
  assert.equal(pf.call('claimGift', { id: `ach:cht-${a}-setCards` }).error, 'NotReached');
});

test('a guest moves in once: cards and record, never money, and nothing left to claim', () => {
  const guest = {
    cards: { ...Object.fromEntries(POOL.map((c) => [c.id, 99999])), 'not-a-card': 5, 'warm-broth': -3 },
    packsOpened: 120,
    stats: { battlesWon: 40, tutorialDone: 9, nope: 4, 'challenge-a1-01': 7, battlesPlayed: 'x' },
    balances: { ZE: 1e6, KB: 1e6 }, items: { 'toki-lantern': 1e6 }, tokens: { JS: 1e6 }, giftPacks: 1e6,
  };
  const pf = fakePlayFab();
  assert.equal(pf.call('importGuest', guest).success, true);
  const r = pf.call('getCollection');
  assert.equal(r.owned['not-a-card'], undefined);
  assert.equal(r.owned['warm-broth'], undefined);
  assert.ok(Object.values(r.owned).every((n) => n === 20));
  assert.ok(Object.keys(r.owned).every((id) => rarityOf[id] !== 'unique'));
  assert.deepEqual(r.stats, { battlesWon: 40, tutorialDone: 1, 'challenge-a1-01': 1 });
  assert.deepEqual([r.packsOpened, r.balances.ZE, r.balances.KB, r.items, r.tokens, r.free.gift, r.free.count], [120, 0, 0, {}, {}, 0, FREE.initial]);
  for (const a of titleData.achievements) assert.ok(['AlreadyClaimed', 'NotReached'].includes(pf.call('claimGift', { id: `ach:${a.id}` }).error), a.id);
  for (let n = 2; n < 60; n++) assert.ok(['AlreadyClaimed', 'NotReached'].includes(pf.call('claimGift', { id: `lvl:${n}` }).error), `level ${n}`);
  for (const m of titleData.milestones) assert.equal(pf.call('claimMilestone', { id: m.id }).error, 'AlreadyClaimed');
  assert.equal(pf.call('importGuest', guest).error, 'AlreadyImported');
  const played = fakePlayFab();
  played.call('openPacks', { packId: 'set1-fire', count: 1, currency: 'free' });
  assert.equal(played.call('importGuest', guest).error, 'AlreadyPlayed');
  assert.equal(fakePlayFab().call('importGuest', null).success, true);
});

test('odds over many packs look sane (three commons, then two better)', () => {
  const pf = fakePlayFab({ balances: { KB: 100 * 200 } });
  const counts = {};
  for (let i = 0; i < 20; i++) {
    const r = pf.call('openPacks', { packId: 'set1-fire', count: 10, currency: 'KB' });
    for (const p of r.packs) {
      assert.deepEqual(p.cards.map((c) => rarityOf[c.cardId] === 'common'), [true, true, true, false, false], 'three commons, then two better');
      for (const c of p.cards) counts[rarityOf[c.cardId]] = (counts[rarityOf[c.cardId]] ?? 0) + 1;
    }
  }
  console.log(`      200 packs: ${RANK.filter((r) => counts[r]).map((r) => `${r} ${counts[r]}`).join(', ')}`);
});

console.log(`${passed} passed${failures.length ? `, ${failures.length} failed:\n  ${failures.join('\n  ')}` : ''}`);
if (failures.length) process.exitCode = 1;
