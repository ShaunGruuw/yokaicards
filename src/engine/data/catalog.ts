import { game } from '@game';
import { RARITIES } from './rarities';
import type { CardDef, PackDef } from './types';
import { isAdmin, isDevMode } from '../services/mode';

export let CARDS: CardDef[] = game.cards.filter((card) => !card.adminOnly);
export let PACKS: PackDef[] = game.packs.filter((pack) => !pack.adminOnly);
const byId = new Map(CARDS.map((c) => [c.id, c]));

/** Refresh the visible catalog after the startup PlayFab check (or immediately in a dev build). */
export function setAdminCatalogVisible(visible: boolean) {
  const show = visible && isAdmin() && isDevMode();
  CARDS = game.cards.filter((card) => !card.adminOnly || show);
  PACKS = game.packs.filter((pack) => !pack.adminOnly || show);
  byId.clear();
  CARDS.forEach((card) => byId.set(card.id, card));
}

/** The packs to choose from (Home, the pack screens): all but the ones only the shop sells. */
export const choosablePacks = (): PackDef[] => PACKS.filter((pack) => !pack.shopOnly);

export function getCard(id: string): CardDef {
  const card = byId.get(id);
  if (!card) throw new Error(`Unknown card: ${id}`);
  return card;
}

export function getPack(id: string): PackDef {
  const pack = PACKS.find((p) => p.id === id);
  if (!pack) throw new Error(`Unknown pack: ${id}`);
  return pack;
}

/** Cards in a set that can drop from packs (rarities marked `inPacks: false` excluded). */
export function packableCards(setId: string): CardDef[] {
  return CARDS.filter((c) => c.setId === setId && RARITIES[c.rarity]?.inPacks !== false);
}

/** Number of cards a player can collect from packs in a set. */
export function collectibleCount(setId: string): number {
  return packableCards(setId).length;
}
