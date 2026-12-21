import { game } from '@game';
import { FACE_H, FACE_W, FONT_TITLE, getCardFace, roundRect } from '../cards/faceRenderer';
import type { CardDef } from '../data/types';
import { t } from '../text';
import { ICONS } from './icons';

/** The shared picture: the card at full size with a margin, and the game's name under it. */
const MARGIN = 88;
const TITLE_H = 120;
/** Same corner as the 3D card (cardMesh.ts), in face pixels. */
const CORNER = 45;
/** How long the button says what happened. */
const NOTE_MS = 2000;

/**
 * Draws the card on the theme's plain background. The background is never left see-through: a
 * Clear card would be unreadable on whatever the chat app puts behind it.
 */
async function drawSharePicture(card: CardDef): Promise<Blob> {
  const face = await getCardFace(card);
  const theme = getComputedStyle(document.documentElement);
  const c = document.createElement('canvas');
  c.width = FACE_W + MARGIN * 2;
  c.height = MARGIN + FACE_H + TITLE_H;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = theme.getPropertyValue('--bg-base');
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.save();
  roundRect(ctx, MARGIN, MARGIN, FACE_W, FACE_H, CORNER);
  ctx.clip();
  ctx.drawImage(face, MARGIN, MARGIN);
  ctx.restore();
  ctx.fillStyle = theme.getPropertyValue('--title');
  ctx.font = `52px ${FONT_TITLE}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(game.title, c.width / 2, MARGIN + FACE_H + TITLE_H / 2);
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/jpeg', 0.92));
}

function save(file: File) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
  // Not straight away: some browsers read the file after the click.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

const shareCard = async (card: CardDef) => shareFile(await drawSharePicture(card), card.id);

/** Opens the share sheet with a picture (a JPEG), or saves it where there isn't one. True: it was saved. */
export async function shareFile(blob: Blob, name: string): Promise<boolean> {
  const file = new File([blob], `${game.id}-${name.replace(/[^\w-]+/g, '-')}.jpg`, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return false;
    } catch (e) {
      // The player closed the sheet. Anything else (the browser refused): save it instead.
      if (e instanceof DOMException && e.name === 'AbortError') return false;
    }
  }
  save(file);
  return true;
}

/** A Share button for whichever card `current` gives when it's pressed. */
export function shareButton(className: string, current: () => CardDef | null): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `btn small share-btn ${className}`;
  btn.innerHTML = ICONS.share;
  const label = document.createElement('span');
  label.setAttribute('aria-live', 'polite');
  label.textContent = t('share.button');
  btn.append(label);

  let busy = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const note = (text: string) => {
    label.textContent = text;
    clearTimeout(timer);
    timer = setTimeout(() => (label.textContent = t('share.button')), NOTE_MS);
  };
  btn.addEventListener('click', async (e) => {
    // Pressed with a pointer: give the keyboard back to the screen (Space shows the next card).
    if (e.detail > 0) btn.blur();
    const card = current();
    if (busy || !card) return;
    busy = true;
    try {
      if (await shareCard(card)) note(t('share.saved'));
    } catch (err) {
      console.warn('Sharing a card failed', err);
      note(t('share.failed'));
    } finally {
      busy = false;
    }
  });
  // Enter and Space press this button; the screens also listen for them on the window.
  btn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
  });
  return btn;
}
