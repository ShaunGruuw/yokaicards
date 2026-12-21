import { game } from '@game';
import { FONT_BODY, FONT_TITLE, roundRect } from '../cards/faceRenderer';
import type { PackArt } from '../data/types';
import { t } from '../text';

/** Placeholder wrapper art, drawn in code until real pack art exists. */

export const PACK_TEX_W = 1024;
export const PACK_TEX_H = 1650;

/** Fraction of the wrapper height taken by each crimped seal (top and bottom). */
export const CRIMP_FRAC = 0.088;

/**
 * Soft shading where the foil pinches into the side seams and crimped seals, plus a broad
 * highlight across the middle — makes the wrapper read as puffed out with cards inside.
 */
function drawPillowShading(ctx: CanvasRenderingContext2D) {
  const W = PACK_TEX_W, H = PACK_TEX_H;
  const crimp = H * CRIMP_FRAC;

  const sides = ctx.createLinearGradient(0, 0, W, 0);
  sides.addColorStop(0, 'rgba(10,5,30,0.28)');
  sides.addColorStop(0.09, 'rgba(10,5,30,0.07)');
  sides.addColorStop(0.2, 'rgba(10,5,30,0)');
  sides.addColorStop(0.8, 'rgba(10,5,30,0)');
  sides.addColorStop(0.91, 'rgba(10,5,30,0.07)');
  sides.addColorStop(1, 'rgba(10,5,30,0.28)');
  ctx.fillStyle = sides;
  ctx.fillRect(0, crimp, W, H - crimp * 2);

  const ends = ctx.createLinearGradient(0, crimp, 0, H - crimp);
  ends.addColorStop(0, 'rgba(10,5,30,0.25)');
  ends.addColorStop(0.07, 'rgba(10,5,30,0)');
  ends.addColorStop(0.93, 'rgba(10,5,30,0)');
  ends.addColorStop(1, 'rgba(10,5,30,0.25)');
  ctx.fillStyle = ends;
  ctx.fillRect(0, crimp, W, H - crimp * 2);

  // Broad soft highlight where the bulge faces the light.
  // Lower right, matching the key light, so it never sits over the characters' faces.
  const hl = ctx.createRadialGradient(W * 0.75, H * 0.85, 20, W * 0.75, H * 0.85, W * 0.45);
  hl.addColorStop(0, 'rgba(255,255,255,0.06)');
  hl.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = hl;
  ctx.fillRect(0, crimp, W, H - crimp * 2);
}

/**
 * Crimped seals at the top and bottom, in the wrapper's own colour (one colour for both ends and
 * both faces): flat foil pressed into ridges, shaded so it still reads as crimped rather than printed.
 */
function drawCrimps(ctx: CanvasRenderingContext2D, color: string) {
  const h = PACK_TEX_H * CRIMP_FRAC;
  for (const y of [0, PACK_TEX_H - h]) {
    ctx.fillStyle = color;
    ctx.fillRect(0, y, PACK_TEX_W, h);
    // Pressed flat: catches the light along its edges, dips darker through the middle.
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, 'rgba(255,255,255,0.22)');
    g.addColorStop(0.5, 'rgba(0,0,0,0.22)');
    g.addColorStop(1, 'rgba(255,255,255,0.14)');
    ctx.fillStyle = g;
    ctx.fillRect(0, y, PACK_TEX_W, h);
    // Vertical crimp ridges.
    for (let x = 0; x < PACK_TEX_W; x += 12) {
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.fillRect(x, y + 6, 3, h - 12);
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.fillRect(x + 4, y + 6, 2, h - 12);
    }
  }
}

/** A #rrggbb colour at the given opacity (other colour strings come back unchanged). */
function withAlpha(hex: string, a: number): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  return m ? `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${a})` : hex;
}

export function drawPackFront(chars: (HTMLImageElement | null)[], art: PackArt, cardsPerPack: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = PACK_TEX_W;
  c.height = PACK_TEX_H;
  const ctx = c.getContext('2d')!;
  const crimp = PACK_TEX_H * CRIMP_FRAC;

  // Background.
  const bg = ctx.createLinearGradient(0, 0, 0, PACK_TEX_H);
  bg.addColorStop(0, art.colors[0]);
  bg.addColorStop(0.55, art.colors[1]);
  bg.addColorStop(1, art.colors[2]);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, PACK_TEX_W, PACK_TEX_H);

  // Rising sun rays behind the characters.
  ctx.save();
  ctx.translate(PACK_TEX_W / 2, PACK_TEX_H * 0.5);
  for (let i = 0; i < 24; i++) {
    ctx.rotate((Math.PI * 2) / 24);
    ctx.fillStyle = i % 2 ? art.rays : 'rgba(255,255,255,0.04)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-90, -1400);
    ctx.lineTo(90, -1400);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  const sun = ctx.createRadialGradient(PACK_TEX_W / 2, PACK_TEX_H * 0.45, 20, PACK_TEX_W / 2, PACK_TEX_H * 0.45, 520);
  sun.addColorStop(0, art.glow);
  sun.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, PACK_TEX_W, PACK_TEX_H);

  // Character collage: side characters smaller and behind, centre one in front.
  const [left, centre, right] = chars;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, crimp, PACK_TEX_W, PACK_TEX_H - crimp * 2);
  ctx.clip();
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 40;
  if (left) drawFit(ctx, left, PACK_TEX_W * 0.2, PACK_TEX_H * 0.5, PACK_TEX_H * 0.72);
  if (right) drawFit(ctx, right, PACK_TEX_W * 0.8, PACK_TEX_H * 0.5, PACK_TEX_H * 0.72);
  if (centre) drawFit(ctx, centre, PACK_TEX_W * 0.5, PACK_TEX_H * (art.coverSize ? 0.44 : 0.52), PACK_TEX_H * (art.coverSize ?? 0.82));
  ctx.restore();

  // Title band: the pack's own darkest colour, see-through enough that the wrapper stays bright.
  const bandY = PACK_TEX_H * 0.73;
  const band = ctx.createLinearGradient(0, bandY, 0, bandY + 300);
  band.addColorStop(0, withAlpha(art.colors[0], 0));
  band.addColorStop(0.35, withAlpha(art.colors[0], 0.62));
  band.addColorStop(1, withAlpha(art.colors[0], 0.72));
  ctx.fillStyle = band;
  ctx.fillRect(0, bandY, PACK_TEX_W, PACK_TEX_H - bandY - crimp);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // Largest title size that fits the wrapper width.
  let size = 200;
  ctx.font = `${size}px ${FONT_TITLE}`;
  while (ctx.measureText(art.title).width > PACK_TEX_W * 0.88 && size > 80) {
    size -= 6;
    ctx.font = `${size}px ${FONT_TITLE}`;
  }
  ctx.lineWidth = 14;
  ctx.strokeStyle = '#140a24';
  ctx.strokeText(art.title, PACK_TEX_W / 2, bandY + 175);
  const titleFill = ctx.createLinearGradient(0, bandY + 175 - size / 2, 0, bandY + 175 + size / 2);
  titleFill.addColorStop(0, art.titleColors[0]);
  titleFill.addColorStop(0.5, art.titleColors[1]);
  titleFill.addColorStop(1, art.titleColors[2]);
  ctx.fillStyle = titleFill;
  ctx.fillText(art.title, PACK_TEX_W / 2, bandY + 175);

  ctx.font = `700 46px ${FONT_BODY}`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(art.subtitle, PACK_TEX_W / 2, bandY + 320);

  // Corner tag (not on a pack that isn't out yet).
  if (cardsPerPack) {
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    roundRect(ctx, 50, crimp + 40, 200, 64, 32);
    ctx.fill();
    ctx.fillStyle = art.colors[0];
    ctx.font = `700 34px ${FONT_BODY}`;
    ctx.fillText(t('packs.cardsBadge', { n: cardsPerPack }), 150, crimp + 74);
  }

  // Diagonal sheen so it reads as foil even before lighting.
  const sheen = ctx.createLinearGradient(0, 0, PACK_TEX_W, PACK_TEX_H);
  sheen.addColorStop(0.62, 'rgba(255,255,255,0)');
  sheen.addColorStop(0.72, 'rgba(255,255,255,0.08)');
  sheen.addColorStop(0.8, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, PACK_TEX_W, PACK_TEX_H);

  drawPillowShading(ctx);
  drawCrimps(ctx, art.crimp ?? art.colors[0]);
  return c;
}

export function drawPackBack(art: PackArt, name: string, cardsPerPack: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = PACK_TEX_W;
  c.height = PACK_TEX_H;
  const ctx = c.getContext('2d')!;
  const bg = ctx.createLinearGradient(0, 0, 0, PACK_TEX_H);
  bg.addColorStop(0, art.backColors[0]);
  bg.addColorStop(1, art.backColors[1]);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, PACK_TEX_W, PACK_TEX_H);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.font = `260px ${FONT_TITLE}`;
  for (let y = 300; y < PACK_TEX_H; y += 360) ctx.fillText(game.cardBack.glyph, PACK_TEX_W / 2, y);

  ctx.fillStyle = '#ffffff';
  ctx.font = `90px ${FONT_TITLE}`;
  ctx.fillText(game.title, PACK_TEX_W / 2, PACK_TEX_H * 0.38);
  ctx.font = `700 46px ${FONT_BODY}`;
  ctx.fillText(name, PACK_TEX_W / 2, PACK_TEX_H * 0.46);
  ctx.font = `500 40px ${FONT_BODY}`;
  ctx.fillText(t('packs.contains', { n: cardsPerPack }), PACK_TEX_W / 2, PACK_TEX_H * 0.52);
  drawPillowShading(ctx);
  drawCrimps(ctx, art.crimp ?? art.colors[0]);
  return c;
}

function drawFit(ctx: CanvasRenderingContext2D, img: HTMLImageElement, cx: number, cy: number, height: number) {
  const s = height / img.naturalHeight;
  const w = img.naturalWidth * s;
  ctx.drawImage(img, cx - w / 2, cy - height / 2, w, height);
}
