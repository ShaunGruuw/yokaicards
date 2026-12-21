import { haptic } from '../audio/sfx';
import type { MarkKind, MarkStore } from '../services/marks';
import { t } from '../text';
import { ICONS } from './icons';

/** Each mark's icon: a heart for favourites, a bookmark for the wishlist. */
export const markIcon = (kind: MarkKind, on: boolean): string =>
  kind === 'favourites' ? (on ? ICONS.heart : ICONS.heartOutline) : on ? ICONS.bookmark : ICONS.bookmarkOutline;

/** The small mark on a card's picture (only to look at). */
export function markBadge(kind: MarkKind, on = true): HTMLElement {
  const el = document.createElement('span');
  el.className = `mark-badge${on ? ' on' : ''}`;
  el.innerHTML = markIcon(kind, on);
  return el;
}

/** Marks or unmarks one card. Call `dispose` when the button goes away. */
export function markButton(marks: MarkStore, kind: MarkKind, cardId: string, className: string): { el: HTMLButtonElement; dispose(): void } {
  const el = document.createElement('button');
  el.type = 'button';
  const render = () => {
    const on = marks.has(kind, cardId);
    el.className = `btn small mark-btn ${className}${on ? ' on' : ''}`;
    el.disabled = !marks.ready;
    el.innerHTML = markIcon(kind, on);
    el.setAttribute('aria-pressed', String(on));
    if (kind === 'favourites') {
      // Icon only: the card viewer has no room for more.
      el.title = t('marks.favourite');
      el.setAttribute('aria-label', t('marks.favourite'));
    } else {
      const label = document.createElement('span');
      label.textContent = t('marks.wishlist');
      el.append(label);
    }
  };
  el.addEventListener('click', () => {
    haptic(8);
    marks.toggle(kind, cardId);
  });
  void marks.load(); // again, if it failed before
  render();
  return { el, dispose: marks.onChange(render) };
}
