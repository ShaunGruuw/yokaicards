import type { Die, Fortune, Hand, Roll, RollShown, Side } from './types';

/** Anything that carries the seeded random state (a BattleState, or a bare { rng } for deck building). */
export interface Rng {
  rng: number;
  /** Dice shown again: the numbers are the same up to `end`, then go on from `next` (BattleState.replay). */
  replay?: { end: number; next: number };
}

/**
 * Seeded randomness for battles (mulberry32). The state lives in BattleState.rng, so the same seed
 * and the same actions always play out the same: games can be replayed for tests and bug reports.
 */
export function random(s: Rng): number {
  if (s.replay && s.rng === s.replay.end) {
    s.rng = s.replay.next;
    delete s.replay;
  }
  let t = (s.rng = (s.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function randInt(s: Rng, n: number): number {
  return Math.floor(random(s) * n);
}

/** The faces that land: one number, or two for 2d6 (the screen shows each die). */
export function rollFaces(s: Rng, die: Die): number[] {
  if (die === '2d6') return [1 + randInt(s, 6), 1 + randInt(s, 6)];
  return [1 + randInt(s, DIE_RANGE[die][1])];
}

export function rollDie(s: Rng, die: Die): number {
  return rollFaces(s, die).reduce((a, b) => a + b, 0);
}

export function shuffle<T>(s: Rng, a: T[]): void {
  for (let i = a.length - 1; i > 0; i--) {
    const j = randInt(s, i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
}

/** What an omikuji box can hold. Players are only told that it has at least one Great Blessing and one Misfortune. */
const BOX = { sticks: [6, 12], great: [1, 3], misfortune: [1, 4] } as const;

/** A newly filled omikuji box, in the order the sticks will come out (the last one first). */
export function fillBox(s: Rng): Fortune[] {
  const from = ([lo, hi]: readonly [number, number]) => lo + randInt(s, hi - lo + 1);
  const size = from(BOX.sticks);
  const great = from(BOX.great);
  // Always room for a Blessing.
  const bad = Math.min(from(BOX.misfortune), size - great - 1);
  const sticks = Array.from({ length: size }, (_, i): Fortune => (i < great ? 2 : i < great + bad ? 0 : 1));
  shuffle(s, sticks);
  return sticks;
}

/** A box that could be the real one, going by the sticks that have come out of it: for the NPC, which can't look inside. */
export function guessBox(s: Rng, out: readonly number[]): Fortune[] {
  for (let i = 0; i < 40; i++) {
    const sticks = fillBox(s);
    const left = [0, 1, 2].map((f) => sticks.filter((x) => x === f).length - out[f]);
    if (left.some((n) => n < 0) || !left.some((n) => n > 0)) continue;
    const gone = [...out];
    return sticks.filter((f) => gone[f]-- <= 0);
  }
  return [1];
}

/** What three d6 are worth in Chinchirorin. A pair: the third die, `per` times. */
export function handOf(dice: number[], { per, big }: { per: number; big: number }): { hand: Hand; n: number } {
  const [a, b, c] = [...dice].sort((x, y) => x - y);
  if (a === c) return { hand: 'triple', n: big };
  if (a === 4 && b === 5 && c === 6) return { hand: '456', n: big };
  if (a === 1 && b === 2 && c === 3) return { hand: '123', n: 0 };
  if (a === b || b === c) return { hand: 'pair', n: per * (a === b ? c : a) };
  return { hand: 'none', n: 0 };
}

/** Could a die kept on this number help any d6 these effects roll? Goes by what's written, before anything is rolled. */
export function keptCouldHelp(effects: unknown, kept: number): boolean {
  if (Array.isArray(effects)) return effects.some((e) => keptCouldHelp(e, kept));
  if (!effects || typeof effects !== 'object') return false;
  const e = effects as { k?: string; die?: Die; roll?: Roll; bands?: { roll: Roll }[] };
  if (e.k === 'chinchirorin') return true;
  if (e.k === 'contest' && e.die === 'd6') return kept > 1;
  if (e.k === 'rollTable' && e.die === 'd6') {
    const low = Math.min(...e.bands!.map((b) => b.roll.min));
    return e.bands!.some((b) => kept >= b.roll.min && kept <= b.roll.max && (b.roll.min > low || low > 1 || b.roll.max < 6));
  }
  if (e.roll?.die === '2d6' || (e.roll?.die === 'd6' && kept >= e.roll.min && kept <= e.roll.max)) return true;
  return Object.values(e).some((x) => keptCouldHelp(x, kept));
}

/**
 * Where a kept die would help the player who just rolled these: in place of one that missed, when that makes the roll
 * (or that die) a success, or a better one. `seen`: every d6 they rolled, in order; `at` is a place in it. One for each number.
 */
export function keptSwaps(rolls: RollShown[], seen: number[], kept: number, side: Side): { at: number; face: number }[] {
  const swaps: { at: number; face: number }[] = [];
  let next = 0;
  for (const r of rolls) {
    if (r.who !== side || r.sure || (r.die !== 'd6' && r.die !== '2d6')) continue;
    const foe = r.contest && rolls.find((x) => x.contest && x.who !== side);
    if (!foe && (r.min === undefined || r.max === undefined)) continue;
    // How good a number is: 0 for a miss, and higher for a better band of a table.
    const worth = (n: number) => (foe ? Number(n > foe.faces[0]) : r.bands ? (r.bands.find((b) => n >= b.min && n <= b.max)?.min ?? 0) : Number(n >= r.min! && n <= r.max!));
    const sum = r.faces.reduce((x, y) => x + y, 0);
    for (const face of r.faces) {
      const at = seen.indexOf(face, next);
      if (at < 0) continue;
      next = at + 1;
      const helps = r.each ? !r.moot && worth(kept) > worth(face) : worth(sum - face + kept) > worth(sum);
      if (helps && !swaps.some((s) => s.face === face)) swaps.push({ at, face });
    }
  }
  return swaps;
}

export const rollText = (r: Roll) => (r.min === r.max ? `${r.die} ${r.min}` : `${r.die} ${r.min}–${r.max}`);

/** The lowest and highest a die can show. */
export const DIE_RANGE: Record<Die, [number, number]> = { d4: [1, 4], d6: [1, 6], d8: [1, 8], d10: [1, 10], d12: [1, 12], d20: [1, 20], '2d6': [2, 12] };

/** The other results of a die (1–3 on a d6 → 4–6), or null when they aren't one range. */
export function flipRoll(r: Roll): Roll | null {
  const [lo, hi] = DIE_RANGE[r.die];
  if (r.min <= lo && r.max < hi) return { die: r.die, min: r.max + 1, max: hi };
  if (r.max >= hi && r.min > lo) return { die: r.die, min: lo, max: r.min - 1 };
  return null;
}
