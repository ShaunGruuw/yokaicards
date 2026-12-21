/**
 * The player's profile picture: one of the game's portraits (GameDef.portraits), of a card they own.
 * Kept where the decks are (services/decks.ts): on this device for Dev mode and guests, in the
 * PlayFab player data (key "profile", written by the client) when signed in.
 */
import { game } from '@game';
import { playfab } from './playfab/client';
import { storageKey } from './storage';
import type { Backend } from './Backend';

export interface Portrait {
  /** The card it shows; owning it unlocks the picture. */
  card: string;
  /** A square picture under public/<game>/. */
  image: string;
}

interface Persistence {
  read(): Promise<string | null>;
  write(value: string): Promise<void>;
}

const localPersistence = (key: string): Persistence => ({
  read: async () => localStorage.getItem(key),
  write: async (value) => localStorage.setItem(key, value),
});

const playfabPersistence: Persistence = {
  async read() {
    const r = await playfab.call<{ Data?: Record<string, { Value: string }> }>('Client/GetUserData', { Keys: ['profile'] });
    return r.Data?.profile?.Value ?? null;
  },
  async write(value) {
    await playfab.call('Client/UpdateUserData', { Data: { profile: value }, Permission: 'Private' });
  },
};

export class ProfileStore {
  /** Card id of the chosen portrait; null: the game's own picture. */
  private chosen: string | null = null;
  /** The player chose before the saved choice arrived: theirs wins. */
  private touched = false;
  private listeners = new Set<() => void>();

  constructor(
    private store: Persistence,
    private backend: Backend,
  ) {}

  async load(): Promise<void> {
    try {
      const raw = await this.store.read();
      const picture: unknown = raw ? (JSON.parse(raw) as { picture?: unknown } | null)?.picture : null;
      if (this.touched || typeof picture !== 'string') return;
      this.chosen = picture;
      this.emit();
    } catch {
      // Not worth an error message: the game's own picture shows instead.
    }
  }

  /** Portraits of the cards the player owns, in the game's order. */
  get unlocked(): Portrait[] {
    return (game.portraits ?? []).filter((p) => (this.backend.state.owned[p.card] ?? 0) > 0);
  }

  /** The player's portrait; null: the game's own picture (nothing chosen, or the card is gone, e.g. after a save wipe). */
  get portrait(): Portrait | null {
    return this.unlocked.find((p) => p.card === this.chosen) ?? null;
  }

  /** Shows the choice straight away. Rejects, and goes back to the old picture, if it can't be saved. */
  async choose(card: string | null): Promise<void> {
    const before = this.chosen;
    this.touched = true;
    this.chosen = card;
    this.emit();
    try {
      await this.store.write(JSON.stringify({ picture: card }));
    } catch (e) {
      if (this.chosen === card) {
        this.chosen = before;
        this.emit();
      }
      throw e;
    }
  }

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => void this.listeners.delete(cb);
  }

  private emit() {
    for (const l of [...this.listeners]) l();
  }
}

export function createProfileStore(backend: Backend): ProfileStore {
  return new ProfileStore(backend.mode === 'playfab' ? playfabPersistence : localPersistence(storageKey(`profile:${backend.mode}`)), backend);
}
