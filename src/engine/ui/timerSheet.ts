import { assetUrl } from '../cards/faceRenderer';
import { FREE_PACKS, SHOP, TIMER_ITEM } from '../data/economy';
import { formatCountdown, type Backend } from '../services/Backend';
import { skipFreePackTime, timerItemsNeeded, timerOf } from '../services/freePacks';
import { navigate } from '../router';
import { lang, t } from '../text';
import { openModal } from './modal';

const HOUR_MS = 60 * 60 * 1000;

/** The item's picture (Yokai: a lantern). */
export function timerItemIcon(className = 'coin'): HTMLImageElement {
  const img = document.createElement('img');
  img.className = className;
  if (TIMER_ITEM) img.src = assetUrl(TIMER_ITEM.icon);
  img.alt = TIMER_ITEM?.name ?? '';
  return img;
}

/**
 * A sheet from the bottom: how many timer items (Yokai: Toki Lanterns) bring the free-pack timer down,
 * and how many the player has.
 *  - with `open`: what opening that many packs now takes. Too few: the button stays off.
 *  - without: to the next free pack, using what the player has if that's fewer.
 */
export function openTimerSheet(backend: Backend, open?: { count: 1 | 10; go(): void }) {
  const item = TIMER_ITEM;
  if (!item) return;
  const num = (n: number) => n.toLocaleString(lang());
  const modal = openModal(open ? t(open.count === 10 ? 'packs.open10' : 'packs.open1') : t('timer.title'), {
    sheet: true,
    className: 'timer-sheet',
    onClose: () => {
      off();
      window.clearInterval(tick);
    },
  });

  const para = (className: string) => {
    const p = document.createElement('p');
    p.className = className;
    return p;
  };
  const about = para('timer-about');
  about.textContent = item.description;
  const counts = document.createElement('div');
  counts.className = 'timer-counts';
  const count = (label: string) => {
    const box = document.createElement('div');
    const small = document.createElement('small');
    small.textContent = label;
    const n = document.createElement('strong');
    box.append(small, n);
    counts.append(box);
    return n;
  };
  const needed = count(t('timer.need'));
  counts.append(timerItemIcon('timer-icon'));
  const held = count(t('timer.have'));
  const note = para('timer-note');
  note.setAttribute('aria-live', 'polite');
  const go = document.createElement('button');
  go.type = 'button';
  go.className = 'btn primary timer-go';
  modal.body.append(about, counts, note, go);
  // Too few, and the shop sells them.
  const visit = document.createElement('button');
  visit.type = 'button';
  visit.className = 'btn small';
  visit.textContent = t('shop.visit');
  visit.addEventListener('click', () => {
    modal.close();
    navigate(`/shop?from=${encodeURIComponent(location.hash.replace(/^#/, '').split('?')[0] || '/')}`);
  });
  if (SHOP.some((o) => o.reward.items?.[item.id])) modal.body.append(visit);

  let busy = false;
  let failed = '';
  /** What it takes right now: the countdown runs while the sheet is open. */
  const now = () => {
    const timer = timerOf(backend.state);
    const have = backend.state.items[item.id] ?? 0;
    const need = timerItemsNeeded(timer, open?.count ?? 1, item.freePackHours, Date.now());
    return { timer, have, need, use: open ? need : Math.min(need, have) };
  };
  const set = (el: HTMLElement, text: string) => {
    if (el.textContent !== text) el.textContent = text;
  };

  const render = () => {
    const { timer, have, need, use } = now();
    // Only speeding it up, and the pack has arrived by itself: nothing left to do here.
    if (!open && need < 1) return modal.close();
    const short = have < need;
    set(needed, num(need));
    set(held, num(have));
    counts.classList.toggle('short', short);
    visit.hidden = !short;
    go.disabled = busy || backend.status !== 'ready' || (open ? short : use < 1);
    set(go, open ? (need ? t('timer.useOpen', { n: num(need) }) : t('timer.open')) : t('timer.use', { n: num(short && use ? use : need) }));
    if (failed) set(note, failed);
    else if (open) set(note, short ? t('timer.short', { n: num(need - have) }) : open.count > 1 && timer.free ? t('timer.freeCounted', { n: timer.free }) : '');
    else if (use < 1) set(note, t('timer.none'));
    else {
      const after = skipFreePackTime(timer, use * item.freePackHours * HOUR_MS, Date.now());
      set(note, after.free > timer.free || after.freeAt === undefined ? t('inventory.afterReady') : t('inventory.after', { time: formatCountdown(after.freeAt + FREE_PACKS.everyHours * HOUR_MS - Date.now()) }));
    }
  };

  go.addEventListener('click', async () => {
    if (open) {
      modal.close();
      open.go();
      return;
    }
    busy = true;
    failed = '';
    const { use } = now();
    render();
    try {
      await backend.useItem(item.id, use);
      modal.close();
    } catch (e) {
      busy = false;
      failed = e instanceof Error ? e.message : String(e);
      render();
    }
  });

  const off = backend.onChange(render);
  const tick = window.setInterval(render, 1000);
  render();
}
