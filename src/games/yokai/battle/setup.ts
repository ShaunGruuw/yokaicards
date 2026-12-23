/**
 * Picking the decks for a battle: the player's saved decks (checked against the deck builder's
 * rules and the battle's) and the rental decks (fixed in rentalDecks.json: anyone can borrow them,
 * nobody can edit them); a random test deck only on the rules test bench; and the NPC's random deck.
 * Used by the battle mat (#/battle).
 */
import { randomDeck } from '../../../engine/battle/ai';
import type { PlayerSetup } from '../../../engine/battle/rules';
import type { AppContext } from '../../../engine/context';
import { CARDS, getCard } from '../../../engine/data/catalog';
import { validateDeck } from '../../../engine/data/decks';
import { RARITIES } from '../../../engine/data/rarities';
import { PLAYER_LEVELS } from '../../../engine/data/economy';
import { DECK_COLORS, ELEMENTS, getElement } from '../elements';
import { battleRules } from './cards';
import { local, t } from '../text';
import rentalJson from './rentalDecks.json';
import challengeJson from './challenges.json';
import { OPPONENT_CHALLENGES, OPPONENT_SET } from './opponents';

/** A premade deck anyone can play with, owned or not, and nobody can edit. */
export interface RentalDeck {
  id: string;
  name: string;
  /** The ki it plays with. */
  ki: string[];
  /** Card id → copies. */
  cards: Record<string, number>;
}
export const RENTAL_DECKS = rentalJson as unknown as RentalDeck[];

/**
 * A challenge: a set NPC deck to beat, with a reward the first time (economy.json mission
 * "ch-<id>", hidden from the Missions list, counted by the stat "challenge-<id>", which may also
 * give XP in playerLevels.xp). Each set has its own list, beaten in order; Jōmon's were made by
 * hand, like the others (battle/challenges.json).
 */
export interface Challenge extends RentalDeck {
  /** The card set whose list it's in. */
  setId: string;
  blurb: string;
  /** The cards its name is made of ("Kappa & Tengu"), for other languages. Jōmon's have their own names in i18n. */
  stars?: string[];
  difficulty: 'beginner' | 'intermediate' | 'advanced' | 'expert' | 'meta';
}
// The character challenges (opponents.ts), in their own set "opponents".
export const CHALLENGES = [...(challengeJson as unknown as Challenge[]), ...OPPONENT_CHALLENGES];

/** The sets with challenges, in order (Jōmon first); not the characters'. */
export const CHALLENGE_SETS = [...new Set(CHALLENGES.map((c) => c.setId))].filter((s) => s !== OPPONENT_SET);

/** One set's challenges, in order. */
export const challengesOf = (setId: string) => CHALLENGES.filter((c) => c.setId === setId);

/** The mission behind a challenge's first-win reward, and the stat it counts. */
export const challengeMission = (id: string) => ({ ach: `ch-${id}`, stat: `challenge-${id}` });

/** The XP a challenge's first win gives (its stat's XP), or 0. */
export const challengeXp = (id: string) => PLAYER_LEVELS?.xp[challengeMission(id).stat] ?? 0;

/** A challenge's name in the player's language: its own text, or its star cards' names joined. */
export function challengeName(c: Challenge): string {
  const names = c.stars?.map((id) => CARDS.find((card) => card.id === id)?.name);
  const joined = names?.every(Boolean) ? names.join(t('challenge.nameJoin')) : '';
  return local(`challenges.${c.id}.name`, joined || c.name);
}

/** A challenge's NPC deck. */
export function challengeChoice(c: Challenge): DeckChoice {
  const cards = listOf(c.cards);
  return { id: `challenge-${c.id}`, label: challengeName(c), group: 'challenge', cards, ki: c.ki, problem: battleProblem(cards), cover: coverOf(cards), element: c.ki[0] ?? null };
}

/** A challenge's extra goals (taskStats.ts), with what each asks for. */
export type ChallengeTask =
  | { id: 'weak'; elements: string[] }
  | { id: 'noRealm' }
  | { id: 'setCards'; setId: string; n: number }
  | { id: 'clean' };

/**
 * The tasks a challenge has. weak: when its deck's main element (its first ki) is strong against
 * some. noRealm: once a set at or before the challenge's has Realm cards. setCards: not on the first
 * set's (Jōmon's), where nearly every card is from that set; 8 cards, 12 from Advanced up.
 */
export function challengeTasks(c: Challenge): ChallengeTask[] {
  const tasks: ChallengeTask[] = [];
  const strong = getElement(c.ki[0])?.strongAgainst ?? [];
  if (strong.length) tasks.push({ id: 'weak', elements: strong });
  const at = CHALLENGE_SETS.indexOf(c.setId);
  if (realmSets().some((s) => CHALLENGE_SETS.indexOf(s) >= 0 && CHALLENGE_SETS.indexOf(s) <= at)) tasks.push({ id: 'noRealm' });
  if (at > 0) tasks.push({ id: 'setCards', setId: c.setId, n: c.difficulty === 'beginner' || c.difficulty === 'intermediate' ? 8 : 12 });
  tasks.push({ id: 'clean' });
  return tasks;
}

/** The sets with a Realm card this player can see. */
function realmSets(): string[] {
  return [...new Set(CARDS.filter((c) => battleRules.cards[c.id]?.kind === 'realm').map((c) => c.setId))];
}

/** Does this deck meet a task's deck rule? (Always true for clean, which is about how the battle went.) */
export function deckMeets(task: ChallengeTask, deck: string[]): boolean {
  const def = (id: string) => battleRules.cards[id];
  if (task.id === 'weak') {
    // Every yokai and Clear card is of those elements (both of a dual card's).
    return deck.every((id) => {
      const d = def(id);
      if (d?.kind !== 'yokai' && d?.kind !== 'clear') return true;
      return !!d.element && task.elements.includes(d.element) && (!d.element2 || task.elements.includes(d.element2));
    });
  }
  if (task.id === 'noRealm') return !deck.some((id) => def(id)?.kind === 'realm');
  if (task.id === 'setCards') return deck.filter((id) => setOf(id) === task.setId).length >= task.n;
  return true;
}

/** The tasks done in a challenge won with this deck (null: not known, from an older save) when the NPC scored this many points. */
export function tasksMet(c: Challenge, deck: string[] | null, npcPoints: number): ChallengeTask[] {
  return challengeTasks(c).filter((task) => (task.id === 'clean' ? npcPoints === 0 : !!deck && deckMeets(task, deck)));
}

function setOf(id: string): string | null {
  try {
    return getCard(id).setId;
  } catch {
    return null;
  }
}

const listOf = (cards: Record<string, number>) => Object.entries(cards).flatMap(([id, n]) => Array<string>(n).fill(id));

/** Why a deck can't battle (the battle's own rules), or null. */
function battleProblem(cards: string[]): string | null {
  const unknown = cards.find((id) => !battleRules.cards[id]);
  return cards.length !== battleRules.deckSize
    ? t('battle.deckCount', { n: cards.length, of: battleRules.deckSize })
    : unknown
      ? t('battle.unknownCard', { id: unknown })
      : !cards.some((id) => battleRules.cards[id].kind === 'yokai')
        ? t('battle.noYokai')
        : null;
}

export interface DeckChoice {
  /** Stable id: a saved deck's id, a rental's id, or "random". */
  id: string;
  label: string;
  /** Which list it's in. */
  group: 'mine' | 'rental' | 'test' | 'challenge';
  /** Card ids, or null for a random test deck. */
  cards: string[] | null;
  /** The ki to play with; empty = from the deck's yokai. */
  ki: string[];
  /** Why it can't be used, or null. */
  problem: string | null;
  /** Up to 3 card ids for its deck box, best first (yokai, then rarest). */
  cover: string[];
  /** Its main element (colours the deck box unless `color` is set), or null. */
  element: string | null;
  /** The box colour the player picked, if any. */
  color?: string;
  /** The dice colour the player picked, if any. */
  dice?: string;
  /** The deck's card sleeve and dice look (item ids), if any. */
  sleeve?: string;
  diceLook?: string;
}

/** A deck box's colour: the player's pick, else its main element's. */
export function boxColor(c: DeckChoice): string | null {
  return c.color ?? getElement(c.element)?.color ?? null;
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const apart = (a: string, b: string) => Math.hypot(...rgb(a).map((v, i) => v - rgb(b)[i]));

/**
 * Both players' dice colours. Yours: the one you picked for the deck, else its box's. The NPC's:
 * its box's, unless that is yours (or too like it to tell the dice apart): then the colour least
 * like yours.
 */
export function diceColors(mine: DeckChoice, theirs: DeckChoice): [string, string] {
  const me = mine.dice ?? boxColor(mine) ?? DECK_COLORS[0];
  const wanted = boxColor(theirs);
  if (wanted && apart(wanted, me) >= 70) return [me, wanted];
  return [me, [...DECK_COLORS].sort((a, b) => apart(b, me) - apart(a, me))[0]];
}

/** The deck box's cards: yokai first, then the rarest, then the most copies. */
function coverOf(cards: string[]): string[] {
  const count = new Map<string, number>();
  for (const id of cards) count.set(id, (count.get(id) ?? 0) + 1);
  const rank = (id: string) => {
    const d = battleRules.cards[id];
    let r = 0;
    try {
      r = RARITIES[getCard(id).rarity]?.order ?? 0;
    } catch {
      /* unknown card */
    }
    return (d?.kind === 'yokai' ? 1000 : 0) + r * 10 + (count.get(id) ?? 0);
  };
  return [...count.keys()].sort((a, b) => rank(b) - rank(a)).slice(0, 3);
}

/** The player's saved decks, then the rental decks. */
export function deckChoices(ctx: AppContext): DeckChoice[] {
  const list: DeckChoice[] = [];
  for (const d of ctx.decks.decks) {
    const cards = listOf(d.cards);
    // The deck builder's rules (size, copies, cards owned), then the battle's.
    const problem = validateDeck(d.cards, ctx.backend.state.owned, d.picks)[0]?.message ?? battleProblem(cards);
    const ki = d.picks?.ki ?? [];
    // The player's cover cards first, then the deck's best to fill the box.
    const cover = [...new Set([...(d.cover ?? []).filter((id) => d.cards[id]), ...coverOf(cards)])].slice(0, 3);
    list.push({ id: d.id, label: d.name, group: 'mine', cards, ki, problem, cover, element: ki[0] ?? autoKi(cards)[0] ?? null, color: d.color, dice: d.dice, sleeve: d.sleeve, diceLook: d.diceLook });
  }
  // Rentals are borrowed: the cards don't need to be owned.
  for (const d of RENTAL_DECKS) {
    const cards = listOf(d.cards);
    list.push({ id: d.id, label: t('battle.rentalName', { name: local(`rentals.${d.id}`, d.name) }), group: 'rental', cards, ki: d.ki, problem: battleProblem(cards), cover: coverOf(cards), element: d.ki[0] ?? null });
  }
  return list;
}

/** The NPC's decks: a random one (any element, or one element), or a rental deck. */
export function npcChoices(): DeckChoice[] {
  const random: DeckChoice[] = [{ id: 'random', label: t('battle.random'), group: 'test', cards: null, ki: [], problem: null, cover: [], element: null }];
  for (const e of ELEMENTS) random.push({ id: `random-${e.id}`, label: t('battle.randomOf', { el: e.name }), group: 'test', cards: null, ki: [e.id], problem: null, cover: [], element: e.id });
  const rentals = RENTAL_DECKS.map((d): DeckChoice => {
    const cards = listOf(d.cards);
    return { id: d.id, label: local(`rentals.${d.id}`, d.name), group: 'rental', cards, ki: d.ki, problem: battleProblem(cards), cover: coverOf(cards), element: d.ki[0] ?? null };
  });
  return [...random, ...rentals];
}

/** Ki for a saved deck: the elements of its yokai, most common first (up to 3). */
export function autoKi(cards: string[]): string[] {
  const count = new Map<string, number>();
  for (const id of cards) {
    const d = battleRules.cards[id];
    if (d.kind === 'yokai' && d.element) count.set(d.element, (count.get(d.element) ?? 0) + 1);
  }
  return [...count.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([e]) => e);
}

/**
 * Both players' setups from their deck choices. The same seed gives the same random decks.
 */
export function buildPlayers(mine: DeckChoice, theirs: DeckChoice, seed: number, names = ['Player', 'NPC']): [PlayerSetup, PlayerSetup] {
  const rng = { rng: seed ^ 0x5bd1e995 };
  // A deck with no cards is a random one (of its ki's element, if it has one), made of cards this
  // player can see: no admin-only card from a set that isn't out.
  const seen = new Set(CARDS.map((c) => c.id));
  const rules = { ...battleRules, cards: Object.fromEntries(Object.entries(battleRules.cards).filter(([id]) => seen.has(id))) };
  const setup = (c: DeckChoice) => (c.cards ? { deck: c.cards, kiTypes: c.ki.length ? c.ki : autoKi(c.cards) } : randomDeck(rules, rng, c.ki.length ? c.ki : undefined));
  const me = setup(mine);
  const npc = setup(theirs);
  return [
    { name: names[0], ...me },
    { name: names[1], ...npc },
  ];
}
