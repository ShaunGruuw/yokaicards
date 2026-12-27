/**
 * The NPC's checklist: picks one action at a time for whoever has to move. Simple and readable on
 * purpose (bench yokai, Clear cards, useful Items and Supplies, ki where it's needed, then the best
 * attack). As it is, it's the tutorial's NPC; with `smart` it also looks at what the opponent can do
 * next turn and at its odds of a knock-out. think.ts builds on that: Auto, and the NPC that looks ahead.
 */
import { DIE_RANGE, handOf, random, randInt, shuffle, type Rng } from './dice';
import { Battle, STUCK, canPay, copying, scaled } from './rules';
import { ANY, type Ability, type Action, type AttackDef, type BattleRules, type Effect, type InPlay, type Roll, type Side } from './types';

const other = (p: Side): Side => (p === 0 ? 1 : 0);
const chance = (r: Roll) => {
  const sides = r.die === '2d6' ? 6 : DIE_RANGE[r.die][1];
  if (r.die === '2d6') {
    let ok = 0;
    for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) if (a + b >= r.min && a + b <= r.max) ok++;
    return ok / 36;
  }
  return Math.max(0, Math.min(sides, r.max) - Math.max(1, r.min) + 1) / sides;
};

/** Who has to act now (null when the battle is over). */
export function whoActs(b: Battle): Side | null {
  const s = b.state;
  if (s.phase === 'over') return null;
  if (s.phase === 'setup') return s.players[0].ready ? 1 : 0;
  if (s.phase === 'promote') return s.promote!.players[0];
  if (s.phase === 'pickFirst') return s.chooser ?? 0;
  if (s.phase === 'choose') return s.choose!.player;
  return s.current;
}

/** How the NPC plays. */
export interface NpcOptions {
  /** Minds the opponent's next attack and the odds of its own (think.ts). Left out: the simple checklist. */
  smart?: boolean;
  /** Whether it may play an Item or Supply (a tutorial). */
  plays?: (cardId: string) => boolean;
}

/** The NPC's next action for whoever has to act (see whoActs). */
export function npcStep(b: Battle, opts: NpcOptions = {}): Action {
  const s = b.state;
  const side = whoActs(b);
  if (side === null) throw new Error('The battle is over.');
  if (s.phase === 'setup') return setupAction(b, side);
  if (s.phase === 'promote') return { t: 'promote', player: side, to: opts.smart ? smartPromote(b, side) : bestPromote(b, side) };
  // Three tied rolls for first: the NPC (or Auto) takes the first turn itself.
  if (s.phase === 'pickFirst') return { t: 'goFirst', player: side, first: side };
  if (s.phase === 'choose') return { t: 'choose', player: side, picks: choicePicks(b, side) };
  return playAction(b, side, opts);
}

/** The NPC's kept die is always ready: it's only used where it helps. */
export function readyKept(b: Battle): Action | null {
  const { phase, players, current } = b.state;
  return phase === 'play' && players[current].kept !== undefined && !players[current].keptReady ? { t: 'readyKept', on: true } : null;
}

function setupAction(b: Battle, side: Side): Action {
  const hand = b.state.players[side].hand;
  const yokai = hand.map((id, i) => ({ d: b.def(id), i })).filter((x) => x.d.kind === 'yokai');
  // The sturdiest yokai goes Active.
  yokai.sort((x, y) => (y.d.kind === 'yokai' ? y.d.hp : 0) - (x.d.kind === 'yokai' ? x.d.hp : 0));
  return { t: 'setup', player: side, active: yokai[0].i, bench: yokai.slice(1, 1 + b.rules.benchSize).map((x) => x.i) };
}

function bestPromote(b: Battle, side: Side): number {
  const bench = b.state.players[side].bench;
  const score = (ip: InPlay) => (b.yokaiOf(ip).decoy ? -1000 : 0) + bestAttackScore(b, ip, side) + (b.maxHp(ip) - ip.damage) / 10;
  return [...bench].sort((x, y) => score(y) - score(x))[0].uid;
}

// ------------------------------------------------------------------ the smart checklist's extras

/** Looks at the battle as if this yokai were in its player's Active spot. `look` must not change anything. */
function asActive<T>(b: Battle, side: Side, ip: InPlay, look: () => T): T {
  const p = b.state.players[side];
  const { active, bench } = p;
  if (active === ip) return look();
  p.active = ip;
  p.bench = [...(active ? [active] : []), ...bench.filter((x) => x !== ip)];
  try {
    return look();
  } finally {
    p.active = active;
    p.bench = bench;
  }
}

/**
 * The chance that the next omikuji is a Misfortune, a Blessing or a Great Blessing, as a player would guess it: what a
 * usual box holds, less what came out. Never by looking inside. Someone who has seen the next stick is sure of it.
 */
function omikujiOdds(b: Battle, side: Side): [number, number, number] {
  const box = b.state.omikuji;
  if (box?.known[side]) return [0, 1, 2].map((f) => (box.sticks.at(-1) === f ? 1 : 0)) as [number, number, number];
  const left = [2.5, 4.4, 2].map((n, f) => Math.max(0.4, n - (box?.out[f] ?? 0)));
  const all = left[0] + left[1] + left[2];
  return left.map((n) => n / all) as [number, number, number];
}

/** What stopping after each stick is worth on average: the best of drawing 1, 2… up to `max` sticks. */
function pushOdds([bad, good, great]: [number, number, number], e: Extract<Effect, { k: 'pushLuck' }>, drawn = 0, sum = 0): number {
  const go = (n: number) => (drawn + 1 >= e.max ? n : Math.max(n, pushOdds([bad, good, great], e, drawn + 1, n)));
  return good * go(sum + e.good) + great * go(sum + e.great);
}

/** Chinchirorin: what the best player gets on average with this many rolls left. */
const handWorth = new Map<string, number>();
function chinchirorinWorth(e: Extract<Effect, { k: 'chinchirorin' }>, rolls: number): number {
  if (rolls <= 0) return 0;
  const key = [e.per, e.big, e.hurt, rolls].join();
  const known = handWorth.get(key);
  if (known !== undefined) return known;
  const next = chinchirorinWorth(e, rolls - 1);
  let sum = 0;
  for (let i = 0; i < 216; i++) {
    const { hand, n } = handOf([1 + (i % 6), 1 + (Math.floor(i / 6) % 6), 1 + Math.floor(i / 36)], e);
    // What it does to itself counts for half, as in expected().
    sum += hand === '123' ? -e.hurt / 2 : Math.max(n, next);
  }
  handWorth.set(key, sum / 216);
  return sum / 216;
}

/** The Kitsune Die: each way it can lie, as damage and healing. Healing only counts for damage it has. */
const faceWorth = (attacker: InPlay | null, dmg: number, heal: number) => dmg + Math.min(heal, attacker?.damage ?? 0) * 0.6;

/** What the Tanuki Die is worth on average, as the opponent's last die. */
function tanukiWorth(b: Battle, side: Side, attacker: InPlay, per: number): number {
  const as = b.state.players[other(side)].lastDie;
  if (as?.conditions) return 10;
  if (as?.elements) return 5;
  const faces = as?.amounts ?? as?.twoFaced;
  if (faces) return faces.reduce((n, x, i) => n + (as?.twoFaced ? faceWorth(attacker, x, faces[faces.length - 1 - i]) : x), 0) / faces.length;
  // One face in n, for n times as much.
  return per;
}

/** Can its Active use an attack this turn that draws an omikuji? */
const drawsStick = (b: Battle, side: Side) => {
  const A = b.state.players[side].active;
  return !!A && b.attacksOf(A).some((a, i) => !b.attackProblem(i) && within(a.effects).some((e) => e.k === 'omikuji' || e.k === 'pushLuck'));
};

const ROLLS = new Set<Effect['k']>(['omikuji', 'onRoll', 'rollTable', 'perRoll', 'weightedDie', 'daruma', 'tanukiDie', 'rollUntilFail', 'allRoll', 'eachRoll']);

/** The damage an attack can do, with the chance of each (from its dice). What it can't work out counts as the average. */
function damageOdds(b: Battle, atk: AttackDef, attacker: InPlay, side: Side): [number, number][] {
  const average = (): [number, number][] => [[expected(b, atk, attacker, side), 1]];
  const rolls = atk.effects.filter((e) => ROLLS.has(e.k));
  if (rolls.length !== 1) return average();
  const e = rolls[0];
  // The same attack with the roll settled one way: what expected() makes of that is close to exact.
  const as = (effects: Effect[], damage = atk.damage) => expected(b, { ...atk, damage, effects: atk.effects.flatMap((x) => (x === e ? effects : [x])) }, attacker, side);
  switch (e.k) {
    case 'onRoll': {
      const c = chance(e.roll);
      return [[as(e.then), c], [as(e.else ?? []), 1 - c]];
    }
    case 'rollTable': {
      const bands = e.bands.map((x): [number, number] => [as(x.then), chance(x.roll)]);
      return [...bands, [as([]), Math.max(0, 1 - bands.reduce((n, [, p]) => n + p, 0))]];
    }
    case 'perRoll': {
      const dice = e.dice + b.moreDice(attacker, atk.id);
      const c = chance(e.roll);
      const out: [number, number][] = [];
      let ways = 1;
      for (let k = 0; k <= dice; k++) {
        out.push([as([], e.per * k), ways * c ** k * (1 - c) ** (dice - k)]);
        ways = (ways * (dice - k)) / (k + 1);
      }
      return out;
    }
    case 'omikuji':
      return omikujiOdds(b, side).map((p, f): [number, number] => [as(e.by[f]), p]);
    case 'weightedDie': {
      const faces = b.weightedFaces(attacker, atk.id, e);
      return faces.map((n): [number, number] => [n ? as([], n) : 0, 1 / faces.length]);
    }
    case 'daruma': {
      const c = (attacker.eyes?.[atk.id] ?? 0) >= 2 ? 1 : chance(e.roll);
      return [[as([], atk.damage + e.n), c], [as([]), 1 - c]];
    }
    case 'tanukiDie': {
      const last = b.state.players[other(side)].lastDie;
      if (last?.conditions || last?.elements) break;
      const faces = last?.amounts ?? last?.twoFaced;
      if (faces) return faces.map((n): [number, number] => [as([], atk.damage + n), 1 / faces.length]);
      const top = DIE_RANGE[last?.die ?? 'd6'][1];
      return [[as([], atk.damage + e.per * top), 1 / top], [as([]), 1 - 1 / top]];
    }
    case 'rollUntilFail': {
      const c = Math.min(chance(e.roll), 0.9);
      return Array.from({ length: 9 }, (_, k): [number, number] => [as([], e.per * k), k === 8 ? c ** 8 : c ** k * (1 - c)]);
    }
    case 'allRoll': {
      const c = chance(e.roll) ** e.dice;
      return [[as([], atk.damage + e.n), c], [as([]), 1 - c]];
    }
  }
  return average();
}

/** The chance that an attack does at least this much. */
const oddsOf = (b: Battle, atk: AttackDef, attacker: InPlay, side: Side, hp: number) => damageOdds(b, atk, attacker, side).reduce((n, [dmg, p]) => n + (dmg >= hp ? p : 0), 0);

/**
 * How likely the opponent's Active is to knock this yokai out next turn, if it's the Active one. Only
 * what's on the table counts: the ki and Clear cards in play, and the next ki, which is shown.
 */
function danger(b: Battle, side: Side, ip: InPlay): number {
  const foe = b.state.players[other(side)];
  const from = foe.active;
  if (!from || from.conditions.some((c) => STUCK.includes(c))) return 0;
  const ki = b.kiOf(from, foe.nextKi ? [...from.ki, foe.nextKi] : from.ki);
  return asActive(b, side, ip, () => Math.max(0, ...b.attacksOf(from).map((a) => (canPay(ki, a.cost) ? oddsOf(b, a, from, other(side), b.hpLeft(ip)) : 0))));
}

/** What this yokai's best attack is worth now as the Active: damage, and points for a likely knock-out. */
function strikeValue(b: Battle, side: Side, ip: InPlay): { value: number; ko: number } {
  const foe = b.state.players[other(side)].active;
  const none = { value: 0, ko: 0 };
  if (!foe || b.yokaiOf(ip).decoy || ip.cantAttackUntil >= b.state.turn || ip.conditions.some((c) => STUCK.includes(c))) return none;
  const hp = b.hpLeft(foe);
  return asActive(b, side, ip, () =>
    b.attacksOf(ip).reduce((best, a) => {
      if (!canPay(b.kiOf(ip), a.cost)) return best;
      const ko = oddsOf(b, a, ip, side, hp);
      const value = Math.min(expected(b, a, ip, side), hp + 20) + ko * prize(b, side, b.worth(foe));
      return value > best.value ? { value, ko } : best;
    }, none),
  );
}

/** How good it is to have this yokai in the Active spot at the end of the turn. */
function standValue(b: Battle, side: Side, ip: InPlay): number {
  const { value, ko } = strikeValue(b, side, ip);
  // A knock-out takes away what would have hit back.
  return value - danger(b, side, ip) * (1 - ko * 0.7) * prize(b, other(side), b.worth(ip)) + Math.min(b.hpLeft(ip), 150) / 10 - (b.yokaiOf(ip).decoy ? 20 : 0);
}

function smartPromote(b: Battle, side: Side): number {
  const { bench } = b.state.players[side];
  const score = new Map(bench.map((ip) => [ip, standValue(b, side, ip)]));
  return [...bench].sort((x, y) => score.get(y)! - score.get(x)!)[0].uid;
}

/** Where this turn's ki does the most good, or null. */
function smartKi(b: Battle, side: Side, k: string, all: InPlay[]): InPlay | null {
  const A = b.state.players[side].active;
  let best: InPlay | null = null;
  let top = 0;
  for (const ip of all) {
    const rows = b.attacksOf(ip);
    const now = Math.max(0, ...rows.map((a) => (missing(b.kiOf(ip), a.cost) ? 0 : expected(b, a, ip, side))));
    // Ki on one that's about to go is lost, unless it pays for an attack now.
    const doomed = ip === A ? danger(b, side, ip) : 0;
    let score = 0;
    for (const a of rows) {
      const after = missing(b.kiOf(ip, [...ip.ki, k]), a.cost);
      if (after >= missing(b.kiOf(ip), a.cost)) continue;
      const more = Math.max(0, expected(b, a, ip, side) - now);
      score = Math.max(score, after ? ((more + 5) / (1 + after)) * (1 - doomed) : (more + 10) * (ip === A ? 1.6 : 0.9));
    }
    if (ip === A) score *= 1.15;
    if (score > top) [best, top] = [ip, score];
  }
  return best;
}

/**
 * Which yokai to go for, best first: the ones `hit` damage knocks out (most points first), then the
 * least HP left for each point they're worth.
 */
function byPrize(b: Battle, uids: number[], hit = 0): number[] {
  const score = (uid: number) => {
    const ip = b.find(0, uid) ?? b.find(1, uid)!;
    const left = b.maxHp(ip) - ip.damage;
    return left <= hit ? -b.worth(ip) : left / b.worth(ip);
  };
  return [...uids].sort((x, y) => score(x) - score(y));
}

/** How much a player wants these points: a lot, and above all the ones that win. */
const prize = (b: Battle, side: Side, points: number) => points * 100 + (points && b.state.players[side].points + points >= b.rules.pointsToWin ? 1000 : 0);

/** Effects nobody wants on their own yokai or cards. */
const HARMS = new Set<Effect['k']>(['strike', 'discardYokai', 'condition', 'selfDamage', 'abilityHit', 'hitFoe', 'snipe', 'snipeBench', 'hitOwnBench', 'discardDefenderKi', 'stripGear']);

/** Damage these do to the yokai they're on, at the end of a turn. */
const later = (effects: Effect[]) => effects.reduce((n, e) => n + (e.k === 'faint' ? 1000 : e.k === 'selfDamage' ? e.n : 0), 0);

/** Every effect in a list, and the ones inside them. */
const within = (effects: Effect[]): Effect[] => effects.flatMap((e) => [e, ...('then' in e && e.then ? within(e.then) : []), ...(e.k === 'chooseOne' ? e.options.flatMap((o) => within(o.then)) : []), ...(e.k === 'rollTable' ? e.bands.flatMap((x) => within(x.then)) : []), ...(e.k === 'omikuji' ? e.by.flatMap(within) : [])]);

/** The most damage it would do if it had these ki. */
const bestWith = (b: Battle, ip: InPlay, side: Side, ki: string[]) => Math.max(0, ...b.attacksOf(ip).map((a) => (canPay(b.kiOf(ip, ki), a.cost) ? expected(b, a, ip, side) : 0)));

/** Is one of its attacks still short of ki that these would pay for? */
const needsKi = (b: Battle, ip: InPlay, ki: string[]) => b.attacksOf(ip).some((a) => missing(b.kiOf(ip), a.cost) > missing(b.kiOf(ip, [...ip.ki, ...ki]), a.cost));

/** Would this ki from its Ki Well get one of its yokai closer to an attack? */
const kiHelps = (b: Battle, side: Side, ki: string | null) => !!ki && b.inPlay(side).some((ip) => !b.yokaiOf(ip).decoy && !b.kiProblem(ip) && needsKi(b, ip, [ki]));

/** Would these temporary ki let its Active make a better attack this turn (with the ki in its Ki Well too)? They're gone after it. */
function tempHelps(b: Battle, side: Side, ki: string[]): boolean {
  const { active: A, ki: well } = b.state.players[side];
  if (!A || b.yokaiOf(A).decoy) return false;
  const now = well && !b.kiProblem(A) ? [...A.ki, well] : A.ki;
  // Only ki may be what's missing: not when it's Asleep, say.
  const rows = b.attacksOf(A).filter((_, i) => [null, 'Not enough ki.'].includes(b.attackProblem(i)));
  const best = (all: string[]) => Math.max(0, ...rows.map((a) => (canPay(b.kiOf(A, all), a.cost) ? expected(b, a, A, side) : 0)));
  return best([...now, ...ki]) > best(now);
}

/** Does it want this Benched yokai in the Active spot instead (with these ki)? */
function wantsIn(b: Battle, side: Side, ip: InPlay, ki = ip.ki): boolean {
  const { active } = b.state.players[side];
  if (!active || b.yokaiOf(ip).decoy) return false;
  const [now, then] = [bestAttackScore(b, active, side), bestWith(b, ip, side, ki)];
  return then > now || (then === now && then > 0 && b.hpLeft(active) * 2 < b.hpLeft(ip));
}

/** Do some of these yokai's attacks roll dice, and can it use one now? */
const rollsDice = (b: Battle, side: Side) => {
  const A = b.state.players[side].active!;
  const dice = new Set<Effect['k']>(['daruma', 'tanukiDie', 'onRoll', 'rollTable', 'perRoll', 'rollUntilFail', 'allRoll', 'eachRoll', 'rollKiBench']);
  return b.attacksOf(A).some((a, i) => !b.attackProblem(i) && within(a.effects).some((e) => dice.has(e.k)));
};

/**
 * Is an Item's or Supply's choice worth it, going by what happens to what's picked? The rules have
 * seen that there's something to pick (trainerCheck); choicePicks picks it.
 */
function choiceHelps(b: Battle, side: Side, e: Extract<Effect, { k: 'choose' }>): boolean {
  const me = b.state.players[side];
  const opp = b.state.players[other(side)];
  const A = me.active!;
  const all = within(e.then);
  if (e.pick.of === 'cards') {
    const bench = all.some((x) => x.k === 'moveCards' && x.to === 'bench');
    // Filling the opponent's Bench: only for something weak to knock out, never to save them from having none.
    if (bench && e.pick.side === 'theirs') return opp.bench.length > 0 && bestAttackScore(b, A, side) >= 30;
    return !bench || me.bench.length < b.rules.benchSize;
  }
  const uids = b.group(side, e.pick.group).map((ip) => ip.uid);
  const list = uids.map((uid) => b.find(0, uid) ?? b.find(1, uid)!);
  const canAttack = b.attacksOf(A).some((_, i) => !b.attackProblem(i));
  return all.every((x) => {
    switch (x.k) {
      case 'stripGear':
        return uids.some((uid) => !b.find(side, uid));
      case 'heal':
        // Losing ki for it: only when it's badly hurt.
        return list.some((ip) => (all.some((y) => y.k === 'discardKi') ? ip.damage * 2 >= b.maxHp(ip) : ip.damage >= Math.min(x.n, 20)));
      case 'wellKi':
      case 'pileKi':
        return list.some((ip) => needsKi(b, ip, Array<string>(x.n ?? 1).fill(x.element ?? ANY)));
      case 'attachNextKi':
        // This turn's ki goes on first.
        return !me.ki && list.some((ip) => needsKi(b, ip, [me.nextKi]));
      case 'endTurn':
        return !canAttack;
      case 'pullIn':
        return !opp.active || byPrize(b, [opp.active.uid, ...uids], bestAttackScore(b, A, side))[0] !== opp.active.uid;
      case 'switchSelf':
        return list.some((ip) => wantsIn(b, side, ip));
      case 'gatherKi':
        // Theirs: ki that goes with a yokai about to be knocked out.
        if (x.to === 'foe') return !!opp.active && bestAttackScore(b, A, side) >= b.hpLeft(opp.active);
        return list.some((ip) => ip !== A && needsKi(b, A, ip.ki.filter((k) => !x.element || k === x.element)));
      case 'takeBack':
        return list.some((ip) => ip.damage * 2 >= b.maxHp(ip));
      case 'clearSelf':
        return me.deck.some((id) => b.def(id).kind === 'clear');
      default:
        return true;
    }
  });
}

/** Is this ability worth using now? The rules allow it already (abilityCheck). */
function abilityHelps(b: Battle, side: Side, ip: InPlay, ability: Ability): boolean {
  const me = b.state.players[side];
  const opp = b.state.players[other(side)];
  const A = me.active!;
  const all = within(ability.effects);
  /** Does it help what it gives ki or power to? */
  const useful = (e: Effect): boolean => {
    switch (e.k) {
      // Only instead of attacking: playAction comes back to it.
      case 'endTurn':
        return false;
      case 'condition':
        return e.to === 'self' || !opp.active?.conditions.includes(e.c);
      case 'switchOpponent':
        return trainerTarget(b, side, [e], null) !== false;
      case 'switchIn':
        return wantsIn(b, side, ip);
      case 'switchSelf':
        return me.bench.some((x) => wantsIn(b, side, x));
      case 'gatherKi': {
        // To the Active, or to itself when it's the one that fights.
        if (e.to === 'self' && ip !== A) return false;
        const on = e.on.spot === 'target' ? { side: 'mine' as const, spot: 'bench' as const } : e.on;
        const ki = b.group(side, on, ip.uid).filter((x) => x !== A).flatMap((x) => x.ki.filter((k) => !e.element || k === e.element));
        return needsKi(b, A, e.n === undefined ? ki : ki.slice(0, e.n));
      }
      case 'tempKi':
        return (e.to === 'active' || ip === A) && tempHelps(b, side, Array<string>(e.n).fill(e.element));
      case 'moveDamage':
        // From one that's hurt enough to matter, if it can take it.
        return b.group(side, e.on.spot === 'target' ? { side: 'mine' } : e.on, ip.uid).some((x) => x !== ip && x.damage >= 30 && Math.min(x.damage, e.n ?? x.damage) < b.hpLeft(ip));
      case 'selfDamage':
        return b.hpLeft(ip) > e.n + 20 && all.every((x) => (x.k !== 'wellKi' || needsKi(b, ip, Array<string>(x.n).fill(x.element ?? ''))) && (x.k !== 'pileKi' || needsKi(b, ip, x.element ? [x.element] : [])));
      case 'lasting':
        return e.for !== 'turn' || (ip !== A && b.group(side, e.on).includes(A) && bestAttackScore(b, A, side) > 0);
      case 'discardYokai':
        return me.bench.length > 1;
      case 'choose':
        // A card to pay with: one it can spare.
        return e.pick.of !== 'cards' || e.pick.zone !== 'hand' || e.pick.side !== 'mine' || me.hand.length > 2;
      case 'peekOmikuji':
        return drawsStick(b, side);
      case 'draw':
        return me.deck.length > 0 && me.hand.length < b.rules.handLimit;
      case 'makeCard':
        return me.hand.length < b.rules.handLimit;
      default:
        return true;
    }
  };
  return all.every(useful);
}

/** The picks for state.choose: rough, by what happens to them next. */
function choicePicks(b: Battle, side: Side): number[] {
  const c = b.state.choose!;
  // Rolling again: only when nothing succeeded.
  if (b.state.again) {
    // An omikuji put back: only a Misfortune.
    const stick = b.state.log.at(-1)?.omikuji;
    if (stick) return [stick.fortune === 0 && !stick.saved ? 1 : 0];
    const dice = b.state.log.at(-1)?.rolls ?? [];
    // The Element Die has no success: keep an element it can use.
    if (dice[0]?.elements) return [kiHelps(b, side, dice[0].elements[dice[0].faces[0] - 1]) ? 0 : 1];
    return [dice.some((r) => r.ok && r.who === side) ? 0 : 1];
  }
  if (c.effect.k === 'chooseOne') {
    const { options } = c.effect;
    // The next stick, which it has just seen: shaken away if it's a Misfortune.
    const shake = options.findIndex((o) => o.then.some((e) => e.k === 'shakeOmikuji'));
    if (shake >= 0) return [b.state.omikuji?.known[side] && b.state.omikuji.sticks.at(-1) === 0 ? shake : options.length - 1 - shake];
    // One more stick: when what it could add is worth the risk to what it has.
    const more = options.findIndex((o) => o.then.some((e) => e.k === 'pushLuck'));
    const push = options[more]?.then[0];
    if (push?.k === 'pushLuck') {
      const have = b.state.done.luck ?? 0;
      return [pushOdds(omikujiOdds(b, side), push, push.drawn ?? 0, have) > have ? more : options.length - 1 - more];
    }
    // Chinchirorin and the Kitsune Die: the most damage on average, or enough to knock out; healing counts too.
    if (options.some((o) => o.then.some((e) => e.k === 'bank' || e.k === 'chinchirorin'))) {
      const { active } = b.state.players[side];
      const foe = b.state.players[other(side)].active;
      const hp = foe ? b.hpLeft(foe) : Infinity;
      const worth = options.map(({ then }) => {
        const [e, next] = then;
        if (e.k === 'chinchirorin') return e.dice ? handOf(e.dice, e).n : chinchirorinWorth(e, e.rolls - (e.rolled ?? 0));
        const n = e.k === 'bank' ? (e.n ?? 0) : 0;
        return (n >= hp ? 1000 : 0) + faceWorth(active, n, next?.k === 'healSelf' ? next.n : 0);
      });
      return [worth.indexOf(Math.max(...worth))];
    }
    // Which ki goes to its Active: one it needs.
    if (options.every((o) => o.then.some((e) => e.k === 'gatherKi' && e.to === 'active'))) return [Math.max(0, options.findIndex((o) => needsKi(b, b.state.players[side].active!, [o.label])))];
    // An Item or Supply: the first one that does some good.
    if (c.ctx.as === 'card') {
      const top = b.state.players[side].deck.at(-1);
      const good = options.findIndex((o) => (o.then.some((e) => e.k === 'shuffleDeck') ? !!top && b.def(top).kind !== 'yokai' : !o.then.length || trainerTarget(b, side, o.then, null) !== false));
      return [Math.max(0, good)];
    }
    // Not a condition the other side has already.
    const foe = b.state.players[other(side)].active;
    // It only leaves play when it's badly hurt and another can take its place.
    const me = b.state.players[side];
    const stays = !me.active || !me.bench.length || me.active.damage * 2 < b.maxHp(me.active);
    const self = me.bench.find((ip) => ip.uid === c.ctx.self);
    const no = (e: Effect, _: number, all: Effect[]) =>
      (e.k === 'condition' && foe?.conditions.includes(e.c)) ||
      (e.k === 'shuffleSelf' && stays) ||
      (e.k === 'switchOpponent' && trainerTarget(b, side, [e], null) === false) ||
      (e.k === 'switchIn' && !!self && !wantsIn(b, side, self, all.some((x) => x.k === 'gatherKi') ? b.inPlay(side).flatMap((ip) => ip.ki) : self.ki)) ||
      (e.k === 'oppShuffleDraw' && b.state.players[other(side)].hand.length <= b.count(side, { of: 'toWin', side: 'theirs' }));
    return [Math.max(0, c.effect.options.findIndex((o) => !within(o.then).some(no)))];
  }
  const { pick, then } = c.effect;
  const left = (uid: number) => {
    const ip = b.find(0, uid) ?? b.find(1, uid)!;
    return b.maxHp(ip) - ip.damage;
  };
  if (pick.of === 'yokai') {
    // Gear: only the opponent's, their Active's first.
    const theirs = c.uids.filter((uid) => !b.find(side, uid));
    if (then.some((e) => e.k === 'stripGear') && theirs.length) return theirs.slice(0, c.max);
    const mine = !!b.find(side, c.uids[0]);
    const active = b.state.players[side].active?.uid;
    // Theirs: the best one to knock out. Its own: the Active, or the sturdiest if it will hurt.
    if (!mine) return byPrize(b, c.uids, then.reduce((n, e) => n + (e.k === 'abilityHit' || e.k === 'strike' ? e.n : e.k === 'markSpot' ? later(e.then) : 0), 0)).slice(0, c.max);
    // Moving ki about could go on for ever: it leaves them where they are.
    if (then.some((e) => e.k === 'shiftKi')) return [];
    if (then.some((e) => e.k === 'discardYokai')) {
      // One it can do without: the weakest, and never its last.
      const bench = b.state.players[side].bench;
      return c.min || bench.length > 1 ? [...c.uids].sort((x, y) => left(x) - left(y)).slice(0, 1) : [];
    }
    // Out of play: the one nearest to being knocked out.
    if (then.some((e) => e.k === 'takeBack')) return [...c.uids].sort((x, y) => left(x) / b.maxHp(b.find(side, x)!) - left(y) / b.maxHp(b.find(side, y)!)).slice(0, c.max);
    const ki = then.flatMap((e) => (e.k === 'pileKi' && e.to === 'target' && e.element ? Array<string>(e.n ?? 1).fill(e.element) : e.k === 'willKi' ? (e.ki ?? []) : e.k === 'wellKi' && e.element ? Array<string>(e.n).fill(e.element) : c.ki ? [c.ki] : []));
    const score = (uid: number) => {
      if (then.some((e) => HARMS.has(e.k))) return left(uid);
      const ip = b.find(side, uid)!;
      if (within(then).some((e) => e.k === 'heal')) return ip.damage;
      // Who comes in, whose ki goes to the Active, and whose damage this one can take.
      if (then.some((e) => e.k === 'switchSelf')) return c.ctx.as === 'ability' || c.ctx.as === 'card' ? bestAttackScore(b, ip, side) * 1e3 + left(uid) : left(uid);
      if (then.some((e) => e.k === 'gatherKi')) return ip.ki.length * 1e3 - left(uid);
      if (then.some((e) => e.k === 'moveDamage' && e.to === 'foe')) return ip.damage;
      if (then.some((e) => e.k === 'moveDamage')) return ip.damage < left(c.ctx.self ?? uid) ? ip.damage : -ip.damage;
      // Ki: where it gets an attack closest to ready.
      const gain = ki.length ? Math.max(0, ...b.attacksOf(ip).map((a) => missing(b.kiOf(ip), a.cost) - missing(b.kiOf(ip, [...ip.ki, ...ki]), a.cost))) : 0;
      return ki.length ? gain * 1e4 + (uid === active ? 1e3 : 0) + left(uid) : uid === active ? 1e6 : left(uid);
    };
    return [...c.uids].sort((x, y) => score(y) - score(x)).slice(0, c.max);
  }
  // Cards it gives up: the ones it can't play now first. Cards it gets: yokai, then Clear cards.
  const own = (pick.side === 'mine' ? c.ctx.side : other(c.ctx.side)) === side;
  const gives = own && then.some((e) => e.k === 'moveCards' && (pick.zone === 'hand' || e.to === 'discard'));
  const order = ['yokai', 'clear', 'supply', 'item', 'gear'];
  const worth = (i: number) => order.length - order.indexOf(b.def(c.cards[i]).kind);
  // Onto the opponent's Bench: one, the easiest to knock out.
  if (!own && then.some((e) => e.k === 'moveCards' && e.to === 'bench')) {
    const hp = (i: number) => {
      const d = b.def(c.cards[i]);
      return d.kind === 'yokai' ? d.hp / d.points : 0;
    };
    return c.cards.map((_, i) => i).sort((x, y) => hp(x) - hp(y)).slice(0, 1);
  }
  // The top of the opponent's deck: what helps them least comes first.
  const worst = !own && then.some((e) => e.k === 'moveCards' && e.to === 'deckTop');
  return c.cards
    .map((_, i) => i)
    .sort((x, y) => (gives || worst ? worth(x) - worth(y) : worth(y) - worth(x)) || x - y)
    .slice(0, c.max);
}

/** Cost entries the ki don't cover yet. */
function missing(ki: string[], cost: string[]): number {
  const left = [...ki];
  let miss = 0;
  for (const c of cost) {
    if (c === ANY) continue;
    const i = left.indexOf(c);
    if (i < 0) miss++;
    else left.splice(i, 1);
  }
  return miss + Math.max(0, cost.filter((c) => c === ANY).length - left.length);
}

/** Expected damage of an attack (rough: the NPC's guess, not the rule). */
function expected(b: Battle, atk: AttackDef, attacker: InPlay, side: Side): number {
  const me = b.state.players[side];
  const opp = b.state.players[other(side)];
  let dmg = atk.damage;
  let factor = 1;
  const walk = (effects: Effect[], p: number) => {
    for (const e of effects) {
      switch (e.k) {
        case 'onRoll': {
          const c = chance(e.roll);
          walk(e.then, p * c);
          if (e.else) walk(e.else, p * (1 - c));
          break;
        }
        case 'rollTable':
          for (const band of e.bands) walk(band.then, p * chance(band.roll));
          break;
        case 'omikuji':
          omikujiOdds(b, side).forEach((c, f) => walk(e.by[f], p * c));
          break;
        case 'pushedDamage': {
          const push = atk.effects.flatMap((x) => (x.k === 'first' ? x.then : [])).find((x) => x.k === 'pushLuck');
          if (push?.k === 'pushLuck') dmg = pushOdds(omikujiOdds(b, side), push);
          for (const x of atk.effects.flatMap((y) => (y.k === 'first' ? y.then : []))) {
            if (x.k === 'chinchirorin') dmg = chinchirorinWorth(x, x.rolls);
            else if (x.k === 'twoFaced') dmg = x.faces.reduce((n, _, i) => n + Math.max(...[i, x.faces.length - 1 - i].map((j) => faceWorth(attacker, x.faces[j], x.faces[x.faces.length - 1 - j]))), 0) / x.faces.length;
          }
          break;
        }
        case 'daruma':
          dmg += e.n * p * ((attacker.eyes?.[atk.id] ?? 0) >= 2 ? 1 : chance(e.roll) + 0.1);
          break;
        case 'tanukiDie':
          dmg += tanukiWorth(b, side, attacker, e.per) * p;
          break;
        case 'candle':
          if (!b.state.candle) dmg += 12 * p;
          break;
        case 'nothing':
          factor -= p;
          break;
        case 'if':
          walk(b.test(side, e.test, attacker.uid) ? e.then : (e.else ?? []), p);
          break;
        case 'per':
          walk(scaled(e.then, b.count(side, e.count, attacker.uid)), p);
          break;
        case 'bonus':
          dmg += e.n * p;
          break;
        case 'damage':
          dmg = e.n;
          break;
        case 'perRoll':
          dmg = e.per * (e.dice + b.moreDice(attacker, atk.id)) * chance(e.roll);
          if (e.min !== undefined) walk(e.then ?? [], p * Math.min(1, (e.dice * chance(e.roll)) / e.min) * 0.7);
          break;
        case 'weightedDie': {
          const faces = b.weightedFaces(attacker, atk.id, e);
          dmg = faces.reduce((x, y) => x + y, 0) / faces.length;
          break;
        }
        case 'rollUntilFail': {
          const c = Math.min(chance(e.roll), 0.9);
          dmg = (e.per * c) / (1 - c);
          break;
        }
        case 'eachRoll': {
          const dice = typeof e.dice === 'number' ? e.dice + b.moreDice(attacker, atk.id) : b.count(side, e.dice, attacker.uid);
          const c = chance(e.roll);
          walk(scaled(e.then ?? [], e.until ? Math.min(c, 0.9) / (1 - Math.min(c, 0.9)) : dice * c), p);
          // Exactly k successes.
          let ways = 1;
          e.by?.forEach((then, k) => {
            walk(then, p * ways * c ** k * (1 - c) ** (dice - k));
            ways = (ways * (dice - k)) / (k + 1);
          });
          break;
        }
        case 'repeat':
          walk(scaled(e.then, b.count(side, e.count, attacker.uid)), p);
          break;
        case 'extraKi':
          if (b.kiOf(attacker).filter((k) => k === e.element).length - atk.cost.filter((k) => k === e.element).length >= e.extra) walk(e.then, p);
          break;
        // What it does first usually pays for more damage: a guess.
        case 'first':
          if (e.then.some((x) => x.k === 'stripGear' || x.k === 'pushLuck' || x.k === 'chinchirorin' || x.k === 'twoFaced')) break;
          dmg += 30 * p;
          break;
        case 'strike':
          dmg += e.n * p;
          break;
        case 'hitGroup': {
          const n = (g: 'mine' | 'theirs') => (e.on.side === 'both' || e.on.side === g ? b.group(side, { ...e.on, side: g }, attacker.uid).length : 0);
          dmg += ((n('theirs') - n('mine')) * e.n * p) / 2;
          break;
        }
        case 'knockOutFoe':
          if (opp.active) dmg += b.hpLeft(opp.active) * p;
          break;
        case 'setHp':
          if (opp.active) dmg += Math.max(0, b.hpLeft(opp.active) - (e.n ?? b.hpLeft(opp.active) / 2)) * p * 0.8;
          break;
        case 'secondAttack':
          dmg += e.n * p;
          break;
        case 'returnNewestClear':
          if (opp.active?.clears.length) dmg += 30 * p;
          break;
        case 'discardRealm':
          if (b.state.realm) dmg += 20 * p;
          break;
        case 'copyRandomAttack': {
          const pool = b.randomAttacks(side);
          if (pool.length) dmg = pool.reduce((n, a) => n + a.damage, 0) / pool.length;
          else dmg = 0;
          break;
        }
        case 'ifKnockedOut':
          if (opp.active && dmg >= b.hpLeft(opp.active)) walk(e.then, p);
          break;
        case 'discardKi':
          dmg += (e.on.side === 'theirs' ? 8 : -5) * p;
          break;
        case 'healGroup':
          dmg += b.group(side, e.on, attacker.uid).filter((ip) => ip.damage).length * 5 * p;
          break;
        case 'wellKi':
          dmg += 8 * e.n * p;
          break;
        case 'lockCards':
        case 'changeKi':
        case 'clearSelf':
        case 'stripGear':
        case 'moveCards':
          dmg += 5 * p;
          break;
        case 'shuffleSelf':
          // With nobody to take its place, that loses.
          dmg -= me.bench.length ? 30 * p : 1e4;
          break;
        case 'extraKiBonus':
          if (b.kiOf(attacker).filter((k) => k === e.element).length - atk.cost.filter((k) => k === e.element).length >= e.extra) dmg += e.bonus;
          break;
        case 'allRoll':
          dmg += e.n * chance(e.roll) ** e.dice;
          break;
        case 'randomHits':
          dmg += (e.n * e.times) / Math.max(1, b.inPlay(other(side)).length);
          break;
        case 'snipeBench':
          if (opp.bench.length) dmg += e.n * p;
          break;
        case 'shuffleAway':
          dmg += 60 * p;
          break;
        case 'rollKiBench':
          if (me.bench.some((ip) => b.is(ip, e.element))) dmg += 20;
          break;
        case 'attachKiSelf':
        case 'draw':
        case 'drawYokai':
        case 'weakenNextTurn':
          dmg += 5;
          break;
        case 'snipe':
          dmg += e.n * p;
          break;
        case 'condition':
          dmg += (e.to === 'self' ? -10 : 10) * p;
          break;
        case 'randomCondition':
        case 'chooseOne':
          dmg += 10 * p;
          break;
        case 'sealAttack':
          dmg += 5 * p;
          break;
        case 'choose':
          if (e.pick.of === 'cards' || b.group(side, e.pick.group, attacker.uid).length) walk(scaled(e.then, e.pick.of === 'yokai' ? (e.pick.n ?? 1) : 1), p);
          break;
        case 'markSpot':
          dmg += Math.min(60, later(e.then) / 2) * p;
          break;
        case 'lasting':
          // Getting ready for a bigger attack next turn: worth it once, for an attack that does damage.
          if (e.for === 'myTurn' && e.on.spot === 'self' && e.then.some((x) => x.k === 'power' && !x.attack)) {
            if (!b.attackPower(attacker, atk) && b.attacksOf(attacker).some((a) => a.damage && canPay(b.kiOf(attacker), a.cost))) dmg += 20 * p;
            break;
          }
          dmg += e.then.reduce((n, x) => n + (x.k === 'when' && later(x.then) ? later(x.then) / 2 : e.on.side === 'theirs' ? 10 : x.k === 'noAttack' ? (x.attack ? -5 : -15) : 'n' in x && typeof x.n === 'number' && x.n < 0 ? -5 : 5), 0) * p;
          break;
        case 'selfDamage':
          dmg -= (e.n / 2) * p;
          break;
      }
    }
  };
  walk(atk.effects, 1);
  if (opp.active && dmg > 0) {
    const { weakness } = b.yokaiOf(opp.active);
    if (weakness && b.is(attacker, weakness)) {
      const base = b.yokaiOf(attacker).weaknessBonus ?? b.rules.weaknessBonus;
      const doubled = b.doublesWeakness(attacker);
      dmg += base * (doubled ? 2 : 1);
    }
    dmg += me.boostAll + b.attackPower(attacker, atk);
  }
  return Math.max(0, dmg * Math.max(0, factor));
}

function bestAttackScore(b: Battle, ip: InPlay, side: Side): number {
  return Math.max(0, ...b.attacksOf(ip).map((a) => (canPay(b.kiOf(ip), a.cost) ? expected(b, a, ip, side) : 0)));
}

function playAction(b: Battle, side: Side, opts: NpcOptions): Action {
  const ready = readyKept(b);
  if (ready) return ready;
  const s = b.state;
  const me = s.players[side];
  const opp = s.players[other(side)];
  const A = me.active!;

  // 1. Yokai onto the Bench.
  if (me.bench.length < b.rules.benchSize) {
    const i = me.hand.findIndex((id) => b.def(id).kind === 'yokai');
    if (i >= 0) return { t: 'playYokai', hand: i };
  }

  // 2. Clear cards (Active first).
  for (let i = 0; i < me.hand.length; i++) {
    const targets = b.clearTargets(i);
    if (!targets.length) continue;
    if (opts.smart && targets.length > 1) {
      // The one that's readiest to use it, and not about to be knocked out.
      const score = (uid: number) => {
        const ip = b.find(side, uid)!;
        return ip.ki.length * 20 + b.hpLeft(ip) / 10 + (ip === A ? 35 - 60 * danger(b, side, ip) : 0);
      };
      return { t: 'playClear', hand: i, target: [...targets].sort((x, y) => score(y) - score(x))[0] };
    }
    return { t: 'playClear', hand: i, target: targets.includes(A.uid) ? A.uid : targets[0] };
  }

  // 3. Abilities.
  for (const { ip, ability, card } of b.inPlay(side).flatMap((x) => b.abilitiesOf(x).map((a) => ({ ip: x, ...a })))) {
    const check = b.abilityCheck(ip, card);
    if ('problem' in check) continue;
    const { effects } = ability;
    if (check.pick) {
      // The best one to knock out.
      const hit = effects.reduce((n, e) => n + (e.k === 'abilityHit' ? e.n : 0), 0);
      const pick = byPrize(b, check.pick.uids, hit)[0];
      // Pulling one in is only worth it for a better one to knock out than the Active.
      const pulls = effects.some((e) => e.k === 'pullIn');
      if (!pulls || (opp.active && byPrize(b, [opp.active.uid, pick])[0] === pick)) return { t: 'useAbility', target: ip.uid, pick, card };
      continue;
    }
    if (abilityHelps(b, side, ip, ability)) return { t: 'useAbility', target: ip.uid, card };
  }

  // Use the shared Realm once per turn when its button can help.
  const realmUse = b.realmCheck();
  if (!('problem' in realmUse) && trainerTarget(b, side, realmUse.effects, null) !== false) return { t: 'useRealm' };

  // Set a Realm when the shared spot is empty; don't replace one just to trade passive effects blindly.
  if (!s.realm) {
    for (let i = 0; i < me.hand.length; i++) {
      if (b.def(me.hand[i]).kind === 'realm' && !('problem' in b.trainerCheck(i))) return { t: 'playTrainer', hand: i };
    }
  }

  // 4. Items and Supplies that help now.
  for (let i = 0; i < me.hand.length; i++) {
    const d = b.def(me.hand[i]);
    if (d.kind !== 'item' && d.kind !== 'supply' && d.kind !== 'gear') continue;
    if (opts.plays && !opts.plays(me.hand[i])) continue;
    const check = b.trainerCheck(i);
    if ('problem' in check) continue;
    const trim = d.effects.find((e) => e.k === 'trim');
    if (trim && trim.k === 'trim') {
      // Only cards it can't play now go back.
      const spare = me.hand.map((id, j) => ({ d: b.def(id), j })).filter(({ d: x, j }) => j !== i && (x.kind === 'clear' ? !b.clearTargets(j).length : x.kind !== 'yokai' && 'problem' in b.trainerCheck(j)));
      if (spare.length < trim.n) continue;
      return { t: 'playTrainer', hand: i, cards: spare.slice(0, trim.n).map((x) => x.j) };
    }
    const target = trainerTarget(b, side, d.effects, check.targets);
    if (target === false) continue;
    return target === null ? { t: 'playTrainer', hand: i } : { t: 'playTrainer', hand: i, target };
  }

  // 5. This turn's ki: where it gets an attack closest to ready (Active first).
  if (me.ki) {
    const k = me.ki;
    const gain = (ip: InPlay) => {
      const rows = b.attacksOf(ip);
      if (!rows.length) return -1;
      return Math.max(...rows.map((a) => missing(b.kiOf(ip), a.cost) - missing(b.kiOf(ip, [...ip.ki, k]), a.cost)));
    };
    const open = b.inPlay(side).filter((ip) => !b.yokaiOf(ip).decoy && !b.kiProblem(ip));
    // Not where it can't go, or where it does harm.
    const all = open.filter((ip) => !b.kiHurts(ip));
    const best = (opts.smart ? smartKi(b, side, k, all) : null) ?? all.find((ip) => gain(ip) > 0) ?? all.find((ip) => b.yokaiOf(ip).element === k) ?? all[0];
    if (best) return { t: 'attachKi', target: best.uid };
  }

  // 6. Retreat when the Active can't do anything and a Benched yokai can.
  if (!opts.smart && !b.retreatProblem() && !b.attacksOf(A).some((_, i) => !b.attackProblem(i))) {
    const ready = me.bench.find((ip) => !b.yokaiOf(ip).decoy && bestAttackScore(b, ip, side) > 0);
    if (ready) return { t: 'retreat', to: ready.uid };
  }
  // The smart one also steps back from a knock-out, or lets in one that hits better, if that's worth the ki.
  if (opts.smart && !b.retreatProblem()) {
    let to: InPlay | null = null;
    let top = standValue(b, side, A) + 10 + 12 * b.retreatCost();
    for (const ip of me.bench) {
      if (b.yokaiOf(ip).decoy) continue;
      const value = standValue(b, side, ip);
      if (value > top) [to, top] = [ip, value];
    }
    if (to) return { t: 'retreat', to: to.uid };
  }

  // 7. The best attack.
  let best: { action: Action; score: number } | null = null;
  const hpLeft = b.maxHp(A) - A.damage;
  const oppHp = opp.active ? b.maxHp(opp.active) - opp.active.damage : 0;
  /** The points this attack takes: the Active, and one it picks. */
  const takes = (atk: AttackDef, score: number, target: number | null) => {
    const hit = atk.effects.reduce((n, e) => n + (e.k === 'snipe' || e.k === 'snipeBench' ? e.n : 0), 0);
    const picked = hit && target !== null && target !== opp.active?.uid ? b.find(other(side), target) : undefined;
    let points = 0;
    if (opts.smart) {
      const more = me.morePoints.reduce((n, m) => n + (b.called(A, m.names) ? m.n : 0), 0);
      const ko = opp.active ? oddsOf(b, atk, A, side, oppHp + (picked ? hit : 0)) * prize(b, side, b.worth(opp.active) + more) : 0;
      return ko + (picked && b.hpLeft(picked) <= hit ? prize(b, side, b.worth(picked)) : 0);
    }
    if (opp.active && score - (picked ? hit : 0) >= oppHp) points += b.worth(opp.active) + me.morePoints.reduce((n, m) => n + (b.called(A, m.names) ? m.n : 0), 0);
    if (picked && b.maxHp(picked) - picked.damage <= hit) points += b.worth(picked);
    return prize(b, side, points);
  };
  b.attacksOf(A).forEach((atk, index) => {
    if (b.attackProblem(index)) return;
    const copies = copying(atk);
    if (copies) {
      for (const { uid, index: ci, attack: c } of b.copyable(atk)!) {
        if ((!copies.copy.free && !canPay(b.kiOf(A), c.cost)) || copying(c)) continue;
        const target = pickTarget(b, c);
        if (target === false) continue;
        let score = expected(b, c, A, side);
        score += takes(c, score, target);
        if (copies.roll) score *= chance(copies.roll);
        if (!best || score > best.score) best = { action: { t: 'attack', index, copy: { uid, index: ci }, ...(target === null ? {} : { target }) }, score };
      }
      return;
    }
    let score = expected(b, atk, A, side);
    const self = atk.effects.find((e) => e.k === 'selfDamage');
    const target = pickTarget(b, atk);
    if (target === false) return;
    // Knocking itself out too gives its own points away.
    const dies = self && self.k === 'selfDamage' && self.n >= hpLeft;
    if (dies && score < oppHp) score = -1;
    else score += takes(atk, score, target) - (dies ? prize(b, other(side), b.worth(A)) : 0);
    if (!best || score > best.score) best = { action: { t: 'attack', index, ...(target === null ? {} : { target }) }, score };
  });
  const chosen = best as { action: Action; score: number } | null;
  if (chosen && chosen.score >= 0) return chosen.action;

  // 8. With no attack to make, an ability that ends the turn costs nothing.
  for (const ip of b.inPlay(side)) {
    const last = b.abilitiesOf(ip).find((a) => a.ability.effects.some((e) => e.k === 'endTurn') && !('problem' in b.abilityCheck(ip, a.card)));
    if (last && !b.kiProblem(ip)) return { t: 'useAbility', target: ip.uid, card: last.card };
  }
  return { t: 'endTurn' };
}

/**
 * The yokai an attack should pick (see Battle.attackTargets): a uid, null when it needs no pick, or
 * false when it has nothing to pick. Sniping: the one it knocks out (for the most points), else the Active.
 */
function pickTarget(b: Battle, atk: AttackDef): number | null | false {
  const pick = b.attackTargets(atk);
  if (!pick) return null;
  if (!pick.uids.length) return false;
  // Its own Benched yokai: the one with the most HP left.
  if (atk.effects.some((e) => e.k === 'hitOwnBench' || e.k === 'switchSelf')) {
    const left = (uid: number) => {
      const ip = b.find(pick.side, uid)!;
      return b.maxHp(ip) - ip.damage;
    };
    return [...pick.uids].sort((x, y) => left(y) - left(x))[0];
  }
  const snipe = atk.effects.find((e) => e.k === 'snipe' || e.k === 'snipeBench');
  if (snipe && (snipe.k === 'snipe' || snipe.k === 'snipeBench')) {
    const ko = byPrize(b, pick.uids, snipe.n).find((uid) => {
      const ip = b.find(pick.side, uid)!;
      return b.maxHp(ip) - ip.damage <= snipe.n;
    });
    const active = b.state.players[pick.side].active?.uid;
    return ko ?? (active !== undefined && pick.uids.includes(active) ? active : pick.uids[0]);
  }
  return pick.uids[0];
}

/** A yokai uid to play the card on, null to play it with no target, or false to keep it. */
function trainerTarget(b: Battle, side: Side, effects: Effect[], targets: number[] | null): number | null | false {
  const s = b.state;
  const me = s.players[side];
  const opp = s.players[other(side)];
  const A = me.active!;
  const pick = (prefer: (ip: InPlay) => number) => {
    const list = (targets ?? []).map((uid) => b.find(side, uid)!).sort((x, y) => prefer(y) - prefer(x));
    return list[0]?.uid ?? false;
  };
  const canAttack = b.attacksOf(A).some((_, i) => !b.attackProblem(i));
  for (const e of effects) {
    switch (e.k) {
      // The rules have checked it (trainerCheck); what comes next decides.
      case 'needs':
        break;
      case 'skipClear':
        return pick((ip) => (ip === A ? 1 : 0));
      case 'healGroup':
        return b.group(side, e.on).some((ip) => ip.damage >= 20) ? null : false;
      case 'gatherKi':
        return e.to === 'active' && needsKi(b, A, b.group(side, e.on).filter((ip) => ip !== A).flatMap((ip) => ip.ki.filter((k) => !e.element || k === e.element))) ? null : false;
      case 'tempKi':
        return e.to === 'active' && tempHelps(b, side, Array<string>(e.n).fill(e.element)) ? null : false;
      case 'pileKi':
        return e.to === 'active' && needsKi(b, A, Array<string>(e.n ?? 1).fill(e.element ?? ANY)) ? null : false;
      case 'spreadPile':
        return b.group(side, e.on).some((ip) => needsKi(b, ip, me.kiPile)) ? null : false;
      case 'stripGear': {
        const on = (who: 'mine' | 'theirs') => (e.on.side === 'both' || e.on.side === who ? b.group(side, { ...e.on, side: who }).reduce((n, ip) => n + ip.gear.length, 0) : 0);
        return on('theirs') > on('mine') ? null : false;
      }
      case 'discardKi':
      case 'discardDown':
      case 'arrange':
      case 'reveal':
        return null;
      case 'redrawHands':
        // It can't use much of what it holds (this card is one of them).
        return me.hand.length > 2 && opp.hand.length > 0 ? null : false;
      case 'shuffleHand':
        return opp.hand.length >= me.hand.length ? null : false;
      case 'sureRoll':
        return rollsDice(b, side) ? null : false;
      case 'onRoll':
        return trainerTarget(b, side, e.then, targets) !== false || (e.else && trainerTarget(b, side, e.else, targets) !== false) ? null : false;
      case 'omikuji':
        // What a Blessing or better does; a Misfortune is the risk.
        return e.by.slice(1).some((then) => trainerTarget(b, side, then, targets) !== false) ? null : false;
      case 'tieOmikuji':
        return !me.tied && drawsStick(b, side) ? null : false;
      // It plays by what came out of the box, so counting what's left wouldn't change what it does.
      case 'countOmikuji':
        return false;
      case 'luckyCharm': {
        const draws = (ip: InPlay) => b.attacksOf(ip).some((a) => within(a.effects).some((x) => x.k === 'omikuji' || x.k === 'pushLuck'));
        const uid = pick((ip) => (draws(ip) ? 1000 : 0) + (ip === A ? 40 : 0));
        return typeof uid === 'number' && draws(b.find(side, uid)!) ? uid : false;
      }
      case 'rollTable':
        return e.bands.some((band) => trainerTarget(b, side, band.then, targets) !== false) ? null : false;
      case 'eachRoll':
      case 'repeat':
        return e.then?.length ? trainerTarget(b, side, e.then, targets) : false;
      case 'discardDefenderKi':
        return opp.active?.ki.length ? null : false;
      case 'draw':
        return me.hand.length + e.n <= b.rules.handLimit && me.deck.length > 0 ? null : false;
      case 'drawYokai':
        return me.deck.some((id) => b.def(id).kind === 'yokai') && me.hand.length < b.rules.handLimit ? null : false;
      case 'borrowSupply':
        return (e.zone === 'hand' ? opp.hand : opp.deck).some((id) => b.def(id).kind === 'supply') ? null : false;
      // Only to get a ki it can use in place of one it can't.
      case 'cycleKi':
      case 'swapKi':
        return !kiHelps(b, side, me.ki) && kiHelps(b, side, me.nextKi) ? null : false;
      // A new one takes the old one's place: only for a low one.
      case 'keepDie':
        return me.kept === undefined || me.kept <= 3 ? null : false;
      case 'elementDie':
        return !kiHelps(b, side, me.ki) && b.rules.elements.some((k) => kiHelps(b, side, k)) ? null : false;
      case 'pickNextKi':
        return !kiHelps(b, side, me.nextKi) && (e.to ? [e.to] : me.kiTypes).some((k) => kiHelps(b, side, k)) ? null : false;
      case 'tradeHandCard':
        return me.hand.length > 0 && me.deck.some((id) => e.kinds.includes(b.def(id).kind)) ? null : false;
      case 'heal': {
        const ill = (ip: InPlay) => ip.conditions.some((c) => e.cure?.includes(c));
        const hurt = (targets ?? []).map((uid) => b.find(side, uid)!).filter((ip) => ip.damage >= Math.min(e.n, 20) || ill(ip));
        return hurt.length ? pick((ip) => ip.damage + (ip === A ? 5 : 0) + (ill(ip) ? 30 : 0)) : false;
      }
      case 'decoy': {
        // One that only takes its own Clear cards: is there one to come?
        const comesToLife = () => {
          const card = me.hand.find((id) => { const d = b.def(id); return d.kind === 'item' && d.effects.includes(e); });
          return !!card && [...me.hand, ...me.deck].some((id) => { const d = b.def(id); return d.kind === 'clear' && !!d.fits.yokai?.includes(card); });
        };
        return me.bench.length < 1 || (e.slots && me.bench.length < b.rules.benchSize && (!e.ownClears || comesToLife())) ? null : false;
      }
      case 'rollAttachKi':
      case 'attachKiTo':
        return pick((ip) => (ip === A ? 1 : 0));
      case 'condition':
        return opp.active && !opp.active.conditions.includes(e.c) ? null : false;
      case 'lasting': {
        const on = b.group(side, e.on);
        if (e.for !== 'turn') return on.length ? null : false;
        // For this turn: only if the Active has it, and it makes a difference to an attack.
        if (!on.includes(A)) return false;
        const helps = (x: Effect) =>
          x.k === 'attackCost' ? !canAttack && !A.conditions.some((c) => STUCK.includes(c)) && b.attacksOf(A).some((a) => missing(b.kiOf(A), a.cost) <= Math.min(-x.n, a.cost.filter((c) => c === ANY).length))
          : x.k === 'power' ? canAttack && (!x.to || (!!opp.active && b.matches(opp.active, x.to)))
          : x.k === 'moreHits' ? b.attacksOf(A).some((a, i) => a.id === x.attack && !b.attackProblem(i))
          : canAttack;
        return e.then.some(helps) ? null : false;
      }
      case 'boostAll':
        return canAttack ? null : false;
      case 'boostNamed':
        return canAttack && b.called(A, e.names) ? null : false;
      case 'morePoints':
        // Only for a knock-out this turn.
        return canAttack && b.called(A, e.names) && opp.active && bestAttackScore(b, A, side) >= b.maxHp(opp.active) - opp.active.damage ? null : false;
      case 'returnActive':
        return A.damage * 2 >= b.maxHp(A) ? null : false;
      case 'switchOpponent':
        return opp.active && opp.active.ki.length >= 2 ? null : false;
      case 'moveBenchKi':
        return me.bench.some((ip) => ip.ki.includes(e.element)) ? null : false;
      case 'retreatDiscount': {
        // Only when it makes a wanted retreat affordable (see step 6 in playAction).
        const wants = !canAttack && me.bench.some((ip) => !b.yokaiOf(ip).decoy && bestAttackScore(b, ip, side) > 0);
        const short = b.retreatProblem() === 'Not enough ki to retreat.' && b.kiOf(A).length >= b.retreatCost() - e.n;
        return wants && short ? null : false;
      }
      case 'oppShuffleDraw':
        return opp.hand.length > e.n + 1 ? null : false;
      case 'revealOppHand':
      case 'lookTop':
      case 'attachKiFromPile':
      case 'rollDiscardKi':
      case 'healActiveKeep':
      case 'cureActive':
      case 'healCure':
        return null;
      case 'discardRealm':
        return b.state.realm && b.state.realm.owner !== side ? null : false;
      case 'moveKi':
        return canAttack ? false : pick((ip) => ip.ki.length);
      // Both Actives get what the Status Die shows: only worth it when this turn's attack is lost anyway
      // (Asleep, Paralyzed or Frozen would stop it), or when its own Active can't be affected.
      case 'statusDice':
        return opp.active && (!canAttack || b.immunities(A) === 'all') ? null : false;
      // A ward never hurts.
      case 'wardDice':
        return null;
      // A duel can only help (a tie or a loss does nothing, unless the card says otherwise).
      case 'contest':
        return e.else?.length ? false : trainerTarget(b, side, e.then, targets) === false ? false : null;
      // One Doom die at a time on their Active.
      case 'doom':
        return opp.active && !opp.active.doom ? null : false;
      case 'rollDrawItem':
        return me.hand.length < b.rules.handLimit && me.deck.some((id) => b.def(id).kind === 'item') ? null : false;
      case 'spinHands':
        return opp.hand.length >= me.hand.length ? null : false;
      case 'reviveOpp':
        // Never when knocking out their last yokai would win.
        return opp.bench.length ? null : false;
      case 'healLoseKi':
        return (targets ?? []).some((uid) => b.find(side, uid)!.damage >= e.n) ? pick((ip) => ip.damage) : false;
      case 'clearFromDeck':
      case 'rollKiBench':
        return pick((ip) => (ip === A ? 1 : 0));
      case 'drawTo':
        return me.hand.length - 1 < (e.n === 'theirs' ? opp.hand.length : e.n) && me.deck.length > 0 ? null : false;
      // trainerCheck has seen that there's something to pick.
      case 'choose':
        return choiceHelps(b, side, e) ? null : false;
      case 'chooseOne':
        return e.options.some((o) => !o.then.length || trainerTarget(b, side, o.then, null) !== false) ? null : false;
      case 'if':
        // Only when it does something now; what that is decides whether to play it.
        return b.test(side, e.test) ? trainerTarget(b, side, e.then, targets) : e.else ? trainerTarget(b, side, e.else, targets) : false;
      case 'per':
        return b.count(side, e.count) ? trainerTarget(b, side, scaled(e.then, b.count(side, e.count)), targets) : false;
      // Gear: the Active, then the sturdiest. Never a decoy.
      case 'when':
      case 'aura':
      case 'power':
      case 'retreatCost':
      case 'attackCost':
      case 'armor':
      case 'hpUp':
      case 'immune':
      case 'resist':
      case 'veil':
      case 'freeRetreat':
      case 'noDamage':
      case 'ward':
      case 'endure': {
        const uid = pick((ip) => (b.yokaiOf(ip).decoy ? -1000 : b.maxHp(ip) + (ip === A ? 40 : 0)));
        return b.yokaiOf(b.find(side, uid)!).decoy ? false : uid;
      }
    }
  }
  return false;
}

const KI_CHANGES: ReadonlySet<Effect['k']> = new Set<Effect['k']>(['cycleKi', 'swapKi', 'pickNextKi', 'elementDie']);

/**
 * A random legal deck for tests and for the NPC: 1 element (sometimes 2), its yokai and Clear
 * cards, then Items and Supplies. `elements` picks them instead.
 */
export function randomDeck(rules: BattleRules, rng: Rng, elements?: string[], maxCopies = 2): { deck: string[]; kiTypes: string[] } {
  const all = Object.values(rules.cards);
  const withYokai = rules.elements.filter((el) => all.some((c) => c.kind === 'yokai' && c.element === el));
  let els = elements?.length ? elements : [];
  if (!els.length) {
    const pool = [...withYokai];
    shuffle(rng, pool);
    els = pool.slice(0, random(rng) < 0.7 ? 1 : 2);
  }
  const deck: string[] = [];
  const add = (id: string, copies: number) => {
    const c = rules.cards[id];
    const cap = c.kind === 'yokai' && c.points > 1 ? 1 : maxCopies;
    for (let i = 0; i < copies && deck.length < rules.deckSize && deck.filter((x) => rules.cards[x].name === c.name).length < cap; i++) deck.push(id);
  };
  const yokai = all.filter((c) => c.kind === 'yokai' && (els.includes(c.element ?? '') || els.includes(c.element2 ?? '')));
  shuffle(rng, yokai);
  for (const y of yokai) if (deck.length < 9) add(y.id, maxCopies);
  // Now and then, a decoy whose Clear cards match (one that comes to life).
  const living = all.filter((c) => c.kind === 'item' && c.effects.some((e) => e.k === 'decoy' && e.slots) && all.some((x) => x.kind === 'clear' && els.includes(x.element ?? '') && x.fits.yokai?.includes(c.id)));
  if (living.length && random(rng) < 0.4) add(living[randInt(rng, living.length)].id, maxCopies);
  // Clear cards that fit a yokai in the deck (by id or element).
  const inDeck = new Set(deck);
  const clears = all.filter(
    (c) =>
      c.kind === 'clear' &&
      els.includes(c.element ?? '') &&
      (c.fits.yokai?.some((id) => inDeck.has(id)) || c.fits.elements?.some((e) => yokai.some((y) => inDeck.has(y.id) && y.kind === 'yokai' && y.element === e))),
  );
  shuffle(rng, clears);
  for (const c of clears) {
    if (deck.length >= 14 || c.kind !== 'clear') continue;
    // A Clear II brings the Clear I it goes on.
    if (c.after && !c.after.some((id) => deck.includes(id))) {
      const under = c.after.find((id) => rules.cards[id]);
      if (!under) continue;
      add(under, 1 + randInt(rng, maxCopies));
    }
    add(c.id, 1 + randInt(rng, maxCopies));
  }
  // Then up to two Clear cards that go on any yokai: there are many, so they never crowd out a yokai's own.
  // A Clear II only where a yokai has the second row, and a Clear I is there to go under it.
  const rows = Math.max(0, ...yokai.filter((y) => inDeck.has(y.id)).map((y) => (y.kind === 'yokai' ? y.clearSlots : 0)));
  // One with no element costs only Any ki, so it suits every deck.
  const open = all.filter((c) => c.kind === 'clear' && (c.element === null || els.includes(c.element)) && !c.fits.yokai && !c.fits.elements && !c.after);
  shuffle(rng, open);
  let opened = 0;
  for (const c of open) {
    if (opened >= 2 || deck.length >= 16 || c.kind !== 'clear') break;
    if (c.stage > rows || (c.stage === 2 && !deck.some((id) => { const d = rules.cards[id]; return d.kind === 'clear' && d.stage === 1 && !d.fits.yokai && !d.fits.elements; }))) continue;
    add(c.id, 1);
    opened++;
  }
  const names = new Set(deck.map((id) => rules.cards[id].name));
  const trainers = all.filter((c) => {
    if (c.kind !== 'item' && c.kind !== 'supply' && c.kind !== 'gear' && c.kind !== 'realm') return false;
    // With one type of ki there's nothing to change it to.
    if (els.length === 1 && c.kind !== 'realm' && c.effects.some((e) => KI_CHANGES.has(e.k))) return false;
    // Cards that name yokai only go in decks that have one of them.
    const named = [...(c.needs?.names ?? [])].concat(c.effects.flatMap((e) => ('names' in e ? (e.names ?? []) : e.k === 'lasting' ? (e.on.names ?? []) : e.k === 'choose' && e.pick.of === 'yokai' ? (e.pick.group.names ?? []) : [])));
    const element = c.effects.map((e) => ('element' in e ? e.element : e.k === 'lasting' ? e.on.element : undefined)).find(Boolean) ?? c.needs?.element;
    return (!named.length || named.some((n) => names.has(n))) && (!element || els.includes(element));
  });
  shuffle(rng, trainers);
  for (const t of trainers) add(t.id, maxCopies);
  // Still short (few trainers fit): fill with whatever is left.
  for (const c of [...yokai, ...clears, ...all]) add(c.id, maxCopies);
  return { deck: deck.slice(0, rules.deckSize), kiTypes: els };
}
