/** A rarity id from the game's rarity list (GameDef.rarities), e.g. "common". */
export type RarityId = string;

/** The art drawn as a silhouette: filled with `color`, with a glow behind it. `detail` (0 to 1): how much of the drawing shows through. */
export interface ArtTint {
  color: string;
  glow: string;
  detail: number;
}

export interface ArtFit {
  /** Multiplier on "fit the whole image inside the card". */
  zoom: number;
  /** Where the image centre sits on the card, 0..1 from the left. */
  x: number;
  /** Where the image centre sits on the card, 0..1 from the top. */
  y: number;
}

/**
 * One card. The fields every game has; a game can keep extra fields of its own in its cards.json
 * (Yokai: element, category) and read them in its GameDef hooks.
 */
export interface CardDef {
  id: string;
  /** Hidden from the normal collection and packs; only included for verified admin test packs. */
  adminOnly?: boolean;
  setId: string;
  number: number;
  name: string;
  rarity: RarityId;
  /** Group the card belongs to, e.g. an outfit set (completion rewards are planned per group). */
  group?: string;
  artist: string | null;
  /** Path under public/<game>/. */
  /** Its picture: a path under public/<game>/, or "code:<name>" for one the game draws in code (GameDef.artFromCode). */
  art: string;
  /** Draws the art as a silhouette instead (a shadow, a ghost). */
  artTint?: ArtTint;
  artFit: ArtFit;
  /** Lore / flavour text. */
  flavor?: string;
  /** Ability text, "Name: effect" (the name is the panel's header). */
  text?: string;
  /** Energy cost to play it: drawn large in the card's top-left corner, never in the text. */
  cost?: number;
  /** Upgrade level, shown on the face ("Lv 2") when above 1. Set by GameDef.levelCard. */
  level?: number;
  /** Set on alternate-art cards: the base card's id. */
  variantOf?: string;
  variantName?: string;
}

/** A currency code from the game's economy.json (Yokai: KB Koban). */
export type CurrencyCode = string;
/**
 * How a pack is paid for: a currency, one of the 12-hour free packs ('free'), or a gift pack ('gift',
 * opened right away after claiming a gift). Free and gift packs open one at a time.
 */
export type Payment = CurrencyCode | 'free' | 'gift' | 'timer';

export interface PackSlot {
  count: number;
  /**
   * Which of the game's card pools this slot draws from (GameDef.cardPool), e.g. "item".
   * Unset: any card of the set. (Yokai's server doesn't support pools.)
   */
  pool?: string;
  /** Rarity -> weight. Weights don't need to sum to 1. */
  odds: Partial<Record<RarityId, number>>;
}

/** How a pack's wrapper is drawn (placeholder art generated in code). */
export interface PackArt {
  /** Card ids whose characters appear on the front: left, centre, right. */
  cover: string[];
  /** A picture under public/<game>/ used as the wrapper's centre artwork instead of a card. */
  picture?: string;
  title: string;
  subtitle: string;
  /** Front background gradient, top → middle → bottom. */
  colors: [string, string, string];
  /** Soft glow behind the characters (sun / moon). */
  glow: string;
  /** Colour of the light rays behind the characters. */
  rays: string;
  /** Title lettering gradient, top → middle → bottom. */
  titleColors: [string, string, string];
  /** Back of the wrapper, top → bottom. */
  backColors: [string, string];
  /** Crimped seals and strip edges, the same on both ends and both faces. Defaults to colors[0]. */
  crimp?: string;
  /** One wide picture instead of characters: its height, as a fraction of the wrapper's. */
  coverSize?: number;
}

export interface PackDef {
  id: string;
  /** Hidden from non-admin clients and rolled only from the local admin test catalog. */
  adminOnly?: boolean;
  /**
   * A special pack, sold only in the shop and opened as it's bought: not among the packs to choose from, never a
   * free pack, and outside the bad-luck protection and the pack points. The server has the same rule.
   */
  shopOnly?: boolean;
  setId: string;
  /** More sets whose cards it drops besides its own (Yokai's Level-up pack: the promo and level cards). The server has the same rule. */
  moreSets?: string[];
  name: string;
  /** Price per pack by currency code. Charged on the server. Free packs open any pack. */
  prices: Partial<Record<CurrencyCode, number>>;
  art: PackArt;
  slots: PackSlot[];
  /**
   * Only these cards (ids) of the set drop from this pack; left out = the whole set. Lets a set be
   * split between packs (Yokai: a Fire, a Water and a Wood pack). The server gets the same list.
   */
  cards?: string[];
}

export interface PulledCard {
  cardId: string;
  isNew: boolean;
  /** Duplicate currency paid out because this pull was a duplicate (0 for new cards). */
  shells?: number;
}

/**
 * One pulled card in the pull history, newest first. Short keys because the server keeps the
 * same list in the player's PlayFab data.
 */
export interface HistoryEntry {
  /** When it was pulled (ms since epoch). */
  t: number;
  /** Pack id. */
  p: string;
  /** Card id. */
  c: string;
  /** 1 if it was new to the collection. */
  n?: 1;
}

export interface PackResult {
  packId: string;
  /** In reveal order: first entry is shown first, best card last. */
  cards: PulledCard[];
}
