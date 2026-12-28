/**
 * Yokai Cards: the Yokai Idle yokai as collectible battle cards (rules: docs/yokai/current code/yokai-battles.md).
 * cards.json and elements.json are hand-edited.
 * Source art is in art/yokai/, the phone-sized
 * copies in public/yokai/. theme.css holds Yokai's button shapes and its colours: night is the engine's
 * shrine palette (src/engine/style.css), day a cool light one; only the colours differ between them.
 */
import { EMBLEMS } from './emblems';
import type { GameDef } from '../../engine/data/game';
import type { CardDef } from '../../engine/data/types';
import type { DevGift } from '../../engine/services/gifts';
import meta from './meta.json';
import cardsJson from './cards.json';
import { ADMIN_CARDS, ADMIN_PACKS, ADMIN_SETS, localName } from './adminCards';
import agesJson from './ages.json';
import packsJson from './packs.json';
import portraitsJson from './portraits.json';
import economyJson from './economy.json';
import giftsJson from './gifts.json';
import type { CardStatRow, CardStats } from '../../engine/data/game';
import { DECK_COLORS, ELEMENTS, WEAKNESS_BONUS, elementBackground, getElement } from './elements';
import { withAbilityNote } from './abilityNote';
import { faceRows, underAttack } from './faceRows';
import type { AbilityChange } from '../../engine/battle/types';
import { FEEDBACK, otherGames, SOCIALS } from './links';
import { LANGUAGE, local, t } from './text';
import { taskMissions } from './battle/taskStats';

/** An element id from elements.json, or "Any" (any element pays it). */
type KiCost = string;

interface Attack {
  name: string;
  cost: KiCost[];
  /** "30", or "30x" / "30+" when the text changes it; null for attacks that only have an effect. */
  damage: string | null;
  text: string | null;
}

/**
 * Yokai Cards' extra fields. kind: "yokai" (fights), "clear" (adds HP and an attack row to a yokai of
 * its element), "item" (any number a turn), "supply" (one a turn), "gear" (attached to
 * a yokai, one each).
 */
interface YokaiCard extends CardDef {
  kind: 'yokai' | 'clear' | 'item' | 'supply' | 'gear' | 'realm';
  /** Stand-in art: the drawing as a black or white silhouette (see tintOf). */
  look?: 'shadow' | 'spirit';
  /** Element id from elements.json; null on items and supplies. */
  element: string | null;
  /** A dual card's second element: it counts as both (one weakness still). */
  element2?: string;
  // yokai
  hp?: number;
  /** One of its element's two weaknesses (elements.json weakAgainst); admin cards have their own. null: none. */
  weakness?: string | null;
  /** Extra damage this yokai deals to a weakness; defaults to WEAKNESS_BONUS. */
  weaknessBonus?: number;
  retreat?: number;
  /** Great Yokai: worth 2 points when knocked out. */
  great?: boolean;
  /** Worth this many points instead: 3 for an Ancient Yokai. */
  points?: number;
  /** A yokai's attacks, or a Clear card's two. */
  attacks?: Attack[];
  /** Groups it belongs to (battle/cards.ts GROUPS). */
  tags?: string[];
  /** Blank rows for Clear cards (0–2). */
  clearSlots?: number;
  ability?: { name: string; text: string };
  /** On a Clear card: what it does to the ability under it (battle/cards.ts). */
  abilityChange?: AbilityChange;
  // clear
  clearStage?: 1 | 2;
  /** The Clear I cards (ids) a Clear II goes over. */
  after?: string[];
  /** Which yokai (card ids) or elements it can go on; "any": every yokai (the element Clear cards). */
  fits?: 'any' | { yokai?: string[] | null; elements?: string[] | null };
  /** The packs (ids) it drops from; left out: every pack; []: none (promo cards: given as level rewards, economy.json "cardsAt"). */
  packs?: string[];
  hpBonus?: number;
  /** A Clear card's attack, when it has one. */
  attack?: Attack;
  // item, supply
  effect?: string;
}
const yokai = (card: CardDef) => card as YokaiCard;
/** Its element, then a dual card's second; none on Items and the like. */
const elementsOf = (c: YokaiCard) => [c.element, c.element2].filter((e) => !!e) as string[];

/** The elements its attacks need, or "Any" when none of them needs one (it fits a deck of any ki). None without an attack. */
function costsOf(c: YokaiCard): string[] {
  const attacks = c.attacks ?? (c.attack ? [c.attack] : []);
  if (!attacks.length) return [];
  const needs = [...new Set(attacks.flatMap((a) => a.cost))].filter((k) => k !== 'Any');
  return needs.length ? needs : ['Any'];
}

/** The name of its tier, by its points: Great (2), Ancient (3), or none. */
const tier = (c: YokaiCard) => {
  const points = c.points ?? (c.great ? 2 : 1);
  return points >= 3 ? t('kind.ancient') : points === 2 ? t('kind.great') : null;
};

const KIND_LABEL: Record<YokaiCard['kind'], (c: YokaiCard) => string> = {
  yokai: (c) => tier(c) ?? t('kind.yokai'),
  clear: (c) => (c.clearStage === 2 ? t('kind.clear2') : t('kind.clear1')),
  item: () => t('kind.item'),
  supply: () => t('kind.supply'),
  gear: () => t('kind.gear'),
  realm: () => t('kind.realm'),
};

/** A card with its words in the player's language (i18n/<language>.json "cards"); English otherwise. */
function localCard(c: YokaiCard): YokaiCard {
  const k = `cards.${c.id}`;
  const atk = (a: Attack, key: string): Attack => ({ ...a, name: local(`${key}.name`, a.name), text: a.text && local(`${key}.text`, a.text) });
  return withAbilityNote({
    ...c,
    name: local(`${k}.name`, c.name),
    ...(c.flavor ? { flavor: local(`${k}.flavor`, c.flavor) } : {}),
    ...(c.attacks ? { attacks: c.attacks.map((a, i) => atk(a, `${k}.attacks.${i}`)) } : {}),
    ...(c.ability ? { ability: { name: local(`${k}.ability.name`, c.ability.name), text: local(`${k}.ability.text`, c.ability.text) } } : {}),
    ...(c.attack ? { attack: atk(c.attack, `${k}.attack`) } : {}),
    ...(c.effect ? { effect: local(`${k}.effect`, c.effect) } : {}),
  });
}

/** "look" in cards.json: until it has its own drawing, a Shadow is another yokai's in black, with a glow of its element, and a Spirit in white. */
const tintOf = (c: YokaiCard) =>
  c.look === 'shadow' ? { color: '#0a0812', glow: getElement(c.element)?.color ?? '#ffffff', detail: 0 }
  : c.look === 'spirit' ? { color: '#faf8ff', glow: '#ffffff', detail: 0.3 }
  : undefined;
const regularCards = (cardsJson as YokaiCard[]).map((c) => ({ ...localCard(c), artTint: tintOf(c) }));
/** The full rates, for the admin packs. Jōmon's (packs.json) are the same. */
const FULL_SLOTS: GameDef['packs'][number]['slots'] = [
  { count: 3, odds: { common: 100 } },
  { count: 1, odds: { normal: 90, rare: 5, epic: 1.666, legendary: 2.572, mythic: 0.762 } },
  { count: 1, odds: { normal: 60, rare: 20, epic: 6.664, legendary: 10.288, mythic: 3.048 } },
];
const adminPackDefs: GameDef['packs'] = [];
// Only these are read here (pack contents and cover picks).
const cardById = new Map<string, { id: string; kind: string; art: string; look?: string }>([...regularCards, ...ADMIN_CARDS].map((card) => [card.id, card] as const));
/** How many covers each drawing is on, so the packs don't all show the same yokai. */
const onCovers = new Map<string, number>();
/** Three yokai from the pack with a finished drawing, the least used first; then silhouettes' drawings, in full colour. Never an element's icon. */
function coverYokai(contents: { id: string; kind: string; art: string; look?: string }[]): string[] {
  const drawn = contents.filter((c) => c.kind === 'yokai' && /\/_?characters\//i.test(c.art));
  const own = new Set(drawn.filter((c) => !c.look).map((c) => c.art));
  const picks = [...new Map(drawn.map((c) => [c.art, c.id]))]
    .sort(([a], [b]) => Number(own.has(b)) - Number(own.has(a)) || (onCovers.get(a) ?? 0) - (onCovers.get(b) ?? 0))
    .slice(0, 3);
  for (const [art] of picks) onCovers.set(art, (onCovers.get(art) ?? 0) + 1);
  return picks.map(([, id]) => id);
}
for (const sourcePack of ADMIN_PACKS) {
  const contents = sourcePack.cards.map((id) => cardById.get(id)).filter((card) => !!card);
  const age = agesJson.find((candidate) => candidate.id === sourcePack.setId);
  const baseArt = (packsJson as unknown as GameDef['packs'])[0].art;
  const colors = sourcePack.colors;
  const packName = local(`packs.${sourcePack.id}.name`, sourcePack.name);
  // A1 test cards join the three existing Jōmon boosters; they do not create extra packs.
  if (sourcePack.setId !== 'set1') adminPackDefs.push({
    id: sourcePack.id,
    adminOnly: true,
    setId: sourcePack.setId,
    name: packName,
    prices: sourcePack.prices ?? {},
    ...(sourcePack.shopOnly ? { shopOnly: true } : {}),
    art: {
      ...baseArt,
      colors,
      crimp: colors[0],
      glow: 'rgba(255,235,200,0.5)',
      rays: 'rgba(255,240,210,0.10)',
      titleColors: ['#fffbe8', '#f2d48a', '#d9a441'] as [string, string, string],
      backColors: [colors[0], colors[1]] as [string, string],
      ...(age ? {
        cover: [],
        picture: age.festival,
        coverSize: 0.56,
      } : { cover: coverYokai([...contents, ...regularCards.filter((card) => card.packs?.includes(sourcePack.id))]) }),
      title: packName.toUpperCase(),
      subtitle: age ? '' : local(`sets.${sourcePack.setId}`, sourcePack.setId).toUpperCase(),
    },
    slots: sourcePack.slots ?? FULL_SLOTS,
    // The stand-ins, plus our own cards that name this pack (cards.json "packs").
    cards: [...sourcePack.cards, ...regularCards.filter((card) => card.packs?.includes(sourcePack.id)).map((card) => card.id)],
  });
}

const cards = [...regularCards, ...(ADMIN_CARDS as YokaiCard[]).map((c) => ({ ...c, name: localName(c.id, c.name), artTint: tintOf(c) }))];

const nameById = new Map(cards.map((c) => [c.id, c.name]));
/** The yokai a Clear card names in "fits" (the card itself only shows its picture). */
const fitsNames = (c: YokaiCard) => (c.kind === 'clear' && c.fits && c.fits !== 'any' ? (c.fits.yokai ?? []) : []).flatMap((id) => nameById.get(id) ?? []);

const iconOf = (el: string | null | undefined) => getElement(el)?.icon ?? null;
const weaknessItem = (c: YokaiCard) => ({ label: t('face.weakness'), icons: c.weakness ? [iconOf(c.weakness)] : [], text: c.weakness ? `+${c.weaknessBonus ?? WEAKNESS_BONUS}` : t('face.none') });
const retreatItem = (c: YokaiCard) => ({ label: t('face.retreat'), icons: Array<null>(c.retreat ?? 0).fill(null), text: c.retreat ? '' : '0' });
const attackRow = (a: Attack): CardStatRow => ({ kind: 'attack', cost: a.cost.map(iconOf), name: a.name, damage: a.damage ?? '', text: a.text });

/** Items, Supplies and Gear each have their own colour and a tag, so they're easy to tell apart. */
const TRAINER_LOOK = {
  item: { tag: t('kind.item'), border: '#2f8fd0', bg: ['#d4ecfa', '#1f4f78'] as [string, string] },
  supply: { tag: t('kind.supply'), border: '#d9662a', bg: ['#fde3cc', '#7a3412'] as [string, string] },
  gear: { tag: t('kind.gear'), border: '#5f9a3c', bg: ['#e0f0cf', '#2f5a26'] as [string, string] },
  realm: { tag: t('kind.realm'), border: '#9574bb', bg: ['#e8ddf4', '#493665'] as [string, string] },
};

/**
 * What a card's face shows for battles: a yokai's HP, ability, attacks and blank Clear
 * rows (filled in play by Clear cards), weakness and retreat; a Clear card's extra HP, attack and what
 * it fits; an Item's or Supply's text.
 */
function cardStats(card: CardDef): CardStats | null {
  const c = yokai(card);
  if (c.kind === 'yokai') {
    // Top to bottom (faceRows): Clear II, Clear I, then the yokai's own ability and attacks.
    const rows: CardStatRow[] = [];
    const slots = c.clearSlots ?? 0;
    for (let i = slots - 1; i >= 0; i--) rows.push({ kind: 'blank', label: i === 0 ? t('kind.clear1') : t('kind.clear2') });
    if (c.ability) rows.push({ kind: 'ability', name: c.ability.name, text: c.ability.text });
    for (const a of c.attacks ?? []) rows.push(attackRow(a));
    return {
      corner: { label: t('face.hp'), value: String(c.hp ?? 0) },
      rows,
      footer: [weaknessItem(c), retreatItem(c)],
    };
  }
  if (c.kind === 'clear') {
    // A Clear card is clear plastic: its attack sits where its row is on the yokai it goes on
    // (the first one it fits), so laying it over that card lines up.
    const stage = c.clearStage ?? 1;
    // One that goes on any yokai has no yokai behind it: its picture is its own.
    const fits = c.fits === 'any' ? null : c.fits;
    const takes = cards.map(yokai).filter((y) => fits?.yokai?.includes(y.id) || ((y.clearSlots ?? 0) >= stage && fits?.elements?.includes(y.element ?? '')));
    // The first one "fits" names.
    const target = takes.find((y) => y.id === fits?.yokai?.[0]) ?? takes[0];
    const under = [target, cards.find((x) => x.id === c.after?.[0])].filter((x) => x !== undefined).map(yokai);
    const changes = (what: 'weakness' | 'retreat') => c[what] !== undefined && under.some((x) => (x.kind === 'yokai' || x[what] !== undefined ? x[what] !== c[what] : x === target));
    const attacks = c.attacks ?? (c.attack ? [c.attack] : []);
    const clears = [...Array<number>(stage - 1).fill(1), attacks.length];
    const layout = faceRows({ ability: target?.ability, attacks: target?.attacks?.length ?? (target ? 0 : 1), clearSlots: target?.clearSlots ?? stage, clears });
    return {
      corner: { label: t('face.hp'), value: `+${c.hpBonus ?? 0}` },
      rows: underAttack(attacks, c.ability).map(attackRow),
      // Only what it changes, from the yokai or from the Clear I under it.
      footer: [
        ...(changes('weakness') ? [weaknessItem(c)] : []),
        ...(changes('retreat') ? [retreatItem(c)] : []),
      ],
      // Just the stage on the card; the yokai it goes on is its picture.
      tag: { text: (stage === 2 ? t('kind.clear2') : t('kind.clear1')) + (tier(c) ? ` · ${tier(c)}` : ''), color: 'rgba(18,14,34,0.7)' },
      overlay: { rows: layout.n, row: layout.clear(stage - 1), artOf: target?.id, ...(target?.kind === 'yokai' ? { foot: [weaknessItem(target), retreatItem(target)] } : {}) },
    };
  }
  // Items and Supplies: a tag says which (and the rule that goes with it), in the card's colour.
  if (c.kind === 'item' || c.kind === 'supply' || c.kind === 'gear' || c.kind === 'realm') {
    const look = TRAINER_LOOK[c.kind];
    return { tag: { text: look.tag, color: look.border }, rows: c.effect ? [{ kind: 'text', text: c.effect }] : [] };
  }
  return c.effect ? { rows: [{ kind: 'text', text: c.effect }] } : null;
}

/**
 * A pack drops the cards whose "packs" (cards.json) names it, plus the ones with no "packs", and every card of its moreSets.
 * playfab-build.mjs makes the same list for the server.
 */
function localPack(p: GameDef['packs'][number]): GameDef['packs'][number] {
  return {
    ...p,
    name: local(`packs.${p.id}.name`, p.name),
    art: { ...p.art, title: local(`packs.${p.id}.title`, p.art.title), subtitle: local(`packs.${p.id}.subtitle`, p.art.subtitle) },
    // A pack with moreSets (the Level-up pack) drops every card of its sets, whatever their "packs" says.
    cards: cards.filter((c) => (p.moreSets ? c.setId === p.setId || p.moreSets.includes(c.setId) : !c.packs || c.packs.includes(p.id))).map((c) => c.id),
  };
}

/** Currency and item names and achievement texts in the player's language. */
function localEconomy(e: GameDef['economy']): GameDef['economy'] {
  const mission = <T extends { id: string; title: string; description: string }>(a: T): T => ({ ...a, title: local(`achievements.${a.id}.title`, a.title), description: local(`achievements.${a.id}.description`, a.description) });
  return {
    ...e,
    currencies: e.currencies.map((c) => ({ ...c, name: local(`currency.${c.code}`, c.name) })),
    points: e.points?.map((c) => ({ ...c, name: local(`currency.${c.code}`, c.name) })),
    items: e.items?.map((i) => ({ ...i, name: local(`items.${i.id}.name`, i.name), description: local(`items.${i.id}.description`, i.description) })),
    // Each challenge's tasks (battle/taskStats.ts): a hidden mission each, paid the first time.
    achievements: [...e.achievements.map(mission), ...taskMissions(e.achievements.map((a) => a.kind))],
    dailyMissions: e.dailyMissions?.map(mission),
  };
}

/** Two crossed swords: the Battle tab. */
const SWORDS =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M14.5 17.5 3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2M9.5 17.5 21 6V3h-3L6.5 14.5M11 19l-6-6M8 16l-4 4M5 21l-2-2"/></svg>';

export const game: GameDef = {
  id: 'yokai',
  title: local('title', meta.title),
  storagePrefix: 'yokai-cards',
  // Play tests: bump in meta.json (and SAVE_VERSION in docs/yokai/current code/cloudscript.js) to wipe every old save.
  saveVersion: meta.saveVersion,
  language: LANGUAGE,
  // Kappa, the tutorial coach (public/yokai/voice/, docs/yokai/ideas/tutorial-voices.md).
  voice: { languages: [{ id: 'ja', name: '日本語' }, { id: 'en', name: 'English' }] },
  // Played in order, each once (docs/yokai/ideas/music.md).
  music: [
    'music/night-parade.mp3',
    'music/taiko-drums.mp3',
    'music/dogu-dance.mp3',
    'music/kome-kome-rock.mp3',
    'music/shika-senbei-panic.mp3',
    'music/onmyoji-rock.mp3',
    'music/kamikaze.mp3',
    'music/oni-taiji.mp3',
    'music/raijin-to-fujin.mp3',
    'music/dungeon-tanken.mp3',
    'music/kitsune-no-yomeiri.mp3',
    'music/shinnen-da-yo.mp3',
    'music/akarui-2026.mp3',
    'music/traditional-japanese-1.mp3',
  ],
  // Pack, card and menu sounds: AI-made (ElevenLabs), in public/yokai/sfx/ai/.
  sounds: {
    tearTick: { file: 'sfx/ai/pack-tear-tick.mp3', gain: 0.5 },
    rip: { file: 'sfx/ai/pack-seal-rip.mp3', gain: 0.8 },
    whoosh: { file: 'sfx/ai/pack-cards-out.mp3', gain: 0.7 },
    flick: { file: 'sfx/ai/card-flick.mp3', gain: 0.7 },
    place: { file: 'sfx/ai/card-place.mp3', gain: 0.6 },
    chime: { file: 'sfx/ai/celebrate-chime.mp3', gain: 0.7 },
    claim: { file: 'sfx/ai/reward-claim.mp3', gain: 0.5 },
    buy: { file: 'sfx/ai/exchange-buy.mp3', gain: 0.7 },
    upgrade: { file: 'sfx/ai/card-upgrade.mp3', gain: 0.7 },
    tab: { file: 'sfx/ai/tab-tap.mp3', gain: 0.75 },
    modalOpen: { file: 'sfx/ai/modal-open.mp3', gain: 0.5 },
    modalClose: { file: 'sfx/ai/modal-close.mp3', gain: 0.5 },
    shuffle: { file: 'sfx/ai/shuffle.mp3', gain: 0.7 },
    deal: { file: 'sfx/ai/deal.mp3', gain: 0.6 },
    slide: { file: 'sfx/ai/card-slide.mp3', gain: 0.6 },
    reveal: [
      { from: 'rare', file: 'sfx/ai/reveal-rare.mp3', gain: 0.8 },
      { from: 'legendary', file: 'sfx/ai/reveal-super-rare.mp3', gain: 0.9 },
    ],
  },
  cards,
  packs: [...(packsJson as unknown as GameDef['packs']).map(localPack), ...adminPackDefs],
  // The other ages: shown blacked out in the pack list until they're made.
  // Each later age's pack shows its festival from Yokai Idle, and the coin its points will be.
  comingPacks: agesJson.map((a) => {
    const name = local(`ages.${a.id}`, a.name);
    const colors = a.colors as [string, string, string];
    return {
      id: a.id,
      name,
      picture: a.festival,
      points: { name: local(`agePoints.${a.id}`, a.points), icon: a.coin },
      art: { cover: [], title: name.toUpperCase(), subtitle: '', colors, glow: 'rgba(255,235,200,0.5)', rays: 'rgba(255,240,210,0.10)', titleColors: ['#fffbe8', '#f2d48a', '#d9a441'], backColors: [colors[0], colors[1]], coverSize: 0.56 },
    };
  }),
  setNames: {
    ...Object.fromEntries([...ADMIN_SETS].map((id) => [id, local(`sets.${id}`, id)])),
    set1: local('sets.set1', 'Jōmon'),
    ...Object.fromEntries(agesJson.map((a) => [a.id, local(`ages.${a.id}`, a.name)])),
  },
  rarities: [
    { id: 'common', label: local('rarity.common', 'Common'), color: '#B4B4B4', stars: 1 },
    { id: 'normal', label: local('rarity.normal', 'Normal'), color: '#4169E1', stars: 2 },
    { id: 'rare', label: local('rarity.rare', 'Rare'), color: '#BA55D3', stars: 3, shine: true },
    { id: 'epic', label: local('rarity.epic', 'Epic'), color: '#FF0000', stars: 4, foil: 0.6, reveal: 2, moment: 'embers' },
    { id: 'legendary', label: local('rarity.legendary', 'Legendary'), color: '#FFA500', stars: 5, foil: 0.6, foilPattern: 'rays', reveal: 2, moment: 'rays' },
    { id: 'mythic', label: local('rarity.mythic', 'Mythic'), color: '#7000FF', stars: 6, foil: 0.85, foilPattern: 'stars', reveal: 2, moment: 'eclipse' },
    { id: 'unique', label: local('rarity.unique', 'Unique'), color: '#FF00FF', stars: 0, foil: 0.85, foilPattern: 'waves', inPacks: false, reveal: 2, moment: 'eclipse' },
  ],
  economy: localEconomy(economyJson as unknown as GameDef['economy']),
  gifts: (giftsJson as DevGift[]).map((g) => ({ ...g, title: local(`gifts.${g.id}.title`, g.title), ...(g.message ? { message: local(`gifts.${g.id}.message`, g.message) } : {}) })),
  // 20-card decks for the Yokai battler (copy limits: 2 of a name, whatever the rarity).
  deckRules: {
    size: { min: 20, max: 20 },
    maxCopies: 2,
    // Every Raiko Oni counts together, and a Great or Ancient one has a name (and 2 copies) of its own.
    copiesByName: true,
    maxDecks: 20,
    // Each deck picks the ki it gets each turn (docs/yokai/current code/yokai-battles.md).
    boxColors: DECK_COLORS,
    // Each deck's dice take any of the same colours (the NPC's: one the player isn't using).
    diceColors: DECK_COLORS,
    choices: [{ id: 'ki', label: t('deck.ki'), hint: t('deck.kiHint'), min: 1, max: 3, options: ELEMENTS.map((e) => ({ id: e.id, name: e.name, icon: e.icon })) }],
  },
  features: { decks: true },
  // Profile pictures: faces cut from the card art by scripts/build-portraits.mjs.
  portraits: Object.keys(portraitsJson).map((card) => ({ card, image: `assets/portraits/${card}.webp` })),
  screens: [
    {
      // The battle mat: you against an NPC (docs/yokai/current code/yokai-battles.md).
      route: '/battle',
      tab: { label: t('nav.battle'), icon: SWORDS, center: true },
      load: async () => {
        const { BattleTableScreen } = await import('./battle/tableScreen');
        return (ctx) => new BattleTableScreen(ctx);
      },
    },
  ],
  // A battle left unfinished last time: offer to carry on.
  started: async ({ backend }) => {
    const { savedBattle } = await import('./battle/saved');
    if (savedBattle(backend)) (await import('./battle/resume')).askAtLaunch(backend);
  },

  card: {
    background: (card) => {
      const k = yokai(card).kind;
      return k === 'item' || k === 'supply' || k === 'gear' || k === 'realm' ? TRAINER_LOOK[k].bg : elementBackground(getElement(yokai(card).element), getElement(yokai(card).element2));
    },
    badge: (card) => {
      const el = getElement(yokai(card).element);
      const el2 = getElement(yokai(card).element2);
      return el ? { color: el.color, icon: el.icon, ...(el2 ? { second: { color: el2.color, icon: el2.icon } } : {}) } : null;
    },
    // Left of the name, so the HP in the corner (and its bar in play) has the right end to itself.
    badgeSide: 'left',
    subtitle: (card) => [elementsOf(yokai(card)).map((e) => getElement(e)?.name).join('/'), KIND_LABEL[yokai(card).kind](yokai(card)), ...(yokai(card).tags ?? []).map((x) => local(`groups.${x}`, x))].filter(Boolean).join(' · '),
    pattern: 'waves',
    // The border shows the element (Items blue, Supplies orange, Gear green); every card's sides look the same,
    // like the shared back.
    border: (card) => {
      const k = yokai(card).kind;
      if (k === 'item' || k === 'supply' || k === 'gear' || k === 'realm') return TRAINER_LOOK[k].border;
      const [one, two] = elementsOf(yokai(card)).map((e) => getElement(e)?.color);
      return one && two ? [one, two] : (one ?? null);
    },
    sides: 'plain',
    stats: cardStats,
  },
  // Objects drawn in 3D when a card needs them (cardObjects.ts); the backup is the card's element, or the plain one.
  artFromCode: {
    draw: async (name) => (await import('./cardObjects')).drawObject(name),
    backup: (card) => getElement((card as YokaiCard).element)?.icon ?? 'assets/icons/elements/big/icon_elem_physical.png',
  },
  cardBack: { colors: ['#4b2a8a', '#140b2e'], disc: '#c8463d', ring: '#f2d48a', glyph: '妖', image: 'assets/brand/kitsune-mask.png', glyphColor: '#fff6e0', pattern: 'waves' },
  filters: [
    {
      id: 'element',
      label: t('filter.label'),
      allLabel: t('filter.all'),
      options: [...ELEMENTS.map((e) => ({ id: e.id, name: e.name })), { id: 'none', name: t('filter.noElement') }],
      value: (card) => (elementsOf(yokai(card)).length ? elementsOf(yokai(card)) : 'none'),
    },
    {
      id: 'kind',
      label: t('filter.kind'),
      allLabel: t('filter.allKinds'),
      options: (['yokai', 'clear', 'item', 'supply', 'gear', 'realm'] as const).map((k) => ({ id: k, name: k === 'clear' ? t('filter.clear') : t(`kind.${k}`) })),
      value: (card) => yokai(card).kind,
    },
    {
      id: 'stage',
      label: t('filter.stage'),
      allLabel: t('filter.allStages'),
      options: [
        { id: 'base', name: t('filter.base') },
        { id: 'clear1', name: t('kind.clear1') },
        { id: 'clear2', name: t('kind.clear2') },
      ],
      value: (card) => {
        const c = yokai(card);
        return c.kind === 'yokai' ? 'base' : c.kind === 'clear' ? (c.clearStage === 2 ? 'clear2' : 'clear1') : null;
      },
    },
    {
      id: 'cost',
      label: t('filter.cost'),
      allLabel: t('filter.allCosts'),
      options: [{ id: 'Any', name: t('filter.anyCost') }, ...ELEMENTS.map((e) => ({ id: e.id, name: t('filter.costs', { element: e.name }) }))],
      value: (card) => costsOf(yokai(card)),
    },
  ],
  searchNames: (card) => fitsNames(yokai(card)),
  // Collection goals (economy.json milestones with a "group"): every card of an element, or of a kind. The server is given
  // each goal's cards by groupCards in scripts/playfab-build.mjs, which must match this.
  // Badges on the player page (emblems.ts).
  emblems: EMBLEMS,
  collectionGroups: (card) => [yokai(card).kind, ...elementsOf(yokai(card))],

  // Every 24 hours (Kitsune Treats shorten it): a pack's five cards, shuffled face down, and you keep one.
  dailyPick: { everyHours: 24, title: t('trick.title'), label: t('trick.label'), intro: t('trick.intro'), picture: 'assets/brand/kitsune-mask.png' },

  playfabTitleId: import.meta.env.VITE_PLAYFAB_TITLE_ID || '139BC9',
  theme: {
    // shrine-portrait.webp was removed with the art clean-up; the landscape one covers both for now.
    background: { portrait: 'assets/backgrounds/shrine-landscape.webp', landscape: 'assets/backgrounds/shrine-landscape.webp' },
    switchIcons: { day: 'assets/icons/ui/sun.png', night: 'assets/icons/ui/moon.png' },
    metaColor: { night: '#0b1020', day: '#fbf3e4' },
    // Yokai Idle's lantern, as on the battle menu.
    closeButton: { picture: 'assets/icons/ui/CloseButton_Lantern.png', lit: 'assets/icons/ui/CloseButton_Lantern_On.png' },
  },
  welcomeNews: { title: t('welcome.title'), body: t('welcome.body') },
  feedback: FEEDBACK,
  socials: SOCIALS,
  otherGames: otherGames(t('otherGames.yokaiIdle')),
  emailPlaceholder: t('email'),
};
