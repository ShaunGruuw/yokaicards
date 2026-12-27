/**
 * The admin test cards (adminCards.json, edited by hand) written as cards.json
 * writes ours, for the card list (index.ts) and the battles (battle/cards.ts). They do all that a real
 * card does, and every one has a name. Those named after a card of ours have its picture too, and
 * some others have a picture of their own; the rest are still to be drawn.
 */
import adminCardsJson from './adminCards.json';
import cardsJson from './cards.json';
import type { AbilityChange } from '../../engine/battle/types';
import type { PackDef } from '../../engine/data/types';
import { LANGUAGE, local, t } from './text';

interface AdminAttack {
  name: string;
  cost: string[];
  damage: string | null;
  effect?: string;
}

interface AdminCardRow {
  id: string;
  name: string;
  /** What its name is made of: the card of ours it's named after (or the base name it shares with its other versions, "Long Rains"), and which version of it this is. */
  named?: { card?: string; base?: string; tier?: 'great' | 'ancient'; form?: string; suffix?: string };
  setId: string;
  kind: 'yokai' | 'clear' | 'admin';
  adminType: string | null;
  /** Its number in its set. */
  number: number;
  /** A rarity id (index.ts rarities). */
  rarity: string;
  element: string | null;
  /** A dual card's second element. */
  element2?: string;
  clearStage: 1 | 2 | null;
  hp: number | null;
  /** Its weakness (an element) and retreat cost; null: none, or not a yokai. */
  weakness: string | null;
  retreat: number | null;
  art: string;
  artFit: { zoom: number; x: number; y: number };
  /** Set when it has a name of its own (not a card of ours): its Japanese, without Great, Ancient or a form. */
  baseJa?: string;
  /** Stand-in art painted black or white, as in cards.json. */
  look?: 'shadow' | 'spirit';
  artist?: string | null;
  evolvesFromId: string | null;
  baseId: string | null;
  attacks: AdminAttack[];
  /** 2: a Great Yokai, 3: an Ancient one. */
  points?: number;
  ability?: { name: string; text: string };
  /** On a Clear card: what it does to the ability under it (battle/cards.ts). */
  abilityChange?: AbilityChange;
  /** An Item's, Supply's, Gear's or Realm's text. */
  effect?: string;
  tags?: string[];
  /** How many Clear cards it takes (a yokai, or an Item that comes to life). */
  clearSlots?: number;
  /** Our own cards made from another printing of it. */
  sameAs?: string[];
  /** Every yokai it goes on, and (Clear II) every Clear I it goes over, when there are several printings. */
  fits?: string[];
  after?: string[];
}

export interface AdminPackRow {
  id: string;
  setId: string;
  name: string;
  /** Its wrapper's colours, top to bottom (PackArt.colors): every pack has its own. */
  colors: [string, string, string];
  cards: string[];
  /** A special pack's own odds (First Partners: one card); left out: the usual five cards. */
  slots?: PackDef['slots'];
  /** A special pack the shop sells (PackDef.shopOnly), and its price. */
  shopOnly?: boolean;
  prices?: PackDef['prices'];
}

const catalog = adminCardsJson as unknown as { adminPacks: AdminPackRow[]; adminCards: AdminCardRow[] };
const rows = catalog.adminCards;

export const ADMIN_PACKS = catalog.adminPacks;
/** Every set the admin cards come in. */
export const ADMIN_SETS = new Set([...rows.map((row) => row.setId), ...ADMIN_PACKS.map((pack) => pack.setId)]);

const TRAINERS: Record<string, 'item' | 'supply' | 'gear' | 'realm'> = { item: 'item', supporter: 'supply', tool: 'gear', stadium: 'realm' };

/** What an Item that plays as a yokai has (its text says so). */
const DECOY_HP = 40;
interface OurCard {
  id: string;
  name: string;
  art: string;
  artFit: { zoom: number; x: number; y: number };
  artist: string | null;
  look?: 'shadow' | 'spirit';
  kind: string;
  hp?: number;
  hpBonus?: number;
  fits?: 'any' | { yokai?: string[] };
  after?: string[];
}
const ours = new Map((cardsJson as unknown as OurCard[]).map((c) => [c.id, c]));
/** Our own cards by name: another printing of one has its picture (a Clear card's is its element's icon, so that stays its own). */
const ourPicture = new Map([...ours.values()].filter((c) => c.kind !== 'clear').map((c) => [c.name, { art: c.art, artFit: c.artFit, artist: c.artist, ...(c.look ? { look: c.look } : {}) }]));
const theirs = new Map(rows.map((r) => [r.id, r]));
/**
 * A card's HP, ours or theirs. A Clear card's is what its yokai has with it on (its own HP);
 * undefined for one that goes on any yokai, which only adds to what's there.
 */
export function wholeHp(id: string): number | undefined {
  const row = theirs.get(id);
  if (row) return row.hp ?? DECOY_HP;
  const c = ours.get(id);
  if (c?.kind !== 'clear') return c?.hp ?? DECOY_HP;
  const under = c.after?.[0] ?? (typeof c.fits === 'object' ? c.fits.yokai?.[0] : undefined);
  const hp = under && wholeHp(under);
  return hp ? hp + (c.hpBonus ?? 0) : undefined;
}

const packsOf = new Map<string, string[]>();
for (const pack of ADMIN_PACKS) for (const id of pack.cards) packsOf.set(id, [...(packsOf.get(id) ?? []), pack.id]);

function convert(row: AdminCardRow) {
  const kind = row.kind === 'admin' ? (TRAINERS[row.adminType ?? ''] ?? 'item') : row.kind;
  const attacks = row.attacks.map((a) => ({ name: a.name, cost: a.cost, damage: a.damage, text: a.effect ?? null }));
  const under = row.evolvesFromId ?? row.baseId;
  const previousHp = (under && wholeHp(under)) || DECOY_HP;
  return {
    id: row.id,
    adminOnly: true,
    kind,
    setId: row.setId,
    number: row.number,
    name: row.name,
    rarity: row.rarity,
    element: row.element,
    ...(row.element2 ? { element2: row.element2 } : {}),
    ...(row.points === 2 ? { great: true } : row.points ? { points: row.points } : {}),
    ...(kind === 'yokai' ? { hp: row.hp ?? 60, weakness: row.weakness, retreat: row.retreat ?? 1, attacks } : {}),
    ...(kind === 'clear'
      ? {
          clearStage: row.clearStage ?? 1,
          fits: { yokai: row.fits ?? (row.baseId ? [row.baseId] : null), elements: null },
          ...(row.after ? { after: row.after } : {}),
          // Its own retreat cost, and on an admin yokai its weakness too. A Jōmon yokai keeps its own weakness.
          retreat: row.retreat ?? 1,
          ...(row.baseId && ours.has(row.baseId) ? {} : { weakness: row.weakness }),
          hpBonus: Math.max(0, (row.hp ?? 0) - previousHp),
          ...(attacks.length > 1 ? { attacks } : { attack: attacks[0] }),
        }
      : {}),
    ...(row.clearSlots !== undefined ? { clearSlots: row.clearSlots } : {}),
    ...(row.tags ? { tags: row.tags } : {}),
    ...(row.ability ? { ability: row.ability } : {}),
    ...(row.abilityChange ? { abilityChange: row.abilityChange } : {}),
    ...(row.kind === 'admin' ? { effect: row.effect } : {}),
    artist: row.artist ?? null,
    ...(row.look ? { look: row.look } : {}),
    art: row.art,
    artFit: row.artFit,
    ...(kind === 'clear' ? {} : ourPicture.get(row.name)),
    packs: packsOf.get(row.id) ?? [],
  };
}

export const ADMIN_CARDS = rows.map(convert);

const namedAfter = new Map(rows.flatMap((r) => (r.named ? [[r.id, r.named] as const] : [])));
const baseJaOf = new Map(rows.flatMap((r) => (r.baseJa ? [[r.id, r.baseJa] as const] : [])));
/** A card's name in the player's language. A stand-in named after a card of ours takes that card's. */
export function localName(id: string, english: string): string {
  const named = namedAfter.get(id);
  const baseJa = LANGUAGE.current === 'ja' ? baseJaOf.get(id) : undefined;
  if (!named) return baseJa ?? local(`cards.${id}.name`, english);
  const base = baseJa ?? named.base ?? local(`cards.${named.card}.name`, '');
  if (!base) return english;
  const name = local(`formName.${named.form}`, '') + base;
  return (named.tier ? t(`tierName.${named.tier}`, { name }) : name) + (named.suffix ?? '');
}

/** One of our cards → the admin printings of the same card. */
export const REPRINTS = new Map<string, string[]>();
for (const r of rows) for (const id of r.sameAs ?? []) REPRINTS.set(id, [...(REPRINTS.get(id) ?? []), r.id]);
