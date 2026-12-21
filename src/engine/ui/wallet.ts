import { assetUrl } from '../cards/faceRenderer';
import { formatAmount, getCurrency, packPoints, PAY_ORDER, SHOP, TIMER_ITEM } from '../data/economy';
import type { CurrencyCode, PackDef } from '../data/types';
import { formatCountdown, type Backend } from '../services/Backend';
import { miniPack } from './miniPack';
import { openTimerSheet, timerItemIcon } from './timerSheet';
import { navigate } from '../router';
import { lang, t } from '../text';

/** `<img>` for a currency icon. */
export function currencyIcon(code: CurrencyCode, className = 'coin'): HTMLImageElement {
  const img = document.createElement('img');
  img.className = className;
  img.src = assetUrl(getCurrency(code).icon);
  img.alt = getCurrency(code).name;
  img.title = getCurrency(code).name;
  return img;
}

/** A pack's points as a picture: its points currency's coin, or a mini pack in its colours. */
export function pointsIcon(pack: PackDef, size: 'small' | 'large' | null = null): HTMLElement {
  const points = packPoints(pack);
  return points ? currencyIcon(points.code, `coin points-coin${size ? ` ${size}` : ''}`) : miniPack(pack, size);
}

/** "12 Jomon Shells", or "12 pts" for a pack with its own. */
export function pointsText(pack: PackDef, n: number): string {
  const points = packPoints(pack);
  return points ? formatAmount(points.code, n) : t('packs.pts', { n: n.toLocaleString(lang()) });
}

/**
 * The player's wallet: free packs (a countdown that turns into a mini pack when one is ready, ×2 when
 * two are saved), how many timer items the player has (Yokai's Toki Lanterns: just a count), then the
 * game's currencies. Tapping a ready mini pack calls `onFreePack`; tapping the countdown shows what it
 * takes to bring it down (timerSheet.ts); tapping a currency opens the shop (the inventory in a game without one).
 * Updates itself from the backend and ticks the countdown every second; call dispose() when the
 * screen goes away.
 */
export function walletBar(backend: Backend, onFreePack?: () => void): { el: HTMLElement; dispose(): void } {
  const el = document.createElement('div');
  el.className = 'wallet';

  // Free packs.
  const free = document.createElement('button');
  free.type = 'button';
  free.className = 'pill wallet-pill wallet-free';
  const mini = miniPack();
  const freeCount = document.createElement('strong');
  freeCount.className = 'free-count';
  const timer = document.createElement('span');
  timer.className = 'wallet-timer';
  free.append(mini, freeCount, timer);
  const openShop = () => navigate(`${SHOP.length ? '/shop' : '/inventory'}?from=${encodeURIComponent(location.hash.replace(/^#/, '').split('?')[0] || '/')}`);
  free.addEventListener('click', () => {
    if (free.classList.contains('ready')) onFreePack?.();
    else openTimerSheet(backend);
  });
  el.append(free);

  // The item that shortens the timer: a count, not a button.
  const itemCount = document.createElement('strong');
  if (TIMER_ITEM) {
    const pill = document.createElement('span');
    pill.className = 'pill wallet-pill wallet-items';
    pill.title = TIMER_ITEM.name;
    pill.append(timerItemIcon(), itemCount);
    el.append(pill);
  }

  // Currencies.
  const order: CurrencyCode[] = PAY_ORDER;
  const amounts = new Map<CurrencyCode, HTMLElement>();
  for (const code of order) {
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = `pill wallet-pill wallet-link wallet-${code}`;
    pill.setAttribute('aria-label', `${getCurrency(code).name} · ${t(SHOP.length ? 'shop.title' : 'wallet.inventory')}`);
    pill.addEventListener('click', openShop);
    const amount = document.createElement('strong');
    pill.append(currencyIcon(code), amount);
    amounts.set(code, amount);
    el.append(pill);
  }

  const setText = (node: HTMLElement, text: string) => {
    if (node.textContent !== text) node.textContent = text;
  };
  let refreshedFor: number | null = null;
  let wasReady = false;
  const render = () => {
    const { balances, freeAt } = backend.state;
    const freeN = backend.state.free;
    const known = backend.status === 'ready';
    // Not loaded yet: "…" while connecting, "–" if it failed (the player-facing reason is on hover and in the
    // home screen's note). A real zero always shows as 0.
    const unknown = backend.status === 'error' ? '–' : '…';
    el.title = backend.status === 'error' ? (backend.error ?? '') : '';
    for (const code of order) setText(amounts.get(code)!, known ? (balances[code] ?? 0).toLocaleString(lang()) : unknown);

    if (TIMER_ITEM) setText(itemCount, known ? (backend.state.items[TIMER_ITEM.id] ?? 0).toLocaleString(lang()) : unknown);

    // Free packs: unlimited in Dev mode; otherwise the waiting count and the countdown to the next.
    const ready = backend.unlimitedPacks || (known && freeN > 0);
    const left = known && freeAt ? freeAt - Date.now() : null;
    setText(freeCount, backend.unlimitedPacks ? '∞' : !known ? '' : freeN > 1 ? `×${freeN}` : '');
    setText(timer, !known && !backend.unlimitedPacks ? unknown : left !== null ? formatCountdown(left) : '');
    free.classList.toggle('ready', ready);
    const canSpeedUp = !ready && left !== null && !!TIMER_ITEM;
    free.classList.toggle('speed-up', canSpeedUp);
    free.disabled = ready ? !onFreePack : !canSpeedUp;
    free.setAttribute(
      'aria-label',
      ready ? (freeN > 1 ? t('wallet.freeReadyN', { n: freeN }) : t('wallet.freeReady')) : left !== null ? t('wallet.nextFree', { time: formatCountdown(left) }) : t('wallet.freePacks'),
    );
    if (ready && !wasReady && known) {
      // A pack just arrived: a little pop.
      mini.classList.remove('pop');
      void mini.offsetWidth;
      mini.classList.add('pop');
    }
    wasReady = ready;
    // Due: ask the server once for the new count and the next timer.
    if (left !== null && left <= 0 && refreshedFor !== freeAt) {
      refreshedFor = freeAt;
      void backend.refresh();
    }
  };

  const off = backend.onChange(render);
  const tick = window.setInterval(render, 1000);
  render();
  return {
    el,
    dispose() {
      off();
      window.clearInterval(tick);
    },
  };
}
