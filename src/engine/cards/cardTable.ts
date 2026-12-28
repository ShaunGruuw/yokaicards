/**
 * CardTable: 3D cards laid out over HTML "zones", with tap, drag and drop between them.
 *
 * A screen marks areas of its HTML as zones (a deck grid, a collection tray, a single slot, or a
 * drop target like a character) and tells the table which cards each zone shows. The table draws
 * them as 3D cards on the shared stage behind the HTML, scrolls zones that overflow, lifts cards
 * when they're dragged (mouse or touch), and flies them where the screen says they land.
 * Used by the deck builder and by a game's own screens.
 *
 * The screen keeps the rules: it answers tap / check / drop by updating zones with setItems() and
 * returning where the card landed.
 */
import * as THREE from 'three';
import { CARD_H, CARD_T, CARD_W, createCardObject, type CardObject } from './cardMesh';
import { faceIsGlass, getCardFace, getCardFaceSharp, getCardFaceSmall } from './faceRenderer';
import { foilOf, RARITIES, sideColor } from '../data/rarities';
import type { CardDef } from '../data/types';
import type { AppContext } from '../context';
import { haptic, sfx } from '../audio/sfx';
import { html } from '../text';
import { makeSleeve, type Sleeve } from './sleeve';

/**
 * A small picture fixed to a card's face (e.g. its HP now, over the printed HP). It moves with the
 * card. `box` is in fractions of the card from its top left; pictures are kept by `id`.
 */
export interface Sticker {
  id: string;
  box: { left: number; top: number; width: number; height: number };
  draw: () => HTMLCanvasElement;
}

export interface TableItem {
  /** Unique within its zone. */
  key: string;
  card: CardDef;
  /** Small label on the card's corner, e.g. "×2". */
  badge?: string;
  sticker?: Sticker;
  /** Drawn darker (e.g. none left to add). */
  dim?: boolean;
  /** A pulsing outline: true or 'blue' (e.g. a card you can play now), or 'gold'. */
  glow?: boolean | GlowColor;
  /** Shows its back (an opponent's hand, a deck); turning it over animates. No reading copy. */
  faceDown?: boolean;
}

export type ZoneLayout =
  /** Rows of cards; uses the fewest columns that fit without scrolling, else scrolls vertically. */
  | { kind: 'grid'; maxCardW?: number; minCols?: number; preview?: boolean; compact?: boolean }
  /**
   * A row that scrolls sideways when the zone is wider than tall; otherwise a scrolling grid whose
   * cards are at least `minCardW` px wide (default 96).
   */
  | { kind: 'strip'; minCardW?: number; preview?: boolean; compact?: boolean }
  /** One card, as large as fits. */
  | { kind: 'slot'; preview?: boolean; sharp?: boolean }
  /**
   * A hand of cards: fanned on an arc, overlapping. Hovering a card (mouse) raises it and shows a
   * large copy in the middle of the screen; holding one (touch) shows the large copy too.
   */
  | { kind: 'fan'; sharp?: boolean }
  // `preview: true` on any other zone: hovering (mouse) or holding (touch) one of its cards shows the
  // same large reading copy as a fan. Holding then reads the card instead of picking it up; drag to move it.
  // `compact: true` (grid, strip): many small cards. They're cut off at the zone's edges, a strip always scrolls up and
  // down, and the count and a magnifier sit in the bottom corners. The large copy shows on holding (mouse too, hovering
  // doesn't), or stays open after a tap on the magnifier.
  // `sharp: true` (slot, fan): the cards use a larger face texture, for cards shown big (a battle).
  /** No cards: only somewhere to drop (e.g. the character). */
  | { kind: 'target' };

/** Where a card ends up: a zone and the key of the item it became. */
export interface Landing {
  zone: string;
  key: string;
  /** It goes into that card's sleeve, over it (a see-through card): held above the open top, then slid down. */
  slide?: boolean;
}
/** Where a played card goes: a zone item, a point on screen (it shrinks into it, e.g. a struck enemy), off screen, or nowhere (null). */
export type Outcome = Landing | { x: number; y: number } | 'away' | null;
/** How dropping here would go: 'ok', 'remove', a reason it can't, or null (nothing to show). */
export type DropCheck = 'ok' | 'remove' | string | null;

export interface TableHandlers {
  /** A tap on a card. Update zones, then say where a copy should fly ('away' = off screen, null = nothing). */
  tap?(zone: string, item: TableItem): Outcome;
  /** Can this card be picked up? true, or the reason it can't (passed to notify). */
  canLift?(zone: string, item: TableItem): true | string;
  /** While dragging over `to` (null = outside every zone). */
  check?(from: string, item: TableItem, to: string | null): DropCheck;
  /** The drop. Update zones, then say where it landed; null = rejected (it flies back). */
  drop?(from: string, item: TableItem, to: string | null): Outcome;
  /** How the source card looks while it's lifted: hidden, or a different badge (one fewer copy). */
  lifted?(zone: string, item: TableItem): { hide?: boolean; badge?: string };
  /** A drag ended (dropped anywhere, or cancelled), after drop(). E.g. to clear drop highlights. */
  dragEnd?(): void;
  notify?(text: string): void;
  /** The back for cards in this zone (e.g. the player's card sleeve on their side); none: the game's card back. */
  backFor?(zone: string | null): THREE.Texture | null | undefined;
  /** The large reading copy opened (a card) or closed (null), e.g. to dim the rest of the screen. */
  preview?(card: CardDef | null): void;
}

const ASPECT = CARD_H / CARD_W;
/** Zones whose cards show the large reading copy on hover / hold. */
const previewable = (z: { layout: ZoneLayout }) => z.layout.kind === 'fan' || ('preview' in z.layout && !!z.layout.preview);
const isCompact = (z: { layout: ZoneLayout } | null | undefined) => !!z && 'compact' in z.layout && !!z.layout.compact;
/** On a compact zone's cards, by card width (all CSS px): the magnifier's size, and the count's height (it's twice as wide). */
const zoomSize = (w: number) => clamp(w * 0.26, 22, 34);
const countHeight = (w: number) => clamp(w * 0.2, 15, 26);
const GAP = 8;
const PAD = 10;
const DRAG_START = 8;
const LONG_PRESS = 280;
const TAP_TIME = 350;
const DRAG_Z = 0.9;
const FLY_TIME = 0.26;
/** A card sliding into a sleeve, in seconds: over its top, all the way in, and the last of the light gone. */
const SLIDE = { over: 0.24, in: 0.66, end: 1.1 };
const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/** How long until a card that slides into a sleeve is all the way in, and until it's all over (ms). */
export const SLIDE_IN_MS = REDUCED_MOTION ? 0 : SLIDE.in * 1000;
export const SLIDE_MS = REDUCED_MOTION ? 0 : SLIDE.end * 1000;
const LOAD_CONCURRENCY = 3;
/** Touch: holding a hand card this long (ms) shows its large copy. */
const PREVIEW_HOLD = 220;
/** The same in a compact zone, where a slow click must still count as a tap. */
const COMPACT_HOLD = 320;
/** Mouse: hovering a hand card this long (ms) shows its large copy. */
const HOVER_DELAY = 110;

interface Ent {
  zone: string | null;
  key: string;
  card: CardDef;
  obj: CardObject | null;
  disposed: boolean;
  cx: number;
  cy: number;
  w: number;
  hidden: boolean;
  showAt: number;
  fly?: { x: number; y: number; w: number; until: number };
  badgeText: string;
  badge: THREE.Sprite | null;
  /** The magnifier, in a compact zone. */
  zoom: THREE.Sprite | null;
  sticker: Sticker | null;
  stickerMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> | null;
  dim: boolean;
  glow: THREE.Mesh | null;
  glowColor: GlowColor | null;
  pos: THREE.Vector3;
  scale: number;
  rx: number;
  ry: number;
  /** Tilt in the hand fan (target) and its animated value, radians. */
  tz: number;
  rz: number;
  /** Small depth offset so overlapping cards (a fan) never flicker. */
  depth: number;
  placed: boolean;
  faceDown: boolean;
  /** Raised off its spot (lift()): screen px up and a size factor. */
  lift?: { dy: number; s: number };
  /** Shaking (shake()) until this time, seconds on the table clock. */
  shakeUntil?: number;
}

/** A see-through card on its way into `target`'s sleeve. */
interface Slide {
  ent: Ent;
  target: Ent;
  sleeve: Sleeve;
  /** Seconds in; it waits at 0 until both cards are drawn, but not for long. */
  time: number;
  waited: number;
  from: { pos: THREE.Vector3; scale: number } | null;
}

interface Zone {
  id: string;
  el: HTMLElement;
  layout: ZoneLayout;
  items: TableItem[];
  ents: Map<string, Ent>;
  rect: DOMRect;
  axis: 'x' | 'y' | null;
  scroll: number;
  vel: number;
  max: number;
  /** Draws only inside the zone (compact). */
  clip?: { before: (renderer: THREE.WebGLRenderer) => void; after: (renderer: THREE.WebGLRenderer) => void };
}

interface Press {
  id: number;
  zone: Zone;
  ent: Ent | null;
  touch: boolean;
  x0: number;
  y0: number;
  x: number;
  y: number;
  t0: number;
  vx: number;
  vy: number;
  lastT: number;
  mode: 'pending' | 'scroll' | 'drag';
  /** The large copy was shown by holding: letting go doesn't play the card. */
  previewed: boolean;
}

/** The pulsing outline (TableItem.glow): one shared plane, one material per colour, so every glowing card pulses together. */
let outlineGeo: THREE.PlaneGeometry | null = null;
type GlowColor = 'blue' | 'gold';
const outlineMats = new Map<GlowColor, THREE.MeshBasicMaterial>();
/** Each colour's glow, halo and edge (outer to inner). */
const GLOW_COLORS: Record<GlowColor, [string, string, string, string]> = {
  blue: ['rgba(60,180,255,1)', 'rgba(90,200,255,1)', 'rgba(150,225,255,1)', 'rgba(235,250,255,1)'],
  gold: ['rgba(255,190,40,1)', 'rgba(255,205,70,1)', 'rgba(255,225,140,1)', 'rgba(255,248,225,1)'],
};
const OUTLINE_PAD = 0.32;
function glowGeometry() {
  outlineGeo ??= new THREE.PlaneGeometry(CARD_W + OUTLINE_PAD * 2, CARD_H + OUTLINE_PAD * 2);
  return outlineGeo;
}
function glowMaterial(color: GlowColor) {
  const have = outlineMats.get(color);
  if (have) return have;
  const [shadow, outer, mid, inner] = GLOW_COLORS[color];
  const W = 256;
  const H = Math.round((W * (CARD_H + OUTLINE_PAD * 2)) / (CARD_W + OUTLINE_PAD * 2));
  const pad = (W * OUTLINE_PAD) / (CARD_W + OUTLINE_PAD * 2);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  // A solid band just outside the card's edge, with a soft glow around it.
  const at = pad * 0.62;
  g.shadowColor = shadow;
  for (const [blur, width, stroke] of [
    [pad * 0.9, pad * 0.36, outer],
    [pad * 0.4, pad * 0.3, mid],
    [0, pad * 0.16, inner],
  ] as const) {
    g.shadowBlur = blur;
    g.lineWidth = width;
    g.strokeStyle = stroke;
    g.beginPath();
    g.roundRect(at, at, W - at * 2, H - at * 2, 16);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false });
  outlineMats.set(color, mat);
  return mat;
}

const badgeTextures = new Map<string, THREE.CanvasTexture>();
function badgeTexture(text: string): THREE.CanvasTexture {
  let tex = badgeTextures.get(text);
  if (!tex) {
    const c = document.createElement('canvas');
    c.width = 160;
    c.height = 80;
    const g = c.getContext('2d')!;
    g.fillStyle = 'rgba(16, 10, 32, 0.9)';
    g.strokeStyle = 'rgba(255, 215, 140, 0.95)';
    g.lineWidth = 6;
    g.beginPath();
    g.roundRect(4, 4, 152, 72, 36);
    g.fill();
    g.stroke();
    g.fillStyle = '#ffffff';
    g.font = '800 44px "M PLUS Rounded 1c", system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 80, 43);
    tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    badgeTextures.set(text, tex);
  }
  return tex;
}

/** The magnifier on a compact zone's cards; one material for all of them. */
let zoomMat: THREE.SpriteMaterial | null = null;
function zoomMaterial(): THREE.SpriteMaterial {
  if (zoomMat) return zoomMat;
  const c = document.createElement('canvas');
  c.width = c.height = 96;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(16, 10, 32, 0.85)';
  g.strokeStyle = 'rgba(255, 215, 140, 0.95)';
  g.lineWidth = 5;
  g.beginPath();
  g.arc(48, 48, 43, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.strokeStyle = '#ffffff';
  g.lineCap = 'round';
  g.lineWidth = 8;
  g.beginPath();
  g.arc(43, 43, 17, 0, Math.PI * 2);
  g.moveTo(56, 56);
  g.lineTo(69, 69);
  g.stroke();
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return (zoomMat = new THREE.SpriteMaterial({ map, depthTest: false, transparent: true, toneMapped: false }));
}

const stickerTextures = new Map<string, THREE.CanvasTexture>();
function stickerTexture(s: Sticker): THREE.CanvasTexture {
  let tex = stickerTextures.get(s.id);
  if (!tex) {
    tex = new THREE.CanvasTexture(s.draw());
    tex.colorSpace = THREE.SRGBColorSpace;
    stickerTextures.set(s.id, tex);
  }
  return tex;
}

export class CardTable {
  private zones = new Map<string, Zone>();
  private flyers: Ent[] = [];
  private slides: Slide[] = [];
  private drag: { ghost: Ent; from: Zone; src: Ent; item: TableItem } | null = null;
  private press: Press | null = null;
  private longTimer: ReturnType<typeof setTimeout> | null = null;
  private queue: Ent[] = [];
  private loading = 0;
  private time = 0;
  private upp = 0.01;
  private disposed = false;
  /** Entities created by the current setItems calls (so a landing card can wait for its flyer). */
  private fresh = new Set<Ent>();
  private cleanups: (() => void)[] = [];
  private ro: ResizeObserver;
  /** The hand card under the mouse (raised), and the large reading copy. */
  private hover: Ent | null = null;
  private hoverTimer: ReturnType<typeof setTimeout> | null = null;
  private previewEl: HTMLElement | null = null;
  private previewKey = '';
  private previewToken = 0;
  /** The large copy was opened with the magnifier: it stays until it's tapped. */
  private pinned = false;

  constructor(
    private ctx: AppContext,
    private handlers: TableHandlers,
  ) {
    this.ro = new ResizeObserver(() => this.layout());
    const onResize = () => this.layout();
    window.addEventListener('resize', onResize);
    this.cleanups.push(
      () => window.removeEventListener('resize', onResize),
      () => this.ro.disconnect(),
      ctx.stage.onFrame((dt, t) => this.frame(dt, t)),
    );
  }

  addZone(id: string, el: HTMLElement, layout: ZoneLayout) {
    const z: Zone = { id, el, layout, items: [], ents: new Map(), rect: el.getBoundingClientRect(), axis: null, scroll: 0, vel: 0, max: 0 };
    if (isCompact(z)) {
      z.clip = {
        before: (renderer) => {
          renderer.setScissor(z.rect.left, window.innerHeight - z.rect.bottom, z.rect.width, z.rect.height);
          renderer.setScissorTest(true);
        },
        after: (renderer) => renderer.setScissorTest(false),
      };
    }
    this.zones.set(id, z);
    this.ro.observe(el);
    if (layout.kind === 'target') return;
    el.classList.add('card-zone');
    el.addEventListener('pointerdown', (e) => this.onDown(e, z));
    el.addEventListener('pointermove', (e) => this.onMove(e, z));
    el.addEventListener('pointerleave', (e) => {
      if (!this.press && e.pointerType === 'mouse') this.setHover(null);
    });
    el.addEventListener('pointerup', (e) => this.onUp(e));
    el.addEventListener('pointercancel', (e) => this.onUp(e, true));
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener(
      'wheel',
      (e) => {
        if (!z.axis) return;
        e.preventDefault();
        const d = z.axis === 'x' ? e.deltaY || e.deltaX : e.deltaY;
        z.scroll = clamp(z.scroll + d, 0, z.max);
        z.vel = 0;
      },
      { passive: false },
    );
  }

  /** Takes a zone (and any cards in it) off the table. */
  removeZone(id: string) {
    const z = this.zones.get(id);
    if (!z) return;
    this.ro.unobserve(z.el);
    for (const e of z.ents.values()) this.disposeEnt(e);
    this.zones.delete(id);
  }

  /** Sets the cards a zone shows (by key: kept cards stay put, new ones are created, missing ones removed). */
  setItems(zoneId: string, items: TableItem[]) {
    const z = this.zones.get(zoneId);
    if (!z) return;
    z.items = items;
    const keys = new Set(items.map((i) => i.key));
    for (const [key, ent] of z.ents) {
      if (keys.has(key)) continue;
      this.disposeEnt(ent);
      z.ents.delete(key);
    }
    for (const item of items) {
      let ent = z.ents.get(item.key);
      if (!ent || ent.card.id !== item.card.id) {
        if (ent) this.disposeEnt(ent);
        ent = this.makeEnt(item.card, z.id, item.key);
        ent.faceDown = !!item.faceDown;
        ent.ry = ent.faceDown ? Math.PI : 0;
        z.ents.set(item.key, ent);
        this.fresh.add(ent);
      }
      ent.faceDown = !!item.faceDown;
      if (!ent.hidden || this.drag?.src !== ent) this.setBadge(ent, item.badge ?? '');
      this.setSticker(ent, item.sticker ?? null);
      this.setDim(ent, !!item.dim);
      this.setGlow(ent, item.glow === true ? 'blue' : item.glow || null);
    }
    this.layout();
  }

  /** Where a zone's card is on screen now (CSS px: centre and width), or null. */
  /**
   * Raises a card off its spot (`dy` CSS px up, `scale` times its size) until lift() is called
   * again with dy 0. It eases there and back, like a card picked up to make a move.
   */
  lift(zoneId: string, key: string, dy: number, scale = 1) {
    const e = this.zones.get(zoneId)?.ents.get(key);
    if (e) e.lift = dy || scale !== 1 ? { dy, s: scale } : undefined;
  }

  /** Shakes a card side to side for `ms` (it was hit). */
  shake(zoneId: string, key: string, ms = 450) {
    const e = this.zones.get(zoneId)?.ents.get(key);
    if (e) e.shakeUntil = this.time + ms / 1000;
  }

  rectOf(zoneId: string, key: string): { x: number; y: number; w: number } | null {
    const e = this.zones.get(zoneId)?.ents.get(key);
    return e ? this.screenPos(e) : null;
  }

  /**
   * Flies a card from a point on screen (CSS px) to a zone's card (it appears when the flyer
   * arrives) or to another point (it shrinks away there). For moves the player didn't drag: the
   * opponent's plays, draws, cards going to the discard pile.
   */
  flyIn(
    card: CardDef,
    from: { x: number; y: number; w: number },
    to: Landing | { x: number; y: number; w?: number },
    opts: { faceDown?: boolean; /** Keep the target card showing (a card flying onto another). */ keepTarget?: boolean; /** On the flying card; without one it wears its target's. */ sticker?: Sticker } = {},
  ) {
    const faceDown = !!opts.faceDown;
    const e = this.makeEnt(card, null, '');
    e.faceDown = faceDown;
    e.ry = faceDown ? Math.PI : 0;
    if (opts.sticker) this.setSticker(e, opts.sticker);
    const camZ = this.ctx.stage.camera.position.z;
    e.pos.copy(this.ctx.stage.screenToWorld(from.x, from.y, 0.25));
    e.scale = (from.w * this.upp * ((camZ - 0.25) / camZ)) / CARD_W;
    e.w = from.w;
    e.placed = true;
    const time = FLY_TIME * 1.6;
    if ('zone' in to) {
      const target = this.zones.get(to.zone)?.ents.get(to.key);
      if (!target) return this.disposeEnt(e);
      if (!opts.keepTarget) {
        target.showAt = this.time + time * 0.9;
        if (!opts.sticker) this.setSticker(e, target.sticker);
      }
      const p = this.screenPos(target);
      e.fly = { x: p.x, y: p.y, w: p.w, until: this.time + time };
    } else {
      e.fly = { x: to.x, y: to.y, w: to.w ?? from.w * 0.6, until: this.time + time };
    }
    if ('zone' in to && to.slide && this.slideInto(e, to)) return;
    this.flyers.push(e);
  }

  /** Starts a loose card sliding into a card's sleeve; false if it should just fly there. */
  private slideInto(e: Ent, to: Landing): boolean {
    const target = this.zones.get(to.zone)?.ents.get(to.key);
    if (!target || REDUCED_MOTION) return false;
    const sleeve = makeSleeve();
    sleeve.set(0, 0);
    this.ctx.stage.scene.add(sleeve.object);
    e.fly = undefined;
    e.zone = null;
    this.slides.push({ ent: e, target, sleeve, time: 0, waited: 0, from: null });
    return true;
  }

  private endSlide(s: Slide) {
    s.sleeve.dispose();
    this.disposeEnt(s.ent);
  }

  /** Moves a sliding card on; false when it's in (its target shows it from here). Runs after the target has been placed. */
  private stepSlide(s: Slide, dt: number): boolean {
    const on = s.target.obj?.group;
    if (s.target.disposed || s.waited > 1) return false;
    const g = s.ent.obj?.group;
    if (!g || !on) {
      s.waited += dt;
      return true;
    }
    s.from ??= { pos: s.ent.pos.clone(), scale: s.ent.scale };
    s.time += dt;
    const ease = (a: number, b: number) => THREE.MathUtils.smootherstep(s.time, a, b);
    const over = ease(0, SLIDE.over);
    const down = ease(SLIDE.over, SLIDE.in);
    // Held just above the sleeve's mouth, then down until it lies on the card.
    const place = (up: number, lift: number) => on.localToWorld(new THREE.Vector3(0, up * CARD_H, CARD_T * lift));
    // Once it's in, it fades into the card (whose own row now shows its attack).
    const gone = ease(SLIDE.in + 0.1, SLIDE.end - 0.05);
    g.visible = on.visible && gone < 1;
    g.position.lerpVectors(s.from.pos, place(1.04 * (1 - down), 2), over);
    g.scale.setScalar(THREE.MathUtils.lerp(s.from.scale, on.scale.x, over));
    g.quaternion.copy(on.quaternion);
    // Over the card, its foil and HP; under the front of the sleeve.
    g.traverse((o) => {
      o.renderOrder = 4;
      const m = (o as THREE.Mesh).material;
      if (m instanceof THREE.MeshBasicMaterial && m.transparent) m.opacity = 1 - gone;
      // Foil and edges are shared with other cards, so they can't fade: they go first.
      else if (m && gone > 0) o.visible = false;
    });
    const film = s.sleeve.object;
    film.visible = on.visible;
    film.position.copy(place(0, 4));
    film.scale.copy(on.scale);
    film.quaternion.copy(on.quaternion);
    s.sleeve.set(Math.min(ease(0, SLIDE.over * 0.8), 1 - ease(SLIDE.in + 0.12, SLIDE.end)), THREE.MathUtils.clamp((s.time - SLIDE.in + 0.04) / 0.38, 0, 1));
    return s.time < SLIDE.end;
  }

  /** Scrolls a zone back to its start. */
  resetScroll(zoneId: string) {
    const z = this.zones.get(zoneId);
    if (z) z.scroll = 0;
  }

  dispose() {
    this.disposed = true;
    for (const c of this.cleanups) c();
    this.cleanups = [];
    if (this.longTimer) clearTimeout(this.longTimer);
    if (this.hoverTimer) clearTimeout(this.hoverTimer);
    this.unpin();
    this.previewEl?.remove();
    this.previewEl = null;
    for (const z of this.zones.values()) for (const e of z.ents.values()) this.disposeEnt(e);
    for (const e of this.flyers) this.disposeEnt(e);
    for (const s of this.slides) this.endSlide(s);
    this.slides = [];
    if (this.drag) this.disposeEnt(this.drag.ghost);
    this.zones.clear();
    this.flyers = [];
    this.drag = null;
    this.press = null;
    this.queue = [];
  }

  // ------------------------------------------------------------------ entities

  private makeEnt(card: CardDef, zone: string | null, key: string): Ent {
    const ent: Ent = {
      zone,
      key,
      card,
      obj: null,
      disposed: false,
      cx: 0,
      cy: 0,
      w: 60,
      hidden: false,
      showAt: 0,
      badgeText: '',
      badge: null,
      zoom: null,
      sticker: null,
      stickerMesh: null,
      dim: false,
      glow: null,
      glowColor: null,
      pos: new THREE.Vector3(),
      scale: 0.01,
      rx: 0,
      ry: 0,
      tz: 0,
      rz: 0,
      depth: 0,
      placed: false,
      faceDown: false,
    };
    // Loose cards (dragged, flying) and slot cards jump ahead of long collection strips.
    const z = zone ? this.zones.get(zone) : null;
    if (z && (z.layout.kind === 'strip' || z.layout.kind === 'grid')) this.queue.push(ent);
    else this.queue.unshift(ent);
    this.pump();
    return ent;
  }

  /** Loads face textures a few at a time (each needs its full-size art decoded first). */
  private pump() {
    while (this.loading < LOAD_CONCURRENCY && this.queue.length) {
      const ent = this.queue.shift()!;
      if (ent.disposed) continue;
      this.loading++;
      const z = ent.zone ? this.zones.get(ent.zone) : undefined;
      const sharp = !!z && 'sharp' in z.layout && !!z.layout.sharp;
      (sharp ? getCardFaceSharp(ent.card) : getCardFaceSmall(ent.card))
        .then((canvas) => {
          if (ent.disposed || this.disposed) return;
          ent.obj = createCardObject(canvas, this.handlers.backFor?.(ent.zone ?? null) ?? this.ctx.cardBack, this.ctx.anisotropy, sideColor(ent.card.rarity), foilOf(ent.card.rarity), { sharp, glass: faceIsGlass(ent.card) });
          ent.obj.group.visible = false;
          this.ctx.stage.scene.add(ent.obj.group);
          const text = ent.badgeText;
          ent.badgeText = '';
          this.setBadge(ent, text);
          this.setSticker(ent, ent.sticker);
          this.applyDim(ent);
          if (isCompact(z)) {
            ent.zoom = new THREE.Sprite(zoomMaterial());
            ent.zoom.renderOrder = 10;
            ent.obj.group.add(ent.zoom);
          }
          if (ent.glow) ent.obj.group.add(ent.glow);
        })
        .catch(() => {
          /* missing art: the card just doesn't show */
        })
        .finally(() => {
          this.loading--;
          this.pump();
        });
    }
  }

  private disposeEnt(e: Ent) {
    e.disposed = true;
    e.badge?.material.dispose();
    e.stickerMesh?.geometry.dispose();
    e.stickerMesh?.material.dispose();
    e.obj?.dispose();
    e.obj = null;
  }

  private setBadge(e: Ent, text: string) {
    if (text === e.badgeText) return;
    e.badgeText = text;
    if (!e.obj) return;
    if (!text) {
      e.badge?.removeFromParent();
      e.badge?.material.dispose();
      e.badge = null;
      return;
    }
    if (!e.badge) {
      e.badge = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false, transparent: true }));
      e.badge.renderOrder = 10;
      e.badge.scale.set(1.0, 0.5, 1);
      e.badge.position.set(CARD_W / 2 - 0.5, CARD_H / 2 - 0.32, 0.05);
      e.obj.group.add(e.badge);
    }
    e.badge.material.map = badgeTexture(text);
    e.badge.material.needsUpdate = true;
  }

  /** Puts a picture on the card's face, or takes it off. Before the card has loaded it waits for it. */
  private setSticker(e: Ent, s: Sticker | null) {
    if (e.stickerMesh && s && e.sticker?.id === s.id) return;
    e.sticker = s;
    if (!e.obj) return;
    e.stickerMesh?.removeFromParent();
    e.stickerMesh?.geometry.dispose();
    e.stickerMesh?.material.dispose();
    e.stickerMesh = null;
    if (!s) return;
    const { left, top, width, height } = s.box;
    // Just over the face, and drawn after its foil.
    const mat = new THREE.MeshBasicMaterial({ map: stickerTexture(s), transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    e.stickerMesh = new THREE.Mesh(new THREE.PlaneGeometry(CARD_W * width, CARD_H * height), mat);
    e.stickerMesh.position.set(CARD_W * (left + width / 2 - 0.5), CARD_H * (0.5 - top - height / 2), CARD_T / 2 + 0.004);
    e.stickerMesh.renderOrder = 2;
    e.obj.group.add(e.stickerMesh);
    this.applyDim(e);
  }

  /** Adds or removes the pulsing outline (TableItem.glow). Before the card has loaded it waits for it. */
  private setGlow(e: Ent, color: GlowColor | null) {
    if (color === e.glowColor) return;
    e.glow?.removeFromParent();
    e.glow = null;
    e.glowColor = color;
    if (!color) return;
    e.glow = new THREE.Mesh(glowGeometry(), glowMaterial(color));
    e.glow.position.z = -CARD_T * 2;
    e.obj?.group.add(e.glow);
  }

  private setDim(e: Ent, dim: boolean) {
    if (dim === e.dim) return;
    e.dim = dim;
    this.applyDim(e);
  }

  private applyDim(e: Ent) {
    e.obj?.group.traverse((o) => {
      if (o === e.glow) return;
      const m = (o as THREE.Mesh).material;
      if (m instanceof THREE.MeshBasicMaterial) m.color.setScalar(e.dim ? 0.32 : 1);
    });
  }

  // ------------------------------------------------------------------ layout

  layout() {
    if (this.disposed) return;
    const stage = this.ctx.stage;
    const midY = window.innerHeight / 2;
    this.upp = (stage.screenToWorld(200, midY).x - stage.screenToWorld(100, midY).x) / 100;
    for (const z of this.zones.values()) {
      z.rect = z.el.getBoundingClientRect();
      const ents = z.items.map((i) => z.ents.get(i.key)!).filter(Boolean);
      const L = z.layout;
      if (L.kind === 'grid') this.layoutGrid(z, ents, L.minCols ?? 4, L.maxCardW ?? 150);
      else if (L.kind === 'strip') this.layoutStrip(z, ents);
      else if (L.kind === 'fan') this.layoutFan(z, ents);
      else if (L.kind === 'slot') {
        z.axis = null;
        z.max = 0;
        const w = Math.max(10, Math.min(z.rect.width - 8, (z.rect.height - 8) / ASPECT));
        for (const e of ents) {
          e.w = w;
          e.cx = z.rect.width / 2;
          e.cy = z.rect.height / 2;
        }
      } else {
        z.axis = null;
        z.max = 0;
      }
      z.scroll = clamp(z.scroll, 0, z.max);
    }
  }

  private layoutGrid(z: Zone, ents: Ent[], minCols: number, maxW: number) {
    z.axis = 'y';
    const dw = z.rect.width - PAD * 2;
    const dh = z.rect.height - PAD * 2;
    let cols = Math.max(minCols, Math.ceil((dw + GAP) / (maxW + GAP)));
    for (; cols < 14; cols++) {
      const w = (dw - GAP * (cols - 1)) / cols;
      const rows = Math.ceil(Math.max(1, ents.length) / cols);
      if (rows * w * ASPECT + (rows - 1) * GAP <= dh || w < 52) break;
    }
    const w = (dw - GAP * (cols - 1)) / cols;
    const h = w * ASPECT;
    ents.forEach((e, i) => {
      e.w = w;
      e.cx = PAD + (i % cols) * (w + GAP) + w / 2;
      e.cy = PAD + Math.floor(i / cols) * (h + GAP) + h / 2;
    });
    const rows = Math.ceil(ents.length / cols);
    z.max = Math.max(0, PAD * 2 + rows * h + Math.max(0, rows - 1) * GAP - z.rect.height);
  }

  /** A held hand: cards on a shallow arc, tilted outward, overlapping when there are many. */
  private layoutFan(z: Zone, ents: Ent[]) {
    z.axis = null;
    z.max = 0;
    const n = ents.length;
    const h = Math.max(40, z.rect.height - PAD);
    const w = h / ASPECT;
    const step = n > 1 ? Math.min(w * 0.78, (z.rect.width - PAD * 2 - w) / (n - 1)) : 0;
    const spreadDeg = Math.min(5.5, 34 / Math.max(1, n));
    ents.forEach((e, i) => {
      const off = i - (n - 1) / 2;
      e.w = w;
      e.cx = z.rect.width / 2 + off * step;
      // Outer cards sit a little lower, like a hand held up.
      e.cy = PAD / 2 + h / 2 + off * off * h * 0.018;
      e.tz = -THREE.MathUtils.degToRad(off * spreadDeg);
      e.depth = i * 0.004;
    });
  }

  private layoutStrip(z: Zone, ents: Ent[]) {
    if (z.rect.width >= z.rect.height && !isCompact(z)) {
      z.axis = 'x';
      const h = z.rect.height - PAD * 2;
      const w = h / ASPECT;
      ents.forEach((e, i) => {
        e.w = w;
        e.cx = PAD + i * (w + GAP) + w / 2;
        e.cy = PAD + h / 2;
      });
      z.max = Math.max(0, PAD * 2 + ents.length * w + Math.max(0, ents.length - 1) * GAP - z.rect.width);
    } else {
      z.axis = 'y';
      const minW = (z.layout.kind === 'strip' && z.layout.minCardW) || 96;
      const cols = Math.max(1, Math.min(isCompact(z) ? 14 : 6, Math.floor((z.rect.width - PAD * 2 + GAP) / (minW + GAP))));
      const w = (z.rect.width - PAD * 2 - GAP * (cols - 1)) / cols;
      const h = w * ASPECT;
      ents.forEach((e, i) => {
        e.w = w;
        e.cx = PAD + (i % cols) * (w + GAP) + w / 2;
        e.cy = PAD + Math.floor(i / cols) * (h + GAP) + h / 2;
      });
      const rows = Math.ceil(ents.length / cols);
      z.max = Math.max(0, PAD * 2 + rows * h + Math.max(0, rows - 1) * GAP - z.rect.height);
    }
  }

  private screenPos(e: Ent): { x: number; y: number; w: number } {
    if (e.fly) return { x: e.fly.x, y: e.fly.y, w: e.fly.w };
    const z = e.zone ? this.zones.get(e.zone) : null;
    if (!z) return { x: e.cx, y: e.cy, w: e.w };
    const sx = z.axis === 'x' ? z.scroll : 0;
    const sy = z.axis === 'y' ? z.scroll : 0;
    return { x: z.rect.left + e.cx - sx, y: z.rect.top + e.cy - sy, w: e.w };
  }

  private inView(z: Zone, e: Ent, p: { x: number; y: number }): boolean {
    if (z.clip) return p.y + (e.w * ASPECT) / 2 >= z.rect.top && p.y - (e.w * ASPECT) / 2 <= z.rect.bottom;
    if (z.axis === 'y') return p.y >= z.rect.top - 4 && p.y <= z.rect.bottom + 4;
    if (z.axis === 'x') return p.x >= z.rect.left - e.w && p.x <= z.rect.right + e.w;
    return true;
  }

  /** Compact zones: the count and the magnifier in the card's bottom corners, and nothing drawn outside the zone. */
  private dressCompact(z: Zone, e: Ent) {
    const px = CARD_W / e.w;
    const edge = px * 2;
    if (e.badge) {
      const h = countHeight(e.w) * px;
      e.badge.scale.set(h * 2, h, 1);
      e.badge.position.set(-CARD_W / 2 + h + edge, -CARD_H / 2 + h / 2 + edge, 0.05);
    }
    if (e.zoom) {
      const d = zoomSize(e.w) * px;
      e.zoom.scale.set(d, d, 1);
      e.zoom.position.set(CARD_W / 2 - d / 2 - edge, -CARD_H / 2 + d / 2 + edge, 0.05);
    }
    e.obj?.group.traverse((o) => {
      o.onBeforeRender = z.clip!.before;
      o.onAfterRender = z.clip!.after;
    });
  }

  /** Is this point on the card's magnifier? */
  private onZoom(z: Zone, e: Ent, x: number, y: number): boolean {
    if (!isCompact(z) || e.faceDown) return false;
    const p = this.screenPos(e);
    const d = zoomSize(p.w) + 4;
    return x >= p.x + p.w / 2 - d && y >= p.y + (p.w * ASPECT) / 2 - d;
  }

  // ------------------------------------------------------------------ frame

  private frame(dt: number, t: number) {
    this.time = t;
    for (const m of outlineMats.values()) m.opacity = 0.55 + 0.45 * Math.sin(t * 4.2);
    const stage = this.ctx.stage;
    const camZ = stage.camera.position.z;

    for (const z of this.zones.values()) {
      if (this.press?.zone === z && this.press.mode === 'scroll') continue;
      if (Math.abs(z.vel) > 1) {
        z.scroll = clamp(z.scroll + z.vel * dt, 0, z.max);
        z.vel *= Math.exp(-dt * 4.5);
      }
    }

    const step = (e: Ent, lifted: boolean) => {
      const g = e.obj?.group;
      if (!g) return;
      let p: { x: number; y: number; w: number };
      let zDepth = 0;
      let visible = !e.hidden && t >= e.showAt;
      if (lifted && this.press) {
        p = { x: this.press.x, y: this.press.y - 10, w: e.w * 1.12 };
        zDepth = DRAG_Z;
      } else {
        p = this.screenPos(e);
        const z = e.zone ? this.zones.get(e.zone) : null;
        if (!z || e.fly) zDepth = 0.25;
        else {
          visible &&= this.inView(z, e, p);
          zDepth = e.depth;
          if (e.lift) {
            p = { x: p.x, y: p.y - e.lift.dy, w: p.w * e.lift.s };
            zDepth += 0.15;
          }
          // The hovered (or held) card rises: out of the fan and straight, or just a little elsewhere.
          if (e === this.hover) {
            p = z.layout.kind === 'fan' ? { x: p.x, y: p.y - p.w * ASPECT * 0.2, w: p.w * 1.1 } : { x: p.x, y: p.y, w: p.w * 1.05 };
            zDepth += 0.08;
          }
        }
      }
      g.visible = visible;
      if (!visible && e.placed) return;
      const home = !lifted && e.zone ? this.zones.get(e.zone) : null;
      if (home?.clip) this.dressCompact(home, e);
      const world = stage.screenToWorld(p.x, p.y, zDepth);
      const scale = (p.w * this.upp * ((camZ - zDepth) / camZ)) / CARD_W;
      if (!e.placed) {
        e.pos.copy(world);
        e.scale = e.fly || lifted ? scale : scale * 0.6;
        e.placed = true;
      }
      const k = 1 - Math.exp(-dt * (lifted ? 32 : 14));
      e.pos.lerp(world, k);
      e.scale += (scale - e.scale) * k;
      // A lifted card leans with the pointer's motion, like a card held between fingers.
      const trx = lifted && this.press ? THREE.MathUtils.clamp(this.press.vy * 0.0006, -0.45, 0.45) : 0;
      const try_ = lifted && this.press ? THREE.MathUtils.clamp(this.press.vx * 0.0006, -0.45, 0.45) : 0;
      e.rx += (trx - e.rx) * (1 - Math.exp(-dt * 10));
      e.ry += (try_ + (e.faceDown ? Math.PI : 0) - e.ry) * (1 - Math.exp(-dt * 10));
      const tz = lifted || e.fly || e === this.hover || !e.zone ? 0 : e.tz;
      e.rz += (tz - e.rz) * (1 - Math.exp(-dt * 12));
      g.position.copy(e.pos);
      // A hit card shakes (not eased, or the shake would smooth away).
      if (e.shakeUntil && t < e.shakeUntil) g.position.x += Math.sin(t * 70) * p.w * this.upp * 0.07 * Math.min(1, (e.shakeUntil - t) * 3);
      g.scale.setScalar(e.scale);
      g.rotation.set(e.rx, e.ry, e.rz);
    };

    for (const z of this.zones.values()) for (const e of z.ents.values()) step(e, false);
    for (const e of this.flyers) step(e, false);
    if (this.drag) step(this.drag.ghost, true);
    this.slides = this.slides.filter((s) => {
      if (this.stepSlide(s, dt)) return true;
      this.endSlide(s);
      return false;
    });

    if (this.press && performance.now() - this.press.lastT > 40) {
      this.press.vx *= Math.exp(-dt * 10);
      this.press.vy *= Math.exp(-dt * 10);
    }

    this.flyers = this.flyers.filter((f) => {
      if (f.fly && t < f.fly.until) return true;
      this.disposeEnt(f);
      return false;
    });
  }

  // ------------------------------------------------------------------ input

  private itemOf(z: Zone, e: Ent): TableItem | undefined {
    return z.items.find((i) => i.key === e.key);
  }

  private hit(z: Zone, x: number, y: number): Ent | null {
    // In layout order; overlapping fan cards are tested top (last) first.
    const ents = z.items.map((i) => z.ents.get(i.key)).filter((e): e is Ent => !!e);
    if (z.layout.kind === 'fan') ents.reverse();
    for (const e of ents) {
      if (e.hidden) continue;
      const p = this.screenPos(e);
      if (!this.inView(z, e, p)) continue;
      if (Math.abs(x - p.x) <= p.w / 2 && Math.abs(y - p.y) <= (p.w * ASPECT) / 2) return e;
    }
    return null;
  }

  private zoneAt(x: number, y: number): Zone | null {
    let found: Zone | null = null;
    for (const z of this.zones.values()) {
      const r = z.rect;
      if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
      // The smallest zone wins (a slot drawn over a bigger area).
      if (!found || r.width * r.height < found.rect.width * found.rect.height) found = z;
    }
    return found;
  }

  private onDown(e: PointerEvent, z: Zone) {
    if (this.press || this.drag) return;
    sfx.unlock();
    const now = performance.now();
    this.press = {
      id: e.pointerId,
      zone: z,
      ent: this.hit(z, e.clientX, e.clientY),
      touch: e.pointerType !== 'mouse',
      x0: e.clientX,
      y0: e.clientY,
      x: e.clientX,
      y: e.clientY,
      t0: now,
      vx: 0,
      vy: 0,
      lastT: now,
      mode: 'pending',
      previewed: false,
    };
    z.el.setPointerCapture(e.pointerId);
    z.vel = 0;
    const fan = previewable(z);
    if (!this.press.touch) this.hidePreview();
    if ((this.press.touch || isCompact(z)) && this.press.ent) {
      if (fan && !this.press.ent.faceDown) {
        // Hold to read: the card rises and its large copy shows while held.
        const ent = this.press.ent;
        this.longTimer = setTimeout(() => {
          if (this.press?.mode !== 'pending') return;
          this.press.previewed = true;
          this.hover = ent;
          this.showPreview(ent.card);
        }, isCompact(z) ? COMPACT_HOLD : PREVIEW_HOLD);
      } else {
        this.longTimer = setTimeout(() => {
          if (this.press?.mode === 'pending') this.pickUp();
        }, LONG_PRESS);
      }
    }
  }

  private onMove(e: PointerEvent, z: Zone) {
    const p = this.press;
    if (!p && e.pointerType === 'mouse' && previewable(z) && !this.drag) {
      this.setHover(this.hit(z, e.clientX, e.clientY));
      return;
    }
    if (!p || e.pointerId !== p.id) return;
    const now = performance.now();
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    const dt = Math.max(1, now - p.lastT) / 1000;
    p.vx = p.vx * 0.6 + (dx / dt) * 0.4;
    p.vy = p.vy * 0.6 + (dy / dt) * 0.4;
    p.x = e.clientX;
    p.y = e.clientY;
    p.lastT = now;

    const axis = p.zone.axis;
    if (p.mode === 'pending') {
      const tx = p.x - p.x0;
      const ty = p.y - p.y0;
      if (Math.hypot(tx, ty) < DRAG_START) return;
      this.clearLong();
      if (p.previewed || this.previewEl?.classList.contains('show')) {
        p.previewed = false;
        this.setHover(null);
      }
      const alongAxis = axis === 'x' ? Math.abs(tx) > Math.abs(ty) : axis === 'y' ? Math.abs(ty) > Math.abs(tx) : false;
      const canScroll = p.zone.max > 0;
      // Mouse: dragging a card always picks it up. Touch: a swipe along the scroll direction scrolls,
      // a swipe across it (or any swipe when there's nothing to scroll) picks the card up.
      if (p.ent && (!p.touch || !canScroll || !alongAxis)) this.pickUp();
      else if (axis) p.mode = 'scroll';
      else return;
    }
    if (p.mode === 'scroll' && axis) {
      p.zone.scroll = clamp(p.zone.scroll - (axis === 'x' ? dx : dy), 0, p.zone.max);
    } else if (p.mode === 'drag') {
      this.updateHover();
    }
  }

  private onUp(e: PointerEvent, cancelled = false) {
    const p = this.press;
    if (!p || e.pointerId !== p.id) return;
    this.clearLong();
    if (p.zone.el.hasPointerCapture(e.pointerId)) p.zone.el.releasePointerCapture(e.pointerId);
    if (p.previewed) {
      // Held to read it: letting go closes the large copy and doesn't play the card.
      this.setHover(null);
    } else if (p.mode === 'drag') {
      this.drop(cancelled);
    } else if (p.mode === 'scroll') {
      p.zone.vel = -(p.zone.axis === 'x' ? p.vx : p.vy);
    } else if (!cancelled && p.ent && performance.now() - p.t0 < TAP_TIME) {
      if (this.onZoom(p.zone, p.ent, p.x0, p.y0)) this.pin(p.ent.card);
      else this.tap(p.zone, p.ent);
    }
    this.press = null;
    this.clearHover();
  }

  private clearLong() {
    if (this.longTimer) clearTimeout(this.longTimer);
    this.longTimer = null;
  }

  private pickUp() {
    const p = this.press;
    if (!p?.ent || this.drag) return;
    const src = p.ent;
    const item = this.itemOf(p.zone, src);
    if (!item) return;
    const ok = this.handlers.canLift?.(p.zone.id, item) ?? true;
    if (ok !== true) {
      this.handlers.notify?.(ok);
      haptic([8, 40, 8]);
      p.mode = p.zone.axis ? 'scroll' : 'pending';
      if (!p.zone.axis) this.press = { ...p, ent: null };
      return;
    }
    p.mode = 'drag';
    this.setHover(null);
    haptic(12);
    sfx.flick();
    const ghost = this.makeEnt(src.card, null, '');
    this.setSticker(ghost, src.sticker);
    ghost.w = src.w;
    ghost.pos.copy(src.pos);
    ghost.scale = src.scale;
    ghost.placed = true;
    const look = this.handlers.lifted?.(p.zone.id, item);
    if (look?.hide) src.hidden = true;
    if (look?.badge !== undefined) this.setBadge(src, look.badge);
    this.drag = { ghost, from: p.zone, src, item };
    this.updateHover();
  }

  private clearHover() {
    for (const z of this.zones.values()) z.el.classList.remove('drop-ok', 'drop-bad', 'drop-remove');
  }

  private updateHover() {
    const d = this.drag;
    const p = this.press;
    if (!d || !p) return;
    this.clearHover();
    const to = this.zoneAt(p.x, p.y);
    const r = this.handlers.check?.(d.from.id, d.item, to?.id ?? null) ?? null;
    if (!to || r === null) return;
    to.el.classList.add(r === 'ok' ? 'drop-ok' : r === 'remove' ? 'drop-remove' : 'drop-bad');
  }

  /** Restores a lifted source card's look (unless setItems already replaced it). */
  private restoreSource(d: { from: Zone; src: Ent }) {
    d.src.hidden = false;
    const item = this.itemOf(d.from, d.src);
    if (item) this.setBadge(d.src, item.badge ?? '');
  }

  private drop(cancelled: boolean) {
    const d = this.drag;
    const p = this.press;
    if (!d || !p) return;
    this.drag = null;
    const to = this.zoneAt(p.x, p.y);
    let outcome: Outcome = null;
    this.fresh.clear();
    if (!cancelled && to !== d.from) outcome = this.handlers.drop?.(d.from.id, d.item, to?.id ?? null) ?? null;
    if (!d.src.disposed) this.restoreSource(d);
    this.land(d.ghost, outcome, d.src);
    this.handlers.dragEnd?.();
  }

  private tap(z: Zone, ent: Ent) {
    const item = this.itemOf(z, ent);
    if (!item || !this.handlers.tap) return;
    // The copy starts where the tapped card is now, before the zones change.
    const flyer = this.makeEnt(ent.card, null, '');
    this.setSticker(flyer, ent.sticker);
    flyer.pos.copy(ent.pos);
    flyer.scale = ent.scale;
    flyer.w = ent.w;
    flyer.placed = true;
    flyer.fly = { ...this.screenPos(ent), until: Infinity };
    this.fresh.clear();
    const outcome = this.handlers.tap(z.id, item);
    if (!outcome) {
      this.disposeEnt(flyer);
      return;
    }
    this.land(flyer, outcome, null);
  }

  /** Sends a loose card to where it landed, off screen, or back to its source. */
  private land(e: Ent, outcome: Outcome, back: Ent | null) {
    let target: Ent | undefined;
    if (outcome && typeof outcome === 'object' && 'x' in outcome) {
      e.fly = { x: outcome.x, y: outcome.y, w: e.w * 0.35, until: this.time + FLY_TIME };
      e.zone = null;
      this.fresh.clear();
      if (!this.flyers.includes(e)) this.flyers.push(e);
      return;
    }
    if (outcome && outcome !== 'away') {
      target = this.zones.get(outcome.zone)?.ents.get(outcome.key);
      if (target && this.fresh.has(target)) target.showAt = this.time + FLY_TIME * 0.9;
      sfx.place();
      haptic(8);
      if (outcome.slide && this.slideInto(e, outcome)) {
        this.fresh.clear();
        return;
      }
    } else if (outcome === 'away') {
      sfx.whoosh();
      haptic(6);
    } else if (back && !back.disposed) {
      target = back;
    }
    this.fresh.clear();
    if (target) {
      const p = this.screenPos(target);
      e.fly = { x: p.x, y: p.y, w: p.w, until: this.time + FLY_TIME };
    } else {
      e.fly = { x: e.fly?.x ?? this.press?.x ?? window.innerWidth / 2, y: window.innerHeight + 220, w: e.w, until: this.time + FLY_TIME };
    }
    e.zone = null;
    if (!this.flyers.includes(e)) this.flyers.push(e);
  }
  // ------------------------------------------------------------------ hover and the large reading copy

  private setHover(ent: Ent | null) {
    if (ent?.faceDown) ent = null;
    if (ent === this.hover && (ent || !this.previewEl?.classList.contains('show'))) return;
    this.hover = ent;
    if (this.hoverTimer) clearTimeout(this.hoverTimer);
    this.hoverTimer = null;
    if (!ent) {
      this.hidePreview();
      return;
    }
    if (ent.zone && isCompact(this.zones.get(ent.zone))) return;
    this.hoverTimer = setTimeout(() => this.showPreview(ent.card), HOVER_DELAY);
  }

  /**
   * A large copy of the card in the middle of the screen, drawn in HTML above everything (the 3D
   * canvas is behind the screens, so a 3D copy would be hidden by the enemy and the doll).
   */
  private showPreview(card: CardDef) {
    if (this.previewKey === card.id && this.previewEl?.classList.contains('show')) return;
    const token = ++this.previewToken;
    this.previewKey = card.id;
    void getCardFace(card).then((face) => {
      if (token !== this.previewToken || this.disposed) return;
      let el = this.previewEl;
      if (!el) {
        el = document.createElement('div');
        el.className = 'card-preview';
        el.innerHTML = `<canvas></canvas><button type="button" class="btn small">${html('common.close')}</button>`;
        // Only a tap that starts here closes it: the click of the tap that opened it can land here too (touch).
        let pressed = false;
        el.addEventListener('pointerdown', () => (pressed = true));
        el.addEventListener('click', (e) => {
          // detail 0: the Close button pressed with a key or a screen reader.
          if (pressed || e.detail === 0) this.unpin();
          pressed = false;
        });
        this.ctx.root.append(el);
        this.previewEl = el;
      }
      const canvas = el.querySelector('canvas')!;
      // Small cards need the largest copy that fits; over a battle or a doll it leaves room round it.
      const big = this.pinned || isCompact(this.press?.zone);
      el.classList.toggle('big', big);
      el.classList.toggle('pinned', this.pinned);
      const cssW = big ? Math.min(window.innerWidth * 0.9, 460, (window.innerHeight * 0.84) / ASPECT) : Math.min(window.innerWidth * 0.72, 380, (window.innerHeight * 0.62) / ASPECT);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssW * ASPECT * dpr);
      canvas.style.width = `${cssW}px`;
      canvas.style.height = `${cssW * ASPECT}px`;
      const g = canvas.getContext('2d')!;
      g.imageSmoothingQuality = 'high';
      g.drawImage(face, 0, 0, canvas.width, canvas.height);
      el.style.setProperty('--glow', RARITIES[card.rarity]?.color ?? '#ffffff');
      el.classList.remove('show');
      void el.offsetWidth;
      el.classList.add('show');
      this.handlers.preview?.(card);
    });
  }

  /** Opens the large copy to stay (the magnifier): a tap anywhere or Esc closes it. */
  private pin(card: CardDef) {
    this.pinned = true;
    window.addEventListener('keydown', this.onPinKey, true);
    this.showPreview(card);
  }

  private onPinKey = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      this.unpin();
    }
  };

  private unpin() {
    if (!this.pinned) return;
    this.pinned = false;
    window.removeEventListener('keydown', this.onPinKey, true);
    this.previewEl?.classList.remove('pinned');
    this.hover = null;
    this.hidePreview();
  }

  private hidePreview() {
    if (this.pinned) return;
    this.previewToken++;
    this.previewKey = '';
    if (this.previewEl?.classList.contains('show')) {
      this.previewEl.classList.remove('show');
      this.handlers.preview?.(null);
    }
  }
}


function clamp(v: number, lo: number, hi: number) {
  return Math.min(Math.max(v, lo), hi);
}
