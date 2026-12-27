/**
 * 3D dice for battles: d4, d6, d8, d10, d12 and d20 that tumble in and land on a given face, big, on their own
 * canvas in an overlay above the dimmed battle. The rules decide the result first; the dice only
 * show it.
 *
 *   const dice = new DiceRoller(overlayEl);
 *   await dice.roll([[{ kind: 'd6', value: 5 }, { kind: 'd6', value: 2 }]]);   // one row: 2d6 together
 *   await dice.roll([[{ kind: 'd8', value: 3, color: '#FF7700' }]]);           // in a colour of your own
 *   await dice.roll([[{ kind: 'd12', value: 4, faces: [{ color: '#8a3fc0', image: img }, …] }]]);  // a picture on each face
 *   dice.clear();
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export type DieKind = 'd4' | 'd6' | 'd8' | 'd10' | 'd12' | 'd20';

/** A face of its own, in place of a number: a colour, with a picture (drawn white line art suits it) or a word. Face 1 first. */
export interface DieFace {
  color: string;
  image?: HTMLImageElement;
  text?: string;
  /** Or drawn by hand, over the colour: a square of 128, middle at (64, y). `room`: how wide a picture fits there. */
  paint?: (g: CanvasRenderingContext2D, y: number, room: number) => void;
}

/** How a die is made, when it isn't plain: rounder corners (d6 only, up to 0.5), or clear like amber, glowing from inside. */
export interface DieSkin {
  round?: number;
  glass?: boolean;
  /** How sharply its own faces are painted (DieFace), for a die shown large and still: 1 is usual. */
  detail?: number;
}

/**
 * Something that goes with a die without turning with it: a flame, a leaf, a cushion. It's drawn for a die of size 1
 * round (0, 0, 0), and follows the die. `tick` runs every frame: `t` how far through its throw the die is (0 to 1, then it
 * stays 1), `time` seconds since it was thrown, and the die itself.
 */
export interface DieProp {
  object: THREE.Object3D;
  tick?: (t: number, time: number, die: THREE.Mesh) => void;
}

/** One die to throw. */
export interface Throw {
  kind: DieKind;
  value: number;
  color?: DieColor;
  /** A picture on each face instead of numbers. */
  faces?: DieFace[];
  skin?: DieSkin;
  prop?: DieProp;
  /** It's there already, and doesn't move. */
  still?: boolean;
  /** It's there already on this face, and turns over onto `value`. */
  turnFrom?: number;
  /** Dropped in from above, after the others. */
  drop?: boolean;
}

/**
 * A patterned die (a cosmetic, ItemDef.dice): `color` faces with `accent` in a pattern behind the number. Where a die
 * is given only a colour, it's plain.
 */
export interface DiceLook {
  color: string;
  accent: string;
  pattern: 'stripes' | 'dots' | 'stars' | 'checks';
}

export interface Die {
  mesh: THREE.Mesh;
  /** Local normal of each face, by the number on it. */
  normals: Map<number, THREE.Vector3>;
  /** Which way is up on each face (the top of its number). */
  ups: Map<number, THREE.Vector3>;
}

const ROLL_TIME = 0.95;

/** A face's own picture or word, in the middle of its colour; redrawn when the picture finishes loading. */
function pictureTexture(face: DieFace, triangle: boolean, detail = 1): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128 * detail;
  const g = c.getContext('2d')!;
  g.scale(detail, detail);
  g.imageSmoothingQuality = 'high';
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const size = triangle ? 52 : 84;
  const y = triangle ? 128 * (1 - 0.43) : 64;
  const draw = () => {
    g.fillStyle = face.color;
    g.fillRect(0, 0, 128, 128);
    if (face.paint) face.paint(g, y, size);
    else if (face.image?.complete && face.image.naturalWidth) g.drawImage(face.image, 64 - size / 2, y - size / 2, size, size);
    else if (face.text) {
      g.fillStyle = ink(face.color);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = `bold ${triangle ? 36 : 56}px system-ui, sans-serif`;
      g.fillText(face.text, 64, y + 2);
    }
    tex.needsUpdate = true;
  };
  draw();
  if (face.image && !face.image.complete) face.image.addEventListener('load', draw, { once: true });
  return tex;
}

/** One face's texture: the number in the middle of a light face (triangle faces: at its centroid; `small`: a kite or pentagon). */
function faceTexture(n: number, triangle: boolean, look: DieColor, small = false): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const color = baseOf(look);
  g.fillStyle = color;
  g.fillRect(0, 0, 128, 128);
  if (typeof look !== 'string') paintPattern(g, look);
  g.fillStyle = ink(color);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `bold ${triangle ? 40 : small ? 48 : 64}px system-ui, sans-serif`;
  const y = triangle ? 128 * (1 - 0.43) : 64;
  g.fillText(String(n), 64, y + 2);
  // 6 and 9 look alike upside down.
  if (n === 6 || n === 9) g.fillRect(64 - (triangle ? 10 : small ? 12 : 16), y + (triangle ? 20 : small ? 23 : 30), triangle ? 20 : small ? 24 : 32, triangle ? 4 : small ? 5 : 6);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** A die's faces: a plain colour, or a patterned look. */
export type DieColor = string | DiceLook;

const baseOf = (look: DieColor) => (typeof look === 'string' ? look : look.color);

/** A look's pattern in its accent colour, soft enough that the number stays easy to read. */
function paintPattern(g: CanvasRenderingContext2D, look: DiceLook) {
  g.save();
  g.globalAlpha = 0.55;
  g.fillStyle = g.strokeStyle = look.accent;
  if (look.pattern === 'stripes') {
    g.lineWidth = 12;
    for (let x = -128; x < 256; x += 32) {
      g.beginPath();
      g.moveTo(x, 128);
      g.lineTo(x + 128, 0);
      g.stroke();
    }
  } else if (look.pattern === 'checks') {
    for (let y = 0; y < 128; y += 32) for (let x = (y / 32) % 2 ? 32 : 0; x < 128; x += 64) g.fillRect(x, y, 32, 32);
  } else if (look.pattern === 'dots') {
    for (let y = 12; y < 128; y += 26) for (let x = (y / 26) % 2 ? 25 : 12; x < 128; x += 26) {
      g.beginPath();
      g.arc(x, y, 5, 0, Math.PI * 2);
      g.fill();
    }
  } else {
    // Stars: four-point twinkles, the same on every face.
    for (const [x, y, r] of [[22, 24, 11], [104, 30, 8], [30, 104, 8], [100, 98, 12], [64, 14, 6], [64, 116, 6]]) {
      g.beginPath();
      g.moveTo(x, y - r);
      g.quadraticCurveTo(x, y, x + r, y);
      g.quadraticCurveTo(x, y, x, y + r);
      g.quadraticCurveTo(x, y, x - r, y);
      g.quadraticCurveTo(x, y, x, y - r);
      g.fill();
    }
  }
  g.restore();
}

/** A face of a die in this look, as a picture (e.g. for a choice in the deck builder). */
export function dieFacePicture(look: DieColor, n = 6): HTMLCanvasElement {
  const tex = faceTexture(n, false, look);
  const canvas = tex.image as HTMLCanvasElement;
  tex.dispose();
  return canvas;
}

const COLORS: Record<DieKind, string> = { d4: '#ffe3b0', d6: '#fff6e6', d8: '#dff3d8', d10: '#ffd9d2', d12: '#ead9ff', d20: '#d9e8ff' };

/** The number's colour on a face of this colour: dark on light faces, light on dark ones. */
function ink(color: string): string {
  const c = new THREE.Color(color);
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b > 0.22 ? '#1b1426' : '#fff8ea';
}

function material(n: number, kind: DieKind, color: DieColor, faces?: DieFace[], small = false, detail = 1): THREE.MeshStandardMaterial {
  const face = faces?.[n - 1];
  const triangle = kind !== 'd6' && kind !== 'd10' && kind !== 'd12';
  const map = face ? pictureTexture(face, triangle, detail) : faceTexture(n, triangle, color, small);
  return new THREE.MeshStandardMaterial({ map, roughness: 0.35, metalness: 0.05 });
}

/** A polyhedron with one material (and number) per triangle. */
function polyDie(geo: THREE.BufferGeometry, kind: DieKind, color: DieColor, pictures?: DieFace[], detail = 1): Die {
  const g = geo.toNonIndexed();
  const pos = g.getAttribute('position');
  const faces = pos.count / 3;
  const uv = new Float32Array(pos.count * 2);
  const normals = new Map<number, THREE.Vector3>();
  const ups = new Map<number, THREE.Vector3>();
  const mats: THREE.Material[] = [];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let f = 0; f < faces; f++) {
    // Each triangle gets the whole texture's triangle, so the number sits at its centroid.
    uv.set([0.5, 0.93, 0.06, 0.18, 0.94, 0.18], f * 6);
    g.addGroup(f * 3, 3, f);
    mats.push(material(f + 1, kind, color, pictures, false, detail));
    a.fromBufferAttribute(pos, f * 3);
    b.fromBufferAttribute(pos, f * 3 + 1);
    c.fromBufferAttribute(pos, f * 3 + 2);
    normals.set(f + 1, a.clone().add(b).add(c).normalize());
    ups.set(f + 1, a.clone().multiplyScalar(2).sub(b).sub(c).normalize());
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return { mesh: new THREE.Mesh(g, mats), normals, ups };
}

/**
 * A polyhedron whose faces are more than one triangle (the d10's kites, the d12's pentagons):
 * triangles that lie in one plane share a number, drawn at the middle of the face.
 */
function flatFaceDie(geo: THREE.BufferGeometry, kind: DieKind, color: DieColor, pictures?: DieFace[], detail = 1): Die {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const pos = g.getAttribute('position');
  const point = (i: number) => new THREE.Vector3().fromBufferAttribute(pos, i);
  const faces: { normal: THREE.Vector3; tris: number[] }[] = [];
  for (let f = 0; f < pos.count / 3; f++) {
    const [a, b, c] = [point(f * 3), point(f * 3 + 1), point(f * 3 + 2)];
    const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    const face = faces.find((x) => x.normal.dot(normal) > 0.999);
    if (face) face.tris.push(f);
    else faces.push({ normal, tris: [f] });
  }
  // One face's triangles in a row, so each face is one group (and one material).
  const sorted = new Float32Array(pos.count * 3);
  const uv = new Float32Array(pos.count * 2);
  const normals = new Map<number, THREE.Vector3>();
  const ups = new Map<number, THREE.Vector3>();
  const mats: THREE.Material[] = [];
  let at = 0;
  faces.forEach((face, n) => {
    const points = face.tris.flatMap((f) => [point(f * 3), point(f * 3 + 1), point(f * 3 + 2)]);
    const centre = points.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(points.length);
    // "Up" on the face points at the corner furthest from its middle (a kite's sharp end).
    const far = points.reduce((best, p) => (p.distanceTo(centre) > best.distanceTo(centre) ? p : best), points[0]);
    const up = far.clone().sub(centre).normalize();
    const right = up.clone().cross(face.normal).normalize();
    const reach = far.distanceTo(centre) * 2.1;
    for (const p of points) {
      const d = p.clone().sub(centre);
      uv.set([0.5 + d.dot(right) / reach, 0.5 + d.dot(up) / reach], at * 2);
      sorted.set([p.x, p.y, p.z], at * 3);
      at++;
    }
    g.addGroup(at - points.length, points.length, n);
    mats.push(material(n + 1, kind, color, pictures, true, detail));
    normals.set(n + 1, face.normal);
    ups.set(n + 1, up);
  });
  g.setAttribute('position', new THREE.BufferAttribute(sorted, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return { mesh: new THREE.Mesh(g, mats), normals, ups };
}

/** A d10: ten kites round two points (a pentagonal trapezohedron). */
function d10Geometry(size: number): THREE.BufferGeometry {
  // The ring zigzags by ±LIFT, which is what makes each kite flat with the points at ±1.
  const LIFT = 0.1056;
  const ring = Array.from({ length: 10 }, (_, k) => new THREE.Vector3(Math.cos((k * Math.PI) / 5), k % 2 ? -LIFT : LIFT, Math.sin((k * Math.PI) / 5)));
  const tris: THREE.Vector3[] = [];
  for (let k = 0; k < 10; k++) {
    // The kite whose far corner is ring[k]: its point is on the other side from that corner.
    const tip = new THREE.Vector3(0, k % 2 ? 1 : -1, 0);
    for (const [a, b] of [[ring[(k + 9) % 10], ring[k]], [ring[k], ring[(k + 1) % 10]]]) {
      const outward = b.clone().sub(tip).cross(a.clone().sub(tip)).dot(tip.clone().add(a).add(b)) > 0;
      tris.push(tip, ...(outward ? [b, a] : [a, b]));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tris.flatMap((p) => [p.x * size, p.y * size, p.z * size])), 3));
  return g;
}

function cubeDie(color: DieColor, pictures?: DieFace[], round = 0.12, detail = 1): Die {
  // Opposite faces add up to 7: +x 1, −x 6, +y 2, −y 5, +z 3, −z 4 (BoxGeometry's material order).
  const order = [1, 6, 2, 5, 3, 4];
  const dirs = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1)];
  const geo = new RoundedBox(1, round);
  const mesh = new THREE.Mesh(geo, order.map((n) => material(n, 'd6', color, pictures, false, detail)));
  const [y, z] = [dirs[2], dirs[4]];
  const tops = [y, y, z.clone().negate(), z, y, y];
  return { mesh, normals: new Map(order.map((n, i) => [n, dirs[i]])), ups: new Map(order.map((n, i) => [n, tops[i]])) };
}

/** A box with slightly rounded corners (a BoxGeometry whose corners are pulled in). */
class RoundedBox extends THREE.BoxGeometry {
  constructor(size: number, round: number) {
    super(size, size, size, 6, 6, 6);
    const p = this.getAttribute('position');
    const v = new THREE.Vector3();
    const h = size / 2;
    const inner = h - round;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const c = new THREE.Vector3(THREE.MathUtils.clamp(v.x, -inner, inner), THREE.MathUtils.clamp(v.y, -inner, inner), THREE.MathUtils.clamp(v.z, -inner, inner));
      const d = v.clone().sub(c);
      if (d.length() > 0) d.setLength(round);
      p.setXYZ(i, c.x + d.x, c.y + d.y, c.z + d.z);
    }
    this.computeVertexNormals();
  }
}

/** `color`: the faces' colour (e.g. the attack's element); left out, each kind of die has its own. `faces`: a picture on each face instead of numbers. */
export function makeDie(kind: DieKind, color: DieColor = COLORS[kind], faces?: DieFace[], skin?: DieSkin): Die {
  const die = shape(kind, color, faces, skin);
  if (skin?.glass) {
    for (const m of die.mesh.material as THREE.MeshStandardMaterial[]) Object.assign(m, { transparent: true, opacity: 0.9, roughness: 0.08, emissive: new THREE.Color('#ffffff'), emissiveMap: m.map, emissiveIntensity: 0.45 });
  }
  return die;
}

function shape(kind: DieKind, color: DieColor, faces?: DieFace[], { round, detail }: DieSkin = {}): Die {
  if (kind === 'd6') return cubeDie(color, faces, round, detail);
  if (kind === 'd4') return polyDie(new THREE.TetrahedronGeometry(0.75), 'd4', color, faces, detail);
  if (kind === 'd8') return polyDie(new THREE.OctahedronGeometry(0.72), 'd8', color, faces, detail);
  if (kind === 'd10') return flatFaceDie(d10Geometry(0.68), 'd10', color, faces, detail);
  if (kind === 'd12') return flatFaceDie(new THREE.DodecahedronGeometry(0.64), 'd12', color, faces, detail);
  return polyDie(new THREE.IcosahedronGeometry(0.62), 'd20', color, faces, detail);
}

/** Takes a die off its scene and frees its geometry and textures. */
export function disposeDie(die: Die) {
  die.mesh.removeFromParent();
  die.mesh.geometry.dispose();
  for (const m of die.mesh.material as THREE.MeshStandardMaterial[]) {
    m.map?.dispose();
    m.dispose();
  }
}

/** Takes a prop off its scene and frees what it's made of. */
export function disposeProp(prop: DieProp) {
  prop.object.removeFromParent();
  prop.object.traverse((o) => {
    const { geometry, material } = o as THREE.Mesh;
    // Every sprite shares one geometry.
    if (!(o instanceof THREE.Sprite)) geometry?.dispose();
    for (const m of material ? [material].flat() : []) {
      (m as THREE.MeshStandardMaterial).map?.dispose();
      m.dispose();
    }
  });
}

interface Rolling {
  die: Die;
  from: THREE.Vector3;
  to: THREE.Vector3;
  target: THREE.Quaternion;
  axis: THREE.Vector3;
  spin: number;
  start: number;
  scale: number;
  prop?: DieProp;
  /** Turning over: from this way up. */
  flip?: THREE.Quaternion;
}

/** Camera distance; the view is about VIEW_H world units tall at z = 0. */
const CAM_Z = 20;
const FOV = 30;

/**
 * Big dice on their own transparent canvas, filling `container` (an overlay above the screen).
 * Each row of dice is thrown in together and lands at the same time; rows stack vertically
 * (e.g. the NPC's 2d6 above yours).
 */
export class DiceRoller {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100);
  private rolling: Rolling[] = [];
  private cup: DieProp | null = null;
  private time = 0;
  private last = 0;
  private raf = 0;
  private speed = 1;
  private done: (() => void) | null = null;

  constructor(private container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    const canvas = this.renderer.domElement;
    canvas.className = 'dice-canvas';
    Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none' });
    container.append(canvas);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(-3, 5, 8);
    this.scene.add(key, new THREE.AmbientLight(0xffffff, 0.5));
    this.camera.position.set(0, 0, CAM_Z);
  }

  private viewSize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const vh = 2 * CAM_Z * Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    return { vw: vh * (w / h), vh };
  }

  /**
   * Throws the rows of dice in; resolves when they have all landed. They stay until clear(). `cup`: one row lands
   * huddled in this instead (a bowl of radius 1, open towards the camera).
   */
  roll(rows: Throw[][], fast = false, cup?: DieProp): Promise<void> {
    this.clear();
    const { vw, vh } = this.viewSize();
    const most = Math.max(1, ...rows.map((r) => r.length));
    const reach = Math.min(vw * 0.44, vh * 0.22);
    const size = cup ? reach * 0.52 : Math.min(vh * (rows.length > 1 ? 0.13 : 0.2), (vw * (rows.length > 1 ? 0.55 : 0.7)) / (most * 1.35));
    if (cup) {
      this.cup = cup;
      cup.object.scale.setScalar(reach);
      cup.object.position.set(0, 0, -size * 0.5);
      this.scene.add(cup.object);
    }
    const gap = size * 1.4;
    rows.forEach((row, ri) => {
      const y = rows.length === 1 ? 0 : (0.5 - ri / (rows.length - 1)) * vh * 0.36;
      row.forEach((d, i) => {
        const die = makeDie(d.kind, d.color, d.faces, d.skin);
        const round = Math.PI * (0.5 + (2 * i) / row.length);
        const to = cup ? new THREE.Vector3(Math.cos(round) * reach * 0.38, Math.sin(round) * reach * 0.36 - reach * 0.05, 0) : new THREE.Vector3((i - (row.length - 1) / 2) * gap, y, 0);
        const quiet = d.still || d.turnFrom !== undefined;
        // Thrown in from the lower left, towards the camera then down onto the table.
        const from = quiet ? to.clone() : to.clone().add(d.drop ? new THREE.Vector3(vw * 0.2, vh * 0.4, 5) : new THREE.Vector3(-vw * 0.55 + Math.random() * size, -vh * 0.35, 3));
        const lean = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), quiet || d.prop ? 0 : (Math.random() - 0.5) * 0.5);
        // The face towards the camera, its number the right way up (give or take the lean; a die with a wick or a leaf on top stands straight).
        const facing = (value: number) => {
          const front = new THREE.Vector3(0, 0, 1);
          const q = new THREE.Quaternion().setFromUnitVectors(die.normals.get(value) ?? front, front);
          const up = (die.ups.get(value) ?? new THREE.Vector3(0, 1, 0)).clone().applyQuaternion(q);
          return lean.clone().multiply(new THREE.Quaternion().setFromAxisAngle(front, Math.atan2(up.x, up.y))).multiply(q);
        };
        const target = facing(d.value);
        const axis = new THREE.Vector3(Math.random() - 0.3, Math.random() - 0.5, Math.random() - 0.5).normalize();
        die.mesh.scale.setScalar(size);
        die.mesh.visible = false;
        this.scene.add(die.mesh);
        if (d.prop) {
          d.prop.object.scale.setScalar(size);
          d.prop.object.visible = false;
          this.scene.add(d.prop.object);
        }
        // Already there: as if it had been thrown long ago.
        const start = d.still ? -ROLL_TIME : d.drop ? 0.25 : quiet ? 0 : i * 0.05;
        this.rolling.push({ die, from, to, target, axis, spin: quiet ? 0 : Math.PI * (5 + Math.random() * 2), start, scale: size, prop: d.prop, ...(d.turnFrom !== undefined && { flip: facing(d.turnFrom) }) });
      });
    });
    this.speed = fast ? 2.2 : 1;
    this.time = 0;
    this.last = performance.now();
    cancelAnimationFrame(this.raf);
    const tick = (now: number) => {
      this.frame(Math.min(0.05, (now - this.last) / 1000));
      this.last = now;
      this.renderer.render(this.scene, this.camera);
      if (this.rolling.length) this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
    return new Promise((resolve) => (this.done = resolve));
  }

  clear() {
    for (const r of this.rolling) {
      disposeDie(r.die);
      if (r.prop) disposeProp(r.prop);
    }
    this.rolling = [];
    if (this.cup) disposeProp(this.cup);
    this.cup = null;
    cancelAnimationFrame(this.raf);
    this.renderer.clear();
    this.done?.();
    this.done = null;
  }

  dispose() {
    this.clear();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private frame(dt: number) {
    this.time += dt * this.speed;
    let settled = true;
    for (const r of this.rolling) {
      const t = THREE.MathUtils.clamp((this.time - r.start) / ROLL_TIME, 0, 1);
      if (t < 1) settled = false;
      const e = 1 - Math.pow(1 - t, 3);
      const m = r.die.mesh;
      m.visible = this.time >= r.start;
      m.position.lerpVectors(r.from, r.to, e);
      // Bounces that shrink, like a die hitting a table.
      m.position.z += Math.abs(Math.sin(t * Math.PI * 2.5)) * (1 - t) * r.scale * 2;
      // Spin that slows to a stop on the target face.
      m.quaternion.copy(r.target).premultiply(new THREE.Quaternion().setFromAxisAngle(r.axis, r.spin * (1 - e)));
      if (r.flip) {
        // Up into the air, and over.
        m.quaternion.copy(r.flip).slerp(r.target, e);
        m.position.y += Math.sin(t * Math.PI) * r.scale * 0.8;
        m.position.z += Math.sin(t * Math.PI) * r.scale * 1.5;
      }
      if (r.prop) {
        r.prop.object.visible = m.visible;
        r.prop.object.position.copy(m.position);
        r.prop.tick?.(t, Math.max(0, this.time - r.start), m);
      }
    }
    this.cup?.tick?.(settled ? 1 : 0, this.time, this.rolling[0]?.die.mesh);
    if (settled && this.done && this.rolling.length) {
      const d = this.done;
      this.done = null;
      d();
    }
  }
}
