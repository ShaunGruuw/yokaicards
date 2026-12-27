/**
 * What happens round a rare card as it's revealed (RarityDef.moment), in the rarity's colour. All drawn in code.
 *   embers    sparks fly up past the card, as from a fire that has just been stirred
 *   rays      a sunburst turns behind the card while gold flecks fall
 *   eclipse   the screen goes dark, card and all, then light breaks out round it
 */
import * as THREE from 'three';
import { glowTexture } from './textures';

export type RevealMoment = 'embers' | 'rays' | 'eclipse';

export interface Moment {
  /** Moves it on; false once it's over. */
  tick(dt: number): boolean;
  /** The player moved on: anything over the card goes at once, the rest fades quickly. */
  hurry(): void;
  dispose(): void;
}

/** When the dark breaks, in seconds. */
export const ECLIPSE_BREAK = 0.62;

const smooth = (t: number) => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };
const between = (a: number, b: number) => a + Math.random() * (b - a);

function canvas(size: number, paint: (g: CanvasRenderingContext2D, s: number) => void): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  paint(c.getContext('2d')!, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

let rays: THREE.Texture | null = null;
/** White rays from the middle, fading outwards. */
const rayTexture = () =>
  (rays ??= canvas(512, (g, s) => {
    g.translate(s / 2, s / 2);
    const fade = g.createRadialGradient(0, 0, s * 0.08, 0, 0, s / 2);
    fade.addColorStop(0, 'rgba(255,255,255,0.95)');
    fade.addColorStop(0.5, 'rgba(255,255,255,0.5)');
    fade.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = fade;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const half = i % 2 ? 0.05 : 0.105;
      g.beginPath();
      g.moveTo(0, 0);
      g.arc(0, 0, s / 2, a - half, a + half);
      g.fill();
    }
  }));

let ring: THREE.Texture | null = null;
/** The sun's edge round the moon. */
const ringTexture = () =>
  (ring ??= canvas(512, (g, s) => {
    const f = g.createRadialGradient(s / 2, s / 2, s * 0.28, s / 2, s / 2, s / 2);
    f.addColorStop(0, 'rgba(255,255,255,0)');
    f.addColorStop(0.16, 'rgba(255,255,255,1)');
    f.addColorStop(0.3, 'rgba(255,255,255,0.4)');
    f.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = f;
    g.fillRect(0, 0, s, s);
  }));

interface Bit { x: number; y: number; z: number; vx: number; vy: number; born: number; life: number; size: number; sway: number }

/** A cloud of glowing specks, each with its own size and life. */
function specks(bits: Bit[], color: THREE.Color, hot: THREE.Color, gravity: number) {
  const n = bits.length;
  const geo = new THREE.BufferGeometry();
  const pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
  const look = new THREE.BufferAttribute(new Float32Array(n * 2), 2);
  geo.setAttribute('position', pos);
  geo.setAttribute('look', look);
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: glowTexture() }, cool: { value: color }, hot: { value: hot }, px: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute vec2 look;
      uniform float px;
      varying float vA;
      void main() {
        vA = look.y;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = look.x * px * projectionMatrix[1][1] / -mv.z;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      uniform vec3 cool;
      uniform vec3 hot;
      varying float vA;
      void main() {
        float a = smoothstep(0.05, 0.75, texture2D(map, gl_PointCoord).a);
        gl_FragColor = vec4(mix(cool, hot, smoothstep(0.55, 1.0, a)), a * vA);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 8;
  // Sizes are in world units: half the canvas's height in pixels turns them into points.
  points.onBeforeRender = (renderer) => void (mat.uniforms.px.value = renderer.domElement.height / 2);
  return {
    points,
    tick(time: number, fade: number) {
      bits.forEach((b, i) => {
        const t = time - b.born;
        const k = t / b.life;
        const on = k > 0 && k < 1;
        pos.setXYZ(i, b.x + b.vx * t + Math.sin(t * 3 + b.sway) * 0.12, b.y + b.vy * t + (gravity * t * t) / 2, b.z);
        look.setXY(i, b.size * (1 - k * 0.5), on ? Math.min(1, k * 8) * (1 - k) ** 0.7 * (0.75 + 0.25 * Math.sin(t * 23 + b.sway)) * fade : 0);
      });
      pos.needsUpdate = look.needsUpdate = true;
    },
    dispose() {
      points.removeFromParent();
      geo.dispose();
      mat.dispose();
    },
  };
}

const plane = (map: THREE.Texture | null, color: THREE.ColorRepresentation, size: number, order: number) => {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ map, color, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
  m.renderOrder = order;
  return m;
};

/** Starts a moment round a card at `at`; tick it every frame. `onBreak`: the instant an eclipse's light breaks out. */
export function playMoment(kind: RevealMoment, scene: THREE.Scene, at: THREE.Vector3, color: string, onBreak?: () => void): Moment {
  const root = new THREE.Group();
  root.position.copy(at);
  scene.add(root);
  const tint = new THREE.Color(color);
  const light = tint.clone().lerp(new THREE.Color('#ffffff'), 0.6);
  const planes: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[] = [];
  const add = (m: (typeof planes)[number], z: number) => {
    m.position.z = z;
    planes.push(m);
    root.add(m);
    return m;
  };
  let cloud: ReturnType<typeof specks>;
  let draw: (time: number, fade: number) => void;
  let length: number;
  let veil: (typeof planes)[number] | null = null;
  let broken = false;

  if (kind === 'embers') {
    length = 2.3;
    const heat = add(plane(glowTexture(), '#ff7a1a', 6, -2), -0.7);
    heat.position.y = -2;
    heat.scale.set(1, 0.6, 1);
    cloud = specks(
      Array.from({ length: 150 }, () => ({ x: between(-2.3, 2.3), y: between(-2.9, -1.7), z: Math.random() < 0.25 ? 0.5 : -0.5, vx: between(-0.35, 0.35), vy: between(2, 5), born: between(0, 1), life: between(0.8, 1.5), size: between(0.16, 0.44), sway: between(0, 6) })),
      new THREE.Color('#ff2a00'), new THREE.Color('#ffe08a'), 0.3,
    );
    draw = (t, fade) => void (heat.material.opacity = 0.75 * smooth(t / 0.25) * (1 - smooth((t - 0.8) / 1.4)) * fade);
  } else if (kind === 'rays') {
    length = 2.8;
    const sun = add(plane(rayTexture(), tint, 11, -3), -0.8);
    const inner = add(plane(rayTexture(), light, 8, -2), -0.7);
    cloud = specks(
      Array.from({ length: 60 }, () => ({ x: between(-2.4, 2.4), y: between(1.6, 3.4), z: Math.random() < 0.3 ? 0.5 : -0.5, vx: between(-0.2, 0.2), vy: between(-1.3, -0.4), born: between(0, 1.2), life: between(1, 1.6), size: between(0.07, 0.18), sway: between(0, 6) })),
      new THREE.Color('#ffb020'), new THREE.Color('#fff6cf'), -0.5,
    );
    draw = (t, fade) => {
      const open = 0.25 + 0.75 * (1 - (1 - Math.min(1, t / 0.55)) ** 3);
      const on = smooth(t / 0.2) * (1 - smooth((t - 1.6) / 1.2)) * fade;
      sun.scale.setScalar(open);
      inner.scale.setScalar(open);
      sun.rotation.z = t * 0.3;
      inner.rotation.z = -t * 0.42;
      sun.material.opacity = on * 0.8;
      inner.material.opacity = on * 0.6;
    };
  } else {
    length = 2.7;
    // Over the card as well: it's only an outline until the light breaks.
    veil = add(plane(null, '#07020f', 60, 9), 0.8);
    const dark = add(plane(null, '#07020f', 60, -4), -0.9);
    const corona = add(plane(ringTexture(), light, 6.2, 10), 0.85);
    const after = add(plane(ringTexture(), tint, 6.2, -2), -0.7);
    cloud = specks(
      Array.from({ length: 90 }, () => {
        const a = between(0, Math.PI * 2);
        const v = between(1.6, 4.6);
        return { x: Math.cos(a) * 1.3, y: Math.sin(a) * 1.6, z: Math.random() < 0.3 ? 0.5 : -0.5, vx: Math.cos(a) * v, vy: Math.sin(a) * v, born: ECLIPSE_BREAK + between(0, 0.12), life: between(0.7, 1.6), size: between(0.08, 0.26), sway: between(0, 6) };
      }),
      tint.clone().lerp(new THREE.Color('#b060ff'), 0.5), new THREE.Color('#ffffff'), 0,
    );
    draw = (t, fade) => {
      const since = t - ECLIPSE_BREAK;
      const closing = smooth(t / 0.28);
      if (veil!.visible) veil!.material.opacity = since < 0 ? closing * 0.88 : 0.88 * (1 - smooth(since / 0.16));
      dark.material.opacity = closing * 0.82 * (1 - smooth((since - 0.7) / 1.1)) * fade;
      corona.scale.setScalar(since < 0 ? 1 : 1 + since * 3.2);
      corona.material.opacity = (since < 0 ? smooth((t - 0.2) / 0.35) * 0.9 : 0.9 * (1 - smooth(since / 0.5))) * fade;
      after.scale.setScalar(1.25 + Math.max(0, since) * 0.25);
      after.material.opacity = (since < 0 ? 0 : smooth(since / 0.15) * (1 - smooth((since - 0.6) / 1.3))) * fade;
    };
  }
  root.add(cloud.points);

  let time = 0;
  let hurried = Infinity;
  return {
    tick(dt) {
      time += dt;
      const fade = 1 - smooth((time - hurried) / 0.3);
      if (kind === 'eclipse' && !broken && time >= ECLIPSE_BREAK && hurried === Infinity) {
        broken = true;
        onBreak?.();
      }
      draw(time, fade);
      cloud.tick(time, fade);
      return time < length && fade > 0;
    },
    hurry() {
      if (hurried === Infinity) hurried = time;
      if (veil) veil.visible = false;
    },
    dispose() {
      cloud.dispose();
      for (const p of planes) {
        p.geometry.dispose();
        p.material.dispose();
      }
      root.removeFromParent();
    },
  };
}
