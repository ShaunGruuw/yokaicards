import type { Die, Roll } from './types';

/** Anything that carries the seeded random state (a BattleState, or a bare { rng } for deck building). */
export interface Rng {
  rng: number;
}

/**
 * Seeded randomness for battles (mulberry32). The state lives in BattleState.rng, so the same seed
 * and the same actions always play out the same: games can be replayed for tests and bug reports.
 */
export function random(s: Rng): number {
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
