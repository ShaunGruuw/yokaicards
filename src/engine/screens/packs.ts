import * as THREE from 'three';
import { choosablePacks } from '../data/catalog';
import { getCurrency, isCurrencyCode, packPoints, PAY_ORDER, pointsKey, TIMER_ITEM } from '../data/economy';
import type { CurrencyCode, PackDef, Payment } from '../data/types';
import type { AppContext } from '../context';
import { navigate, type Screen } from '../router';
import { sfx } from '../audio/sfx';
import { checkPrice, exchangeCards, exchangeCost } from '../services/Backend';
import { backButton, muteButton, themeToggle } from '../ui/widgets';
import { currencyIcon, pointsIcon, pointsText, walletBar } from '../ui/wallet';
import { scrollThrough } from '../ui/scrollThrough';
import { openHistory } from '../ui/history';
import { openOdds } from '../ui/odds';
import { miniPack } from '../ui/miniPack';
import { openTimerSheet } from '../ui/timerSheet';
import { PackObject, PACK_H, PACK_W, type PackAssets } from '../pack/packMesh';
import { Spinner } from '../scene/spinner';
import { storageKey } from '../services/storage';
import { html, lang, t } from '../text';

const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const LAST_PACK_KEY = storageKey('last-pack');
const PAY_KEY = storageKey('pay-with');

function loadPay(): CurrencyCode | null {
  try {
    const v = localStorage.getItem(PAY_KEY);
    return isCurrencyCode(v) ? v : null;
  } catch {
    return null;
  }
}

function savePay(code: CurrencyCode) {
  try {
    localStorage.setItem(PAY_KEY, code);
  } catch {
    /* storage unavailable */
  }
}

/** Only touches the DOM when the text changes (called every second). */
function setText(el: Element, text: string) {
  if (el.textContent !== text) el.textContent = text;
}

function loadLastPack(): string | null {
  try {
    return sessionStorage.getItem(LAST_PACK_KEY);
  } catch {
    return null;
  }
}

interface CarouselItem {
  def: PackDef;
  pack: PackObject;
  spinner: Spinner;
}

/**
 * Pack screen (#/packs?pack=…): the chosen pack on its own (drag it to spin and see the back), its
 * pts button to the right (→ Point Exchange), Open 1 / Open 10 below, and Change pack.
 */
export class PackScreen implements Screen {
  private el: HTMLElement | null = null;
  private items: CarouselItem[] = [];
  private selected = 0;
  private cleanups: (() => void)[] = [];
  /** Pointer position, -1..1, and the smoothed lean of the selected pack toward it. */
  private pointer = { x: 0, y: 0 };
  private lean = { x: 0, y: 0 };
  /** Carousel placement, measured from the DOM only when the layout changes (not every frame). */
  private layoutCache: { x: number; y: number; scale: number } | null = null;

  constructor(private ctx: AppContext) {}

  private assetsFor(def: PackDef): PackAssets {
    return this.ctx.packAssetsFor(def.id);
  }

  mount(params: URLSearchParams) {
    const backend = this.ctx.backend;
    const el = document.createElement('div');
    el.className = 'screen home packs';
    el.innerHTML = `
      <header class="topbar">
        <span class="topbar-spacer"></span>
      </header>
      <div class="pack-label"><strong></strong></div>
      <div class="pack-stage" aria-hidden="true"></div>
      <button type="button" class="pts-round"></button>
      <div class="open-actions">
        <button type="button" class="btn buy" data-open="1"><span class="open-label">${html('packs.open1')}</span><span class="price"></span></button>
        <button type="button" class="btn buy" data-open="10"><span class="open-label">${html('packs.open10')}</span><span class="price"></span></button>
      </div>
      <p class="open-note" aria-live="polite"></p>
      <div class="pay-select" role="radiogroup" aria-label="${html('packs.payWith')}"></div>
      <nav class="home-nav">
        <button type="button" class="btn" data-nav="history">${html('packs.history')}</button>
        <button type="button" class="btn" data-nav="odds">${html('packs.odds')}</button>
      </nav>
    `;
    const topbar = el.querySelector('.topbar')!;
    topbar.prepend(backButton(t('nav.home'), () => navigate('/')));
    const change = document.createElement('button');
    change.type = 'button';
    change.className = 'btn small';
    change.textContent = t('packs.change');
    change.hidden = choosablePacks().length < 2;
    change.addEventListener('click', () => {
      sfx.unlock();
      navigate(`/pack-list?pack=${this.items[this.selected]?.def.id ?? ''}`);
    });
    topbar.append(change, themeToggle(), muteButton());

    // Tapping a ready free pack in the wallet opens the selected pack with it.
    const wallet = walletBar(backend, () => this.openSelected(1));
    topbar.after(wallet.el);
    this.cleanups.push(wallet.dispose);

    el.querySelectorAll<HTMLButtonElement>('[data-open]').forEach((b) =>
      b.addEventListener('click', () => this.openSelected(Number(b.dataset.open) as 1 | 10)),
    );
    // This pack's pts: tap for the Point Exchange (its cards, bought with its pts).
    el.querySelector('.pts-round')!.addEventListener('click', () => {
      sfx.unlock();
      const def = this.items[this.selected]?.def;
      if (def) navigate(`/exchange?pack=${def.id}`);
    });
    el.querySelector('[data-nav="history"]')!.addEventListener('click', () => openHistory(backend));
    el.querySelector('[data-nav="odds"]')!.addEventListener('click', () =>
      openOdds(this.items[this.selected].def, backend.status === 'ready' ? backend.state.pity : null),
    );

    this.ctx.root.append(el);
    this.el = el;

    this.items = choosablePacks().map((def) => {
      const pack = new PackObject(this.assetsFor(def));
      this.ctx.stage.scene.add(pack.group);
      return { def, pack, spinner: new Spinner() };
    });
    // The pack tapped on Home, else the one the player last picked.
    const want = params.get('pack') ?? loadLastPack();
    const last = this.items.findIndex((it) => it.def.id === want);
    this.select(last >= 0 ? last : 0);

    // Entrance: swing in from the side and settle on the front (nearest multiple of 2π is -2π).
    const first = this.items[this.selected];
    if (first && !REDUCED_MOTION) first.spinner.angle = -Math.PI * 1.6;

    this.layoutCache = null;
    const invalidate = () => void (this.layoutCache = null);
    const ro = new ResizeObserver(invalidate);
    ro.observe(el.querySelector('.pack-stage')!);
    window.addEventListener('resize', invalidate);
    el.addEventListener('scroll', invalidate, { passive: true });
    this.cleanups.push(scrollThrough(el, this.ctx.stage.canvas));
    this.cleanups.push(() => {
      ro.disconnect();
      window.removeEventListener('resize', invalidate);
    });

    // Wallet, prices and the free-pack countdown follow the backend; tick once a second for the timer.
    this.cleanups.push(backend.onChange(() => this.renderShop()));
    const tick = window.setInterval(() => this.renderShop(), 1000);
    this.cleanups.push(() => window.clearInterval(tick));
    this.renderShop();

    this.bindInput();
    this.cleanups.push(this.ctx.stage.onFrame((dt, t) => this.frame(dt, t)));
    el.querySelector<HTMLButtonElement>('[data-open="1"]')!.focus({ preventScroll: true });
  }

  unmount() {
    for (const c of this.cleanups) c();
    this.cleanups = [];
    for (const it of this.items) it.pack.dispose();
    this.items = [];
    this.ctx.stage.canvas.style.cursor = '';
    this.el?.remove();
    this.el = null;
  }

  private select(i: number) {
    const n = this.items.length;
    if (!n) return;
    this.selected = Math.max(0, Math.min(n - 1, i));
    const def = this.items[this.selected].def;
    try {
      sessionStorage.setItem(LAST_PACK_KEY, def.id);
    } catch {
      /* storage unavailable */
    }
    const label = this.el?.querySelector('.pack-label strong');
    if (label) label.textContent = def.name;
    // Swing the newly chosen pack in.
    const it = this.items[this.selected];
    if (!REDUCED_MOTION) it.spinner.angle = -Math.PI * 1.6;
    try {
      history.replaceState(null, '', `#/packs?pack=${def.id}`);
    } catch {
      /* fine without it */
    }
    this.renderShop();
  }

  // ---------------------------------------------------------------- shop

  /** The currency the player pays the selected pack with: their last choice if the pack takes it. */
  private payFor(def: PackDef): CurrencyCode {
    const options = PAY_ORDER.filter((c) => def.prices[c]);
    const saved = loadPay();
    if (saved && options.includes(saved)) return saved;
    // Default: the first currency that can pay for one pack, else the first listed.
    return options.find((c) => checkPrice(this.ctx.backend, def.id, 1, c).ok) ?? options[0] ?? PAY_ORDER[0];
  }

  /**
   * How `count` packs get paid for: Open 1 uses a waiting free pack first (any pack). Else the timer item
   * in a game that has one (Yokai: Toki Lanterns; the timer sheet says how many), or the chosen currency.
   */
  private paymentFor(def: PackDef, count: 1 | 10): Payment {
    const backend = this.ctx.backend;
    if (count === 1 && !backend.unlimitedPacks && backend.status === 'ready' && backend.state.free > 0) return 'free';
    return TIMER_ITEM ? 'timer' : this.payFor(def);
  }

  private openSelected(count: 1 | 10) {
    sfx.unlock();
    const def = this.items[this.selected]?.def;
    if (!def) return;
    const pay = this.paymentFor(def, count);
    const go = () => navigate(`/open?count=${count}&pack=${def.id}&pay=${pay}`);
    if (pay === 'timer' && !this.ctx.backend.unlimitedPacks) openTimerSheet(this.ctx.backend, { count, go });
    else if (checkPrice(this.ctx.backend, def.id, count, pay).ok) go();
  }

  /**
   * Stats line, pay-with choice, prices on the Open buttons, and the note under them.
   * Runs on every backend change and once a second (countdown); only writes to the DOM when
   * something actually changed.
   */
  private renderShop() {
    const el = this.el;
    const item = this.items[this.selected];
    if (!el || !item) return;
    const backend = this.ctx.backend;
    const def = item.def;
    const { state } = backend;
    const ready = backend.status === 'ready';
    const pay = this.payFor(def);

    // Pay with: one radio button per currency the pack accepts (hidden when packs are free).
    const paySelect = el.querySelector<HTMLElement>('.pay-select')!;
    paySelect.hidden = backend.unlimitedPacks || !!TIMER_ITEM;
    const options = PAY_ORDER.filter((c) => def.prices[c]);
    const key = `${def.id}:${options.join(',')}`;
    if (paySelect.dataset.key !== key) {
      paySelect.dataset.key = key;
      paySelect.replaceChildren(
        ...options.map((code) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'pay-option';
          b.dataset.code = code;
          b.setAttribute('role', 'radio');
          b.append(currencyIcon(code), `${def.prices[code]!.toLocaleString(lang())}`);
          b.title = t('packs.payWithX', { currency: getCurrency(code).name });
          b.addEventListener('click', () => {
            savePay(code);
            this.renderShop();
          });
          return b;
        }),
      );
    }
    paySelect.querySelectorAll<HTMLButtonElement>('.pay-option').forEach((b) => {
      const on = b.dataset.code === pay;
      b.classList.toggle('selected', on);
      b.setAttribute('aria-checked', String(on));
    });

    // Open buttons with their price (Open 1 shows "Free" while a free pack is waiting).
    el.querySelectorAll<HTMLButtonElement>('[data-open]').forEach((b) => {
      const count = Number(b.dataset.open) as 1 | 10;
      const payment = this.paymentFor(def, count);
      const check = checkPrice(backend, def.id, count, payment);
      // Short of timer items: still tappable, and the sheet says how many it takes.
      b.disabled = payment === 'timer' ? !ready : !check.ok;
      const price = b.querySelector<HTMLElement>('.price')!;
      // Opened with the timer: no price on the buttons.
      price.hidden = !!TIMER_ITEM;
      if (TIMER_ITEM) return;
      const free = backend.unlimitedPacks || payment === 'free';
      const priceKey = free ? `free:${def.id}` : `${payment}:${check.price}`;
      if (price.dataset.key !== priceKey) {
        price.dataset.key = priceKey;
        if (free) {
          // The same free-pack icon as the wallet's timer, so it's clear where the free pack comes from.
          price.replaceChildren(miniPack(undefined, 'small'), t('packs.free'));
        } else {
          price.replaceChildren(currencyIcon(payment as CurrencyCode), check.price.toLocaleString(lang()));
        }
      }
    });

    // Note: only when something stops you opening (short).
    const one = checkPrice(backend, def.id, 1, this.paymentFor(def, 1));
    const ten = checkPrice(backend, def.id, 10, pay);
    const money = getCurrency(pay).name;
    let note = '';
    if (backend.unlimitedPacks) note = '';
    else if (backend.status === 'loading') note = t('settings.connecting');
    else if (backend.status === 'error') note = backend.error ?? '';
    else if (TIMER_ITEM) note = '';
    else if (!one.ok) note = t('packs.notEnough', { currency: money });
    else if (!ten.ok) note = t('packs.notEnough10', { currency: money });
    setText(el.querySelector('.open-note')!, note);

    // This pack's pts: a round button beside the pack (its points coin over how many you have).
    // Glows when a card you're missing is affordable.
    const badge = el.querySelector<HTMLElement>('.pts-round')!;
    const pts = state.tokens[pointsKey(def)] ?? 0;
    const ptsKey = `${def.id}:${ready ? pts : '?'}`;
    if (badge.dataset.key !== ptsKey) {
      badge.dataset.key = ptsKey;
      const icon = document.createElement('span');
      icon.className = 'pts-icon';
      icon.append(pointsIcon(def, 'large'));
      const n = document.createElement('strong');
      n.className = 'pts-count';
      // The coin says what they are; a pack's own pts need the word.
      const amount = ready ? pts.toLocaleString(lang()) : '…';
      n.textContent = packPoints(def) ? amount : t('packs.pts', { n: amount });
      badge.replaceChildren(icon, n);
      badge.setAttribute('aria-label', t('packs.ptsAria', { pack: def.name, amount: ready ? pointsText(def, pts) : t('packs.loading') }));
      badge.title = t('packs.exchange');
    }
    badge.classList.toggle(
      'ready',
      ready && exchangeCards(def).some((c) => !state.owned[c.id] && pts >= (exchangeCost(c.rarity) ?? Infinity)),
    );
  }

  /** World-space centre and scale that fit a pack inside the .pack-stage box. */
  private layout() {
    if (this.layoutCache) return this.layoutCache;
    const box = this.el?.querySelector('.pack-stage')?.getBoundingClientRect();
    const stage = this.ctx.stage;
    // Not laid out yet: use a fallback without caching it, so the next frame measures again.
    if (!box || box.height < 10) return { x: 0, y: 0, scale: 0.7 };
    const topW = stage.screenToWorld(box.left + box.width / 2, box.top, 0);
    const botW = stage.screenToWorld(box.left + box.width / 2, box.bottom, 0);
    // Leave room on both sides for the round pts button (76px + gap) so it never covers the pack.
    const side = Math.min(100, box.width * 0.3);
    const leftW = stage.screenToWorld(box.left + side, box.top, 0);
    const rightW = stage.screenToWorld(box.right - side, box.top, 0);
    const scale = Math.min((topW.y - botW.y) / (PACK_H * 1.04), (rightW.x - leftW.x) / (PACK_W * 1.05), 1);
    this.layoutCache = { x: (topW.x + botW.x) / 2, y: (topW.y + botW.y) / 2, scale };
    return this.layoutCache;
  }

  private frame(dt: number, t: number) {
    const { x, y, scale } = this.layout();
    const k = Math.min(1, dt * 6);
    this.lean.y += (this.pointer.x * 0.22 - this.lean.y) * k;
    this.lean.x += (-this.pointer.y * 0.12 - this.lean.x) * k;
    this.placePtsButton(x, y, scale);
    this.items.forEach((it, i) => {
      const g = it.pack.group;
      // Only the chosen pack is shown, centred.
      g.visible = i === this.selected;
      if (!g.visible) return;
      it.spinner.update(dt);
      const idle = REDUCED_MOTION || it.spinner.isDragging ? 0 : Math.sin(t * 0.8) * 0.06;
      g.position.set(x, y + (REDUCED_MOTION ? 0 : Math.sin(t * 1.2) * 0.04), 0);
      // Leans toward the pointer (not while being spun).
      const lean = it.spinner.isDragging ? 0 : 1;
      g.rotation.set(this.lean.x * lean, it.spinner.angle + idle + this.lean.y * lean, 0);
      g.scale.setScalar(scale);
    });
  }

  /** Puts the round pts button just right of the pack (only touches the DOM when it moves). */
  private placePtsButton(x: number, y: number, scale: number) {
    const btn = this.el?.querySelector<HTMLElement>('.pts-round');
    if (!btn) return;
    const stage = this.ctx.stage;
    const edge = stage.worldToScreen(new THREE.Vector3(x + (PACK_W / 2) * scale, y, 0));
    const mid = stage.worldToScreen(new THREE.Vector3(x, y - (PACK_H * 0.22) * scale, 0));
    const w = btn.offsetWidth || 76;
    const left = Math.round(Math.min(edge.x + 14, window.innerWidth - w - 8));
    const top = Math.round(mid.y - w / 2);
    if (btn.dataset.pos !== `${left},${top}`) {
      btn.dataset.pos = `${left},${top}`;
      btn.style.transform = `translate(${left}px, ${top}px)`;
    }
  }

  /** The selected pack, if the pointer is over it. */
  private hitPack(clientX: number, clientY: number): CarouselItem | null {
    const i = this.hitIndex(clientX, clientY);
    return i === this.selected ? this.items[i] : null;
  }

  /** Index of the (visible) pack under the pointer, nearest first, or -1. */
  private hitIndex(clientX: number, clientY: number): number {
    const ray = new THREE.Raycaster();
    const rect = this.ctx.stage.canvas.getBoundingClientRect();
    ray.setFromCamera(
      new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1),
      this.ctx.stage.camera,
    );
    let best = -1;
    let bestDist = Infinity;
    this.items.forEach((it, i) => {
      if (!it.pack.group.visible) return;
      // The wrapper only, not its invisible light effects.
      const hit = ray.intersectObjects([it.pack.body, it.pack.strip], true)[0];
      if (hit && hit.distance < bestDist) {
        best = i;
        bestDist = hit.distance;
      }
    });
    return best;
  }

  private bindInput() {
    const canvas = this.ctx.stage.canvas;
    let mode: 'spin' | null = null;
    let spinning: CarouselItem | null = null;

    const onDown = (e: PointerEvent) => {
      sfx.unlock();
      canvas.setPointerCapture(e.pointerId);
      spinning = this.hitPack(e.clientX, e.clientY);
      if (spinning) {
        mode = 'spin';
        spinning.spinner.start(e.clientX);
        canvas.style.cursor = 'grabbing';
      }
    };
    const onMove = (e: PointerEvent) => {
      this.pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      this.pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
      if (mode === 'spin' && spinning) {
        spinning.spinner.move(e.clientX);
      } else if (!mode) {
        const i = this.hitIndex(e.clientX, e.clientY);
        canvas.style.cursor = i < 0 ? '' : i === this.selected ? 'grab' : 'pointer';
      }
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerType === 'touch') this.pointer.x = this.pointer.y = 0;
      if (mode === 'spin' && spinning) {
        spinning.spinner.end();
        canvas.style.cursor = 'grab';
      }
      mode = null;
      spinning = null;
    };
    const onKey = (e: KeyboardEvent) => {
      const it = this.items[this.selected];
      if (e.target instanceof HTMLButtonElement && (e.key === 'Enter' || e.key === ' ')) return;
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && it) it.spinner.nudge(e.key === 'ArrowRight' ? 7 : -7);
    };

    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    window.addEventListener('keydown', onKey);
    this.cleanups.push(() => {
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      window.removeEventListener('keydown', onKey);
    });
  }
}

