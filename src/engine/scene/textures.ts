import * as THREE from 'three';

let glow: THREE.Texture | null = null;

/** Soft round glow, used for sparkles and the opening burst. */
export function glowTexture(): THREE.Texture {
  if (glow) return glow;
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.7)');
  g.addColorStop(0.6, 'rgba(200,220,255,0.15)');
  g.addColorStop(1, 'rgba(200,220,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  glow = new THREE.CanvasTexture(c);
  glow.colorSpace = THREE.SRGBColorSpace;
  return glow;
}

let line: THREE.Texture | null = null;

/** Horizontal glowing line, bright in the middle row, fading up and down. */
export function lineGlowTexture(): THREE.Texture {
  if (line) return line;
  const c = document.createElement('canvas');
  c.width = 8;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, 'rgba(160,200,255,0)');
  g.addColorStop(0.4, 'rgba(190,225,255,0.6)');
  g.addColorStop(0.5, 'rgba(255,255,255,1)');
  g.addColorStop(0.6, 'rgba(190,225,255,0.6)');
  g.addColorStop(1, 'rgba(160,200,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 8, 64);
  line = new THREE.CanvasTexture(c);
  line.colorSpace = THREE.SRGBColorSpace;
  return line;
}
