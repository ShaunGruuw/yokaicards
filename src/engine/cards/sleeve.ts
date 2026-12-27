/**
 * The clear sleeve a card in play sits in, seen only while a see-through card slides into it from its open top
 * (CardTable). Made for a card CARD_W wide, centred on it. All drawn in code.
 */
import * as THREE from 'three';
import { CARD_H, CARD_W } from './cardMesh';

/** The sleeve is a little bigger than the card in it. */
const W = CARD_W * 1.07;
const H = CARD_H * 1.05;
const TEX_W = 320;
const TEX_H = Math.round((TEX_W * H) / W);

function texture(paint: (g: CanvasRenderingContext2D, w: number, h: number) => void) {
  const c = document.createElement('canvas');
  c.width = TEX_W;
  c.height = TEX_H;
  paint(c.getContext('2d')!, TEX_W, TEX_H);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Thin film, welded down both sides and along the bottom; open at the top, with a thumb notch. Kept for every sleeve. */
let film: THREE.Texture | null = null;
const filmTexture = () =>
  (film ??= texture((g, w, h) => {
    const notch = w * 0.13;
    g.beginPath();
    g.moveTo(3, 3);
    g.lineTo(w / 2 - notch, 3);
    g.arc(w / 2, 3, notch, Math.PI, 0, true);
    g.lineTo(w - 3, 3);
    g.lineTo(w - 3, h - 14);
    g.quadraticCurveTo(w - 3, h - 3, w - 14, h - 3);
    g.lineTo(14, h - 3);
    g.quadraticCurveTo(3, h - 3, 3, h - 14);
    g.closePath();
    const sheen = g.createLinearGradient(0, 0, w, h);
    sheen.addColorStop(0, 'rgba(225,242,255,0.26)');
    sheen.addColorStop(0.35, 'rgba(225,242,255,0.07)');
    sheen.addColorStop(0.5, 'rgba(255,255,255,0.2)');
    sheen.addColorStop(0.62, 'rgba(225,242,255,0.06)');
    sheen.addColorStop(1, 'rgba(225,242,255,0.2)');
    g.fillStyle = sheen;
    g.fill();
    g.strokeStyle = 'rgba(70,110,150,0.55)';
    g.lineWidth = 6;
    g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.95)';
    g.lineWidth = 3;
    g.stroke();
  }));

/** A slanted band of light, moved across by the texture's offset. */
let streak: THREE.Texture | null = null;
const streakTexture = () =>
  (streak ??= texture((g, w, h) => {
    const band = g.createLinearGradient(0, h * 0.36, w * 0.2, h * 0.64);
    band.addColorStop(0, 'rgba(255,255,255,0)');
    band.addColorStop(0.42, 'rgba(190,230,255,0.45)');
    band.addColorStop(0.5, 'rgba(255,255,255,1)');
    band.addColorStop(0.58, 'rgba(190,230,255,0.45)');
    band.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = band;
    g.fillRect(0, 0, w, h);
  }));

export interface Sleeve {
  object: THREE.Group;
  /** `film`: how visible the sleeve is, 0 to 1. `streak`: how far down the light is, 0 (above) to 1 (gone past the bottom). */
  set(film: number, streak: number): void;
  dispose(): void;
}

export function makeSleeve(): Sleeve {
  const geo = new THREE.PlaneGeometry(W, H);
  const front = new THREE.MeshBasicMaterial({ map: filmTexture(), transparent: true, depthWrite: false, toneMapped: false });
  // Its own copy of the texture, as each streak is somewhere else (the picture itself is shared).
  const light = streakTexture().clone();
  const shine = new THREE.MeshBasicMaterial({ map: light, transparent: true, depthWrite: false, toneMapped: false });
  const object = new THREE.Group();
  const [a, b] = [new THREE.Mesh(geo, front), new THREE.Mesh(new THREE.PlaneGeometry(CARD_W, CARD_H), shine)];
  a.renderOrder = 6;
  b.renderOrder = 7;
  object.add(a, b);
  return {
    object,
    set(visible, at) {
      front.opacity = visible;
      light.offset.y = at * 1.5 - 0.75;
      shine.opacity = at > 0 && at < 1 ? 0.85 : 0;
    },
    dispose() {
      object.removeFromParent();
      geo.dispose();
      b.geometry.dispose();
      front.dispose();
      shine.dispose();
      light.dispose();
    },
  };
}
