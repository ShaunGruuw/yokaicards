import type { PackDef } from '../data/types';

/**
 * A tiny booster pack drawn in CSS (crimped ends, a glow in the middle), in a pack's own colours.
 * Without a pack it uses the default look. Used for free packs and as each pack's token icon.
 */
export function miniPack(pack?: PackDef, size: 'small' | 'large' | null = null): HTMLElement {
  const el = document.createElement('span');
  el.className = `mini-pack${size ? ` ${size}` : ''}`;
  el.setAttribute('aria-hidden', 'true');
  if (pack) {
    const [a, b, c] = pack.art.colors;
    el.style.setProperty('--mp-a', a);
    el.style.setProperty('--mp-b', b);
    el.style.setProperty('--mp-c', c);
    el.style.setProperty('--mp-crimp', pack.art.crimp ?? a);
  }
  return el;
}
