import * as THREE from 'three';
import { choosablePacks, getPack } from '../data/catalog';
import { packOwned } from '../services/Backend';
import type { AppContext } from '../context';
import { navigate, type Screen } from '../router';
import { sfx } from '../audio/sfx';
import { giftsToClaim, missionsToClaim } from '../services/gifts';
import { openMissions } from '../ui/missionsModal';
import { ACHIEVEMENTS, playerLevel, PLAYER_LEVELS, SHOP } from '../data/economy';
import { PackObject, PACK_H, PACK_W } from '../pack/packMesh';
import { openGifts } from '../ui/giftsModal';
import { levelRing } from '../ui/levelRing';
import { ICONS, iconButton } from '../ui/icons';
import { hasUnreadNews, onNewsChange, openNews, refreshNews } from '../ui/news';
import { scrollThrough } from '../ui/scrollThrough';
import { walletBar } from '../ui/wallet';
import { muteButton, themeToggle } from '../ui/widgets';
import { openPendingGift } from '../ui/giftFlow';
import { storageKey } from '../services/storage';
import { onboarding, onOnboardingChange } from '../ui/onboarding';
import { html, t } from '../text';
import { game } from '@game';
import { assetUrl } from '../cards/faceRenderer';
import { openPick, pickWaiting } from '../ui/pickModal';

const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const LAST_PACK_KEY = storageKey('last-pack');
/** Distance between packs in the carousel, in pack widths: close enough that the neighbours peek in. */
const SPACING = PACK_W * 1.05;

/**
 * Home: News and Gifts at the top (signing in is in Settings); the pack carousel (swipe or ‹ › to browse, tap the front
 * pack to choose it); the free-pack timer and how many packs are waiting; the wallet.
 */
export class HubScreen implements Screen {
  private el: HTMLElement | null = null;
  private items: { id: string; name: string; cards: number; pack: PackObject }[] = [];
  private selected = 0;
  private offset = 0;
  private cleanups: (() => void)[] = [];
  private layoutCache: { x: number; y: number; scale: number } | null = null;
  private pointer = { x: 0, y: 0 };
  private lean = { x: 0, y: 0 };
  /** The dot on the daily pick's button (games with one). */
  private setPick: ((t: string | null) => void) | null = null;

  constructor(private ctx: AppContext) {}

  mount() {
    const backend = this.ctx.backend;
    const el = document.createElement('div');
    el.className = 'screen home hub';
    el.innerHTML = `
      <header class="topbar"><span class="topbar-spacer"></span></header>
      <div class="pack-stage" aria-hidden="true"></div>
      <div class="pack-picker">
        <button type="button" class="carousel-arrow" data-dir="-1" aria-label="${html('hub.prevPack')}">‹</button>
        <div class="pack-label"><strong></strong><small class="pack-owned"></small></div>
        <button type="button" class="carousel-arrow" data-dir="1" aria-label="${html('hub.nextPack')}">›</button>
      </div>
      <p class="hub-hint" hidden></p>
      <button type="button" class="btn buy hub-open">${html('hub.open1')}</button>
    `;
    // First-time player steps: a hint, and (on the second step) a plain Open 1 button.
    const step = onboarding();
    const hint = el.querySelector<HTMLElement>('.hub-hint')!;
    hint.textContent = step?.hint ?? '';
    hint.hidden = !step?.hint;
    const openBtn = el.querySelector<HTMLButtonElement>('.hub-open')!;
    // Always there: not everyone knows the pack itself can be tapped.
    if (!step?.openButton) openBtn.textContent = t('hub.open');
    openBtn.addEventListener('click', () => this.choose());
    const topbar = el.querySelector('.topbar')!;
    const news = iconButton(ICONS.news, t('news.title'), () => openNews());
    const gifts = iconButton(ICONS.gift, t('gifts.title'), () => openGifts(backend));
    const missions = iconButton(ICONS.missions, t('missions.title'), () => openMissions(backend));
    // The player's picture and level: tap for the player page.
    if (PLAYER_LEVELS) {
      const player = document.createElement('button');
      player.type = 'button';
      player.className = 'hub-player';
      const ring = levelRing(this.ctx.profile);
      const lv = document.createElement('span');
      player.append(ring.el, lv);
      player.addEventListener('click', () => {
        sfx.unlock();
        navigate('/player');
      });
      topbar.prepend(player);
      const show = () => {
        const l = backend.status === 'ready' ? playerLevel(backend.state.stats) : null;
        ring.set(l);
        lv.textContent = t('player.lv', { n: l ? l.level : '…' });
        player.setAttribute('aria-label', t('player.aria', { n: l ? l.level : '…' }));
      };
      this.cleanups.push(backend.onChange(show), this.ctx.profile.onChange(show));
      show();
    }
    topbar.append(news.el, gifts.el);
    // Missions: a round button floating at the side of the pack stage.
    if (ACHIEVEMENTS.some((a) => !a.hidden)) {
      missions.el.classList.add('hub-missions');
      missions.el.insertAdjacentHTML('beforeend', `<span class="hub-missions-label">${html('missions.title')}</span>`);
      el.append(missions.el);
    }
    // The shop: the same button on the other side.
    if (SHOP.length) {
      const shop = iconButton(ICONS.shop, t('shop.title'), () => {
        sfx.unlock();
        navigate('/shop');
      });
      shop.el.classList.add('hub-missions', 'hub-shop');
      shop.el.insertAdjacentHTML('beforeend', `<span class="hub-missions-label">${html('shop.title')}</span>`);
      el.append(shop.el);
    }
    // The daily pick: above Missions. Not where the backend has none (signed in, for now).
    if (game.dailyPick && backend.dealPick) {
      const pick = iconButton(`<img src="${assetUrl(game.dailyPick.picture)}" alt="">`, game.dailyPick.title, () => {
        sfx.unlock();
        openPick(backend);
      });
      pick.el.classList.add('hub-missions', 'hub-pick');
      const label = document.createElement('span');
      label.className = 'hub-missions-label';
      label.textContent = game.dailyPick.label;
      pick.el.append(label);
      el.append(pick.el);
      this.setPick = pick.setBadge;
    }
    topbar.append(themeToggle(), muteButton());
    const wallet = walletBar(backend, () => this.choose());
    topbar.after(wallet.el);
    this.cleanups.push(wallet.dispose);

    el.querySelectorAll<HTMLButtonElement>('.carousel-arrow').forEach((b) =>
      b.addEventListener('click', () => this.select(this.selected + Number(b.dataset.dir))),
    );
    this.ctx.root.append(el);
    this.el = el;

    // Rebuild when the step changes (e.g. the save finishes loading: a returning player gets every pack).
    this.cleanups.push(
      onOnboardingChange(() => {
        if (!this.el) return;
        this.unmount();
        this.mount();
      }),
    );

    this.items = (step?.singlePack ? choosablePacks().slice(0, 1) : choosablePacks()).map((def) => {
      const pack = new PackObject(this.ctx.packAssetsFor(def.id));
      this.ctx.stage.scene.add(pack.group);
      return { id: def.id, name: def.name, cards: def.slots.reduce((n, s) => n + s.count, 0), pack };
    });
    let last: string | null = null;
    try {
      last = sessionStorage.getItem(LAST_PACK_KEY);
    } catch {
      /* storage unavailable */
    }
    // The pack last looked at this session; on a fresh start the middle one, with a pack either side.
    const at = this.items.findIndex((it) => it.id === last);
    this.select(at >= 0 ? at : Math.floor((this.items.length - 1) / 2));
    this.offset = this.selected;

    const invalidate = () => void (this.layoutCache = null);
    const ro = new ResizeObserver(invalidate);
    ro.observe(el.querySelector('.pack-stage')!);
    window.addEventListener('resize', invalidate);
    el.addEventListener('scroll', invalidate, { passive: true });
    this.cleanups.push(scrollThrough(el, this.ctx.stage.canvas, (e) => this.overPacks(e)));
    this.cleanups.push(() => {
      ro.disconnect();
      window.removeEventListener('resize', invalidate);
    });

    const render = () => this.render(news.setBadge, gifts.setBadge, missions.setBadge);
    this.cleanups.push(backend.onChange(render), onNewsChange(render));
    const tick = window.setInterval(render, 1000);
    this.cleanups.push(() => window.clearInterval(tick));
    render();
    void refreshNews();

    this.bindInput();
    this.cleanups.push(this.ctx.stage.onFrame((dt, t) => this.frame(dt, t)));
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

  /** More than three packs: the carousel goes round, so the last pack sits to the left of the first. */
  private get wraps() {
    return this.items.length > 3;
  }

  /** `d` moved by whole turns of the carousel into [-n/2, n/2): the short way round. */
  private wrapped(d: number) {
    const n = this.items.length;
    return this.wraps ? d - Math.round(d / n) * n : d;
  }

  private select(i: number) {
    const n = this.items.length;
    if (!n) return;
    this.selected = this.wraps ? ((i % n) + n) % n : Math.max(0, Math.min(n - 1, i));
    const it = this.items[this.selected];
    try {
      sessionStorage.setItem(LAST_PACK_KEY, it.id);
    } catch {
      /* storage unavailable */
    }
    const label = this.el?.querySelector('.pack-label strong');
    if (label) label.textContent = it.name;
    this.showOwned();
    this.el?.querySelectorAll<HTMLButtonElement>('.carousel-arrow').forEach((b) => {
      const dir = Number(b.dataset.dir);
      b.disabled = !this.wraps && (this.selected + dir < 0 || this.selected + dir >= n);
    });
  }

  /** "12 / 40 collected" under the front pack's name. */
  private showOwned() {
    const it = this.items[this.selected];
    const el = this.el?.querySelector<HTMLElement>('.pack-owned');
    if (!it || !el) return;
    const ready = this.ctx.backend.status === 'ready';
    const { have, total } = packOwned(getPack(it.id), this.ctx.backend.state.owned);
    const text = ready ? t('hub.owned', { have, total }) : '';
    if (el.textContent !== text) el.textContent = text;
  }

  /** Go to the pack screen with the front pack (or, while a first-time player is learning, open it right away). */
  private choose() {
    sfx.unlock();
    const it = this.items[this.selected];
    if (!it) return;
    if (onboarding()?.directOpen) navigate(`/open?count=1&pack=${it.id}&pay=free`);
    else navigate(`/packs?pack=${it.id}`);
  }

  private render(setNews: (t: string | null) => void, setGifts: (t: string | null) => void, setMissions: (t: string | null) => void) {
    const el = this.el;
    if (!el) return;
    const backend = this.ctx.backend;
    const { state } = backend;
    const ready = backend.status === 'ready';
    // A gift pack still unopened (e.g. left before picking): open it now.
    if (ready && openPendingGift(state)) return;

    this.showOwned();
    setNews(hasUnreadNews() ? '•' : null);
    const giftCount = ready ? giftsToClaim(state).length : 0;
    setGifts(giftCount ? String(giftCount) : null);
    const missionCount = ready ? missionsToClaim(state).length : 0;
    setMissions(missionCount ? String(missionCount) : null);
    this.setPick?.(ready && pickWaiting(state.pick) ? '•' : null);
  }

  /** World-space centre and scale that fit a pack inside the .pack-stage box. */
  private layout() {
    if (this.layoutCache) return this.layoutCache;
    const box = this.el?.querySelector('.pack-stage')?.getBoundingClientRect();
    const stage = this.ctx.stage;
    if (!box || box.height < 10) return { x: 0, y: 0, scale: 0.6 };
    const topW = stage.screenToWorld(box.left + box.width / 2, box.top, 0);
    const botW = stage.screenToWorld(box.left + box.width / 2, box.bottom, 0);
    const leftW = stage.screenToWorld(box.left, box.top, 0);
    const rightW = stage.screenToWorld(box.right, box.top, 0);
    const scale = Math.min((topW.y - botW.y) / (PACK_H * 1.04), (rightW.x - leftW.x) / (PACK_W * 1.25), 1);
    this.layoutCache = { x: (topW.x + botW.x) / 2, y: (topW.y + botW.y) / 2, scale };
    return this.layoutCache;
  }

  /** The carousel: the front pack big and leaning toward the pointer, its neighbours peeking in behind. */
  private frame(dt: number, t: number) {
    const { x, y, scale } = this.layout();
    // Going round, the offset takes the short way to the front pack and stays within one turn.
    this.offset += this.wrapped(this.selected - this.offset) * Math.min(1, dt * 7);
    if (this.wraps) this.offset = this.selected + this.wrapped(this.offset - this.selected);
    const k = Math.min(1, dt * 6);
    this.lean.y += (this.pointer.x * 0.22 - this.lean.y) * k;
    this.lean.x += (-this.pointer.y * 0.12 - this.lean.x) * k;
    // A pack jumps sides when it crosses the back of the circle: keep it hidden while it does.
    const reach = this.wraps ? Math.min(2.5, this.items.length / 2) : 2.5;
    this.items.forEach((it, i) => {
      const d = this.wrapped(i - this.offset);
      const g = it.pack.group;
      const idle = REDUCED_MOTION ? 0 : Math.sin(t * 0.8 + i) * 0.06;
      g.position.set(x + d * SPACING * scale, y + (REDUCED_MOTION ? 0 : Math.sin(t * 1.2 + i) * 0.04), -Math.abs(d) * 1.4);
      const lean = Math.max(0, 1 - Math.abs(d));
      g.rotation.set(this.lean.x * lean, idle - d * 0.35 + this.lean.y * lean, 0);
      g.scale.setScalar(scale * (1 - Math.min(Math.abs(d), 1) * 0.15));
      g.visible = Math.abs(d) < reach;
    });
  }

  /** Index of the visible pack under the pointer (its wrapper only, not the invisible light effects), or -1. */
  private hitIndex(clientX: number, clientY: number): number {
    const rect = this.ctx.stage.canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(
      new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1),
      this.ctx.stage.camera,
    );
    let best = -1;
    let bestDist = Infinity;
    this.items.forEach((it, i) => {
      if (!it.pack.group.visible) return;
      const hit = ray.intersectObjects([it.pack.body, it.pack.strip], true)[0];
      if (hit && hit.distance < bestDist) {
        best = i;
        bestDist = hit.distance;
      }
    });
    return best;
  }

  /** Is the wheel over the packs (with more than one to turn to)? Then it turns the carousel instead of scrolling. */
  private overPacks(e: WheelEvent) {
    if (this.items.length < 2) return false;
    const box = this.el?.querySelector('.pack-stage')?.getBoundingClientRect();
    return !!box && e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom;
  }

  private bindInput() {
    const canvas = this.ctx.stage.canvas;
    // The wheel over the packs: one notch moves one pack. Trackpads send many small steps (and keep sending as
    // they coast), so the movement adds up to a notch and then waits a moment before the next pack.
    let wheelSum = 0;
    let wheelAt = 0;
    let wheelLast = 0;
    const onWheel = (e: WheelEvent) => {
      if (!this.overPacks(e)) return;
      const px = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : e.deltaMode === WheelEvent.DOM_DELTA_PAGE ? 400 : 1;
      const delta = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * px;
      const now = performance.now();
      if (now - wheelLast > 500) wheelSum = 0; // a fresh start, not leftovers from a while ago
      wheelLast = now;
      if (now - wheelAt < 300) return;
      wheelSum += delta;
      if (Math.abs(wheelSum) < 40) return;
      this.select(this.selected + Math.sign(wheelSum));
      wheelSum = 0;
      wheelAt = now;
    };
    let startX: number | null = null;
    let startY = 0;
    const onDown = (e: PointerEvent) => {
      sfx.unlock();
      startX = e.clientX;
      startY = e.clientY;
    };
    const onMove = (e: PointerEvent) => {
      this.pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      this.pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
      canvas.style.cursor = this.hitIndex(e.clientX, e.clientY) >= 0 ? 'pointer' : '';
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerType === 'touch') this.pointer.x = this.pointer.y = 0;
      if (startX === null) return;
      const dx = e.clientX - startX;
      startX = null;
      if (Math.abs(dx) > 50) {
        this.select(this.selected + (dx < 0 ? 1 : -1));
      } else if (Math.abs(dx) < 10 && Math.abs(e.clientY - startY) < 10) {
        // Tap: the front pack chooses it; a neighbour slides to the front.
        const i = this.hitIndex(e.clientX, e.clientY);
        if (i === this.selected) this.choose();
        else if (i >= 0) this.select(i);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLButtonElement && (e.key === 'Enter' || e.key === ' ')) return;
      if (e.key === 'ArrowLeft') this.select(this.selected - 1);
      else if (e.key === 'ArrowRight') this.select(this.selected + 1);
      else if (e.key === 'Enter') this.choose();
    };
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('keydown', onKey);
    this.cleanups.push(() => {
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      window.removeEventListener('keydown', onKey);
    });
  }
}
