import elementsJson from './elements.json';
import { mixColor } from '../../engine/cards/color';
import { local } from './text';

export interface ElementDef {
  id: string;
  name: string;
  color: string;
  /** Path under public/. */
  icon: string;
  strongAgainst: string[];
  weakAgainst: string[];
}

/** Extra damage when an attack hits a yokai's weakness (battle rules; also printed on the cards). */
export const WEAKNESS_BONUS = 20;

/** Names in the player's language; ids stay English. */
export const ELEMENTS = (elementsJson as ElementDef[]).map((e) => ({ ...e, name: local(`elements.${e.id}`, e.name) }));
const byId = new Map(ELEMENTS.map((e) => [e.id, e]));
/** Colours a deck's box and dice can take: each element's, then gold, black and white. */
export const DECK_COLORS = [...ELEMENTS.map((e) => e.color), '#d4a63a', '#2a2438', '#e8e4f0'];

export function getElement(id: string | null | undefined): ElementDef | null {
  return (id && byId.get(id)) || null;
}

/**
 * Card background gradient (light centre, dark edge). Derived from the element colour,
 * with hand-tuned overrides where the source colour is too pale or too grey to read well.
 */
const BG_OVERRIDES: Record<string, [string, string]> = {
  Light: ['#fff6d8', '#b08a3a'],
  Shadow: ['#c9b8ff', '#2a1d52'],
  Ice: ['#e4fbff', '#3f8aa6'],
  Wood: ['#dcebb0', '#4b5a22'],
  Toxic: ['#e2c8ff', '#4a1f6b'],
};
const NEUTRAL_BG: [string, string] = ['#e8e4f4', '#5a5470'];

/** `second`: a dual card's other element, whose dark shade takes the edges. */
export function elementBackground(el: ElementDef | null, second: ElementDef | null = null): [string, string] {
  if (!el) return NEUTRAL_BG;
  if (second) return [elementBackground(el)[0], elementBackground(second)[1]];
  return BG_OVERRIDES[el.id] ?? [mixColor(el.color, '#ffffff', 0.5), mixColor(el.color, '#000000', 0.55)];
}
