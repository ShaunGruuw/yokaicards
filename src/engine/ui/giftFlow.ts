import { navigate } from '../router';
import { pendingGiftPack, type Backend, type PlayerState } from '../services/Backend';
import { t } from '../text';

/**
 * Gift packs are opened right away, never saved: a pack of one kind opens straight away; a pack of
 * the player's choice goes to the pack list to pick one now. Returns true if it navigated.
 */
export function openPendingGift(state: PlayerState): boolean {
  const p = pendingGiftPack(state);
  if (!p) return false;
  navigate(p.packId ? `/open?count=1&pack=${p.packId}&pay=gift` : '/pack-list?gift=1');
  return true;
}

/**
 * A bar along the bottom while a gift pack is waiting to be opened, on every screen but the ones
 * that open it (Home sends the player straight there). Claiming a pack and then leaving the pack
 * list must never look like the pack was lost.
 */
export function giftWaitingBar(backend: Backend) {
  const bar = document.createElement('div');
  bar.className = 'gift-waiting';
  bar.hidden = true;
  bar.innerHTML = `<span></span><button type="button" class="btn small primary"></button>`;
  bar.querySelector('button')!.addEventListener('click', () => openPendingGift(backend.state));
  document.body.append(bar);
  const render = () => {
    const screen = document.body.dataset.screen ?? '';
    const waiting = backend.status === 'ready' && pendingGiftPack(backend.state);
    bar.hidden = !waiting || ['open', 'pack-list', 'home'].includes(screen);
    bar.querySelector('span')!.textContent = t('gifts.packWaiting');
    bar.querySelector('button')!.textContent = t('gifts.openNow');
  };
  backend.onChange(render);
  window.addEventListener('hashchange', () => setTimeout(render));
  render();
}
