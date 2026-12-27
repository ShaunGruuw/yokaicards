import * as THREE from 'three';
import type { Foil, FoilPattern } from '../data/rarities';

export const CARD_W = 2.5;
export const CARD_H = (CARD_W * 88) / 63;
export const CARD_T = 0.014;
const CARD_R = 0.11;

function roundedRectShape(w: number, h: number, r: number) {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

/** Geometries are shared by every card. */
let shared: { face: THREE.ShapeGeometry; back: THREE.ShapeGeometry; edge: THREE.ExtrudeGeometry; edgeMat: THREE.Material } | null = null;

function getShared() {
  if (shared) return shared;
  const shape = roundedRectShape(CARD_W, CARD_H, CARD_R);

  const face = new THREE.ShapeGeometry(shape, 8);
  // ShapeGeometry UVs are in shape units; remap to 0..1 across the card.
  const uv = face.attributes.uv as THREE.BufferAttribute;
  const pos = face.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, pos.getX(i) / CARD_W + 0.5, pos.getY(i) / CARD_H + 0.5);
  }
  face.translate(0, 0, CARD_T / 2 + 0.0008);

  const back = face.clone();
  back.translate(0, 0, -(CARD_T / 2 + 0.0008));
  back.rotateY(Math.PI);
  back.translate(0, 0, -(CARD_T / 2 + 0.0008));

  const edge = new THREE.ExtrudeGeometry(shape, { depth: CARD_T, bevelEnabled: false, curveSegments: 8 });
  edge.translate(0, 0, -CARD_T / 2);

  const edgeMat = new THREE.MeshStandardMaterial({ color: 0xe9ecf3, metalness: 0.3, roughness: 0.45 });
  shared = { face, back, edge, edgeMat };
  return shared;
}

export interface CardObject {
  group: THREE.Group;
  dispose(): void;
}

/** The thickness of a clear plastic card: faint, so the face reads as see-through. */
let glassEdgeMat: THREE.Material | null = null;
function glassEdge() {
  glassEdgeMat ??= new THREE.MeshStandardMaterial({ color: 0xdfeeff, metalness: 0.1, roughness: 0.15, transparent: true, opacity: 0.18, depthWrite: false });
  return glassEdgeMat;
}

/** Near-white paper just behind a glass face, so the card behind it doesn't show through. */
let paperMat: THREE.Material | null = null;
let paperGeo: THREE.BufferGeometry | null = null;
function paperMesh() {
  paperMat ??= new THREE.MeshBasicMaterial({ color: 0xf6f4ee, toneMapped: false });
  if (!paperGeo) {
    paperGeo = getShared().face.clone();
    // Just behind the face, inside the card's thickness.
    paperGeo.translate(0, 0, -0.0016);
  }
  return new THREE.Mesh(paperGeo, paperMat);
}

/** Edge (thickness) materials, one per tier colour, shared by all cards of that tier. */
const edgeMats = new Map<string, THREE.Material>();
function edgeMaterial(color: string) {
  let m = edgeMats.get(color);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, metalness: 0.35, roughness: 0.4 });
    edgeMats.set(color, m);
  }
  return m;
}

// ------------------------------------------------------------------ foil

/** Shared clock for every foil card (advanced once per frame by updateFoil). */
const foilTime = { value: 0 };
const foilMats = new Map<string, THREE.ShaderMaterial>();

/** How bright each pattern is at `vUv` (0 to 1), `turn` being how the card is tilted. */
const FOIL_PATTERN: Record<FoilPattern, string> = {
  sweep: 'return 0.0;',
  // Fine rays from behind the character, brightening in turn as the card tilts.
  rays: `
    vec2 p = (vUv - vec2(0.5, 0.56)) * vec2(1.0, 1.397);
    float a = atan(p.y, p.x);
    float ray = pow(0.5 + 0.5 * cos(a * 22.0), 7.0);
    float lit = pow(0.5 + 0.5 * cos(a * 2.0 - uTime * 0.7 + turn * 5.0), 2.0);
    return 0.65 * ray * lit * smoothstep(0.15, 0.5, length(p));`,
  // Four-pointed stars scattered over the card, each twinkling in its own time.
  stars: `
    float sum = 0.0;
    for (int layer = 0; layer < 2; layer++) {
      vec2 g = vUv * vec2(1.0, 1.397) * (layer == 0 ? 7.0 : 12.0) + float(layer) * 3.7;
      vec2 cell = floor(g);
      vec2 r = fract(sin(vec2(dot(cell, vec2(127.1, 311.7)), dot(cell, vec2(269.5, 183.3)))) * 43758.5453);
      vec2 q = abs(fract(g) - 0.25 - r * 0.5);
      float star = smoothstep(0.24, 0.0, q.x + q.y + 9.0 * q.x * q.y * 4.0);
      sum += star * pow(0.5 + 0.5 * sin(uTime * (0.8 + r.x) + r.y * 6.283 + turn * 9.0), 5.0);
    }
    return min(1.0, sum);`,
  // Overlapping wave scales, lit where the band passes.
  waves: `
    vec2 g = vUv * vec2(1.0, 1.397) * 7.0;
    float best = 0.0;
    for (int k = 2; k >= 0; k--) {
      float row = floor(g.y * 2.0) - float(k);
      vec2 c = vec2((floor(g.x - mod(row, 2.0) * 0.5) + 0.5 + mod(row, 2.0) * 0.5), row * 0.5);
      float d = length(g - c);
      if (d < 0.5) best = smoothstep(0.55, 0.95, 0.5 + 0.5 * cos(d * 37.7));
    }
    return best * (0.25 + 0.75 * pow(0.5 + 0.5 * sin(vUv.y * 5.0 + vUv.x * 3.0 - uTime * 0.9 + turn * 5.0), 2.0));`,
};

/**
 * Rainbow foil: a soft diagonal band of light that sweeps across the face on its own and slides
 * further as the card tilts (driven by the face normal in view space), plus a faint rainbow tint.
 * Any pattern but 'sweep' is drawn as well, and the band is softer under it.
 * Drawn additively over the face, so it only ever brightens the art.
 */
function foilMaterial({ strength, pattern }: Foil): THREE.ShaderMaterial {
  const key = `${pattern}:${strength}`;
  let m = foilMats.get(key);
  if (m) return m;
  m = new THREE.ShaderMaterial({
    uniforms: { uTime: foilTime, uStrength: { value: strength } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vN;
      void main() {
        vUv = uv;
        vN = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uStrength;
      varying vec2 vUv;
      varying vec3 vN;
      vec3 hue(float h) {
        return clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
      }
      float shape(float turn) {
        ${FOIL_PATTERN[pattern]}
      }
      void main() {
        float d = vUv.x * 0.8 + vUv.y * 0.6 + vN.x * 1.6 - vN.y * 0.9;
        float s = fract(d * 0.5 - uTime * 0.12);
        float band = smoothstep(0.0, 0.12, s) * (1.0 - smoothstep(0.12, 0.32, s));
        vec3 rainbow = mix(vec3(1.0), hue(d * 1.3 + uTime * 0.05), 0.65);
        float lines = shape(vN.x * 1.6 - vN.y * 0.9);
        gl_FragColor = vec4(rainbow, (band * ${pattern === 'sweep' ? '0.85' : '0.55'} + lines * 0.6 + 0.07) * uStrength);
      }`,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    // Sits exactly on the face; pull it forward in depth so it never z-fights.
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  foilMats.set(key, m);
  return m;
}

/** Advance the foil sweep; call once per frame with elapsed seconds. */
export function updateFoil(t: number) {
  foilTime.value = t;
}

/**
 * `edgeColor` tints the card's thickness to match its tier edge; omitted = silver.
 * `foil` adds a foil sheen to the face (rarities.ts foilOf); none = plain.
 */
export function createCardObject(front: HTMLCanvasElement, back: THREE.Texture, anisotropy: number, edgeColor?: string, foil?: Foil, opts: { sharp?: boolean; glass?: boolean; paper?: boolean; clearBack?: boolean } = {}): CardObject {
  const { face, back: backGeo, edge } = getShared();
  const edgeMat = opts.glass ? glassEdge() : edgeColor ? edgeMaterial(edgeColor) : getShared().edgeMat;
  const frontTex = new THREE.CanvasTexture(front);
  frontTex.colorSpace = THREE.SRGBColorSpace;
  frontTex.anisotropy = anisotropy;

  // A glass face (Clear cards) is mostly transparent: blend it, and don't hide what's behind.
  // `clearBack`: no card back either; from behind you see the face mirrored through the plastic.
  // Only where the card's back would give nothing away (the gallery's viewer), not face down in a pack or a battle.
  const clearBack = !!opts.glass && !!opts.clearBack;
  const frontMat = new THREE.MeshBasicMaterial({ map: frontTex, toneMapped: false, transparent: !!opts.glass, depthWrite: !opts.glass, side: clearBack ? THREE.DoubleSide : THREE.FrontSide });
  // `sharp`: sample one mip level finer than the GPU would pick, so a big face drawn small stays
  // crisp (text readable) instead of blending down to a soft copy.
  if (opts.sharp) {
    frontMat.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace(
        '#include <map_fragment>',
        'vec4 sampledDiffuseColor = texture2D( map, vMapUv, -1.0 ); diffuseColor *= sampledDiffuseColor;',
      );
    };
    frontMat.customProgramCacheKey = () => 'card-sharp';
  }
  const backMat = new THREE.MeshBasicMaterial({ map: back, toneMapped: false });

  const group = new THREE.Group();
  group.add(new THREE.Mesh(edge, edgeMat), new THREE.Mesh(face, frontMat));
  if (!clearBack) group.add(new THREE.Mesh(backGeo, backMat));
  if (foil) group.add(new THREE.Mesh(face, foilMaterial(foil)));
  // `paper`: a glass face over near-white paper instead of whatever is behind the card.
  if (opts.glass && opts.paper) group.add(paperMesh());

  return {
    group,
    dispose() {
      frontTex.dispose();
      frontMat.dispose();
      backMat.dispose();
      group.removeFromParent();
    },
  };
}

export function createBackTexture(canvas: HTMLCanvasElement, anisotropy: number) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}
