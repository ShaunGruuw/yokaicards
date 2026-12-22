/**
 * Random battle levels: pick how hard, and the NPC brings a random deck of
 * that difficulty from the challenges (any set the player can battle in). Each level has a reward for
 * the first win and more for points scored there (hidden missions "rb-…" in economy.json, counted by
 * the stats below), pays Zeni for every later win (economy.json "repeatRewards"), and keeps a win streak on this device.
 */
import type { AppContext } from '../../../engine/context';
import { ACHIEVEMENTS, REPEAT_REWARDS } from '../../../engine/data/economy';
import { storageKey } from '../../../engine/services/storage';
import { local } from '../text';
import { CHALLENGES, challengeChoice, type Challenge, type DeckChoice } from './setup';
import { opponentOf } from './opponents';

export const RANDOM_LEVELS = ['beginner', 'intermediate', 'advanced', 'expert'] as const;
export type RandomLevel = (typeof RANDOM_LEVELS)[number];

export const levelName = (level: RandomLevel) => local(`challenge.levels.${level}`, level);

/** The stats a level counts: each win, and each point scored, won or lost. */
export const levelStats = (level: RandomLevel) => ({ wins: `randomWins-${level}`, points: `randomPoints-${level}` });

/** The level a challenge's deck plays at: Jōmon's "meta" decks are Expert. */
const levelOf = (c: Challenge): RandomLevel => (c.difficulty === 'meta' ? 'expert' : c.difficulty);

/** The decks an NPC of this level may bring: no set's decks that wait for cards, and no character's (opponents.ts). */
export function levelDecks(level: RandomLevel, sets: string[]): DeckChoice[] {
  return CHALLENGES.filter((c) => levelOf(c) === level && sets.includes(c.setId) && !opponentOf(c.id))
    .map(challengeChoice)
    .filter((d) => !d.problem);
}

/** Shown as the opponent before the battle: the deck is a surprise. */
export const levelChoice = (level: RandomLevel): DeckChoice => ({ id: `level-${level}`, label: levelName(level), group: 'test', cards: null, ki: [], problem: null, cover: [], element: null });

/** A level's rewards, in order, and how far the player is. */
export function levelTasks(ctx: AppContext, level: RandomLevel) {
  const { stats, giftsClaimed } = ctx.backend.state;
  const { wins, points } = levelStats(level);
  return ACHIEVEMENTS.filter((a) => a.kind === wins || a.kind === points).map((a) => {
    const have = Math.min(a.target, stats[a.kind] ?? 0);
    const claimed = giftsClaimed.includes(`ach:${a.id}`);
    return { id: a.id, win: a.kind === wins, target: a.target, have, reward: a.reward, claimed, claimable: have >= a.target && !claimed };
  });
}

/** What every win at a level pays after the first. */
export const winReward = (level: RandomLevel) => REPEAT_REWARDS[levelStats(level).wins];

// ------------------------------------------------------------------ win streaks

interface Streak {
  /** Wins in a row now, and the most ever. */
  now: number;
  best: number;
  /** In a battle: starting another without finishing it (saved.ts) ends the streak. */
  playing?: boolean;
}
const KEY = storageKey('randomStreaks');

function load(): Partial<Record<RandomLevel, Streak>> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    return {};
  }
}
function save(level: RandomLevel, s: Streak) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...load(), [level]: s }));
  } catch {
    /* storage unavailable */
  }
}

export function streakOf(level: RandomLevel): { now: number; best: number } {
  const s = load()[level];
  return { now: s && !s.playing ? s.now : 0, best: s?.best ?? 0 };
}

export function startStreakBattle(level: RandomLevel) {
  save(level, { ...streakOf(level), playing: true });
}

/** won: null for a draw, which leaves the streak as it is. */
export function endStreakBattle(level: RandomLevel, won: boolean | null) {
  const s = load()[level] ?? { now: 0, best: 0 };
  const now = won === null ? s.now : won ? s.now + 1 : 0;
  save(level, { now, best: Math.max(s.best, now) });
}
