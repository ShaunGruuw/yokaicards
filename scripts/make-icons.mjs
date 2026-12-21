// Builds the app icons from the kitsune mask (shared with Yokai Idle) placed on a tilted card,
// so the two games are related at a glance but not confused in a tab bar.
//
// Usage: npm run make-icons
// Input:  public/yokai/assets/brand/kitsune-mask.png   (originally copied from Yokai Idle)
// Output: public/yokai/favicon-16x16.png, favicon-32x32.png, apple-touch-icon.png,
//         android-chrome-192x192.png, android-chrome-512x512.png, maskable-512x512.png,
//         public/yokai/assets/brand/icon-512.png

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public/yokai');
const mask = path.join(pub, 'assets/brand/kitsune-mask.png');

const S = 512;

/** Card behind the mask: indigo face, gold edge, tilted. */
const cardSvg = (withBackground) => `
<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">
  <defs>
    <linearGradient id="face" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#5a3aa8"/>
      <stop offset="1" stop-color="#1c1240"/>
    </linearGradient>
    <linearGradient id="edge" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#fff1b8"/>
      <stop offset="0.45" stop-color="#f2c84b"/>
      <stop offset="0.55" stop-color="#fff4c8"/>
      <stop offset="1" stop-color="#b8801c"/>
    </linearGradient>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#e4ebff"/>
      <stop offset="1" stop-color="#9fb2e6"/>
    </linearGradient>
  </defs>
  ${withBackground ? `<rect width="${S}" height="${S}" fill="url(#bg)"/>` : ''}
  <g transform="rotate(-10 256 290)">
    <rect x="128" y="112" width="256" height="358" rx="26" fill="url(#edge)"/>
    <rect x="144" y="128" width="224" height="326" rx="16" fill="url(#face)"/>
    <circle cx="256" cy="356" r="44" fill="#c8463d" stroke="#f2c84b" stroke-width="7"/>
  </g>
</svg>`;

async function build(size, withBackground) {
  const maskPng = await sharp(mask).resize(Math.round(S * 0.7)).png().toBuffer();
  const full = await sharp(Buffer.from(cardSvg(withBackground)))
    .composite([{ input: maskPng, left: Math.round(S * 0.15), top: Math.round(S * 0.02) }])
    .png()
    .toBuffer();
  return sharp(full).resize(size, size).png().toBuffer();
}

/** Android crops this one to its own shape, so the picture stays inside the middle 80% and the background fills the rest. */
async function buildMaskable() {
  const inner = Math.round(S * 0.8);
  const bg = `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}"><defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e4ebff"/><stop offset="1" stop-color="#9fb2e6"/></linearGradient></defs><rect width="${S}" height="${S}" fill="url(#bg)"/></svg>`;
  return sharp(Buffer.from(bg))
    .composite([{ input: await build(inner, false), gravity: 'centre' }])
    .png()
    .toBuffer();
}

const outputs = [
  ['favicon-16x16.png', 16, false],
  ['favicon-32x32.png', 32, false],
  ['android-chrome-192x192.png', 192, false],
  ['android-chrome-512x512.png', 512, false],
  // iOS fills transparency with black, so the touch icon gets the app's background.
  ['apple-touch-icon.png', 180, true],
  ['assets/brand/icon-512.png', 512, false],
];
for (const [file, size, bg] of outputs) {
  await sharp(await build(size, bg)).toFile(path.join(pub, file));
  console.log(`${file} ${size}x${size}`);
}
await sharp(await buildMaskable()).toFile(path.join(pub, 'maskable-512x512.png'));
console.log('maskable-512x512.png 512x512');
