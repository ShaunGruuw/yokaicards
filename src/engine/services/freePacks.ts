import { FREE_PACKS } from '../data/economy';

/**
 * The free-pack timer for guests (on this device's clock). Same rule as the server's `walletNow`
 * in docs/yokai/current code/cloudscript.js: +1 every FREE_PACKS.everyHours while below FREE_PACKS.max, never
 * above it; a new player starts with FREE_PACKS.initial.
 */

const HOUR_MS = 60 * 60 * 1000;

export interface FreePackState {
  /** Free packs waiting. */
  free: number;
  /** When the current countdown started (absent while full). */
  freeAt?: number;
}

/** The state as of `now`. `stored` null = a new player. Pure: same input, same answer. */
export function freePacksNow(stored: FreePackState | null, now: number): FreePackState {
  const { everyHours, max, initial } = FREE_PACKS;
  let free = stored ? stored.free : initial;
  let at = stored?.freeAt;
  if (free >= max) return { free };
  if (typeof at !== 'number' || at > now) at = now; // countdown not started yet, or clock went back
  const gained = Math.floor((now - at) / (everyHours * HOUR_MS));
  if (gained > 0) {
    free = Math.min(max, free + gained);
    at = free >= max ? undefined : at + gained * everyHours * HOUR_MS;
  }
  return at === undefined ? { free } : { free, freeAt: at };
}

/** Adds (or with a negative delta, uses) free packs; starts the countdown when it drops below the max. */
export function adjustFreePacks(s: FreePackState, delta: number, now: number): FreePackState {
  const free = Math.max(0, Math.min(FREE_PACKS.max, s.free + delta));
  if (free >= FREE_PACKS.max) return { free };
  return { free, freeAt: typeof s.freeAt === 'number' ? s.freeAt : now };
}

/** When the next free pack arrives (ms since epoch), or null while full. */
export function nextFreePackAt(s: FreePackState): number | null {
  return typeof s.freeAt === 'number' ? s.freeAt + FREE_PACKS.everyHours * HOUR_MS : null;
}

/** How long until every free pack is back (ms; 0 while full). */
export function msUntilFull(s: FreePackState, now: number): number {
  if (typeof s.freeAt !== 'number') return 0;
  const every = FREE_PACKS.everyHours * HOUR_MS;
  return Math.max(0, s.freeAt + every - now + (FREE_PACKS.max - s.free - 1) * every);
}

/**
 * How many of an item that takes `hours` off the countdown are worth using now: no more than it takes
 * to fill up (0 while full). Same as usefulItems in docs/yokai/current code/cloudscript.js.
 */
export function usefulItems(s: FreePackState, hours: number, now: number): number {
  return hours > 0 ? Math.ceil(msUntilFull(s, now) / (hours * HOUR_MS)) : 0;
}

/**
 * Winds the countdown forward by `ms` (a Toki Lantern: an hour), as if that time had passed. Packs
 * it fills in are added; time past full is lost. Same as useItem in docs/yokai/current code/cloudscript.js.
 */
export function skipFreePackTime(s: FreePackState, ms: number, now: number): FreePackState {
  if (typeof s.freeAt !== 'number') return s;
  return freePacksNow({ free: s.free, freeAt: s.freeAt - ms }, now);
}

/** The timer as this file keeps it (when the countdown started), from a PlayerState (when it ends). */
export function timerOf(s: { free: number; freeAt: number | null }): FreePackState {
  return s.freeAt === null ? { free: s.free } : { free: s.free, freeAt: s.freeAt - FREE_PACKS.everyHours * HOUR_MS };
}

/**
 * Payment 'timer': how many items that take `hours` off the countdown it takes to have `count` packs to
 * open now. Waiting free packs and the time already counted down go toward it, and FREE_PACKS.max doesn't
 * limit it. Same as timerItemsNeeded in docs/yokai/current code/cloudscript.js.
 */
export function timerItemsNeeded(s: FreePackState, count: number, hours: number, now: number): number {
  return Math.max(0, Math.ceil(-timeAfterOpening(s, count, now) / (hours * HOUR_MS)));
}

/** The timer after opening `count` packs with `items` of them; time left over stays on the countdown. Same as payWithTimer in cloudscript.js. */
export function payWithTimer(s: FreePackState, count: number, items: number, hours: number, now: number): FreePackState {
  const every = FREE_PACKS.everyHours * HOUR_MS;
  const left = timeAfterOpening(s, count, now) + items * hours * HOUR_MS;
  return freePacksNow({ free: 0, freeAt: now - Math.max(0, Math.min(left, FREE_PACKS.max * every)) }, now);
}

/** Waiting packs and the running countdown as time (ms), less `count` packs' worth: negative when short. */
function timeAfterOpening(s: FreePackState, count: number, now: number): number {
  const counted = typeof s.freeAt === 'number' ? Math.max(0, now - s.freeAt) : 0;
  return (s.free - count) * FREE_PACKS.everyHours * HOUR_MS + counted;
}
