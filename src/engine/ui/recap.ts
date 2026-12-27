import { getCard, getPack } from '../data/catalog';
import { DUPLICATE_CURRENCY, DUPLICATES_PAY_POINTS, EXCHANGE, formatAmount } from '../data/economy';
import { RARITIES } from '../data/rarities';
import type { CardDef, PackResult } from '../data/types';
import { getCardThumbOrBackup } from '../cards/faceRenderer';
import { haptic, sfx } from '../audio/sfx';
import { markBadge } from './markButton';
import { currencyIcon, pointsIcon, pointsText } from './wallet';
import { lang, t as tx } from '../text';

const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/** A drag past this many px, or faster than this (px/ms), flicks the new-card stack away. */
const FLICK_DIST = 70;
const FLICK_SPEED = 0.6;

/**
 * End-of-opening recap, in two steps:
 * 1. Every card pulled (new and duplicates), one row per pack, NEW tags on first-time cards and
 *    what duplicates paid, and a mark on the new ones that were on the wishlist (`wished`). Tap a card to see it larger. Continue moves on.
 * 2. Only when there are new cards: a screen with just those, as a stack to flick up into the
 *    gallery (where they then drop into place). With none, Continue goes straight on.
 */
export function showRecap(container: HTMLElement, results: PackResult[], newCards: CardDef[], wished: ReadonlySet<string>, shellsEarned: number, onContinue: () => void) {
  const newCount = newCards.length;
  const total = results.reduce((n, r) => n + r.cards.length, 0);
  const el = document.createElement('div');
  el.className = 'recap';
  el.innerHTML = `
    <div class="recap-scroll">
      <h2 class="screen-title">${tx('recap.title')}</h2>
      <p class="recap-sub"></p>
      <div class="recap-packs"></div>
    </div>
    <div class="recap-footer"></div>
  `;
  const sub = el.querySelector('.recap-sub')!;
  sub.textContent = results.length > 1 ? tx('recap.subPacks', { packs: results.length, cards: total, fresh: newCount }) : tx('recap.sub', { n: total, cards: total, fresh: newCount });
  // Tokens earned for this pack's exchange.
  const tokens = results.filter((r) => !getPack(r.packId).shopOnly).length * EXCHANGE.tokensPerPack;
  const packId = results[0]?.packId;
  /** What duplicates paid in: the pack's points, or the game's duplicate currency. */
  const paidIcon = (id: string) => (DUPLICATES_PAY_POINTS ? pointsIcon(getPack(id), 'small') : currencyIcon(DUPLICATE_CURRENCY));
  if (tokens > 0 && packId) {
    const t = document.createElement('span');
    t.className = 'recap-shells';
    t.append(' · ', pointsIcon(getPack(packId), 'small'), `+${pointsText(getPack(packId), tokens)}`);
    sub.append(t);
  }
  if (shellsEarned > 0 && packId) {
    // Duplicates aren't wasted: say what they paid.
    const shells = document.createElement('span');
    shells.className = 'recap-shells';
    shells.append(' · ', paidIcon(packId), tx('recap.fromDuplicates', { n: shellsEarned.toLocaleString(lang()) }));
    sub.append(shells);
  }

  const packs = el.querySelector('.recap-packs')!;
  results.forEach((r, pi) => {
    const row = document.createElement('section');
    row.className = 'recap-pack';
    if (results.length > 1) {
      const label = document.createElement('h3');
      label.textContent = tx('recap.pack', { n: pi + 1 });
      row.append(label);
    }
    const grid = document.createElement('div');
    grid.className = 'recap-row';
    r.cards.forEach((p, ci) => {
      const card = getCard(p.cardId);
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'recap-card';
      tile.style.animationDelay = `${Math.min(pi * 5 + ci, 30) * 40}ms`;
      tile.setAttribute(
        'aria-label',
        `${card.name}, ${RARITIES[card.rarity].label}${p.isNew ? tx('recap.ariaNew') + (wished.has(card.id) ? tx('marks.ariaWishCame') : '') : p.shells ? tx('recap.ariaDuplicate', { amount: DUPLICATES_PAY_POINTS ? pointsText(getPack(packId), p.shells) : formatAmount(DUPLICATE_CURRENCY, p.shells) }) : ''}`,
      );
      const img = document.createElement('img');
      img.alt = '';
      void getCardThumbOrBackup(card).then((url) => (img.src = url)).catch(() => {});
      tile.append(img);
      if (p.isNew) {
        const tag = document.createElement('span');
        tag.className = 'recap-new';
        tag.textContent = tx('common.new');
        tile.append(tag);
        if (wished.has(card.id)) tile.append(markBadge('wishlist'));
      } else if (p.shells) {
        const tag = document.createElement('span');
        tag.className = 'recap-dupe';
        tag.append(paidIcon(packId), `+${p.shells}`);
        tile.append(tag);
      }
      tile.addEventListener('click', () => enlarge(el, img));
      grid.append(tile);
    });
    row.append(grid);
    packs.append(row);
  });

  const footer = el.querySelector<HTMLElement>('.recap-footer')!;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn buy recap-continue';
  btn.textContent = tx('recap.continue');
  btn.addEventListener('click', () => (newCount ? showNewCards(el, newCards, onContinue) : onContinue()));
  footer.append(btn);
  container.append(el);
  btn.focus({ preventScroll: true });
}

/** Step 2: only the new cards, to flick up into the gallery. */
function showNewCards(el: HTMLElement, newCards: CardDef[], onContinue: () => void) {
  el.classList.add('recap-new-only');
  el.innerHTML = `
    <div class="recap-new-screen">
      <h2 class="screen-title">${tx('recap.newTitle')}</h2>
      <p class="recap-sub">${newCards.length} new card${newCards.length === 1 ? '' : 's'}</p>
      <div class="recap-footer"></div>
    </div>
  `;
  const focus = newCardStack(el.querySelector<HTMLElement>('.recap-footer')!, newCards, onContinue);
  focus.focus({ preventScroll: true });
}

/**
 * The new cards as a little fanned stack (first to be placed on top). Drag and let go to flick it
 * off screen, then `onGo` moves on to the gallery. A tap, Enter or Space sends it up and away too.
 */
function newCardStack(footer: HTMLElement, cards: CardDef[], onGo: () => void): HTMLElement {
  footer.classList.add('has-stack');
  const stack = document.createElement('button');
  stack.type = 'button';
  stack.className = 'new-stack';
  stack.setAttribute('aria-label', tx('recap.ariaFlick', { n: cards.length }));
  const shown = cards.slice(0, 3);
  shown.forEach((card, i) => {
    const img = document.createElement('img');
    img.className = 'new-stack-card';
    img.alt = '';
    img.style.setProperty('--i', String(i));
    img.style.zIndex = String(shown.length - i);
    void getCardThumbOrBackup(card).then((url) => (img.src = url)).catch(() => {});
    stack.append(img);
  });
  const count = document.createElement('span');
  count.className = 'new-stack-count';
  count.textContent = tx('recap.newCount', { n: cards.length });
  stack.append(count);
  const hint = document.createElement('p');
  hint.className = 'new-stack-hint';
  hint.textContent = tx('recap.flickHint');
  footer.append(stack, hint);

  let gone = false;
  let drag: { id: number; x: number; y: number; lastX: number; lastY: number; lastT: number; vx: number; vy: number } | null = null;
  /** A drag just ended: the click that follows it is not a tap. */
  let dragged = false;
  let dx = 0, dy = 0;

  const flyAway = (dirX: number, dirY: number) => {
    if (gone) return;
    gone = true;
    drag = null;
    stack.classList.add('flung');
    hint.classList.add('gone');
    sfx.cue('slide', () => sfx.whoosh());
    haptic(12);
    const len = Math.hypot(dirX, dirY) || 1;
    const far = Math.hypot(window.innerWidth, window.innerHeight);
    const toX = dx + (dirX / len) * far, toY = dy + (dirY / len) * far;
    const anim = stack.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) rotate(${dx * 0.06}deg)`, opacity: 1 },
        { transform: `translate(${toX}px, ${toY}px) rotate(${(dirX / len) * 35}deg) scale(1.15)`, opacity: REDUCED_MOTION ? 0 : 1 },
      ],
      { duration: REDUCED_MOTION ? 180 : 340, easing: 'cubic-bezier(0.3, 0.5, 0.6, 1)', fill: 'forwards' },
    );
    void anim.finished.then(onGo, onGo);
  };

  stack.addEventListener('pointerdown', (e) => {
    if (gone || drag) return;
    sfx.unlock();
    stack.setPointerCapture(e.pointerId);
    const now = performance.now();
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, lastX: e.clientX, lastY: e.clientY, lastT: now, vx: 0, vy: 0 };
    dragged = false;
    dx = dy = 0;
    stack.classList.add('dragging');
  });
  stack.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const now = performance.now();
    const dt = Math.max(1, now - drag.lastT);
    drag.vx = drag.vx * 0.5 + ((e.clientX - drag.lastX) / dt) * 0.5;
    drag.vy = drag.vy * 0.5 + ((e.clientY - drag.lastY) / dt) * 0.5;
    drag.lastX = e.clientX;
    drag.lastY = e.clientY;
    drag.lastT = now;
    dx = e.clientX - drag.x;
    dy = e.clientY - drag.y;
    if (Math.hypot(dx, dy) > 8) dragged = true;
    stack.style.transform = `translate(${dx}px, ${dy}px) rotate(${dx * 0.06}deg)`;
  });
  const release = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const { vx, vy } = drag;
    // Velocity is stale if the finger stopped before letting go.
    const fresh = performance.now() - drag.lastT < 80;
    drag = null;
    stack.classList.remove('dragging');
    if (!dragged) return; // a tap: the click handler sends it
    if (fresh && Math.hypot(vx, vy) > FLICK_SPEED) flyAway(vx, vy);
    else if (Math.hypot(dx, dy) > FLICK_DIST) flyAway(dx, dy);
    else {
      // Not far or fast enough: spring back into the footer.
      stack.animate([{ transform: stack.style.transform }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(0.3, 1.6, 0.5, 1)' });
      stack.style.transform = '';
      dx = dy = 0;
    }
  };
  stack.addEventListener('pointerup', release);
  stack.addEventListener('pointercancel', release);
  stack.addEventListener('click', () => {
    if (dragged) {
      dragged = false;
      return;
    }
    flyAway(0, -1);
  });
  return stack;
}

/** Simple lightbox for a recap card (also used by the daily pick). */
export function enlarge(root: HTMLElement, img: HTMLImageElement) {
  if (!img.src) return;
  const layer = document.createElement('div');
  layer.className = 'recap-zoom';
  const big = document.createElement('img');
  big.src = img.src;
  big.alt = '';
  layer.append(big);
  const close = () => {
    layer.remove();
    window.removeEventListener('keydown', onKey, true);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    }
  };
  layer.addEventListener('click', close);
  window.addEventListener('keydown', onKey, true);
  root.append(layer);
}
