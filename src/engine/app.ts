import { giftWaitingBar } from './ui/giftFlow';
import { startCelebrations } from './ui/celebrate';
import { Stage } from './scene/stage';
import { createSparkles } from './scene/sparkles';
import { PackAssets } from './pack/packMesh';
import { createBackTexture, updateFoil } from './cards/cardMesh';
import { assetUrl, ensureFonts, getCardBack, loadImageOrNull } from './cards/faceRenderer';
import { getCard, PACKS, setAdminCatalogVisible } from './data/catalog';
import { GUEST_KEY, LocalCollectionStore } from './services/CollectionStore';
import { LocalBackend } from './services/LocalBackend';
import { PlayFabBackend } from './services/playfab/PlayFabBackend';
import { ONLINE, playfab } from './services/playfab/client';
import { moveGuestProgress } from './services/playfab/guestMove';
import { game } from '@game';
import type { GameScreen } from './data/game';
import type { Screen } from './router';
import { devFreePacks, isAdmin, isDevMode, refreshAdminStatus } from './services/mode';
import type { Backend } from './services/Backend';
import { startRouter } from './router';
import { PACK_ID, type AppContext } from './context';
import { HubScreen } from './screens/hub';
import { PackScreen } from './screens/packs';
import { ExchangeScreen } from './screens/exchange';
import { PackListScreen } from './screens/packList';
import { PlayerScreen } from './screens/player';
import { InventoryScreen } from './screens/inventory';
import { ShopScreen } from './screens/shop';
import { PLAYER_LEVELS, SHOP } from './data/economy';
import { mountBottomNav } from './ui/nav';
import { autoFastScroll } from './ui/fastScroll';
import { startOnboarding } from './ui/onboarding';
import { OpeningScreen } from './screens/opening';
import { GalleryScreen } from './screens/gallery';
import { DecksScreen } from './screens/decks';
import { DeckBuilderScreen } from './screens/deckBuilder';
import { createDeckStore } from './services/decks';
import { createMarkStore } from './services/marks';
import { createProfileStore } from './services/profile';

export async function startApp(root: HTMLElement, opts: { reset: boolean }) {
  // Verify the PlayFab admin mark before choosing the backend or exposing admin packs.
  await refreshAdminStatus();
  setAdminCatalogVisible(isAdmin() && isDevMode());
  // Dev mode is local and unlimited. Otherwise signed in → PlayFab; not signed in → a guest saved here.
  let backend: Backend;
  // Admins use the local test collection by default; they can switch Dev mode off in Settings.
  if (isDevMode()) {
    const store = new LocalCollectionStore();
    if (opts.reset) store.clear();
    // Free packs on: unlimited. Off: real prices and the free-pack timer, still all local and fake.
    backend = new LocalBackend(store, Math.random, { unlimited: devFreePacks(), mode: 'dev' });
  } else if (ONLINE && playfab.loggedIn) {
    await moveGuestProgress();
    backend = new PlayFabBackend();
  } else {
    backend = new LocalBackend(new LocalCollectionStore(GUEST_KEY), Math.random, { unlimited: false });
  }
  // Start loading the player's wallet and cards now (PlayFab: one getCollection call).
  void backend.refresh();
  const decks = createDeckStore(backend);
  void decks.load();
  const profile = createProfileStore(backend);
  if (game.portraits) void profile.load();
  const marks = createMarkStore(backend);
  void marks.load();

  // One WebGL canvas for the whole app, behind the HTML screens.
  const stage = new Stage(root);
  const sparkles = createSparkles(stage.camera);
  stage.scene.add(sparkles.object);
  stage.onFrame((dt, t) => {
    sparkles.update(dt);
    updateFoil(t);
  });

  await ensureFonts();
  // Build every pack design's wrapper up front (a few small images each). One that doesn't load is left off its cover.
  const packAssets = new Map<string, PackAssets>();
  await Promise.all(
    PACKS.map(async (def) => {
      const coverArt = def.art.picture
        ? [null, await loadImageOrNull(assetUrl(def.art.picture)), null]
        : await Promise.all(def.art.cover.map((id) => loadImageOrNull(assetUrl(getCard(id).art))));
      packAssets.set(def.id, new PackAssets(def, coverArt, stage.maxAnisotropy));
    }),
  );

  const ctx: AppContext = {
    root,
    stage,
    backend,
    decks,
    profile,
    marks,
    packAssetsFor: (id) => packAssets.get(id) ?? packAssets.get(PACK_ID)!,
    cardBack: createBackTexture(await getCardBack(), stage.maxAnisotropy),
    anisotropy: stage.maxAnisotropy,
    sparkles,
    pendingNewCards: null,
  };

  // First-time player steps (games that have them), then the bottom bar, which follows them.
  startOnboarding(backend);
  mountBottomNav(root, backend);
  autoFastScroll(root);

  const routes: Record<string, Screen> = {
    '/': new HubScreen(ctx),
    '/packs': new PackScreen(ctx),
    '/exchange': new ExchangeScreen(ctx),
    '/pack-list': new PackListScreen(ctx),
    '/open': new OpeningScreen(ctx),
    '/gallery': new GalleryScreen(ctx),
    '/inventory': new InventoryScreen(ctx),
  };
  if (SHOP.length) routes['/shop'] = new ShopScreen(ctx);
  if (PLAYER_LEVELS) routes['/player'] = new PlayerScreen(ctx);
  if (game.features.decks) {
    routes['/decks'] = new DecksScreen(ctx);
    routes['/deck'] = new DeckBuilderScreen(ctx);
  }
  for (const def of game.screens ?? []) routes[def.route] = new LazyScreen(ctx, def);
  startRouter(routes, '/');
  giftWaitingBar(ctx.backend);
  // Collection rewards claim themselves once reached, and new emblems are announced.
  startCelebrations(ctx.backend);
  void game.started?.(ctx);
}

/** A game screen, loaded on its first visit. */
class LazyScreen implements Screen {
  private screen: Screen | null = null;
  private token = 0;

  constructor(
    private ctx: AppContext,
    private def: GameScreen,
  ) {}

  async mount(params: URLSearchParams) {
    const token = ++this.token;
    if (!this.screen) {
      const make = await this.def.load();
      if (token !== this.token) return;
      this.screen ??= make(this.ctx);
    }
    await this.screen.mount(params);
  }

  unmount() {
    this.token++;
    this.screen?.unmount();
  }
}
