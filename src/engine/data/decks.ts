/**
 * Decks: the cards a player takes into a game. Any number of saved decks (up to the game's
 * maxDecks), each checked against the game's deck rules (GameDef.deckRules).
 */
import { game } from '@game';
import { getCard } from './catalog';
import { RARITIES } from './rarities';
import type { CardDef } from './types';
import { t } from '../text';

export interface DeckDef {
  id: string;
  name: string;
  /** Card id → copies in the deck. */
  cards: Record<string, number>;
  /** Last change (ms since epoch). */
  updated: number;
  /** Up to 3 card ids shown on the deck's box, chosen by the player (else the deck's best cards). */
  cover?: string[];
  /** The player's picks for the game's deck choices (DeckRules.choices), by choice id. */
  picks?: Record<string, string[]>;
  /** The deck box's colour (one of DeckRules.boxColors), or none for the game's default. */
  color?: string;
  /** The colour of the dice this deck rolls (one of DeckRules.diceColors), or none for the game's default. */
  dice?: string;
  /** Its card sleeve: an item id (ItemDef.sleeve) the player owns, or none for the game's card back. */
  sleeve?: string;
  /** Its dice look: an item id (ItemDef.dice), or none for plain dice of its colour. */
  diceLook?: string;
}

/** Something a player picks for each deck besides its cards, e.g. Yokai's ki types (1–3 elements). */
export interface DeckChoiceRule {
  id: string;
  /** e.g. "Ki". */
  label: string;
  /** e.g. "The ki this deck gets each turn." */
  hint?: string;
  min: number;
  max: number;
  options: { id: string; name: string; icon?: string }[];
}

/** A game's deck-building rules (GameDef.deckRules). */
export interface DeckRules {
  /** Cards in a finished deck. */
  size: { min: number; max: number };
  /** Copies of any one card. */
  maxCopies: number;
  /** Cards with the same name count as copies of one card (else only the same card does). */
  copiesByName?: boolean;
  /** Tighter copy limits for some rarities, e.g. { unique: 1 }. */
  maxCopiesByRarity?: Record<string, number>;
  /** Limits on groups of cards, e.g. at most 4 consumables. */
  limits?: { label: string; max: number; test(card: CardDef): boolean }[];
  /** How many decks a player can keep. */
  maxDecks: number;
  /** Picks each deck needs besides its cards. */
  choices?: DeckChoiceRule[];
  /** Colours the player can give a deck's box (CSS colours). Left out: no colour choice. */
  boxColors?: string[];
  /** Colours the player can give a deck's dice (CSS colours). Left out: no colour choice. */
  diceColors?: string[];
}

/** Cards a deck's box can show. */
export const COVER_CARDS = 3;

export const DECK_RULES: DeckRules = game.deckRules;

export interface DeckProblem {
  message: string;
  /** The card it's about, if any. */
  cardId?: string;
}

/** Total cards in a deck. */
export function deckSize(cards: Record<string, number>): number {
  return Object.values(cards).reduce((a, b) => a + b, 0);
}

/** Copies of `card` a deck may hold under the rules (ignoring how many the player owns). */
export function copyLimit(card: CardDef): number {
  return Math.min(DECK_RULES.maxCopies, DECK_RULES.maxCopiesByRarity?.[card.rarity] ?? Infinity);
}

/**
 * Whether one more copy of `card`, or with `extra` 0 the copies already there, go over a copy limit: the
 * limit, or null. A rarity's tighter limit only counts copies of that rarity.
 */
function overCopies(cards: Record<string, number>, card: CardDef, extra: 0 | 1): number | null {
  let all: number = extra;
  let sameRarity: number = extra;
  for (const [id, n] of Object.entries(cards)) {
    if (id !== card.id && !(DECK_RULES.copiesByName && safeTest((c) => c.name === card.name, id))) continue;
    all += n;
    if (id === card.id || getCard(id).rarity === card.rarity) sameRarity += n;
  }
  const limit = copyLimit(card);
  return sameRarity > limit ? limit : all > DECK_RULES.maxCopies ? DECK_RULES.maxCopies : null;
}

/** Every rule the deck breaks, in a readable form; empty = ready to play. */
export function validateDeck(cards: Record<string, number>, owned: Record<string, number>, picks: Record<string, string[]> = {}): DeckProblem[] {
  const problems: DeckProblem[] = [];
  for (const c of DECK_RULES.choices ?? []) {
    const n = (picks[c.id] ?? []).filter((v) => c.options.some((o) => o.id === v)).length;
    if (n < c.min || n > c.max) problems.push({ message: t('rules.pickChoice', { range: c.min === c.max ? c.min : `${c.min}–${c.max}`, label: c.label }) });
  }
  const total = deckSize(cards);
  const { min, max } = DECK_RULES.size;
  if (total < min) problems.push({ message: t(min === max ? 'rules.addMore' : 'rules.addMoreAtLeast', { n: min - total, min }) });
  if (total > max) problems.push({ message: t('rules.remove', { n: total - max, max }) });
  const told = new Set<string>();
  for (const [id, n] of Object.entries(cards)) {
    let card: CardDef;
    try {
      card = getCard(id);
    } catch {
      problems.push({ message: t('rules.unknown', { id }), cardId: id });
      continue;
    }
    const limit = overCopies(cards, card, 0);
    // Cards that share a name break the limit together: said once.
    const about = DECK_RULES.copiesByName ? card.name : id;
    if (limit !== null && !told.has(about)) problems.push({ message: t('rules.copyLimit', { name: card.name, n: limit, rarity: RARITIES[card.rarity]?.label ?? card.rarity }), cardId: id });
    if (limit !== null) told.add(about);
    const have = owned[id] ?? 0;
    if (n > have) problems.push({ message: have === 0 ? t('rules.ownNone', { name: card.name }) : t('rules.ownOnly', { name: card.name, n: have }), cardId: id });
  }
  for (const limit of DECK_RULES.limits ?? []) {
    const count = Object.entries(cards).reduce((sum, [id, n]) => sum + (safeTest(limit.test, id) ? n : 0), 0);
    if (count > limit.max) problems.push({ message: t('rules.groupLimit', { label: limit.label, max: limit.max, n: count }) });
  }
  return problems;
}

function safeTest(test: (c: CardDef) => boolean, id: string): boolean {
  try {
    return test(getCard(id));
  } catch {
    return false;
  }
}

/** Whether one more copy of `card` can go in; null = yes, otherwise the reason it can't. */
export function cantAddReason(cards: Record<string, number>, card: CardDef, owned: Record<string, number>): string | null {
  const inDeck = cards[card.id] ?? 0;
  if (inDeck >= (owned[card.id] ?? 0)) return t('rules.noAnother', { name: card.name });
  const limit = overCopies(cards, card, 1);
  if (limit !== null) return t('rules.copyMax', { n: limit, name: card.name });
  if (deckSize(cards) >= DECK_RULES.size.max) return t('rules.full', { n: DECK_RULES.size.max });
  for (const l of DECK_RULES.limits ?? []) {
    if (!l.test(card)) continue;
    const count = Object.entries(cards).reduce((sum, [id, n]) => sum + (safeTest(l.test, id) ? n : 0), 0);
    if (count >= l.max) return t('rules.groupMax', { label: l.label, max: l.max });
  }
  return null;
}

/** A short summary of the rules, for the builder's info panel. */
export function rulesSummary(): string[] {
  const r = DECK_RULES;
  const lines = [
    r.size.min === r.size.max ? t('rules.exactly', { n: r.size.min }) : t('rules.between', { min: r.size.min, max: r.size.max }),
    t(r.copiesByName ? 'rules.copiesByName' : 'rules.copies', { n: r.maxCopies }),
  ];
  for (const [rarity, n] of Object.entries(r.maxCopiesByRarity ?? {})) lines.push(t('rules.rarityCopies', { rarity: RARITIES[rarity]?.label ?? rarity, n }));
  for (const l of r.limits ?? []) lines.push(t('rules.groupMax', { label: l.label, max: l.max }));
  for (const c of r.choices ?? []) lines.push(`${t('rules.pickLine', { range: c.min === c.max ? c.min : `${c.min}–${c.max}`, label: c.label })}${c.hint ? ` ${c.hint}` : ''}`);
  lines.push(t('rules.owned'));
  return lines;
}
