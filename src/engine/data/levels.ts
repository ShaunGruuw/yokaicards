/**
 * Card levels: upgrading a card (or item) with duplicate copies, for games that turn it on
 * (GameDef.upgrades). Each level needs more copies than the last (e.g. 2, 3, 4, 5);
 * the player always keeps one copy. The game decides what a level does (GameDef.levelCard).
 */
import { game } from '@game';
import type { CardDef } from './types';
import { t } from '../text';

interface HasCollection {
  owned: Record<string, number>;
  levels?: Record<string, number>;
}

/** A card's level (1 until upgraded). */
export const levelOf = (state: HasCollection, id: string): number => state.levels?.[id] ?? 1;

/** The card as it is at that level: its face and effects (the base card when not upgraded). */
export function displayCard(card: CardDef, level: number): CardDef {
  return level > 1 && game.levelCard ? game.levelCard(card, level) : card;
}

/** Copies the next upgrade uses, or null at the top level (or in games without upgrades). */
export function upgradeCost(level: number): number | null {
  const u = game.upgrades;
  if (!u || level >= u.maxLevel) return null;
  return u.cost(level);
}

/** Why a card can't be upgraded now, or null when it can. */
export function cantUpgrade(state: HasCollection, id: string): string | null {
  const level = levelOf(state, id);
  const cost = upgradeCost(level);
  if (cost === null) return game.upgrades ? t('gallery.atTopLevel') : t('gallery.noUpgrades');
  const spare = (state.owned[id] ?? 0) - 1;
  if (spare < cost) return t('gallery.needsDupes', { n: cost, have: Math.max(0, spare) });
  return null;
}
