/**
 * How well the NPC plays, on top of the checklist in ai.ts:
 *
 * - `simple`: the checklist as it is (the tutorial, and the rules tests).
 * - `smart`: the checklist that minds the opponent's next attack (Auto).
 * - `best`: tries every move on copies of the battle, plays each one on for a few turns with the smart
 *   checklist on both sides, and takes the one that turns out best (every NPC opponent).
 *
 * It never cheats. Smart and best only ever see a guess (`guessed`): the opponent's hand and deck are
 * swapped for made-up ones, its own deck is shuffled, and the dice are different from the real ones.
 * `npm run battle:test` checks that hidden cards and coming dice don't change what it does.
 */
import { npcStep, readyKept, randomDeck, whoActs, type NpcOptions } from './ai';
import { guessBox, randInt, shuffle, type Rng } from './dice';
import { copying, type Battle } from './rules';
import type { Action, BattleState, InPlay, PlayerState, Side } from './types';
import { quietly } from './words';

export type NpcLevel = 'simple' | 'smart' | 'best';

/** How long `best` thinks. */
export interface Thinking {
  /** Playouts for one move at most: the same number gives the same move, whatever the device. */
  playouts?: number;
  /** Stop after this many milliseconds (the screen only: a slower phone thinks a little less). */
  ms?: number;
  /** Turns it plays on after this one. */
  turns?: number;
}
const PLAYOUTS = 200;
const TURNS = 3;
/** Moves in one turn before it stops trying things (an ability that can be used again and again). */
const MANY = 40;

const other = (p: Side): Side => (p === 0 ? 1 : 0);

// ------------------------------------------------------------------ guessing what's hidden

/** A deep copy of plain data: quicker than structuredClone, and this runs hundreds of times a move. */
function copy<T>(x: T): T {
  if (typeof x !== 'object' || x === null) return x;
  if (Array.isArray(x)) return x.map(copy) as T;
  const out: Record<string, unknown> = {};
  for (const k in x) out[k] = copy(x[k]);
  return out as T;
}

/** A copy without the log, which only grows: the checklist reads just its last line (the dice just rolled). */
function bare(s: BattleState): BattleState {
  const short = (x: BattleState): BattleState => ({ ...x, log: x.log.slice(-3) });
  return copy({ ...short(s), again: s.again && { ...s.again, after: short(s.again.after) } });
}

/** The elements this player has shown: its ki is guessed to be one of these. */
function shownElements(b: Battle, p: PlayerState): string[] {
  const inPlay = [...(p.active ? [p.active] : []), ...p.bench];
  const seen = [p.nextKi, p.ki, ...p.kiPile, ...inPlay.flatMap((ip) => ip.ki.slice(0, ip.ki.length - (ip.tempKi ?? 0)))].filter((k): k is string => !!k && b.rules.elements.includes(k));
  return [...new Set(seen)].sort();
}

/** The cards a choice is about, which whoever picks can see. */
const onShow = (s: BattleState) => new Set([...(s.choose?.cards ?? []), ...(s.choose?.ctx.cards?.ids ?? []), ...s.todo.flatMap((j) => ('ctx' in j ? (j.ctx.cards?.ids ?? []) : []))]);

/** The battle as `side` might imagine it: what it can see is right, and the rest is made up from `rng`. */
export function guessed(b: Battle, side: Side, rng: Rng): Battle {
  const g = b.at(bare(b.state));
  const s = g.state;
  const foe = other(side);
  const shown = onShow(s);
  const p = s.players[foe];
  // The opponent's setup is face down until both are ready.
  if (s.phase === 'setup' && p.ready) {
    p.hand.push(...g.inPlay(foe).map((ip) => ip.card));
    Object.assign(p, { active: null, bench: [], ready: false });
  }
  const els = shownElements(b, p);
  // A likely deck: their elements, and Clear cards that go on the yokai they have in play.
  const made = [...likelyDeck(b, els, randInt(rng, DECKS))];
  for (const ip of g.inPlay(foe)) {
    const fits = clearsFor(b, ip).filter((id) => !ip.clears.includes(id));
    if (fits.length) made.push(fits[randInt(rng, fits.length)], fits[randInt(rng, fits.length)]);
  }
  shuffle(rng, made);
  const dice = randInt(rng, 2 ** 31);
  const hide = (x: BattleState) => {
    x.rng = dice;
    const them = x.players[foe];
    if (els.length) them.kiTypes = els;
    let n = 0;
    const swap = (id: string) => (shown.has(id) ? id : made[n++ % made.length]);
    them.hand = them.hand.map(swap);
    them.deck = them.deck.map(swap);
    // Nobody starts without a yokai.
    if (x.phase === 'setup' && !them.hand.some((id) => b.def(id).kind === 'yokai')) them.hand[0] = made.find((id) => b.def(id).kind === 'yokai')!;
    // Its own deck: it knows which cards are left, not where (except the top, which a choice may have shown it).
    const { deck } = x.players[side];
    const known = s.phase === 'choose' ? 1 : 0;
    const places = deck.map((_, i) => i).filter((i) => i < deck.length - known && !shown.has(deck[i]));
    const cards = places.map((i) => deck[i]).sort();
    shuffle(rng, cards);
    places.forEach((i, j) => (deck[i] = cards[j]));
    // The omikuji box: only the sticks that came out, and the next one if it has looked.
    if (x.omikuji) {
      const { out, known, sticks } = x.omikuji;
      const next = known[side] ? sticks.at(-1)! : null;
      const box = guessBox(rng, out);
      if (next !== null) {
        const at = box.indexOf(next);
        if (at >= 0) box.splice(at, 1);
        box.push(next);
      }
      x.omikuji = { ...x.omikuji, sticks: box };
    }
  };
  hide(s);
  if (s.again) hide(s.again.after);
  return g;
}

/** Made-up decks per set of elements. Making one means going through every card, so they're kept. */
const DECKS = 24;
const likely = new WeakMap<object, Map<string, string[]>>();
function likelyDeck(b: Battle, els: string[], n: number): string[] {
  let known = likely.get(b.rules.cards);
  if (!known) likely.set(b.rules.cards, (known = new Map()));
  const key = `${els.join()} ${n}`;
  let deck = known.get(key);
  // The same seed for the same key, so a deck never depends on what was asked before.
  if (!deck) known.set(key, (deck = randomDeck(b.rules, { rng: Math.imul(n + 1, 0x9e3779b1) | 0 }, els.length ? els : undefined).deck));
  return deck;
}

/** Every Clear card that goes on this yokai by name or element (remembered for each set of cards). */
const fitting = new WeakMap<object, Map<string, string[]>>();
function clearsFor(b: Battle, ip: InPlay): string[] {
  let known = fitting.get(b.rules.cards);
  if (!known) fitting.set(b.rules.cards, (known = new Map()));
  let list = known.get(ip.card);
  if (!list) {
    const y = b.def(ip.card);
    list = Object.values(b.rules.cards).flatMap((c) => (c.kind === 'clear' && (c.fits.yokai?.includes(ip.card) || (y.kind === 'yokai' && c.fits.elements?.some((e) => e === y.element))) ? [c.id] : []));
    known.set(ip.card, list);
  }
  return list;
}

/** Random numbers for guessing. Never from the battle's own dice: only from how far along it is. */
function ownDice(b: Battle): Rng {
  const { turn, log } = b.state;
  return { rng: (Math.imul(turn + 1, 0x9e3779b1) ^ Math.imul(log.length + 7, 0x85ebca6b)) | 0 };
}

// ------------------------------------------------------------------ every move

/** Every move `side` can make now, the same cards only once. (Choices of several are cut down to single picks.) */
export function moves(b: Battle, side: Side): Action[] {
  const s = b.state;
  const me = s.players[side];
  const out: Action[] = [];
  const firstCopy = (i: number) => me.hand.indexOf(me.hand[i]) === i;
  switch (s.phase) {
    case 'setup': {
      const yokai = me.hand.map((_, i) => i).filter((i) => b.def(me.hand[i]).kind === 'yokai');
      return yokai.filter(firstCopy).map((active) => ({ t: 'setup', player: side, active, bench: yokai.filter((i) => i !== active).slice(0, b.rules.benchSize) }));
    }
    case 'pickFirst':
      return [0, 1].map((first) => ({ t: 'goFirst', player: side, first: first as Side }));
    case 'promote':
      return me.bench.map((ip) => ({ t: 'promote', player: side, to: ip.uid }));
    case 'choose': {
      const c = s.choose!;
      const ids = c.of === 'yokai' ? c.uids : c.of === 'cards' ? c.cards.map((_, i) => i).filter((i) => c.cards.indexOf(c.cards[i]) === i) : c.options.map((_, i) => i);
      if (c.min <= 1 && c.max >= 1) for (const i of ids) out.push({ t: 'choose', player: side, picks: [i] });
      if (c.min === 0) out.push({ t: 'choose', player: side, picks: [] });
      return out;
    }
    case 'over':
      return out;
  }
  const mine = b.inPlay(side);
  me.hand.forEach((id, hand) => {
    if (!firstCopy(hand)) return;
    const d = b.def(id);
    if (d.kind === 'yokai') {
      if (me.bench.length < b.rules.benchSize) out.push({ t: 'playYokai', hand });
    } else if (d.kind === 'clear') for (const target of b.clearTargets(hand)) out.push({ t: 'playClear', hand, target });
    else {
      const check = b.trainerCheck(hand);
      // A card that puts some of the hand back: the checklist picks which.
      if ('problem' in check || d.effects.some((e) => e.k === 'trim')) return;
      if (check.targets) for (const target of check.targets) out.push({ t: 'playTrainer', hand, target });
      else out.push({ t: 'playTrainer', hand });
    }
  });
  if (me.ki) for (const ip of mine) if (!b.kiProblem(ip)) out.push({ t: 'attachKi', target: ip.uid });
  for (const ip of mine) for (const { card } of b.abilitiesOf(ip)) {
    const check = b.abilityCheck(ip, card);
    if ('problem' in check) continue;
    if (check.pick) for (const pick of check.pick.uids) out.push({ t: 'useAbility', target: ip.uid, pick, card });
    else out.push({ t: 'useAbility', target: ip.uid, card });
  }
  if (!('problem' in b.realmCheck())) out.push({ t: 'useRealm' });
  if (!b.retreatProblem()) for (const ip of me.bench) out.push({ t: 'retreat', to: ip.uid });
  for (const ip of mine) if (b.yokaiOf(ip).decoy && (ip !== me.active || me.bench.length)) out.push({ t: 'discardDecoy', target: ip.uid });
  b.attacksOf(me.active!).forEach((atk, index) => {
    if (b.attackProblem(index)) return;
    const rows = copying(atk) ? b.copyable(atk)!.map((x) => ({ atk: x.attack, copy: { uid: x.uid, index: x.index } })) : [{ atk, copy: undefined }];
    for (const row of rows) {
      const pick = b.attackTargets(row.atk);
      for (const target of pick ? pick.uids : [undefined]) out.push({ t: 'attack', index, ...(row.copy && { copy: row.copy }), ...(target !== undefined && { target }) });
    }
  });
  out.push({ t: 'endTurn' });
  return out;
}

// ------------------------------------------------------------------ how a battle stands

/** How likely `side` is to win from here, 0 to 1: a rough guess from points, and what each has in play. */
function standing(b: Battle, side: Side): number {
  const s = b.state;
  if (s.phase === 'over') return s.winner === null ? 0.5 : s.winner === side ? 1 : 0;
  const worth = (p: Side) => {
    const me = s.players[p];
    let v = me.points * 100 + Math.min(me.hand.length, 7) * 5 - (me.bench.length ? 0 : 40);
    for (const ip of b.inPlay(p)) {
      if (b.yokaiOf(ip).decoy) {
        v += 5;
        continue;
      }
      const left = Math.max(0, b.hpLeft(ip));
      // Ki past what its attacks use is worth little.
      const ki = ip.ki.length - (ip.tempKi ?? 0);
      const useful = Math.min(ki, Math.max(0, ...b.attacksOf(ip).map((a) => a.cost.length)));
      v += 12 + left / 4 - (1 - left / Math.max(1, b.maxHp(ip))) * 20 * b.worth(ip);
      v += useful * 14 + (ki - useful) * 2 + ip.clears.length * 18 + ip.gear.length * 6 - (ip === me.active ? ip.conditions.length * 8 : 0);
    }
    return v;
  };
  return 1 / (1 + Math.exp((worth(other(side)) - worth(side)) / 90));
}

// ------------------------------------------------------------------ thinking

const SMART: NpcOptions = { smart: true };

/** Makes the move on a copy of `from`, plays on with the checklist for `turns` more turns, and says how that stands. */
function playOut(b: Battle, from: BattleState, side: Side, action: Action, turns: number): number {
  const g = b.at(copy(from));
  const s = g.state;
  const until = s.turn + turns;
  g.act(action);
  for (let i = 0; i < 400 && s.phase !== 'over' && (s.turn <= until || s.phase !== 'play'); i++) g.act(npcStep(g, SMART));
  return standing(g, side);
}

interface Try {
  action: Action;
  scores: number[];
  sum: number;
}

/** Looks for the best move a little at a time: each `next()` is one playout, and the last returns the move. `next(true)`: time's up. */
function* search(b: Battle, side: Side, how: Thinking): Generator<void, Action, boolean> {
  const { playouts = PLAYOUTS, turns = TURNS } = how;
  const rng = ownDice(b);
  const first = guessed(b, side, rng);
  const usual = npcStep(first, SMART);
  const key = JSON.stringify(usual);
  const tries: Try[] = [usual, ...moves(first, side).filter((a) => JSON.stringify(a) !== key)].map((action) => ({ action, scores: [], sum: 0 }));
  if (tries.length === 1) return usual;
  const worlds: BattleState[] = [first.state];
  const mean = (t: Try) => t.sum / Math.max(1, t.scores.length);
  const rounds = Math.ceil(Math.log2(tries.length));
  let left = playouts;
  let open = tries;
  let stop = false;
  // Every move gets the same few guesses; the better half goes on to more of them, until two are left.
  while (left > 0 && !stop) {
    const each = Math.max(3, Math.floor(playouts / rounds / open.length));
    const from = open[0].scores.length;
    for (let w = from; w < from + each && left > 0 && !stop; w++) {
      worlds[w] ??= guessed(b, side, rng).state;
      // Always the whole row, so every move has been tried on the same guesses.
      for (const t of open) {
        let score = 0;
        try {
          score = playOut(b, worlds[w], side, t.action, turns);
        } catch {
          // Not allowed after all, or the guess made no sense: no good for this move.
        }
        t.scores.push(score);
        t.sum += score;
        left--;
        stop = (yield) || stop;
      }
    }
    if (open.length === 2 || stop) break;
    open = [...open].sort((x, y) => mean(y) - mean(x)).slice(0, Math.max(2, Math.ceil(open.length / 2)));
    // The checklist's own move always stays in, to compare with.
    if (!open.includes(tries[0])) open[open.length - 1] = tries[0];
  }
  const best = open.reduce((x, y) => (mean(y) > mean(x) ? y : x));
  if (best === tries[0]) return usual;
  // Away from the checklist's move only when it's better by more than luck.
  const diff = best.scores.map((x, i) => x - tries[0].scores[i]);
  const gain = diff.reduce((n, x) => n + x, 0) / diff.length;
  const spread = Math.sqrt(diff.reduce((n, x) => n + (x - gain) ** 2, 0)) / diff.length;
  return gain > spread * 0.5 ? best.action : usual;
}

/** Moves made this turn in each battle: see MANY. */
const madeThisTurn = new WeakMap<Battle, { turn: number; n: number }>();
function tooMany(b: Battle): boolean {
  let m = madeThisTurn.get(b);
  if (!m || m.turn !== b.state.turn) madeThisTurn.set(b, (m = { turn: b.state.turn, n: 0 }));
  return ++m.n > MANY;
}

/** The move, or the simple checklist's if the real battle doesn't allow it (a guess was wrong about something hidden). */
function allowed(b: Battle, a: Action, opts: NpcOptions): Action {
  try {
    quietly(() => b.at(copy(b.state)).act(a));
    return a;
  } catch {
    return npcStep(b, opts);
  }
}

/** The next move of whoever has to act, all in one go (tests). */
export function think(b: Battle, level: NpcLevel, how: Thinking = {}, opts: NpcOptions = {}): Action {
  const side = whoActs(b);
  if (level === 'simple' || side === null) return npcStep(b, opts);
  const ready = readyKept(b);
  if (ready) return ready;
  // The smart checklist, going by what it can see.
  if (level === 'smart' || tooMany(b)) return allowed(b, quietly(() => npcStep(guessed(b, side, ownDice(b)), SMART)), opts);
  const run = search(b, side, how);
  for (;;) {
    const r = quietly(() => run.next(false));
    if (r.done) return allowed(b, r.value, opts);
  }
}

/** The same for the screen: it thinks in short bursts, so nothing on it stutters. */
export async function thinkAlong(b: Battle, level: NpcLevel, how: Thinking = {}, opts: NpcOptions = {}): Promise<Action> {
  const side = whoActs(b);
  if (level !== 'best' || side === null || readyKept(b)) return think(b, level, how, opts);
  if (tooMany(b)) return think(b, 'smart', how, opts);
  const run = search(b, side, how);
  const end = performance.now() + (how.ms ?? Infinity);
  for (;;) {
    const pause = performance.now() + 8;
    while (performance.now() < pause) {
      const r = quietly(() => run.next(performance.now() > end));
      if (r.done) return allowed(b, r.value, opts);
    }
    await new Promise((done) => setTimeout(done, 0));
  }
}
