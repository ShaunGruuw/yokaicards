import { game } from '@game';
import { assetUrl } from '../cards/faceRenderer';
import { getCard } from '../data/catalog';
import { PLAYER_LEVELS, type PlayerLevel } from '../data/economy';
import type { Portrait, ProfileStore } from '../services/profile';

/** A portrait on its card's background colours, or the game's own picture (null). Round it off in CSS. */
export function setPicture(img: HTMLImageElement, portrait: Portrait | null) {
  const src = assetUrl(portrait?.image ?? PLAYER_LEVELS!.picture);
  if (img.getAttribute('src') === src) return;
  img.src = src;
  img.classList.toggle('portrait', !!portrait);
  if (portrait) {
    const [middle, edge] = game.card.background(getCard(portrait.card));
    img.style.background = `radial-gradient(${middle}, ${edge})`;
  } else img.style.background = '';
}

/** The player's picture in a ring that fills up towards the next level. Call `set` with their level, and again when their picture changes. */
export function levelRing(profile: ProfileStore): { el: HTMLElement; set(l: PlayerLevel | null): void } {
  const el = document.createElement('span');
  el.className = 'level-ring';
  const img = document.createElement('img');
  img.alt = '';
  el.append(img);
  return {
    el,
    set: (l) => {
      setPicture(img, profile.portrait);
      el.style.setProperty('--p', String(l ? l.into / l.need : 0));
    },
  };
}
