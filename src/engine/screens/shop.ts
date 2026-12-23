import { assetUrl, canvasToUrl, getSleeveBack, scaleCanvas } from '../cards/faceRenderer';
import { dieFacePicture } from '../scene/dice';
import type { AppContext } from '../context';
import { formatAmount, getCurrency, getItem, PAY_ORDER, PICK_ITEM, SHOP, type Reward, type ShopOffer, type ShopPrice } from '../data/economy';
import { PACKS } from '../data/catalog';
import type { CurrencyCode, PackDef } from '../data/types';
import { navigate, type Screen } from '../router';
import { sfx } from '../audio/sfx';
import { checkPrice } from '../services/Backend';
import { giftRewardText } from '../services/gifts';
import { shopLeft } from '../services/shop';
import { lang, t } from '../text';
import { openModal } from '../ui/modal';
import { openOdds } from '../ui/odds';
import { shrink } from './packList';
import { currencyIcon, walletBar } from '../ui/wallet';
import { backButton, muteButton, themeToggle } from '../ui/widgets';

/** The most bought in one go (the server's limit). */
const MAX_AT_ONCE = 999;

/**
 * The shop (#/shop, ?from=<route> for the back button): each offer with a button per way to pay and
 * how many are left this month. A button opens a sheet to pick how many and confirm.
 * Special packs (PackDef.shopOnly) come first: buying one goes straight to opening it, which is when it's paid for.
 */
export class ShopScreen implements Screen {
  private el: HTMLElement | null = null;
  private cleanups: (() => void)[] = [];

  constructor(private ctx: AppContext) {}

  mount(params: URLSearchParams) {
    const { backend } = this.ctx;
    const from = params.get('from');
    const back = from && from.startsWith('/') && from !== '/shop' ? from : '/';
    const el = document.createElement('div');
    el.className = 'screen inventory-screen shop-screen';
    el.innerHTML = `
      <header class="topbar"><span class="topbar-spacer"></span></header>
      <h2 class="screen-title"></h2>
      <ul class="shop-list"></ul>
      <p class="shop-resets"></p>
    `;
    const topbar = el.querySelector('.topbar')!;
    topbar.prepend(backButton(t('nav.home'), () => navigate(back)));
    topbar.append(themeToggle(), muteButton());
    const wallet = walletBar(backend);
    topbar.after(wallet.el);
    this.cleanups.push(wallet.dispose);
    el.querySelector('.screen-title')!.textContent = t('shop.title');
    const resets = el.querySelector<HTMLElement>('.shop-resets')!;
    resets.textContent = t('shop.resets');
    resets.hidden = !SHOP.some((o) => o.prices.some((p) => p.perMonth));

    for (const pack of PACKS.filter((p) => p.shopOnly)) el.querySelector('.shop-list')!.append(this.packRow(pack));
    const updates: (() => void)[] = [];
    for (const offer of SHOP) {
      // Nothing to use it on where the backend has no daily pick (signed in, for now).
      if (PICK_ITEM && offer.reward.items?.[PICK_ITEM.id] && !backend.dealPick) continue;
      const li = document.createElement('li');
      li.className = 'player-panel shop-offer';
      const name = document.createElement('h3');
      name.textContent = offerName(offer);
      const ways = document.createElement('div');
      ways.className = 'shop-ways';
      for (const price of offer.prices) {
        const way = document.createElement('div');
        way.className = 'shop-way';
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn shop-price';
        b.append(currencyIcon(price.currency), price.price.toLocaleString(lang()));
        b.setAttribute('aria-label', `${name.textContent}, ${formatAmount(price.currency, price.price)}`);
        b.addEventListener('click', () => {
          sfx.unlock();
          this.openBuy(offer, price);
        });
        const limit = document.createElement('small');
        way.append(b, limit);
        ways.append(way);
        updates.push(() => {
          const ready = backend.status === 'ready';
          const left = shopLeft(backend.state.shop, offer, price, Date.now(), backend.state.items);
          b.disabled = !ready || left < 1;
          let text = t('shop.left', { n: left, max: price.perMonth ?? 0 });
          if (!ready) text = '…';
          else if (offer.once) text = left < 1 ? t('shop.owned') : t('shop.once');
          else if (left === Infinity) text = t('shop.noLimit');
          else if (left < 1) text = t('shop.soldOut');
          if (limit.textContent !== text) limit.textContent = text;
        });
      }
      li.append(...offerIcon(offer), name, ways);
      el.querySelector('.shop-list')!.append(li);
    }
    const render = () => updates.forEach((u) => u());
    this.cleanups.push(backend.onChange(render));
    render();
    this.ctx.root.append(el);
    this.el = el;
  }

  unmount() {
    for (const c of this.cleanups) c();
    this.cleanups = [];
    this.el?.remove();
    this.el = null;
  }

  /** A special pack: its wrapper, its odds and a button per currency. */
  private packRow(pack: PackDef): HTMLElement {
    const li = document.createElement('li');
    li.className = 'player-panel shop-offer shop-pack';
    const name = document.createElement('h3');
    name.textContent = pack.name;
    const about = document.createElement('small');
    about.textContent = t('shop.packOf', { n: pack.slots.reduce((n, s) => n + s.count, 0) });
    name.append(about);
    const odds = document.createElement('button');
    odds.type = 'button';
    odds.className = 'btn small';
    odds.textContent = t('packs.odds');
    odds.addEventListener('click', () => openOdds(pack, null));
    const ways = document.createElement('div');
    ways.className = 'shop-ways';
    for (const code of PAY_ORDER) {
      const price = pack.prices[code];
      if (!price) continue;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn shop-price';
      b.append(currencyIcon(code), price.toLocaleString(lang()));
      b.setAttribute('aria-label', `${pack.name}, ${formatAmount(code, price)}`);
      b.addEventListener('click', () => {
        sfx.unlock();
        this.openBuyPack(pack, code, price);
      });
      const way = document.createElement('div');
      way.className = 'shop-way';
      way.append(b);
      ways.append(way);
    }
    li.append(this.packPicture(pack), name, odds, ways);
    return li;
  }

  private packPicture(pack: PackDef): HTMLElement {
    const img = document.createElement('img');
    img.className = 'shop-pack-art';
    img.src = shrink(this.ctx.packAssetsFor(pack.id).frontCanvas);
    img.alt = '';
    return img;
  }

  /** The price, what you have, and a button that goes to opening the pack. */
  private openBuyPack(pack: PackDef, code: CurrencyCode, price: number) {
    const { backend } = this.ctx;
    const total = document.createElement('p');
    total.className = 'buy-total';
    const totalN = document.createElement('strong');
    totalN.textContent = price.toLocaleString(lang());
    total.append(`${t('shop.total')} `, currencyIcon(code), totalN);
    const note = document.createElement('p');
    note.className = 'timer-note';
    note.setAttribute('aria-live', 'polite');
    const go = document.createElement('button');
    go.type = 'button';
    go.className = 'btn primary timer-go';
    go.textContent = t('shop.buyOpen');
    const render = () => {
      const check = checkPrice(backend, pack.id, 1, code);
      go.disabled = !check.ok;
      const youHave = t('shop.have', { amount: formatAmount(code, backend.state.balances[code] ?? 0) });
      note.textContent = check.ok || backend.status !== 'ready' ? youHave : `${t('shop.short', { currency: getCurrency(code).name })} · ${youHave}`;
    };
    const modal = openModal(pack.name, { sheet: true, className: 'timer-sheet buy-sheet', onClose: backend.onChange(render) });
    go.addEventListener('click', () => {
      modal.close();
      navigate(`/open?count=1&pack=${pack.id}&pay=${code}`);
    });
    modal.body.append(this.packPicture(pack), total, note, go);
    render();
  }

  /** How many, the total, and Buy. */
  private openBuy(offer: ShopOffer, price: ShopPrice) {
    const { backend } = this.ctx;
    const currency = getCurrency(price.currency).name;
    const what = offerName(offer);
    const num = (x: number) => x.toLocaleString(lang());
    let n = 1;
    let busy = false;
    /** The result of the last purchase, until the player changes something. */
    let message = '';

    const stepper = document.createElement('div');
    stepper.className = 'inv-stepper';
    const step = (text: string, label: string, by: number) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn inv-step';
      b.textContent = text;
      b.setAttribute('aria-label', label);
      b.addEventListener('click', () => {
        n += by;
        message = '';
        render();
      });
      return b;
    };
    const less = step('−', t('inventory.less'), -1);
    const more = step('+', t('inventory.more'), 1);
    const count = document.createElement('strong');
    count.className = 'inv-n';
    // As many as the player can afford and the month allows (render brings it down to that).
    const most = step(t('shop.max'), t('shop.maxLabel'), MAX_AT_ONCE);
    most.classList.add('inv-max');
    stepper.append(less, count, more, most);
    const total = document.createElement('p');
    total.className = 'buy-total';
    const totalN = document.createElement('strong');
    total.append(`${t('shop.total')} `, currencyIcon(price.currency), totalN);
    const note = document.createElement('p');
    note.className = 'timer-note';
    note.setAttribute('aria-live', 'polite');
    const go = document.createElement('button');
    go.type = 'button';
    go.className = 'btn primary timer-go';
    go.textContent = t('shop.buy');

    const render = () => {
      const have = backend.state.balances[price.currency] ?? 0;
      const left = shopLeft(backend.state.shop, offer, price, Date.now(), backend.state.items);
      const max = Math.min(MAX_AT_ONCE, left, Math.floor(have / price.price));
      n = Math.max(1, Math.min(n, max));
      count.textContent = num(n);
      totalN.textContent = num(n * price.price);
      less.disabled = busy || n <= 1;
      more.disabled = most.disabled = busy || n >= max;
      go.disabled = busy || backend.status !== 'ready' || max < 1;
      const youHave = t('shop.have', { amount: formatAmount(price.currency, have) });
      if (message) note.textContent = message;
      else if (left < 1) note.textContent = offer.once ? t('shop.owned') : t('shop.soldOut');
      else if (max < 1) note.textContent = `${t('shop.short', { currency })} · ${youHave}`;
      else note.textContent = youHave;
    };
    go.addEventListener('click', async () => {
      busy = true;
      message = '';
      const buying = n; // the new state can lower n before this finishes
      render();
      try {
        await backend.buyOffer(offer.id, price.currency, buying);
        sfx.cue('buy', () => sfx.chime());
        message = t('shop.bought', { what: giftRewardText(timesReward(offer.reward, buying)) });
        n = 1;
      } catch (e) {
        message = e instanceof Error ? e.message : String(e);
      }
      busy = false;
      render();
    });
    const off = backend.onChange(render);
    const modal = openModal(what, { sheet: true, className: 'timer-sheet buy-sheet', onClose: off });
    modal.body.append(...offerIcon(offer), stepper, total, note, go);
    render();
  }
}

/** A reward given `n` times. */
function timesReward(reward: Reward, n: number): Reward {
  const times = (x: Reward[string]): Reward[string] =>
    typeof x === 'number' ? x * n : x && Object.fromEntries(Object.entries(x).map(([k, v]) => [k, v * n]));
  return Object.fromEntries(Object.entries(reward).map(([k, v]) => [k, times(v)]));
}

/** The offer's picture: the first item it gives (a sleeve or dice look: drawn as it looks). */
function offerIcon(offer: ShopOffer): HTMLElement[] {
  const id = Object.keys(offer.reward.items ?? {})[0];
  if (!id) return [];
  const item = getItem(id);
  const img = document.createElement('img');
  img.className = `shop-icon${item.sleeve ? ' sleeve' : item.dice ? ' dice' : ''}`;
  img.alt = '';
  if (item.sleeve) void getSleeveBack(item.id, item.sleeve).then((c) => canvasToUrl(scaleCanvas(c, 120))).then((url) => (img.src = url));
  else if (item.dice) void canvasToUrl(dieFacePicture(item.dice)).then((url) => (img.src = url));
  else img.src = assetUrl(item.icon);
  return [img];
}

/** A cosmetic's own name ("Fox Fire sleeve"); anything else, what it gives ("30 Toki Lantern"). */
function offerName(offer: ShopOffer): string {
  const id = Object.keys(offer.reward.items ?? {})[0];
  return offer.once && id ? getItem(id).name : giftRewardText(offer.reward);
}
