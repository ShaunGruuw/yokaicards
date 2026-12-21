// Yokai's profile pictures: each yokai's face cut out of its own card art, unchanged, as a small
// square (the app rounds it off).
//
//   node scripts/build-portraits.mjs
//
// src/games/yokai/portraits.json: card id → [x, y, size]. x and y are where the middle of the head
// is (0..1 of the art's width and height), size is the square's side (a share of the art's height).
// Add a line there for a new yokai, then run this.

import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = fileURLToPath(new URL('..', import.meta.url));
const json = (path) => JSON.parse(readFileSync(root + path, 'utf8'));
const cards = new Map(json('src/games/yokai/cards.json').map((c) => [c.id, c]));
const out = `${root}public/yokai/assets/portraits`;
const SIZE = 256;
mkdirSync(out, { recursive: true });

const portraits = Object.entries(json('src/games/yokai/portraits.json'));
for (const [id, [x, y, size]] of portraits) {
  const card = cards.get(id);
  if (!card) throw new Error(`portraits.json: no card "${id}"`);
  const art = sharp(`${root}public/yokai/${card.art}`);
  const { width, height } = await art.metadata();
  const side = Math.round(size * height);
  // A head near the edge: move the square back inside the art rather than leave a gap.
  const inside = (middle, length) => Math.max(0, Math.min(length - side, Math.round(middle - side / 2)));
  await art
    .extract({ left: inside(x * width, width), top: inside(y * height, height), width: side, height: side })
    .resize(SIZE, SIZE)
    .webp({ quality: 86 })
    .toFile(`${out}/${id}.webp`);
}
console.log(`${portraits.length} portraits in public/yokai/assets/portraits/`);
