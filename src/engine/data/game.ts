/**
 * The contract between the engine and a game.
 *
 * The engine (src/engine) is game-agnostic: pack opening, the collection, the wallet, the backend and
 * the 3D cards. Each game (src/games/<game>/index.ts) exports one GameDef with its cards, packs,
 * rarities, economy and look. The engine reaches it only through the `@game` alias, which the build
 * points at the game being built (`npm run dev:<game>`, `npm run build:<game>`).
 *
 * Rule: nothing in src/engine imports from src/games. `npm run typecheck` checks that.
 */
import type { CardDef, PackArt, PackDef } from './types';
import type { EmblemDef } from '../services/emblems';
import type { AchievementDef, CurrencyDef, DailyMissionDef, ExchangeRule, FreePackRule, ItemDef, MilestoneDef, PointsDef, PlayerLevelsDef, Reward, ShopOffer } from './economy';
import type { RarityDef } from './rarities';
import type { DevGift } from '../services/gifts';
import type { Portrait } from '../services/profile';
import type { DeckRules } from './decks';
import type { AppContext } from '../context';
import type { Screen } from '../router';
import type { LanguageChoice } from '../i18n';

/**
 * The engine's sound moments. With a synthesised placeholder: tearTick (the pack tear moving), rip
 * (the seal coming off), whoosh (cards out of the pack, a card flung away), flick (the next card,
 * picking a card up), place (a card landing; also each card dealt, unless `deal`), chime
 * (celebrations: set complete, level; the pack recap has none). Instead of a placeholder: shuffle
 * (the daily pick shuffling, once for all of it, instead of three flicks), slide (a new card flicked
 * off the pack recap's stack, instead of whoosh). Silent without a file: claim (mission or gift),
 * buy (shop, Point Exchange), upgrade (a card levelled up), tab (bottom bar), modalOpen, modalClose.
 */
export type EngineSound = 'tearTick' | 'rip' | 'whoosh' | 'flick' | 'place' | 'chime' | 'claim' | 'buy' | 'upgrade' | 'tab' | 'modalOpen' | 'modalClose' | 'shuffle' | 'deal' | 'slide';

/** A sound file under the game's public folder, and how loud, 0–1 (default 1). */
export interface SoundFile {
  file: string;
  gain?: number;
}

export interface EngineSounds extends Partial<Record<EngineSound, SoundFile>> {
  /** A card revealed: the entry with the highest rarity the card reaches plays (rarity ids). Below them all: the placeholder. */
  reveal?: (SoundFile & { from: string })[];
}

export interface GameDef {
  /** Folder name under src/games and public/, e.g. "yokai". */
  id: string;
  /** Shown in the page title, on the back of pack wrappers and in the welcome news. */
  title: string;
  /** Prefix for every localStorage key ("<prefix>:collection:v1"). Never change it after release: saves would be lost. */
  storagePrefix: string;
  /**
   * Pre-release play tests only: raise it to wipe every player's old save, on the device
   * (services/storage.ts) and, for a PlayFab game, on the server (keep the CloudScript's SAVE_VERSION equal).
   */
  saveVersion?: number;

  /** The languages the game's text comes in (engine/i18n.ts). Settings offers the choice when there's more than one. */
  language?: LanguageChoice;
  /** The languages its spoken lines come in. Settings offers the choice, apart from the text's language (audio/voice.ts). */
  voice?: { languages: { id: string; name: string }[] };
  /** Background music: files under the game's public folder, played in order, each once (audio/music.ts). */
  music?: string[];
  /** Sound files for the engine's moments (audio/sfx.ts). A moment left out keeps its synthesised placeholder, or stays silent. */
  sounds?: EngineSounds;

  cards: CardDef[];
  packs: PackDef[];
  /** Sets not out yet: their pack in the pack list, dimmed, with "Not available" and 0 of their points currency. */
  comingPacks?: ComingPack[];
  /** Display name per set id, e.g. { set1: "Set 1" }. Unlisted sets show their id. */
  setNames: Record<string, string>;
  /** Low to high. `order` is filled in from the position in this list. */
  rarities: Omit<RarityDef, 'order'>[];
  economy: EconomyDef;
  /** Gifts for every player (src/games/<game>/gifts.json). */
  gifts: DevGift[];
  /**
   * Upgrading cards with duplicates: the top level, and copies needed to go from `level` to the
   * next. Unset: no upgrades. (Offline only for now: online games need a CloudScript check.)
   */
  upgrades?: { maxLevel: number; cost(level: number): number };
  /** The card at a level: a copy with its stronger numbers, text and `level` (and its own id, e.g. "moon-ray@2"). */
  levelCard?(card: CardDef, level: number): CardDef;
  /** Sorts cards into pools that pack slots can draw from (PackSlot.pool). Unset: one pool. */
  cardPool?(card: CardDef): string;
  /** Badges for the player page, earned by what the player has done (services/emblems.ts). Unset: none. */
  emblems?: EmblemDef[];
  /** The groups a card belongs to for collection rewards with a `group` (MilestoneDef), e.g. Yokai's ["Fire", "yokai"]. */
  collectionGroups?(card: CardDef): string[];
  /** Deck-building rules: deck size, copy limits, group limits, how many decks. */
  deckRules: DeckRules;
  /** Optional engine screens this game uses. */
  features: {
    /** The deck list and deck builder (#/decks, #/deck), with a Decks tab. */
    decks: boolean;
  };
  /** The game's own screens, each with a route and optionally a tab. */
  screens?: GameScreen[];
  /** Called once when the app has started and its first screen is up (Yokai: "Continue your battle?"). */
  started?(ctx: AppContext): void | Promise<void>;
  /**
   * First-time player steps: which parts of the screen to hold back until the player has done
   * enough (e.g. opened 2 packs). Unset: everything shows from the start.
   */
  onboarding?(progress: { packsOpened: number; flags: string[] }): Onboarding;

  /** Profile pictures players can choose once they own the card (services/profile.ts). Unset: everyone has `playerLevels.picture`. */
  portraits?: Portrait[];

  /**
   * Card pictures drawn in code when they're needed, with no picture file: a card's `art` is "code:<name>". `draw` gives a
   * square canvas with a clear background. `backup` is the picture (a path) shown if drawing it fails. Not for pack covers.
   */
  artFromCode?: { draw(name: string): Promise<HTMLCanvasElement>; backup(card: CardDef): string };
  /** How the engine's card face is filled in for this game. */
  card: CardStyle;
  /** Shared card back. */
  cardBack: CardBackStyle;
  /** Cards the player doesn't own: a dark silhouette (the default), or an uncoloured outline like a colouring book's. */
  missingCards?: 'silhouette' | 'outline';
  /** Extra filters for game-specific card fields, in the gallery and the deck builder (Yokai: element, type, stage, attack cost). The gallery also sorts by the first. */
  filters?: CardFilter[];
  /** More names the search boxes find a card by, besides its own (Yokai: the yokai a Clear card goes on). */
  searchNames?(card: CardDef): string[];

  /**
   * Every `everyHours`: a pack's cards, shuffled face down, and the player keeps one (services/pick.ts). A
   * button on Home. Unset: none. (Offline only for now: online games need a CloudScript handler first.)
   */
  dailyPick?: DailyPickDef;

  /** PlayFab title ID, or null to run offline only (guests and Dev mode; no sign-in). */
  playfabTitleId: string | null;
  theme: {
    /** Background art under public/<game>/. */
    background: { portrait: string; landscape: string };
    /** Day / night switch icons under public/<game>/. */
    switchIcons: { day: string; night: string };
    /** Browser UI colour (meta theme-color) per theme. The rest of the palette is in the game's theme.css. */
    metaColor: { night: string; day: string };
    /** A picture for every dialog's close button instead of the word "Close" (public/<game>/), and the one shown on hover or focus. */
    closeButton?: { picture: string; lit: string };
  };
  /** Built-in news post shown before any online news arrives. */
  welcomeNews: { title: string; body: string };
  /** The form players send feedback with (opened in a new tab; services/feedback.ts), and its question the game fills in with the version and device. */
  feedback?: { url: string; versionField: string };
  /** Social pages, as icon buttons in Settings. */
  socials?: GameLink[];
  /** "Other games by this dev" in Settings. */
  otherGames?: OtherGame[];
  /** Example address in the email sign-in field. */
  emailPlaceholder?: string;
}

/** src/games/<game>/economy.json */
export interface EconomyDef {
  currencies: CurrencyDef[];
  /** Order of the wallet pills and pay buttons: earned first, paid last. */
  payOrder: string[];
  /** What duplicates pay out: a currency's code, or "points": the pack's own points (Yokai: Jomon Shells). */
  duplicateCurrency: string;
  /** Amount of `duplicateCurrency` per duplicate pull, by rarity. */
  duplicatePayout: Record<string, number>;
  /** Sets whose packs share one points currency (spent in the Point Exchange). Other packs each have their own pts. */
  points?: PointsDef[];
  /** Currencies the game no longer has: old saves and rewards get one of `item` for every `per` of them. Don't reuse the codes. */
  retiredCurrencies?: { codes: string[]; item: string; per: number };
  freePacks: FreePackRule;
  /** Inventory items (not cards), e.g. one that shortens the free-pack timer. Unset: none. */
  items?: ItemDef[];
  /** Paid each time a stat (Backend.addStat) is counted after the first time, by stat: currencies, items or gift packs. */
  repeatRewards?: Record<string, Reward>;
  /** What the shop (#/shop) sells. Unset: no shop. */
  shop?: ShopOffer[];
  exchange: ExchangeRule;
  achievements: AchievementDef[];
  /** Missions that start over every day, first in the Missions list. Unset: none. */
  dailyMissions?: DailyMissionDef[];
  /** Player levels (XP from battles) and the player page. Unset: the game has none. */
  playerLevels?: PlayerLevelsDef;
  /** Bad-luck protection: within `packs` packs, at least one card of `minRarity` or better. */
  pity: { packs: number; minRarity: string };
  milestones: MilestoneDef[];
  historySize: number;
}

export interface DailyPickDef {
  title: string;
  /** Hours from choosing a card to the next pick. */
  everyHours: number;
  /** A short name under Home's button. */
  label: string;
  /** A sentence that sets the scene, shown before the rules. */
  intro: string;
  /** The button's picture, under public/<game>/. */
  picture: string;
}

export interface ComingPack {
  id: string;
  name: string;
  /** Wrapper look. Its `cover` is empty: `picture` (a path under public/<game>/) goes there instead. */
  art: PackArt;
  picture: string;
  /** The set's points currency. */
  points?: { name: string; icon: string };
}

/** A link to another site; it opens in a new tab. */
export interface GameLink {
  name: string;
  url: string;
  /** A 24×24 SVG path, drawn in the text colour. */
  icon?: string;
  /** Or a picture under public/<game>/, in its own colours. */
  image?: string;
}

export interface OtherGame {
  name: string;
  blurb?: string;
  /** Picture under public/<game>/. */
  icon?: string;
  /** Where to get it, e.g. Android, iOS, Steam. */
  links: GameLink[];
}

export interface GameScreen {
  /** Route, e.g. "/battle". */
  route: string;
  /** Bottom-nav tab: label and inline SVG icon. */
  tab?: { label: string; icon: string; /** Placed in the middle of the bar. */ center?: boolean };
  /**
   * Loads the screen on first visit. A dynamic import (`() => import('./screen')`) keeps the
   * game's module free of engine screen code, which would otherwise import the game back in a loop.
   */
  load(): Promise<(ctx: AppContext) => Screen>;
}

/** One onboarding step (GameDef.onboarding). */
export interface Onboarding {
  /** A name for the step (shown nowhere; handy in tests). */
  step: string;
  /**
   * Parts of the UI held back: 'nav' (the bottom bar), 'hub-topbar' (account, News, Gifts),
   * 'wallet', 'currencies' (the wallet's currency pills, keeping the free-pack timer),
   * 'hub-picker' (the pack arrows and name), or 'tab-<key>' for one bottom-bar tab.
   */
  hide: string[];
  /** Home shows only the first pack. */
  singlePack?: boolean;
  /** Tapping the pack on Home opens it straight away (with a free pack) instead of the pack screen. */
  directOpen?: boolean;
  /** Home shows an "Open 1 pack" button. */
  openButton?: boolean;
  /** A line of guidance on Home. */
  hint?: string;
}

export interface CardStyle {
  /** Card background gradient behind the art: centre colour, edge colour. */
  background(card: CardDef): [string, string];
  /** Round badge on the name bar, or null for none. */
  badge(card: CardDef): CardBadge | null;
  /** Which end of the name bar the badge sits at. Default: right. */
  badgeSide?: 'left' | 'right';
  /** Header line of the text panel when the card has no ability text (Yokai: "Fire · Combat"). */
  subtitle(card: CardDef): string;
  /** Faint pattern over the background. Default: waves. */
  pattern?: 'waves' | 'stars';
  /** How a card's cost (CardDef.cost) is drawn in its top-left corner. Default: a round gem. */
  cost?: { shape: 'gem' | 'star'; colors: [string, string]; ring: string };
  /**
   * Colour of the border round the card's face. Default: its rarity colour. Return null for silver
   * (Yokai: the element colour, silver for cards without one). Two colours: from one corner to the other.
   */
  border?(card: CardDef): string | [string, string] | null;
  /**
   * The card's thickness (its sides in 3D). 'rarity' (default) tints it with the rarity colour;
   * 'plain' keeps every card's sides silver, so a face-down card gives nothing away.
   */
  sides?: 'rarity' | 'plain';
  /**
   * Game stats drawn on the face in place of the lore panel (Yokai: HP, attack rows, blank Clear
   * rows, weakness and retreat). Null or left out: the lore panel.
   */
  stats?(card: CardDef): CardStats | null;
}

/** Stats on a card's face: a value in the name bar, rows of text, and a footer line. */
export interface CardStats {
  /** Right end of the name bar, e.g. { label: 'HP', value: '60' } or { label: 'HP', value: '+30' }. */
  corner?: { label: string; value: string };
  /** Top to bottom. Rows other than 'text' are all FACE_STAT_ROW tall (see statRowBox). */
  rows: CardStatRow[];
  /** Small items along the bottom of the panel, e.g. weakness and retreat. */
  footer?: { label: string; icons?: (string | null)[]; text?: string }[];
  /** A coloured tag under the name bar saying what kind of card it is, e.g. "Item · any number a turn". */
  tag?: { text: string; color: string };
  /**
   * A see-through card laid over another in play (Yokai: a Clear card). The face is clear plastic:
   * only the name bar, its rows and the footer items (each over the same item of `foot`) are printed, and the
   * rows sit at row `row` of a `rows`-row panel (statRowBox), where they land on the card below.
   */
  overlay?: {
    rows: number;
    row: number;
    /** A card id whose art is printed faintly on the plastic (Yokai: the yokai it goes on), so it's easy to match up. */
    artOf?: string;
    /** The footer of the card below, for where the footer items land. */
    foot?: CardStats['footer'];
  };
}

/** Icons are paths under public/<game>/; null draws a plain grey dot (e.g. a cost any element pays). */
export type CardStatRow =
  | { kind: 'attack'; cost: (string | null)[]; name: string; damage: string; text?: string | null }
  | { kind: 'ability'; name: string; text: string }
  /** An empty row to fill in play (Yokai: a Clear row). */
  | { kind: 'blank'; label: string }
  | { kind: 'text'; text: string };

export interface CardBadge {
  /** Ring colour. */
  color: string;
  /** Icon under public/<game>/, drawn inside the ring. */
  icon?: string;
  /** Or a short text symbol, e.g. "★". */
  glyph?: string;
  /** A second badge beside it (Yokai: a dual card's other element). */
  second?: { color: string; icon: string };
}

export interface CardBackStyle {
  /** Radial gradient: centre, edge. */
  colors: [string, string];
  /** Centre disc fill and ring colours. */
  disc: string;
  ring: string;
  /** Symbol on the disc, e.g. "妖". */
  glyph: string;
  glyphColor: string;
  /** A picture on the disc instead of the symbol (Yokai: the logo), as a path under public/<game>/. */
  image?: string;
  pattern?: 'waves' | 'stars';
}

export interface CardFilter {
  /** Remembered with the player's gallery view. */
  id: string;
  /** Filter label and the "all" option, e.g. "Element" / "All elements". */
  label: string;
  allLabel: string;
  /** Options in display order. */
  options: { id: string; name: string }[];
  /** The card's value for this filter (an option id), several of them, or null. */
  value(card: CardDef): string | string[] | null;
}
