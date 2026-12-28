import { game } from '@game';
import { CARDS } from './catalog';
import type { CardDef } from './types';
import type { CardFilter } from './game';

/** The game's own filters (GameDef.filters), in the gallery and the deck builder. The first is also a sort in the gallery. */
export const FILTERS: CardFilter[] = game.filters ?? [];

/** What's picked in each: filter id → option id. A filter with nothing picked is left out. */
export type FilterPicks = Record<string, string>;

/** A card's values for a filter: none, one, or several (Yokai: a dual card's two elements). */
const valuesOf = (f: CardFilter, card: CardDef): string[] => {
  const v = f.value(card);
  return !v ? [] : typeof v === 'string' ? [v] : v;
};

/** The options at least one visible card has. */
const optionsOf = (f: CardFilter) => {
  const used = new Set(CARDS.flatMap((c) => valuesOf(f, c)));
  return f.options.filter((o) => used.has(o.id));
};

/** Whether a card is in every picked filter. */
export const matchesPicks = (card: CardDef, picks: FilterPicks): boolean =>
  FILTERS.every((f) => !picks[f.id] || valuesOf(f, card).includes(picks[f.id]));

/** Only the picks that are still on offer, so a remembered one can't hide every card with its menu showing "All". */
export const knownPicks = (picks: FilterPicks): FilterPicks =>
  Object.fromEntries(FILTERS.filter((f) => optionsOf(f).some((o) => o.id === picks[f.id])).map((f) => [f.id, picks[f.id]]));

/** Where a card goes when sorting by a filter: its first value's place in the menu, cards with none last. */
export function filterOrder(f: CardFilter, card: CardDef): number {
  const i = f.options.findIndex((o) => o.id === valuesOf(f, card)[0]);
  return i < 0 ? f.options.length : i;
}

/** A menu for each filter; `data-filter` holds its id. */
export const filterMenus = (): string =>
  FILTERS.map(
    (f) => `<select data-filter="${f.id}" aria-label="${f.label}">
        <option value="">${f.allLabel}</option>
        ${optionsOf(f).map((o) => `<option value="${o.id}">${o.name}</option>`).join('')}
      </select>`,
  ).join('');
