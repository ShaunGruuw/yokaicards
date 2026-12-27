/**
 * Turns Yokai Cards' cards.json into battle rules. The card text is the rules: each sentence is read
 * with the patterns below, so changing a number in cards.json changes the game. A sentence no
 * pattern knows is listed in `parseProblems` (the battle screen shows them; npm run battle:test fails).
 */
import { ADMIN_CARDS, REPRINTS, localName, wholeHp } from '../adminCards';
import cardsJson from '../cards.json';
import { WEAKNESS_BONUS } from '../elements';
import elementsJson from '../elements.json';
import { STATUS_DIE } from './statusDie';
import { withAbilityNote } from '../abilityNote';
import { local } from '../text';
import {
  type AbilityChange,
  ANY,
  ATTACK_ONLY,
  CONDITIONS,
  type Ability,
  type AttackDef,
  type BattleCardDef,
  type BattleRules,
  type CardFilter,
  type Condition,
  type Count,
  type Die,
  type Effect,
  type Group,
  type Roll,
  type Span,
  type Test,
  type TrainerDef,
  type When,
  type YokaiFilter,
} from '../../../engine/battle/types';
import { DIE_RANGE, flipRoll } from '../../../engine/battle/dice';

export interface RawAttack {
  name: string;
  cost: string[];
  damage: string | null;
  text: string | null;
}
/** A card as cards.json writes it. */
export interface RawCard {
  id: string;
  kind: 'yokai' | 'clear' | 'item' | 'supply' | 'gear' | 'realm';
  name: string;
  element: string | null;
  /** A dual card's second element. */
  element2?: string;
  hp?: number;
  weakness?: string | null;
  weaknessBonus?: number;
  retreat?: number;
  clearSlots?: number;
  /** Rows its own line needs (worked out below): the ones past "clearSlots" only take Clear cards that name it. */
  ownSlots?: number;
  /** A Great Yokai: worth 2 points when knocked out. */
  great?: boolean;
  /** Worth this many points instead: 3 for an Ancient Yokai. On a Clear card: the yokai it's on. */
  points?: number;
  /** Groups it belongs to (GROUPS), written "a Makai yokai" in card text. On a Clear card: the yokai it's on joins them. */
  tags?: string[];
  /** A yokai's attacks, or a Clear card's two. */
  attacks?: RawAttack[];
  ability?: { name: string; text: string };
  /** On a Clear card: what it does to the ability under it (AbilityChange). Left out: it replaces it, or with no ability of its own leaves it alone. */
  abilityChange?: AbilityChange;
  /** With "clearSlots" on an Item: only Clear cards that name it go on. */
  ownClears?: boolean;
  clearStage?: 1 | 2;
  hpBonus?: number;
  /** A Clear card for a line of its own: the HP its yokai has with it (worked out below), whatever "hpBonus" comes to. */
  wholeHp?: number;
  /** Clear cards: which yokai it goes on (see clearFits). Leave out for "its own element". */
  fits?: 'any' | { yokai?: string[]; elements?: string[] };
  /** Clear II: the Clear I cards (ids) it must follow. Leave out for any Clear I. */
  after?: string[];
  /** A Clear card's attack, when it has one. */
  attack?: RawAttack;
  effect?: string;
}

/** The groups a card's "tags" may name. */
export const GROUPS = ['Makai', 'Kikai', 'Kodai', 'Kurokage'];

const ELEMENT_IDS = (elementsJson as { id: string }[]).map((e) => e.id);

/** The card list being read now (set by readCards): card text may only name cards in its own list. */
let BY_ID = new Map<string, RawCard>();
let BY_NAME = new Map<string, RawCard[]>();
let ATTACK_NAMES = new Set<string>();
const called = (name: string) => BY_NAME.get(name) ?? [];
let YOKAI_NAMES = new Set<string>();
/** A card's English name → its name in the player's language. */
let LOCAL_NAME = new Map<string, string>();
let problems: string[] = [];

// ------------------------------------------------------------------ words

const DASH = '[–-]';

function element(word: string, where: string): string {
  const id = ELEMENT_IDS.find((e) => e.toLowerCase() === word.toLowerCase());
  if (!id) problems.push(`${where}: "${word}" isn't an element.`);
  return id ?? word;
}

/**
 * "Kitsune, Bakecyochin with Flame Dash or Oni" → names, each checked against cards.json. A yokai "with" a
 * Clear card by name is called by that card's.
 */
function names(list: string, where: string): string[] {
  return list.split(/,\s*|\s+or\s+|\s+and\s+/).map((n) => n.trim()).filter(Boolean).map((n) => {
    const [, of, on] = n.match(/^(.+) with (.+)$/) ?? [, n];
    if (!YOKAI_NAMES.has(of!)) problems.push(`${where}: no yokai is called "${of}".`);
    if (!on) return of!;
    const fits = called(on).some((c) => c.kind === 'clear' && typeof c.fits === 'object' && c.fits.yokai?.some((id) => BY_ID.get(id)?.name === of));
    if (!fits) problems.push(`${where}: ${of} has no Clear card called "${on}".`);
    return on;
  });
}

/** "Poisoned", "Poisoned and Burned", "Burned, Confused and Poisoned" → conditions. */
function conditions(list: string, where: string): Condition[] {
  return list.split(/,\s*|\s+or\s+|\s+and\s+/).filter(Boolean).map((w) => {
    const c = w.toLowerCase() as Condition;
    if (!CONDITIONS.includes(c)) problems.push(`${where}: "${w}" isn't a condition.`);
    return c;
  });
}

/** An attack another sentence names → its id (the name in cards.json). */
function attackId(name: string, where: string): string {
  if (!ATTACK_NAMES.has(name)) problems.push(`${where}: no attack is called "${name}".`);
  return name;
}

/**
 * "yokai", "Fire yokai", "Wood or Ice yokai", "Makai yokai" or "Kitsune with Wildfire and Oni" → which yokai. Also
 * "… with no Clear cards", "… with a Clear card", "… with a Clear I" (and no II), "… with a Clear II",
 * "Great Yokai" and "Ancient Yokai".
 */
function which(words: string, where: string): YokaiFilter {
  if (words === 'yokai') return {};
  if (words === 'Great Yokai') return { worth: 2 };
  if (words === 'Ancient Yokai') return { worth: 3 };
  const clears = words.match(/^(.+) with (no Clear cards|a Clear card|a Clear II|a Clear I)$/i);
  if (clears) return { ...which(clears[1], where), clears: /^no/i.test(clears[2]) ? [0, 0] : /II$/i.test(clears[2]) ? [2, 2] : /I$/i.test(clears[2]) ? [1, 1] : [1, 2] };
  const kind = words.match(/^(\w+)(?: or (\w+))? yokai$/);
  if (!kind) return { names: names(words, where) };
  if (kind[2]) return { elements: [element(kind[1], where), element(kind[2], where)] };
  return GROUPS.includes(kind[1]) ? { tag: kind[1] } : { element: element(kind[1], where) };
}

/**
 * "your opponent's Benched yokai that has damage on it", "your Benched Fire yokai", "your Oni in the
 * Active spot", "your Water yokai in play, except any Great Yokai" → a group.
 */
function groupOf(words: string, where: string): Group {
  const more: Partial<Group> = {};
  words = words
    .replace(/, except any great yokai,?$/i, () => ((more.maxWorth = 1), ''))
    .replace(/ in the active spot$/i, () => ((more.spot = 'active'), ''))
    .replace(/ in play$/i, '')
    .replace(/ with (\d+) max HP or less$/i, (_, n) => ((more.maxHp = Number(n)), ''))
    .replace(/ that has (\d+) or more (\w+) ki attached$/i, (_, n, el) => ((more.kiFrom = { n: Number(n), element: element(el, where) }), ''))
    .replace(/ that has any (\w+) ki attached$/i, (_, el) => ((more.ki = element(el, where)), ''));
  const m = words.match(/^(your opponent's|your) (benched |active )?(.+?)(?: that ha(?:s|ve) (damage on (?:it|them)|any ki attached|an ability))?$/i);
  if (!m) {
    problems.push(`${where}: don't know which yokai "${words}" are.`);
    return { side: 'mine' };
  }
  return {
    side: /opponent/i.test(m[1]) ? 'theirs' : 'mine',
    ...(m[2] ? { spot: /benched/i.test(m[2]) ? 'bench' : 'active' } : {}),
    ...which(m[3], where),
    ...(!m[4] ? {} : /^damage/i.test(m[4]) ? { hurt: true } : /ki/.test(m[4]) ? { ki: true } : { ability: true }),
    ...more,
  };
}

/** Names of any kind of card: a yokai, an Item… */
function cardNames(list: string, where: string): string[] {
  const out = list.split(/,\s*|\s+or\s+|\s+and\s+/).filter(Boolean);
  for (const n of out) if (!called(n).length) problems.push(`${where}: no card is called "${n}".`);
  return out;
}

/**
 * "yokai", "Fire yokai", "yokai or Clear card", "Item", "Supply card", "Clear II card", "Clear card that fits Oni", "Oni or
 * Kappa", "Ancient Yokai", "yokai with 50 HP or less", "Item, except any Tea" → which cards.
 */
function cardsOf(words: string, where: string): CardFilter {
  if (/^cards?$/i.test(words)) return {};
  if (/^items?$/i.test(words)) return { kinds: ['item'] };
  if (/^supply cards?$/i.test(words)) return { kinds: ['supply'] };
  if (/^gear$/i.test(words)) return { kinds: ['gear'] };
  if (/^item, supply, gear or realm cards?$/i.test(words)) return { kinds: ['item', 'supply', 'gear', 'realm'] };
  let m = words.match(/^clear(?: (ii|i))? card that fits (.+)$/i);
  if (m) return { kinds: ['clear'], fits: { names: names(m[2], where) }, ...(m[1] ? { stage: m[1].length as 1 | 2 } : {}) };
  // A yokai of any stage.
  if ((m = words.match(/^(.*?)yokai or clear cards?( with .+)?$/i))) return { ...cardsOf(`${m[1]}yokai${m[2] ?? ''}`, where), kinds: ['yokai', 'clear'] };
  if ((m = words.match(/^yokai with a retreat cost of (\d+) or more$/i))) return { kinds: ['yokai'], retreat: Number(m[1]) };
  if ((m = words.match(/^yokai with (\d+) HP or less$/i))) return { kinds: ['yokai'], hp: Number(m[1]) };
  if ((m = words.match(/^yokai with the (.+) attack$/i))) return { kinds: ['yokai', 'clear'], attack: attackId(m[1], where) };
  if ((m = words.match(/^clear (i|ii) cards?$/i))) return { kinds: ['clear'], stage: m[1].length as 1 | 2 };
  if ((m = words.match(/^(great|ancient) yokai$/i))) return { kinds: ['yokai', 'clear'], worth: m[1].toLowerCase() === 'great' ? 2 : 3 };
  if ((m = words.match(/^(.+), except any (.+)$/i))) return { ...cardsOf(m[1], where), except: { names: cardNames(m[2], where) } };
  if ((m = words.match(/^cards from among (.+)$/i))) return { names: cardNames(m[1], where) };
  // Any card by its name: an Item's or a Clear card's, say.
  const each = words.split(/,\s*|\s+or\s+/);
  if (each.every((w) => called(w).length) && !each.every((w) => YOKAI_NAMES.has(w))) return { names: each };
  const { element: el, tag, names: of } = which(words, where);
  return { kinds: ['yokai'], ...(el ? { element: el } : {}), ...(tag ? { tag } : {}), ...(of ? { names: of } : {}) };
}

/** "a Fire ki", "2 Fire ki", "a Water and a Lightning ki", "a ki", "a random ki from among Fire and Water ki" → what comes from the Ki Well. */
function wellOf(words: string, where: string): { n: number; element?: string; from?: string[] }[] {
  let m = words.match(/^a random ki from among (.+) ki$/i);
  if (m) return [{ n: 1, from: elements(m[1], where) }];
  if (/^a ki$/i.test(words)) return [{ n: 1 }];
  // An Any ki pays only Any costs, never an element's.
  if (/^an any ki$/i.test(words)) return [{ n: 1, element: ANY }];
  if ((m = words.match(/^(an?|\d+) (\w+) ki$/i))) return [{ n: count(m[1]), element: element(m[2], where) }];
  return elements(words.replace(/ ki$/, '').replace(/\ban? /gi, ''), where).map((el) => ({ n: 1, element: el }));
}

/** "Fire, Water and Lightning" → elements. */
const elements = (list: string, where: string) => list.split(/,\s*|\s+(?:or|and)\s+/).filter(Boolean).map((e) => element(e, where));

/** A Gear card's name → its id. */
function gearId(name: string, where: string): string {
  const c = called(name).find((x) => x.kind === 'gear');
  if (!c) problems.push(`${where}: no Gear is called "${name}".`);
  return c?.id ?? name;
}

const count = (w: string) => (/^an?$/i.test(w) ? 1 : Number(w));
const range = (die: Die, a: string, b?: string): Roll => ({ die, min: Number(a), max: Number(b ?? a) });
/** One die of any shape, for the patterns below: "a d8". */
const DICE = '(d4|d6|d8|d10|d12|d20)';

// ------------------------------------------------------------------ attack sentences

type Phrase = [RegExp, (m: RegExpMatchArray, where: string) => Effect[]];

/** Clear cards' names ("A or B") → the ids of every card called that. */
function clearIds(list: string, where: string): string[] {
  return list.split(/,\s*|\s+or\s+/).flatMap((name) => {
    const ids = called(name).filter((x) => x.kind === 'clear').map((x) => x.id);
    if (!ids.length) problems.push(`${where}: no Clear card is called "${name}".`);
    return ids;
  });
}

const DEFENDER: Group = { side: 'theirs', spot: 'active' };
const BENCH: Group = { side: 'mine', spot: 'bench' };
const SELF: Group = { side: 'mine', spot: 'self' };
/** A Great Yokai (an Ancient Yokai counts as one). */
const GREAT: YokaiFilter = { worth: 2 };
const BARE: YokaiFilter = { clears: [0, 0] };
/** These effects for a while: on this yokai or the defending one, or (live) on a whole group. */
const lasting = (on: Group, span: Span, ...then: Effect[]): Effect[] => [{ k: 'lasting', on, for: span, then }];
/** When an attack damages it, n damage to the attacker. */
const hitsBack = (n: string): Effect => ({ k: 'when', on: 'damaged', then: [{ k: 'hitFoe', n: Number(n) }] });
/** "… does N more damage if one of these is there" */
const bonusIf = (group: Group, n: string): Effect => ({ k: 'if', test: { count: { of: 'yokai', group } }, then: [{ k: 'bonus', n: Number(n) }] });

/** What "for each …" counts. */
const COUNTS: [RegExp, (m: RegExpMatchArray, where: string) => Count][] = [
  // What the attack did just before (see effect `first`)
  [/^(?:\w+ )?(card|ki) you (?:discarded|revealed) in this way$/i, (m) => ({ of: 'done', what: m[1] === 'ki' ? 'ki' : 'cards' })],
  [/^benched yokai you discarded in this way$/i, () => ({ of: 'done', what: 'yokai' })],
  [/^(.+) you find there$/i, (m, w) => ({ of: 'done', what: 'cards', is: cardsOf(m[1], w) })],
  // Yokai
  [/^benched yokai \(both yours and your opponent's\)$/i, () => ({ of: 'yokai', group: { side: 'both', spot: 'bench' } })],
  [/^of (your opponent's yokai) in play that has an ability$/i, () => ({ of: 'yokai', group: { side: 'theirs', ability: true } })],
  [/^of (your (?:opponent's )?benched .+)$/i, (m, w) => ({ of: 'yokai', group: groupOf(m[1], w) })],
  [/^(.+) on your bench$/i, (m, w) => ({ of: 'yokai', group: { ...BENCH, ...which(m[1], w) } })],
  [/^(.+) you have in play$/i, (m, w) => ({ of: 'yokai', group: { side: 'mine', ...which(m[1], w) } })],
  [/^gear attached to all of your yokai$/i, () => ({ of: 'gear', group: { side: 'mine' } })],
  // Ki
  [/^type of ki attached to this yokai$/i, () => ({ of: 'ki', group: SELF, kinds: true })],
  [/^ki in your opponent's active yokai's retreat cost$/i, () => ({ of: 'retreat', group: DEFENDER })],
  [/^(?:(\w+) )?ki attached to (this yokai|all of your yokai|your opponent's active yokai|all of your opponent's yokai)$/i, (m, w) => ({
    of: 'ki',
    group: /^this/i.test(m[2]) ? SELF : /active/i.test(m[2]) ? DEFENDER : { side: /opponent/i.test(m[2]) ? 'theirs' : 'mine' },
    ...(m[1] ? { element: element(m[1], w) } : {}),
  })],
  // Cards
  [/^card in your (opponent's )?hand$/i, (m) => ({ of: 'cards', side: m[1] ? 'theirs' : 'mine', zone: 'hand' })],
  [/^(.+) in your (opponent's )?(deck|discard pile)$/i, (m, w) => ({ of: 'cards', side: m[2] ? 'theirs' : 'mine', zone: /deck/i.test(m[3]) ? 'deck' : 'discard', is: cardsOf(m[1], w) })],
  // Points, and what happened before
  [/^point you have gotten$/i, () => ({ of: 'points', side: 'mine' })],
  [/^point your opponent has gotten$/i, () => ({ of: 'points', side: 'theirs' })],
  [/^point your opponent got during their last turn$/i, () => ({ of: 'points', side: 'theirs', last: true })],
  [/^time your yokai used (.+) during this game$/i, (m, w) => ({ of: 'used', attack: attackId(m[1], w) })],
  [/^time your yokai have been knocked out during this game$/i, () => ({ of: 'lost' })],
  [/^(.+) in play \(both yours and your opponent's\)$/i, (m, w) => ({ of: 'yokai', group: { side: 'both', ...which(m[1], w) } })],
];

function countOf(words: string, where: string): Count | null {
  for (const [re, make] of COUNTS) {
    const m = words.match(re);
    if (m) return make(m, where);
  }
  return null;
}

const some = (group: Group, more: Partial<Test> = {}): Test => ({ count: { of: 'yokai', group }, ...more });
const ki = (group: Group, more: { element?: string; kinds?: boolean; pieces?: boolean } = {}): Count => ({ of: 'ki', group, ...more });
const numbers = (list: string) => list.match(/\d+/g)!.map(Number);

/** "If …," at the start of a clause: what has to be so. Any clause can follow. */
const TESTS: [string, (m: RegExpMatchArray, where: string) => Test][] = [
  ['a realm is in play', () => ({ count: { of: 'realm' } })],
  ['your opponent has a realm in play', () => ({ count: { of: 'realm' } })],
  // What the attack did just before
  ['you do', () => ({ count: { of: 'done', what: 'yokai' } })],
  ['that card is an? (.+?)', (m, w) => ({ count: { of: 'done', what: 'cards', is: cardsOf(m[1], w) } })],
  // This yokai
  ['this yokai has a gear attached', () => some({ ...SELF, gear: true })],
  ['this yokai has any ki attached', () => some({ ...SELF, ki: true })],
  ['this yokai has any (\\w+) ki attached', (m, w) => some({ ...SELF, ki: element(m[1], w) })],
  ['this yokai has (\\d+) or more different types of ki attached', (m) => ({ count: ki(SELF, { kinds: true }), min: Number(m[1]) })],
  ["this yokai has more ki attached than your opponent's active yokai", () => ({ count: ki(SELF), than: ki(DEFENDER) })],
  ["this yokai and your opponent's active yokai have the same amount of ki attached", () => ({ count: ki(SELF), than: ki(DEFENDER), only: [0] })],
  ["this yokai and your opponent's active yokai have (\\d+) or more of the same type of ki attached", (m) => ({ count: { of: 'sharedKi' }, min: Number(m[1]) })],
  ['the amount of ki attached to both active yokai is (\\d+) or more', (m) => ({ count: ki({ side: 'both', spot: 'active' }), min: Number(m[1]) })],
  ['this yokai has (?:no damage on it|full hp)', () => some({ ...SELF, hurt: false })],
  ['this yokai has damage on it', () => some({ ...SELF, hurt: true })],
  ["this yokai's remaining hp is (\\d+) or less", (m) => some({ ...SELF, hpUpTo: Number(m[1]) })],
  ['this yokai got a clear card this turn and is ([^,]+)', (m, w) => some({ ...SELF, clearedNow: true, names: names(m[1], w) })],
  ['this yokai got a clear card this turn', () => some({ ...SELF, clearedNow: true })],
  ['this yokai moved from your bench to the active spot this turn', () => some({ ...SELF, movedIn: true })],
  ["this yokai didn't move from the bench to the active spot this turn", () => some({ ...SELF, movedIn: false })],
  ["this yokai was damaged by an attack during your opponent's last turn while it was in the active spot", () => some({ ...SELF, struck: true })],
  ['this is the first time this yokai has used an attack after coming into play', () => some({ ...SELF, firstAttack: true })],
  // Their Active
  ["your opponent's active yokai has (no clear cards|a clear card)", (m) => some({ ...DEFENDER, clears: /^no/i.test(m[1]) ? [0, 0] : [1, 2] })],
  ["your opponent's active yokai has a gear attached", () => some({ ...DEFENDER, gear: true })],
  ["your opponent's active yokai's remaining hp is (\\d+) or less", (m) => some({ ...DEFENDER, hpUpTo: Number(m[1]) })],
  ["your opponent's active yokai has an ability", () => some({ ...DEFENDER, ability: true })],
  ["your opponent's active yokai is a great yokai", () => some({ ...DEFENDER, ...GREAT })],
  ["your opponent's active yokai is an? ([^,]+ yokai)", (m, w) => some({ ...DEFENDER, ...which(m[1], w) })],
  ["your opponent's active yokai has (more|less) remaining hp than this yokai", (m) => {
    const [theirs, its]: Count[] = [{ of: 'hp', group: DEFENDER }, { of: 'hp', group: SELF }];
    return m[1].toLowerCase() === 'more' ? { count: theirs, than: its } : { count: its, than: theirs };
  }],
  // Other yokai
  ['any of your benched yokai have damage on them', () => some({ ...BENCH, hurt: true })],
  ['you have any (yokai with a clear ii) on your bench', (m, w) => some({ ...BENCH, ...which(m[1].replace(/ii$/i, 'II'), w) })],
  ['your opponent has any ([^,]+ yokai) in play', (m, w) => some({ side: 'theirs', ...which(m[1], w) })],
  ['you have fewer yokai in play than your opponent', () => ({ count: { of: 'yokai', group: { side: 'theirs' } }, than: { of: 'yokai', group: { side: 'mine' } } })],
  ['you have (\\d+) or more (\\w+) ki in play', (m, w) => ({ count: ki({ side: 'mine' }, { element: element(m[2], w) }), min: Number(m[1]) })],
  ['your yokai in play have (\\d+) or more different types of ki attached', (m) => ({ count: ki({ side: 'mine' }, { kinds: true }), min: Number(m[1]) })],
  ['([^,]+) is on your bench', (m, w) => some({ ...BENCH, names: names(m[1], w) })],
  ['you have another ([^,]+) in play', (m, w) => some({ side: 'mine', other: true, ...which(m[1], w) })],
  ['you have (\\d+) or more different yokai types in play', (m) => ({ count: { of: 'elements', group: { side: 'mine' } }, min: Number(m[1]) })],
  ['your active yokai has the ([^,]+) attack', (m, w) => some({ side: 'mine', spot: 'active', attack: attackId(m[1], w) })],
  ['you have (?:any )?([^,]+) in play', (m, w) => some({ side: 'mine', ...which(m[1], w) })],
  // Cards and points
  ['([^,]+) is in your discard pile', (m, w) => ({ count: { of: 'cards', side: 'mine', zone: 'discard', is: cardsOf(m[1], w) } })],
  ['you have exactly ([\\d, or]+) cards in your hand', (m) => ({ count: { of: 'cards', side: 'mine', zone: 'hand' }, only: numbers(m[1]) })],
  ['your opponent has exactly ([\\d, or]+) cards in their hand', (m) => ({ count: { of: 'cards', side: 'theirs', zone: 'hand' }, only: numbers(m[1]) })],
  ['you have the same number of cards in your hand as your opponent', () => ({ count: { of: 'cards', side: 'mine', zone: 'hand' }, than: { of: 'cards', side: 'theirs', zone: 'hand' }, only: [0] })],
  ['you have no cards in your deck', () => ({ count: { of: 'cards', side: 'mine', zone: 'deck' }, only: [0] })],
  ["you haven't gotten any points", () => ({ count: { of: 'points', side: 'mine' }, only: [0] })],
  ["your opponent hasn't gotten any points", () => ({ count: { of: 'points', side: 'theirs' }, only: [0] })],
  ['you have fewer points than your opponent', () => ({ count: { of: 'points', side: 'theirs' }, than: { of: 'points', side: 'mine' } })],
  ['your opponent has gotten at least (\\d+) points?', (m) => ({ count: { of: 'points', side: 'theirs' }, min: Number(m[1]) })],
  ['your opponent has gotten exactly (\\d+) points?', (m) => ({ count: { of: 'points', side: 'theirs' }, only: [Number(m[1])] })],
  // What happened before
  ['you drew a misfortune this turn', () => ({ count: { of: 'misfortunes' } })],
  ['you played a supply card from your hand during this turn', () => ({ count: { of: 'supplies' } })],
  ["any of your (?:(\\w+) )?yokai were knocked out by damage from an attack during your opponent's last turn", (m, w) => ({ count: { of: 'lost', last: true, ...(m[1] ? { element: element(m[1], w) } : {}) } })],
  ['1 of your yokai used ([^,]+) during your last turn', (m, w) => ({ count: { of: 'used', attack: attackId(m[1], w), last: true } })],
];
const IF = TESTS.map(([words, make]) => [new RegExp(`^if ${words}, (.+)$`, 'i'), make] as const);

/** Pick `n` of a group ("you may": fewer or none is fine), then do this to each. */
const pickYokai = (group: Group, n: number, then: Effect[], how: { upTo?: boolean; random?: boolean; leaves?: boolean } = {}): Effect => ({ k: 'choose', pick: { of: 'yokai', group, ...(n > 1 ? { n } : {}), ...how }, then });
/** Cards from a hand, deck or discard pile go somewhere. */
const takeCards = (from: { side?: 'theirs'; zone: 'hand' | 'deck' | 'discard'; is?: CardFilter; n?: number; upTo?: boolean; random?: boolean }, to: Extract<Effect, { k: 'moveCards' }>): Effect => ({
  k: 'choose',
  pick: { of: 'cards', ...from, side: from.side ?? 'mine' },
  then: [to],
});

/** One clause, without its full stop and with any lead-in ("On 4–6,") removed. Case-insensitive. */
const PHRASES: Phrase[] = [
  [/^this attack does nothing$/i, () => [{ k: 'nothing' }]],
  [/^this attack does (\d+) more damage$/i, (m) => [{ k: 'bonus', n: Number(m[1]) }]],
  [/^this yokai also does (\d+) damage to itself$/i, (m) => [{ k: 'selfDamage', n: Number(m[1]) }]],
  [/^heal (\d+) damage from this yokai$/i, (m) => [{ k: 'healSelf', n: Number(m[1]) }]],
  // Healing on its way: it comes at the end of that turn of yours, wherever the yokai is by then.
  [/^at the end of your next turn, heal (\d+) damage from this yokai$/i, (m) => [{ k: 'healLater', n: Number(m[1]), turns: 1 }]],
  [/^in (\d+) turns, heal (\d+) damage from this yokai$/i, (m) => [{ k: 'healLater', n: Number(m[2]), turns: Number(m[1]) }]],
  [/^discard (an?|\d+) random ki from this yokai$/i, (m) => [{ k: 'discardKi', on: SELF, n: count(m[1]) }]],
  [/^discard (an?|\d+) (?:(\w+) )?ki from this yokai$/i, (m, w) => [{ k: 'discardOwnKi', n: count(m[1]), element: m[2] ? element(m[2], w) : ANY }]],
  // ---- conditions
  [/^your opponent's active yokai is now (\w+(?: and \w+)?)$/i, (m, w) => conditions(m[1], w).map((c) => ({ k: 'condition', c }))],
  [/^this yokai is now (\w+)$/i, (m, w) => conditions(m[1], w).map((c) => ({ k: 'condition', c, to: 'self' }))],
  [/^both active yokai are now (\w+)$/i, (m, w) => conditions(m[1], w).flatMap((c): Effect[] => [{ k: 'condition', c }, { k: 'condition', c, to: 'self' }])],
  [/^your opponent's active yokai is now poisoned, and takes (\d+) damage from it at each checkup$/i, (m) => [{ k: 'condition', c: 'poisoned', poison: Number(m[1]) }]],
  [new RegExp(`^your opponent's active yokai is now asleep, and only wakes up if (\\d+) d6 are all 4${DASH}6$`, 'i'), (m) => [{ k: 'condition', c: 'asleep', wake: Number(m[1]) }]],
  [/^your opponent's active yokai is now (\w+) or (\w+): you choose$/i, (m, w) => [{ k: 'chooseOne', options: [m[1], m[2]].map((x) => ({ label: x, then: conditions(x, w).map((c): Effect => ({ k: 'condition', c })) })) }]],
  [/^your opponent's active yokai gets a random condition it doesn't have: (.+)$/i, (m, w) => [{ k: 'randomCondition', from: conditions(m[1], w) }]],
  [/^this yokai recovers from all conditions$/i, () => [{ k: 'cureSelf' }]],
  [/^if your opponent's active yokai has any conditions, this attack does (\d+) more damage$/i, (m) => [bonusIf({ ...DEFENDER, condition: true }, m[1])]],
  [/^if your opponent's active yokai can't be affected by a condition, this attack does (\d+) more damage$/i, (m) => [bonusIf({ ...DEFENDER, immune: true }, m[1])]],
  [/^move all of this yokai's conditions to your opponent's active yokai$/i, () => [{ k: 'passConditions' }]],
  [/^if this attack knocks out an? (\w+) yokai, your opponent's new active yokai is now (\w+)$/i, (m, w) => {
    const [c] = conditions(m[1], w);
    if (m[2].toLowerCase() !== c) problems.push(`${w}: the condition that spreads should be the same in both halves.`);
    return [{ k: 'spread', c }];
  }],
  [new RegExp(`^put a doom ${DICE} on your opponent's active yokai: it counts down at each checkup, and after 1, that yokai takes (\\d+) damage$`, 'i'), (m) => [{ k: 'doom', die: m[1].toLowerCase() as Die, n: Number(m[2]) }]],
  [/^this attack does (\d+) more damage for each condition affecting your opponent's active yokai$/i, (m) => [{ k: 'per', count: { of: 'conditions', group: DEFENDER }, then: [{ k: 'bonus', n: Number(m[1]) }] }]],
  [/^if your opponent's active yokai is (\w+), heal (\d+) damage from this yokai$/i, (m, w) => [{ k: 'if', test: { count: { of: 'yokai', group: { ...DEFENDER, condition: conditions(m[1], w)[0] } } }, then: [{ k: 'healSelf', n: Number(m[2]) }] }]],
  // ---- for a while: this yokai
  [/^during your next turn, this yokai can't attack$/i, () => lasting(SELF, 'myTurn', { k: 'noAttack' })],
  [/^during your next turn, this yokai can't use (.+)$/i, (m, w) => lasting(SELF, 'myTurn', { k: 'noAttack', attack: attackId(m[1], w) })],
  [/^during your next turn, this yokai's attacks do \+(\d+) damage$/i, (m) => lasting(SELF, 'myTurn', { k: 'power', n: Number(m[1]) })],
  [/^during your next turn, this yokai's (.+) attack does ([+-]\d+) damage$/i, (m, w) => lasting(SELF, 'myTurn', { k: 'power', attack: attackId(m[1], w), n: Number(m[2]) })],
  [/^until this yokai leaves the active spot, its (.+) attack does \+(\d+) damage, and this adds up$/i, (m, w) => lasting(SELF, 'active', { k: 'power', attack: attackId(m[1], w), n: Number(m[2]) })],
  [/^during your opponent's next turn, if this yokai is damaged by an attack, do (\d+) damage to the attacker$/i, (m) => lasting(SELF, 'foeTurn', hitsBack(m[1]))],
  [/^during your opponent's next turn, this yokai takes \+(\d+) damage from attacks$/i, (m) => lasting(SELF, 'foeTurn', { k: 'armor', n: -Number(m[1]) })],
  [/^during your opponent's next turn, this yokai has no weakness$/i, () => lasting(SELF, 'foeTurn', { k: 'noWeakness' })],
  [/^during your opponent's next turn, this yokai takes -(\d+) damage from attacks and has no weakness$/i, (m) => lasting(SELF, 'foeTurn', { k: 'armor', n: Number(m[1]) }, { k: 'noWeakness' })],
  [/^during your opponent's next turn, this yokai takes -(\d+) damage from attacks from your opponent's Great Yokai$/i, (m) => lasting(SELF, 'foeTurn', { k: 'armor', n: Number(m[1]), from: GREAT })],
  [/^during your opponent's next turn, prevent all damage done to this yokai by attacks$/i, () => lasting(SELF, 'foeTurn', { k: 'noDamage' })],
  [/^during your opponent's next turn, prevent all damage done to this yokai by attacks if that damage is (\d+) or less$/i, (m) => lasting(SELF, 'foeTurn', { k: 'noDamage', max: Number(m[1]) })],
  [/^during your opponent's next turn, prevent all damage done to this yokai by attacks from yokai with no clear cards$/i, () => lasting(SELF, 'foeTurn', { k: 'noDamage', from: BARE })],
  [/^during your opponent's next turn, if this yokai is in the active spot when their active yokai retreats, do (\d+) damage to their new active yokai$/i,
    (m) => lasting(SELF, 'foeTurn', { k: 'when', on: 'foeRetreats', active: true, then: [{ k: 'hitFoe', n: Number(m[1]) }] })],
  // ---- for a while: the defending yokai
  [/^during your next turn, the defending yokai takes \+(\d+) damage from attacks$/i, (m) => lasting(DEFENDER, 'myTurn', { k: 'armor', n: -Number(m[1]) })],
  [/^during your opponent's next turn, attacks used by the defending yokai cost (\d+) more ki$/i, (m) => lasting(DEFENDER, 'foeTurn', { k: 'attackCost', n: Number(m[1]) })],
  [/^during your opponent's next turn, attacks used by the defending yokai cost (\d+) more ki, and its retreat cost is (\d+) more$/i,
    (m) => lasting(DEFENDER, 'foeTurn', { k: 'attackCost', n: Number(m[1]) }, { k: 'retreatCost', n: Number(m[2]) })],
  [new RegExp(`^during your opponent's next turn, the defending yokai's attacks fail on a (d4|d6|d8|d10|d12|d20) roll of (\\d+)(?:${DASH}(\\d+))?$`, 'i'), (m) => lasting(DEFENDER, 'foeTurn', { k: 'falter', roll: range(m[1] as Die, m[2], m[3]) })],
  [new RegExp(`^until the defending yokai leaves the active spot, its attacks fail on a (d4|d6|d8|d10|d12|d20) roll of (\\d+)(?:${DASH}(\\d+))?$`, 'i'), (m) => lasting(DEFENDER, 'active', { k: 'falter', roll: range(m[1] as Die, m[2], m[3]) })],
  [/^until the defending yokai leaves the active spot, it has no ability$/i, () => lasting(DEFENDER, 'active', { k: 'noAbility' })],
  [/^during your opponent's next turn, the defending yokai can't use 1 of its attacks, chosen at random$/i, () => [{ k: 'sealAttack' }]],
  [/^during your opponent's next turn, if they attach ki from their ki well to the defending yokai, it is now (\w+)$/i,
    (m, w) => lasting(DEFENDER, 'foeTurn', { k: 'when', on: 'ki', then: conditions(m[1], w).map((c) => ({ k: 'condition', c, to: 'self' })) })],
  [/^at the end of your opponent's next turn, do (\d+) damage to the defending yokai$/i, (m) => lasting(DEFENDER, 'foeTurn', { k: 'when', on: 'turnEnd', then: [{ k: 'selfDamage', n: Number(m[1]) }] })],
  [/^if the defending yokai has no clear cards, it can't attack during your opponent's next turn$/i, () => [{ k: 'if', test: { count: { of: 'yokai', group: { ...DEFENDER, ...BARE } } }, then: [{ k: 'defenderCantAttack' }] }]],
  [/^at the end of your opponent's next turn, the defending yokai is knocked out$/i, () => lasting(DEFENDER, 'foeTurn', { k: 'when', on: 'turnEnd', then: [{ k: 'faint' }] })],
  // ---- for a while: a spot, or a whole side
  [/^during this turn, attacks used by your (.+?) do \+(\d+) damage to your opponent's active yokai$/i, (m, w) => [{ k: 'lasting', on: { side: 'mine', ...which(m[1], w) }, for: 'turn', live: true, then: [{ k: 'power', n: Number(m[2]) }] }]],
  [/^during your opponent's next turn, they can't get any points$/i, () => [{ k: 'lasting', on: { side: 'mine' }, for: 'foeTurn', live: true, then: [{ k: 'noPoints' }] }]],
  [/^choose 1 of your opponent's yokai: at the end of your opponent's next turn, (?:do (\d+) damage to|(knock out)) the yokai in that spot$/i,
    (m) => [{ k: 'choose', pick: { of: 'yokai', group: { side: 'theirs' } }, then: [{ k: 'markSpot', then: [m[2] ? { k: 'faint' } : { k: 'selfDamage', n: Number(m[1]) }] }] }]],
  [/^during your opponent's next turn, they can't attach ki from their ki well to their active yokai$/i, () => [{ k: 'lasting', on: DEFENDER, for: 'foeTurn', live: true, then: [{ k: 'noKi' }] }]],
  [/^during your next turn, attacks used by your (.+) do \+(\d+) damage to your opponent's active yokai$/i, (m, w) => [{ k: 'lasting', on: { side: 'mine', ...which(m[1], w) }, for: 'myTurn', live: true, then: [{ k: 'power', n: Number(m[2]) }] }]],
  [/^(?:the defending yokai|your opponent's active yokai) can't attack during your opponent's next turn$/i, () => [{ k: 'defenderCantAttack' }]],
  [/^during your opponent's next turn, the defending yokai can't attack$/i, () => [{ k: 'defenderCantAttack' }]],
  [/^during your opponent's next turn, the defending yokai can't retreat$/i, () => [{ k: 'defenderCantRetreat' }]],
  [/^discard a random ki from your opponent's active yokai$/i, () => [{ k: 'discardDefenderKi' }]],
  [/^this attack also does (\d+) damage to each of your opponent's benched yokai$/i, (m) => [{ k: 'benchSpread', n: Number(m[1]) }]],
  [/^your opponent can't use any supply cards from their hand during their next turn$/i, () => [{ k: 'noSupplyNextTurn' }]],
  [/^during your opponent's next turn, this yokai takes -?(\d+) (?:less )?damage from attacks$/i, (m) => [{ k: 'reduceNextTurn', n: Number(m[1]) }]],
  [/^if this yokai has at least (\d+) extra (\w+) ki attached, this attack does (\d+) more damage$/i,
    (m, w) => [{ k: 'extraKiBonus', extra: Number(m[1]), element: element(m[2], w), bonus: Number(m[3]) }]],
  [/^this attack does (\d+) more damage for each ki attached to your opponent's active yokai$/i, (m) => [{ k: 'per', count: { of: 'ki', group: DEFENDER }, then: [{ k: 'bonus', n: Number(m[1]) }] }]],
  [/^this attack does (\d+) damage for each of your benched (\w+) yokai$/i, (m, w) => [{ k: 'per', count: { of: 'yokai', group: { ...BENCH, element: element(m[2], w) } }, then: [{ k: 'damage', n: Number(m[1]) }] }]],
  [/^each player draws a card$/i, () => [{ k: 'draw', n: 1, both: true }]],
  [/^look at your opponent's hand, and this attack does (\d+) damage for each (.+) card you find there$/i, (m, w) => [
    { k: 'first', then: [{ k: 'revealOppHand' }] },
    { k: 'per', count: { of: 'cards', side: 'theirs', zone: 'hand', is: cardsOf(`${m[2]} card`, w) }, then: [{ k: 'damage', n: Number(m[1]) }] },
  ]],
  [/^this attack does (\d+) damage for each of your benched yokai$/i, (m) => [{ k: 'per', count: { of: 'yokai', group: BENCH }, then: [{ k: 'damage', n: Number(m[1]) }] }]],
  [/^this attack does (\d+) more damage for each of your benched yokai with (.+)$/i, (m, w) => [{ k: 'per', count: { of: 'yokai', group: { ...BENCH, clear: clearIds(m[2], w) } }, then: [{ k: 'bonus', n: Number(m[1]) }] }]],
  [/^if your opponent's active yokai has damage on it, this attack does (\d+) more damage$/i, (m) => [bonusIf({ ...DEFENDER, hurt: true }, m[1])]],
  [/^if this yokai has damage on it, this attack does (\d+) more damage$/i, (m) => [bonusIf({ side: 'mine', spot: 'self', hurt: true }, m[1])]],
  [/^1 of your opponent's yokai is chosen at random (\d+) times: each time, do (\d+) damage to it$/i, (m) => [{ k: 'randomHits', times: Number(m[1]), n: Number(m[2]) }]],
  [/^discard all ki from this yokai$/i, () => [{ k: 'discardAllKi' }]],
  [/^this attack also does (\d+) damage to 1 of your benched yokai$/i, (m) => [{ k: 'hitOwnBench', n: Number(m[1]) }]],
  [/^this attack does (\d+) damage to 1 of your opponent's benched yokai$/i, (m) => [{ k: 'snipeBench', n: Number(m[1]) }]],
  [/^switch this yokai with 1 of your benched yokai$/i, () => [{ k: 'switchSelf' }]],
  [/^switch out your opponent's active yokai to the bench$/i, () => [{ k: 'switchOpponent' }]],
  [/^your opponent shuffles their active yokai back into their deck$/i, () => [{ k: 'shuffleAway' }]],
  [/^discard a random card from your opponent's hand$/i, () => [{ k: 'discardOppHand' }]],
  [/^discard a realm in play$/i, () => [{ k: 'discardRealm' }]],
  [/^discard it$/i, () => [{ k: 'discardRealm' }]],
  [/^put its newest clear card into your opponent's hand$/i, () => [{ k: 'returnNewestClear' }]],
  [/^1 attack from among the yokai and Clear cards in your opponent's hand and deck is chosen at random, and you use the chosen attack as this attack$/i, () => [{ k: 'copyRandomAttack' }]],
  [/^draw (an?|\d+) cards?$/i, (m) => [{ k: 'draw', n: count(m[1]) }]],
  [new RegExp(`^put 1 random (?:(${ELEMENT_IDS.join('|')}) )?yokai( or clear card)? from your deck into your hand$`, 'i'), (m, w) => [{ k: 'drawYokai', ...(m[1] ? { element: element(m[1], w) } : {}), ...(m[2] ? { clears: true } : {}) }]],
  [/^put 1 random yokai from your deck onto your bench$/i, () => [takeCards({ zone: 'deck', is: { kinds: ['yokai'] }, random: true }, { k: 'moveCards', to: 'bench' })]],
  [/^put 1 random (.+) from your deck onto your bench$/i, (m, w) => [{ k: 'benchFromDeck', names: names(m[1], w) }]],
  // An Any ki, which pays only Any costs (see wellOf).
  [/^take an any ki from your ki well and attach it to this yokai$/i, () => [{ k: 'wellKi', self: true, n: 1, element: ANY }]],
  [/^take an? (\w+) ki from your ki well and attach it to this yokai$/i, (m, w) => [{ k: 'attachKiSelf', element: element(m[1], w) }]],
  [/^during your opponent's next turn, attacks used by the defending yokai do -(\d+) damage$/i, (m) => [{ k: 'weakenNextTurn', n: Number(m[1]) }]],
  [/^heal from this yokai the same amount of damage you did to your opponent's active yokai$/i, () => [{ k: 'drain' }]],
  [/^choose 1 of your opponent's yokai's attacks and use it as this attack$/i, () => [{ k: 'copyAttack', free: true }]],
  [/^choose 1 of your opponent's active yokai's attacks and use it as this attack$/i, () => [{ k: 'copyAttack', from: DEFENDER, free: true }]],
  [/^choose 1 of your benched yokai's attacks, except any great yokai, and use it as this attack$/i, () => [{ k: 'copyAttack', from: { ...BENCH, maxWorth: 1 }, free: true }]],
  [/^if your opponent's active yokai is ((?!an? )[^,]+), this attack does (\d+) more damage$/i, (m, w) => [
    bonusIf({ ...DEFENDER, ...(CONDITIONS.includes(m[1].toLowerCase() as Condition) ? { condition: conditions(m[1], w)[0] } : { names: names(m[1], w) }) }, m[2]),
  ]],
  [/^this attack does (\d+) damage to 1 of your opponent's yokai$/i, (m) => [{ k: 'snipe', n: Number(m[1]) }]],
  [/^during your opponent's next turn, prevent all damage from—and effects of—attacks done to this yokai$/i, () => [{ k: 'protect' }]],
  [/^take an? (\w+) ki from your ki well and attach it to 1 of your benched (\w+) yokai$/i, (m, w) => {
    if (m[1].toLowerCase() !== m[2].toLowerCase()) problems.push(`${w}: the ki and the yokai should be the same element.`);
    return [{ k: 'attachKiBench', element: element(m[1], w) }];
  }],
  // ---- when and for how much it can be used
  [/^you can use this attack only if you have (.+) on your bench$/i, (m, w) => names(m[1], w).map((n) => ({ k: 'needs', test: some({ ...BENCH, names: [n] }) }))],
  [/^(if .+), this attack can be used for (\d+) (\w+) ki$/i, (m, w) => {
    const t = testOf(`${m[1]}, this attack does nothing`, w);
    if (!t) problems.push(`${w}: don't know "${m[1]}".`);
    return t ? [{ k: 'altCost', test: t.test, cost: Array<string>(Number(m[2])).fill(element(m[3], w)) }] : [];
  }],
  // ---- how much damage
  [/^this attack does (\d+) damage to your opponent's active yokai$/i, (m) => [{ k: 'bonus', n: Number(m[1]) }]],
  [/^this attack does -(\d+) damage$/i, (m) => [{ k: 'bonus', n: -Number(m[1]) }]],
  [/^this attack does damage to your opponent's active yokai equal to the damage this yokai has on it$/i, () => [{ k: 'per', count: { of: 'damage', group: SELF }, then: [{ k: 'damage', n: 1 }] }]],
  [/^this attack does damage to your opponent's active yokai equal to this yokai's remaining hp$/i, () => [{ k: 'per', count: { of: 'hp', group: SELF }, then: [{ k: 'damage', n: 1 }] }]],
  [/^this attack does more damage equal to the damage this yokai has on it$/i, () => [{ k: 'per', count: { of: 'damage', group: SELF }, then: [{ k: 'bonus', n: 1 }] }]],
  [/^this attack's damage is reduced by the amount of damage this yokai has on it$/i, () => [{ k: 'per', count: { of: 'damage', group: SELF }, then: [{ k: 'bonus', n: -1 }] }]],
  [/^this attack's damage isn't affected by weakness$/i, () => [{ k: 'pierce', weakness: true }]],
  [/^this attack's damage isn't affected by any effects on your opponent's active yokai$/i, () => [{ k: 'pierce', effects: true }]],
  [/^this attack's damage isn't affected by weakness or by any effects on your opponent's active yokai$/i, () => [{ k: 'pierce', weakness: true, effects: true }]],
  [/^if this yokai has at least (\d+) extra (\w+) ki attached, (.+)$/i, (m, w) => [{ k: 'extraKi', extra: Number(m[1]), element: element(m[2], w), then: phrase(m[3], w) }]],
  [/^reveal all of the (.+) in your hand, and this attack does (\d+) damage for each card you revealed in this way$/i, (m, w) => [
    { k: 'first', then: [{ k: 'reveal', is: cardsOf(m[1], w) }] },
    { k: 'per', count: { of: 'done', what: 'cards' }, then: [{ k: 'damage', n: Number(m[2]) }] },
  ]],
  [/^reveal all of your yokai in play and in your hand that have the (.+) attack, and this attack does (\d+) damage for each yokai you revealed in this way$/i, (m, w) => {
    const has = attackId(m[1], w);
    const counts: Count[] = [{ of: 'yokai', group: { side: 'mine', attack: has } }, { of: 'done', what: 'cards' }];
    return [{ k: 'first', then: [{ k: 'reveal', is: { kinds: ['yokai'], attack: has } }] }, { k: 'per', count: { of: 'sum', counts }, then: [{ k: 'damage', n: Number(m[2]) }] }];
  }],
  // ---- damage to others
  [/^this attack does (\d+) damage to each of your opponent's yokai$/i, (m) => [{ k: 'bonus', n: Number(m[1]) }, { k: 'benchSpread', n: Number(m[1]) }]],
  [/^during your next turn, this yokai's (.+) attack does \+(\d+) damage to each of your opponent's yokai$/i, (m, w) => lasting(SELF, 'myTurn', { k: 'power', attack: attackId(m[1], w), n: Number(m[2]), all: true })],
  [/^this attack also does (\d+) damage to each of (.+)$/i, (m, w) => [{ k: 'hitGroup', on: groupOf(m[2], w), n: Number(m[1]) }]],
  [/^this yokai also does (\d+) damage to itself and (\d+) damage to all benched yokai \(both yours and your opponent's\)$/i, (m) => [{ k: 'selfDamage', n: Number(m[1]) }, { k: 'hitGroup', on: { side: 'both', spot: 'bench' }, n: Number(m[2]) }]],
  [/^this attack does (\d+) damage to (\d+) of (.+) for each ki attached to that yokai$/i, (m, w) => [
    pickYokai(groupOf(m[3], w), Number(m[2]), [{ k: 'per', count: ki({ side: 'both', spot: 'target' }), then: [{ k: 'strike', n: Number(m[1]) }] }]),
  ]],
  [/^this attack (?:also )?does (\d+) damage to (\d+) of (.+?)(, chosen at random)?$/i, (m, w) => [pickYokai(groupOf(m[3], w), Number(m[2]), [{ k: 'strike', n: Number(m[1]) }], m[4] ? { random: true } : {})]],
  [/^1 (of your opponent's(?: benched)? yokai|other yokai \(either yours or your opponent's\)) is chosen at random (?:(\d+) times?|for each (.+?)): each time, (?:also )?do (\d+) damage to it$/i, (m, w) => {
    const on: Group = /^other/i.test(m[1]) ? { side: 'both', other: true } : groupOf(m[1].slice(3), w);
    const hit = pickYokai(on, 1, [{ k: 'strike', n: Number(m[4]) }], { random: true });
    if (m[2]) return Array<Effect>(Number(m[2])).fill(hit);
    const each = countOf(m[3], w);
    if (!each) problems.push(`${w}: don't know "for each ${m[3]}".`);
    return each ? [{ k: 'repeat', count: each, then: [hit] }] : [];
  }],
  [/^if your opponent's yokai is knocked out by damage from this attack, (.+)$/i, (m, w) => [{ k: 'ifKnockedOut', then: phrase(m[1], w) }]],
  // ---- their Active
  [/^(?:knock out your opponent's active yokai|your opponent's active yokai is knocked out)$/i, () => [{ k: 'knockOutFoe' }]],
  [/^discard your opponent's active yokai$/i, () => [{ k: 'shuffleAway', to: 'discard' }]],
  [/^put your opponent's active yokai into their hand$/i, () => [{ k: 'shuffleAway', to: 'hand' }]],
  [/^halve your opponent's active yokai's remaining hp, rounded down$/i, () => [{ k: 'setHp' }]],
  [/^your opponent's active yokai's remaining hp is now (\d+)$/i, (m) => [{ k: 'setHp', n: Number(m[1]) }]],
  [/^discard all gear from your opponent's active yokai$/i, () => [{ k: 'stripGear', on: DEFENDER }]],
  [/^before doing damage, discard all gear from your opponent's active yokai$/i, () => [{ k: 'first', then: [{ k: 'stripGear', on: DEFENDER }] }]],
  [/^before doing damage, shuffle all gear from each of your opponent's yokai into their deck$/i, () => [{ k: 'first', then: [{ k: 'stripGear', on: { side: 'theirs' }, to: 'deck' }] }]],
  [/^switch in 1 of (your opponent's benched .+) to the active spot$/i, (m, w) => [pickYokai(groupOf(m[1], w), 1, [{ k: 'pullIn' }])]],
  // ---- itself
  [/^(you may )?switch this yokai with 1 of (your benched .+)$/i, (m, w) => [pickYokai(groupOf(m[2], w), 1, [{ k: 'switchSelf' }], m[1] ? { upTo: true } : {})]],
  [/^shuffle this yokai(?: and all attached cards)? into your deck$/i, () => [{ k: 'shuffleSelf' }]],
  [/^you may shuffle this yokai and all attached cards into your deck$/i, () => [{ k: 'chooseOne', options: [{ label: 'Shuffle it in', then: [{ k: 'shuffleSelf' }] }, { label: 'Stay', then: [] }] }]],
  [/^put 1 random clear card that fits it from your deck onto this yokai$/i, () => [{ k: 'clearSelf' }]],
  // ---- healing
  [/^heal (\d+) damage from your opponent's active yokai$/i, (m) => [{ k: 'healGroup', on: DEFENDER, n: Number(m[1]) }]],
  [/^heal (\d+) damage from each of (your .+)$/i, (m, w) => [{ k: 'healGroup', on: groupOf(m[2], w), n: Number(m[1]) }]],
  [/^heal (\d+) damage from (\d+) of (your .+)$/i, (m, w) => [pickYokai({ ...groupOf(m[3], w), hurt: true }, Number(m[2]), [{ k: 'heal', n: Number(m[1]) }])]],
  // ---- ki
  [/^discard all (\w+)(?: and (\w+))? ki from this yokai$/i, (m, w) => [m[1], m[2]].filter(Boolean).map((x): Effect => {
    const el = element(x, w);
    return { k: 'per', count: ki(SELF, { element: el, pieces: true }), then: [{ k: 'discardOwnKi', n: 1, element: el }] };
  })],
  [/^discard an? (\w+(?:, \w+)* and (?:an? )?\w+) ki from this yokai$/i, (m, w) => elements(m[1].replace(/\band an? /i, 'and '), w).map((el) => ({ k: 'discardOwnKi', n: 1, element: el }))],
  [/^discard a random ki from both active yokai$/i, () => [{ k: 'discardDefenderKi' }, { k: 'discardKi', on: SELF, n: 1 }]],
  [/^discard (an?|\d+) random ki from among the ki attached to all (yokai \(both yours and your opponent's\)|of your yokai)$/i, (m) => [{ k: 'discardKi', on: { side: /^of/i.test(m[2]) ? 'mine' : 'both' }, n: count(m[1]) }]],
  [/^discard (\d+) random ki from your opponent's active yokai$/i, (m) => [{ k: 'discardKi', on: DEFENDER, n: Number(m[1]) }]],
  [/^discard an? (\w+) ki from your opponent's active yokai$/i, (m, w) => [{ k: 'discardKi', on: DEFENDER, n: 1, element: element(m[1], w) }]],
  [/^choose (\d+) of (your benched .+): take (.+? ki) from your ki well and attach it to each of them$/i, (m, w) => [pickYokai(groupOf(m[2], w), Number(m[1]), wellOf(m[3], w).map((x) => ({ k: 'wellKi', ...x })))]],
  [/^take (.+ ki) from your ki well and attach (?:it|them) to (.+)$/i, (m, w) => {
    const give = wellOf(m[1], w);
    if (/^this yokai$/i.test(m[2])) return give.map((x) => ({ k: 'wellKi', ...x, self: true }));
    const spread = m[2].match(/^(your .+) in any way you like$/i);
    // One at a time, each where you like.
    if (spread) return give.flatMap((x) => Array.from({ length: x.n }, () => pickYokai(groupOf(spread[1], w), 1, [{ k: 'wellKi', ...x, n: 1 }])));
    const one = m[2].match(/^(?:1 of )?(your .+)$/i);
    return [pickYokai(one ? groupOf(one[1], w) : { side: 'mine', names: names(m[2], w) }, 1, give.map((x) => ({ k: 'wellKi', ...x })))];
  }],
  [/^move (all|\d+)( random)?(?: (\w+))? ki from this yokai to 1 of (your benched .+)$/i, (m, w) => [
    pickYokai(groupOf(m[4], w), 1, [{ k: 'giveKi', ...(/^all$/i.test(m[1]) ? {} : { n: Number(m[1]) }), ...(m[2] ? { random: true } : {}), ...(m[3] ? { element: element(m[3], w) } : {}) }]),
  ]],
  [/^move all ki from this yokai to (your benched .+) in any way you like$/i, (m, w) => [{ k: 'repeat', count: ki(SELF, { pieces: true }), then: [pickYokai(groupOf(m[1], w), 1, [{ k: 'giveKi', n: 1 }])] }]],
  [/^you may move any amount of ki from your yokai in play to your other yokai in any way you like$/i, () => [{ k: 'shiftKi' }]],
  [/^change the type of a random ki attached to your opponent's active yokai to 1 of the following at random: (.+)$/i, (m, w) => [{ k: 'changeKi', to: elements(m[1], w) }]],
  [/^change the type of the next ki that will be generated for your opponent to 1 of the following at random: (.+)$/i, (m, w) => [{ k: 'changeKi', to: elements(m[1], w), next: true }]],
  // ---- cards
  [/^shuffle your hand into your deck$/i, () => [{ k: 'shuffleHand' }]],
  [/^draw cards until you have the same number of cards in your hand as your opponent$/i, () => [{ k: 'drawTo', n: 'theirs' }]],
  [/^discard the top (?:(\d+) cards|card) of (your|your opponent's|each player's) deck$/i, (m) => {
    const n = Number(m[1] ?? 1);
    const who = m[2].toLowerCase();
    return [...(who !== "your opponent's" ? [{ k: 'mill', side: 'mine', n } as const] : []), ...(who !== 'your' ? [{ k: 'mill', side: 'theirs', n } as const] : [])];
  }],
  [/^reveal the top (\d+) cards of your deck$/i, (m) => [{ k: 'reveal', top: Number(m[1]) }]],
  // Part of `reveal`.
  [/^shuffle the revealed cards back into your deck$/i, () => []],
  [/^(?:put (an?|\d+) random|put) (.+?) from your (deck|discard pile) (into your hand|onto your bench)$/i, (m, w) => [
    takeCards({ zone: /deck/i.test(m[3]) ? 'deck' : 'discard', is: cardsOf(m[2], w), ...(count(m[1] ?? 'a') > 1 ? { n: count(m[1]) } : {}), random: true }, { k: 'moveCards', to: /hand/i.test(m[4]) ? 'hand' : 'bench' }),
  ]],
  [/^discard (?:a card|(up to )?(\d+) (cards|gear)) from your hand$/i, (m, w) => {
    const n = Number(m[2] ?? 1);
    return [takeCards({ zone: 'hand', ...(m[3] && /gear/i.test(m[3]) ? { is: cardsOf(m[3], w) } : {}), ...(n > 1 ? { n } : {}), ...(m[1] ? { upTo: true } : {}) }, { k: 'moveCards', to: 'discard' })];
  }],
  [/^you may discard (1|any number) of (your benched .+)$/i, (m, w) => [pickYokai(groupOf(m[2], w), m[1] === '1' ? 1 : 99, [{ k: 'discardYokai' }], { upTo: true })]],
  [/^your opponent reveals their hand$/i, () => [{ k: 'revealOppHand' }]],
  [/^choose an? (.+) you find there and (discard it|shuffle it into your opponent's deck)$/i, (m, w) => [takeCards({ side: 'theirs', zone: 'hand', is: cardsOf(m[1], w) }, { k: 'moveCards', to: /^discard/i.test(m[2]) ? 'discard' : 'deck' })]],
  [/^your opponent reveals their hand, and you discard an? (.+) you find there$/i, (m, w) => [{ k: 'revealOppHand' }, takeCards({ side: 'theirs', zone: 'hand', is: cardsOf(m[1], w) }, { k: 'moveCards', to: 'discard' })]],
  [/^your opponent reveals a random card from their hand and shuffles it into their deck$/i, () => [takeCards({ side: 'theirs', zone: 'hand', random: true }, { k: 'moveCards', to: 'deck', show: 'both' })]],
  [/^look at a random card from your opponent's hand and shuffle it into their deck$/i, () => [takeCards({ side: 'theirs', zone: 'hand', random: true }, { k: 'moveCards', to: 'deck', show: 'me' })]],
  [/^discard a random (item|gear|supply card) from your opponent's hand$/i, (m, w) => [takeCards({ side: 'theirs', zone: 'hand', is: cardsOf(m[1], w), random: true }, { k: 'moveCards', to: 'discard' })]],
  // ---- what the opponent can't do next turn
  [/^during your opponent's next turn, they can't (?:play|use) any items from their hand$/i, () => [{ k: 'lockCards', kinds: ['item'] }]],
  [/^during your opponent's next turn, they can't (?:play|use) any item, supply, gear or realm cards from their hand$/i, () => [{ k: 'lockCards', kinds: ['item', 'supply', 'gear', 'realm'] }]],
  [/^during your opponent's next turn, they can't play any clear cards on their yokai$/i, () => [{ k: 'lockCards', kinds: ['clear'] }]],
  // ---- for each, and if
  [/^this attack does (\d+) (more )?damage for each (.+)$/i, (m, w) => forEach(m[3], [{ k: m[2] ? 'bonus' : 'damage', n: Number(m[1]) }], w)],
  [/^draw a card for each (.+)$/i, (m, w) => forEach(m[1], [{ k: 'draw', n: 1 }], w)],
  [/^if .+$/i, (m, w) => {
    const t = testOf(m[0], w);
    if (!t) problems.push(`${w}: don't know "${m[0]}".`);
    return t ? [{ k: 'if', test: t.test, then: clauses(t.clause, w) }] : [];
  }],
];

/** "for each …": these effects with their amounts times that. */
function forEach(words: string, then: Effect[], where: string): Effect[] {
  const c = countOf(words, where);
  if (!c) problems.push(`${where}: don't know "for each ${words}".`);
  return c ? [{ k: 'per', count: c, then }] : [];
}

/** "If this yokai is hurt, heal it" → the test, and the clause after it. */
function testOf(text: string, where: string): { test: Test; clause: string } | null {
  for (const [re, make] of IF) {
    const m = text.match(re);
    if (m) return { test: make(m, where), clause: m[m.length - 1] };
  }
  return null;
}

/** "this attack does 60 more damage, and your opponent's Active yokai is now Paralyzed": one clause, or two. */
function clauses(text: string, where: string): Effect[] {
  const m = text.match(/^(this attack does \d+ more damage), and (.+)$/i);
  return m ? [...phrase(m[1], where), ...phrase(m[2], where)] : phrase(text, where);
}

/** "Great Blessing: X. Blessing: Y. Misfortune: Z." after `at`: what each fortune does, in Fortune's order. A fortune left out does nothing. */
const FORTUNES = ['misfortune', 'blessing', 'great blessing'];
function omikuji(list: string[], at: number, out: Effect[], where: string, read: (clause: string) => Effect[]): number {
  const by: Effect[][] = [[], [], []];
  let i = at;
  for (; i + 1 < list.length; i++) {
    const m = list[i + 1].match(/^(Great Blessing|Blessing|Misfortune): (.+)$/i);
    if (!m) break;
    by[FORTUNES.indexOf(m[1].toLowerCase())] = read(m[2]);
  }
  if (i === at) problems.push(`${where}: "${list[at]}." needs "Great Blessing: …", "Blessing: …" or "Misfortune: …" after it.`);
  out.push({ k: 'omikuji', by });
  return i;
}

function phrase(text: string, where: string): Effect[] {
  for (const [re, make] of PHRASES) {
    const m = text.match(re);
    if (m) return make(m, where);
  }
  problems.push(`${where}: don't know "${text}".`);
  return [];
}

function sentences(text: string): string[] {
  return text.split(/(?<=\.)\s+(?=[A-Z])/).map((s) => s.replace(/\.$/, '').trim()).filter(Boolean);
}

/** Our own dice: attacks read whole, because their sentences only mean something together. */
const OWN_DICE: [RegExp, (m: RegExpMatchArray) => Effect[]][] = [
  [new RegExp(`^Roll a ${DICE}\\. On \\d+${DASH}\\d+, paint 1 of the daruma's eyes\\. On (\\d+)${DASH}(\\d+), or instead of rolling when both eyes are painted, this attack does (\\d+) more damage, and both eyes are blank again\\.$`), (m) => [
    { k: 'daruma', roll: range(m[1] as Die, m[2], m[3]), n: Number(m[4]) },
  ]],
  [/^Roll 3 d6, up to (\d+) times; stop when you like\. Only the last roll counts\. Pair: (\d+) damage times the third die\. Three of a kind or 4-5-6: (\d+) damage\. 1-2-3: no damage, and this yokai does (\d+) damage to itself\. Anything else: no damage\.$/, (m) => [
    { k: 'first', then: [{ k: 'chinchirorin', rolls: Number(m[1]), per: Number(m[2]), big: Number(m[3]), hurt: Number(m[4]) }] },
    { k: 'pushedDamage' },
  ]],
  [/^Roll the Kitsune Die \((\d+(?:, \d+){5})\)\. You may turn it upside down\. This attack does the top number's damage, and heals the bottom number's damage from this yokai\.$/, (m) => [
    { k: 'first', then: [{ k: 'twoFaced', faces: m[1].split(', ').map(Number) }] },
    { k: 'pushedDamage' },
  ]],
  [/^The Tanuki Die turns into the last die your opponent rolled \(or a d6\)\. Roll it\. If it lands on its highest number, this attack does (\d+) times that number more damage\. Special dice do what they usually do\.$/, (m) => [{ k: 'tanukiDie', per: Number(m[1]) }]],
  [/^If no Candle Die is lit, light one \(d12\)\. At the end of each player's turn, starting with your opponent's next, that player rolls it\. On a 1, it goes out, and their Active yokai takes (\d+) damage\. Otherwise it becomes the next smaller die, down to a d4\.$/, (m) => [{ k: 'candle', n: Number(m[1]) }]],
];

/** An attack's (or ability's) text → effects. Dice sentences take the clauses after them. */
function parseAttackText(text: string | null, where: string): Effect[] {
  if (!text) return [];
  for (const [re, make] of OWN_DICE) {
    const m = text.match(re);
    if (m) return make(m);
  }
  const twice = text.match(/^This attack is used twice in a row\. The second attack does (\d+) damage\.\s*\(If the first attack knocks out your opponent's Active yokai, the second attack is used after your opponent chooses a new Active yokai\.\)$/i);
  if (twice) return [{ k: 'secondAttack', n: Number(twice[1]) }];
  const list = sentences(text);
  const out: Effect[] = [];
  /** Where the last sentence's effects start in `out`. */
  let last = 0;
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    let m: RegExpMatchArray | null;
    const before = last;
    last = out.length;
    if ((m = s.match(/^Remove (\w+) from your opponent's Active yokai$/i))) {
      // "Remove Burned from your opponent's Active yokai. If you did, this attack does 50 more damage."
      const [c] = conditions(m[1], where);
      const more = list[i + 1]?.match(/^If you did, this attack does (\d+) more damage$/i);
      if (more) i++;
      out.push(more ? { k: 'if', test: { count: { of: 'yokai', group: { ...DEFENDER, condition: c } } }, then: [{ k: 'bonus', n: Number(more[1]) }, { k: 'cureFoe', c }] } : { k: 'cureFoe', c });
    } else if ((m = s.match(new RegExp(`^Each player rolls an? ${DICE}$`, 'i')))) {
      // "Each player rolls a d6. If yours is higher, X. If theirs is, Y." A tie does nothing.
      const win = list[i + 1]?.match(/^If yours is higher, (.+)$/i);
      const lose = win && list[i + 2]?.match(/^If theirs is(?: higher)?, (.+)$/i);
      if (!win) problems.push(`${where}: "${s}." needs "If yours is higher, …" after it.`);
      i += lose ? 2 : win ? 1 : 0;
      out.push({ k: 'contest', die: m[1].toLowerCase() as Die, then: win ? phrase(win[1], where) : [], ...(lose ? { else: phrase(lose[1], where) } : {}) });
    } else if ((m = s.match(/^Choose an? ((?:d\d+, )*d\d+,? or d\d+) and roll it$/i))) {
      // "Choose a d4, d6 or d20 and roll it. If it lands on its highest number, this attack does 10 times that number more damage."
      // Chosen before the damage; every die is worth the same on average, the big ones are long shots.
      const dice = m[1].split(/,? or |, /).map((d) => d.toLowerCase() as Die);
      const times = list[i + 1]?.match(/^If it lands on its highest number, this attack does (\d+) times that number more damage$/i);
      if (!times) problems.push(`${where}: "${s}." needs "If it lands on its highest number, …" after it.`);
      else i++;
      for (const d of dice) if (!DIE_RANGE[d] || d === '2d6') problems.push(`${where}: "${d}" isn't a die.`);
      const n = Number(times?.[1] ?? 0);
      out.push({ k: 'first', then: [{ k: 'chooseOne', options: dice.map((d) => {
        const top = DIE_RANGE[d]?.[1] ?? 6;
        return { label: d, then: [{ k: 'onRoll', roll: { die: d, min: top, max: top }, then: [{ k: 'boostAll', n: n * top }] }] };
      }) }] });
    } else if (/^nothing can stop this attack's conditions$/i.test(s)) {
      // Every condition the sentences before give lands even on a yokai that can't be affected by it.
      const given = within(out).filter((e) => e.k === 'condition');
      if (!given.length) problems.push(`${where}: "${s}." needs a condition before it.`);
      for (const e of given) if (e.k === 'condition') e.through = true;
    } else if (/^if this yokai doesn't have the necessary ki to use that attack, this attack does nothing$/i.test(s)) {
      for (const e of out) for (const x of e.k === 'onRoll' ? e.then : [e]) if (x.k === 'copyAttack') delete x.free;
    } else if ((m = s.match(/^If you can't(?: discard \d+ cards)?, this attack does nothing$/i))) {
      // "Discard 2 cards from your hand. If you can't, this attack does nothing."
      const e = out.pop();
      if (e?.k !== 'choose' || e.pick.of !== 'cards') problems.push(`${where}: "${s}." needs "Discard … from your hand." before it.`);
      else out.push({ k: 'if', test: { count: { of: 'cards', side: e.pick.side, zone: e.pick.zone, ...(e.pick.is ? { is: e.pick.is } : {}) }, min: e.pick.n ?? 1 }, then: [e], else: [{ k: 'nothing' }] });
    } else if ((m = s.match(/^If you do, this attack does (\d+) damage to the new Active yokai$/i))) {
      const e = out[out.length - 1];
      if (e?.k !== 'choose') problems.push(`${where}: "${s}." needs "Switch in …" before it.`);
      else e.then.push({ k: 'strike', n: Number(m[1]) });
    } else if (/^(?:This attack does \d+ (?:more )?damage for each .+ (?:in this way|you find there)|If (?:you do|that card is an? .+), this attack .+)$/i.test(s) && !/^Reveal all/i.test(list[i - 1] ?? '')) {
      // The damage counts what the sentence before did, so that comes first.
      out.push({ k: 'first', then: out.splice(before) }, ...phrase(s, where));
    } else if ((m = s.match(/^Roll an? (d4|d6|d8|d10|d12|d20|2d6)$/i))) {
      // "Roll a d6. On 4–6, X. On 1–3, Y."
      const die = m[1] as Die;
      const branches: { roll: Roll; effects: Effect[] }[] = [];
      const on = new RegExp(`^On (?:an? )?(\\d+)(?:${DASH}(\\d+))?, (.+)$`, 'i');
      while (i + 1 < list.length && (m = list[i + 1].match(on))) {
        branches.push({ roll: range(die, m[1], m[2]), effects: phrase(m[3], where) });
        i++;
      }
      if (!branches.length) problems.push(`${where}: "${s}." needs an "On …," sentence after it.`);
      else {
        // One range, or two that share the die between them: a success or not. Anything else is a
        // table ("On 11–15, X. On 16–20, Y."): each range has its own effects, and the rest do nothing.
        const [a, b] = branches;
        const rest = flipRoll(a.roll);
        const split = branches.length === 2 && !!rest && rest.min === b.roll.min && rest.max === b.roll.max;
        if (branches.length === 1 || split) out.push({ k: 'onRoll', roll: a.roll, then: a.effects, else: b?.effects });
        else {
          const [lo, hi] = DIE_RANGE[die];
          const sorted = [...branches].sort((x, y) => x.roll.min - y.roll.min);
          if (sorted.some((x, n) => x.roll.min < lo || x.roll.max > hi || x.roll.min > x.roll.max || (n > 0 && x.roll.min <= sorted[n - 1].roll.max))) problems.push(`${where}: the ranges after "${s}." overlap, or aren't on a ${die}.`);
          out.push({ k: 'rollTable', die, bands: branches.map((x) => ({ roll: x.roll, then: x.effects })) });
        }
      }
    } else if (/^Draw an omikuji$/i.test(s)) {
      i = omikuji(list, i, out, where, (clause) => clauses(clause, where));
    } else if ((m = s.match(/^Draw up to (\d+) omikuji, stopping when you like$/i))) {
      // "Draw up to 3 omikuji, stopping when you like. This attack does 50 damage for each Blessing and 80 for each Great Blessing. If you draw a Misfortune, this attack does nothing."
      const per = list[i + 1]?.match(/^This attack does (\d+) damage for each Blessing and (\d+) for each Great Blessing$/i);
      if (!per || list[i + 2] !== 'If you draw a Misfortune, this attack does nothing') problems.push(`${where}: "${s}." needs "This attack does … damage for each Blessing and … for each Great Blessing. If you draw a Misfortune, this attack does nothing." after it.`);
      else {
        out.push({ k: 'first', then: [{ k: 'pushLuck', max: Number(m[1]), good: Number(per[1]), great: Number(per[2]) }] }, { k: 'pushedDamage' });
        i += 2;
      }
    } else if ((m = s.match(/^Roll the Weighted Die \((\d+) on each face\)$/i))) {
      // "Roll the Weighted Die (10 on each face). This attack does that much damage. Then that face gets +10, and the opposite face gets -10."
      const step = list[i + 1] === 'This attack does that much damage' && list[i + 2]?.match(/^Then that face gets \+(\d+), and the opposite face gets -(\d+)$/i);
      if (!step || step[1] !== step[2]) problems.push(`${where}: "${s}." needs "This attack does that much damage. Then that face gets +10, and the opposite face gets -10." after it.`);
      else {
        out.push({ k: 'weightedDie', die: 'd6', start: Number(m[1]), step: Number(step[1]) });
        i += 2;
      }
    } else if ((m = s.match(/^Roll (\d+) (d4|d6|d8|d10|d12|d20|2d6)$/i))) {
      // "Roll 2 d6. This attack does 30 damage for each 4–6."
      const dice = Number(m[1]);
      const die = m[2] as Die;
      const both = list[i + 1]?.match(new RegExp(`^If both are (\\d+)(?:${DASH}(\\d+))?, this attack does (\\d+) more damage$`, 'i'));
      const give = list[i + 1]?.match(new RegExp(`^For each (\\d+)(?:${DASH}(\\d+))?, take an? (\\w+) ki from your Ki Well and attach it to 1 of your Benched (\\w+) yokai$`, 'i'));
      const next = list[i + 1]?.match(new RegExp(`^This attack does (\\d+) damage for each (\\d+)(?:${DASH}(\\d+))?$`, 'i'));
      if (both) {
        out.push({ k: 'allRoll', dice, roll: range(die, both[1], both[2]), n: Number(both[3]) });
        i++;
      } else if (give) {
        if (give[3] !== give[4]) problems.push(`${where}: the ki and the yokai should be the same element.`);
        out.push({ k: 'rollKiBench', dice, roll: range(die, give[1], give[2]), element: element(give[3], where) });
        i++;
      } else if (!next) i = eachRoll(list, i, { dice, die }, out, where);
      else {
        const roll = range(die, next[2], next[3]);
        i++;
        // "If at least 2 of them are 4–6, X."
        const least = list[i + 1]?.match(new RegExp(`^If at least (\\d+) of them (?:is|are) (\\d+)${DASH}(\\d+), (.+)$`, 'i'));
        if (least) {
          if (Number(least[2]) !== roll.min || Number(least[3]) !== roll.max) problems.push(`${where}: both sentences should need the same roll.`);
          i++;
        }
        const roll1: Effect = { k: 'perRoll', dice, roll, per: Number(next[1]), ...(least ? { min: Number(least[1]), then: phrase(least[4], where) } : {}) };
        // "If this yokai has Lucky Bell attached, roll 4 d6 instead."
        const more = list[i + 1]?.match(/^If this yokai has (.+) attached, roll (\d+) d\d+ instead$/i);
        if (more) {
          i++;
          out.push({ k: 'if', test: some({ ...SELF, gear: gearId(more[1], where) }), then: [{ ...roll1, dice: Number(more[2]) }], else: [roll1] });
        } else out.push(roll1);
      }
    } else if ((m = s.match(new RegExp(`^Roll an? (d4|d6|d8|d10|d12|d20|2d6) until you get (\\d+)(?:${DASH}(\\d+))?$`, 'i')))) {
      // "Roll a d6 until you get 1–3. This attack does 60 damage for each 4–6."
      const die = m[1] as Die;
      const next = list[i + 1]?.match(new RegExp(`^This attack does (\\d+) damage for each (\\d+)(?:${DASH}(\\d+))?$`, 'i'));
      if (!next) i = eachRoll(list, i, { dice: 1, die, fail: range(die, m[2], m[3]) }, out, where);
      else {
        out.push({ k: 'rollUntilFail', roll: range(die, next[2], next[3]), per: Number(next[1]) });
        i++;
      }
    } else if ((m = s.match(/^Roll an? (d4|d6|d8|d10|d12|d20|2d6) for each (.+)$/i))) {
      // "Roll a d6 for each yokai you have in play. This attack does 20 damage for each 4–6."
      const dice = countOf(m[2], where);
      if (!dice) problems.push(`${where}: don't know "for each ${m[2]}".`);
      i = eachRoll(list, i, { dice: dice ?? 1, die: m[1] as Die }, out, where);
    } else {
      out.push(...phrase(s, where));
    }
  }
  return out;
}

/**
 * The sentences after "Roll 3 d6." at `at` that say what the successes do:
 *   This attack does 20 more damage for each 4–6.   This attack also does 20 damage for each 4–6 to each of ….
 *   For each 4–6, X.   If 2 of them are 4–6, X.   If all are 4–6, X.   If both are 1–3, X.
 * Adds the effect to `out`, and returns where the last of them is.
 */
function eachRoll(list: string[], at: number, { dice, die, fail }: { dice: number | Count; die: Die; fail?: Roll }, out: Effect[], where: string): number {
  const R = `(\\d+)(?:${DASH}(\\d+))?`;
  const each: Effect[] = [];
  const exactly: { k: number | 'all'; roll: Roll; then: Effect[] }[] = [];
  let roll = fail && flipRoll(fail);
  let i = at;
  for (; i + 1 < list.length; i++) {
    const s = list[i + 1];
    let m: RegExpMatchArray | null;
    if ((m = s.match(new RegExp(`^This attack does (\\d+) (more )?damage for each ${R}$`, 'i')))) {
      each.push({ k: m[2] ? 'bonus' : 'damage', n: Number(m[1]) });
      roll ??= range(die, m[3], m[4]);
    } else if ((m = s.match(new RegExp(`^(This attack also does \\d+ damage) for each ${R} (to .+)$`, 'i')))) {
      each.push(...phrase(`${m[1]} ${m[4]}`, where));
      roll ??= range(die, m[2], m[3]);
    } else if ((m = s.match(new RegExp(`^For each ${R}, (.+)$`, 'i')))) {
      each.push(...phrase(m[3], where));
      roll ??= range(die, m[1], m[2]);
    } else if ((m = s.match(new RegExp(`^If (\\d+) of them (?:is|are) ${R}, (.+)$`, 'i')))) {
      roll ??= range(die, m[2], m[3]);
      exactly.push({ k: Number(m[1]), roll, then: phrase(m[4], where) });
    } else if ((m = s.match(new RegExp(`^If (?:both|all) are ${R}, (.+)$`, 'i')))) {
      exactly.push({ k: 'all', roll: range(die, m[1], m[2]), then: phrase(m[3], where) });
    } else break;
  }
  if (i === at) {
    problems.push(`${where}: "${list[at]}." needs a sentence after it that says what each roll does.`);
    return i;
  }
  // Only "If both are …": the dice show what you hope for, so a bad result is turned round.
  const [first] = exactly;
  roll ??= first.then.some((e) => e.k === 'nothing') ? (flipRoll(first.roll) ?? first.roll) : first.roll;
  const by: Effect[][] = [];
  for (const x of exactly) {
    // "All are 1–3" when 4–6 succeeds: none did.
    const all = x.roll.min === roll.min && x.roll.max === roll.max;
    const k = x.k === 'all' ? (all ? Number(dice) : 0) : x.k;
    if (Number.isNaN(k) || fail) problems.push(`${where}: "If all are …" needs a set number of dice.`);
    else by[k] = x.then;
  }
  out.push({ k: 'eachRoll', dice, roll, ...(fail ? { until: true } : {}), ...(each.length ? { then: each } : {}), ...(by.length ? { by: Array.from(by, (x) => x ?? []) } : {}) });
  return i;
}

// ------------------------------------------------------------------ items, supplies, abilities

type Whole = [RegExp, (m: RegExpMatchArray, where: string) => Effect[]];

const TRAINERS: Whole[] = [
  [/^Draw (\d+) cards?\.$/, (m) => [{ k: 'draw', n: Number(m[1]) }]],
  [/^Put 1 random yokai from your deck into your hand\.$/, () => [{ k: 'drawYokai' }]],
  [/^Put 1 random realm from your deck into your hand\.$/i, () => [takeCards({ zone: 'deck', is: { kinds: ['realm'] }, random: true }, { k: 'moveCards', to: 'hand' })]],
  [/^Heal (\d+) damage from 1 of your (?:(\w+) )?yokai\.$/, (m, w) => [{ k: 'heal', n: Number(m[1]), element: m[2] ? element(m[2], w) : undefined }]],
  [/^Heal (\d+) damage from 1 of your (.+?), and it recovers from (?:all conditions|being (.+))\.$/, (m, w) => {
    const { element: el, names: of } = which(m[2], w);
    return [{ k: 'heal', n: Number(m[1]), element: el, names: of, cure: m[3] ? conditions(m[3], w) : CONDITIONS }];
  }],
  [new RegExp(`^Your opponent's Active yokai is now (\\w+)\\. Roll a ${DICE}\\. On (\\d+)${DASH}(\\d+), your Active yokai is now also (\\w+)\\.$`), (m, w) => [
    { k: 'condition', c: conditions(m[1], w)[0] },
    // Rolled for what you want, so a success on the dice is good news.
    { k: 'onRoll', roll: flipRoll(range(m[2] as Die, m[3], m[4]))!, then: [], else: [{ k: 'condition', c: conditions(m[5], w)[0], to: 'self' }] },
  ]],
  [/^Until the end of your opponent's next turn, the retreat cost of your opponent's Active yokai is (\d+) more\.$/, (m) => lasting(DEFENDER, 'foeTurn', { k: 'retreatCost', n: Number(m[1]) })],
  [/^During your opponent's next turn, all of your (.+?) take -(\d+) damage from attacks( from your opponent's Great Yokai)?\.$/, (m, w) => [
    { k: 'lasting', on: { side: 'mine', ...which(m[1], w) }, for: 'foeTurn', live: true, then: [{ k: 'armor', n: Number(m[2]), ...(m[3] ? { from: GREAT } : {}) }] },
  ]],
  [/^Play this card as if it were a (\d+)-HP yokai with no element\. At any time during your turn, you may discard this card from play\. This card can't retreat\.$/,
    (m) => [{ k: 'decoy', hp: Number(m[1]) }]],
  [new RegExp(`^Choose 1 of your (\\w+) yokai, and roll an? (d4|d6|d8|d10|d12|d20|2d6) until you get \\d+(?:${DASH}\\d+)?\\. For each (\\d+)(?:${DASH}(\\d+))?, take an? (\\w+) ki from your Ki Well and attach it to that yokai\\.$`),
    (m, w) => {
      if (m[1] !== m[5]) problems.push(`${w}: the yokai and the ki should be the same element.`);
      return [{ k: 'rollAttachKi', element: element(m[5], w), roll: range(m[2] as Die, m[3], m[4]) }];
    }],
  [/^During this turn, attacks used by your yokai do \+(\d+) damage to your opponent's Active yokai\.$/, (m) => [{ k: 'boostAll', n: Number(m[1]) }]],
  [/^During this turn, attacks used by your (.+?) do \+(\d+) damage to your opponent's Active yokai\.$/, (m, w) =>
    // Anything but plain names (an element, a group, "with a Clear card") goes by which yokai it is now.
    / (?:yokai|with an?|with no) /i.test(`${m[1]} `) ? lastingFor(m[1], 'turn', { k: 'power', n: Number(m[2]) }, w) : [{ k: 'boostNamed', n: Number(m[2]), names: names(m[1], w) }]],
  [/^During this turn, if your opponent's Active yokai is knocked out by damage from an attack used by your (.+?), you get (\d+) more points?\.$/, (m, w) => [{ k: 'morePoints', n: Number(m[2]), names: names(m[1], w) }]],
  [/^Put your (.+?) in the Active spot into your hand\.$/, (m, w) => [{ k: 'returnActive', names: names(m[1], w) }]],
  [/^Take an? (\w+) ki from your Ki Well and attach it to (?!each of |1 of )(.+?)\.$/, (m, w) => [{ k: 'attachKiTo', element: element(m[1], w), names: names(m[2], w) }]],
  [/^Switch out your opponent's Active yokai to the Bench\. \(Your opponent chooses the new Active yokai\.\)$/, () => [{ k: 'switchOpponent' }]],
  [/^Move all (\w+) ki from your Benched yokai to your (.+?) in the Active spot\.$/, (m, w) => [{ k: 'moveBenchKi', element: element(m[1], w), names: names(m[2], w) }]],
  [/^During this turn, the retreat cost of your Active yokai is (\d+) less\.$/, (m) => [{ k: 'retreatDiscount', n: Number(m[1]) }]],
  [/^Your opponent reveals their hand\.$/, () => [{ k: 'revealOppHand' }]],
  [/^Look at the top (\d+) cards? of your deck\.$/, (m) => [{ k: 'lookTop', n: Number(m[1]) }]],
  [/^Your opponent shuffles their hand into their deck and draws (\d+) cards?\.$/, (m) => [{ k: 'oppShuffleDraw', n: Number(m[1]) }]],
  [/^Attach an? (\w+) ki from your discard pile to your Active (\w+) yokai\.$/, (m, w) => {
    if (m[1] !== m[2]) problems.push(`${w}: the ki and the yokai should be the same element.`);
    return [{ k: 'attachKiFromPile', element: element(m[1], w) }];
  }],
  [/^Attach (\d+) (\w+) ki from your discard pile to your Active (.+)\.$/, (m, w) => [
    { k: 'needs', test: some({ side: 'mine', spot: 'active', names: names(m[3], w) }), why: `Needs ${m[3]} in the Active spot.` },
    { k: 'pileKi', to: 'active', n: Number(m[1]), element: element(m[2], w) },
  ]],
  [new RegExp(`^Choose 1 of your Benched (\\w+) yokai, and roll a ${DICE}\\. On (\\d+)${DASH}(\\d+), take an? (\\w+) ki from your Ki Well and attach it to that yokai\\.$`), (m, w) => {
    if (m[1] !== m[5]) problems.push(`${w}: the ki and the yokai should be the same element.`);
    return [{ k: 'rollKiBench', dice: 1, roll: range(m[2] as Die, m[3], m[4]), element: element(m[1], w) }];
  }],
  [new RegExp(`^Roll 2 ${DICE}\\. If both are (\\d+)${DASH}(\\d+), discard a random ki from your opponent's Active yokai\\.$`), (m) => [{ k: 'rollDiscardKi', dice: 2, roll: range(m[1] as Die, m[2], m[3]) }]],
  [/^A random card from either player's hand is revealed and shuffled into its owner's deck\.$/, () => [{ k: 'spinHands' }]],
  [/^Choose 1 of your (\w+) yokai\. Put a random Clear card that fits it from your deck onto it\. You can't use this during your first turn, or on a yokai played this turn\.$/, (m, w) => [{ k: 'clearFromDeck', element: element(m[1], w) }]],
  [/^Put a random yokai from your opponent's discard pile onto their Bench\.$/, () => [{ k: 'reviveOpp' }]],
  [/^Heal (\d+) damage from 1 of your yokai that has ki attached, then discard a random ki from it\.$/, (m) => [{ k: 'healLoseKi', n: Number(m[1]) }]],
  [new RegExp(`^Heal (\\d+) damage from your Active yokai\\. Roll a ${DICE}\\. On (\\d+)${DASH}(\\d+), put this card back into your hand\\.$`), (m) => [{ k: 'healActiveKeep', n: Number(m[1]), roll: range(m[2] as Die, m[3], m[4]) }]],
  [/^Your Active yokai recovers from all conditions\.$/, () => [{ k: 'cureActive' }]],
  [new RegExp(`^Roll a ${DICE}\\. On (\\d+)${DASH}(\\d+), put a random Item from your deck into your hand\\.$`), (m) => [{ k: 'rollDrawItem', roll: range(m[1] as Die, m[2], m[3]) }]],
  [/^Switch out your opponent's Active yokai to the Bench if it has no Clear cards\. \(Your opponent chooses the new Active yokai\.\)$/, () => [{ k: 'switchOpponent', bare: true }]],
  [/^Move a (.+?) ki from 1 of your Benched yokai to your Active yokai\.$/, (m, w) => [{ k: 'moveKi', elements: m[1].split(/, | or /).map((x) => element(x, w)) }]],
  [/^Shuffle (\d+) other cards from your hand into your deck, then draw a card\.$/, (m) => [{ k: 'trim', n: Number(m[1]) }, { k: 'draw', n: 1 }]],
  [/^Heal (\d+) damage from your Active yokai, and cure 1 of its conditions at random\.$/, (m) => [{ k: 'healCure', n: Number(m[1]) }]],
  // Your own Ki Well.
  [/^Switch the ki in your Ki Well with your next ki\.$/, () => [{ k: 'swapKi' }]],
  [/^Choose a type of ki in your deck\. Your next ki will be that type\.$/, () => [{ k: 'pickNextKi' }]],
  [/^Roll the Element Die\. The ki in your Ki Well becomes the element it lands on\.$/, () => [{ k: 'elementDie' }]],
  [/^Discard the ki in your Ki Well\. Your next ki is produced\.$/, () => [{ k: 'cycleKi' }]],
  [/^Attach your next ki to 1 of your Benched yokai, and a new next ki is produced\. Your turn ends\. You can't use this during your first turn\.$/, () => [
    { k: 'needs', test: { count: { of: 'myTurn' }, min: 2 }, why: "You can't use this during your first turn." },
    pickYokai(BENCH, 1, [{ k: 'attachNextKi' }, { k: 'endTurn' }]),
  ]],
  [/^Roll a d6 and keep it on the mat\. Once, after you roll any d6 for an attack or a card, you may use the kept die in place of 1 of them\. You can keep only 1 die at a time\.$/, () => [{ k: 'keepDie' }]],
  // The Status Die (battleRules.statusDie): one condition on each face.
  [/^Roll the Status Die\. Both Active yokai are now affected by the condition it lands on\.$/, () => [{ k: 'statusDice' }]],
  [new RegExp(`^Roll the Status Die and an? ${DICE}\\. For as many of your opponent's turns as the \\1 shows, your Active yokai can't be affected by the condition the Status Die lands on\\.$`), (m) => [{ k: 'wardDice', die: m[1] as Die }]],
];

/** "your Oni and Kappa" / "your Fire yokai": whoever of yours is one of those has this for a while. */
const lastingFor = (words: string, span: Span, effect: Effect, where: string): Effect[] => [{ k: 'lasting', on: { side: 'mine', ...which(words, where) }, for: span, live: true, then: [effect] }];
const TARGET: Group = { side: 'mine', spot: 'target' };
const HAS_DECK: Effect = { k: 'needs', test: { count: { of: 'cards', side: 'mine', zone: 'deck' } }, why: 'Your deck is empty.' };
const toHand: Extract<Effect, { k: 'moveCards' }> = { k: 'moveCards', to: 'hand' };

/** What an Item or Supply does to the yokai it made you choose ("that yokai"). */
const TO_THAT: Phrase[] = [
  [/^take (.+ ki) from your ki well and attach it to that yokai$/i, (m, w) => wellOf(m[1], w).map((x) => ({ k: 'wellKi', ...x }))],
  [/^attach (an?|\d+) (\w+) ki from your discard pile to that yokai$/i, (m, w) => [{ k: 'pileKi', to: 'target', n: count(m[1]), ...(/^random$/i.test(m[2]) ? {} : { element: element(m[2], w) }) }]],
  [/^put a random clear card that fits it from your deck onto it$/i, () => [{ k: 'clearSelf', target: true }]],
  [/^your turn ends$/i, () => [{ k: 'endTurn' }]],
];

/**
 * What an Item or Supply does, without the last full stop: a whole text, or one of its sentences.
 * The ones written before this list was here are in TRAINERS. What isn't in either goes to DEEDS
 * and PHRASES, so a card can do most of what an ability or an attack can.
 */
const CARD_DEEDS: Phrase[] = [
  [/^look at a random supply card that's not .+? from your opponent's deck and shuffle it back into their deck\. use the effect of that card as the effect of this card$/i, () => [{ k: 'borrowSupply', zone: 'deck' }]],
  // ---- omikuji
  [/^during this turn, the first misfortune you draw doesn't count: tie it to the pine and draw again$/i, () => [{ k: 'tieOmikuji' }]],
  [/^learn how many sticks are left in the omikuji box$/i, () => [{ k: 'countOmikuji', what: 'sticks' }]],
  [/^learn how many misfortunes are left in the omikuji box$/i, () => [{ k: 'countOmikuji', what: 'misfortunes' }]],
  [/^discard a random card from your hand$/i, () => [takeCards({ zone: 'hand', random: true }, { k: 'moveCards', to: 'discard' })]],
  // ---- two effects, or one of your yokai first
  [/^choose 1: (.+?), or (.+)$/i, (m, w) => [{ k: 'chooseOne', options: [m[1], m[2]].map((x) => ({ label: x[0].toUpperCase() + x.slice(1), then: cardText(x, w) })) }]],
  [new RegExp(`^choose 1 of (your .+?), and roll a (d4|d6|d8|d10|d12|d20) until you get \\d+(?:${DASH}\\d+)?\\. For each (\\d+)(?:${DASH}(\\d+))?, heal (\\d+) damage from that yokai$`, 'i'), (m, w) => [
    pickYokai({ ...groupOf(m[1], w), hurt: true }, 1, [{ k: 'eachRoll', dice: 1, until: true, roll: range(m[2] as Die, m[3], m[4]), then: [{ k: 'heal', n: Number(m[5]) }] }]),
  ]],
  [/^choose 1 of your yokai with no clear cards\. Put a clear ii card of its line from your hand onto it, with no clear i\. You can't use this during your first turn, or on a yokai played this turn(?:\. You can still add its Clear I later)?$/i, () => [{ k: 'skipClear' }]],
  [/^choose 1 of (your (?!opponent's).+? that has damage on it), and move (\d+) of its damage to your opponent's active yokai$/i, (m, w) => [pickYokai(groupOf(m[1], w), 1, [{ k: 'moveDamage', on: TARGET, n: Number(m[2]), to: 'foe' }])]],
  [/^choose 1 of (your opponent's benched .+?) and move a random ki from it to your opponent's active yokai$/i, (m, w) => [
    pickYokai({ ...groupOf(m[1], w), ki: true }, 1, [{ k: 'gatherKi', on: { side: 'theirs', spot: 'target' }, to: 'foe', n: 1, random: true }]),
  ]],
  [/^choose 1 of (your (?!opponent's).+?)\. (.+)$/i, (m, w) => {
    const then = sentences(m[2]).flatMap((s) => {
      const made = find(TO_THAT, s, w);
      if (!made) problems.push(`${w}: don't know "${s}".`);
      return made ?? [];
    });
    return [pickYokai({ ...groupOf(m[1], w), ...(then.some((e) => e.k === 'clearSelf') ? { room: true } : {}) }, 1, then)];
  }],
  // ---- healing
  [/^heal all damage from 1 of (your .+?)\. If you do, discard all ki from that yokai$/i, (m, w) => [pickYokai({ ...groupOf(m[1], w), hurt: true }, 1, [{ k: 'heal', n: 999 }, { k: 'discardKi', on: TARGET, n: 99 }])]],
  [/^heal (\d+) damage from 1 of (your .+?)\. If you do, discard (\d+) (\w+) ki from that yokai$/i, (m, w) => [
    pickYokai({ ...groupOf(m[2], w), hurt: true }, 1, [{ k: 'heal', n: Number(m[1]) }, { k: 'discardKi', on: TARGET, n: Number(m[3]), element: element(m[4], w) }]),
  ]],
  // ---- this turn and the next
  [/^during this turn, attacks used by your (.+?) do \+(\d+) damage to your opponent's (active )?(yokai|great yokai)$/i, (m, w) =>
    lastingFor(m[1], 'turn', { k: 'power', n: Number(m[2]), ...(m[3] ? {} : { all: true }), ...(/great/i.test(m[4]) ? { to: GREAT } : {}) }, w)],
  [/^during this turn, attacks used by your (.+?) cost (\d+) less(?: any)? ki$/i, (m, w) => lastingFor(m[1], 'turn', { k: 'attackCost', n: -Number(m[2]) }, w)],
  [/^during this turn, 1 of your opponent's yokai is chosen (\d+) more times? for the (.+) attack used by your yokai$/i, (m, w) => lastingFor('yokai', 'turn', { k: 'moreHits', attack: attackId(m[2], w), n: Number(m[1]) }, w)],
  [/^during your opponent's next turn, if your (.+?) would be knocked out by damage from an attack, it is not knocked out and its remaining HP becomes 10$/i, (m, w) => lastingFor(m[1], 'foeTurn', { k: 'endure' }, w)],
  [new RegExp(`^the next time you roll any dice for an attack, ability or card this turn, the first roll is sure to succeed$`, 'i'), () => [{ k: 'sureRoll' }]],
  // ---- yokai coming and going
  [/^switch out your opponent's active yokai to the bench if it has a clear ii\. \(Your opponent chooses the new Active yokai\.\)?$/i, () => [
    { k: 'needs', test: some({ ...DEFENDER, clears: [2, 2] }), why: 'Their Active yokai has no Clear II.' }, { k: 'switchOpponent' },
  ]],
  [/^put 1 of (your .+) into your hand$/i, (m, w) => [pickYokai(groupOf(m[1], w), 1, [{ k: 'takeBack', to: 'hand' }], { leaves: true })]],
  [/^shuffle 1 of (your .+) into your deck$/i, (m, w) => [pickYokai(groupOf(m[1], w), 1, [{ k: 'takeBack', to: 'deck' }], { leaves: true })]],
  [/^look at your opponent's hand and put any number of (.+?) you find there onto your opponent's bench$/i, (m, w) => [
    { k: 'revealOppHand' },
    takeCards({ side: 'theirs', zone: 'hand', is: cardsOf(m[1], w), n: 99, upTo: true }, { k: 'moveCards', to: 'bench' }),
  ]],
  // ---- ki
  [/^take (.+ ki) from your ki well and attach it to each of (your .+)$/i, (m, w) => [pickYokai(groupOf(m[2], w), 99, wellOf(m[1], w).map((x) => ({ k: 'wellKi', ...x })))]],
  [/^move all ki from each of (your benched .+) to your active yokai$/i, (m, w) => [{ k: 'gatherKi', on: groupOf(m[1], w), to: 'active' }]],
  [/^move all (\w+) ki from 1 of (your benched .+?) to (your .+ in the active spot)$/i, (m, w) => {
    const el = element(m[1], w);
    return [...needsActive(m[3], w), pickYokai({ ...groupOf(m[2], w), ki: el }, 1, [{ k: 'gatherKi', on: TARGET, to: 'active', element: el }])];
  }],
  [/^attach (\d+) different types of ki from your discard pile to (your .+) in any way you like$/i, (m, w) => [{ k: 'spreadPile', on: groupOf(m[2], w), n: Number(m[1]) }]],
  [/^discard a random ki from among the ki attached to all of (your opponent's .+)$/i, (m, w) => [{ k: 'discardKi', on: groupOf(m[1], w), n: 1 }]],
  // ---- Gear
  [/^discard all gear from each of (your opponent's yokai)$/i, (m, w) => [{ k: 'stripGear', on: groupOf(m[1], w) }]],
  [/^discard a gear from a yokai in play \(yours or your opponent's\)$/i, () => [pickYokai({ side: 'both', gear: true }, 1, [{ k: 'stripGear', on: { side: 'both', spot: 'target' }, one: true }])]],
  [/^return all gear attached to each yokai \(both yours and your opponent's\) to their owner's hand$/i, () => [{ k: 'stripGear', on: { side: 'both' }, to: 'hand' }]],
  // ---- cards
  [/^look at the top card of your deck\. If that card is an? (.+?), put it into your hand\. If it is not an? (.+?), put it on the bottom of your deck$/i, (m, w) => {
    if (m[1] !== m[2]) problems.push(`${w}: both sentences should be about the same cards.`);
    const top = (to: 'hand' | 'deckBottom'): Effect => ({ k: 'choose', pick: { of: 'cards', side: 'mine', zone: 'deck', top: 1, random: true }, then: [{ k: 'moveCards', to }] });
    return [HAS_DECK, { k: 'lookTop', n: 1 }, { k: 'if', test: { count: { of: 'cards', side: 'mine', zone: 'deck', top: 1, is: cardsOf(m[1], w) } }, then: [top('hand')], else: [top('deckBottom')] }];
  }],
  [/^look at the top card of your deck\. Then, you may shuffle your deck$/i, () => [
    HAS_DECK, { k: 'lookTop', n: 1 }, { k: 'chooseOne', options: [{ label: 'Shuffle the deck', then: [{ k: 'shuffleDeck' }] }, { label: 'Leave it', then: [] }] },
  ]],
  [/^for each of (your .+) in play, look at that many cards from the top of (your|your opponent's) deck and put them back in any order$/i, (m, w) => [
    { k: 'per', count: { of: 'yokai', group: groupOf(m[1], w) }, then: [{ k: 'arrange', side: m[2].toLowerCase() === 'your' ? 'mine' : 'theirs', n: 1 }] },
  ]],
  [/^choose an? (.+) in your hand and switch it with a random (.+) in your deck$/i, (m, w) => [
    HAS_DECK,
    { k: 'choose', pick: { of: 'cards', side: 'mine', zone: 'hand', is: cardsOf(m[1], w) }, then: [
      // Nothing to switch it with: it stays.
      { k: 'if', test: { count: { of: 'cards', side: 'mine', zone: 'deck', is: cardsOf(m[2], w) } }, then: [takeCards({ zone: 'deck', is: cardsOf(m[2], w), random: true }, toHand), { k: 'moveCards', to: 'deck' }] },
    ] },
  ]],
  [/^put (\d+) random yokai or clear cards from your deck into your hand\. For each card you put into your hand in this way, choose a yokai or clear card to shuffle from your hand into your deck$/i, (m) => [
    takeCards({ zone: 'deck', is: { kinds: ['yokai', 'clear'] }, n: Number(m[1]), random: true }, toHand),
    { k: 'repeat', count: { of: 'done', what: 'cards' }, then: [takeCards({ zone: 'hand', is: { kinds: ['yokai', 'clear'] } }, { k: 'moveCards', to: 'deck' })] },
  ]],
  [/^put a random (.+) from your opponent's discard pile into your hand$/i, (m, w) => [takeCards({ side: 'theirs', zone: 'discard', is: cardsOf(m[1], w), random: true }, { ...toHand, take: true })]],
  [/^your opponent discards cards from their hand until they have (\d+) cards in their hand$/i, (m) => [{ k: 'discardDown', n: Number(m[1]) }]],
  [/^your opponent shuffles their hand into their deck and draws a card for each of their remaining points needed to win$/i, () => [{ k: 'per', count: { of: 'toWin', side: 'theirs' }, then: [{ k: 'oppShuffleDraw', n: 1 }] }]],
  [/^each player shuffles the cards in their hand into their deck, then draws that many cards$/i, () => [{ k: 'redrawHands' }]],
  [/^your opponent reveals all of the (.+) in their deck$/i, (m, w) => [{ k: 'reveal', is: cardsOf(m[1], w), deck: 'theirs' }]],
];

/** The first pattern in a list that knows these words, or null. */
function find(list: Phrase[], words: string, where: string): Effect[] | null {
  for (const [re, make] of list) {
    const m = words.match(re);
    if (m) return make(m, where);
  }
  return null;
}

/** What an Item or Supply does: the whole text if a list has it, or sentence by sentence. */
function cardText(text: string, where: string): Effect[] {
  const together = find(CARD_DEEDS, text, where) ?? find(DEEDS, text, where);
  if (together) return together;
  // Dice take the sentences after them.
  if (/^(?:roll |each player rolls )/i.test(text)) return parseAttackText(`${text}.`, where);
  if (/^draw an omikuji\. /i.test(text)) {
    const list = sentences(text);
    const out: Effect[] = [];
    const last = omikuji(list, 0, out, where, (clause) => find(CARD_DEEDS, clause, where) ?? deeds(clause, where));
    if (last < list.length - 1) problems.push(`${where}: don't know "${list[last + 1]}".`);
    return out;
  }
  return sentences(text).flatMap((s) => find(CARD_DEEDS, s, where) ?? deeds(s, where));
}

/** An Item's or Supply's text → effects. "Only if …" says when it can be played. */
function trainer(text: string, where: string): Effect[] {
  const only = text.match(/^Only if ([^.]+)\. (.+)$/);
  if (only) {
    // Commas would end the test: "you have Oni, Kappa or Nue in play".
    const t = testOf(`If ${only[1].replace(/, /g, ' or ')}, play it`, where);
    if (!t) problems.push(`${where}: don't know "Only if ${only[1]}".`);
    return [...(t ? [{ k: 'needs', test: t.test, why: `Only if ${only[1]}.` } as const] : []), ...trainer(only[2], where)];
  }
  if (TRAINERS.some(([re]) => re.test(text))) return whole(TRAINERS, text, where);
  const effects = cardText(text.replace(/\.$/, ''), where);
  for (const e of within(effects)) if (ATTACK_ONLY.has(e.k)) problems.push(`${where}: an Item or Supply can't do this ("${e.k}"): "${text}".`);
  return effects;
}

/** "Fire yokai", "Makai yokai", "Oni": which yokai a Gear goes on. "yokai": any. */
function wearer(words: string, where: string): Pick<TrainerDef, 'needs'> {
  if (words === 'yokai') return {};
  const { element: el, tag, names: of } = which(words, where);
  if (!el && !tag && !of) problems.push(`${where}: don't know which yokai "${words}" are.`);
  return { needs: { ...(el ? { element: el } : {}), ...(tag ? { tag } : {}), ...(of ? { names: of } : {}) } };
}

/** Gear: what it does for the yokai it's on, and which yokai that can be. */
const GEAR: [RegExp, (m: RegExpMatchArray, where: string) => Pick<TrainerDef, 'effects' | 'needs'>][] = [
  [/^The yokai this is on can use any attack from its previous Evolutions\. \(You still need the necessary ki to use each attack\.\)$/i, () => ({ effects: [] })],
  [/^The first Misfortune the yokai this is on draws counts as a Blessing\. Then discard this card\.$/, () => ({ effects: [{ k: 'luckyCharm' }] })],
  [/^The yokai this is on gets \+(\d+) HP\.$/, (m) => ({ effects: [{ k: 'hpUp', n: Number(m[1]) }] })],
  [/^While the yokai this is on has a Clear I and no Clear II, it gets \+(\d+) HP\.$/, (m) => ({ effects: [{ k: 'hpUp', n: Number(m[1]) }], needs: { clears: 1 } })],
  [/^The yokai this is on can't be (\w+(?: or \w+)*)\.$/, (m, w) => ({ effects: [{ k: 'immune', to: conditions(m[1], w) }] })],
  [new RegExp(`^When a condition would affect the yokai this is on, roll an? ${DICE}\\. On (\\d+)(?:${DASH}(\\d+))?, it doesn't\\.$`), (m) => ({ effects: [{ k: 'resist', roll: range(m[1] as Die, m[2], m[3]) }] })],
  [/^The (\w+) yokai this is on takes -(\d+) damage from attacks, and no condition can affect it\.$/, (m, w) => ({ effects: [{ k: 'armor', n: Number(m[2]) }, { k: 'immune' }], needs: { element: element(m[1], w) } })],
  [/^When an attack by the yokai this is on knocks out an enemy yokai, draw a card\.$/, () => ({ effects: [{ k: 'when', on: 'knocksOut', then: [{ k: 'draw', n: 1 }] }] })],
  [/^In the Active spot, when an attack damages the yokai this is on, the attacker is now Poisoned\.$/, () => ({ effects: [{ k: 'when', on: 'damaged', then: [{ k: 'condition', c: 'poisoned' }] }] })],
  [/^At the end of your turn, if the (\w+) yokai this is on is in the Active spot, do (\d+) damage to your opponent's Active yokai\.$/, (m, w) => ({ effects: [{ k: 'when', on: 'turnEnd', active: true, then: [{ k: 'hitFoe', n: Number(m[2]) }] }], needs: { element: element(m[1], w) } })],
  [/^In the Active spot, when an attack does (\d+) or more damage to the yokai this is on, do (\d+) damage to the attacker\. Discard this at the end of your opponent's turn\.$/, (m) => ({
    effects: [{ k: 'when', on: 'damaged', active: true, min: Number(m[1]), then: [{ k: 'hitFoe', n: Number(m[2]) }] }, { k: 'when', on: 'foeTurnEnd', then: [{ k: 'discardThis' }] }],
  })],
  [/^In the Active spot, when an attack damages the yokai this is on, do (\d+) damage to the attacker\.$/, (m) => ({ effects: [{ k: 'when', on: 'damaged', then: [{ k: 'hitFoe', n: Number(m[1]) }] }] })],
  [/^When an attack knocks out the yokai this is on, put that yokai into your hand\. \(Its Clear cards are discarded\.\)$/, () => ({ effects: [{ k: 'when', on: 'knockedOut', then: [{ k: 'rescue' }] }] })],
  [/^If its retreat cost is (\d+) or more, the yokai this is on takes -(\d+) damage from attacks\.$/, (m) => ({ effects: [{ k: 'armor', n: Number(m[2]) }], needs: { retreat: Number(m[1]) } })],
  [/^The (\w+ yokai|.+) this is on gets \+(\d+) HP\.$/, (m, w) => ({ effects: [{ k: 'hpUp', n: Number(m[2]) }], ...wearer(m[1], w) })],
  [/^While the yokai this is on has no Clear cards, it takes -(\d+) damage from attacks\.$/, (m) => ({ effects: [{ k: 'armor', n: Number(m[1]) }], needs: { clears: 0 } })],
  [/^The (\w+) yokai this is on takes -(\d+) damage from attacks\. Discard this at the end of your opponent's turn\.$/, (m, w) => ({ effects: [{ k: 'armor', n: Number(m[2]) }, { k: 'when', on: 'foeTurnEnd', then: [{ k: 'discardThis' }] }], needs: { element: element(m[1], w) } })],
  [/^Your opponent's attacks can't do anything but damage to the yokai this is on\.$/, () => ({ effects: [{ k: 'veil' }] })],
  [/^At the end of each turn, if the yokai this is on has any conditions, cure them all and discard this\.$/, () => ({
    effects: [{ k: 'when', on: 'anyTurnEnd', then: [{ k: 'if', test: { count: { of: 'conditions', group: { side: 'mine', spot: 'self' } } }, then: [{ k: 'cureSelf' }, { k: 'discardThis' }] }] }],
  })],
  [/^When an attack knocks out the yokai this is on, draw cards until you have (\d+) in your hand\.$/, (m) => ({ effects: [{ k: 'when', on: 'knockedOut', then: [{ k: 'drawTo', n: Number(m[1]) }] }] })],
  [/^When an attack knocks out the (\w+) yokai this is on in the Active spot, move (\d+) of its (\w+) ki to your Benched yokai, 1 each\.$/, (m, w) => ({ effects: [{ k: 'when', on: 'knockedOut', active: true, then: [{ k: 'passKi', element: element(m[3], w), n: Number(m[2]) }] }], needs: { element: element(m[1], w) } })],
  [/^Attacks used by the (.+) this is on do \+(\d+) damage to your opponent's Active yokai( for each point you have gotten)?\.$/, (m, w) => {
    const power: Effect = { k: 'power', n: Number(m[2]) };
    return { effects: [m[3] ? { k: 'per', count: { of: 'points', side: 'mine' }, then: [power] } : power], ...wearer(m[1], w) };
  }],
  [/^The retreat cost of the (.+) this is on is (\d+) less\.$/, (m, w) => ({ effects: [{ k: 'retreatCost', n: -Number(m[2]) }], ...wearer(m[1], w) })],
  [/^While the yokai this is on has (no Clear cards|a Clear II), (?:its retreat cost is (\d+) less|it has no retreat cost)\.$/, (m) => ({
    effects: [m[2] ? { k: 'retreatCost', n: -Number(m[2]) } : { k: 'freeRetreat' }],
    needs: { clears: m[1] === 'a Clear II' ? 2 : 0 },
  })],
  [/^At the end of your turn, if the (.+) this is on is in the Active spot, heal (\d+) damage from it\.$/, (m, w) => ({ effects: [{ k: 'when', on: 'turnEnd', active: true, then: [{ k: 'healSelf', n: Number(m[2]) }] }], ...wearer(m[1], w) })],
  [/^At the end of each turn, if the yokai this is on has half its HP or less left, heal (\d+) damage from it and discard this\.$/, (m) => ({
    effects: [{ k: 'when', on: 'anyTurnEnd', then: [{ k: 'if', test: some({ ...SELF, half: true }), then: [{ k: 'healSelf', n: Number(m[1]) }, { k: 'discardThis' }] }] }],
  })],
  [/^In the Active spot, when an attack damages the (.+) this is on, (your opponent reveals .+)\.$/, (m, w) => ({ effects: [{ k: 'when', on: 'damaged', then: deeds(m[2], w) }], ...wearer(m[1], w) })],
  [/^On the Bench, the yokai this is on takes no damage from your opponent's attacks and abilities\.$/, () => ({ effects: [{ k: 'noDamage', bench: true }] })],
];

const ABILITIES: Whole[] = [
  [/^Once during your turn, you may heal (\d+) damage from each of your yokai\.$/, (m) => [{ k: 'healEach', n: Number(m[1]) }]],
  [/^In the Active spot, once a turn, you may make a Benched enemy yokai with no Clear cards the Active one\.$/, () => [{ k: 'pullIn' }]],
  [/^In the Active spot, when an attack damages this yokai, do (\d+) damage to the attacker\.$/, (m) => [{ k: 'when', on: 'damaged', then: [{ k: 'hitFoe', n: Number(m[1]) }] }]],
  [/^This yokai takes no damage from the Candle Die\.$/, () => [{ k: 'candleProof' }]],
  [/^This yokai takes -(\d+) damage from attacks\.$/, (m) => [{ k: 'armor', n: Number(m[1]) }]],
  [new RegExp(`^When this yokai is knocked out, roll a ${DICE}\\. On (\\d+)${DASH}(\\d+), your opponent can't get any points for it\\.$`), (m) => [{ k: 'noPoints', roll: range(m[1] as Die, m[2], m[3]) }]],
  [/^Once during your turn, you may do (\d+) damage to 1 of your opponent's yokai\.$/, (m) => [{ k: 'abilityHit', n: Number(m[1]) }]],
  [/^Once during your turn, you may attach an? (\w+) ki from your Ki Well to this yokai\.$/, (m, w) => [{ k: 'attachKiSelf', element: element(m[1], w) }]],
  [/^Once during your turn, you may attach an? (\w+) ki from your Ki Well to your Active (\w+) yokai\.$/, (m, w) => {
    if (m[1] !== m[2]) problems.push(`${w}: the ki and the yokai should be the same element.`);
    return [{ k: 'attachKiActive', element: element(m[1], w) }];
  }],
  [/^In the Active spot, your opponent can't use any Supply cards\.$/, () => [{ k: 'lockSupply' }]],
  // ---- conditions
  [/^This yokai can't be affected by any conditions\.$/, () => [{ k: 'immune' }]],
  [/^This yokai can't be (\w+)\.$/, (m, w) => [{ k: 'immune', to: conditions(m[1], w) }]],
  [/^Each of your yokai that has any (?:(\w+) )?ki attached recovers from all conditions and can't be affected by any conditions\.$/, (m, w) => [{ k: 'aura', on: { side: 'mine', ki: m[1] ? element(m[1], w) : true }, then: [{ k: 'immune' }] }]],
  [/^Your opponent's Active yokai takes \+(\d+) damage from being Poisoned\.$/, (m) => [{ k: 'aura', on: DEFENDER, then: [{ k: 'poisonUp', n: Number(m[1]) }] }]],
  [/^In the Active spot, when you attach ki from your Ki Well to this yokai, it is now (\w+)\.$/, (m, w) => [{ k: 'when', on: 'ki', then: conditions(m[1], w).map((c) => ({ k: 'condition', c, to: 'self' })) }]],
  [/^In the Active spot, when an attack damages this yokai, the attacker is now (\w+)\.$/, (m, w) => [{ k: 'when', on: 'damaged', then: conditions(m[1], w).map((c) => ({ k: 'condition', c })) }]],
  [/^At the end of each turn, if your opponent's Active yokai is (\w+), do (\d+) damage to that yokai\.$/, (m, w) => [
    { k: 'when', on: 'anyTurnEnd', then: [{ k: 'if', test: { count: { of: 'yokai', group: { ...DEFENDER, condition: conditions(m[1], w)[0] } } }, then: [{ k: 'hitFoe', n: Number(m[2]) }] }] },
  ]],
  [/^Once during your turn, you may cure 1 of your Active yokai's conditions at random\.$/, () => [{ k: 'cureRandom' }]],
  [/^Once during your turn, you may give your opponent's Active yokai a random condition it doesn't have: (.+)\.$/, (m, w) => [{ k: 'randomCondition', from: conditions(m[1], w) }]],
  // "You may", but there's never a reason not to, so it happens by itself.
  [/^When you slide this Clear card on, you may make your opponent's Active yokai (\w+(?: and \w+)?)\.$/, (m, w) => [{ k: 'when', on: 'cleared', then: conditions(m[1], w).map((c) => ({ k: 'condition', c })) }]],
  [/^When you slide this Clear card on, you may (roll a (?:d4|d6|d8|d10|d12|d20)\. On .+, your opponent's Active yokai is now \w+\.)$/, (m, w) => [{ k: 'when', on: 'cleared', then: parseAttackText(m[1], w) }]],
  [/^When this yokai's attack knocks out an enemy yokai, prevent all damage from—and effects of—attacks done to this yokai during your opponent's next turn\.$/, () => [{ k: 'when', on: 'knocksOut', then: [{ k: 'protect' }] }]],
  [/^When you slide this Clear card on, you may prevent all damage from—and effects of—attacks done to this yokai until the end of your opponent's next turn\.$/, () => [{ k: 'when', on: 'cleared', then: [{ k: 'protect' }] }]],
  [/^(?:In the Active spot, o|O)nce during your turn, you may make your opponent's Active yokai (\w+)\.$/, (m, w) => parseAttackText(`Your opponent's Active yokai is now ${m[1]}.`, w)],
  [/^Once during your turn, you may roll a (d4|d6|d8|d10|d12|d20)\. (On .+)$/, (m, w) => parseAttackText(`Roll a ${m[1]}. ${m[2]}`, w)],
  [/^Once during your turn, you may switch out your opponent's Active yokai to the Bench\.$/, () => [{ k: 'switchOpponent' }]],
  [/^Once during your turn, you may put a new (.+) card into your hand\.$/, (m, w) => {
    const card = called(m[1]).find((c) => c.kind !== 'yokai' && c.kind !== 'clear');
    if (!card) problems.push(`${w}: no card is called "${m[1]}".`);
    return card ? [{ k: 'makeCard', card: card.id }] : [];
  }],
  [/^Once during your turn, you may look at the top card of your deck\.$/, () => [{ k: 'lookTop', n: 1 }]],
  [/^Once during your turn, you may look at the top (\d+) cards of your deck\.$/, (m) => [{ k: 'lookTop', n: Number(m[1]) }]],
  // ---- omikuji
  [/^Once during your turn, after you draw an omikuji, you may put it back, shake the box and draw again\. You can't use more than 1 .+ ability each turn\.$/, () => [{ k: 'redraw' }]],
  // ---- rolling again
  [/^Once during your turn, after you roll any dice for an attack of 1 of your (?:(\w+) )?yokai, you may ignore all results of those rolls and begin rolling those dice again\. You can't use more than 1 .+ ability each turn\.$/, (m, w) => [
    { k: 'reroll', for: 'attack', ...(m[1] ? { element: element(m[1], w) } : {}) },
  ]],
  [/^Once during your turn, when you roll any dice for an effect of your Item, Supply, Gear or Realm cards, you may ignore all results of those rolls and begin rolling those dice again\. You can't use more than 1 .+ ability each turn\.$/, () => [{ k: 'reroll', for: 'card' }]],
];

// ------------------------------------------------------------------ abilities, sentence by sentence

/** Every effect in a list, and the ones inside them. */
const within = (effects: Effect[]): Effect[] =>
  effects.flatMap((e) => [e, ...('then' in e && e.then ? within(e.then) : []), ...('else' in e && e.else ? within(e.else) : []), ...(e.k === 'chooseOne' ? e.options.flatMap((o) => within(o.then)) : []), ...(e.k === 'omikuji' ? e.by.flatMap(within) : [])]);

/** "You may", for a trigger: it only asks when you could want to say no. Drawing or healing just happens. */
function may(effects: Effect[]): Effect[] {
  const all = within(effects);
  if (!all.some((e) => e.k === 'switchOpponent' || e.k === 'switchIn' || e.k === 'oppShuffleDraw')) return effects;
  const ask: Effect = { k: 'chooseOne', options: [{ label: 'Yes', then: effects }, { label: 'No', then: [] }] };
  return all.some((e) => e.k === 'switchOpponent') ? [{ k: 'if', test: some({ side: 'theirs', spot: 'bench' }), then: [ask] }] : [ask];
}

/** What an ability does, when attacks say it another way or can't do it. One sentence, or a few that belong together. */
const DEEDS: Phrase[] = [
  [/^look at the next stick in the omikuji box\. Then you may shake the box$/i, () => [{ k: 'peekOmikuji' }]],
  [/^look at the top (\d+) cards of your deck and put 1 of them into your hand\. Shuffle the other cards back into your deck$/i, (m) => [
    { k: 'choose', pick: { of: 'cards', side: 'mine', zone: 'deck', top: Number(m[1]) }, then: [toHand] }, { k: 'shuffleDeck' },
  ]],
  // Temporary ki: the card says it doesn't last.
  [/^attach (an?|\d+) temporary (\w+) ki to (this|your active) yokai\. (?:It's|They're) gone at the end of the turn$/i, (m, w) => [{ k: 'tempKi', n: /^an?$/i.test(m[1]) ? 1 : Number(m[1]), element: element(m[2], w), to: /^this$/i.test(m[3]) ? 'self' : 'active' }]],
  // ---- damage and healing
  [/^do (\d+) damage to (?:your opponent's active yokai|the attacker|that yokai)$/i, (m) => [{ k: 'hitFoe', n: Number(m[1]) }]],
  [/^do (\d+) damage to each of (your .+)$/i, (m, w) => [{ k: 'hitGroup', on: groupOf(m[2], w), n: Number(m[1]) }]],
  [/^do (\d+) damage to this yokai$/i, (m) => [{ k: 'selfDamage', n: Number(m[1]) }]],
  [/^the attacker is knocked out$/i, () => [{ k: 'knockOutFoe' }]],
  [/^heal (\d+) damage from it$/i, (m) => [{ k: 'healSelf', n: Number(m[1]) }]],
  [/^heal (\d+) damage from (your active .+)$/i, (m, w) => [{ k: 'healGroup', on: groupOf(m[2], w), n: Number(m[1]) }]],
  [/^heal (\d+) damage from 1 of (your .+?)\. If you do, discard a random ki from that yokai$/i, (m, w) => [
    pickYokai({ ...groupOf(m[2], w), hurt: true }, 1, [{ k: 'heal', n: Number(m[1]) }, { k: 'discardKi', on: { side: 'mine', spot: 'target' }, n: 1 }]),
  ]],
  [/^choose 1 of (your .+? that has damage on it), and move all of its damage to this yokai$/i, (m, w) => [pickYokai({ ...groupOf(m[1], w), other: true }, 1, [{ k: 'moveDamage', on: { side: 'mine', spot: 'target' } }])]],
  [/^move (\d+) damage that your active yokai has on it to this yokai$/i, (m) => [{ k: 'moveDamage', on: { side: 'mine', spot: 'active' }, n: Number(m[1]) }]],
  // ---- ki
  [/^attach an? (\w+) ki from your ki well to this yokai$/i, (m, w) => [{ k: 'wellKi', n: 1, element: element(m[1], w), self: true }]],
  [/^attach a ki from your discard pile to (this yokai|your active .+)$/i, (m, w) => pile(m[1], undefined, w)],
  [/^attach an? (\w+) ki from your discard pile to (this yokai|your active .+)$/i, (m, w) => pile(m[2], element(m[1], w), w)],
  [/^move (all|an?) (?:(\w+) )?ki from 1 of (your benched .+?) to (your active .+)$/i, (m, w) => {
    const el = m[2] && element(m[2], w);
    return [...needsActive(m[4], w), pickYokai({ ...groupOf(m[3], w), ki: el || true }, 1, [{ k: 'gatherKi', on: { side: 'mine', spot: 'target' }, to: 'active', ...(el ? { element: el } : {}), ...(/^all$/i.test(m[1]) ? {} : { n: 1 }) }])];
  }],
  [/^move all (?:(\w+) )?ki from each of (your .+?) to this yokai$/i, (m, w) => [{ k: 'gatherKi', on: { ...groupOf(m[2], w), other: true }, to: 'self', ...(m[1] ? { element: element(m[1], w) } : {}) }]],
  [/^move all of your ki in play to this yokai$/i, () => [{ k: 'gatherKi', on: { side: 'mine', other: true }, to: 'self' }]],
  [/^move a random ki from your opponent's active yokai to this yokai$/i, () => [{ k: 'gatherKi', on: DEFENDER, to: 'self', n: 1, random: true }]],
  [/^discard (\d+) (\w+) ki from this yokai in order to use this ability$/i, (m, w) => [{ k: 'discardKi', on: SELF, n: Number(m[1]), element: element(m[2], w) }]],
  // ---- who's where
  [/^switch it with your active yokai$/i, () => [{ k: 'switchIn' }]],
  [/^switch (your active .+?) with 1 of (your benched .+)$/i, (m, w) => [...needsActive(m[1], w), pickYokai(groupOf(m[2], w), 1, [{ k: 'switchSelf' }])]],
  [/^switch out your opponent's active yokai with no clear cards to the bench$/i, () => [{ k: 'switchOpponent', bare: true }]],
  [/^discard this yokai$/i, () => [pickYokai(SELF, 1, [{ k: 'discardYokai' }])]],
  // ---- cards
  [/^put an? (?!random )(.+?) from your discard pile into your hand$/i, (m, w) => [takeCards({ zone: 'discard', is: cardsOf(m[1], w) }, { k: 'moveCards', to: 'hand' })]],
  [/^have your opponent reveal their hand$/i, () => [{ k: 'revealOppHand' }]],
  [/^look at a random card from your opponent's hand$/i, () => [{ k: 'choose', pick: { of: 'cards', side: 'theirs', zone: 'hand', random: true }, then: [{ k: 'showCards', to: 'me' }] }]],
  [/^choose either player\. Look at the top card of that player's deck$/i, () => [
    { k: 'chooseOne', options: [{ label: 'Your deck', then: [{ k: 'lookTop', n: 1 }] }, { label: "Your opponent's deck", then: [{ k: 'lookTop', n: 1, side: 'theirs' }] }] },
  ]],
  [/^look at the top (\d+) cards of your deck and put all (.+?) you find there into your hand\. Shuffle the other cards back into your deck$/i, (m, w) => [
    { k: 'lookTop', n: Number(m[1]) },
    { k: 'choose', pick: { of: 'cards', side: 'mine', zone: 'deck', top: Number(m[1]), is: cardsOf(m[2], w), n: Number(m[1]), random: true }, then: [{ k: 'moveCards', to: 'hand' }] },
    { k: 'shuffleDeck' },
  ]],
  [/^have your opponent shuffle their hand into their deck\. For each remaining point that your opponent needs to win, they draw a card$/i, () => [
    { k: 'per', count: { of: 'toWin', side: 'theirs' }, then: [{ k: 'oppShuffleDraw', n: 1 }] },
  ]],
  // ---- the rest of the turn
  [/^during this turn, attacks used by your (.+?) do \+(\d+) damage to your opponent's active yokai$/i, (m, w) => [{ k: 'lasting', on: { side: 'mine', ...which(m[1], w) }, for: 'turn', live: true, then: [{ k: 'power', n: Number(m[2]) }] }]],
  [/^if you use this ability, your turn ends$/i, () => [{ k: 'endTurn' }]],
];

/** "your Active Water yokai": the ability can only be used while your Active is one. */
function needsActive(words: string, where: string): Effect[] {
  const on = groupOf(words, where);
  return Object.keys(on).length > 2 ? [{ k: 'needs', test: some(on) }] : [];
}

function pile(to: string, el: string | undefined, where: string): Effect[] {
  const self = /^this/i.test(to);
  return [...(self ? [] : needsActive(to, where)), { k: 'pileKi', to: self ? 'self' : 'active', ...(el ? { element: el } : {}) }];
}

/** What an ability does: sentences without the last full stop, each one a deed or something attacks do too. */
function deeds(text: string, where: string): Effect[] {
  const one = (words: string): Effect[] | null => {
    for (const [re, make] of DEEDS) {
      const m = words.match(re);
      if (m) return make(m, where);
    }
    return null;
  };
  const together = one(text);
  if (together) return together;
  const roll = text.match(new RegExp(`^roll a (d4|d6|d8|d10|d12|d20)\\. On (\\d+)${DASH}(\\d+), (.+)$`, 'i'));
  if (roll) return [{ k: 'onRoll', roll: range(roll[1] as Die, roll[2], roll[3]), then: deeds(roll[4], where) }];
  // "If you do" needs nothing more: an ability that can't do the first part can't be used.
  return sentences(text).map((s) => s.replace(/^If you do, /i, '')).flatMap((s) => one(s) ?? phrase(s, where));
}

const ACTIVE_NOW = '(if this yokai is in the active spot, )?';
/** "At the end of your turn, (if this yokai is in the Active spot,) …" */
const when = (on: When, active: boolean, then: Effect[]): Effect => ({ k: 'when', on, ...(active ? { active } : {}), then });
const FIRST_TURN: Test = { count: { of: 'myTurn' } , only: [1] };
const signed = (n: string, word: string) => (word.toLowerCase() === 'less' ? -Number(n) : Number(n));
/** An always-on effect for yokai: "this yokai" / "it", or a group ("your Fire yokai"). */
const give = (words: string, where: string, ...then: Effect[]): Effect[] => (/^(?:this yokai|it)$/i.test(words) ? then : [{ k: 'aura', on: groupOf(words, where), then }]);

/** Abilities that are always on, without where ("In the Active spot,") and without the last full stop. */
const PASSIVES: Phrase[] = [
  [/^each of your yokai with a clear card can use any attack from its previous evolutions\. \(you still need the necessary ki to use each attack\.\)$/i, () => []],
  [new RegExp(`^when a condition would affect this yokai, roll an? ${DICE}\\. on (\\d+)(?:${DASH}(\\d+))?, it doesn't$`, 'i'), (m) => [{ k: 'resist', roll: range(m[1].toLowerCase() as Die, m[2], m[3]) }]],
  // "On the Bench, your Ice yokai can't be Frozen.": the whole side, while this one is there.
  [/^(your (?:.+ )?yokai) can't be (?:affected by any conditions|(\w+(?: or \w+)*))$/i, (m, w) => give(m[1], w, m[2] ? { k: 'immune', to: conditions(m[2], w) } : { k: 'immune' })],
  // ---- damage
  [/^(this yokai|it|your active yokai|all of (?:your .+?)) takes? -(\d+) damage from attacks(?: from (.+?))?$/i, (m, w) =>
    give(m[1].replace(/^all of /i, ''), w, { k: 'armor', n: Number(m[2]), ...(m[3] ? { from: which(m[3].replace(/^your opponent's /i, ''), w) } : {}) })],
  [/^prevent all damage done to this yokai by attacks(?: from (.+))?$/i, (m, w) => [{ k: 'noDamage', ...(m[1] ? { from: which(m[1].replace(/^your opponent's /i, ''), w) } : {}) }]],
  [/^prevent all effects of attacks used by your opponent's yokai done to this yokai$/i, () => [{ k: 'veil' }]],
  [/^when this yokai is first damaged by an attack after coming into play, prevent that damage$/i, () => [{ k: 'ward', once: true }]],
  [new RegExp(`^if any damage is done to this yokai by attacks, roll a ${DICE}\\. On (\\d+)${DASH}(\\d+), (?:this yokai takes -(\\d+) damage from that attack|prevent that damage)$`, 'i'), (m) => [
    { k: 'ward', roll: range(m[1] as Die, m[2], m[3]), ...(m[4] ? { n: Number(m[4]) } : {}) },
  ]],
  [new RegExp(`^if this yokai would be knocked out by damage from an attack, roll a ${DICE}\\. On (\\d+)${DASH}(\\d+), this yokai is not knocked out, and its remaining HP becomes 10$`, 'i'), (m) => [{ k: 'endure', roll: range(m[1] as Die, m[2], m[3]) }]],
  // ---- attacks
  [/^this yokai's attacks do \+(\d+) damage to your opponent's active yokai, and (this yokai takes .+)$/i, (m, w) => [{ k: 'power', n: Number(m[1]) }, ...passive(m[2], w)]],
  [/^attacks used by (.+?) do ([+-]\d+) damage(?: to your opponent's active yokai)?$/i, (m, w) => give(m[1], w, { k: 'power', n: Number(m[2]) })],
  [/^attacks used by (.+?) cost (\d+) (more|less)(?: any)? ki$/i, (m, w) => give(m[1], w, { k: 'attackCost', n: signed(m[2], m[3]) })],
  [/^this yokai can't attack$/i, () => [{ k: 'noAttack' }]],
  [/^if you don't have (.+) on your bench, this yokai can't attack$/i, (m, w) => names(m[1], w).map((n) => ({ k: 'if', test: some({ ...BENCH, names: [n] }, { only: [0] }), then: [{ k: 'noAttack' }] }))],
  [/^roll (\d+) more d6 for the (.+) attack used by your yokai$/i, (m, w) => [{ k: 'aura', on: { side: 'mine' }, then: [{ k: 'moreDice', attack: attackId(m[2], w), n: Number(m[1]) }] }]],
  // ---- HP, ki and retreating
  [/^each of (your .+?) gets \+(\d+) HP$/i, (m, w) => give(m[1], w, { k: 'hpUp', n: Number(m[2]) })],
  [/^this yokai gets \+(\d+) HP for each (.+)$/i, (m, w) => forEach(m[2].replace(/ to it$/, ' to this yokai'), [{ k: 'hpUp', n: Number(m[1]) }], w)],
  [/^(this yokai|it|your .+?) has no retreat cost$/i, (m, w) => give(m[1], w, { k: 'freeRetreat' })],
  [/^this yokai's retreat cost is (\d+) (more|less)$/i, (m) => [{ k: 'retreatCost', n: signed(m[1], m[2]) }]],
  [/^the retreat cost of (your .+?) is (\d+) (more|less)$/i, (m, w) => give(m[1], w, { k: 'retreatCost', n: signed(m[2], m[3]) })],
  [/^each (\w+) ki attached to (your .+?) provides 2 \1 ki$/i, (m, w) => give(m[2], w, { k: 'doubleKi', element: element(m[1], w) })],
  [/^yokai \(both yours and your opponent's\) can't be healed$/i, () => [{ k: 'aura', on: { side: 'both' }, then: [{ k: 'noHeal' }] }]],
  // ---- Clear cards, Gear, abilities, elements
  [/^yokai with no clear cards in play \(both yours and your opponent's\) have no abilities$/i, () => [{ k: 'aura', on: { side: 'both', ...BARE }, then: [{ k: 'noAbility' }] }]],
  [/^your opponent can't play any clear cards on their active yokai$/i, () => [{ k: 'aura', on: DEFENDER, then: [{ k: 'noClear' }] }]],
  [/^neither player can attach any gear from their hand$/i, () => [{ k: 'lockGear' }]],
  [/^your opponent can't play any realm from their hand$/i, () => [{ k: 'lockRealm' }]],
  [/^it can take a clear card during your first turn or the turn you play it$/i, () => [{ k: 'earlyClear' }]],
  [/^any clear card that fits (.+) also fits this yokai$/i, (m, w) => [{ k: 'fitsAs', names: names(m[1], w) }]],
  [/^this yokai may have up to (\d+) gear attached to it$/i, (m) => [{ k: 'gearSlots', n: Number(m[1]) }]],
  [/^this yokai is both (\w+) and (\w+)$/i, (m, w) => [{ k: 'alsoElement', elements: elements(`${m[1]}, ${m[2]}`, w) }]],
  // ---- when something happens
  [/^when you slide this clear card on, (?:you may )?(.+)$/i, (m, w) => [when('cleared', false, may(deeds(m[1], w)))]],
  [/^when you put this yokai on your bench, (?:you may )?(.+)$/i, (m, w) => [when('played', false, may(deeds(m[1], w)))]],
  [/^at the end of your first turn, (.+)$/i, (m, w) => [when('turnEnd', false, [{ k: 'if', test: FIRST_TURN, then: deeds(m[1], w) }])]],
  [new RegExp(`^at the (end|beginning) of your turn, ${ACTIVE_NOW}(.+)$`, 'i'), (m, w) => [when(m[1].toLowerCase() === 'end' ? 'turnEnd' : 'turnStart', !!m[2], deeds(m[3], w))]],
  [new RegExp(`^at the end of your opponent's turn, ${ACTIVE_NOW}(.+)$`, 'i'), (m, w) => [when('foeTurnEnd', !!m[1], deeds(m[2], w))]],
  [new RegExp(`^during the checkup, ${ACTIVE_NOW}(.+)$`, 'i'), (m, w) => [when('checkup', !!m[1], deeds(m[2], w))]],
  [/^whenever you attach a ki from your ki well to this yokai, (.+)$/i, (m, w) => [when('ki', false, deeds(m[1], w))]],
  [/^whenever you attach an? (\w+) ki from your ki well to this yokai, (.+)$/i, (m, w) => [{ k: 'when', on: 'ki', element: element(m[1], w), then: deeds(m[2], w) }]],
  [/^whenever your opponent attaches a ki from their ki well to 1 of their yokai, (do \d+ damage to that yokai)$/i, (m, w) => [when('foeKi', false, deeds(m[1], w))]],
  [/^when an attack damages this yokai, (.+)$/i, (m, w) => [when('damaged', false, deeds(m[1], w))]],
  [/^when an attack knocks out this yokai, move all (?:(\w+) )?ki from this yokai to 1 of your benched yokai$/i, (m, w) => [when('knockedOut', false, [{ k: 'willKi', ...(m[1] ? { element: element(m[1], w) } : {}) }])]],
  [/^when an attack knocks out this yokai, (.+)$/i, (m, w) => [when('knockedOut', false, deeds(m[1], w))]],
  // ---- only if
  [/^during your first turn, (.+)$/i, (m, w) => [{ k: 'if', test: FIRST_TURN, then: passive(m[1], w) }]],
  [/^this ability works if you have any (.+?) in play with an ability other than (.+?)\. (.+)$/i, (m, w) => [{ k: 'if', test: some({ side: 'mine', names: names(m[1], w), otherAbility: m[2] }), then: passive(m[3], w) }]],
  [/^if .+$/i, (m, w) => {
    const t = testOf(m[0], w);
    if (!t) problems.push(`${w}: don't know "${m[0]}".`);
    return t ? [{ k: 'if', test: t.test, then: passive(t.clause, w) }] : [];
  }],
];

function passive(text: string, where: string): Effect[] {
  const once = text.match(/^(.+)\. This effect doesn't stack$/);
  if (once) return passive(once[1], where).map((e) => (e.k === 'aura' ? { ...e, single: true } : e));
  for (const [re, make] of PASSIVES) {
    const m = text.match(re);
    if (m) return make(m, where);
  }
  problems.push(`${where}: don't know "${text}".`);
  return [];
}

/** An ability its player uses: "Once during your turn, (if …,) you may …", or as often as they like. */
function used(text: string, where: string): Effect[] {
  const pays = text.match(/^You must discard a card from your hand in order to use this ability\. (.+)$/);
  if (pays) return [takeCards({ zone: 'hand' }, { k: 'moveCards', to: 'discard' }), ...used(pays[1], where)];
  const m = text.match(/^(?:once during your turn|as often as you like during your turn), (?:(if [^,]+), )?you may (.+)$/i);
  if (m && /^look at a random supply card from your opponent's hand\. use the effect of that card as the effect of this ability$/i.test(m[2])) return [{ k: 'borrowSupply', zone: 'hand' }];
  if (!m) {
    problems.push(`${where}: don't know "${text}".`);
    return [];
  }
  const only = m[1] ? testOf(`${m[1]}, use it`, where) : null;
  if (m[1] && !only) problems.push(`${where}: don't know "${m[1]}".`);
  return [...(only ? [{ k: 'needs', test: only.test } as const] : []), ...deeds(m[2], where)];
}

/**
 * An ability's text → what it does, and when. Where it works ("In the Active spot,", "On the Bench,")
 * comes first; "once during your turn" or "as often as you like" makes it one with a button. ABILITIES
 * has whole texts; any other is put together from PASSIVES, DEEDS and what attacks do (PHRASES).
 */
function readAbility(text: string, where: string): Omit<Ability, 'id' | 'name' | 'text'> {
  const spot = text.match(/^(In the Active spot|On the Bench), (.+)$/);
  const often = /\bas often as you like during your turn, you may\b/i.test(text);
  const uses = often || /^(?:In the Active spot, |On the Bench, |You must [^.]+\. )?once (?:during your|a) turn,/i.test(text);
  const known = ABILITIES.some(([re]) => re.test(text));
  const rest = (spot?.[2] ?? text).replace(/\.$/, '');
  const effects = known ? whole(ABILITIES, text, where) : uses ? used(rest, where) : passive(rest, where);
  for (const e of within(effects)) if (ATTACK_ONLY.has(e.k)) problems.push(`${where}: an ability can't do this ("${e.k}"): "${text}".`);
  return {
    effects,
    // Rolling again is offered after the roll: it has no button.
    passive: !uses || effects.some((e) => e.k === 'reroll' || e.k === 'redraw'),
    activeOnly: spot?.[1] === 'In the Active spot',
    benchOnly: spot?.[1] === 'On the Bench',
    often,
  };
}

function gear(text: string, where: string): Pick<TrainerDef, 'effects' | 'needs'> {
  for (const [re, make] of GEAR) {
    const m = text.match(re);
    if (m) return make(m, where);
  }
  problems.push(`${where}: don't know "${text}".`);
  return { effects: [] };
}

/** Stadiums (Realms) have one shared card, global effects and an optional per-player button. */
function realm(text: string, where: string): Pick<TrainerDef, 'effects' | 'use'> {
  const all: Group = { side: 'both' };
  const use = (effects: Effect[]) => ({ effects: [] as Effect[], use: effects });
  const passive = (effects: Effect[]) => ({ effects, use: undefined });
  const trigger = (then: Effect[]) => passive([{ k: 'when', on: 'anyTurnEnd', then }]);
  let m: RegExpMatchArray | null;
  const activation = text.match(/^Once during each player's turn, that player may (.+)$/i)?.[1];
  if (activation) {
    if ((m = activation.match(/^roll a (d4|d6|d8|d10|d12|d20)\. On (\d+)(?:–(\d+))?, that player puts a random (?:(\w+) )?yokai( or clear card)? from their deck into their hand\.$/i))) {
      return use([{ k: 'onRoll', roll: range(m[1] as Die, m[2], m[3]), then: [{ k: 'drawYokai', ...(m[4] ? { element: element(m[4], where) } : {}), ...(m[5] ? { clears: true } : {}) }] }]);
    }
    if ((m = activation.match(/^roll 3 (d4|d6|d8|d10|d12|d20)\. If all are (\d+)(?:–(\d+))?, that player draws cards until they have 7 cards in their hand\.$/i))) {
      const r = range(m[1] as Die, m[2], m[3]);
      return use([{ k: 'eachRoll', dice: 3, roll: r, by: [[], [], [], [{ k: 'drawTo', n: 7 }]] }]);
    }
    if (/^shuffle a yokai from their hand into their deck\. If they do, they draw a card\.$/i.test(activation)) {
      return use([
        { k: 'needs', test: { count: { of: 'cards', side: 'mine', zone: 'hand', is: { kinds: ['yokai'] } } } },
        { k: 'choose', pick: { of: 'cards', side: 'mine', zone: 'hand', is: { kinds: ['yokai'] } }, then: [{ k: 'moveCards', to: 'deck' }, { k: 'draw', n: 1 }] },
      ]);
    }
    if (/^choose a card in their hand and switch it with a random gear in their deck\.$/i.test(activation)) {
      return use([
        { k: 'needs', test: { count: { of: 'cards', side: 'mine', zone: 'deck', is: { kinds: ['gear'] } } } },
        { k: 'tradeHandCard', kinds: ['gear'] },
      ]);
    }
    if (/^discard the ki that has been generated in their ki well\. If they do, the next ki is produced\.$/i.test(activation)) return use([{ k: 'cycleKi' }]);
    if ((m = activation.match(/^use this effect\. Roll a (d4|d6|d8|d10|d12|d20)\. On (\d+)(?:–(\d+))?, draw a card\.$/i))) {
      return use([{ k: 'onRoll', roll: range(m[1] as Die, m[2], m[3]), then: [{ k: 'draw', n: 1 }] }]);
    }
  }
  if ((m = text.match(/^Once during each player's turn, that player may put a random (?:(\w+) )?yokai from their deck into their hand\.$/i))) {
    return use([{ k: 'drawYokai', ...(m[1] ? { element: element(m[1], where) } : {}) }]);
  }
  if (/^Once during each player's turn, that player may choose a card in their hand and switch it with a random gear in their deck\.$/i.test(text)) {
    return use([
      { k: 'needs', test: { count: { of: 'cards', side: 'mine', zone: 'deck', is: { kinds: ['gear'] } } } },
      { k: 'tradeHandCard', kinds: ['gear'] },
    ]);
  }
  if (/^Benched yokai in play \(both yours and your opponent's\) take no damage from the other player's attacks and abilities\.$/i.test(text)) {
    return passive([{ k: 'aura', on: { ...all, spot: 'bench' }, then: [{ k: 'noDamage', bench: true }] }]);
  }
  if (/^At the end of each player's turn, that player draws cards until they have 3 cards in their hand\.$/i.test(text)) return trigger([{ k: 'drawTo', n: 3 }]);
  if (/^At the end of each player's turn, that player heals 20 damage from each of their yokai that has any Water ki attached\.$/i.test(text)) {
    return trigger([{ k: 'healGroup', on: { side: 'mine', ki: 'Water' }, n: 20 }]);
  }
  if ((m = text.match(/^Attacks used by yokai with a Clear I in play \(both yours and your opponent's\) do \+(\d+) damage to the opponent's Active yokai\.$/i))) {
    return passive([{ k: 'aura', on: { ...all, clears: [1, 1] }, then: [{ k: 'power', n: Number(m[1]) }] }]);
  }
  if ((m = text.match(/^Each yokai with no Clear cards in play \(both yours and your opponent's\) gets \+(\d+) HP\.$/i))) {
    return passive([{ k: 'aura', on: { ...all, clears: [0, 0] }, then: [{ k: 'hpUp', n: Number(m[1]) }] }]);
  }
  if ((m = text.match(/^The retreat cost of each (\w+) yokai in play \(both yours and your opponent's\) is (\d+) less\.$/i))) {
    return passive([{ k: 'aura', on: { ...all, element: element(m[1], where) }, then: [{ k: 'retreatCost', n: -Number(m[2]) }] }]);
  }
  if ((m = text.match(/^Attacks used by each (\w+) yokai in play \(both yours and your opponent's\) do \+(\d+) damage to the opponent's Active (Great )?yokai\.$/i))) {
    return passive([{ k: 'aura', on: { ...all, element: element(m[1], where) }, then: [{ k: 'power', n: Number(m[2]), ...(m[3] ? { to: GREAT } : {}) }] }]);
  }
  if (/^When applying the opponent's Active yokai's weakness to damage from attacks used by yokai in play \(both yours and your opponent's\) that aren't Ancient Yokai, apply weakness as ×2\.$/i.test(text)) {
    return passive([{ k: 'aura', on: all, then: [{ k: 'doubleWeakness', from: { maxWorth: 2 } }] }]);
  }
  problems.push(`${where}: don't know Realm effect "${text}".`);
  return { effects: [] };
}

function whole(list: Whole[], text: string, where: string): Effect[] {
  for (const [re, make] of list) {
    const m = text.match(re);
    if (m) return make(m, where);
  }
  problems.push(`${where}: don't know "${text}".`);
  return [];
}

// ------------------------------------------------------------------ cards

function attack(a: RawAttack, cardElement: string | null, where: string): AttackDef {
  const w = `${where} · ${a.name}`;
  for (const c of a.cost) if (c !== ANY && !ELEMENT_IDS.includes(c)) problems.push(`${w}: cost "${c}" isn't an element or ${ANY}.`);
  if (cardElement === null && a.cost.some((c) => c !== ANY)) problems.push(`${w}: a card with no element can only cost ${ANY}.`);
  const damage = a.damage === null ? 0 : parseInt(a.damage, 10);
  if (Number.isNaN(damage)) problems.push(`${w}: damage "${a.damage}" isn't a number.`);
  return { id: a.name, name: a.name, cost: a.cost, damage: damage || 0, text: a.text, effects: parseAttackText(a.text, w) };
}

function ability(c: RawCard, where: string): Ability | undefined {
  if (!c.ability) return undefined;
  return { id: c.ability.name, ...c.ability, ...readAbility(c.ability.text, `${where} · ${c.ability.name}`) };
}

/** cards.json "abilityChange" on a Clear card: "adds" and "replaces" go with an ability of its own, "unchanged" and "removes" without. */
function abilityChange(c: RawCard, where: string): { abilityChange?: AbilityChange } {
  const change = c.abilityChange;
  if (change === undefined) return {};
  const wants = { adds: true, replaces: true, unchanged: false, removes: false }[change];
  if (wants === undefined) problems.push(`${where}: "abilityChange" must be "adds", "replaces", "unchanged" or "removes".`);
  else if (wants !== !!c.ability) problems.push(`${where}: "abilityChange": "${change}" is for a Clear card ${wants ? 'with' : 'without'} an ability.`);
  return { abilityChange: change };
}

function convert(c: RawCard): BattleCardDef | null {
  const where = c.name;
  switch (c.kind) {
    case 'yokai':
      return {
        kind: 'yokai',
        id: c.id,
        name: c.name,
        element: c.element,
        ...second(c, where),
        hp: c.hp ?? 0,
        weakness: c.weakness ?? null,
        weaknessBonus: c.weaknessBonus,
        retreat: c.retreat ?? 0,
        points: points(c, where),
        clearSlots: clearSlots(c, where),
        ...(c.ownSlots ? { ownSlots: c.ownSlots } : {}),
        attacks: (c.attacks ?? []).map((a) => attack(a, c.element, where)),
        ability: ability(c, where),
        tags: tags(c, where),
      };
    case 'clear': {
      const attacks = c.attacks ?? (c.attack ? [c.attack] : []);
      // No element: only on one that fits any yokai, which then keeps its own.
      if (!attacks.length || (!c.element && c.fits !== 'any') || (c.attacks && c.attacks.length !== 2)) {
        problems.push(`${where}: a Clear card needs an element (or "fits": "any"), and one "attack" or two "attacks".`);
        return null;
      }
      return {
        kind: 'clear',
        id: c.id,
        name: c.name,
        element: c.element,
        ...second(c, where),
        stage: c.clearStage === 2 ? 2 : 1,
        hpBonus: c.hpBonus ?? 0,
        ...(c.wholeHp === undefined ? {} : { hp: c.wholeHp }),
        attacks: attacks.map((a) => attack(a, c.element, where)),
        ability: ability(c, where),
        ...abilityChange(c, where),
        points: points(c, where),
        tags: tags(c, where),
        // Left out: the yokai keeps its own (see ClearDef).
        weakness: c.weakness,
        weaknessBonus: c.weaknessBonus,
        retreat: c.retreat,
        fits: clearFits(c, where),
        after: clearAfter(c, where),
      };
    }
    case 'gear':
      return { kind: 'gear', id: c.id, name: c.name, text: c.effect ?? '', ...gear(c.effect ?? '', where) };
    case 'item':
    case 'supply':
      return {
        kind: c.kind,
        id: c.id,
        name: c.name,
        text: c.effect ?? '',
        // A decoy with "clearSlots" takes Clear cards, which bring it to life.
        effects: trainer(c.effect ?? '', where).map((e) => (e.k === 'decoy' && c.clearSlots ? { ...e, slots: clearSlots(c, where), ...(c.ownClears ? { ownClears: true } : {}) } : e)),
      };
    case 'realm':
      return { kind: 'realm', id: c.id, name: c.name, text: c.effect ?? '', ...realm(c.effect ?? '', where) };
  }
}

/** cards.json "element2": a dual card's second element. */
function second(c: RawCard, where: string): { element2?: string } {
  if (c.element2 === undefined) return {};
  if (!c.element || c.element2 === c.element) problems.push(`${where}: "element2" is for a second element, different from "element".`);
  return { element2: element(c.element2, where) };
}

/** Points for knocking it out: "points", or 2 for "great", or 1. */
function points(c: RawCard, where: string): number {
  const n = c.points ?? (c.great ? 2 : 1);
  if (!Number.isInteger(n) || n < 1 || n > 3) problems.push(`${where}: "points" must be 1, 2 or 3.`);
  return n;
}

/** cards.json "tags": the groups it belongs to. */
function tags(c: RawCard, where: string): string[] | undefined {
  for (const x of c.tags ?? []) if (!GROUPS.includes(x)) problems.push(`${where}: "${x}" isn't a group (${GROUPS.join(', ')}).`);
  return c.tags;
}

/** cards.json "clearSlots" on a yokai: how many Clear cards its line takes (its Pokémon's evolutions). */
function clearSlots(c: RawCard, where: string): number {
  const n = c.clearSlots ?? 0;
  if (![0, 1, 2].includes(n)) problems.push(`${where}: clearSlots must be 0, 1 or 2.`);
  return n;
}

/**
 * cards.json "fits" on a Clear card:
 *   (left out)                              its own element's yokai
 *   "any"                                   any yokai
 *   { "yokai": ["rokurokubi"] }             only these yokai (one or several)
 *   { "elements": ["Shadow", "Toxic"] }     yokai of these elements
 *   { "yokai": ["nue"], "elements": ["Toxic"] }   either
 */
function clearFits(c: RawCard, where: string): { yokai: string[] | null; elements: string[] | null } {
  if (c.fits === undefined) return { yokai: null, elements: [c.element!] };
  if (c.fits === 'any') return { yokai: null, elements: null };
  const yokai = c.fits.yokai ?? null;
  for (const id of yokai ?? []) if (BY_ID.get(id)?.kind !== 'yokai' && !BY_ID.get(id)?.clearSlots) problems.push(`${where}: fits "${id}", which isn't a yokai id.`);
  const elements = c.fits.elements?.map((e) => element(e, where)) ?? null;
  if (!yokai && !elements) problems.push(`${where}: "fits" needs "yokai" or "elements" (or "any").`);
  return { yokai, elements };
}

/** cards.json "after" on a Clear II: ["clear-shadow-haunt"] = only on a yokai whose row 2 is Haunt. */
function clearAfter(c: RawCard, where: string): string[] | null {
  if (!c.after) return null;
  if (c.clearStage !== 2) problems.push(`${where}: only a Clear II can have "after".`);
  for (const id of c.after) if (BY_ID.get(id)?.kind !== 'clear' || BY_ID.get(id)?.clearStage !== 1) problems.push(`${where}: "after" names "${id}", which isn't a Clear I id.`);
  return c.after;
}

export interface ReadCards {
  cards: Record<string, BattleCardDef>;
  /** Everything the reader didn't understand, in order. */
  problems: string[];
  /** The same, by card id (only cards that have any). */
  problemsOf: Record<string, string[]>;
}

/**
 * Reads a list of cards written like cards.json: the game's own, and test cards that aren't in the game.
 */
export function readCards(raw: RawCard[]): ReadCards {
  const yokai = raw.filter((c) => c.kind === 'yokai');
  BY_ID = new Map(raw.map((c) => [c.id, c]));
  BY_NAME = new Map();
  for (const c of raw) BY_NAME.set(c.name, [...called(c.name), c]);
  ATTACK_NAMES = new Set(raw.flatMap((c) => [...(c.attacks ?? []), ...(c.attack ? [c.attack] : [])].map((a) => a.name)));
  // An Item that takes Clear cards (a decoy that comes to life) can be named like a yokai.
  YOKAI_NAMES = new Set([...yokai, ...raw.filter((c) => c.kind === 'item' && c.clearSlots)].map((c) => c.name));
  // Yokai last: a name two cards share means the yokai.
  LOCAL_NAME = new Map([...raw.filter((c) => c.kind !== 'yokai'), ...yokai].map((c) => [c.name, localName(c.id, c.name)]));
  problems = [];
  const out: ReadCards = { cards: {}, problems, problemsOf: {} };
  for (const c of raw) {
    const before = problems.length;
    if (c.abilityChange !== undefined && c.kind !== 'clear') problems.push(`${c.name}: only a Clear card can have "abilityChange".`);
    const d = convert(c);
    if (d) out.cards[c.id] = localize(d);
    if (problems.length > before) out.problemsOf[c.id] = problems.slice(before);
  }
  return out;
}

/**
 * The words the player sees in their language (i18n/<language>.json "cards"). The rules were read
 * from the English above; card names inside effects ("names") are swapped too, since the rules
 * compare them with the yokai's name.
 */
function localize(d: BattleCardDef): BattleCardDef {
  const k = `cards.${d.id}`;
  const atk = (a: AttackDef, key: string): AttackDef => ({ ...a, name: local(`${key}.name`, a.name), text: a.text && local(`${key}.text`, a.text) });
  const out = swapNames({ ...d, name: localName(d.id, d.name) }) as BattleCardDef;
  if (out.kind === 'yokai') {
    out.attacks = out.attacks.map((a, i) => atk(a, `${k}.attacks.${i}`));
  } else if (out.kind === 'clear') out.attacks = out.attacks.map((a, i, all) => atk(a, all.length > 1 ? `${k}.attacks.${i}` : `${k}.attack`));
  if ((out.kind === 'yokai' || out.kind === 'clear') && out.ability) out.ability = { ...out.ability, name: local(`${k}.ability.name`, out.ability.name), text: local(`${k}.ability.text`, out.ability.text) };
  if (out.kind === 'clear') return withAbilityNote(out);
  if (out.kind !== 'yokai') out.text = local(`${k}.effect`, out.text);
  return out;
}

function swapNames(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(swapNames);
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(
    Object.entries(v).map(([key, x]) => [key, key === 'names' && Array.isArray(x) ? x.map((n: string) => LOCAL_NAME.get(n) ?? n) : swapNames(x)]),
  );
}

/** One of our Clear cards also goes on the admin printings of its yokai (and over those of its Clear I). */
const withReprints = (ids: string[]) => ids.flatMap((id) => [id, ...(REPRINTS.get(id) ?? [])]);
const standIns = (ADMIN_CARDS as unknown as RawCard[]).map((c) => (c.kind === 'clear' ? { ...c, wholeHp: wholeHp(c.id) } : c));
/**
 * A yokai or Item of ours takes every Clear card made for it, in any set, even while those are stand-ins:
 * a later set's Clear II goes on Kamaitachi, which has no row in Jōmon. The extra row isn't open to the Clear cards for
 * any yokai, so nothing changes until that set is out.
 */
const lineSlots = (c: RawCard) => Math.max(0, ...standIns.filter((x) => typeof x.fits === 'object' && x.fits.yokai?.includes(c.id)).map((x) => x.clearStage ?? 1));
const ours = (cardsJson as unknown as RawCard[]).map((c) =>
  c.kind === 'item' && !c.clearSlots && lineSlots(c) ? { ...c, clearSlots: lineSlots(c), ownClears: true }
  : c.kind === 'yokai' && lineSlots(c) > (c.clearSlots ?? 0) ? { ...c, ownSlots: lineSlots(c) }
  : c.kind !== 'clear' ? c : {
    ...c,
    ...(typeof c.fits === 'object' && c.fits.yokai ? { fits: { ...c.fits, yokai: withReprints(c.fits.yokai) } } : {}),
    ...(c.after ? { after: withReprints(c.after) } : {}),
    wholeHp: wholeHp(c.id),
  });
// Our cards, and the admin stand-ins for the ones still to be made.
const game = readCards([...ours, ...standIns]);

/** What the reader didn't understand in the game's cards: empty, or the battle screen says so. */
export const parseProblems = game.problems;


export const battleRules: BattleRules = {
  cards: game.cards,
  elements: ELEMENT_IDS,
  weaknessBonus: WEAKNESS_BONUS,
  pointsToWin: 3,
  handLimit: 10,
  benchSize: 3,
  openingHand: 5,
  deckSize: 20,
  maxCopies: 2,
  // The turn limit for solo battles.
  turnLimit: 50,
  statusDie: STATUS_DIE,
  // Element reactions. Fire melts ice, water puts out a burn (which helps the defender), ice quenches
  // it hard, and shadow feeds on fear. Since the second batch, every element has one: lightning strikes
  // the stunned, wood's roots take the slow, earth shakes a sleeper awake with the blow, wind fans a
  // burn, poison gets into an open wound, and light smites a curse and lifts it.
  reactions: [
    { element: 'Fire', condition: 'frozen', bonus: 30, cures: true },
    { element: 'Water', condition: 'burned', cures: true },
    { element: 'Ice', condition: 'burned', bonus: 20, cures: true },
    { element: 'Shadow', condition: 'afraid', bonus: 20 },
    { element: 'Lightning', condition: 'paralyzed', bonus: 20 },
    { element: 'Wood', condition: 'slowed', bonus: 20 },
    { element: 'Earth', condition: 'asleep', bonus: 20, cures: true },
    { element: 'Wind', condition: 'burned', bonus: 20 },
    { element: 'Toxic', condition: 'bleeding', bonus: 20 },
    { element: 'Light', condition: 'afflicted', bonus: 20, cures: true },
  ],
};
