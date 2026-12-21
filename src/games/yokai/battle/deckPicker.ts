/**
 * Choosing decks before a battle, as deck boxes instead of a drop-down: the start screen shows the
 * NPC's deck on top and yours at the bottom; tapping one opens the "Select a Deck" sheet, a grid of
 * deck boxes with tabs along the bottom (Your Decks / Rental Decks, or the NPC's Random / Rental)
 * and Cancel / OK.
 */
import { assetUrl, getCardThumb } from '../../../engine/cards/faceRenderer';
import { getCard } from '../../../engine/data/catalog';
import { navigate } from '../../../engine/router';
import { getElement } from '../elements';
import type { DeckChoice } from './setup';
import { html } from '../text';
import { sound } from './sounds';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export interface SheetTab {
  id: string;
  label: string;
  choices: DeckChoice[];
  /** A "Build a deck" tile first (links to the deck builder). */
  build?: boolean;
  /** Shown when the tab has no decks. */
  empty?: string;
}

/** One deck box: its number, the deck's colour, its best card standing in the box with two beside it, its name. */
export function deckTile(c: DeckChoice | null, n: number, opts: { selected?: boolean; button?: boolean } = {}): string {
  const tag = opts.button === false ? 'div' : 'button';
  if (!c) return `<${tag} class="dk-tile dk-none" type="button"><span class="dk-box"><span class="dk-q">?</span></span><span class="dk-name">${html('battle.chooseDeck')}</span></${tag}>`;
  const el = c.element ? getElement(c.element) : null;
  const color = c.color ?? el?.color ?? '#8a7fb0';
  const [main, ...side] = c.cover;
  const inside = main
    ? `<img class="dk-main" data-card="${esc(main)}" alt="">${side.map((id, i) => `<img class="dk-s dk-s${i + 1}" data-card="${esc(id)}" alt="">`).join('')}`
    : el
      ? `<img class="dk-icon" src="${assetUrl(el.icon)}" alt="">`
      : '<span class="dk-q">?</span>';
  return `<${tag} class="dk-tile${c.problem ? ' off' : ''}${opts.selected ? ' sel' : ''}" type="button" data-id="${esc(c.id)}" style="--dk:${color}">
    <span class="dk-num">${String(n).padStart(2, '0')}</span>
    <span class="dk-box">${inside}<span class="dk-lid"></span></span>
    ${c.problem ? `<span class="dk-off">${html('battle.notUsable')}</span>` : ''}
    <span class="dk-name">${esc(c.label)}</span>
  </${tag}>`;
}

/** Fills in the card pictures of every deck box under `root`. */
export function paintTiles(root: HTMLElement) {
  root.querySelectorAll<HTMLImageElement>('img[data-card]:not([src])').forEach((img) => {
    try {
      void getCardThumb(getCard(img.dataset.card!))
        .then((url) => (img.src = url))
        .catch(() => undefined);
    } catch {
      /* unknown card */
    }
  });
}

/**
 * The "Select a Deck" sheet, over the whole page. Resolves with the chosen deck's id, or null for Cancel.
 * Opens on the tab holding `selected`. Decks that can't be used are dimmed; tapping one says why.
 */
export function openDeckSheet(title: string, tabs: SheetTab[], selected: string): Promise<string | null> {
  return new Promise((resolve) => {
    let pick = selected;
    let tab = tabs.find((t) => t.choices.some((c) => c.id === selected)) ?? tabs[0];
    const bg = document.createElement('div');
    bg.className = 'dk-sheet-bg';
    bg.innerHTML = `
      <div class="dk-sheet" role="dialog" aria-label="${esc(title)}">
        <div class="dk-grab"></div>
        <h2>${esc(title)}</h2>
        <div class="dk-grid"></div>
        <p class="dk-why" hidden></p>
        <div class="dk-tabs">${tabs.map((t) => `<button type="button" data-tab="${esc(t.id)}">${esc(t.label)}</button>`).join('')}</div>
        <div class="dk-btns"><button type="button" class="btn dk-cancel">${html('battle.cancel')}</button><button type="button" class="btn primary dk-ok">OK</button></div>
      </div>`;
    // On the body: the screen is its own stacking layer, under the bottom nav bar.
    document.body.append(bg);
    const grid = bg.querySelector<HTMLElement>('.dk-grid')!;
    const why = bg.querySelector<HTMLElement>('.dk-why')!;
    const ok = bg.querySelector<HTMLButtonElement>('.dk-ok')!;

    const all = tabs.flatMap((t) => t.choices);
    const draw = () => {
      bg.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab.id));
      const tiles = tab.choices.map((c) => deckTile(c, all.indexOf(c) + 1, { selected: c.id === pick }));
      if (tab.build) tiles.unshift(`<button type="button" class="dk-tile dk-build"><span class="dk-plus">+</span><span class="dk-name">${html('battle.buildDeck')}</span></button>`);
      grid.innerHTML = tiles.join('') + (tab.choices.length || !tab.empty ? '' : `<p class="dk-empty">${esc(tab.empty)}</p>`);
      grid.scrollTop = 0;
      grid.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
      paintTiles(grid);
      why.hidden = true;
      ok.disabled = !all.some((c) => c.id === pick && !c.problem);
    };
    const close = (id: string | null) => {
      sound(id === null ? 'cancel' : 'confirm');
      bg.classList.remove('on');
      setTimeout(() => bg.remove(), 220);
      resolve(id);
    };

    bg.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t === bg || t.closest('.dk-cancel')) return close(null);
      if (t.closest('.dk-ok')) return close(pick);
      const tb = t.closest<HTMLElement>('[data-tab]');
      if (tb) {
        tab = tabs.find((x) => x.id === tb.dataset.tab) ?? tab;
        return draw();
      }
      if (t.closest('.dk-build')) {
        close(null);
        return navigate('/decks');
      }
      const tile = t.closest<HTMLElement>('.dk-tile[data-id]');
      if (!tile) return;
      const c = all.find((x) => x.id === tile.dataset.id);
      if (!c) return;
      if (c.problem) {
        why.textContent = `${c.label} can't battle yet: ${c.problem}`;
        why.hidden = false;
        sound('cant');
        return;
      }
      // Tapping the chosen deck again is the same as OK.
      if (pick === c.id) return close(pick);
      pick = c.id;
      sound('confirm');
      grid.querySelectorAll('.dk-tile.sel').forEach((x) => x.classList.remove('sel'));
      tile.classList.add('sel');
      why.hidden = true;
      ok.disabled = false;
    });
    document.addEventListener(
      'keydown',
      function esc(e) {
        if (!bg.isConnected) return document.removeEventListener('keydown', esc);
        if (e.key === 'Escape') {
          document.removeEventListener('keydown', esc);
          close(null);
        }
      },
    );
    draw();
    requestAnimationFrame(() => bg.classList.add('on'));
  });
}
