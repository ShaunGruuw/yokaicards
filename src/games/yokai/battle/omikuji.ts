/**
 * An omikuji draw in 3D: a hexagonal wooden box is shaken and tipped over, one numbered stick slides out of its hole,
 * and a paper slip unrolls with the fortune on it. Everything is drawn in code (no picture files). Like the dice
 * (`src/engine/scene/dice.ts`), it has its own canvas in an overlay, and only shows a result that's already decided.
 *
 *   const box = new OmikujiBox(overlayEl);
 *   await box.draw({ stick: 1, fortune: '大吉', name: 'Great Blessing', amount: '50', tone: 'great' });
 *   box.clear();
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export interface OmikujiSlip {
  /** The number on the stick, from 1. */
  stick: number;
  /** The fortune in large vertical letters: one to three kanji. */
  fortune: string;
  /** Under it, in the player's language. */
  name?: string;
  /** What it's worth, at the foot of the slip. */
  amount?: string;
  /** Great: red ink and falling petals. Good: red ink. Bad: black ink. */
  tone: 'great' | 'good' | 'bad';
}

const CAM_Z = 20;
const FOV = 30;
/** When each part starts and ends, in seconds. */
const SHAKE = [0.1, 0.8] as const;
const TIP = [0.75, 1.1] as const;
const SLIDE = [1.05, 1.4] as const;
const SHOW = [1.4, 1.75] as const;
const UNROLL = [1.65, 2.2] as const;

const SERIF = '"Yu Mincho", "Hiragino Mincho ProN", "Noto Serif JP", "Noto Serif CJK JP", serif';
const RED = '#b3261e';
const INK = '#231a17';

const BOX_R = 0.85;
const BOX_H = 2.7;
export const STICK_H = 2.1;
export const SLIP_W = 1.75;
export const SLIP_H = 3.5;
const ROLL_R = 0.13;

const part = (t: number, [from, to]: readonly [number, number]) => THREE.MathUtils.clamp((t - from) / (to - from), 0, 1);
const smooth = (t: number) => t * t * (3 - 2 * t);
const out = (t: number) => 1 - (1 - t) ** 3;

export function picture(w: number, h: number, paint: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  paint(c.getContext('2d')!);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Wood with its grain running up and down. */
export function wood(base: string, grain: string): THREE.CanvasTexture {
  return picture(256, 256, (g) => {
    g.fillStyle = base;
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = grain;
    for (let i = 0; i < 60; i++) {
      const x = Math.random() * 256;
      const bend = (Math.random() - 0.5) * 14;
      g.globalAlpha = 0.08 + Math.random() * 0.22;
      g.lineWidth = 0.6 + Math.random() * 2;
      g.beginPath();
      g.moveTo(x, 0);
      g.bezierCurveTo(x + bend, 85, x - bend, 170, x, 256);
      g.stroke();
    }
  });
}

/** Letters one under another, centred on x, filling the height from `top`. */
export function vertical(g: CanvasRenderingContext2D, text: string, x: number, top: number, height: number, most: number) {
  const letters = [...text];
  const step = height / letters.length;
  g.font = `bold ${Math.min(most, step * 0.95)}px ${SERIF}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  letters.forEach((l, i) => g.fillText(l, x, top + step * (i + 0.5)));
}

const DIGITS = '〇一二三四五六七八九';
/** 1–99 in kanji. */
function kanji(n: number): string {
  if (n < 10) return DIGITS[n];
  const tens = Math.floor(n / 10);
  return `${tens > 1 ? DIGITS[tens] : ''}十${n % 10 ? DIGITS[n % 10] : ''}`;
}

const signTexture = () =>
  picture(128, 384, (g) => {
    g.fillStyle = RED;
    g.fillRect(0, 0, 128, 384);
    g.strokeStyle = '#f3dca4';
    g.lineWidth = 5;
    g.strokeRect(9, 9, 110, 366);
    g.fillStyle = '#fff4dc';
    vertical(g, 'おみくじ', 64, 24, 336, 84);
  });

export const stickTexture = (n: number) =>
  picture(64, 512, (g) => {
    g.fillStyle = '#ecd29b';
    g.fillRect(0, 0, 64, 512);
    g.fillStyle = 'rgba(140, 95, 40, 0.18)';
    for (let x = 4; x < 64; x += 9) g.fillRect(x, 0, 2, 512);
    g.fillStyle = RED;
    g.fillRect(0, 0, 64, 70);
    g.fillStyle = INK;
    const text = `第${kanji(n)}番`;
    vertical(g, text, 32, 90, [...text].length * 56, 50);
  });

export function slipTexture(slip: OmikujiSlip): THREE.CanvasTexture {
  return picture(512, 1024, (g) => {
    const ink = slip.tone === 'bad' ? INK : RED;
    g.fillStyle = '#fbf4e2';
    g.fillRect(0, 0, 512, 1024);
    // Fibres in the paper.
    g.strokeStyle = '#b79f72';
    for (let i = 0; i < 90; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 1024;
      g.globalAlpha = 0.12 + Math.random() * 0.15;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (Math.random() - 0.5) * 60, y + (Math.random() - 0.5) * 60);
      g.stroke();
    }
    g.globalAlpha = 1;
    g.strokeStyle = ink;
    g.lineWidth = 8;
    g.strokeRect(26, 26, 460, 972);
    g.lineWidth = 2;
    g.strokeRect(40, 40, 432, 944);
    g.fillStyle = ink;
    g.fillRect(40, 40, 432, 104);
    g.fillStyle = '#fff8e8';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `bold 60px ${SERIF}`;
    g.fillText(`第${kanji(slip.stick)}番`, 256, 95);
    g.fillStyle = ink;
    vertical(g, slip.fortune, 256, 170, 520, 250);
    if (slip.name) {
      // Shrunk until it fits between the borders.
      let size = 58;
      do g.font = `bold ${size}px ${SERIF}`;
      while (g.measureText(slip.name).width > 400 && --size > 20);
      g.fillStyle = INK;
      g.fillText(slip.name, 256, 742);
    }
    if (slip.amount) {
      g.fillStyle = ink;
      g.fillRect(96, 796, 320, 3);
      g.font = `bold 140px ${SERIF}`;
      g.fillText(slip.amount, 256, 896);
    }
  });
}

/** A mesh in one colour or texture. */
export function solid(geo: THREE.BufferGeometry, look: { map?: THREE.Texture; color?: string; roughness?: number; side?: THREE.Side }): THREE.Mesh {
  return new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.7, ...look }));
}

/** A six-sided prism with sharp edges and a flat side towards the camera. */
function prism(radius: number, height: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(radius, radius, height, 6).toNonIndexed();
  g.rotateY(Math.PI / 6);
  g.computeVertexNormals();
  return g;
}

/** The box, its hole at the top, centred on its middle. */
export function makeBox(): THREE.Group {
  const box = new THREE.Group();
  box.add(solid(prism(BOX_R, BOX_H), { map: wood('#a8683a', '#4d2812') }));
  for (const y of [-BOX_H / 2, BOX_H / 2]) {
    const cap = solid(prism(BOX_R * 1.1, 0.2), { map: wood('#6e3b1e', '#2c1408') });
    cap.position.y = y;
    box.add(cap);
  }
  const hole = solid(new THREE.CircleGeometry(0.2, 24), { color: '#120805', roughness: 1 });
  hole.rotation.x = -Math.PI / 2;
  hole.position.y = BOX_H / 2 + 0.102;
  const rim = solid(new THREE.TorusGeometry(0.21, 0.035, 8, 28), { color: '#d9a94e', roughness: 0.35 });
  rim.rotation.x = Math.PI / 2;
  rim.position.y = BOX_H / 2 + 0.1;
  const sign = solid(new THREE.PlaneGeometry(0.62, 1.86), { map: signTexture() });
  sign.position.z = BOX_R * Math.cos(Math.PI / 6) + 0.012;
  box.add(hole, rim, sign);
  return box;
}

/** Rolls the paper up from its foot: `open` is how much of it hangs flat, 0 to 1. The top edge stays at y = 0. */
export function unroll(geo: THREE.BufferGeometry, open: number) {
  const pos = geo.getAttribute('position');
  const uv = geo.getAttribute('uv');
  const flat = open * SLIP_H;
  for (let i = 0; i < pos.count; i++) {
    const down = (1 - uv.getY(i)) * SLIP_H;
    const past = down - flat;
    if (past <= 0) pos.setY(i, -down).setZ(i, 0);
    else {
      // What's left winds round in front of the paper, a little tighter with each turn.
      const angle = past / ROLL_R;
      const r = ROLL_R * (1 - 0.012 * angle);
      pos.setY(i, -flat - Math.sin(angle) * r).setZ(i, ROLL_R - Math.cos(angle) * r);
    }
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
}

interface Petal {
  mesh: THREE.Mesh;
  x: number;
  y: number;
  fall: number;
  turn: number;
  delay: number;
}

interface Drawing {
  root: THREE.Group;
  box: THREE.Group;
  stick: THREE.Mesh;
  slip: THREE.Mesh;
  petals: Petal[];
}

export class OmikujiBox {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100);
  private environment: THREE.WebGLRenderTarget;
  private now: Drawing | null = null;
  private time = 0;
  private raf = 0;
  private done: (() => void) | null = null;

  constructor(private container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    const canvas = this.renderer.domElement;
    canvas.className = 'omikuji-canvas';
    Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none' });
    container.append(canvas);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.environment = pmrem.fromScene(new RoomEnvironment(), 0.04);
    pmrem.dispose();
    this.scene.environment = this.environment.texture;
    this.scene.environmentIntensity = 0.6;
    const key = new THREE.DirectionalLight(0xfff2dc, 1.8);
    key.position.set(-3, 5, 8);
    this.scene.add(key);
    this.camera.position.set(0, 0, CAM_Z);
  }

  /** Shakes a stick out and opens its slip; resolves once the slip is open. It stays until clear(). */
  draw(slip: OmikujiSlip, fast = false): Promise<void> {
    this.clear();
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();

    const root = new THREE.Group();
    // Narrow screens: keep the box's swing inside the view.
    const wide = 2 * CAM_Z * Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * (w / h);
    root.scale.setScalar(Math.min(1, wide / 4.6));
    const box = makeBox();
    const stick = solid(new THREE.BoxGeometry(0.24, STICK_H, 0.06), { map: stickTexture(slip.stick) });
    box.add(stick);
    const paper = solid(new THREE.PlaneGeometry(SLIP_W, SLIP_H, 1, 160), { map: slipTexture(slip), roughness: 0.95 });
    paper.position.set(0, 2.1, 2);
    // Plain on the back, which is what the rolled-up part shows.
    const back = solid(paper.geometry, { color: '#efe4c8', side: THREE.BackSide, roughness: 0.95 });
    paper.add(back);
    // Its corners move as it unrolls, so its first bounds don't hold.
    paper.frustumCulled = back.frustumCulled = false;
    const petals = slip.tone === 'great' ? this.makePetals() : [];
    root.add(box, paper, ...petals.map((p) => p.mesh));
    this.scene.add(root);
    this.now = { root, box, stick, slip: paper, petals };

    const speed = fast ? 2.2 : 1;
    this.time = 0;
    let last = performance.now();
    const tick = (at: number) => {
      this.time += Math.min(0.05, Math.max(0, at - last) / 1000) * speed;
      last = at;
      this.frame();
      this.renderer.render(this.scene, this.camera);
      if (this.now) this.raf = requestAnimationFrame(tick);
    };
    const opened = new Promise<void>((resolve) => (this.done = resolve));
    this.raf = requestAnimationFrame(tick);
    return opened;
  }

  clear() {
    cancelAnimationFrame(this.raf);
    this.now?.root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      const m = o.material as THREE.MeshStandardMaterial;
      m.map?.dispose();
      m.dispose();
    });
    this.now?.root.removeFromParent();
    this.now = null;
    this.renderer.clear();
    this.done?.();
    this.done = null;
  }

  dispose() {
    this.clear();
    this.environment.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private makePetals(): Petal[] {
    return Array.from({ length: 22 }, () => {
      const shape = new THREE.Shape();
      shape.moveTo(0, -0.13);
      shape.bezierCurveTo(0.12, -0.05, 0.1, 0.1, 0.03, 0.13);
      shape.lineTo(0, 0.09);
      shape.lineTo(-0.03, 0.13);
      shape.bezierCurveTo(-0.1, 0.1, -0.12, -0.05, 0, -0.13);
      const mesh = solid(new THREE.ShapeGeometry(shape, 6), { color: Math.random() < 0.5 ? '#ffc1d3' : '#ff9dbb', side: THREE.DoubleSide });
      mesh.visible = false;
      return { mesh, x: (Math.random() - 0.5) * 4.4, y: 3 + Math.random() * 2.5, fall: 0.9 + Math.random() * 0.8, turn: 1 + Math.random() * 3, delay: Math.random() * 1.2 };
    });
  }

  private frame() {
    const { box, stick, slip, petals } = this.now!;
    const t = this.time;

    // Shaken up and down, then tipped over so the hole points down and towards the player.
    const shake = part(t, SHAKE);
    const force = Math.sin(shake * Math.PI);
    const tip = smooth(part(t, TIP));
    const show = smooth(part(t, SHOW));
    const enter = out(part(t, [0, 0.2]));
    box.scale.setScalar(0.6 + 0.4 * enter);
    box.position.set(-0.45 * tip, 0.35 + Math.abs(Math.sin(shake * Math.PI * 5)) * 0.45 * force + 0.95 * tip, -2 * show);
    box.rotation.set(-0.5 * tip, 0.3 * (1 - tip), Math.sin(shake * Math.PI * 10) * 0.16 * force - 2.6 * tip);

    // Out of the hole, then up in front of the box, and behind the slip as it opens.
    const slide = out(part(t, SLIDE));
    stick.visible = slide > 0;
    if (show === 0) {
      if (stick.parent !== box) box.add(stick);
      // Red end first.
      stick.position.set(0, THREE.MathUtils.lerp(0.2, BOX_H / 2 + STICK_H * 0.42, slide), 0);
      stick.rotation.set(0, 0, 0);
    } else {
      if (stick.parent === box) {
        this.now!.root.attach(stick);
        stick.userData.from = { p: stick.position.clone(), q: stick.quaternion.clone() };
      }
      const from = stick.userData.from as { p: THREE.Vector3; q: THREE.Quaternion };
      stick.position.lerpVectors(from.p, new THREE.Vector3(1.32, 0.35, 1.6), show);
      stick.quaternion.slerpQuaternions(from.q, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -0.14), show);
    }

    const open = part(t, UNROLL);
    slip.visible = open > 0;
    if (slip.visible) unroll(slip.geometry, 0.06 + 0.94 * out(open));

    for (const p of petals) {
      const age = t - UNROLL[1] + 0.3 - p.delay;
      p.mesh.visible = age > 0;
      if (age <= 0) continue;
      // Round and round, so they keep falling for as long as the slip is up.
      const y = p.y - ((age * p.fall) % (p.y + 5));
      p.mesh.position.set(p.x + Math.sin(age * 1.6 + p.turn) * 0.35, y, 2.6);
      p.mesh.rotation.set(age * p.turn, age * p.turn * 0.7, age);
    }

    if (t >= UNROLL[1] && this.done) {
      const d = this.done;
      this.done = null;
      d();
    }
  }
}
