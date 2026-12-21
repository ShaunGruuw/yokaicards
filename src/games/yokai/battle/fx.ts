/**
 * Battle particles: an attack's hit in its element (embers, splashes, leaves…) and a knock-out's
 * smoke, drawn on a canvas over the board. The pictures are Kenney's particle packs (CC0,
 * public/yokai/assets/fx/): white shapes, tinted here. Leaves are drawn in code.
 */
import { assetUrl, loadImage } from '../../../engine/cards/faceRenderer';
import { getElement } from '../elements';

const SPRITES = ['ring', 'dot', 'fire1', 'fire2', 'flame1', 'flame2', 'glow', 'smoke1', 'smoke2', 'star', 'streak', 'twirl', 'scratch', 'puff1', 'puff2', 'puff3'] as const;
type Sprite = (typeof SPRITES)[number] | 'leaf';

/** Distances are in card widths, times in seconds, angles in radians. */
interface Particle {
  img: Sprite;
  color: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Size at the start and end of its life. */
  from: number;
  to: number;
  life: number;
  delay: number;
  alpha: number;
  gravity: number;
  /** Share of its speed lost a second. */
  drag: number;
  rot: number;
  spin: number;
  /** Turns its direction of travel (a swirl). */
  curl: number;
  /** Adds light (fire, magic) instead of covering (smoke, leaves). */
  light: boolean;
  /** Points the way it travels. */
  aim: boolean;
  /** Flips over as it falls (a leaf). */
  flip: number;
}

interface Burst {
  x: number;
  y: number;
  /** A card's width, in px. */
  unit: number;
  at: number;
  last: number;
  parts: Particle[];
}

const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)');
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];
const times = (n: number, make: (i: number) => Particle) => Array.from({ length: n }, (_, i) => make(i));

function part(img: Sprite, color: string, p: Partial<Particle>): Particle {
  return { img, color, x: 0, y: 0, vx: 0, vy: 0, from: 0.3, to: 0.3, life: 0.6, delay: 0, alpha: 1, gravity: 0, drag: 0, rot: 0, spin: 0, curl: 0, light: true, aim: false, flip: 0, ...p };
}

/** A particle flying out from the middle at an angle (0 = right, -π/2 = up). */
function out(img: Sprite, color: string, angle: number, speed: number, p: Partial<Particle>): Particle {
  return part(img, color, { x: Math.cos(angle) * 0.12, y: Math.sin(angle) * 0.12, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, ...p });
}

const TAU = Math.PI * 2;
/** An angle in a fan around straight up. */
const upward = (spread: number) => -Math.PI / 2 + rand(-spread, spread);

function fire(): Particle[] {
  const hot = ['#ffd870', '#ff9a2e', '#ff5a1a'];
  return [
    part('glow', '#ff8a2a', { from: 1, to: 2.6, life: 0.5 }),
    ...times(5, () => part(pick(['fire1', 'fire2']), pick(hot), { x: rand(-0.2, 0.2), y: rand(-0.2, 0.3), from: 0.9, to: 2, life: rand(0.35, 0.6), rot: rand(0, TAU), spin: rand(-2, 2) })),
    // Tongues of flame licking up the card.
    ...times(18, () => part(pick(['flame1', 'flame2']), pick(hot), { x: rand(-0.5, 0.5), y: rand(-0.1, 0.65), vy: rand(-2, -0.9), from: rand(0.6, 1), to: 0.15, life: rand(0.45, 0.85), delay: rand(0, 0.35), alpha: 0.85 })),
    // Embers.
    ...times(30, () => out('dot', pick(hot), rand(0, TAU), rand(0.8, 3), { from: rand(0.08, 0.2), to: 0.02, life: rand(0.6, 1.2), gravity: -1.4, drag: 1.5 })),
    ...times(5, () => part(pick(['smoke1', 'smoke2']), '#4a403c', { x: rand(-0.35, 0.35), y: rand(-0.2, 0.3), vy: rand(-0.9, -0.5), from: 0.6, to: 1.4, life: rand(0.9, 1.3), delay: rand(0.2, 0.45), alpha: 0.45, rot: rand(0, TAU), spin: rand(-0.5, 0.5), light: false })),
  ];
}

function water(): Particle[] {
  const blues = ['#e8fbff', '#8fdcff', '#3fa9ff'];
  return [
    part('glow', '#4fb4ff', { from: 1, to: 2.4, life: 0.45 }),
    ...times(2, (i) => part('ring', '#4fa8ff', { from: 0.3, to: 1.9 + i * 0.6, life: 0.6, delay: i * 0.18, alpha: 0.55 })),
    ...times(5, () => part(pick(['puff1', 'puff2', 'puff3']), '#6fbcf0', { x: rand(-0.3, 0.3), y: rand(-0.2, 0.3), vy: rand(-0.6, 0), from: 0.5, to: 1.3, life: rand(0.4, 0.65), alpha: 0.5, rot: rand(0, TAU), light: false })),
    // The splash: up and out, then down.
    ...times(34, () => out('streak', pick(blues), upward(1.25), rand(1.6, 4), { from: rand(0.4, 0.8), to: 0.15, life: rand(0.6, 1), gravity: 6, aim: true })),
    ...times(26, () => out('dot', pick(blues), rand(0, TAU), rand(0.8, 3), { from: rand(0.1, 0.26), to: 0.05, life: rand(0.5, 1), gravity: 5 })),
    // Bubbles after it.
    ...times(8, () => part('ring', '#d8f6ff', { x: rand(-0.5, 0.5), y: rand(0, 0.6), vy: rand(-0.9, -0.4), from: 0.06, to: rand(0.14, 0.24), life: rand(0.6, 1), delay: rand(0.25, 0.5) })),
  ];
}

function wood(): Particle[] {
  const greens = ['#7ccf4a', '#4ea637', '#a8d94f', '#2f7f3a'];
  return [
    part('glow', '#7fe05a', { from: 1, to: 2.3, life: 0.45, alpha: 0.9 }),
    part('scratch', '#eaffd0', { from: 1.3, to: 1.7, life: 0.3 }),
    ...times(3, (i) => part('twirl', '#a6f070', { from: 0.8, to: 2 + i * 0.3, life: 0.65, delay: i * 0.06, rot: (i * TAU) / 3, spin: 9, alpha: 0.9 })),
    // Leaves caught in the whirl.
    ...times(30, () =>
      out('leaf', pick(greens), rand(0, TAU), rand(1.2, 3.4), { from: rand(0.16, 0.3), to: rand(0.14, 0.24), life: rand(0.8, 1.4), delay: rand(0, 0.15), gravity: 0.9, drag: 1.8, curl: rand(2, 4.5), rot: rand(0, TAU), spin: rand(-6, 6), flip: rand(4, 10), light: false }),
    ),
    ...times(12, () => out('dot', '#d8ff9a', rand(0, TAU), rand(0.5, 1.8), { from: 0.12, to: 0.02, life: rand(0.5, 0.9), drag: 1 })),
  ];
}

/** Any other element: a slash, a ring and sparks in its colour. */
function plain(color: string): Particle[] {
  return [
    part('glow', color, { from: 1, to: 2.3, life: 0.45 }),
    part('star', '#ffffff', { from: 1.8, to: 0.4, life: 0.3, spin: 2 }),
    part('scratch', '#ffffff', { from: 1.3, to: 1.7, life: 0.3 }),
    part('ring', color, { from: 0.3, to: 2, life: 0.5 }),
    ...times(24, () => out(pick(['streak', 'dot']), color, rand(0, TAU), rand(1, 3.4), { from: rand(0.15, 0.4), to: 0.04, life: rand(0.4, 0.8), drag: 2, aim: true })),
  ];
}

const HITS: Record<string, () => Particle[]> = { Fire: fire, Water: water, Wood: wood };

function smoke(): Particle[] {
  return [
    part('ring', '#ffffff', { from: 0.4, to: 2.6, life: 0.6, alpha: 0.8 }),
    ...times(14, (i) => out(pick(['puff1', 'puff2', 'puff3']), pick(['#f3eee6', '#d8d2cc', '#b9b3b4']), (i / 14) * TAU + rand(-0.2, 0.2), rand(0.7, 1.8), { from: 0.5, to: rand(0.8, 1.2), life: rand(0.7, 1.1), drag: 2.2, alpha: 0.85, rot: rand(0, TAU), spin: rand(-1, 1), light: false })),
    ...times(5, () => part(pick(['smoke1', 'smoke2']), '#6f6a70', { x: rand(-0.3, 0.3), y: rand(-0.2, 0.3), vy: rand(-0.8, -0.3), from: 0.6, to: 1.4, life: rand(0.9, 1.3), delay: 0.15, alpha: 0.5, rot: rand(0, TAU), light: false })),
    ...times(12, () => out('star', '#fff2c0', rand(0, TAU), rand(1.2, 3), { from: rand(0.25, 0.5), to: 0.05, life: rand(0.5, 0.9), drag: 1.5, spin: rand(-4, 4) })),
  ];
}

/** A white leaf, pointing right, to be tinted like the other pictures. */
function leafPicture(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.moveTo(6, 48);
  ctx.bezierCurveTo(28, 14, 66, 18, 90, 48);
  ctx.bezierCurveTo(66, 78, 28, 82, 6, 48);
  ctx.fill();
  // The vein, cut out.
  ctx.globalCompositeOperation = 'destination-out';
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(6, 48);
  ctx.lineTo(80, 48);
  ctx.stroke();
  return c;
}

export class BattleFx {
  private canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d')!;
  private pictures = new Map<Sprite, CanvasImageSource & { width: number; height: number }>();
  private tinted = new Map<string, HTMLCanvasElement>();
  private bursts: Burst[] = [];
  private raf = 0;
  private gone = false;

  constructor(private host: HTMLElement) {
    this.canvas.className = 'bt3-particles';
    this.canvas.setAttribute('aria-hidden', 'true');
    host.append(this.canvas);
    this.pictures.set('leaf', leafPicture());
    for (const name of SPRITES) {
      // A picture that won't load is just left out.
      void loadImage(assetUrl(`assets/fx/${name}.webp`)).then((img) => this.pictures.set(name, img), () => undefined);
    }
  }

  /** An attack of this element lands on `target`. */
  hit(target: HTMLElement, element: string | null) {
    const make = element ? HITS[element] : undefined;
    this.burst(target, make ? make() : plain(getElement(element)?.color ?? '#ffe9b0'));
  }

  /** The yokai on `target` is knocked out. */
  knockOut(target: HTMLElement) {
    this.burst(target, smoke());
  }

  private burst(target: HTMLElement, parts: Particle[]) {
    if (this.gone || REDUCED_MOTION.matches) return;
    const r = target.getBoundingClientRect();
    const h = this.host.getBoundingClientRect();
    if (!r.width || !h.width) return;
    const now = performance.now();
    // A slot can be wider than its card: go by its height.
    const unit = Math.min(r.width, (r.height * 63) / 88);
    this.bursts.push({ x: r.left + r.width / 2 - h.left, y: r.top + r.height / 2 - h.top, unit, at: now, last: now, parts });
    if (!this.raf) this.raf = requestAnimationFrame(this.frame);
  }

  private picture(img: Sprite, color: string): HTMLCanvasElement | null {
    const key = img + color;
    const had = this.tinted.get(key);
    if (had) return had;
    const src = this.pictures.get(img);
    if (!src) return null;
    const c = document.createElement('canvas');
    c.width = src.width;
    c.height = src.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(src, 0, 0);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, c.width, c.height);
    this.tinted.set(key, c);
    return c;
  }

  private frame = (now: number) => {
    this.raf = 0;
    const { ctx, canvas } = this;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(this.host.clientWidth * dpr);
    const h = Math.round(this.host.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    for (const b of this.bursts) {
      const t = Math.max(0, (now - b.at) / 1000);
      const dt = Math.min(0.05, Math.max(0, (now - b.last) / 1000));
      b.last = now;
      b.parts = b.parts.filter((p) => t < p.delay + p.life);
      // Smoke and leaves first, light over them.
      for (const light of [false, true]) {
        ctx.globalCompositeOperation = light ? 'lighter' : 'source-over';
        for (const p of b.parts) {
          if (p.light !== light || t < p.delay) continue;
          this.move(p, dt);
          this.draw(b, p, (t - p.delay) / p.life, t, dpr);
        }
      }
    }
    this.bursts = this.bursts.filter((b) => b.parts.length);
    if (this.bursts.length && !this.gone) this.raf = requestAnimationFrame(this.frame);
    else ctx.clearRect(0, 0, w, h);
  };

  private move(p: Particle, dt: number) {
    const slow = Math.exp(-p.drag * dt);
    const turn = p.curl * dt;
    const vx = p.vx * Math.cos(turn) - p.vy * Math.sin(turn);
    const vy = p.vx * Math.sin(turn) + p.vy * Math.cos(turn);
    p.vx = vx * slow;
    p.vy = vy * slow + p.gravity * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.rot += p.spin * dt;
  }

  private draw(b: Burst, p: Particle, age: number, t: number, dpr: number) {
    const img = this.picture(p.img, p.color);
    if (!img) return;
    const { ctx } = this;
    const u = b.unit * dpr;
    // Sizes ease out: quick at first.
    const size = (p.from + (p.to - p.from) * (1 - (1 - age) * (1 - age))) * u;
    ctx.globalAlpha = p.alpha * Math.min(1, age / 0.08) * Math.min(1, (1 - age) / 0.5);
    // The streak picture stands upright.
    const rot = p.aim ? Math.atan2(p.vy, p.vx) + Math.PI / 2 : p.rot;
    const flip = p.flip ? Math.cos(t * p.flip) : 1;
    ctx.setTransform(Math.cos(rot) * flip, Math.sin(rot) * flip, -Math.sin(rot), Math.cos(rot), b.x * dpr + p.x * u, b.y * dpr + p.y * u);
    ctx.drawImage(img, -size / 2, -size / 2, size, size);
  }

  dispose() {
    this.gone = true;
    cancelAnimationFrame(this.raf);
    this.canvas.remove();
    this.bursts = [];
  }
}
