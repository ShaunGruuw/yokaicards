/**
 * The cards the player marked: favourites (cards they own) and the wishlist (cards they're missing).
 * Kept where the decks are (services/decks.ts): on this device for Dev mode and guests, in the
 * PlayFab player data (keys "favourites" and "wishlist", written by the client) when signed in.
 */
import { playfab } from './playfab/client';
import { storageKey } from './storage';
import type { Backend } from './Backend';

export type MarkKind = 'favourites' | 'wishlist';
const KINDS: MarkKind[] = ['favourites', 'wishlist'];

type Saved = Partial<Record<MarkKind, string>>;

interface Persistence {
  read(): Promise<Saved>;
  write(data: Record<MarkKind, string>): Promise<void>;
}

const localPersistence = (key: string): Persistence => ({
  read: async () => JSON.parse(localStorage.getItem(key) ?? '{}') as Saved,
  write: async (data) => localStorage.setItem(key, JSON.stringify(data)),
});

/** One key each: PlayFab limits the size of a value, not of the whole save. */
const playfabPersistence: Persistence = {
  async read() {
    const r = await playfab.call<{ Data?: Record<string, { Value: string }> }>('Client/GetUserData', { Keys: KINDS });
    return Object.fromEntries(KINDS.map((k) => [k, r.Data?.[k]?.Value]));
  },
  async write(data) {
    await playfab.call('Client/UpdateUserData', { Data: data, Permission: 'Private' });
  },
};

const parseIds = (raw: string | undefined): string[] => {
  const ids: unknown = raw ? JSON.parse(raw) : [];
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
};

const SAVE_DELAY = 600;

export class MarkStore {
  /** False until the saved marks are here: nothing can be marked before, so a failed load never overwrites them. */
  ready = false;
  private marks: Record<MarkKind, Set<string>> = { favourites: new Set(), wishlist: new Set() };
  private loading: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<() => void>();

  constructor(
    private store: Persistence,
    private backend: Backend,
  ) {
    // Don't lose the last mark when the tab closes.
    window.addEventListener('pagehide', () => this.flush());
  }

  /** Reads the saved marks once; call it again to retry after a failure. */
  load(): Promise<void> {
    this.loading ??= this.store
      .read()
      .then((saved) => {
        for (const kind of KINDS) this.marks[kind] = new Set(parseIds(saved[kind]));
        this.ready = true;
        this.emit();
      })
      .catch((e) => {
        console.warn('Loading favourites and the wishlist failed', e);
        this.loading = null;
      });
    return this.loading;
  }

  /** Marked. A wish stays marked after the card arrives, so the pack opening can say it was wished for. */
  has(kind: MarkKind, cardId: string): boolean {
    return this.marks[kind].has(cardId);
  }

  toggle(kind: MarkKind, cardId: string) {
    if (!this.ready) return;
    const set = this.marks[kind];
    if (!set.delete(cardId)) set.add(cardId);
    // Wishes that came true have been shown by now.
    for (const id of this.marks.wishlist) if (this.backend.state.owned[id]) this.marks.wishlist.delete(id);
    this.emit();
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), SAVE_DELAY);
  }

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => void this.listeners.delete(cb);
  }

  /** Writes any pending change now. */
  private flush() {
    if (!this.timer) return;
    clearTimeout(this.timer);
    this.timer = null;
    const data = { favourites: JSON.stringify([...this.marks.favourites]), wishlist: JSON.stringify([...this.marks.wishlist]) };
    // Every write holds every mark, so the next change saves this one too.
    this.store.write(data).catch((e) => console.warn('Saving favourites and the wishlist failed', e));
  }

  private emit() {
    for (const l of [...this.listeners]) l();
  }
}

export function createMarkStore(backend: Backend): MarkStore {
  return new MarkStore(backend.mode === 'playfab' ? playfabPersistence : localPersistence(storageKey(`marks:${backend.mode}`)), backend);
}
