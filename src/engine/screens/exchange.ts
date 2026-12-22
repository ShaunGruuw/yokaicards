import { getCardThumb } from '../cards/faceRenderer';
import { getPack, PACKS } from '../data/catalog';
import { RARITIES } from '../data/rarities';
import type { CardDef, PackDef, RarityId } from '../data/types';
import type { AppContext } from '../context';
import { sfx } from '../audio/sfx';
import { navigate, type Screen } from '../router';
import { game } from '@game';
import { packPoints, pointsKey } from '../data/economy';
import { exchangeCards, exchangeCost } from '../services/Backend';
import { markBadge, markButton } from '../ui/markButton';
import { pointsIcon, pointsText } from '../ui/wallet';
import { openModal } from '../ui/modal';
import { backButton, muteButton, themeToggle } from '../ui/widgets';
import { html, t as tx } from '../text';

/**
 * Point Exchange (#/exchange?pack=…): every card the pack's points buy (the whole set's, when its packs
 * share a points currency), rarest first,
 * with its pts cost and a "Can exchange" tag when affordable. Tap a card for a larger view, how many
 * you own, and Exchange.
 */
export class ExchangeScreen implements Screen {
  private el: HTMLElement | null = null;
  private cleanups: (() => void)[] = [];

  constructor(private ctx: AppContext) {}

  mount(params: URLSearchParams) {
    const backend = this.ctx.backend;
    const id = params.get('pack');
    const pack: PackDef = PACKS.find((p) => p.id === id) ?? getPack(PACKS[0].id);

    const el = document.createElement('div');
    el.className = 'screen exchange';
    el.innerHTML = `
      <header class="topbar"><span class="topbar-spacer"></span></header>
      <div class="exchange-hero">
        <h2 class="screen-title">${html('exchange.title')}</h2>
        <p class="exchange-pack"></p>
        <span class="pill exchange-balance"></span>
        <label class="exchange-toggle"><input type="checkbox" /> <span>${html('exchange.missingOnly')}</span></label>
      </div>
      <div class="exchange-tiers"></div>
    `;
    const topbar = el.querySelector('.topbar')!;
    topbar.prepend(backButton(tx('exchange.packs'), () => navigate(`/packs?pack=${pack.id}`)));
    topbar.append(themeToggle(), muteButton());
    el.querySelector('.exchange-pack')!.textContent = packPoints(pack) ? game.setNames[pack.setId] ?? pack.name : pack.name;
    const balance = el.querySelector<HTMLElement>('.exchange-balance')!;
    const balanceN = document.createElement('strong');
    balance.append(pointsIcon(pack), balanceN);
    const missingBox = el.querySelector<HTMLInputElement>('.exchange-toggle input')!;
    this.ctx.root.append(el);
    this.el = el;

    // Thumbnails load as they scroll into view.
    const cardsById = new Map<string, CardDef>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const img = e.target as HTMLImageElement;
          const card = cardsById.get(img.dataset.card!);
          if (card) void getCardThumb(card).then((url) => (img.src = url)).catch(() => {});
          observer.unobserve(img);
        }
      },
      { root: el, rootMargin: '300px' },
    );
    this.cleanups.push(() => observer.disconnect());

    interface Tile {
      el: HTMLButtonElement;
      can: HTMLElement;
      price: HTMLElement;
      wish: HTMLElement;
      card: CardDef;
      cost: number;
    }
    const tiles: Tile[] = [];
    const sections: { el: HTMLElement; tiles: Tile[] }[] = [];
    const byRarity = new Map<RarityId, CardDef[]>();
    for (const c of exchangeCards(pack)) {
      cardsById.set(c.id, c);
      byRarity.set(c.rarity, [...(byRarity.get(c.rarity) ?? []), c]);
    }
    const tiers = el.querySelector('.exchange-tiers')!;
    for (const [rarity, list] of byRarity) {
      const section = document.createElement('section');
      section.className = 'exchange-tier';
      const h = document.createElement('h3');
      h.style.setProperty('--tier', RARITIES[rarity].color);
      h.textContent = RARITIES[rarity].label;
      const grid = document.createElement('div');
      grid.className = 'exchange-grid';
      const sectionTiles: Tile[] = [];
      for (const card of list) {
        const cost = exchangeCost(rarity)!;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'exchange-card';
        const img = document.createElement('img');
        img.alt = '';
        img.dataset.card = card.id;
        observer.observe(img);
        const can = document.createElement('span');
        can.className = 'exchange-can';
        can.textContent = tx('exchange.can');
        const name = document.createElement('span');
        name.className = 'exchange-name';
        name.textContent = card.name;
        const price = document.createElement('span');
        price.className = 'exchange-price';
        price.append(pointsIcon(pack, 'small'), String(cost));
        const wish = markBadge('wishlist');
        b.append(can, wish, img, name, price);
        b.addEventListener('click', () => this.openCard(pack, card, cost, img));
        grid.append(b);
        const tile = { el: b, can, price, wish, card, cost };
        tiles.push(tile);
        sectionTiles.push(tile);
      }
      section.append(h, grid);
      tiers.append(section);
      sections.push({ el: section, tiles: sectionTiles });
    }

    const render = () => {
      const ready = backend.status === 'ready';
      const pts = backend.state.tokens[pointsKey(pack)] ?? 0;
      balanceN.textContent = ready ? pointsText(pack, pts) : '…';
      for (const t of tiles) {
        const owned = backend.state.owned[t.card.id] ?? 0;
        const afford = ready && pts >= t.cost;
        const wished = !owned && this.ctx.marks.has('wishlist', t.card.id);
        t.can.hidden = !afford;
        t.wish.hidden = !wished;
        t.price.classList.toggle('short', !afford);
        t.el.classList.toggle('missing', !owned);
        t.el.hidden = missingBox.checked && owned > 0;
        t.el.setAttribute('aria-label', tx('exchange.aria', { name: t.card.name, rarity: RARITIES[t.card.rarity].label, cost: pointsText(pack, t.cost) }) + (owned ? tx('exchange.ariaOwned', { n: owned }) : tx('exchange.ariaMissing')) + (wished ? tx('marks.ariaWished') : ''));
      }
      for (const s of sections) s.el.hidden = s.tiles.every((t) => t.el.hidden);
    };
    missingBox.addEventListener('change', render);
    this.cleanups.push(backend.onChange(render), this.ctx.marks.onChange(render));
    void this.ctx.marks.load(); // again, if it failed before
    render();
  }

  /** Larger view of one card: how many you own (or the wishlist button), its cost, and Exchange. */
  private openCard(pack: PackDef, card: CardDef, cost: number, thumb: HTMLImageElement) {
    const backend = this.ctx.backend;
    sfx.unlock();
    const cleanups: (() => void)[] = [];
    const { body } = openModal(card.name, { className: 'exchange-detail', onClose: () => cleanups.forEach((c) => c()) });
    const img = document.createElement('img');
    img.className = 'exchange-detail-card';
    img.alt = card.name;
    if (thumb.src) img.src = thumb.src;
    void getCardThumb(card).then((url) => (img.src = url)).catch(() => {});
    const owned = document.createElement('p');
    owned.className = 'pill exchange-owned-pill';
    const result = document.createElement('p');
    result.className = 'exchange-result';
    result.setAttribute('aria-live', 'polite');
    const foot = document.createElement('div');
    foot.className = 'exchange-detail-foot';
    const price = document.createElement('span');
    price.className = 'exchange-detail-price';
    price.append(pointsIcon(pack), pointsText(pack, cost));
    const go = document.createElement('button');
    go.type = 'button';
    go.className = 'btn primary exchange-go';
    go.textContent = tx('exchange.go');
    foot.append(price, go);
    const wish = markButton(this.ctx.marks, 'wishlist', card.id, 'exchange-wish');
    cleanups.push(wish.dispose);
    body.append(img, owned, wish.el, result, foot);

    let busy = false;
    const render = () => {
      const n = backend.state.owned[card.id] ?? 0;
      wish.el.hidden = n > 0;
      owned.textContent = n ? tx('exchange.owned', { n }) : tx('exchange.notOwned');
      const pts = backend.state.tokens[pointsKey(pack)] ?? 0;
      go.disabled = busy || backend.status !== 'ready' || pts < cost;
      go.title = pts < cost ? tx('exchange.youHave', { amount: pointsText(pack, pts) }) : '';
    };
    go.addEventListener('click', async () => {
      if (busy) return;
      busy = true;
      render();
      try {
        const r = await backend.buyCard(pack.id, card.id);
        sfx.cue('buy', () => sfx.place());
        result.textContent = tx(r.isNew ? 'exchange.addedNew' : 'exchange.added', { name: card.name });
        img.animate([{ transform: 'scale(1.06)', filter: 'brightness(1.5)' }, { transform: 'none', filter: 'none' }], { duration: 450, easing: 'ease-out' });
      } catch (e) {
        result.textContent = e instanceof Error ? e.message : String(e);
      }
      busy = false;
      render();
    });
    cleanups.push(backend.onChange(render));
    render();
    go.focus({ preventScroll: true });
  }

  unmount() {
    for (const c of this.cleanups) c();
    this.cleanups = [];
    this.el?.remove();
    this.el = null;
  }
}
