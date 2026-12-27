import { game } from '@game';
import type { RevealMoment } from '../scene/revealFx';
import type { RarityId } from './types';

/** How a card's foil shines: a rainbow band, rays from the middle, twinkling stars, or waves (seigaiha). */
export type FoilPattern = 'sweep' | 'rays' | 'stars' | 'waves';
export interface Foil {
  strength: number;
  pattern: FoilPattern;
}

export interface RarityDef {
  id: RarityId;
  label: string;
  /** Reveal / sort order, low to high (the position in the game's rarity list). */
  order: number;
  color: string;
  /** Number of stars shown. 0 means a diamond is shown instead. */
  stars: number;
  /** Strength of the rainbow foil on the 3D card (0 or unset = plain). */
  foil?: number;
  /** The foil's pattern; 'sweep' when unset. */
  foilPattern?: FoilPattern;
  /** false: never drops from packs and doesn't count toward set progress (Yokai: unique). */
  inPacks?: boolean;
  /**
   * How big the reveal is. 1: a coloured burst before the pack opens and a flare when the card shows
   * (Yokai: none now). 2: also a screen flash (Yokai: epic and up). Unset: a plain reveal.
   */
  reveal?: 1 | 2;
  /** What else happens round the card as it's revealed (scene/revealFx.ts), with `reveal`. Unset: only the flare. */
  moment?: RevealMoment;
  /**
   * For a plain reveal: a soft glow of the rarity's colour swells behind the card and fades over
   * about 2.5 s, with sparkles, as the card shows; nothing before the pack opens (Yokai: rare).
   */
  shine?: boolean;
}

export const RARITIES: Record<RarityId, RarityDef> = Object.fromEntries(
  game.rarities.map((r, order) => [r.id, { ...r, order }]),
);

/** The foil on the 3D card, or undefined for a plain one. */
export function foilOf(rarity: RarityId): Foil | undefined {
  const r = RARITIES[rarity];
  return r?.foil ? { strength: r.foil, pattern: r.foilPattern ?? 'sweep' } : undefined;
}

export const RARITY_LADDER: RarityId[] = game.rarities.map((r) => r.id);

/** Order of the lowest rarity with a big reveal (Infinity if none). */
const BIG_FROM = Math.min(...Object.values(RARITIES).filter((r) => r.reveal).map((r) => r.order));

/** How many steps above the first big-reveal rarity this one is: 0 for the first, -1 or less for plain ones. */
export function bigPullLevel(rarity: RarityId): number {
  return Number.isFinite(BIG_FROM) ? RARITIES[rarity].order - BIG_FROM : -1;
}

/** Colour of the card's 3D sides (GameDef.card.sides), or undefined for silver. */
export function sideColor(rarity: RarityId): string | undefined {
  return game.card.sides === 'plain' ? undefined : RARITIES[rarity]?.color;
}
