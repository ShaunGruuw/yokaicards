import type * as THREE from 'three';
import type { Stage } from './scene/stage';
import type { PackAssets } from './pack/packMesh';
import type { Backend } from './services/Backend';
import type { DeckStore } from './services/decks';
import type { MarkStore } from './services/marks';
import type { ProfileStore } from './services/profile';
import { PACKS } from './data/catalog';

/** Long-lived things every screen shares. Created once in app.ts. */
export interface AppContext {
  root: HTMLElement;
  stage: Stage;
  /** The player's cards and wallet, and pack opening: local (Dev mode) or PlayFab. */
  backend: Backend;
  /** The player's saved decks (same place as the backend: this device or PlayFab). */
  decks: DeckStore;
  /** The player's profile picture (same place again). */
  profile: ProfileStore;
  /** The player's favourites and wishlist (same place again). */
  marks: MarkStore;
  /** Wrapper art + materials for a pack design (all designs are built at start-up). */
  packAssetsFor(packId: string): PackAssets;
  cardBack: THREE.Texture;
  anisotropy: number;
  sparkles: { burst(): void };
  /** Card ids that were new in the last opening; the gallery animates them into place, then clears this. */
  pendingNewCards: string[] | null;
}

/** The default pack: the first one in the game's packs.json. */
export const PACK_ID = PACKS[0].id;
