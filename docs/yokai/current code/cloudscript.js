// Yokai Cards — PlayFab classic CloudScript (title 139BC9).
//
// This is the one copy: edit it here, run `npm run playfab:test`, then publish it with `npm run playfab:deploy`,
// or paste the whole file into Game Manager (Automation > CloudScript, the revisions page; save it as a new revision and
// deploy that). Pasting sends only this script: card, pack, shop and mission data go with
// `npm run playfab:deploy -- --only=titledata`. Don't edit the dashboard copy: the next publish replaces it.
// Written in plain ES5 style to match what classic CloudScript runs reliably.
//
// PlayFab's legacy economy (catalog, inventory, virtual currencies) is disabled for this title, so
// the player's cards and wallet live in their read-only player data instead. Only this script can
// write read-only data, so the client still can't give itself anything.
//
// Data it relies on (all generated from src/data by `npm run playfab:build`):
//   Title data "cardPool"   { sets: { setId: { rarity: [cardId] } } }  every card of the open sets
//   Title data "packs"      { [packId]: { setId, moreSets?, slots, prices } }  odds and prices per pack (moreSets: other sets it drops cards of)
//   Title data "currencies" { [code]: { initial } }                KB (Koban, paid), ZE (Zeni, spent in the shop)
//   Title data "freePacks"  { everyHours, max, initial }            free pack timer
//   Title data "items"      { [itemId]: { freePackHours? } }        inventory items (not cards): freePackHours =
//                hours each one takes off the free-pack countdown (Toki Lantern)
//   Title data "exchange"   { tokensPerPack, costs: { rarity: n } } pack points (pts) and card prices
//   Title data "points"     { packId: code }                       packs that share points (JS, Jomon Shells)
//   Title data "gifts"      [{ id, title, message, reward, from?, until? }]  gifts for every player
//   Title data "achievements" [{ id, title, description, kind, target, reward, beginner? }]  missions:
//                kind "packsOpened", or a stat the client counts with addStats (e.g. "battlesWon")
//   Title data "playerLevels" { xp: { stat: n }, first, next?, step, reward, packEvery?: { after, every, between }, cardsAt?: { level: [cardId] } }  player levels (cardsAt: cards on top of reward, a copy of each;
//                packEvery: past level `after`, `reward` only every `every` levels and `between` on the others); same as playerLevel and levelBaseReward in src/engine/data/economy.ts
//   A reward is { KB?, packs? (gift packs, any pack), packsOf?: { packId: n } (gift packs of one
//   pack), pts?: { packId: n }, items?: { itemId: n } }. Gift packs are opened right away with currency "gift" (never the
//   12-hour free packs, so the timer and saved free packs are untouched).
//   Title data "duplicateShells" { rarity: n }                      the pack's points per duplicate pull
//   Title data "repeatRewards" { stat: reward }                     paid each time addStats counts it after the first
//   Title data "battles"    { minSeconds, perDay, pointsToWin, challenges: [id], taskReward? }  what a battle report may be worth (addStats);
//                each challenge's tasks are missions made here from challenges and taskReward (taskMissions), not listed in "achievements"
//   Title data "shop"       [{ id, reward, prices: [{ currency, price, perMonth? }], once? }]  the shop: perMonth = most
//                that can be bought with that currency in a calendar month (UTC); unset = no limit; once = a cosmetic,
//                bought one at a time and never while the player has one of its items
//   Title data "rules"      { pity: { packs, minRarity }, historySize }  bad-luck protection, history length
//   Title data "milestones" [{ id, setId, percent, reward, cards? }]  collection rewards; cards: a group goal's cards (every Fire
//                card of the set, every Supply…), counted in place of the whole set's
//
// Title internal data (never visible to clients):
//   sharedKoban  { titleId, secretKey }  Koban (KB) is shared with Yokai Idle. For players who also
//                have a Yokai Idle account, the balance lives in that title's PlayFab virtual currency
//                and this script reads/spends it there (titles in the studio share the master PlayFab
//                ID); Koban saved here earlier moves there automatically. Players without a Yokai Idle
//                account keep Koban in this game's wallet. Unset = always kept here.
//   devToolsEnabled  "true" enables devGrantCurrency
//
// Player read-only data (only this script writes it):
//   cards        { cardId: copies owned }
//   wallet       { b: { KB }, free: n, freeAt?: ms, gift: n, giftOf: { packId: n }, t: { points code or packId: n }, i: { itemId: n } }
//                balances, free packs waiting, when the current free-pack countdown started (absent while full),
//                gift packs to open (any pack / of one pack), each pack's points, and inventory items
//   inbox        [{ id, title, message, reward, sentAt }]  gifts sent to this player by the dev
//                (written by scripts/playfab-gift.mjs, never by this script)
//   giftsClaimed claimed gift ids: "dev:<id>", "mail:<id>", "ach:<id>", "lvl:<n>", "lvlc:<n>:<cardId>" (a level's card)
//   packsOpened  number of packs opened
//   pity         packs in a row without an Epic or better
//   history      last pulled cards, newest first: [{ t: ms, p: packId, c: cardId, n?: 1 }]
//   milestones   claimed milestone ids
//   stats        { stat: count } things the player did, for missions (addStat). Battles against the
//                NPC run on the client, so these are the client's word: keep their rewards small.
//
// Each handler reads what it needs, works everything out, and saves it in one
// UpdateUserReadOnlyData call, so an opening is charged, granted and recorded together or not at all.
//
// Rules: the client never decides what it gets. It asks to open packs; this script charges the
// price, rolls the cards, adds them to the collection, and returns the result for the client to
// animate. The same rolling rules run locally in src/services/roll.ts (Dev mode).

var RARITY_ORDER = ["common", "normal", "rare", "epic", "legendary", "mythic", "unique"];
var ALLOWED_COUNTS = [1, 10];
var ZENI = "ZE";
// An inventory item (wallet.i).
var LANTERN = "toki-lantern";
// Money the game no longer has (the first Zeni, and Jomon Shells from before they were points): old wallets and
// old rewards get a lantern for every RETIRED_PER. Same as retiredCurrencies in src/games/yokai/economy.json.
// Don't reuse these codes as balances while this is here.
var RETIRED = ["ZN", "JS"];
var RETIRED_PER = 50;
// Pack id -> the points currency it shares with other packs (title data "points"), read along with any
// title data. A pack that isn't listed has its own points, under its id.
var POINTS_OF = {};
var HOUR_MS = 60 * 60 * 1000;
var FREE = "free";
var TIMER = "timer"; // waiting free packs, and timer items (Toki Lanterns) for the rest
var GIFT = "gift";
var DEFAULT_RULES = { pity: { packs: 10, minRarity: "epic" }, historySize: 50 };
var PLAYER_KEYS = ["cards", "wallet", "packsOpened", "pity", "history", "milestones", "inbox", "giftsClaimed", "stats", "battle"];

// Play tests: a save stored under a lower version is wiped the next time the player calls in
// (cards, wallet, everything above, and the client's "decks", "favourites" and "wishlist"). Keep equal to saveVersion in
// src/games/yokai/meta.json (npm run playfab:test checks).
var SAVE_VERSION = 2;

// ------------------------------------------------------------------ helpers

function fail(code, message) {
    return { success: false, error: code, message: message };
}

function readTitleJson(keys) {
    var data = server.GetTitleData({ Keys: keys.concat(["points"]) }).Data || {};
    POINTS_OF = data.points ? JSON.parse(data.points) : {};
    var out = {};
    for (var i = 0; i < keys.length; i++) {
        out[keys[i]] = data[keys[i]] ? JSON.parse(data[keys[i]]) : null;
    }
    if (out.cardPool && out.cardPool.sets) out.cardPool = { cards: poolCards(out.cardPool.sets) };
    return out;
}

/** Title data "cardPool" { sets: { setId: { rarity: [cardId] } } } as a list of { id, rarity, setId }. */
function poolCards(sets) {
    var cards = [];
    Object.keys(sets).forEach(function (setId) {
        Object.keys(sets[setId]).forEach(function (rarity) {
            sets[setId][rarity].forEach(function (id) { cards.push({ id: id, rarity: rarity, setId: setId }); });
        });
    });
    return cards;
}

/** Where a pack's points are kept in wallet.t (pack id, or already a points currency's code). */
function pointsKey(packId) {
    return POINTS_OF[packId] || packId;
}

/** Can points kept under `key` buy this card: does any pack that earns those points drop it? */
function soldFor(packs, key, card) {
    var ids = Object.keys(packs);
    for (var i = 0; i < ids.length; i++) {
        var p = packs[ids[i]];
        if (pointsKey(ids[i]) === key && card.setId === p.setId && (!p.cards || p.cards.indexOf(card.id) >= 0)) return true;
    }
    return false;
}

function rarityRank(r) {
    var i = RARITY_ORDER.indexOf(r);
    return i < 0 ? 0 : i;
}

/** Weighted pick of a rarity from { rarity: weight }. */
function rollRarity(odds) {
    var keys = Object.keys(odds);
    var total = 0;
    for (var i = 0; i < keys.length; i++) total += odds[keys[i]];
    var roll = Math.random() * total;
    for (var j = 0; j < keys.length; j++) {
        roll -= odds[keys[j]];
        if (roll < 0) return keys[j];
    }
    return keys[keys.length - 1];
}

/** Random card of the rarity; falls back to the nearest lower tier the set has. */
function pickCard(poolByRarity, rarity) {
    for (var i = rarityRank(rarity); i >= 0; i--) {
        var list = poolByRarity[RARITY_ORDER[i]];
        if (list && list.length) return list[Math.floor(Math.random() * list.length)];
    }
    return null;
}

/**
 * Odds limited to minRarity or better that the pack really has (a guaranteed pack's last card):
 * never a fall back to a lower tier. If the odds name none, the lowest such tier the pack has; if it
 * has none at all (a pack split by element), its best tier. Same as guaranteedOdds in roll.ts.
 */
function oddsAtLeast(odds, minRarity, poolByRarity) {
    var has = function (r) { return !!(poolByRarity[r] && poolByRarity[r].length); };
    var out = {};
    var any = false;
    var keys = Object.keys(odds);
    for (var i = 0; i < keys.length; i++) {
        if (rarityRank(keys[i]) >= rarityRank(minRarity) && has(keys[i])) {
            out[keys[i]] = odds[keys[i]];
            any = true;
        }
    }
    if (any) return out;
    for (var j = rarityRank(minRarity); j < RARITY_ORDER.length; j++) if (has(RARITY_ORDER[j])) { out[RARITY_ORDER[j]] = 1; return out; }
    for (var k = RARITY_ORDER.length - 1; k >= 0; k--) if (has(RARITY_ORDER[k])) { out[RARITY_ORDER[k]] = 1; return out; }
    out[minRarity] = 1;
    return out;
}

/**
 * Rolls one pack: lowest rarity first, best card last (reveal order).
 * guaranteeMin: a rarity, or null. When set, the pack's last card is rolled from that rarity or better.
 */
function rollPack(pack, poolByRarity, guaranteeMin) {
    var cards = [];
    for (var s = 0; s < pack.slots.length; s++) {
        var slot = pack.slots[s];
        for (var n = 0; n < slot.count; n++) {
            var last = s === pack.slots.length - 1 && n === slot.count - 1;
            var odds = guaranteeMin && last ? oddsAtLeast(slot.odds, guaranteeMin, poolByRarity) : slot.odds;
            var card = pickCard(poolByRarity, rollRarity(odds));
            if (card) cards.push(card);
        }
    }
    cards.sort(function (a, b) { return rarityRank(a.rarity) - rarityRank(b.rarity); });
    return cards;
}

function hasAtLeast(cards, minRarity) {
    for (var i = 0; i < cards.length; i++) if (rarityRank(cards[i].rarity) >= rarityRank(minRarity)) return true;
    return false;
}

/** The cards a pack can drop, by rarity: its set's (and its moreSets'), or only those in pack.cards when it lists them. */
function poolForPack(pool, pack) {
    var only = null;
    if (pack.cards) {
        only = {};
        for (var j = 0; j < pack.cards.length; j++) only[pack.cards[j]] = true;
    }
    var by = {};
    for (var i = 0; i < pool.cards.length; i++) {
        var c = pool.cards[i];
        var inSets = c.setId === pack.setId || (pack.moreSets && pack.moreSets.indexOf(c.setId) >= 0);
        if (!inSets || c.rarity === "unique" || (only && !only[c.id])) continue;
        (by[c.rarity] = by[c.rarity] || []).push(c);
    }
    return by;
}

/** Number of distinct pullable cards of a set the player owns, and the set size. */
function setProgress(pool, owned, setId) {
    var have = 0;
    var total = 0;
    for (var i = 0; i < pool.cards.length; i++) {
        var c = pool.cards[i];
        if (c.setId !== setId || c.rarity === "unique") continue;
        total++;
        if (owned[c.id]) have++;
    }
    return { have: have, total: total };
}

/** How many of these cards (a group goal's, title data milestones[].cards) the player owns, of how many. */
function cardsOwned(ids, owned) {
    var have = 0;
    for (var i = 0; i < ids.length; i++) if (owned[ids[i]]) have++;
    return { have: have, total: ids.length };
}

// ------------------------------------------------------------------ player data

/** Everything this script keeps for the player (see the top of the file). */
function readPlayer() {
    var d = server.GetUserReadOnlyData({ PlayFabId: currentPlayerId, Keys: PLAYER_KEYS.concat(["saveVersion"]) }).Data || {};
    if (isOldSave(d)) {
        wipeSave();
        d = {};
    }
    function json(k, fallback, ok) {
        try {
            var v = d[k] ? JSON.parse(d[k].Value) : fallback;
            return ok(v) ? v : fallback;
        } catch (e) {
            return fallback;
        }
    }
    function isObject(v) {
        return v !== null && typeof v === "object" && !Array.isArray(v);
    }
    function num(k) {
        return d[k] ? parseInt(d[k].Value, 10) || 0 : 0;
    }
    return {
        cards: json("cards", {}, isObject),
        // null = never saved: a new player, who gets each currency's starting amount.
        wallet: json("wallet", null, isObject),
        packsOpened: num("packsOpened"),
        pity: num("pity"),
        history: json("history", [], Array.isArray),
        milestones: json("milestones", [], Array.isArray),
        inbox: json("inbox", [], Array.isArray),
        giftsClaimed: json("giftsClaimed", [], Array.isArray),
        stats: json("stats", {}, isObject),
        battle: json("battle", {}, isObject) // the last battle counted, and how many today: { at, day, n }
    };
}

function savePlayer(data) {
    data.saveVersion = String(SAVE_VERSION);
    server.UpdateUserReadOnlyData({ PlayFabId: currentPlayerId, Data: data });
}

/** True for a save made before SAVE_VERSION. A new player (nothing saved) isn't old. */
function isOldSave(d) {
    var saved = false;
    for (var i = 0; i < PLAYER_KEYS.length; i++) if (d[PLAYER_KEYS[i]]) saved = true;
    var version = d.saveVersion ? parseInt(d.saveVersion.Value, 10) || 0 : 0;
    return saved && version < SAVE_VERSION;
}

function wipeSave() {
    server.UpdateUserReadOnlyData({ PlayFabId: currentPlayerId, Data: { saveVersion: String(SAVE_VERSION) }, KeysToRemove: PLAYER_KEYS });
    server.UpdateUserData({ PlayFabId: currentPlayerId, KeysToRemove: ["decks", "favourites", "wishlist"] });
}

/** The calendar month of a time, in UTC: "2026-12". Same as monthOf in src/engine/services/shop.ts. */
function monthOf(now) {
    return new Date(now).toISOString().slice(0, 7);
}

/** What was bought in the shop this month, for the client. */
function shopInfo(wallet, now) {
    return wallet.s ? { month: wallet.s.m, bought: wallet.s.n } : { month: monthOf(now), bought: {} };
}

/** Lanterns for the retired currencies in a balance or reward. */
function retiredLanterns(amounts) {
    var sum = 0;
    for (var i = 0; i < RETIRED.length; i++) sum += (amounts && amounts[RETIRED[i]]) || 0;
    return Math.max(0, Math.floor(sum / RETIRED_PER));
}

function addItem(wallet, id, n) {
    if (n > 0) wallet.i[id] = (wallet.i[id] || 0) + n;
}

/**
 * The player's wallet as of `now`. Free packs top up on the server's clock: +1 every
 * rule.everyHours while below rule.max, never above it. Pure: the caller saves it only when it also
 * changes something, since the same stored wallet always gives the same answer at the same time.
 * A new player (nothing stored) starts with each currency's `initial` and rule.initial free packs.
 * returns { b: balances, free: packs waiting, freeAt?: when the current countdown started, t: points by pointsKey, i: items }
 */
function walletNow(stored, currencies, rule, now) {
    var w = { b: {}, free: 0, gift: stored ? stored.gift || 0 : 0, giftOf: {}, t: {}, i: {} };
    var items = stored && stored.i ? stored.i : {};
    var itemIds = Object.keys(items);
    for (var n = 0; n < itemIds.length; n++) if (items[itemIds[n]] > 0) w.i[itemIds[n]] = items[itemIds[n]];
    var giftOf = stored && stored.giftOf ? stored.giftOf : {};
    var giftIds = Object.keys(giftOf);
    for (var g = 0; g < giftIds.length; g++) if (giftOf[giftIds[g]] > 0) w.giftOf[giftIds[g]] = giftOf[giftIds[g]];
    var tokens = stored && stored.t ? stored.t : {};
    var packIds = Object.keys(tokens);
    for (var k = 0; k < packIds.length; k++) w.t[pointsKey(packIds[k])] = (w.t[pointsKey(packIds[k])] || 0) + (tokens[packIds[k]] || 0);
    var codes = Object.keys(currencies || {});
    for (var i = 0; i < codes.length; i++) {
        w.b[codes[i]] = stored ? (stored.b && stored.b[codes[i]]) || 0 : currencies[codes[i]].initial || 0;
    }
    addItem(w, LANTERN, retiredLanterns(stored && stored.b));
    // Shop limits count per calendar month: last month's purchases are forgotten.
    if (stored && stored.s && stored.s.m === monthOf(now)) w.s = stored.s;
    if (!rule) return w;
    var free = stored ? stored.free || 0 : rule.initial || 0;
    var at = stored ? stored.freeAt : undefined;
    var every = rule.everyHours * HOUR_MS;
    if (free >= rule.max) {
        at = undefined;
    } else {
        if (typeof at !== "number" || at > now) at = now; // countdown not started yet, or clock oddity
        var gained = Math.floor((now - at) / every);
        if (gained > 0) {
            free = Math.min(rule.max, free + gained);
            at = free >= rule.max ? undefined : at + gained * every;
        }
    }
    w.free = free;
    if (at !== undefined) w.freeAt = at;
    return w;
}

/** Changes the number of free packs waiting; starts the countdown when it drops below the max. */
function adjustFree(wallet, rule, delta, now) {
    wallet.free = Math.max(0, Math.min(rule.max, wallet.free + delta));
    if (wallet.free >= rule.max) delete wallet.freeAt;
    else if (typeof wallet.freeAt !== "number") wallet.freeAt = now;
}

/** ms until every free pack is back (0 while full). Same as msUntilFull in src/engine/services/freePacks.ts. */
function msUntilFull(wallet, rule, now) {
    if (typeof wallet.freeAt !== "number") return 0;
    var every = rule.everyHours * HOUR_MS;
    return Math.max(0, wallet.freeAt + every - now + (rule.max - wallet.free - 1) * every);
}

/** How many of an item taking `hours` off the countdown are worth using now. Same as usefulItems in freePacks.ts. */
function usefulItems(wallet, rule, hours, now) {
    return hours > 0 ? Math.ceil(msUntilFull(wallet, rule, now) / (hours * HOUR_MS)) : 0;
}

/** The first item that takes hours off the free-pack countdown: { id, hours }, or null. */
function timerItem(items) {
    var ids = Object.keys(items || {});
    for (var i = 0; i < ids.length; i++) if (items[ids[i]].freePackHours > 0) return { id: ids[i], hours: items[ids[i]].freePackHours };
    return null;
}

/** Waiting packs and the running countdown as ms, less `count` packs' worth: negative when short. */
function timeAfterOpening(wallet, rule, count, now) {
    var counted = typeof wallet.freeAt === "number" ? Math.max(0, now - wallet.freeAt) : 0;
    return (wallet.free - count) * rule.everyHours * HOUR_MS + counted;
}

/** Timer items it takes to have `count` packs to open now. Same as timerItemsNeeded in freePacks.ts. */
function timerItemsNeeded(wallet, rule, count, hours, now) {
    return Math.max(0, Math.ceil(-timeAfterOpening(wallet, rule, count, now) / (hours * HOUR_MS)));
}

/** Opens `count` packs' worth of the timer with `use` items; time left over stays on it. Same as payWithTimer in freePacks.ts. */
function payWithTimer(wallet, rule, count, item, use, now) {
    var every = rule.everyHours * HOUR_MS;
    var left = timeAfterOpening(wallet, rule, count, now) + use * item.hours * HOUR_MS;
    left = Math.max(0, Math.min(left, rule.max * every));
    wallet.free = Math.floor(left / every);
    if (wallet.free >= rule.max) delete wallet.freeAt;
    else wallet.freeAt = now - (left % every);
    if (use > 0) wallet.i[item.id] -= use;
    if (!wallet.i[item.id]) delete wallet.i[item.id];
}

/** Free packs for the client: how many are waiting, the max, and seconds until the next (absent while full). */
function freeInfo(wallet, rule, now) {
    if (!rule) return { count: 0, max: 0, gift: wallet.gift || 0, giftOf: wallet.giftOf || {} };
    var info = { count: wallet.free, max: rule.max, gift: wallet.gift || 0, giftOf: wallet.giftOf || {} };
    if (typeof wallet.freeAt === "number") {
        info.secondsToNext = Math.max(0, Math.ceil((wallet.freeAt + rule.everyHours * HOUR_MS - now) / 1000));
    }
    return info;
}

// ------------------------------------------------------------------ shared Koban (Yokai Idle)

var KOBAN = "KB";

/** Where Koban lives: { titleId, secretKey } from title internal data, or null (kept locally). */
function sharedKobanConfig() {
    var d = server.GetTitleInternalData({ Keys: ["sharedKoban"] }).Data || {};
    if (!d.sharedKoban) return null;
    try {
        var c = JSON.parse(d.sharedKoban);
        return c && c.titleId && c.secretKey ? c : null;
    } catch (e) {
        log.error("sharedKoban config is not valid JSON");
        return null;
    }
}

/** Calls a Server API on the Koban title. Throws { code } on failure. */
function kobanTitle(cfg, api, body) {
    var raw = http.request(
        "https://" + cfg.titleId + ".playfabapi.com/Server/" + api,
        "post",
        JSON.stringify(body),
        "application/json",
        { "X-SecretKey": cfg.secretKey }
    );
    var res = JSON.parse(raw);
    if (res.error || (res.code && res.code !== 200)) {
        var err = new Error(res.errorMessage || res.error || "Koban title request failed");
        err.code = res.error || "KobanError";
        throw err;
    }
    return res.data || {};
}

function isAccountNotFound(e) {
    return e && (e.code === "AccountNotFound" || /AccountNotFound/.test(String(e.message)));
}

/**
 * Where this player's Koban lives: on Yokai Idle's title if they have an account there (returns
 * { balance }), otherwise null = this game's own wallet. Any failure (no account there, which
 * PlayFab answers with AccountNotFound, or Yokai Idle unreachable) also means this wallet: that's
 * always safe — Koban earned meanwhile waits here and moves over on a later load (moveKobanToShared),
 * and an account whose Koban already moved has none here to spend by mistake.
 */
function sharedKobanHome(cfg) {
    if (!cfg) return null;
    try {
        var inv = kobanTitle(cfg, "GetUserInventory", { PlayFabId: currentPlayerId });
        return { balance: (inv.VirtualCurrency && inv.VirtualCurrency[KOBAN]) || 0 };
    } catch (e) {
        if (!isAccountNotFound(e)) log.error("Yokai Idle Koban read failed; using this wallet", { error: String(e.message || e) });
        return null;
    }
}

/**
 * The player now has a Yokai Idle account but still has Koban saved in this game's wallet (from
 * before): move it there. Saves the wallet first so a retry can't move it twice; puts it back if the
 * move fails. Returns the shared balance after.
 */
function moveKobanToShared(cfg, home, wallet) {
    var here = wallet.b[KOBAN] || 0;
    if (here <= 0) return home.balance;
    wallet.b[KOBAN] = 0;
    savePlayer({ wallet: JSON.stringify(wallet) });
    try {
        var after = changeSharedKoban(cfg, here);
        log.info("moved Koban to Yokai Idle", { amount: here });
        return after;
    } catch (e) {
        wallet.b[KOBAN] = here;
        savePlayer({ wallet: JSON.stringify(wallet) });
        throw e;
    }
}

/** Adds (positive) or takes (negative) Koban on the shared title; returns the new balance. */
function changeSharedKoban(cfg, delta) {
    var api = delta >= 0 ? "AddUserVirtualCurrency" : "SubtractUserVirtualCurrency";
    return kobanTitle(cfg, api, { PlayFabId: currentPlayerId, VirtualCurrency: KOBAN, Amount: Math.abs(delta) }).Balance;
}

/**
 * Can the player pay `price`? Koban for players with a Yokai Idle account is read (and settled) there.
 * returns { failed: an error to return } or { kobanCfg: where to take it with takeSharedKoban, null = wallet.b }
 */
function checkMoney(wallet, currency, price) {
    var kobanCfg = null;
    var balance;
    try {
        var cfg = currency === KOBAN ? sharedKobanConfig() : null;
        var home = sharedKobanHome(cfg);
        if (home) {
            kobanCfg = cfg;
            balance = moveKobanToShared(cfg, home, wallet);
        } else {
            balance = wallet.b[currency] || 0;
        }
    } catch (e) {
        log.error("shared Koban read failed", { error: String(e.message || e) });
        return { failed: fail("KobanUnavailable", "Koban can't be reached right now") };
    }
    if (balance < price) return { failed: fail("InsufficientFunds", "Need " + price + " " + currency + ", have " + balance) };
    return { kobanCfg: kobanCfg };
}

/** Takes Koban on Yokai Idle's title. returns { failed: an error to return, nothing taken } or { balance: after } */
function takeSharedKoban(cfg, price) {
    var after;
    try {
        after = changeSharedKoban(cfg, -price);
    } catch (e) {
        log.error("shared Koban spend failed", { error: String(e.message || e) });
        return { failed: fail("KobanUnavailable", "Koban can't be reached right now; nothing was charged") };
    }
    if (after < 0) {
        // Spent elsewhere in the meantime: put it back.
        giveBackKoban(cfg, price);
        return { failed: fail("InsufficientFunds", "Not enough Koban") };
    }
    return { balance: after };
}

/** Puts back Koban taken with takeSharedKoban, when what it paid for couldn't be saved. */
function giveBackKoban(cfg, price) {
    try {
        changeSharedKoban(cfg, price);
    } catch (e) {
        log.error("shared Koban give-back failed", { error: String(e.message || e), amount: price });
    }
}

// ------------------------------------------------------------------ handlers

/**
 * Open packs.
 * args: { packId: string, count: 1 | 10, currency: "KB" | "free" | "gift" | "timer" }
 * "free" uses one of the 12-hour free packs (any pack, one at a time); "gift" uses a gift pack (one of
 * this pack's first, else an any-pack one); "timer" uses the waiting free packs, and timer items (Toki
 * Lanterns) for the time the rest would take.
 * Duplicates (cards already owned, or pulled earlier in the same opening) still stack in the
 * collection and also pay the pack's points by rarity. Bad-luck protection: after rules.pity.packs - 1
 * packs in a row without rules.pity.minRarity or better, the next pack's last card is rolled
 * from that rarity or better.
 * returns: { success, packs: [{ packId, cards: [{ cardId, isNew, shells }] }], shellsEarned, balances,
 *            free, items (after), tokens (this pack's, after), packsOpened, pity }
 */
handlers.openPacks = function (args) {
    args = args || {};
    var packId = args.packId;
    var count = args.count;
    var currency = args.currency;
    if (ALLOWED_COUNTS.indexOf(count) < 0) return fail("BadCount", "count must be 1 or 10");

    var isTimer = currency === TIMER;
    var keys = ["packs", "cardPool", "currencies", "freePacks", "exchange", "duplicateShells", "rules"];
    var data = readTitleJson(isTimer ? keys.concat("items") : keys);
    var shellTable = data.duplicateShells || {};
    var rules = data.rules || DEFAULT_RULES;
    var pityRule = rules.pity || DEFAULT_RULES.pity;
    var historySize = rules.historySize || DEFAULT_RULES.historySize;
    var currencies = data.currencies || {};
    var freeRule = data.freePacks;
    var pack = data.packs && data.packs[packId];
    if (!pack) return fail("UnknownPack", "No pack " + packId);
    if (!data.cardPool) return fail("NoCardPool", "Title data cardPool is missing");

    var isGift = currency === GIFT;
    var isFree = currency === FREE || isGift || isTimer;
    var price = 0;
    var timer = isTimer ? timerItem(data.items) : null;
    if (isTimer) {
        if (!freeRule || !timer) return fail("BadCurrency", "Nothing shortens the free pack timer");
    } else if (isFree) {
        if (!isGift && !freeRule) return fail("BadCurrency", "Free packs are not set up");
        if (count !== 1) return fail("BadCount", "Free packs open one at a time");
    } else {
        var unitPrice = pack.prices && pack.prices[currency];
        if (!unitPrice || !currencies[currency]) return fail("BadCurrency", packId + " can't be bought with " + currency);
        price = unitPrice * count;
    }

    var now = Date.now();
    var player = readPlayer();
    var wallet = walletNow(player.wallet, currencies, freeRule, now);
    // A special pack (shopOnly): bought, or a gift of that very pack. No guarantee and no points.
    if (pack.shopOnly && isFree && !(isGift && wallet.giftOf[packId] > 0)) return fail("ShopOnly", packId + " is only sold in the shop");
    // Koban for players with a Yokai Idle account is checked and spent on that title, not in this
    // wallet (kobanCfg set); players without one spend this wallet's Koban like any currency.
    var kobanCfg = null;
    var timerUse = 0;
    if (isTimer) {
        timerUse = timerItemsNeeded(wallet, freeRule, count, timer.hours, now);
        var haveItems = wallet.i[timer.id] || 0;
        if (haveItems < timerUse) return fail("InsufficientFunds", "Need " + timerUse + " " + timer.id + ", have " + haveItems);
    } else if (isFree) {
        if (isGift ? !(wallet.giftOf[packId] > 0) && !(wallet.gift > 0) : wallet.free < 1) {
            return fail(isGift ? "NoGiftPack" : "NoFreePack", isGift ? "No gift pack to open" : "No free pack yet");
        }
    } else {
        var money = checkMoney(wallet, currency, price);
        if (money.failed) return money.failed;
        kobanCfg = money.kobanCfg;
    }

    var poolByRarity = poolForPack(data.cardPool, pack);
    var owned = player.cards;
    var packs = [];
    var shellsEarned = 0;
    var pity = player.pity;
    var pulled = [];
    for (var p = 0; p < count; p++) {
        var guarantee = !pack.shopOnly && pity >= pityRule.packs - 1 ? pityRule.minRarity : null;
        var rolled = rollPack(pack, poolByRarity, guarantee);
        if (!pack.shopOnly) pity = hasAtLeast(rolled, pityRule.minRarity) ? 0 : pity + 1;
        var cards = [];
        for (var c = 0; c < rolled.length; c++) {
            var id = rolled[c].id;
            // `owned` is updated as we go, so a second copy in the same opening is a duplicate.
            var isNew = !owned[id];
            var shells = isNew || pack.shopOnly ? 0 : shellTable[rolled[c].rarity] || 0;
            owned[id] = (owned[id] || 0) + 1;
            shellsEarned += shells;
            cards.push({ cardId: id, isNew: isNew, shells: shells });
            pulled.push(isNew ? { t: now, p: packId, c: id, n: 1 } : { t: now, p: packId, c: id });
        }
        packs.push({ packId: packId, cards: cards });
    }

    if (isTimer) payWithTimer(wallet, freeRule, count, timer, timerUse, now);
    else if (isGift && wallet.giftOf[packId] > 0) {
        wallet.giftOf[packId] -= 1;
        if (!wallet.giftOf[packId]) delete wallet.giftOf[packId];
    } else if (isGift) wallet.gift -= 1;
    else if (isFree) adjustFree(wallet, freeRule, -1, now);
    else if (!kobanCfg) wallet.b[currency] -= price;
    // Every pack opened, however it was paid for, earns that pack's tokens.
    var tokensPerPack = (data.exchange && data.exchange.tokensPerPack) || 0;
    var points = pointsKey(packId);
    if (!pack.shopOnly) wallet.t[points] = (wallet.t[points] || 0) + count * tokensPerPack + shellsEarned;

    var packsOpened = player.packsOpened + count;
    var history = pulled.reverse().concat(player.history).slice(0, historySize);

    // Shared Koban: take it on Yokai Idle's title first; given back below if saving fails.
    var kobanAfter = null;
    if (kobanCfg) {
        var taken = takeSharedKoban(kobanCfg, price);
        if (taken.failed) return taken.failed;
        kobanAfter = taken.balance;
    }

    // One write: charge, cards, counters and history are saved together or not at all.
    try {
        savePlayer({
            cards: JSON.stringify(owned),
            wallet: JSON.stringify(wallet),
            packsOpened: String(packsOpened),
            pity: String(pity),
            history: JSON.stringify(history)
        });
    } catch (e) {
        if (kobanCfg) giveBackKoban(kobanCfg, price);
        log.error("openPacks save failed; nothing charged", { error: String(e), packId: packId, count: count });
        return fail("OpenFailed", "Something went wrong; nothing was charged");
    }

    var balances = {};
    if (!isFree) balances[currency] = kobanCfg ? kobanAfter : wallet.b[currency];
    return {
        success: true,
        packs: packs,
        shellsEarned: shellsEarned,
        balances: balances,
        free: freeInfo(wallet, freeRule, now),
        tokens: wallet.t[points] || 0,
        items: wallet.i,
        packsOpened: packsOpened,
        pity: pity
    };
};

/**
 * The player's collection and wallet in one call.
 * returns: { success, owned: { cardId: copies }, balances: { KB }, free: { count, max, secondsToNext? },
 *            tokens: { points code or packId: n }, packsOpened, pity, claimed: [milestone ids], history }
 */
handlers.getCollection = function () {
    var data = readTitleJson(["currencies", "freePacks"]);
    var now = Date.now();
    var player = readPlayer();
    var wallet = walletNow(player.wallet, data.currencies, data.freePacks, now);
    var balances = {};
    var codes = Object.keys(wallet.b);
    for (var i = 0; i < codes.length; i++) balances[codes[i]] = wallet.b[codes[i]];
    var kobanCfg = sharedKobanConfig();
    if (kobanCfg) {
        try {
            var home = sharedKobanHome(kobanCfg);
            // With a Yokai Idle account the balance is theirs there (anything saved here moves over).
            if (home) balances[KOBAN] = moveKobanToShared(kobanCfg, home, wallet);
        } catch (e) {
            // Don't fail the whole load; show this game's own Koban until Yokai Idle can be read again.
            log.error("shared Koban read failed", { error: String(e.message || e) });
        }
    }
    return {
        success: true,
        owned: player.cards,
        balances: balances,
        free: freeInfo(wallet, data.freePacks, now),
        tokens: wallet.t,
        packsOpened: player.packsOpened,
        pity: player.pity,
        claimed: player.milestones,
        history: player.history,
        inbox: player.inbox,
        giftsClaimed: player.giftsClaimed,
        stats: player.stats,
        items: wallet.i,
        shop: shopInfo(wallet, now)
    };
};

/**
 * Use inventory items. An item with freePackHours (Toki Lantern) winds the free-pack countdown forward
 * that many hours each, as if the time had passed; never more than it takes to fill up, so none is wasted.
 * Same rule as LocalBackend.useItem.
 * args: { id, count }
 * returns: { success, used, items: { itemId: n }, free }
 */
handlers.useItem = function (args) {
    args = args || {};
    var id = String(args.id || "");
    var count = Math.floor(Number(args.count) || 0);
    var data = readTitleJson(["items", "currencies", "freePacks"]);
    var def = (data.items || {})[id];
    if (!def) return fail("UnknownItem", "No item " + id);
    if (count < 1) return fail("BadCount", "Use at least one");
    var now = Date.now();
    var wallet = walletNow(readPlayer().wallet, data.currencies, data.freePacks, now);
    var have = wallet.i[id] || 0;
    if (have < 1) return fail("NoItem", "You have none");
    var hours = def.freePackHours || 0;
    if (!hours || !data.freePacks) return fail("NotNeeded", "Nothing to use it on");
    var use = Math.min(count, have, usefulItems(wallet, data.freePacks, hours, now));
    if (use < 1) return fail("NotNeeded", "Free packs are already full");
    wallet.freeAt -= use * hours * HOUR_MS;
    var items = wallet.i;
    wallet = walletNow(wallet, data.currencies, data.freePacks, now);
    items[id] = have - use;
    if (!items[id]) delete items[id];
    wallet.i = items;
    savePlayer({ wallet: JSON.stringify(wallet) });
    return { success: true, used: use, items: wallet.i, free: freeInfo(wallet, data.freePacks, now) };
};

/**
 * Spend a pack's points on one card that can drop from it, or from a pack sharing its points, at the cost for the card's rarity.
 * args: { packId, cardId }
 * returns: { success, isNew, tokens (this pack's, after), owned (copies of the card, after) }
 */
handlers.buyCard = function (args) {
    args = args || {};
    var data = readTitleJson(["packs", "cardPool", "currencies", "freePacks", "exchange"]);
    var pack = data.packs && data.packs[args.packId];
    if (!pack) return fail("UnknownPack", "No pack " + args.packId);
    if (!data.cardPool) return fail("NoCardPool", "Title data cardPool is missing");
    var card = null;
    for (var i = 0; i < data.cardPool.cards.length; i++) {
        var c = data.cardPool.cards[i];
        if (c.id === args.cardId && c.rarity !== "unique" && soldFor(data.packs, pointsKey(args.packId), c)) card = c;
    }
    if (!card) return fail("NotInPack", "That card isn't in this pack");
    var cost = data.exchange && data.exchange.costs && data.exchange.costs[card.rarity];
    if (!cost) return fail("NotForSale", "That card can't be bought");

    var now = Date.now();
    var player = readPlayer();
    var wallet = walletNow(player.wallet, data.currencies, data.freePacks, now);
    var points = pointsKey(args.packId);
    var have = wallet.t[points] || 0;
    if (have < cost) return fail("NotEnoughTokens", "Need " + cost + " tokens, have " + have);

    var owned = player.cards;
    var isNew = !owned[card.id];
    owned[card.id] = (owned[card.id] || 0) + 1;
    wallet.t[points] = have - cost;
    // Tokens and the card are saved together.
    savePlayer({ cards: JSON.stringify(owned), wallet: JSON.stringify(wallet) });
    return { success: true, isNew: isNew, tokens: wallet.t[points], owned: owned[card.id] };
};

/**
 * Buy from the shop (title data "shop"), `count` times. Same rule as LocalBackend.buyOffer.
 * args: { id: offer id, currency, count }
 * returns: { success, balances (the currency paid with, after), items, free, shop: { month, bought: { "offer:currency": n } } }
 */
handlers.buyOffer = function (args) {
    args = args || {};
    var count = Math.floor(Number(args.count) || 0);
    if (count < 1 || count > 999) return fail("BadCount", "count must be 1 to 999");
    var data = readTitleJson(["shop", "currencies", "freePacks"]);
    var offer = null;
    var cost = null;
    var i;
    for (i = 0; i < (data.shop || []).length; i++) if (data.shop[i].id === args.id) offer = data.shop[i];
    if (!offer) return fail("UnknownOffer", "No offer " + args.id);
    for (i = 0; i < offer.prices.length; i++) if (offer.prices[i].currency === args.currency) cost = offer.prices[i];
    if (!cost || !(cost.price > 0)) return fail("BadCurrency", args.id + " can't be bought with " + args.currency);

    var now = Date.now();
    var wallet = walletNow(readPlayer().wallet, data.currencies, data.freePacks, now);
    var bought = wallet.s || { m: monthOf(now), n: {} };
    var key = offer.id + ":" + cost.currency;
    var before = bought.n[key] || 0;
    if (cost.perMonth && before + count > cost.perMonth) return fail("LimitReached", "Only " + cost.perMonth + " a month");
    // A cosmetic (sleeve, dice look) is bought once: never while the player has one of its items.
    if (offer.once) {
        if (count !== 1) return fail("BadCount", "Only one of " + offer.id);
        var onceItems = Object.keys((offer.reward && offer.reward.items) || {});
        for (i = 0; i < onceItems.length; i++) if ((wallet.i || {})[onceItems[i]] > 0) return fail("AlreadyOwned", "You already have it");
    }
    var price = cost.price * count;
    var money = checkMoney(wallet, cost.currency, price);
    if (money.failed) return money.failed;

    if (!money.kobanCfg) wallet.b[cost.currency] -= price;
    for (i = 0; i < count; i++) addReward(wallet, offer.reward);
    if (cost.perMonth) {
        bought.n[key] = before + count;
        wallet.s = bought;
    }
    var after = null;
    if (money.kobanCfg) {
        var taken = takeSharedKoban(money.kobanCfg, price);
        if (taken.failed) return taken.failed;
        after = taken.balance;
    }
    // The charge, the goods and the month's count are saved together.
    try {
        savePlayer({ wallet: JSON.stringify(wallet) });
    } catch (e) {
        if (money.kobanCfg) giveBackKoban(money.kobanCfg, price);
        log.error("buyOffer save failed; nothing charged", { error: String(e), id: offer.id, count: count });
        return fail("BuyFailed", "Something went wrong; nothing was charged");
    }
    var balances = {};
    balances[cost.currency] = money.kobanCfg ? after : wallet.b[cost.currency];
    return { success: true, balances: balances, items: wallet.i, free: freeInfo(wallet, data.freePacks, now), shop: shopInfo(wallet, now) };
};

/**
 * Claim a collection reward once the player owns enough distinct cards of the set.
 * args: { id: milestone id }
 * returns: { success, balances (changed currencies), claimed: [milestone ids] }
 */
handlers.claimMilestone = function (args) {
    args = args || {};
    var data = readTitleJson(["milestones", "cardPool", "currencies", "freePacks"]);
    var list = data.milestones || [];
    var m = null;
    for (var i = 0; i < list.length; i++) if (list[i].id === args.id) m = list[i];
    if (!m) return fail("UnknownMilestone", "No reward " + args.id);
    if (!data.cardPool) return fail("NoCardPool", "Title data cardPool is missing");

    var player = readPlayer();
    if (player.milestones.indexOf(m.id) >= 0) return fail("AlreadyClaimed", "Already claimed");

    var progress = m.cards ? cardsOwned(m.cards, player.cards) : setProgress(data.cardPool, player.cards, m.setId);
    var need = Math.ceil((progress.total * m.percent) / 100);
    if (!progress.total || progress.have < need) {
        return fail("NotReached", "Collect " + need + " different cards first (you have " + progress.have + ")");
    }

    var now = Date.now();
    var wallet = walletNow(player.wallet, data.currencies, data.freePacks, now);
    var kobanCfg = null;
    if (m.reward && m.reward[KOBAN]) {
        try {
            var cfg = sharedKobanConfig();
            if (sharedKobanHome(cfg)) kobanCfg = cfg; // has a Yokai Idle account: pay it there
        } catch (e) {
            log.error("shared Koban read failed", { error: String(e.message || e) });
            return fail("KobanUnavailable", "Koban can't be reached right now; try claiming again later");
        }
    }
    var balances = {};
    var kobanHere = wallet.b[KOBAN];
    addReward(wallet, m.reward);
    balances[ZENI] = wallet.b[ZENI] || 0;
    if (kobanCfg) wallet.b[KOBAN] = kobanHere; // paid on Yokai Idle's title below
    else if (m.reward && m.reward[KOBAN]) balances[KOBAN] = wallet.b[KOBAN];
    // The claim and this title's reward are saved together, so a retry can never pay twice.
    var claimed = player.milestones.concat([m.id]);
    savePlayer({ milestones: JSON.stringify(claimed), wallet: JSON.stringify(wallet) });
    if (kobanCfg) {
        try {
            balances[KOBAN] = changeSharedKoban(kobanCfg, m.reward[KOBAN]);
        } catch (e) {
            // Couldn't pay the Koban: undo the claim (and this title's part) so it can be claimed again.
            savePlayer({ milestones: JSON.stringify(player.milestones), wallet: JSON.stringify(walletNow(player.wallet, data.currencies, data.freePacks, now)) });
            log.error("shared Koban reward failed; claim undone", { error: String(e.message || e), id: m.id });
            return fail("KobanUnavailable", "Koban can't be reached right now; try claiming again later");
        }
    }
    return { success: true, balances: balances, items: wallet.i, claimed: claimed };
};

// ------------------------------------------------------------------ gifts

/** Adds a reward to the wallet (Koban too: it moves to Yokai Idle when the player has an account there). */
function addReward(wallet, reward) {
    reward = reward || {};
    if (reward[ZENI] > 0) wallet.b[ZENI] = (wallet.b[ZENI] || 0) + reward[ZENI];
    if (reward[KOBAN] > 0) wallet.b[KOBAN] = (wallet.b[KOBAN] || 0) + reward[KOBAN];
    addItem(wallet, LANTERN, retiredLanterns(reward));
    if (reward.packs > 0) wallet.gift = (wallet.gift || 0) + reward.packs;
    var packsOf = reward.packsOf || {};
    var ofIds = Object.keys(packsOf);
    for (var k = 0; k < ofIds.length; k++) if (packsOf[ofIds[k]] > 0) wallet.giftOf[ofIds[k]] = (wallet.giftOf[ofIds[k]] || 0) + packsOf[ofIds[k]];
    var pts = reward.pts || {};
    var packIds = Object.keys(pts);
    for (var j = 0; j < packIds.length; j++) wallet.t[pointsKey(packIds[j])] = (wallet.t[pointsKey(packIds[j])] || 0) + pts[packIds[j]];
    var items = reward.items || {};
    var itemIds = Object.keys(items);
    for (var n = 0; n < itemIds.length; n++) addItem(wallet, itemIds[n], items[itemIds[n]]);
}

/** Koban to show after a change: settles any Koban saved here into Yokai Idle when possible. */
function kobanToShow(wallet) {
    try {
        var cfg = sharedKobanConfig();
        var home = sharedKobanHome(cfg);
        if (home) return moveKobanToShared(cfg, home, wallet);
    } catch (e) {
        log.error("Koban move after reward failed; kept here", { error: String(e.message || e) });
    }
    return wallet.b[KOBAN] || 0;
}

/** The player's level: XP is so much per counted stat; `first` for level 2, `next` for level 3, then `step` more each level. */
function playerLevel(def, stats) {
    var xp = 0;
    var names = Object.keys(def.xp);
    for (var i = 0; i < names.length; i++) xp += def.xp[names[i]] * (stats[names[i]] || 0);
    var level = 1;
    var need = def.first;
    var next = def.next === undefined ? def.first + def.step : def.next;
    while (xp >= need) {
        xp -= need;
        level += 1;
        need = next + def.step * (level - 2);
    }
    return level;
}

/**
 * What reaching level n gives besides its cards: `reward`, or packEvery.between on the levels it skips (past `after`, only
 * every `every` levels get `reward`). Same as levelBaseReward in src/engine/data/economy.ts.
 */
function levelBaseReward(def, n) {
    var spaced = def.packEvery;
    return spaced && n > spaced.after && (n - spaced.after) % spaced.every !== 0 ? spaced.between : def.reward;
}

/** Is a gift for everyone available now (inside its optional from/until window)? */
function giftLive(g, now) {
    if (g.from && Date.parse(g.from) > now) return false;
    if (g.until && Date.parse(g.until) < now) return false;
    return true;
}

/**
 * Claim a gift once: "dev:<id>" (for everyone, title data "gifts"), "mail:<id>" (sent to this
 * player, in their inbox) "ach:<id>" (an achievement whose goal is reached) "lvl:<n>" (reaching player level n)
 * or "lvlc:<n>:<cardId>" (just that card, for a level claimed before it gave it).
 * args: { id }
 * returns: { success, balances (KB after), free, tokens: { points code or packId: n }, giftsClaimed, cards? (cards given: { cardId: n }), items }
 */
handlers.claimGift = function (args) {
    args = args || {};
    var id = String(args.id || "");
    var data = readTitleJson(["gifts", "achievements", "battles", "playerLevels", "currencies", "freePacks"]);
    var player = readPlayer();
    if (player.giftsClaimed.indexOf(id) >= 0) return fail("AlreadyClaimed", "Already claimed");
    var now = Date.now();
    var kind = id.split(":")[0];
    var key = id.slice(kind.length + 1);
    var reward = null;
    var cardIds = [];
    var claims = [id];
    var i;
    if (kind === "dev") {
        var gifts = data.gifts || [];
        for (i = 0; i < gifts.length; i++) if (gifts[i].id === key && giftLive(gifts[i], now)) reward = gifts[i].reward;
    } else if (kind === "mail") {
        for (i = 0; i < player.inbox.length; i++) if (player.inbox[i].id === key) reward = player.inbox[i].reward;
    } else if (kind === "ach") {
        var achs = missionsOf(data);
        for (i = 0; i < achs.length; i++) {
            var a = achs[i];
            if (a.id !== key) continue;
            var progress = a.kind === "packsOpened" ? player.packsOpened : player.stats[a.kind] || 0;
            if (progress < a.target) return fail("NotReached", "Not done yet (" + progress + " / " + a.target + ")");
            reward = a.reward;
        }
    }
    else if ((kind === "lvl" || kind === "lvlc") && data.playerLevels) {
        var lvlKey = kind === "lvl" ? key : key.split(":")[0];
        var lvl = parseInt(lvlKey, 10);
        if (String(lvl) === lvlKey && lvl >= 2) {
            if (lvl > playerLevel(data.playerLevels, player.stats)) return fail("NotReached", "Not level " + lvl + " yet");
            var levelCards = (data.playerLevels.cardsAt || {})[lvlKey] || [];
            if (kind === "lvl") {
                reward = levelBaseReward(data.playerLevels, lvl);
                cardIds = levelCards;
                for (i = 0; i < cardIds.length; i++) if (claims.indexOf("lvlc:" + key + ":" + cardIds[i]) < 0) claims.push("lvlc:" + key + ":" + cardIds[i]);
            } else if (player.giftsClaimed.indexOf("lvl:" + lvlKey) >= 0) {
                cardIds = levelCards.filter(function (c) { return c === key.slice(lvlKey.length + 1); });
                if (cardIds.length) reward = {};
            }
        }
    }
    if (!reward) return fail("UnknownGift", "No gift " + id);

    var wallet = walletNow(player.wallet, data.currencies, data.freePacks, now);
    addReward(wallet, reward);
    var giftsClaimed = player.giftsClaimed.concat(claims);
    // The claim and the reward are saved together, so a retry can never pay twice.
    var save = { giftsClaimed: JSON.stringify(giftsClaimed), wallet: JSON.stringify(wallet) };
    var given = {};
    for (i = 0; i < cardIds.length; i++) {
        given[cardIds[i]] = (given[cardIds[i]] || 0) + 1;
        player.cards[cardIds[i]] = (player.cards[cardIds[i]] || 0) + 1;
    }
    if (cardIds.length) save.cards = JSON.stringify(player.cards);
    savePlayer(save);
    var balances = {};
    balances[ZENI] = wallet.b[ZENI] || 0;
    balances[KOBAN] = kobanToShow(wallet);
    return { success: true, balances: balances, free: freeInfo(wallet, data.freePacks, now), tokens: wallet.t, giftsClaimed: giftsClaimed, cards: given, items: wallet.i };
};

/** Stats that are only ever 0 or 1. */
var ONCE = ["tutorialDone", "decksReady"];
/** A challenge's stat is "challenge-<id>". */
var CHALLENGE = "challenge-";
/** A challenge task's stat is "chTask-<challenge id>-<task>", counted once (src/games/yokai/battle/taskStats.ts). */
var TASK = "chTask-";
var TASKS = ["weak", "noRealm", "setCards", "clean"];
/** A win with an element in the deck's ki is "wonWith-<element>"; a deck makes ki from up to 3 elements. */
var WON_WITH = "wonWith-";
var MAX_KI_TYPES = 3;
var DEFAULT_BATTLES = { minSeconds: 45, perDay: 30, pointsToWin: 3, challenges: [] };

/**
 * Every mission: title data "achievements", plus a task mission "cht-<challenge>-<task>" for each task of each open
 * challenge, paying battles.taskReward (made here, so title data needn't list them all; same ids as taskStats.ts).
 */
function taskMissions(battles) {
    var out = [];
    if (!battles || !battles.taskReward) return out;
    var ids = battles.challenges || [];
    for (var i = 0; i < ids.length; i++) for (var j = 0; j < TASKS.length; j++) {
        out.push({ id: "cht-" + ids[i] + "-" + TASKS[j], kind: TASK + ids[i] + "-" + TASKS[j], target: 1, reward: battles.taskReward });
    }
    return out;
}
function missionsOf(title) {
    return (title.achievements || []).concat(taskMissions(title.battles));
}

/** The stats one battle may report that make sense together, as { stat: n }. Anything else is dropped. */
function battleCounts(list, stats, title, rules) {
    var asked = {};
    for (var i = 0; i < list.length; i++) asked[list[i]] = (asked[list[i]] || 0) + 1;
    var known = {};
    var xp = (title.playerLevels && title.playerLevels.xp) || {};
    var achs = missionsOf(title);
    Object.keys(xp).concat(Object.keys(title.repeatRewards || {})).forEach(function (k) { known[k] = true; });
    achs.forEach(function (a) { known[a.kind] = true; });

    var out = { battlesPlayed: 1 };
    var won = !!asked.battlesWon;
    if (won) out.battlesWon = 1;
    else if (asked.battlesDrawn) out.battlesDrawn = 1;

    var names = Object.keys(asked);
    var challenge = null;
    var level = null;
    for (var j = 0; j < names.length; j++) {
        if (names[j].indexOf(CHALLENGE) === 0) challenge = challenge || names[j].slice(CHALLENGE.length);
        var m = /^random(?:Wins|Points)-(.+)$/.exec(names[j]);
        if (m) level = level || m[1];
    }
    if (challenge || asked.challengesReplayed) {
        // Only a win counts, and each set's challenges are beaten in order.
        var at = rules.challenges.indexOf(challenge);
        var before = at > 0 ? rules.challenges[at - 1] : null;
        var sameSet = before && before.replace(/-[^-]*$/, "") === challenge.replace(/-[^-]*$/, "");
        if (won && at >= 0 && !stats[CHALLENGE + challenge] && (!sameSet || stats[CHALLENGE + before])) out[CHALLENGE + challenge] = 1;
        else if (won && !challenge && rules.challenges.some(function (id) { return stats[CHALLENGE + id]; })) out.challengesReplayed = 1;
        // Its tasks: only in a win, all of one challenge, beaten before or now, each once.
        var taskOf = null;
        for (j = 0; j < names.length; j++) {
            var t = /^chTask-(.+)-([^-]+)$/.exec(names[j]);
            if (!t || TASKS.indexOf(t[2]) < 0) continue;
            taskOf = taskOf || t[1];
            var beaten = stats[CHALLENGE + t[1]] || out[CHALLENGE + t[1]];
            if (won && t[1] === taskOf && rules.challenges.indexOf(t[1]) >= 0 && beaten && !stats[names[j]]) out[names[j]] = 1;
        }
    } else if (level) {
        if (won) out["randomWins-" + level] = 1;
        var points = Math.min(rules.pointsToWin, asked["randomPoints-" + level] || 0);
        if (points) out["randomPoints-" + level] = points;
        // A win that brings the level's streak to 3, 5 or 10 (or another 10): one length a battle, this level's only.
        for (j = 0; j < names.length && won; j++) {
            var st = /^streak(\d+)-(.+)$/.exec(names[j]);
            if (st && st[2] === level) {
                out[names[j]] = 1;
                break;
            }
        }
    }
    // A win, for each element the deck made ki from: at most MAX_KI_TYPES of them (src/games/yokai/emblems.ts).
    var elements = 0;
    for (j = 0; j < names.length && won && elements < MAX_KI_TYPES; j++) {
        if (names[j].indexOf(WON_WITH) === 0) {
            out[names[j]] = 1;
            elements++;
        }
    }
    Object.keys(out).forEach(function (k) { if (!known.hasOwnProperty(k)) delete out[k]; });
    return out;
}

/**
 * Count what the player did, for missions and XP. Battles run on the player's device, so the server can't see
 * who won; it decides what a report may be worth instead (title data "battles"): one battle a call, at least
 * minSeconds after the last one, perDay a day (UTC; a challenge beaten for the first time is always counted),
 * challenges in order and once each, and only stats that fit together.
 * args: { stats: [stat, ...] } everything from one battle (repeated for points), or a one-off (tutorialDone, decksReady)
 * Title data "repeatRewards" { stat: reward } pays each time after the first (e.g. another random battle won).
 * returns: { success, stats, counted: false when the battle wasn't, paid: { stat: reward }, balances, items, free }
 */
handlers.addStats = function (args) {
    var list = args && Array.isArray(args.stats) ? args.stats.slice(0, 20).map(String) : [];
    var title = readTitleJson(["achievements", "playerLevels", "repeatRewards", "battles", "currencies", "freePacks"]);
    var rules = title.battles || DEFAULT_BATTLES;
    var player = readPlayer();
    var stats = player.stats;
    var now = Date.now();
    var save = {};
    var paid = {};
    var counted = true;
    var i;
    for (i = 0; i < ONCE.length; i++) if (list.indexOf(ONCE[i]) >= 0 && !stats[ONCE[i]]) {
        stats[ONCE[i]] = 1;
        save.stats = true;
    }
    if (list.indexOf("battlesPlayed") >= 0) {
        var add = battleCounts(list, stats, title, rules);
        var names = Object.keys(add);
        var day = new Date(now).toISOString().slice(0, 10);
        var today = player.battle.day === day ? player.battle.n || 0 : 0;
        var firstChallenge = names.some(function (k) { return k.indexOf(CHALLENGE) === 0; });
        counted = !(now - (player.battle.at || 0) < rules.minSeconds * 1000) && (today < rules.perDay || firstChallenge);
        if (counted) {
            var wallet = walletNow(player.wallet, title.currencies, title.freePacks, now);
            for (i = 0; i < names.length; i++) {
                var repeat = title.repeatRewards && title.repeatRewards[names[i]];
                if (repeat && stats[names[i]] > 0) {
                    addReward(wallet, repeat);
                    paid[names[i]] = repeat;
                    save.wallet = JSON.stringify(wallet);
                }
                stats[names[i]] = (stats[names[i]] || 0) + add[names[i]];
            }
            save.stats = true;
            save.battle = JSON.stringify({ at: now, day: day, n: today + 1 });
        }
    }
    if (save.stats) {
        save.stats = JSON.stringify(stats);
        savePlayer(save);
    }
    var result = { success: true, stats: stats, counted: counted, paid: paid };
    if (save.wallet) {
        result.balances = {};
        result.balances[ZENI] = wallet.b[ZENI] || 0;
        result.items = wallet.i;
        result.free = freeInfo(wallet, title.freePacks, now);
    }
    return result;
};

// ------------------------------------------------------------------ a guest's progress

/** Highest number taken from a guest's save for one stat, the packs opened, and the copies of one card. */
var IMPORT_MAX = { stat: 500, packs: 2000, copies: 20 };

/**
 * Move a guest's progress into a new account: once per account, and only before it has been played.
 * A guest's save can be edited, so nothing in it can be worth money here: cards, packs opened and stats come
 * over (known ones only, capped); Zeni, Koban, items, points and waiting packs don't (the account starts with a
 * new player's). Every reward the moved progress has already reached counts as claimed, so it can't be turned
 * into lanterns or packs.
 * args: { cards: { cardId: copies }, packsOpened, stats: { stat: n } }
 * returns: { success }
 */
handlers.importGuest = function (args) {
    args = args || {};
    var d = server.GetUserReadOnlyData({ PlayFabId: currentPlayerId, Keys: ["imported"] }).Data || {};
    if (d.imported) return fail("AlreadyImported", "Guest progress was already moved to this account");
    var player = readPlayer();
    if (player.wallet || player.packsOpened || player.giftsClaimed.length || Object.keys(player.cards).length || Object.keys(player.stats).length) {
        return fail("AlreadyPlayed", "This account already has progress");
    }
    var title = readTitleJson(["cardPool", "achievements", "playerLevels", "repeatRewards", "battles", "milestones"]);
    if (!title.cardPool) return fail("NoCardPool", "Title data cardPool is missing");
    function whole(n, max) {
        n = Math.floor(Number(n));
        return n > 0 ? Math.min(n, max) : 0;
    }
    var i;
    var cards = {};
    var fromCards = args.cards || {};
    for (i = 0; i < title.cardPool.cards.length; i++) {
        var c = title.cardPool.cards[i];
        var copies = c.rarity !== "unique" && fromCards.hasOwnProperty(c.id) ? whole(fromCards[c.id], IMPORT_MAX.copies) : 0;
        if (copies) cards[c.id] = copies;
    }
    var packsOpened = whole(args.packsOpened, IMPORT_MAX.packs);

    var stats = {};
    var from = args.stats || {};
    var known = Object.keys((title.playerLevels && title.playerLevels.xp) || {}).concat(Object.keys(title.repeatRewards || {}));
    var achs = missionsOf(title);
    for (i = 0; i < achs.length; i++) known.push(achs[i].kind);
    for (i = 0; i < known.length; i++) {
        var once = ONCE.indexOf(known[i]) >= 0 || known[i].indexOf(CHALLENGE) === 0 || known[i].indexOf(TASK) === 0;
        var n = known[i] !== "packsOpened" && from.hasOwnProperty(known[i]) ? whole(from[known[i]], once ? 1 : IMPORT_MAX.stat) : 0;
        if (n) stats[known[i]] = n;
    }

    var claimed = [];
    for (i = 0; i < achs.length; i++) {
        if ((achs[i].kind === "packsOpened" ? packsOpened : stats[achs[i].kind] || 0) >= achs[i].target) claimed.push("ach:" + achs[i].id);
    }
    if (title.playerLevels) {
        var level = playerLevel(title.playerLevels, stats);
        for (i = 2; i <= level; i++) {
            claimed.push("lvl:" + i);
            var given = (title.playerLevels.cardsAt || {})[i] || [];
            for (var g = 0; g < given.length; g++) claimed.push("lvlc:" + i + ":" + given[g]);
        }
    }
    var milestones = [];
    var list = title.milestones || [];
    for (i = 0; i < list.length; i++) {
        var progress = list[i].cards ? cardsOwned(list[i].cards, cards) : setProgress(title.cardPool, cards, list[i].setId);
        if (progress.total && progress.have >= Math.ceil((progress.total * list[i].percent) / 100)) milestones.push(list[i].id);
    }
    savePlayer({
        cards: JSON.stringify(cards),
        packsOpened: String(packsOpened),
        stats: JSON.stringify(stats),
        giftsClaimed: JSON.stringify(claimed),
        milestones: JSON.stringify(milestones),
        imported: "true"
    });
    return { success: true };
};

/**
 * Development only: give yourself currency, free packs (up to the max) or inventory items, to test with.
 * Only for a player whose read-only data "admin" is "true" (set in Game Manager), and
 * disabled unless title internal data "devToolsEnabled" is "true" — turn that off before launch.
 * args: { currency: "KB" | "free" | an item id, amount: number }
 * returns: { success, balances (changed currencies), free, items }
 */
handlers.devGrantCurrency = function (args) {
    var flags = server.GetTitleInternalData({ Keys: ["devToolsEnabled"] }).Data || {};
    if (flags.devToolsEnabled !== "true") return fail("Disabled", "Dev tools are disabled for this title");
    var me = server.GetUserReadOnlyData({ PlayFabId: currentPlayerId, Keys: ["admin"] }).Data || {};
    if (!me.admin || me.admin.Value !== "true") return fail("Disabled", "Dev tools are for admins");
    args = args || {};
    var data = readTitleJson(["currencies", "freePacks", "items"]);
    var currencies = data.currencies || {};
    var isFree = args.currency === FREE && data.freePacks;
    var isItem = !!(data.items && data.items.hasOwnProperty(args.currency));
    if (!isFree && !isItem && !currencies[args.currency]) return fail("BadCurrency", "No currency " + args.currency);
    // Never mint shared Koban from the card game: it's real currency in Yokai Idle too.
    if (args.currency === KOBAN && sharedKobanConfig()) return fail("KobanShared", "Koban is shared with Yokai Idle; add it there");
    var amount = Math.max(1, Math.min(100000, Math.floor(args.amount || 0)));
    var now = Date.now();
    var wallet = walletNow(readPlayer().wallet, currencies, data.freePacks, now);
    var balances = {};
    if (isFree) adjustFree(wallet, data.freePacks, amount, now);
    else if (isItem) wallet.i[args.currency] = (wallet.i[args.currency] || 0) + amount;
    else balances[args.currency] = wallet.b[args.currency] = (wallet.b[args.currency] || 0) + amount;
    savePlayer({ wallet: JSON.stringify(wallet) });
    return { success: true, balances: balances, free: freeInfo(wallet, data.freePacks, now), items: wallet.i };
};
