/** Daily missions (economy "dailyMissions"): small goals counted from zero each day. */

/** What the player did today towards the daily missions. A save from another day counts for nothing. */
export interface DailyState {
  /** The day it's about (dayOf), "" before the first one. */
  day: string;
  /** Mission kind ("packsOpened" or a stat) → how many times today. */
  counts: Record<string, number>;
  /** Ids of today's missions already claimed. */
  claimed: string[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** The day of a time, in UTC: "2026-12-16". One moment for everyone, like the shop's months (shop.ts monthOf). */
export function dayOf(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

/** How long until the daily missions start over. */
export function untilNextDay(now: number): number {
  return DAY_MS - (now % DAY_MS);
}

/** Today's progress: a fresh start once the day has changed. */
export function dailyNow(daily: DailyState, now: number): DailyState {
  const day = dayOf(now);
  return daily.day === day ? daily : { day, counts: {}, claimed: [] };
}

/** Today's progress with `n` more of `kind`. */
export function countDaily(daily: DailyState, kind: string, n: number, now: number): DailyState {
  const today = dailyNow(daily, now);
  return { ...today, counts: { ...today.counts, [kind]: (today.counts[kind] ?? 0) + n } };
}
