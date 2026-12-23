/**
 * The player's saved decks. Dev mode and guests keep them on this device; signed-in players keep
 * them in their PlayFab player data (key "decks", written by the client: decks aren't sensitive,
 * so no CloudScript is needed). Changes save automatically, a moment after the last edit.
 */
import { COVER_CARDS, DECK_RULES, type DeckDef } from '../data/decks';
import { playfab } from './playfab/client';
import { storageKey } from './storage';
import type { Backend } from './Backend';
import { t } from '../text';

interface Persistence {
  read(): Promise<DeckDef[]>;
  write(decks: DeckDef[]): Promise<void>;
}

/** Compact form for storage: { i, n, u, c: [[cardId, copies], …], v: cover ids, p: picks, o: box colour, d: dice colour, s: sleeve, l: dice look }. */
type Stored = { i: string; n: string; u: number; c: [string, number][]; v?: string[]; p?: Record<string, string[]>; o?: string; d?: string; s?: string; l?: string };
const pack = (d: DeckDef[]): Stored[] =>
  d.map((x) => ({ i: x.id, n: x.name, u: x.updated, c: Object.entries(x.cards), ...(x.cover?.length ? { v: x.cover } : {}), ...(x.picks ? { p: x.picks } : {}), ...(x.color ? { o: x.color } : {}), ...(x.dice ? { d: x.dice } : {}), ...(x.sleeve ? { s: x.sleeve } : {}), ...(x.diceLook ? { l: x.diceLook } : {}) }));
const strings = (a: unknown): string[] => (Array.isArray(a) ? a.filter((v): v is string => typeof v === 'string') : []);
const unpack = (s: unknown): DeckDef[] =>
  Array.isArray(s)
    ? (s as Stored[])
        .filter((x) => x && typeof x.i === 'string')
        .map((x) => ({
          id: x.i,
          name: String(x.n ?? t('decks.defaultName')),
          updated: Number(x.u) || 0,
          cards: Object.fromEntries((x.c ?? []).filter((e) => e[1] > 0)),
          cover: strings(x.v),
          picks: x.p && typeof x.p === 'object' ? Object.fromEntries(Object.entries(x.p).map(([k, v]) => [k, strings(v)])) : {},
          ...(typeof x.o === 'string' ? { color: x.o } : {}),
          ...(typeof x.d === 'string' ? { dice: x.d } : {}),
          ...(typeof x.s === 'string' ? { sleeve: x.s } : {}),
          ...(typeof x.l === 'string' ? { diceLook: x.l } : {}),
        }))
    : [];

class LocalPersistence implements Persistence {
  constructor(private key: string) {}
  async read() {
    try {
      return unpack(JSON.parse(localStorage.getItem(this.key) ?? '[]'));
    } catch {
      return [];
    }
  }
  async write(decks: DeckDef[]) {
    try {
      localStorage.setItem(this.key, JSON.stringify(pack(decks)));
    } catch {
      /* storage unavailable: the session still works */
    }
  }
}

class PlayFabPersistence implements Persistence {
  async read() {
    const r = await playfab.call<{ Data?: Record<string, { Value: string }> }>('Client/GetUserData', { Keys: ['decks'] });
    const raw = r.Data?.decks?.Value;
    return raw ? unpack(JSON.parse(raw)) : [];
  }
  async write(decks: DeckDef[]) {
    await playfab.call('Client/UpdateUserData', { Data: { decks: JSON.stringify(pack(decks)) }, Permission: 'Private' });
  }
}

const SAVE_DELAY = 600;

export class DeckStore {
  private list: DeckDef[] = [];
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  status: 'loading' | 'ready' | 'error' = 'loading';
  error: string | null = null;
  private loaded: Promise<void> | null = null;

  constructor(private store: Persistence) {
    // Don't lose the last edit when the tab closes.
    window.addEventListener('pagehide', () => this.flush());
  }

  get decks(): readonly DeckDef[] {
    return this.list;
  }

  get(id: string): DeckDef | undefined {
    return this.list.find((d) => d.id === id);
  }

  get canCreate() {
    return this.list.length < DECK_RULES.maxDecks;
  }

  load(): Promise<void> {
    this.loaded ??= this.store
      .read()
      .then((decks) => {
        this.list = decks.sort((a, b) => b.updated - a.updated);
        this.status = 'ready';
      })
      .catch((e) => {
        this.status = 'error';
        this.error = e instanceof Error ? e.message : String(e);
        this.loaded = null;
      })
      .finally(() => this.emit());
    return this.loaded;
  }

  create(name?: string): DeckDef {
    if (!this.canCreate) throw new Error(t('decks.maxDecks', { n: DECK_RULES.maxDecks }));
    const deck: DeckDef = { id: newId(), name: name ?? this.freeName(t('decks.defaultName')), cards: {}, updated: Date.now() };
    this.list = [deck, ...this.list];
    this.changed();
    return deck;
  }

  duplicate(id: string): DeckDef {
    const src = this.get(id);
    if (!src) throw new Error(t('decks.gone'));
    const deck = this.create(this.freeName(t('decks.copyName', { name: src.name })));
    deck.cards = { ...src.cards };
    deck.cover = [...(src.cover ?? [])];
    deck.picks = Object.fromEntries(Object.entries(src.picks ?? {}).map(([k, v]) => [k, [...v]]));
    if (src.color) deck.color = src.color;
    if (src.dice) deck.dice = src.dice;
    if (src.sleeve) deck.sleeve = src.sleeve;
    if (src.diceLook) deck.diceLook = src.diceLook;
    this.changed();
    return deck;
  }

  rename(id: string, name: string) {
    const d = this.get(id);
    const clean = name.trim().slice(0, 32);
    if (!d || !clean || clean === d.name) return;
    d.name = clean;
    d.updated = Date.now();
    this.changed();
  }

  remove(id: string) {
    this.list = this.list.filter((d) => d.id !== id);
    this.changed();
  }

  setCards(id: string, cards: Record<string, number>) {
    const d = this.get(id);
    if (!d) return;
    d.cards = Object.fromEntries(Object.entries(cards).filter(([, n]) => n > 0));
    d.updated = Date.now();
    this.changed();
  }

  /** The cards on the deck's box, in order (up to COVER_CARDS). */
  setCover(id: string, cover: string[]) {
    const d = this.get(id);
    if (!d) return;
    d.cover = cover.slice(0, COVER_CARDS);
    d.updated = Date.now();
    this.changed();
  }

  /** The deck box's colour, or undefined for the game's default. */
  setColor(id: string, color: string | undefined) {
    const d = this.get(id);
    if (!d) return;
    if (color) d.color = color;
    else delete d.color;
    d.updated = Date.now();
    this.changed();
  }

  /** The colour of the deck's dice, or undefined for the game's default. */
  setDice(id: string, color: string | undefined) {
    const d = this.get(id);
    if (!d) return;
    if (color) d.dice = color;
    else delete d.dice;
    d.updated = Date.now();
    this.changed();
  }

  /** The deck's card sleeve or dice look (an item id the player owns, ItemDef.sleeve / .dice), or undefined for none. */
  setLook(id: string, which: 'sleeve' | 'diceLook', item: string | undefined) {
    const d = this.get(id);
    if (!d) return;
    if (item) d[which] = item;
    else delete d[which];
    d.updated = Date.now();
    this.changed();
  }

  /** The player's picks for one of the game's deck choices (DeckRules.choices). */
  setPicks(id: string, choice: string, values: string[]) {
    const d = this.get(id);
    if (!d) return;
    d.picks = { ...(d.picks ?? {}), [choice]: [...values] };
    d.updated = Date.now();
    this.changed();
  }

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /** Writes any pending change now. */
  flush() {
    if (!this.timer) return;
    clearTimeout(this.timer);
    this.timer = null;
    void this.save();
  }

  private changed() {
    this.emit();
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.save();
    }, SAVE_DELAY);
  }

  private async save() {
    try {
      await this.store.write(this.list);
      if (this.status === 'error') {
        this.status = 'ready';
        this.error = null;
        this.emit();
      }
    } catch (e) {
      this.status = 'error';
      this.error = t('decks.saveFailed', { error: e instanceof Error ? e.message : String(e) });
      this.emit();
    }
  }

  private freeName(base: string): string {
    const names = new Set(this.list.map((d) => d.name));
    if (!names.has(base) && base !== t('decks.defaultName')) return base;
    for (let i = 1; ; i++) if (!names.has(`${base} ${i}`)) return `${base} ${i}`;
  }

  private emit() {
    for (const l of this.listeners) l();
  }
}

function newId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

/** The deck store for the backend's mode: Dev mode and guests on this device, signed-in players on PlayFab. */
export function createDeckStore(backend: Backend): DeckStore {
  if (backend.mode === 'playfab') return new DeckStore(new PlayFabPersistence());
  return new DeckStore(new LocalPersistence(storageKey(backend.mode === 'dev' ? 'decks:dev' : 'decks:guest')));
}
