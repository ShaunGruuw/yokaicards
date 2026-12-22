import { DEV_TOGGLE_AVAILABLE } from '../services/mode';
import { CARDS, getCard } from '../data/catalog';
import { RARITIES } from '../data/rarities';
import type { CardDef } from '../data/types';
import { getCardSilhouette, getCardThumb } from '../cards/faceRenderer';
import type { AppContext } from '../context';
import { navigate, type Screen } from '../router';
import { backButton, muteButton, themeToggle } from '../ui/widgets';
import { haptic, sfx } from '../audio/sfx';
import { CardInspector } from './inspect';
import { GalleryFilters } from '../ui/galleryFilters';
import { markBadge } from '../ui/markButton';
import { progressPanel } from '../ui/progress';
import { cantUpgrade, displayCard, levelOf, upgradeCost } from '../data/levels';
import { game } from '@game';
import { html, t } from '../text';

const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Tile {
  card: CardDef;
  el: HTMLButtonElement;
  img: HTMLImageElement;
  owned: boolean;
  /** Load the tile's current image (thumbnail or silhouette). */
  load(): void;
  /** Switch a silhouette to the owned card. */
  reveal(count: number): void;
  /** Show the current favourite or wishlist mark. */
  mark(): void;
}

/**
 * The player's collection: every card in set order. Owned cards show their face and count,
 * the rest are silhouettes. Click an owned card to inspect it in 3D, a silhouette to put it on the wishlist.
 *
 * After an opening, the new cards fly in one by one and drop into their slots.
 * #/gallery?all reveals every card (for checking art framing during development).
 */
export class GalleryScreen implements Screen {
  private el: HTMLElement | null = null;
  private observer: IntersectionObserver | null = null;
  private inspector: CardInspector;
  private token = 0;
  private skipPlacing: (() => void) | null = null;
  /** The press in progress began while new cards were being placed: it skips that, and must not mark a card too. */
  private skipPress = false;
  private cleanups: (() => void)[] = [];

  constructor(private ctx: AppContext) {
    this.inspector = new CardInspector(ctx);
  }

  private lastParams = new URLSearchParams();

  mount(params: URLSearchParams) {
    this.lastParams = params;
    const token = ++this.token;
    const backend = this.ctx.backend;
    // Opened straight to the gallery while PlayFab is still loading: build it once the cards arrive.
    if (backend.status === 'loading') {
      const off = backend.onChange(() => {
        if (backend.status === 'loading') return;
        off();
        if (token === this.token) {
          this.unmount();
          this.mount(params);
        }
      });
      this.cleanups.push(off);
    }
    const owned = backend.state.owned;
    // Reveal all: admins only (a dev tool).
    const revealAll = DEV_TOGGLE_AVAILABLE && params.has('all');
    const incoming = new Set(this.ctx.pendingNewCards ?? []);
    this.ctx.pendingNewCards = null;
    let shownCount = Object.keys(owned).length - incoming.size;

    const el = document.createElement('div');
    el.className = 'screen gallery-screen';
    el.innerHTML = `
      <div class="gallery-head">
        <header class="topbar">
          <h1 class="screen-title">${html('gallery.title')}</h1>
          <span class="pill gallery-count"></span>
          <span class="topbar-spacer"></span>
        </header>
      </div>
      <div class="gallery-grid" role="list"></div>
    `;
    const top = el.querySelector('.topbar')!;
    const counter = el.querySelector<HTMLElement>('.gallery-count')!;
    const setCounter = () => (counter.textContent = `${shownCount} / ${CARDS.length}`);
    setCounter();
    top.prepend(backButton(t('nav.home'), () => navigate('/')));
    if (DEV_TOGGLE_AVAILABLE) {
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'btn small';
      toggle.textContent = revealAll ? t('gallery.hideUnowned') : t('gallery.revealAll');
      toggle.addEventListener('click', () => navigate(revealAll ? '/gallery' : '/gallery?all'));
      top.append(toggle);
    }
    top.append(themeToggle(), muteButton());

    const grid = el.querySelector<HTMLElement>('.gallery-grid')!;
    const tiles = new Map<string, Tile>();
    const pendingLoads = new Map<Element, Tile>();
    this.observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          pendingLoads.get(e.target)?.load();
          pendingLoads.delete(e.target);
          this.observer?.unobserve(e.target);
        }
      },
      { root: el, rootMargin: '300px' },
    );

    for (const card of [...CARDS].sort((a, b) => a.number - b.number)) {
      const count = owned[card.id] ?? 0;
      // Cards arriving from the last opening start as silhouettes and get placed by the animation.
      const startOwned = (count > 0 && !incoming.has(card.id)) || revealAll;
      const tile = this.createTile(card, count, startOwned);
      tiles.set(card.id, tile);
      grid.append(tile.el);
      pendingLoads.set(tile.el, tile);
      this.observer.observe(tile.el);
    }

    const filters = new GalleryFilters(grid, [...tiles.values()], owned, this.ctx.marks);
    const marks = this.ctx.marks;
    this.skipPress = false;
    el.addEventListener('pointerdown', () => (this.skipPress = !!this.skipPlacing), { capture: true });
    // The marks update in place. The filter waits for its next change, so a card unmarked by mistake doesn't vanish.
    this.cleanups.push(marks.onChange(() => tiles.forEach((tile) => tile.mark())));
    if (!marks.ready) void marks.load().then(() => token === this.token && filters.apply());
    el.querySelector('.gallery-head')!.append(filters.el);

    // Collection progress and milestone rewards, above the grid.
    const progress = progressPanel(backend);
    grid.before(progress.el);
    this.cleanups.push(progress.dispose);

    this.ctx.root.append(el);
    this.el = el;

    if (incoming.size && !revealAll) {
      // Show every slot, in order, while the new cards are placed; the player's filters come back after.
      filters.setEnabled(false);
      const cards = [...incoming].map(getCard).sort((a, b) => a.number - b.number);
      void this.placeNewCards(token, el, cards, tiles, owned, () => {
        shownCount++;
        setCounter();
      }).then(() => {
        if (token === this.token) filters.setEnabled(true);
      });
    } else {
      filters.apply();
    }
  }

  /** Under the card in the viewer: its level, copies, and Upgrade when there are enough duplicates. */
  private upgradePanel(card: CardDef): HTMLElement {
    const backend = this.ctx.backend;
    const state = backend.state;
    const level = levelOf(state, card.id);
    const cost = upgradeCost(level);
    const reason = cantUpgrade(state, card.id);
    const box = document.createElement('div');
    box.className = 'upgrade-panel';
    const info = document.createElement('p');
    const copies = state.owned[card.id] ?? 0;
    info.textContent = [game.upgrades ? t('gallery.levelOf', { level, max: game.upgrades.maxLevel }) : t('gallery.level', { level }), t('gallery.copiesN', { n: copies }), cost === null ? t('gallery.topLevel') : t('gallery.nextCost', { n: cost })].join(' · ');
    box.append(info);
    if (cost !== null) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn buy';
      btn.textContent = reason ? reason : t('gallery.upgrade', { n: level + 1 });
      btn.disabled = !!reason || !backend.upgradeCard;
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          await backend.upgradeCard!(card.id);
          sfx.cue('upgrade', () => sfx.chime());
          this.ctx.sparkles.burst();
          this.inspector.close();
          // Rebuild the gallery so every count, level and face is current.
          this.unmount();
          this.mount(this.lastParams);
        } catch (e) {
          btn.textContent = e instanceof Error ? e.message : String(e);
        }
      });
      box.append(btn);
    }
    return box;
  }

  private createTile(card: CardDef, count: number, owned: boolean): Tile {
    const el = document.createElement('button');
    el.type = 'button';
    el.setAttribute('role', 'listitem');
    el.innerHTML = `<div class="g-img"><img alt="" /></div><div class="g-name"></div>`;
    const img = el.querySelector('img')!;
    const name = el.querySelector<HTMLElement>('.g-name')!;
    let loaded: 'none' | 'thumb' | 'silhouette' = 'none';

    const tile: Tile = {
      card,
      el,
      img,
      owned,
      load: () => {
        const want = tile.owned ? 'thumb' : 'silhouette';
        if (loaded === want) return;
        loaded = want;
        const p = want === 'thumb' ? getCardThumb(displayCard(card, levelOf(this.ctx.backend.state, card.id))) : getCardSilhouette(card);
        void p
          .then((url) => {
            // Ignore a late silhouette if the card was revealed meanwhile.
            if (loaded === want) img.src = url;
          })
          .catch(() => el.classList.add('failed'));
      },
      reveal: (n: number) => {
        tile.owned = true;
        render(n);
        tile.load();
      },
      mark: () => {
        const kind = tile.owned ? 'favourites' : 'wishlist';
        const on = this.ctx.marks.has(kind, card.id);
        const look = `${kind} ${on}`;
        if (el.dataset.mark === look) return; // every tile is asked on each change
        el.dataset.mark = look;
        el.querySelector('.mark-badge')?.remove();
        // A silhouette always has its bookmark, faint until it's marked: tapping is how it's marked.
        if (on || !tile.owned) el.querySelector('.g-img')!.append(markBadge(kind, on));
        if (tile.owned) el.removeAttribute('aria-pressed');
        else el.setAttribute('aria-pressed', String(on));
      },
    };

    const render = (n: number) => {
      el.className = `g-card ${tile.owned ? 'owned' : 'locked'}`;
      el.querySelector('.g-count')?.remove();
      el.querySelector('.g-level')?.remove();
      if (tile.owned) {
        // Level, and a glow when there are enough duplicates for the next upgrade.
        const state = this.ctx.backend.state;
        const level = levelOf(state, card.id);
        if (game.upgrades && (level > 1 || !cantUpgrade(state, card.id))) {
          const lv = document.createElement('span');
          lv.className = `g-level${cantUpgrade(state, card.id) ? '' : ' ready'}`;
          lv.textContent = t('gallery.level', { level }) + (cantUpgrade(state, card.id) ? '' : ' ↑');
          el.querySelector('.g-img')!.append(lv);
        }
        name.textContent = card.name;
        el.setAttribute('aria-label', `${card.name}, ${RARITIES[card.rarity].label}${n > 1 ? t('gallery.ariaCopies', { n }) : ''}`);
        if (n > 1) {
          const badge = document.createElement('span');
          badge.className = 'g-count';
          badge.textContent = `×${n}`;
          el.querySelector('.g-img')!.append(badge);
        }
      } else {
        name.textContent = `#${card.number}`;
        el.setAttribute('aria-label', t('gallery.ariaMissing', { n: card.number }) + t('marks.ariaWish'));
      }
      tile.mark();
    };
    el.addEventListener('click', () => {
      if (!tile.owned) {
        if (this.skipPress || !this.ctx.marks.ready) return;
        haptic(8);
        this.ctx.marks.toggle('wishlist', card.id);
        return;
      }
      const level = levelOf(this.ctx.backend.state, card.id);
      void this.inspector.open(displayCard(card, level), game.upgrades ? this.upgradePanel(card) : undefined);
    });
    render(count);
    return tile;
  }

  /** New cards fly in from the centre of the screen, one by one, into their slots. */
  private async placeNewCards(
    token: number,
    screen: HTMLElement,
    cards: CardDef[],
    tiles: Map<string, Tile>,
    owned: Record<string, number>,
    onPlaced: () => void,
  ) {
    const alive = () => token === this.token;
    let skipped = false;
    const flyers = new Set<HTMLElement>();
    const placed = new Set<string>();

    const footer = document.createElement('div');
    footer.className = 'gallery-footer';
    footer.innerHTML = `<span class="pill">${html('gallery.newPill', { n: cards.length })}</span><button type="button" class="btn">${html('gallery.skip')}</button>`;
    const footerBtn = footer.querySelector('button')!;
    screen.append(footer);

    const land = (card: CardDef) => {
      if (placed.has(card.id) || !alive()) return;
      placed.add(card.id);
      const tile = tiles.get(card.id)!;
      tile.reveal(owned[card.id] ?? 1);
      tile.el.classList.add('just-added');
      if (!skipped && !REDUCED_MOTION) {
        tile.el.querySelector('.g-img')!.animate(
          [{ transform: 'scale(1.06)', filter: 'brightness(1.5)' }, { transform: 'scale(1)', filter: 'brightness(1)' }],
          { duration: 360, easing: 'ease-out' },
        );
        sfx.place();
      }
      onPlaced();
    };

    const skip = () => {
      if (skipped) return;
      skipped = true;
      for (const f of flyers) f.remove();
      flyers.clear();
      for (const c of cards) land(c);
    };
    this.skipPlacing = skip;
    footerBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      skip();
    });
    screen.addEventListener('pointerdown', skip, { once: true });

    // One card at a time: it lands, you get a moment to see it in its slot, then the next one.
    // The pause shortens for big hauls (Open 10) so it doesn't drag on; Skip finishes instantly.
    const pause = cards.length <= 10 ? 1000 : Math.max(400, 10000 / cards.length);
    await wait(250);
    for (const card of cards) {
      if (skipped || !alive()) break;
      const tile = tiles.get(card.id)!;
      await this.scrollIntoView(screen, tile.el);
      if (skipped || !alive()) break;
      const thumb = await getCardThumb(card).catch(() => null);
      if (skipped || !alive()) break;
      if (!REDUCED_MOTION && thumb) await this.fly(tile, thumb, flyers);
      land(card);
      await wait(REDUCED_MOTION ? 150 : pause);
    }
    if (!alive()) return;
    skip();
    this.skipPlacing = null;
    screen.removeEventListener('pointerdown', skip);

    // Done: offer the way home.
    footer.querySelector('.pill')!.textContent = `${cards.length} added`;
    footerBtn.textContent = t('gallery.continue');
    footerBtn.classList.add('primary');
    footerBtn.onclick = () => navigate('/');
    footerBtn.focus({ preventScroll: true });
  }

  /**
   * Card image pops in at the centre of the screen, holds for a beat, then glides into its tile.
   * The tile's position is re-read every frame, so the card lands exactly on it even while the
   * gallery is scrolling toward the next card.
   */
  private fly(tile: Tile, url: string, flyers: Set<HTMLElement>): Promise<void> {
    const slot = tile.el.querySelector('.g-img')!;
    const size = slot.getBoundingClientRect();
    const flyer = document.createElement('img');
    flyer.className = 'flyer';
    flyer.src = url;
    flyer.alt = '';
    // Laid out at the tile's size at the top-left corner; everything else is transform.
    Object.assign(flyer.style, { left: '0px', top: '0px', width: `${size.width}px`, height: `${size.height}px` });
    this.ctx.root.append(flyer);
    flyers.add(flyer);

    const APPEAR = 260, HOLD = 140, GLIDE = 520;
    const total = APPEAR + HOLD + GLIDE;
    const big = Math.min((window.innerWidth * 0.5) / size.width, (window.innerHeight * 0.45) / size.height);
    const easeOutBack = (t: number) => 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2);
    const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

    return new Promise((resolve) => {
      const start = performance.now();
      const step = (now: number) => {
        if (!flyer.isConnected) return resolve(); // skipped
        const t = now - start;
        const r = slot.getBoundingClientRect();
        const cx = window.innerWidth / 2, cy = window.innerHeight / 2;
        let x = cx, y = cy, s = big, rot = -3, opacity = 1;
        if (t < APPEAR) {
          const p = easeOutBack(t / APPEAR);
          s = big * lerp(0.55, 1, p);
          rot = lerp(-9, -3, p);
          opacity = Math.min(1, (t / APPEAR) * 1.6);
        } else if (t >= APPEAR + HOLD) {
          const p = easeInOutCubic(Math.min(1, (t - APPEAR - HOLD) / GLIDE));
          x = lerp(cx, r.left + r.width / 2, p);
          y = lerp(cy, r.top + r.height / 2, p);
          s = lerp(big, r.width / size.width, p);
          rot = lerp(-3, 0, p);
        }
        flyer.style.opacity = String(opacity);
        flyer.style.transform = `translate(${x - size.width / 2}px, ${y - size.height / 2}px) scale(${s}) rotate(${rot}deg)`;
        if (t < total) {
          requestAnimationFrame(step);
        } else {
          flyer.remove();
          flyers.delete(flyer);
          resolve();
        }
      };
      requestAnimationFrame(step);
    });
  }

  /** Scrolls the gallery so `el` is fully visible (below the sticky header), and waits for it to settle. */
  private async scrollIntoView(screen: HTMLElement, el: HTMLElement) {
    const header = screen.querySelector('.gallery-head')!.getBoundingClientRect().height;
    const s = screen.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const footer = 72;
    if (r.top >= s.top + header && r.bottom <= s.bottom - footer) return;
    const top = screen.scrollTop + (r.top - s.top) - (s.height - r.height) / 2;
    screen.scrollTo({ top, behavior: REDUCED_MOTION ? 'auto' : 'smooth' });
    // Wait until scrolling stops (or give up after ~700ms).
    let last = -1;
    for (let i = 0; i < 42; i++) {
      await new Promise(requestAnimationFrame);
      if (Math.abs(screen.scrollTop - last) < 0.5) break;
      last = screen.scrollTop;
    }
  }

  unmount() {
    this.token++;
    for (const c of this.cleanups) c();
    this.cleanups = [];
    this.skipPlacing?.();
    this.skipPlacing = null;
    document.querySelectorAll('.flyer').forEach((f) => f.remove());
    this.inspector.close();
    this.observer?.disconnect();
    this.observer = null;
    this.el?.remove();
    this.el = null;
  }
}
