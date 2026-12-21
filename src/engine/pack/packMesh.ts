import * as THREE from 'three';
import gsap from 'gsap';
import { CRIMP_FRAC, drawPackBack, drawPackFront } from './packArt';
import { glowTexture, lineGlowTexture } from '../scene/textures';
import type { PackDef } from '../data/types';

export const PACK_W = 2.95;
export const PACK_H = 4.75;
/** Nominal pack thickness, used as the "front surface" plane for pointer picking. */
export const PACK_D = 0.13;
/** Half-thickness of the flat, sealed parts (crimped ends, side seams, tear-off strip). */
const SEAL_T = 0.006;
/** How far the tear glow / hint / burst sit in front of the seal, toward the viewer. */
const SEAL_FX_Z = 0.03;
const STRIP_H = PACK_H * CRIMP_FRAC;
/** Local y of the tear line (bottom edge of the top seal). */
export const TEAR_Y = PACK_H / 2 - STRIP_H;
const STRIP_SEGMENTS = 48;

/** Foil sheen strength (reflections of the room) — the main "how shiny is the pack" knob. */
const FOIL_SHEEN = 0.22;
/** Lower = sharper, more mirror-like highlights; higher = softer, broader sheen. */
const FOIL_ROUGHNESS = 0.4;

/** Procedural crinkled-foil normal map, tiled across the wrapper. */
function crinkleNormalMap(): THREE.Texture {
  const n = 256;
  const h = new Float32Array(n * n);
  // Height field: sum of random soft ridges.
  for (let k = 0; k < 70; k++) {
    const x0 = Math.random() * n, y0 = Math.random() * n;
    const a = Math.random() * Math.PI;
    const dx = Math.cos(a), dy = Math.sin(a);
    const len = 20 + Math.random() * 60;
    const amp = (Math.random() - 0.5) * 2;
    for (let t = -len; t < len; t += 1) {
      const px = Math.floor((x0 + dx * t + n) % n);
      const py = Math.floor((y0 + dy * t + n) % n);
      for (let oy = -4; oy <= 4; oy++) {
        for (let ox = -4; ox <= 4; ox++) {
          const i = ((py + oy + n) % n) * n + ((px + ox + n) % n);
          h[i] += amp * 0.25 * Math.exp(-(ox * ox + oy * oy) / 6);
        }
      }
    }
  }
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(n, n);
  const v = new THREE.Vector3();
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const hx = h[y * n + ((x + 1) % n)] - h[y * n + ((x - 1 + n) % n)];
      const hy = h[((y + 1) % n) * n + x] - h[((y - 1 + n) % n) * n + x];
      v.set(-hx * 0.6, -hy * 0.6, 1).normalize();
      const i = (y * n + x) * 4;
      img.data[i] = (v.x * 0.5 + 0.5) * 255;
      img.data[i + 1] = (v.y * 0.5 + 0.5) * 255;
      img.data[i + 2] = (v.z * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 3);
  return tex;
}

/** How far each face of the wrapper puffs out at the middle, in world units. */
const BULGE = 0.16;

const smoothstep = (a: number, b: number, x: number) => {
  const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * One face of the pack body (everything below the tear line), shaped like a filled foil pillow:
 * puffed out in the middle, pressed flat at the side seams and at both crimped ends, where it meets
 * the other face. The back face is the same surface turned round.
 */
function pillowFaceGeometry(): THREE.BufferGeometry {
  const h = PACK_H - STRIP_H;
  const geo = new THREE.PlaneGeometry(PACK_W, h, 32, 56);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const bottom = -h / 2, top = h / 2;
  const crimp = PACK_H * CRIMP_FRAC;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    const fx = Math.max(0, 1 - Math.pow((2 * x) / PACK_W, 2));
    const fy = smoothstep(bottom + crimp * 0.9, bottom + crimp + 0.75, y) * smoothstep(top, top - 0.55, y);
    // sqrt gives a rounder, pillowy profile rather than a pointed one.
    pos.setZ(i, SEAL_T + BULGE * Math.sqrt(fx) * fy);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Everything a pack design needs, created once and shared by every PackObject of that design.
 * Textures are cloned per use (clones share the GPU upload) so each can have its own UV crop.
 */
export class PackAssets {
  readonly frontCanvas: HTMLCanvasElement;
  readonly front: THREE.Texture;
  readonly back: THREE.Texture;
  /** Edges of the tear-off strip: the wrapper's own colour, not bare silver. */
  readonly side: THREE.MeshStandardMaterial;
  readonly frontGeo = pillowFaceGeometry();
  readonly backGeo = pillowFaceGeometry().rotateY(Math.PI);
  readonly glowGeo = new THREE.PlaneGeometry(1, 0.28);
  readonly normalMap = crinkleNormalMap();

  constructor(def: PackDef, coverArt: (HTMLImageElement | null)[], anisotropy: number) {
    const cardsPerPack = def.slots.reduce((n, s) => n + s.count, 0);
    this.side = new THREE.MeshStandardMaterial({ color: def.art.crimp ?? def.art.colors[0], metalness: 0.3, roughness: 0.5 });
    this.frontCanvas = drawPackFront(coverArt, def.art, cardsPerPack);
    const make = (canvas: HTMLCanvasElement) => {
      const t = new THREE.CanvasTexture(canvas);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = anisotropy;
      return t;
    };
    this.front = make(this.frontCanvas);
    this.back = make(drawPackBack(def.art, def.name, cardsPerPack));
  }

  /** A crop of the front/back texture, sharing the same GPU texture. */
  crop(tex: THREE.Texture, repeatY: number, offsetY: number) {
    const t = tex.clone();
    t.repeat.set(1, repeatY);
    t.offset.set(0, offsetY);
    return t;
  }
}

export class PackObject {
  readonly group = new THREE.Group();
  readonly body = new THREE.Group();
  readonly strip: THREE.Mesh;
  private stripRest: Float32Array;
  private glow: THREE.Mesh;
  private hintDot: THREE.Sprite;
  readonly burst: THREE.Sprite;
  private disposables: { dispose(): void }[] = [];

  tearProgress = 0;
  tearDir: 1 | -1 = 1;
  /** Which face the player is opening from: 1 = front, -1 = back. */
  side: 1 | -1 = 1;
  torn = false;
  hintActive = false;

  constructor(assets: PackAssets) {
    const bodyFrac = 1 - CRIMP_FRAC;
    // The art is drawn as emissive with a black base colour, so lighting can never brighten or wash
    // out the picture itself — it always shows at full colour. The scene's real light and reflections
    // still land on top as a soft foil sheen, and move naturally as the pack spins and tilts.
    const foil = (map: THREE.Texture) => {
      const m = new THREE.MeshStandardMaterial({
        color: 0x000000,
        emissive: 0xffffff,
        emissiveMap: map,
        // The two faces meet with only a hairline gap at the seams; render both sides so you
        // never see through the wrapper edge-on.
        side: THREE.DoubleSide,
        metalness: 0,
        roughness: FOIL_ROUGHNESS,
        envMapIntensity: FOIL_SHEEN,
        normalMap: assets.normalMap,
        normalScale: new THREE.Vector2(0.08, 0.08),
        toneMapped: false,
      });
      this.disposables.push(m, map);
      return m;
    };
    const side = assets.side;

    // Body: everything below the tear line, two puffed foil faces sealed together at the edges.
    this.body.add(
      new THREE.Mesh(assets.frontGeo, foil(assets.crop(assets.front, bodyFrac, 0))),
      new THREE.Mesh(assets.backGeo, foil(assets.crop(assets.back, bodyFrac, 0))),
    );
    this.body.position.y = -STRIP_H / 2;

    // Top seal strip that tears off: flat (pressed together). Many x segments so it can bend as it peels.
    const stripGeo = new THREE.BoxGeometry(PACK_W, STRIP_H, SEAL_T * 2, STRIP_SEGMENTS, 1, 1);
    this.disposables.push(stripGeo);
    this.strip = new THREE.Mesh(stripGeo, [
      side, side, side, side,
      foil(assets.crop(assets.front, CRIMP_FRAC, bodyFrac)),
      foil(assets.crop(assets.back, CRIMP_FRAC, bodyFrac)),
    ]);
    this.strip.position.y = PACK_H / 2 - STRIP_H / 2;
    this.stripRest = Float32Array.from(stripGeo.attributes.position.array as Float32Array);

    // Glowing tear line.
    const glowMat = new THREE.MeshBasicMaterial({
      side: THREE.DoubleSide,
      map: lineGlowTexture(),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.disposables.push(glowMat);
    this.glow = new THREE.Mesh(assets.glowGeo, glowMat);
    this.glow.position.set(0, TEAR_Y, SEAL_FX_Z);
    this.glow.visible = false;

    // Hint: a light dot sweeping along the tear line.
    const dotMat = new THREE.SpriteMaterial({
      map: glowTexture(),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.disposables.push(dotMat);
    this.hintDot = new THREE.Sprite(dotMat);
    this.hintDot.scale.set(0.45, 0.45, 1);
    this.hintDot.position.set(0, TEAR_Y, SEAL_FX_Z + 0.01);
    this.hintDot.visible = false;

    // Light burst from the opening.
    const burstMat = new THREE.SpriteMaterial({
      map: glowTexture(),
      color: 0xfff4dc,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.disposables.push(burstMat);
    this.burst = new THREE.Sprite(burstMat);
    this.burst.position.set(0, TEAR_Y, SEAL_FX_Z + 0.03);

    this.group.add(this.body, this.strip, this.glow, this.hintDot, this.burst);
  }

  /** Puts the tear glow, hint light and opening burst on the side facing the player. */
  setSide(side: 1 | -1) {
    this.side = side;
    this.glow.position.z = side * SEAL_FX_Z;
    this.hintDot.position.z = side * (SEAL_FX_Z + 0.01);
    this.burst.position.z = side * (SEAL_FX_Z + 0.03);
  }

  /** p: 0..1 how far the tear has travelled. dir: 1 = left to right, -1 = right to left. */
  setTear(p: number, dir: 1 | -1 = this.tearDir) {
    this.tearProgress = p;
    this.tearDir = dir;

    // Peel the strip: the part behind the tear point lifts toward the camera and curls up.
    const pos = this.strip.geometry.attributes.position as THREE.BufferAttribute;
    const rest = this.stripRest;
    const tearX = dir > 0 ? -PACK_W / 2 + p * PACK_W : PACK_W / 2 - p * PACK_W;
    for (let i = 0; i < pos.count; i++) {
      const x = rest[i * 3], y = rest[i * 3 + 1], z = rest[i * 3 + 2];
      const d = Math.max(0, dir > 0 ? tearX - x : x - tearX);
      const lift = Math.min(d * 0.9, 1.2);
      pos.setXYZ(i, x, y + d * 0.1 + lift * 0.12, z + this.side * lift * d * 0.35);
    }
    pos.needsUpdate = true;
    this.strip.geometry.computeVertexNormals();

    this.glow.visible = p > 0.001 && !this.torn;
    const len = p * PACK_W;
    this.glow.scale.x = Math.max(len, 0.001);
    this.glow.position.x = dir > 0 ? -PACK_W / 2 + len / 2 : PACK_W / 2 - len / 2;
  }

  /**
   * Finishes the tear and throws the seal off. Returns the animation so callers can sequence it.
   * `speed` < 1 makes it quicker (used for the auto-rip cascade on packs behind the front one).
   */
  tearOff(speed = 1): gsap.core.Timeline {
    const dir = this.tearDir;
    const proxy = { t: this.tearProgress };
    const tl = gsap.timeline();
    tl.to(proxy, { t: 1, duration: 0.12 * speed, ease: 'power1.out', onUpdate: () => this.setTear(proxy.t) });
    tl.call(() => {
      this.torn = true;
      this.glow.visible = false;
    });
    tl.to(this.strip.position, { x: dir * 3.4, y: '+=1.8', duration: 0.5 * speed, ease: 'power2.out' });
    tl.to(this.strip.rotation, { z: -dir * 0.9, x: -0.7, duration: 0.5 * speed, ease: 'power2.out' }, '<');
    tl.call(() => void (this.strip.visible = false));
    return tl;
  }

  update(_dt: number, t: number) {
    this.hintDot.visible = this.hintActive;
    if (this.hintActive) {
      const cycle = (t * 0.55) % 1;
      this.hintDot.position.x = -PACK_W / 2 + cycle * PACK_W;
      (this.hintDot.material as THREE.SpriteMaterial).opacity = Math.sin(cycle * Math.PI);
    }
  }

  dispose() {
    this.group.removeFromParent();
    this.burst.removeFromParent(); // may have been re-parented to the scene
    gsap.killTweensOf([
      this.group.position, this.group.rotation, this.group.scale,
      this.strip.position, this.strip.rotation, this.burst.scale, this.burst.material,
    ]);
    for (const d of this.disposables) d.dispose();
  }
}
