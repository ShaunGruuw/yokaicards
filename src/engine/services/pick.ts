/**
 * The daily pick (GameDef.dailyPick): the game rolls a pack, shows its cards, shuffles them face down
 * and the player keeps one. The next one comes `everyHours` after that; an item (ItemDef.pickHours) brings it sooner. Every card has the same chance: which one the player gets is
 * rolled when they choose, not when the cards are dealt.
 */
import { game } from '@game';
import { PACKS } from '../data/catalog';
import type { PackDef } from '../data/types';
import { rollPack, type Rng } from './roll';

export interface PickState {
  /** The pack they came from. */
  packId: string;
  /** Card ids, lowest rarity first. Empty: not dealt yet. */
  cards: string[];
  /** Which of `cards` the player kept, or null while they haven't chosen. */
  taken: number | null;
  /** When the next pick is ready (ms since epoch), once this one is chosen; 0 before. */
  nextAt: number;
}

export const emptyPick = (): PickState => ({ packId: '', cards: [], taken: null, nextAt: 0 });

const HOUR_MS = 60 * 60 * 1000;
/** The wait between picks. */
export const pickWait = () => (game.dailyPick?.everyHours ?? 24) * HOUR_MS;

/** How long until the next pick (0: ready). Never more than a full wait, whatever the clock did. */
export function pickLeft(pick: PickState, now: number): number {
  return pick.taken === null ? 0 : Math.max(0, Math.min(pickWait(), (pick.nextAt || 0) - now));
}

/** How many of an item taking `hours` off the wait are worth using now. */
export const usefulTreats = (pick: PickState, hours: number, now: number) => Math.ceil(pickLeft(pick, now) / (hours * HOUR_MS));

/** The pick after using `n` of an item taking `hours` off the wait. */
export const feedPick = (pick: PickState, n: number, hours: number, now: number): PickState => ({ ...pick, nextAt: now + Math.max(0, pickLeft(pick, now) - n * hours * HOUR_MS) });

/** The pick as it is now: a fresh one once the wait is over. Cards not chosen from yet stay. */
export function pickNow(pick: PickState, now: number): PickState {
  return pick.taken !== null && pickLeft(pick, now) <= 0 ? emptyPick() : pick;
}

/** Deals the cards: one pack with its normal odds (no guarantee), from a random pack players can open. */
export function dealPick(rng: Rng): PickState {
  const packs: PackDef[] = PACKS.filter((p) => !p.adminOnly && !p.shopOnly);
  const pack = packs[Math.floor(rng() * packs.length)];
  return { packId: pack.id, cards: rollPack(pack, false, rng).map((c) => c.id), taken: null, nextAt: 0 };
}
