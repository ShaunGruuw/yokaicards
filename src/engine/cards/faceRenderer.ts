import { game } from '@game';
import { RARITIES } from '../data/rarities';
import type { CardBackStyle, CardBadge, CardStatRow, CardStats } from '../data/game';
import type { ArtTint, CardDef } from '../data/types';
import { mixColor } from './color';
import { t } from '../text';

/** Card face texture size. 63:88 ratio. */
export const FACE_W = 1024;
export const FACE_H = 1430;

const EDGE = 26; // silver outer edge
const INNER_R = 28;

export const FONT_TITLE = '"Yusei Magic", "M PLUS Rounded 1c", sans-serif';
export const FONT_BODY = '"M PLUS Rounded 1c", "Segoe UI", system-ui, sans-serif';

let fontsReady: Promise<void> | null = null;

/** Canvas text only uses a font once it is loaded, so wait for every face/glyph we draw. */
export function ensureFonts(): Promise<void> {
  fontsReady ??= Promise.all([
    document.fonts.load(`64px ${FONT_TITLE}`, `AaZzōū${game.cardBack.glyph}`),
    document.fonts.load(`500 38px ${FONT_BODY}`, 'Aaōū'),
    document.fonts.load(`700 38px ${FONT_BODY}`, 'Aaōū'),
  ]).then(
    () => undefined,
    () => void (fontsReady = null), // Draw with the device's own font this time, and try again next time.
  );
  return fontsReady;
}

const imageCache = new Map<string, Promise<HTMLImageElement>>();

/**
 * Loads an image. `cache` keeps the decoded image for the session — use it for small,
 * reused images (icons, pack cover art), not for the 93 character arts (≈6 MB each decoded).
 */
export function loadImage(url: string, cache = true): Promise<HTMLImageElement> {
  const cached = imageCache.get(url);
  if (cached) return cached;
  const p = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load ${url}`));
    img.src = url;
  });
  if (cache) {
    imageCache.set(url, p);
    p.catch(() => imageCache.delete(url));
  }
  return p;
}

/** How long the game's start may wait for one picture. Long, because a slow connection should still get its pack covers. */
const START_WAIT_MS = 20_000;

/** An image the game can start without: tried twice, then null, also when it takes too long. */
export function loadImageOrNull(url: string): Promise<HTMLImageElement | null> {
  return within(START_WAIT_MS, loadImage(url).catch(() => loadImage(url))).catch((e) => {
    console.warn(`Starting without ${url}`, e);
    return null;
  });
}

/** A picture to draw: a loaded one, or a tinted copy. */
type Art = HTMLImageElement | HTMLCanvasElement;
const artSize = (a: Art) => (a instanceof HTMLImageElement ? { w: a.naturalWidth, h: a.naturalHeight } : { w: a.width, h: a.height });

/** The drawing as a silhouette (CardDef.artTint). */
function tinted(img: Art, { color, glow, detail }: ArtTint): HTMLCanvasElement {
  const { w, h } = artSize(img);
  const layer = () => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return [c, c.getContext('2d')!] as const;
  };
  const [body, b] = layer();
  b.drawImage(img, 0, 0);
  if (detail) {
    // Without its colours; the blend also fills the empty parts, so they're cut out again.
    b.globalCompositeOperation = 'saturation';
    b.fillStyle = '#808080';
    b.fillRect(0, 0, w, h);
    b.globalCompositeOperation = 'destination-in';
    b.drawImage(img, 0, 0);
  }
  b.globalCompositeOperation = 'source-atop';
  b.globalAlpha = 1 - detail;
  b.fillStyle = color;
  b.fillRect(0, 0, w, h);
  const [out, o] = layer();
  // A shadow, not ctx.filter: Safari has no canvas filters.
  o.shadowColor = glow;
  o.shadowBlur = Math.max(8, w / 22);
  o.drawImage(body, 0, 0);
  o.drawImage(body, 0, 0);
  return out;
}

export const assetUrl = (path: string) => `${import.meta.env.BASE_URL}${path}`;

const CODE_ART = 'code:';
/** Pictures drawn in code, by name. Each is ~2 MB, so only the latest few are kept: the finished faces have caches of their own. */
const DRAWN_CACHE_SIZE = 4;
const drawnArt = new Map<string, Promise<HTMLCanvasElement>>();

/** A card's picture, from its file or drawn in code (GameDef.artFromCode), or its backup when that fails. */
async function loadArt(card: CardDef): Promise<Art> {
  const code = game.artFromCode;
  if (!code || !card.art.startsWith(CODE_ART)) return loadImage(assetUrl(card.art), false);
  const name = card.art.slice(CODE_ART.length);
  let p = drawnArt.get(name);
  if (!p) {
    p = code.draw(name);
    p.catch(() => drawnArt.delete(name));
    drawnArt.set(name, p);
    while (drawnArt.size > DRAWN_CACHE_SIZE) drawnArt.delete(drawnArt.keys().next().value!);
  }
  return p.catch((e) => {
    console.warn(`Couldn't draw ${name}`, e);
    return loadImage(assetUrl(code.backup(card)));
  });
}

const artUrls = new Map<string, string>();
/**
 * A card's picture alone, small, for an <img>. One drawn in code starts as its backup; `ready` is called with the real one
 * when it's drawn (never, if it's there already).
 */
export function cardArtUrl(card: CardDef, ready: (url: string) => void): string {
  const code = game.artFromCode;
  if (!code || !card.art.startsWith(CODE_ART)) return assetUrl(card.art);
  const known = artUrls.get(card.art);
  if (known) return known;
  void loadArt(card)
    .then(async (art) => {
      if (!(art instanceof HTMLCanvasElement)) return;
      const url = artUrls.get(card.art) ?? (await canvasToUrl(scaleCanvas(art, 128)));
      artUrls.set(card.art, url);
      ready(url);
    })
    .catch(() => undefined);
  return assetUrl(code.backup(card));
}

/** Full-size faces are ~6 MB each, so only the most recent few are kept. */
const FACE_CACHE_SIZE = 15;
const faceCache = new Map<string, Promise<HTMLCanvasElement>>();

/** Renders (or reuses a recent render of) the full-size face canvas for a card. */
export function getCardFace(card: CardDef): Promise<HTMLCanvasElement> {
  let p = faceCache.get(card.id);
  if (p) {
    // Refresh LRU position.
    faceCache.delete(card.id);
    faceCache.set(card.id, p);
    return p;
  }
  p = (async () => {
    await ensureFonts();
    const badge = game.card.badge(card);
    const stats = game.card.stats?.(card) ?? null;
    // A see-through card can borrow another card's picture (CardStats.overlay.artOf).
    const artCard = (stats?.overlay?.artOf && game.cards.find((c) => c.id === stats.overlay!.artOf)) || card;
    const [img, icon, second, icons] = await Promise.all([
      loadArt(artCard).then((img) => (artCard.artTint ? tinted(img, artCard.artTint) : img)),
      badge?.icon ? loadImage(assetUrl(badge.icon)).catch(() => null) : Promise.resolve(null),
      badge?.second ? loadImage(assetUrl(badge.second.icon)).catch(() => null) : Promise.resolve(null),
      stats ? loadStatIcons(stats) : Promise.resolve(new Map<string, HTMLImageElement>()),
    ]);
    return drawCardFace(card, img, [icon, second], stats, icons, artCard.artFit);
  })();
  p.catch(() => faceCache.delete(card.id));
  faceCache.set(card.id, p);
  while (faceCache.size > FACE_CACHE_SIZE) faceCache.delete(faceCache.keys().next().value!);
  return p;
}

/** How long an opened card may take to load before its backup face is shown. */
const FACE_WAIT_MS = 10_000;
/** Cards that didn't load last time: they get a short wait, so the results don't make the player wait all over again. */
const slowCards = new Set<string>();

async function inTime<T>(card: CardDef, p: Promise<T>): Promise<T> {
  try {
    const done = await within(slowCards.has(card.id) ? 1000 : FACE_WAIT_MS, p);
    slowCards.delete(card.id);
    return done;
  } catch (e) {
    slowCards.add(card.id);
    throw e;
  }
}

/**
 * A card's face, whatever happens: for cards the player has just been given, which must show even when a picture doesn't load
 * (tried twice) or takes too long. The backup face has the card's name and text, with the game's backup picture or none.
 */
export async function getCardFaceOrBackup(card: CardDef): Promise<HTMLCanvasElement> {
  try {
    return await inTime(card, getCardFace(card).catch(() => getCardFace(card)));
  } catch (e) {
    console.warn(`Showing ${card.id} without its picture`, e);
    const path = game.artFromCode?.backup(card);
    const art: Art = (path && (await within(2000, loadImage(assetUrl(path))).catch(() => null))) || document.createElement('canvas');
    // Not kept, so the real face is tried again next time. The crop is for the real picture.
    return drawCardFace({ ...card, artFit: { zoom: 0.5, x: 0.5, y: 0.4 } }, art, [null, null], game.card.stats?.(card) ?? null);
  }
}

function within<T>(ms: number, p: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Not loaded after ${ms / 1000} s`)), ms);
    p.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

const SMALL_W = 320;
const smallCache = new Map<string, Promise<HTMLCanvasElement>>();

/**
 * A reduced face canvas (320 px wide) for screens that show many 3D cards at once (the deck
 * builder). Cached for the session: ~0.4 MB each instead of ~6 MB for a full face.
 */
/** True when the card's face is see-through plastic (CardStats.overlay): its 3D card must blend. */
export function faceIsGlass(card: CardDef): boolean {
  return !!game.card.stats?.(card)?.overlay;
}

export function getCardFaceSmall(card: CardDef): Promise<HTMLCanvasElement> {
  let p = smallCache.get(card.id);
  if (!p) {
    p = getCardFace(card).then((face) => scaleCanvas(face, SMALL_W));
    p.catch(() => smallCache.delete(card.id));
    smallCache.set(card.id, p);
  }
  return p;
}

const SHARP_W = 720;
const SHARP_CACHE_SIZE = 40;
const sharpCache = new Map<string, Promise<HTMLCanvasElement>>();

/**
 * A face canvas 720 px wide: sharp for cards shown large on the table (a hand, a battle mat), at
 * ~2 MB each. The most recent 40 are kept.
 */
export function getCardFaceSharp(card: CardDef): Promise<HTMLCanvasElement> {
  let p = sharpCache.get(card.id);
  if (p) {
    sharpCache.delete(card.id);
    sharpCache.set(card.id, p);
    return p;
  }
  p = getCardFace(card).then((face) => scaleCanvas(face, SHARP_W));
  p.catch(() => sharpCache.delete(card.id));
  sharpCache.set(card.id, p);
  while (sharpCache.size > SHARP_CACHE_SIZE) sharpCache.delete(sharpCache.keys().next().value!);
  return p;
}

const THUMB_W = 512;
const thumbCache = new Map<string, Promise<string>>();

/** Small card image (object URL) for HTML grids. Cached for the session; cheap to keep. */
export function getCardThumb(card: CardDef): Promise<string> {
  let p = thumbCache.get(card.id);
  if (!p) {
    p = getCardFace(card).then((face) => canvasToUrl(scaleCanvas(face, THUMB_W)));
    p.catch(() => thumbCache.delete(card.id));
    thumbCache.set(card.id, p);
  }
  return p;
}

/** Like getCardThumb, but never fails to load (getCardFaceOrBackup). */
export function getCardThumbOrBackup(card: CardDef): Promise<string> {
  return inTime(card, getCardThumb(card)).catch(async () => canvasToUrl(scaleCanvas(await getCardFaceOrBackup(card), THUMB_W)));
}

const silhouetteCache = new Map<string, Promise<string>>();

/** Takes the colour out of a drawing: its dark lines stay, the rest turns to white paper. */
function toOutline(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const image = ctx.getImageData(0, 0, w, h);
  const d = image.data;
  for (let i = 0; i < d.length; i += 4) {
    const light = (0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]) / 255;
    const paper = Math.min(1, Math.max(0, (light - 0.36) / 0.14)); // 0 = a line, 1 = paper
    d[i] = 112 + (255 - 112) * paper;
    d[i + 1] = 92 + (253 - 92) * paper;
    d[i + 2] = 128 + (250 - 128) * paper;
  }
  ctx.putImageData(image, 0, 0);
}

/** A picture as an uncoloured outline, `width` pixels wide (image URL). */
export function outlineOf(img: HTMLImageElement, width: number): Promise<string> {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = Math.round((width * img.naturalHeight) / img.naturalWidth);
  const ctx = c.getContext('2d')!;
  ctx.drawImage(img, 0, 0, c.width, c.height);
  toOutline(ctx, c.width, c.height);
  return canvasToUrl(c);
}

/** A card the player doesn't own yet: its dark silhouette, or its outline (GameDef.missingCards). */
export function getCardSilhouette(card: CardDef): Promise<string> {
  let p = silhouetteCache.get(card.id);
  if (!p) {
    p = loadArt(card).then((art) => {
      const { w: aw, h: ah } = artSize(art);
      const w = THUMB_W, h = Math.round((THUMB_W * FACE_H) / FACE_W);
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d')!;
      const s = w / FACE_W;
      // Art drawn with the card's framing, then filled flat.
      const fit = card.artFit;
      const iw = FACE_W - EDGE * 2, ih = FACE_H - EDGE * 2;
      const scale = Math.min(iw / aw, ih / ah) * fit.zoom * s;
      const dw = aw * scale, dh = ah * scale;
      ctx.drawImage(art, w * fit.x - dw / 2, h * fit.y - dh / 2, dw, dh);
      if (game.missingCards === 'outline') {
        toOutline(ctx, w, h);
        return canvasToUrl(c);
      }
      ctx.globalCompositeOperation = 'source-in';
      // Neutral dark so it reads on both the night (navy) and day (parchment) tile backgrounds.
      ctx.fillStyle = 'rgba(8,8,16,0.62)';
      ctx.fillRect(0, 0, w, h);
      return canvasToUrl(c);
    });
    p.catch(() => silhouetteCache.delete(card.id));
    silhouetteCache.set(card.id, p);
  }
  return p;
}

/**
 * A smaller copy of a canvas. Shrinks by halves until the last step is under 2×, since one big
 * step blurs and breaks up small text (the card's rules text).
 */
export function scaleCanvas(src: HTMLCanvasElement, width: number): HTMLCanvasElement {
  let from: HTMLCanvasElement = src;
  while (from.width / 2 > width) {
    const half = document.createElement('canvas');
    half.width = Math.round(from.width / 2);
    half.height = Math.round(from.height / 2);
    const hctx = half.getContext('2d')!;
    hctx.imageSmoothingQuality = 'high';
    hctx.drawImage(from, 0, 0, half.width, half.height);
    from = half;
  }
  const c = document.createElement('canvas');
  c.width = width;
  c.height = Math.round((width * src.height) / src.width);
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(from, 0, 0, c.width, c.height);
  return c;
}

export function canvasToUrl(c: HTMLCanvasElement, type = 'image/webp', quality = 0.9): Promise<string> {
  return new Promise((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(URL.createObjectURL(b)) : reject(new Error('toBlob failed'))), type, quality),
  );
}

export function drawCardFace(
  card: CardDef,
  art: Art,
  badgeIcons: BadgeIcons,
  stats: CardStats | null = null,
  icons: Map<string, HTMLImageElement> = new Map(),
  artFit = card.artFit,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = FACE_W;
  canvas.height = FACE_H;
  const ctx = canvas.getContext('2d')!;
  const rarity = RARITIES[card.rarity];
  const bgColors = game.card.background(card);

  const border = game.card.border ? (game.card.border(card) ?? undefined) : rarity.color;
  if (stats?.overlay) {
    drawGlassFace(ctx, card, art, artFit, badgeIcons, stats, stats.overlay, icons, border ?? '#c9ced9');
    drawFooter(ctx, card, rarity.color, rarity.stars);
    return canvas;
  }
  drawEdge(ctx, border);

  // Inner panel: the game's background colours + pattern, clipped to rounded rect.
  const ix = EDGE, iy = EDGE, iw = FACE_W - EDGE * 2, ih = FACE_H - EDGE * 2;
  ctx.save();
  roundRect(ctx, ix, iy, iw, ih, INNER_R);
  ctx.clip();

  const bg = ctx.createRadialGradient(FACE_W / 2, FACE_H * 0.38, 60, FACE_W / 2, FACE_H * 0.5, FACE_H * 0.75);
  bg.addColorStop(0, bgColors[0]);
  bg.addColorStop(1, bgColors[1]);
  ctx.fillStyle = bg;
  ctx.fillRect(ix, iy, iw, ih);
  drawPattern(ctx, game.card.pattern, ix, iy, iw, ih);

  // Card art.
  const fit = card.artFit;
  const { w: aw, h: ah } = artSize(art);
  const contain = Math.min(iw / aw, ih / ah);
  const s = contain * fit.zoom;
  const dw = aw * s;
  const dh = ah * s;
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 12;
  ctx.drawImage(art, FACE_W * fit.x - dw / 2, FACE_H * fit.y - dh / 2, dw, dh);
  ctx.shadowColor = 'transparent';

  // Darken toward the bottom so the text panel sits on a calmer area.
  const fade = ctx.createLinearGradient(0, FACE_H * 0.6, 0, FACE_H);
  fade.addColorStop(0, 'rgba(0,0,0,0)');
  fade.addColorStop(1, 'rgba(0,0,0,0.45)');
  ctx.fillStyle = fade;
  ctx.fillRect(ix, FACE_H * 0.6, iw, FACE_H * 0.4);
  ctx.restore();

  // Thin light line separating the coloured edge from the art.
  ctx.lineWidth = 5;
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  roundRect(ctx, ix + 2, iy + 2, iw - 4, ih - 4, INNER_R - 2);
  ctx.stroke();

  drawNameBar(ctx, card, game.card.badge(card), badgeIcons, stats?.corner);
  if (stats?.tag) drawTag(ctx, stats.tag.text, stats.tag.color);
  if (card.cost !== undefined) drawCost(ctx, card.cost);
  if (stats) drawStatsPanel(ctx, card, stats, icons);
  else drawTextPanel(ctx, card);
  drawFooter(ctx, card, rarity.color, rarity.stars);

  return canvas;
}

/** The card's cost: a big number on a gem (or star) over the top-left corner, the same place on every card. */
function drawCost(ctx: CanvasRenderingContext2D, cost: number) {
  const style = game.card.cost ?? { shape: 'gem' as const, colors: ['#bfe6ff', '#2f6fd0'] as [string, string], ring: '#ffffff' };
  const cx = 104, cy = 104, r = 76;
  ctx.save();
  ctx.beginPath();
  if (style.shape === 'star') {
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rr = i % 2 ? r * 0.62 : r * 1.12;
      ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
    }
    ctx.closePath();
  } else {
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
  }
  const g = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.35, r * 0.1, cx, cy, r * 1.1);
  g.addColorStop(0, style.colors[0]);
  g.addColorStop(1, style.colors[1]);
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = g;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.lineWidth = 8;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = style.ring;
  ctx.stroke();
  ctx.font = `800 84px ${FONT_BODY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 10;
  ctx.strokeStyle = 'rgba(30, 15, 40, 0.85)';
  ctx.strokeText(String(cost), cx, cy + 6);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(String(cost), cx, cy + 6);
  ctx.restore();
}

/** Outer card edge. Silver for the shared card back; on faces GameDef.card.border (default: the tier colour). */
function drawEdge(ctx: CanvasRenderingContext2D, color?: string | [string, string]) {
  const g = ctx.createLinearGradient(0, 0, FACE_W, FACE_H);
  if (Array.isArray(color)) {
    // The same sweep, the first colour up to the bright band and the second after it.
    g.addColorStop(0, mixColor(color[0], '#ffffff', 0.45));
    g.addColorStop(0.44, color[0]);
    g.addColorStop(0.5, '#ffffff');
    g.addColorStop(0.56, color[1]);
    g.addColorStop(1, mixColor(color[1], '#000000', 0.3));
  } else if (color) {
    // Metallic sweep in the tier colour: light corner, base, a bright band, darker corner.
    g.addColorStop(0, mixColor(color, '#ffffff', 0.45));
    g.addColorStop(0.42, color);
    g.addColorStop(0.52, mixColor(color, '#ffffff', 0.35));
    g.addColorStop(0.62, color);
    g.addColorStop(1, mixColor(color, '#000000', 0.3));
  } else {
    g.addColorStop(0, '#f4f6fb');
    g.addColorStop(0.45, '#c9ced9');
    g.addColorStop(0.55, '#ffffff');
    g.addColorStop(1, '#b8bfcc');
  }
  ctx.fillStyle = g;
  // Fill edge to edge: the 3D card shape rounds the corners itself, and any transparent pixels
  // left outside a drawn rounded corner would show as black slivers on the card.
  ctx.fillRect(0, 0, FACE_W, FACE_H);
}

function drawPattern(ctx: CanvasRenderingContext2D, kind: 'waves' | 'stars' | undefined, x: number, y: number, w: number, h: number) {
  if (kind === 'stars') drawStarPattern(ctx, x, y, w, h);
  else drawWavePattern(ctx, x, y, w, h);
}

/** Scattered twinkles: small four-point stars on a loose grid. */
function drawStarPattern(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  ctx.save();
  ctx.globalAlpha = 0.22;
  ctx.fillStyle = '#ffffff';
  const step = 92;
  for (let row = 0, py = y + step / 2; py < y + h; row++, py += step) {
    for (let col = 0, px = x + (row % 2 ? step : step / 2); px < x + w; col++, px += step) {
      // Deterministic jitter so every render of a card looks the same.
      const j = Math.sin(row * 12.9898 + col * 78.233) * 43758.5453;
      const f = j - Math.floor(j);
      const r = 6 + f * 12;
      const cx = px + (f - 0.5) * 40, cy = py + (0.5 - f) * 30;
      ctx.beginPath();
      ctx.moveTo(cx, cy - r);
      ctx.quadraticCurveTo(cx, cy, cx + r, cy);
      ctx.quadraticCurveTo(cx, cy, cx, cy + r);
      ctx.quadraticCurveTo(cx, cy, cx - r, cy);
      ctx.quadraticCurveTo(cx, cy, cx, cy - r);
      ctx.fill();
    }
  }
  ctx.restore();
}

/** Subtle seigaiha (overlapping waves) pattern. */
function drawWavePattern(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  ctx.save();
  ctx.globalAlpha = 0.12;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3;
  const r = 46;
  for (let row = 0, py = y; py < y + h + r; row++, py += r / 2) {
    const off = row % 2 ? r : 0;
    for (let px = x - r + off; px < x + w + r; px += r * 2) {
      for (let k = 1; k <= 3; k++) {
        ctx.beginPath();
        ctx.arc(px, py, (r * k) / 3, Math.PI, 0);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

/** The pictures for a card's badge and its second one (CardBadge.icon, .second); null: none. */
type BadgeIcons = [HTMLImageElement | null, HTMLImageElement | null];
/** From one badge's centre to the second's. */
const BADGE_STEP = 94;

function drawNameBar(ctx: CanvasRenderingContext2D, card: CardDef, badge: CardBadge | null, badgeIcons: BadgeIcons, corner?: { label: string; value: string }) {
  const x = 52, y = 52, w = FACE_W - 104, h = 112;
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, 'rgba(18,14,34,0.82)');
  g.addColorStop(1, 'rgba(18,14,34,0.6)');
  ctx.fillStyle = g;
  roundRect(ctx, x, y, w, h, 28);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  // The badge at the left end (Yokai: the element before the name) or the right (before the corner stat).
  const left = !!badge && game.card.badgeSide === 'left';
  // A cost gem sits over the bar's left end, so the name starts after it.
  // A dual card's second badge sits right beside the first.
  const both = badge?.second ? BADGE_STEP : 0;
  const nameX = card.cost !== undefined ? x + 128 : left ? x + 126 + both : x + 34;
  // A stat in the corner (Yokai: HP), left of a right-hand badge.
  let cornerW = 0;
  if (corner) {
    const right = x + w - (badge && !left ? 124 + both : 30);
    ctx.textAlign = 'right';
    ctx.font = `800 70px ${FONT_BODY}`;
    const vw = ctx.measureText(corner.value).width;
    ctx.fillText(corner.value, right, y + h / 2 + 6);
    ctx.font = `700 30px ${FONT_BODY}`;
    const lw = ctx.measureText(corner.label).width;
    ctx.fillText(corner.label, right - vw - 10, y + h / 2 + 12);
    ctx.textAlign = 'left';
    cornerW = vw + lw + 30;
  }
  fitText(ctx, card.name, FONT_TITLE, 66, (left ? w - 50 : w - 170 - both) - (nameX - x - 34) - cornerW);
  ctx.fillText(card.name, nameX, y + h / 2 + 4);

  // The game's badge (Yokai: the element icon on a ring in the element colour).
  const drawBadge = (b: { color: string; glyph?: string }, icon: HTMLImageElement | null, cx: number) => {
    const cy = y + h / 2, r = 44;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(10,8,20,0.55)';
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = b.color;
    ctx.stroke();
    if (icon) {
      const s = r * 1.7;
      ctx.drawImage(icon, cx - s / 2, cy - s / 2, s, s);
    } else if (b.glyph) {
      ctx.fillStyle = b.color;
      ctx.font = `700 52px ${FONT_BODY}`;
      ctx.textAlign = 'center';
      ctx.fillText(b.glyph, cx, cy + 3);
      ctx.textAlign = 'left';
    }
  };
  if (badge) {
    const cx = left ? x + 60 : x + w - 60 - both;
    drawBadge(badge, badgeIcons[0], cx);
    if (badge.second) drawBadge(badge.second, badgeIcons[1], cx + BADGE_STEP);
  }

  // Alternate-art tag under the name bar.
  if (card.variantOf) {
    ctx.font = `700 26px ${FONT_BODY}`;
    const label = t('card.altArt');
    const tw = ctx.measureText(label).width + 36;
    const ty = y + h + 14;
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    roundRect(ctx, x + 20, ty, tw, 42, 21);
    ctx.fill();
    ctx.fillStyle = '#2a1d52';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + 38, ty + 22);
  }
}

const MAX_LORE_LINES = 5;

/** Height of one stats row (an attack, an ability, a blank row) on the face, in face pixels. */
export const FACE_STAT_ROW = 150;
const STAT_X = 60;
const STAT_W = FACE_W - 120;
const STAT_PAD = 18;
const STAT_FOOT = 58;
const STAT_BOTTOM = FACE_H - 112;

/**
 * Where row `i` of a stats panel with `rows` fixed-height rows sits on the face, as fractions of
 * the card (left, top, width, height). For drawing over a card in play (e.g. a filled Clear row).
 */
export function statRowBox(rows: number, i: number): { left: number; top: number; width: number; height: number } {
  const top = STAT_BOTTOM - STAT_PAD - STAT_FOOT - rows * FACE_STAT_ROW + i * FACE_STAT_ROW;
  return { left: STAT_X / FACE_W, top: top / FACE_H, width: STAT_W / FACE_W, height: FACE_STAT_ROW / FACE_H };
}

/** Where the stats panel's footer line (weakness, retreat…) sits on the face, as fractions of the card. */
export function statFootBox(): { left: number; top: number; width: number; height: number } {
  const top = STAT_BOTTOM - STAT_PAD - STAT_FOOT;
  return { left: STAT_X / FACE_W, top: top / FACE_H, width: STAT_W / FACE_W, height: STAT_FOOT / FACE_H };
}

async function loadStatIcons(stats: CardStats): Promise<Map<string, HTMLImageElement>> {
  const paths = new Set<string>();
  for (const r of stats.rows) if (r.kind === 'attack') for (const c of r.cost) if (c) paths.add(c);
  for (const f of stats.footer ?? []) for (const c of f.icons ?? []) if (c) paths.add(c);
  const out = new Map<string, HTMLImageElement>();
  await Promise.all(
    [...paths].map((p) =>
      loadImage(assetUrl(p))
        .then((img) => void out.set(p, img))
        .catch(() => undefined),
    ),
  );
  return out;
}

/** A round icon (or a grey dot for null), centred at cx, cy. */
function drawStatIcon(ctx: CanvasRenderingContext2D, path: string | null, icons: Map<string, HTMLImageElement>, cx: number, cy: number, r: number) {
  const img = path ? icons.get(path) : undefined;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 2;
  if (img) {
    ctx.drawImage(img, cx - r, cy - r, r * 2, r * 2);
  } else {
    const g = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.35, r * 0.1, cx, cy, r);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(1, '#9a9aa6');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

type FootItem = NonNullable<CardStats['footer']>[number];
/** Between two footer items. */
const FOOT_GAP = 34;

function footItemWidth(ctx: CanvasRenderingContext2D, f: FootItem): number {
  ctx.font = `700 26px ${FONT_BODY}`;
  const label = ctx.measureText(f.label).width + 12;
  ctx.font = `800 28px ${FONT_BODY}`;
  return label + (f.icons?.length ?? 0) * 36 + (f.text ? ctx.measureText(f.text).width : 0);
}

/** One footer item (weakness, retreat…): its label, icons and text, from `x`, centred on `y`. */
function drawFootItem(ctx: CanvasRenderingContext2D, f: FootItem, icons: Map<string, HTMLImageElement>, x: number, y: number) {
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#4a4560';
  ctx.font = `700 26px ${FONT_BODY}`;
  ctx.fillText(f.label, x, y + 2);
  let at = x + ctx.measureText(f.label).width + 12;
  for (const ic of f.icons ?? []) {
    drawStatIcon(ctx, ic, icons, at + 16, y, 16);
    at += 36;
  }
  if (f.text) {
    ctx.fillStyle = '#1a1530';
    ctx.font = `800 28px ${FONT_BODY}`;
    ctx.fillText(f.text, at, y + 2);
  }
}

/** The stats panel: rows (attacks, abilities, blank rows, text) above a footer line, at the bottom of the face. */
function drawStatsPanel(ctx: CanvasRenderingContext2D, card: CardDef, stats: CardStats, icons: Map<string, HTMLImageElement>) {
  const x = STAT_X, w = STAT_W, pad = 34;
  const innerW = w - pad * 2;
  // Text rows are as tall as their text; the others are FACE_STAT_ROW.
  ctx.font = `500 34px ${FONT_BODY}`;
  const heights = stats.rows.map((r) => (r.kind === 'text' ? Math.min(8, wrap(ctx, r.text, innerW).length) * 44 + 40 : FACE_STAT_ROW));
  const total = heights.reduce((a, b) => a + b, 0);
  const y = STAT_BOTTOM - STAT_PAD * 2 - STAT_FOOT - total;
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  roundRect(ctx, x, y, w, STAT_BOTTOM - y, 26);
  ctx.fill();

  let ry = y + STAT_PAD;
  stats.rows.forEach((r, i) => {
    const h = heights[i];
    if (i > 0) {
      ctx.fillStyle = 'rgba(40,30,70,0.15)';
      ctx.fillRect(x + pad, ry - 1, innerW, 2);
    }
    drawStatRow(ctx, r, ry, h, icons);
    ry += h;
  });

  // Footer: weakness, retreat… then the artist at the right.
  const fy = STAT_BOTTOM - STAT_PAD - STAT_FOOT / 2;
  ctx.fillStyle = 'rgba(40,30,70,0.15)';
  ctx.fillRect(x + pad, fy - STAT_FOOT / 2, innerW, 2);
  let fx = x + pad;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  for (const f of stats.footer ?? []) {
    drawFootItem(ctx, f, icons, fx, fy);
    fx += footItemWidth(ctx, f) + FOOT_GAP;
  }
  if (card.artist) {
    ctx.fillStyle = '#8a85a0';
    ctx.font = `500 22px ${FONT_BODY}`;
    ctx.textAlign = 'right';
    const room = x + w - pad - fx;
    const credit = t('card.artist', { name: card.artist });
    if (ctx.measureText(credit).width <= room) ctx.fillText(credit, x + w - pad, fy + 2);
  }
}


/** Font size, line height and number of lines for a row's small text: the first one it fits in. */
const ROW_TEXT = [[27, 32, 2], [22, 23, 3], [20, 21, 3], [17, 18, 4]] as const;

/** An attack's or ability's text. A long one gets smaller, so none of it is cut. `y` is the first line's middle at full size. */
function drawRowText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, w: number) {
  ctx.fillStyle = '#3a3550';
  for (const [size, height, max] of ROW_TEXT) {
    ctx.font = `500 ${size}px ${FONT_BODY}`;
    const lines = wrap(ctx, text, w);
    if (lines.length > max && size !== ROW_TEXT.at(-1)![0]) continue;
    const top = y - (27 - size) / 2 - (size < 27 ? 4 : 0);
    clampLines(ctx, lines, max, w).forEach((l, k) => ctx.fillText(l, x, top + k * height));
    return;
  }
}

/** One stats row, `h` tall, its top at `ry`, across the stats panel. */
function drawStatRow(ctx: CanvasRenderingContext2D, r: CardStatRow, ry: number, h: number, icons: Map<string, HTMLImageElement>) {
  const x = STAT_X, w = STAT_W, pad = 34;
  const innerW = w - pad * 2;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  if (r.kind === 'attack') {
    const line = r.text ? ry + 46 : ry + h / 2;
    let ix = x + pad + 24;
    for (const c of r.cost) {
      drawStatIcon(ctx, c, icons, ix, line, 24);
      ix += 52;
    }
    if (!r.cost.length) ix += 10;
    ctx.fillStyle = '#1a1530';
    ctx.textAlign = 'right';
    ctx.font = `800 58px ${FONT_BODY}`;
    ctx.fillText(r.damage, x + w - pad, line + 2);
    const dmgW = r.damage ? ctx.measureText(r.damage).width + 20 : 0;
    ctx.textAlign = 'left';
    fitText(ctx, r.name, FONT_BODY, 46, x + w - pad - dmgW - ix);
    ctx.font = ctx.font.replace(/^(\d+px)/, '800 $1');
    ctx.fillText(r.name, ix, line + 2);
    if (r.text) {
      drawRowText(ctx, r.text, x + pad, ry + 92, innerW);
    }
  } else if (r.kind === 'ability') {
    ctx.fillStyle = '#b0302a';
    ctx.font = `800 40px ${FONT_BODY}`;
    ctx.fillText(r.name, x + pad, ry + 38);
    drawRowText(ctx, r.text, x + pad, ry + 84, innerW);
  } else if (r.kind === 'blank') {
    ctx.save();
    ctx.setLineDash([16, 12]);
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(60,50,100,0.45)';
    roundRect(ctx, x + pad - 10, ry + 14, innerW + 20, h - 28, 18);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = 'rgba(60,50,100,0.55)';
    ctx.textAlign = 'center';
    ctx.font = `700 36px ${FONT_BODY}`;
    ctx.fillText(r.label, x + w / 2, ry + h / 2 + 2);
  } else {
    ctx.fillStyle = '#2a2540';
    ctx.font = `500 34px ${FONT_BODY}`;
    wrap(ctx, r.text, innerW)
      .slice(0, 8)
      .forEach((l, k) => ctx.fillText(l, x + pad, ry + 40 + k * 44));
  }
}

/** A pill under the name bar (CardStats.tag): white text on `color`. */
function drawTag(ctx: CanvasRenderingContext2D, text: string, color: string) {
  ctx.save();
  ctx.font = `800 32px ${FONT_BODY}`;
  const tw = Math.min(ctx.measureText(text).width + 48, FACE_W - 144);
  const y = 52 + 112 + 14;
  ctx.shadowColor = 'rgba(0,0,0,0.4)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 3;
  ctx.fillStyle = color;
  roundRect(ctx, 72, y, tw, 54, 27);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  fitText(ctx, text, FONT_BODY, 32, tw - 48);
  ctx.font = ctx.font.replace(/^(\d+px)/, '800 $1');
  ctx.fillText(text, 72 + 24, y + 29);
  ctx.restore();
}

/**
 * A clear plastic card (CardStats.overlay): a tinted rim, a faint sheen and a faint print of the art,
 * the name bar, what it goes on as a tag, and its rows at the place they land on the card below.
 * The rest of the canvas stays transparent.
 */
function drawGlassFace(
  ctx: CanvasRenderingContext2D,
  card: CardDef,
  art: Art,
  fit: CardDef['artFit'],
  badgeIcons: BadgeIcons,
  stats: CardStats,
  overlay: NonNullable<CardStats['overlay']>,
  icons: Map<string, HTMLImageElement>,
  color: string | [string, string],
) {
  // The plastic: a very light frost over everything, brighter at the rim.
  ctx.fillStyle = 'rgba(225,238,255,0.16)';
  ctx.fillRect(0, 0, FACE_W, FACE_H);
  ctx.lineWidth = EDGE;
  if (typeof color === 'string') ctx.strokeStyle = mixColor(color, '#ffffff', 0.35);
  else {
    const g = ctx.createLinearGradient(0, 0, FACE_W, FACE_H);
    g.addColorStop(0.35, mixColor(color[0], '#ffffff', 0.35));
    g.addColorStop(0.65, mixColor(color[1], '#ffffff', 0.35));
    ctx.strokeStyle = g;
  }
  ctx.globalAlpha = 0.6;
  ctx.strokeRect(EDGE / 2, EDGE / 2, FACE_W - EDGE, FACE_H - EDGE);
  ctx.globalAlpha = 1;
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  roundRect(ctx, EDGE + 2, EDGE + 2, FACE_W - EDGE * 2 - 4, FACE_H - EDGE * 2 - 4, INNER_R - 2);
  ctx.stroke();
  // Two diagonal glints.
  for (const [at, wid] of [[0.3, 0.1], [0.46, 0.04]] as const) {
    const g = ctx.createLinearGradient(0, 0, FACE_W, FACE_H);
    g.addColorStop(Math.max(0, at - wid), 'rgba(255,255,255,0)');
    g.addColorStop(at, 'rgba(255,255,255,0.22)');
    g.addColorStop(Math.min(1, at + wid), 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(EDGE, EDGE, FACE_W - EDGE * 2, FACE_H - EDGE * 2);
  }
  // The art (or the borrowed art: the yokai it goes on), printed faintly on the plastic.
  const iw = FACE_W - EDGE * 2, ih = FACE_H - EDGE * 2;
  const { w: aw, h: ah } = artSize(art);
  const s = Math.min(iw / aw, ih / ah) * fit.zoom;
  const dw = aw * s, dh = ah * s;
  ctx.save();
  roundRect(ctx, EDGE, EDGE, iw, ih, INNER_R);
  ctx.clip();
  ctx.globalAlpha = 0.5;
  ctx.drawImage(art, FACE_W * fit.x - dw / 2, FACE_H * fit.y - dh / 2, dw, dh);
  ctx.restore();

  drawNameBar(ctx, card, game.card.badge(card), badgeIcons, stats.corner);

  // What it goes on, as a tag under the name bar.
  if (stats.tag) drawTag(ctx, stats.tag.text, stats.tag.color);

  // Its rows, where they land: a printed panel with a glowing outline.
  stats.rows.forEach((r, i) => {
    const box = statRowBox(overlay.rows, overlay.row + i);
    const y = box.top * FACE_H;
    ctx.save();
    ctx.shadowColor = 'rgba(140,200,255,0.9)';
    ctx.shadowBlur = 24;
    ctx.fillStyle = 'rgba(255,255,255,0.94)';
    roundRect(ctx, STAT_X, y + 4, STAT_W, FACE_STAT_ROW - 8, 22);
    ctx.fill();
    ctx.restore();
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(90,150,230,0.8)';
    roundRect(ctx, STAT_X, y + 4, STAT_W, FACE_STAT_ROW - 8, 22);
    ctx.stroke();
    drawStatRow(ctx, r, y, FACE_STAT_ROW, icons);
  });

  // Its footer items (what it changes), each on a label over the same item of the card below.
  const changes = stats.footer ?? [];
  const below = overlay.foot ?? changes;
  const fy = STAT_BOTTOM - STAT_PAD - STAT_FOOT / 2;
  let fx = STAT_X + 34;
  below.forEach((old, i) => {
    const now = changes.find((f) => f.label === old.label);
    // As wide as either, and the last one as 4 icons: it also covers what another card on the pile says.
    const four = i === below.length - 1 ? footItemWidth(ctx, { label: old.label, icons: Array(4).fill(null) }) : 0;
    const width = Math.max(footItemWidth(ctx, old), now ? Math.max(footItemWidth(ctx, now), four) : 0);
    if (now) {
      ctx.save();
      ctx.shadowColor = 'rgba(140,200,255,0.9)';
      ctx.shadowBlur = 14;
      ctx.fillStyle = '#ffffff';
      roundRect(ctx, fx - 14, fy - 24, width + 26, 50, 16);
      ctx.fill();
      ctx.restore();
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(90,150,230,0.8)';
      roundRect(ctx, fx - 14, fy - 24, width + 26, 50, 16);
      ctx.stroke();
      drawFootItem(ctx, now, icons, fx, fy);
    }
    fx += width + FOOT_GAP;
  });
}

function drawTextPanel(ctx: CanvasRenderingContext2D, card: CardDef) {
  const x = 60, w = FACE_W - 120, pad = 34;
  const innerW = w - pad * 2;
  const bottom = FACE_H - 112;

  // Header: ability name if there is one, otherwise the game's subtitle (Yokai: element · category).
  const [abilityName, ...rest] = (card.text ?? '').split(':');
  const ability = rest.join(':').trim();
  const header = ability ? abilityName.trim() : game.card.subtitle(card);

  ctx.font = `500 33px ${FONT_BODY}`;
  const bodyLines = ability ? wrap(ctx, ability, innerW) : [];
  ctx.font = `500 30px ${FONT_BODY}`;
  const loreLines = card.flavor ? clampLines(ctx, wrap(ctx, card.flavor, innerW), MAX_LORE_LINES, innerW) : [];

  const h = pad + 44 + bodyLines.length * 44 + loreLines.length * 40 + (card.artist ? 44 : 0) + pad - 6;
  const y = bottom - h;
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  roundRect(ctx, x, y, w, h, 26);
  ctx.fill();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  let ty = y + pad + 30;
  ctx.fillStyle = '#1a1530';
  ctx.font = `700 36px ${FONT_BODY}`;
  ctx.fillText(header, x + pad, ty);
  ty += 48;

  ctx.fillStyle = '#2a2540';
  ctx.font = `500 33px ${FONT_BODY}`;
  for (const line of bodyLines) {
    ctx.fillText(line, x + pad, ty);
    ty += 44;
  }
  ctx.fillStyle = '#4a4560';
  ctx.font = `500 30px ${FONT_BODY}`;
  for (const line of loreLines) {
    ctx.fillText(line, x + pad, ty);
    ty += 40;
  }
  if (card.artist) {
    ctx.fillStyle = '#8a85a0';
    ctx.font = `500 24px ${FONT_BODY}`;
    ctx.fillText(t('card.artist', { name: card.artist }), x + pad, y + h - pad + 6);
  }
}

/** Keep at most `max` lines, ending the last with an ellipsis if text was cut. */
function clampLines(ctx: CanvasRenderingContext2D, lines: string[], max: number, maxW: number): string[] {
  if (lines.length <= max) return lines;
  const kept = lines.slice(0, max);
  let last = kept[max - 1];
  while (last.length && ctx.measureText(`${last}…`).width > maxW) last = last.slice(0, -1);
  kept[max - 1] = `${last.trimEnd()}…`;
  return kept;
}

function drawFooter(ctx: CanvasRenderingContext2D, card: CardDef, color: string, stars: number) {
  const y = FACE_H - 70;
  if (stars > 0) {
    const size = 24, gap = 54;
    for (let i = 0; i < stars; i++) drawStar(ctx, 96 + i * gap, y, size, color);
  } else {
    drawDiamond(ctx, 112, y, 40, color);
  }
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.font = `700 28px ${FONT_BODY}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 6;
  const lv = card.level && card.level > 1 ? `${t('gallery.level', { level: card.level })}  ·  ` : '';
  ctx.fillText(`${lv}${card.setId.toUpperCase()} · ${String(card.number).padStart(3, '0')}`, FACE_W - 80, y);
  ctx.shadowColor = 'transparent';
}

function drawStar(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
}

function drawDiamond(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string) {
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx + r * 0.72, cy);
  ctx.lineTo(cx, cy + r);
  ctx.lineTo(cx - r * 0.72, cy);
  ctx.closePath();
  const g = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  g.addColorStop(0, '#ffd6ff');
  g.addColorStop(0.5, color);
  g.addColorStop(1, '#7a0080');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  // Facet highlight.
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx - r * 0.72, cy);
  ctx.lineTo(cx, cy);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fill();
}

/** Shared card back. */
let backCanvas: HTMLCanvasElement | null = null;
export async function getCardBack(): Promise<HTMLCanvasElement> {
  backCanvas ??= await drawCardBack(game.cardBack);
  return backCanvas;
}

/** Card sleeves (ItemDef.sleeve): the game's back with the sleeve's changes, drawn once each. */
const sleeveCanvases = new Map<string, Promise<HTMLCanvasElement>>();
export function getSleeveBack(id: string, sleeve: Partial<CardBackStyle>): Promise<HTMLCanvasElement> {
  let c = sleeveCanvases.get(id);
  if (!c) {
    c = drawCardBack({ ...game.cardBack, ...sleeve });
    sleeveCanvases.set(id, c);
  }
  return c;
}

async function drawCardBack(back: CardBackStyle): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = FACE_W;
  canvas.height = FACE_H;
  const ctx = canvas.getContext('2d')!;
  drawEdge(ctx);
  ctx.save();
  roundRect(ctx, EDGE, EDGE, FACE_W - EDGE * 2, FACE_H - EDGE * 2, INNER_R);
  ctx.clip();
  const g = ctx.createRadialGradient(FACE_W / 2, FACE_H / 2, 50, FACE_W / 2, FACE_H / 2, FACE_H * 0.7);
  g.addColorStop(0, back.colors[0]);
  g.addColorStop(1, back.colors[1]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, FACE_W, FACE_H);
  drawPattern(ctx, back.pattern, 0, 0, FACE_W, FACE_H);
  ctx.restore();

  ctx.beginPath();
  ctx.arc(FACE_W / 2, FACE_H / 2, 190, 0, Math.PI * 2);
  ctx.fillStyle = back.disc;
  ctx.fill();
  ctx.lineWidth = 14;
  ctx.strokeStyle = back.ring;
  ctx.stroke();
  // The game's picture on the disc, or its symbol (also if the picture won't load).
  const img = back.image ? await loadImageOrNull(assetUrl(back.image)) : null;
  if (img) {
    const scale = 400 / Math.max(img.naturalWidth, img.naturalHeight);
    const w = img.naturalWidth * scale;
    const h = img.naturalHeight * scale;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    ctx.drawImage(img, (FACE_W - w) / 2, (FACE_H - h) / 2, w, h);
    ctx.restore();
  } else {
    ctx.fillStyle = back.glyphColor;
    ctx.font = `230px ${FONT_TITLE}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(back.glyph, FACE_W / 2, FACE_H / 2 + 10);
  }
  return canvas;
}

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function fitText(ctx: CanvasRenderingContext2D, text: string, family: string, size: number, maxW: number) {
  let s = size;
  ctx.font = `${s}px ${family}`;
  while (ctx.measureText(text).width > maxW && s > 30) {
    s -= 2;
    ctx.font = `${s}px ${family}`;
  }
}

/**
 * Splits text into lines that fit maxW. Breaks at spaces, and between Japanese/Chinese characters
 * (which have no spaces), never putting closing punctuation (、。」…) at the start of a line.
 */
function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const lines: string[] = [];
  for (const para of text.split('\n')) {
    const tokens = para.match(WRAP_TOKENS) ?? [];
    let line = '';
    for (const tok of tokens) {
      const test = line + tok;
      if (ctx.measureText(test.trimEnd()).width > maxW && line.trim()) {
        lines.push(line.trimEnd());
        line = tok.trimStart();
      } else line = test;
    }
    if (line.trim()) lines.push(line.trimEnd());
  }
  return lines;
}
/** A CJK character with any closing punctuation after it, a word with its spaces, or spaces. */
const WRAP_TOKENS = /[\u3000-\u9fff\uf900-\ufaff\uff00-\uffef][、。，．・ー」』）】！？〜…]*|[^\s\u3000-\u9fff\uf900-\ufaff\uff00-\uffef]+\s*|\s+/g;
