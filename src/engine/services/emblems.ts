import { game } from '@game';
import { playerLevel, PLAYER_LEVELS } from '../data/economy';
import type { PlayerState } from './Backend';

/**
 * Emblems (GameDef.emblems): badges shown on the player page, earned by what the player has done. Nothing is
 * saved for them: they're worked out from the stats, level and claimed collection rewards the save already has
 * (so the server keeps them too), and ui/celebrate.ts announces each new one once on this device.
 */
export interface EmblemDef {
  id: string;
  title: string;
  /** How it's earned, e.g. "Win a random battle at Expert". */
  description: string;
  /** Path under public/<game>/. */
  icon: string;
  /** The ring around it: harder versions of the same emblem go bronze, silver, gold. */
  tier?: 'bronze' | 'silver' | 'gold';
  /**
   * Earned once these stats (Backend.addStat) add up to `target` (default 1); with `each`, once every one of them
   * reaches it.
   */
  stats?: string[];
  target?: number;
  each?: boolean;
  /** Or: reaching this player level. */
  level?: number;
  /** Or: claiming this collection reward (a milestone id). */
  milestone?: string;
}

export const EMBLEMS: EmblemDef[] = game.emblems ?? [];

/** How far the player is: have / need (need 1 for a level or a collection reward: 0 or 1). */
export function emblemProgress(def: EmblemDef, state: PlayerState): { have: number; need: number } {
  if (def.level) {
    const level = PLAYER_LEVELS ? playerLevel(state.stats).level : 1;
    return { have: Math.min(level, def.level), need: def.level };
  }
  if (def.milestone) return { have: state.claimed.includes(def.milestone) ? 1 : 0, need: 1 };
  const stats = def.stats ?? [];
  const target = def.target ?? 1;
  if (def.each) {
    // Progress is how many of them are done.
    return { have: stats.filter((s) => (state.stats[s] ?? 0) >= target).length, need: stats.length };
  }
  const sum = stats.reduce((n, s) => n + (state.stats[s] ?? 0), 0);
  return { have: Math.min(sum, target), need: target };
}

export function hasEmblem(def: EmblemDef, state: PlayerState): boolean {
  const p = emblemProgress(def, state);
  return p.need > 0 && p.have >= p.need;
}

/** The stats some emblem counts (Backend.addStat records only stats something uses). */
export function emblemStats(): string[] {
  return EMBLEMS.flatMap((e) => e.stats ?? []);
}
