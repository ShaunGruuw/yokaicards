/**
 * What Yokai's own dice look like: Daruma, Chinchirorin, Kitsune, Tanuki, Candle and the kept die. All drawn in code (no
 * picture files). The shapes and the throwing are the engine's (`src/engine/scene/dice.ts`); this only paints faces and
 * makes the things that go with a die: a flame, a leaf and a tail, foxfire, a cushion, a bowl.
 */
import * as THREE from 'three';
import { assetUrl } from '../../../engine/cards/faceRenderer';
import { getElement } from '../elements';
import type { DieFace, DieKind, DieProp, DieSkin } from '../../../engine/scene/dice';

type Paint = CanvasRenderingContext2D;

const RED = '#b8261c';
const INK = '#2a1a16';
const GOLD = '#f0c25a';

const dot = (g: Paint, x: number, y: number, r: number, color: string) => {
  g.fillStyle = color;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
};

/** A number in the middle of a face. */
function number(g: Paint, text: string, y: number, size: number, color: string, edge?: string) {
  g.font = `900 ${size}px system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  if (edge) {
    g.lineJoin = 'round';
    g.lineWidth = size * 0.16;
    g.strokeStyle = edge;
    g.strokeText(text, 64, y + 2);
  }
  g.fillStyle = color;
  g.fillText(text, 64, y + 2);
  if (text === '6' || text === '9') g.fillRect(64 - size * 0.22, y + size * 0.42, size * 0.44, size * 0.08);
}

function canvas(w: number, h: number, paint: (g: Paint) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  paint(c.getContext('2d')!);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const sprite = (map: THREE.Texture, more: Partial<THREE.SpriteMaterial> = {}) => new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, ...more } as THREE.SpriteMaterialParameters));

// ------------------------------------------------------------------ Chinchirorin

/** Pips, as on a Japanese die: the 1 is one big red one. */
export const pipFaces = (): DieFace[] => {
  const at: Record<number, [number, number][]> = {
    1: [[64, 64]],
    2: [[38, 38], [90, 90]],
    3: [[34, 34], [64, 64], [94, 94]],
    4: [[38, 38], [90, 38], [38, 90], [90, 90]],
    5: [[36, 36], [92, 36], [64, 64], [36, 92], [92, 92]],
    6: [[40, 32], [40, 64], [40, 96], [88, 32], [88, 64], [88, 96]],
  };
  return [1, 2, 3, 4, 5, 6].map((n) => ({ color: '#fbf8f0', paint: (g) => at[n].forEach(([x, y]) => dot(g, x, y, n === 1 ? 24 : 11, n === 1 ? '#cf2a1e' : '#1d1a1c')) }));
};

/** A blue and white china bowl of radius 1, seen from above. */
export function chinaBowl(): DieProp {
  const inside = canvas(1024, 256, (g) => {
    const shade = g.createLinearGradient(0, 0, 0, 256);
    shade.addColorStop(0, '#dfe7f2');
    shade.addColorStop(1, '#f7f9fd');
    g.fillStyle = shade;
    g.fillRect(0, 0, 1024, 256);
    g.strokeStyle = g.fillStyle = '#27468f';
    // The rim is at the top of the picture.
    g.fillRect(0, 12, 1024, 12);
    g.fillRect(0, 92, 1024, 5);
    // Waves (seigaiha) between the two lines.
    g.lineWidth = 4;
    for (let row = 0; row < 2; row++) for (let x = row * 32; x <= 1056; x += 64) for (const r of [28, 18, 8]) {
      g.beginPath();
      g.arc(x, 62 + row * 28, r, Math.PI, 0);
      g.stroke();
    }
    g.fillRect(0, 200, 1024, 5);
  });
  inside.wrapS = THREE.RepeatWrapping;
  const curve = Array.from({ length: 24 }, (_, i) => {
    const a = (i / 23) * Math.PI * 0.5;
    return new THREE.Vector2(Math.sin(a), -Math.cos(a) * 0.55);
  });
  const bowl = new THREE.Mesh(new THREE.LatheGeometry(curve, 72), new THREE.MeshStandardMaterial({ map: inside, roughness: 0.18, side: THREE.DoubleSide }));
  const rim = new THREE.Mesh(new THREE.TorusGeometry(1, 0.035, 12, 72), new THREE.MeshStandardMaterial({ color: '#27468f', roughness: 0.2 }));
  rim.rotation.x = Math.PI / 2;
  const object = new THREE.Group();
  const turned = new THREE.Group();
  // Open towards the camera, tipped a little so it reads as a bowl.
  turned.rotation.x = Math.PI / 2 - 0.16;
  turned.add(bowl, rim);
  object.add(turned);
  return { object };
}

// ------------------------------------------------------------------ Daruma

/** A daruma's face: gold brows and beard, and `eyes` painted ones. */
function darumaFace(g: Paint, eyes: number) {
  g.fillStyle = '#f7e6c8';
  g.beginPath();
  g.ellipse(64, 66, 46, 38, 0, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = GOLD;
  g.lineWidth = 5;
  g.stroke();
  for (const [i, x] of [44, 84].entries()) {
    dot(g, x, 62, 15, INK);
    dot(g, x, 62, 12.5, '#ffffff');
    if (eyes > i) dot(g, x, 62, 7.5, INK);
    // Brows, thick as a crane's wings.
    g.strokeStyle = INK;
    g.lineWidth = 7;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x - 14, 42);
    g.quadraticCurveTo(x, 32, x + 14, 42);
    g.stroke();
  }
  g.lineWidth = 5;
  g.beginPath();
  g.moveTo(52, 90);
  g.quadraticCurveTo(64, 84, 76, 90);
  g.stroke();
}

/** Numbers in gold on red; `face`: its own face on every side instead, with these eyes painted. */
export const darumaFaces = (eyes: number | null = null): DieFace[] =>
  [1, 2, 3, 4, 5, 6].map((n) => ({
    color: RED,
    paint: (g) => {
      if (eyes !== null) return darumaFace(g, eyes);
      g.strokeStyle = GOLD;
      g.lineWidth = 5;
      for (const side of [-1, 1]) {
        g.beginPath();
        g.moveTo(64 + side * 50, 24);
        g.quadraticCurveTo(64 + side * 34, 64, 64 + side * 50, 104);
        g.stroke();
      }
      dot(g, 64, 64, 33, '#f7e6c8');
      number(g, String(n), 64, 52, n >= 5 ? RED : INK);
    },
  }));

export const DARUMA_SKIN: DieSkin = { round: 0.34 };

/** It rocks on its round bottom before it settles upright, glowing when both its eyes are open. */
export function darumaGlow(): DieProp {
  const glow = sprite(canvas(128, 128, (g) => {
    const light = g.createRadialGradient(64, 64, 10, 64, 64, 64);
    light.addColorStop(0, 'rgba(255, 214, 110, 0.95)');
    light.addColorStop(1, 'rgba(255, 180, 60, 0)');
    g.fillStyle = light;
    g.fillRect(0, 0, 128, 128);
  }), { blending: THREE.AdditiveBlending });
  glow.position.z = -0.6;
  const object = new THREE.Group();
  object.add(glow);
  return {
    object,
    tick: (t, time, die) => {
      glow.scale.setScalar(2.1 + Math.sin(time * 5) * 0.18);
      if (t >= 1) die.rotateZ(Math.sin(time * 9) * 0.25 * Math.exp(-(time - 0.95) * 2.2));
    },
  };
}

// ------------------------------------------------------------------ Kitsune

const FOXFIRE = '#2f6fd6';

/** A fox mask on each side: red ink on the numbers that hurt most, foxfire blue on the ones that heal most. */
export const kitsuneFaces = (amounts: number[]): DieFace[] => {
  const half = (Math.max(...amounts) + Math.min(...amounts)) / 2;
  return amounts.map((n) => {
    const color = n < half ? FOXFIRE : RED;
    return {
      color: '#fbfaf6',
      paint: (g) => {
        g.fillStyle = color;
        for (const side of [-1, 1]) {
          // Ears, whiskers and the marks beside the eyes.
          g.beginPath();
          g.moveTo(64 + side * 52, 10);
          g.lineTo(64 + side * 46, 40);
          g.lineTo(64 + side * 22, 20);
          g.closePath();
          g.fill();
          g.lineWidth = 4;
          g.lineCap = 'round';
          g.strokeStyle = color;
          for (const [y, up] of [[88, -4], [100, 4]]) {
            g.beginPath();
            g.moveTo(64 + side * 34, y);
            g.lineTo(64 + side * 54, y + up);
            g.stroke();
          }
        }
        number(g, String(n), 64, 56, color);
        g.beginPath();
        g.moveTo(56, 104);
        g.lineTo(72, 104);
        g.lineTo(64, 113);
        g.closePath();
        g.fill();
      },
    };
  });
};

/** A flame's picture, burning upwards. */
const flameMap = (core: string, edge: string) => canvas(64, 96, (g) => {
  const light = g.createRadialGradient(32, 74, 2, 32, 62, 62);
  light.addColorStop(0, '#ffffff');
  light.addColorStop(0.3, core);
  light.addColorStop(1, edge);
  g.fillStyle = light;
  g.filter = 'blur(1.5px)';
  g.beginPath();
  g.moveTo(34, 3);
  g.bezierCurveTo(36, 34, 54, 48, 52, 70);
  g.bezierCurveTo(50, 87, 41, 92, 32, 92);
  g.bezierCurveTo(23, 92, 14, 87, 12, 70);
  g.bezierCurveTo(10, 50, 30, 36, 34, 3);
  g.fill();
});

/** Little blue flames floating round it. */
export function foxfire(): DieProp {
  const object = new THREE.Group();
  const flames = [0, 1, 2, 3].map(() => sprite(flameMap('#8fd0ff', 'rgba(50, 110, 230, 0.75)'), { blending: THREE.AdditiveBlending }));
  object.add(...flames);
  return {
    object,
    tick: (t, time) => flames.forEach((f, i) => {
      const a = time * 1.1 + (i * Math.PI) / 2;
      f.position.set(Math.cos(a) * 0.86, Math.sin(a) * 0.68 + Math.sin(time * 3 + i) * 0.06, 0.6);
      const s = Math.min(1, t * 1.4) * (0.34 + Math.sin(time * 9 + i * 2) * 0.04);
      f.scale.set(s, s * 1.5, 1);
    }),
  };
}

// ------------------------------------------------------------------ Tanuki

const FUR = '#8a5a33';

/** Numbers on brown fur, for a die with plain numbers. */
export const tanukiFaces = (sides: number): DieFace[] =>
  Array.from({ length: sides }, (_, i) => ({
    color: FUR,
    paint: (g, y, room) => {
      dot(g, 64, y, room * 0.44, '#f0ddb8');
      number(g, String(i + 1), y, room * 0.56, INK);
    },
  }));

/** A round brown tanuki that vanishes in smoke; the die that's left still has its leaf and tail. */
export function tanukiDisguise(): DieProp {
  const object = new THREE.Group();
  const fur = (color: string) => new THREE.MeshStandardMaterial({ color, roughness: 0.8 });
  const ball = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.62, 24, 18), fur(FUR));
  const mask = sprite(canvas(128, 128, (g) => {
    g.fillStyle = '#e9cfa2';
    g.beginPath();
    g.ellipse(64, 74, 46, 34, 0, 0, Math.PI * 2);
    g.fill();
    for (const x of [42, 86]) {
      g.fillStyle = '#4a2c18';
      g.beginPath();
      g.ellipse(x, 62, 17, 14, x < 64 ? 0.5 : -0.5, 0, Math.PI * 2);
      g.fill();
      dot(g, x, 62, 6, '#ffffff');
      dot(g, x, 63, 3.5, INK);
    }
    dot(g, 64, 78, 7, INK);
  }));
  mask.position.z = 0.66;
  mask.scale.setScalar(1);
  ball.add(body, mask);
  for (const x of [-0.36, 0.36]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), fur('#4a2c18'));
    ear.position.set(x, 0.52, 0);
    ball.add(ear);
  }
  const leaf = sprite(canvas(128, 128, (g) => {
    g.fillStyle = '#4e9b3a';
    g.beginPath();
    g.moveTo(64, 6);
    g.bezierCurveTo(118, 34, 112, 92, 64, 116);
    g.bezierCurveTo(16, 92, 10, 34, 64, 6);
    g.fill();
    g.strokeStyle = '#d8efb4';
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(64, 16);
    g.lineTo(64, 124);
    for (const y of [48, 72, 94]) {
      g.moveTo(64, y);
      g.lineTo(34, y - 16);
      g.moveTo(64, y);
      g.lineTo(94, y - 16);
    }
    g.stroke();
  }));
  leaf.position.set(0.05, 0.82, 0.3);
  leaf.scale.setScalar(0.5);
  leaf.material.rotation = 0.35;
  // A fat striped tail, sticking out at the side.
  const tail = new THREE.Group();
  for (let i = 0; i < 6; i++) {
    const ring = new THREE.Mesh(new THREE.SphereGeometry([0.13, 0.19, 0.23, 0.23, 0.18, 0.1][i], 14, 10), fur(i % 2 ? '#4a2c18' : '#a06c3e'));
    ring.position.set(0.42 + i * 0.09, -0.48 + i * i * 0.03, -0.25);
    tail.add(ring);
  }
  const smokeMap = canvas(64, 64, (g) => {
    const puff = g.createRadialGradient(32, 32, 4, 32, 32, 31);
    puff.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
    puff.addColorStop(0.7, 'rgba(235, 232, 225, 0.75)');
    puff.addColorStop(1, 'rgba(235, 232, 225, 0)');
    g.fillStyle = puff;
    g.fillRect(0, 0, 64, 64);
  });
  const smoke = Array.from({ length: 9 }, () => sprite(smokeMap));
  object.add(ball, leaf, tail, ...smoke);
  const POOF = 0.42;
  return {
    object,
    tick: (t, time, die) => {
      const changed = t >= POOF;
      ball.visible = !changed;
      ball.rotation.z = -time * 9;
      die.visible = changed;
      tail.rotation.z = Math.sin(time * 6) * 0.12;
      const p = Math.min(1, Math.max(0, (t - POOF) / 0.5));
      smoke.forEach((s, i) => {
        const a = (i / smoke.length) * Math.PI * 2;
        s.visible = changed && p < 1;
        s.position.set(Math.cos(a) * p * 1.1, Math.sin(a) * p * 0.9, 0.9);
        s.scale.setScalar(0.7 + p * 0.7);
        s.material.opacity = 1 - p;
      });
    },
  };
}

// ------------------------------------------------------------------ Candle

const SIZES: DieKind[] = ['d12', 'd10', 'd8', 'd6', 'd4'];
/** How far down the candle has burned: 0 a d12, 1 a d4. */
export const burned = (kind: DieKind) => Math.max(0, SIZES.indexOf(kind)) / (SIZES.length - 1);

/** Wax, with the 1 in red. */
export const candleFaces = (sides: number): DieFace[] =>
  Array.from({ length: sides }, (_, i) => ({
    color: '#efe3c4',
    paint: (g, y, room) => {
      // Runs of wax.
      g.fillStyle = 'rgba(255, 252, 238, 0.9)';
      for (const [x, w, h] of [[18, 12, 44], [42, 9, 26], [88, 11, 34], [108, 9, 52]]) {
        g.fillRect(x - w / 2, 0, w, h);
        dot(g, x, h, w * 0.62, 'rgba(255, 252, 238, 0.9)');
      }
      number(g, String(i + 1), y, room * 0.68, i ? '#5b3a22' : '#c02418', '#efe3c4');
    },
  }));

/** The flame: orange on a tall candle, and blue, as in the ghost story game, by the time it's a d4. `out`: it dies when the die lands. */
export function candleFlame(kind: DieKind, out = false): DieProp {
  const b = burned(kind);
  const warm = new THREE.Color('#ffc861').lerp(new THREE.Color('#7cc4ff'), b);
  const edge = new THREE.Color('#ff7a1c').lerp(new THREE.Color('#2b5fe0'), b);
  const css = (c: THREE.Color, a = 1) => `rgba(${[c.r, c.g, c.b].map((x) => Math.round(THREE.MathUtils.clamp(Math.pow(x, 1 / 2.2), 0, 1) * 255)).join(', ')}, ${a})`;
  const flame = sprite(flameMap(css(warm), css(edge, 0.8)), { blending: THREE.AdditiveBlending });
  const halo = sprite(canvas(128, 128, (g) => {
    const light = g.createRadialGradient(64, 64, 4, 64, 64, 64);
    light.addColorStop(0, css(warm, 0.6));
    light.addColorStop(1, css(edge, 0));
    g.fillStyle = light;
    g.fillRect(0, 0, 128, 128);
  }), { blending: THREE.AdditiveBlending });
  const wick = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.03, 0.22, 8), new THREE.MeshStandardMaterial({ color: '#2b1d16', roughness: 0.9 }));
  const top = kind === 'd6' ? 0.52 : kind === 'd4' ? 0.5 : 0.6;
  wick.position.set(0, top + 0.06, 0);
  halo.position.set(0, top + 0.35, -0.2);
  const object = new THREE.Group();
  object.add(halo, wick, flame);
  return {
    object,
    tick: (t, time) => {
      const live = out && t >= 1 ? Math.max(0, 1 - (time - 0.95) * 5) : 1;
      const flick = 1 + Math.sin(time * 17) * 0.05 + Math.sin(time * 29) * 0.04;
      flame.scale.set(0.42 * live, 0.72 * flick * live, 1);
      flame.position.set(Math.sin(time * 7) * 0.02, top + 0.12 + 0.34 * flick * live, 0.05);
      halo.scale.setScalar(2 * flick * live);
      flame.visible = halo.visible = live > 0.01;
    },
  };
}

// ------------------------------------------------------------------ The kept die

/** Amber with the number glowing inside. */
export const keptFaces = (): DieFace[] =>
  [1, 2, 3, 4, 5, 6].map((n) => ({
    color: '#d9820f',
    paint: (g) => {
      const light = g.createRadialGradient(64, 64, 8, 64, 64, 84);
      light.addColorStop(0, '#ffe08a');
      light.addColorStop(0.55, '#f0a024');
      light.addColorStop(1, '#a8550a');
      g.fillStyle = light;
      g.fillRect(0, 0, 128, 128);
      number(g, String(n), 64, 66, '#4a2203', '#ffeeb8');
    },
  }));

export const KEPT_SKIN: DieSkin = { round: 0.2, glass: true };

/** 'can': tap it and it's used; 'ready': it will be. */
export type KeptGlow = 'off' | 'can' | 'ready';

/** The small purple cushion it rests on. `glow`: asked every frame, blue or gold like the cards on the mat. */
export function cushion(glow?: () => KeptGlow): DieProp {
  const cloth = (color: string) => new THREE.MeshStandardMaterial({ color, roughness: 0.75 });
  const pad = new THREE.Mesh(new THREE.SphereGeometry(0.95, 28, 16), cloth('#6b2f86'));
  pad.scale.set(1, 0.32, 0.6);
  pad.position.set(0, -0.62, -0.15);
  const object = new THREE.Group();
  object.add(pad);
  for (const x of [-0.92, 0.92]) {
    const tassel = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.34, 10), cloth('#e7b94c'));
    tassel.position.set(x, -0.72, 0.05);
    object.add(tassel);
  }
  if (!glow) return { object };
  const light = sprite(canvas(128, 128, (g) => {
    const l = g.createRadialGradient(64, 64, 20, 64, 64, 64);
    l.addColorStop(0, 'rgba(255, 255, 255, 1)');
    l.addColorStop(0.45, 'rgba(255, 255, 255, 0.75)');
    l.addColorStop(1, 'rgba(255, 255, 255, 0)');
    g.fillStyle = l;
    g.fillRect(0, 0, 128, 128);
  }), { opacity: 0 });
  light.position.z = -0.7;
  object.add(light);
  return {
    object,
    tick: (_t, time) => {
      const now = glow();
      if (now !== 'off') light.material.color.set(now === 'ready' ? '#ffc83d' : '#4fb8ff');
      light.material.opacity += ((now === 'off' ? 0 : 0.95) - light.material.opacity) * 0.15;
      light.scale.setScalar(2.5 + Math.sin(time * 3.5) * 0.15);
    },
  };
}

// ------------------------------------------------------------------ The Element and Weighted Dice

const elementImages = new Map<string, HTMLImageElement>();

/** A face of the Element Die: the element's icon on paper, so its own colours show. */
export function elementFace(id: string): DieFace {
  const icon = getElement(id)?.icon;
  if (!icon) return { color: '#f4ead6', text: id[0] };
  let image = elementImages.get(id);
  if (!image) {
    image = new Image();
    image.src = assetUrl(icon);
    elementImages.set(id, image);
  }
  return { color: '#f4ead6', image };
}

/** The faces of a Weighted Die: its numbers on paper, gold once a face has gone up and grey once it's down to 0. */
export const weightedFaces = (amounts: number[]): DieFace[] => {
  const usual = amounts.reduce((x, y) => x + y, 0) / amounts.length;
  return amounts.map((n) => ({ color: n === 0 ? '#8d8f98' : n > usual ? '#f2c14e' : '#f4ead6', text: String(n) }));
};
