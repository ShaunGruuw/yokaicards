import { CARDS } from '../data/catalog';
import { filterMenus, filterOrder, FILTERS, knownPicks, matchesPicks, type FilterPicks } from '../data/cardFilters';
import { cardSearch } from '../data/search';
import type { MarkKind, MarkStore } from '../services/marks';
import { storageKey } from '../services/storage';
import { RARITIES, RARITY_LADDER } from '../data/rarities';
import type { CardDef } from '../data/types';
import { html, t } from '../text';
import { dragScroll } from './dragScroll';

export interface FilterableTile {
  card: CardDef;
  el: HTMLElement;
  owned: boolean;
}

type Show = 'all' | 'owned' | 'missing' | MarkKind;
/** 'attr' is the game's own first filter (GameDef.filters; Yokai: element). */
type SortKey = 'number' | 'name' | 'tier' | 'attr' | 'copies';

interface ViewState {
  show: Show;
  tier: string;
  /** The game's own filters (GameDef.filters). */
  picks: FilterPicks;
  sort: SortKey;
  desc: boolean;
  query: string;
}

const DEFAULT_VIEW: ViewState = { show: 'all', tier: '', picks: {}, sort: 'number', desc: false, query: '' };
const STORAGE_KEY = storageKey('gallery-view');
const SORT_FILTER = FILTERS[0];

function loadView(): ViewState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_VIEW };
    const saved = JSON.parse(raw);
    // Saves from before the engine split called the game filter "element".
    if (saved.element !== undefined) saved.attr ??= saved.element;
    if (saved.sort === 'element') saved.sort = 'attr';
    delete saved.element;
    // Saves from when a game had one filter kept its value in "attr".
    if (saved.attr && SORT_FILTER) saved.picks ??= { [SORT_FILTER.id]: saved.attr };
    delete saved.attr;
    saved.picks = knownPicks(saved.picks ?? {});
    const v: ViewState = { ...DEFAULT_VIEW, ...saved, query: '' }; // the search text isn't remembered between visits
    if (!SORT_FILTER && v.sort === 'attr') v.sort = 'number';
    return v;
  } catch {
    return { ...DEFAULT_VIEW };
  }
}

function saveView(v: ViewState) {
  try {
    const { query: _q, ...rest } = v;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rest));
  } catch {
    /* storage unavailable */
  }
}

/** Natural "first" direction for each sort: tiers and copies read best highest-first. */
const DESC_FIRST: Record<SortKey, boolean> = { number: false, name: false, tier: true, attr: false, copies: true };

/**
 * Gallery toolbar: search, show (all/owned/missing/favourites/wishlist), tier, the game's filters, sort + direction.
 * Applies by hiding tiles and re-ordering them in the grid.
 */
export class GalleryFilters {
  readonly el = document.createElement('div');
  private view = loadView();
  private enabled = true;
  private resultLabel: HTMLElement;
  private emptyEl: HTMLElement;
  onChange = () => {};

  constructor(
    private grid: HTMLElement,
    private tiles: FilterableTile[],
    private copies: Record<string, number>,
    private marks: MarkStore,
  ) {
    this.el.className = 'gallery-tools';
    const tiersInSet = RARITY_LADDER.filter((r) => CARDS.some((c) => c.rarity === r));

    this.el.innerHTML = `
      <input type="search" class="tool-search" placeholder="${html('gallery.search')}" aria-label="${html('gallery.searchAria')}" />
      <select data-k="show" aria-label="${html('gallery.show')}">
        <option value="all">${html('gallery.allCards')}</option>
        <option value="owned">${html('gallery.owned')}</option>
        <option value="missing">${html('gallery.missing')}</option>
        <option value="favourites">${html('marks.favourites')}</option>
        <option value="wishlist">${html('marks.wishlist')}</option>
      </select>
      <select data-k="tier" aria-label="${html('gallery.tier')}">
        <option value="">${html('gallery.allTiers')}</option>
        ${tiersInSet.map((r) => `<option value="${r}">${RARITIES[r].label}</option>`).join('')}
      </select>
      ${filterMenus()}
      <span class="tool-sort">
        <select data-k="sort" aria-label="${html('gallery.sortBy')}">
          <option value="number">${html('gallery.number')}</option>
          <option value="name">${html('gallery.name')}</option>
          <option value="tier">${html('gallery.tier')}</option>
          ${SORT_FILTER ? `<option value="attr">${SORT_FILTER.label}</option>` : ''}
          <option value="copies">${html('gallery.copies')}</option>
        </select>
        <button type="button" class="tool-dir" aria-label="${html('gallery.reverse')}"></button>
      </span>
      <span class="tool-result" aria-live="polite"></span>
    `;
    this.resultLabel = this.el.querySelector('.tool-result')!;
    this.emptyEl = document.createElement('p');
    this.emptyEl.className = 'gallery-empty';
    this.emptyEl.textContent = t('gallery.noMatch');
    this.emptyEl.hidden = true;
    grid.after(this.emptyEl);

    const search = this.el.querySelector<HTMLInputElement>('.tool-search')!;
    search.addEventListener('input', () => this.update({ query: search.value }));
    this.el.querySelectorAll<HTMLSelectElement>('select[data-k]').forEach((sel) => {
      const k = sel.dataset.k as 'show' | 'tier' | 'sort';
      sel.value = String(this.view[k]);
      sel.addEventListener('change', () => {
        if (k === 'sort') this.update({ sort: sel.value as SortKey, desc: DESC_FIRST[sel.value as SortKey] });
        else this.update({ [k]: sel.value } as Partial<ViewState>);
      });
    });
    this.el.querySelectorAll<HTMLSelectElement>('select[data-filter]').forEach((sel) => {
      const id = sel.dataset.filter!;
      sel.value = this.view.picks[id] ?? '';
      sel.addEventListener('change', () => this.update({ picks: { ...this.view.picks, [id]: sel.value } }));
    });
    this.el.querySelector('.tool-dir')!.addEventListener('click', () => this.update({ desc: !this.view.desc }));
    this.renderDir();
    dragScroll(this.el);
  }

  private update(patch: Partial<ViewState>) {
    this.view = { ...this.view, ...patch };
    saveView(this.view);
    this.renderDir();
    this.apply();
  }

  private renderDir() {
    const btn = this.el.querySelector<HTMLButtonElement>('.tool-dir')!;
    btn.textContent = this.view.desc ? '↓' : '↑';
    btn.title = this.view.desc ? t('gallery.descending') : t('gallery.ascending');
  }

  /** While disabled (new-card animation), every card shows in number order and the controls are locked. */
  setEnabled(on: boolean) {
    this.enabled = on;
    this.el.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>('input, select, button').forEach((c) => (c.disabled = !on));
    this.el.classList.toggle('is-disabled', !on);
    this.apply();
  }

  apply() {
    const v = this.enabled ? this.view : DEFAULT_VIEW;
    const searching = !!v.query.trim();
    const found = cardSearch(v.query);
    const shows: Record<Show, (t: FilterableTile) => boolean> = {
      all: () => true,
      owned: (t) => t.owned,
      missing: (t) => !t.owned,
      favourites: (t) => t.owned && this.marks.has('favourites', t.card.id),
      wishlist: (t) => !t.owned && this.marks.has('wishlist', t.card.id),
    };
    const inShow = shows[v.show] ?? shows.all;
    const matches = (t: FilterableTile) =>
      inShow(t) &&
      (!v.tier || t.card.rarity === v.tier) &&
      matchesPicks(t.card, v.picks) &&
      // Names of missing cards stay hidden, so search only matches owned cards.
      (!searching || (t.owned && found(t.card)));

    const byNumber = (a: FilterableTile, b: FilterableTile) => a.card.number - b.card.number;
    const cmp: Record<SortKey, (a: FilterableTile, b: FilterableTile) => number> = {
      number: byNumber,
      // Missing cards have no visible name, so they go after the owned ones.
      name: (a, b) => Number(!a.owned) - Number(!b.owned) || (a.owned ? a.card.name.localeCompare(b.card.name) : byNumber(a, b)),
      tier: (a, b) => RARITIES[a.card.rarity].order - RARITIES[b.card.rarity].order || byNumber(a, b),
      attr: (a, b) => (SORT_FILTER ? filterOrder(SORT_FILTER, a.card) - filterOrder(SORT_FILTER, b.card) : 0) || byNumber(a, b),
      copies: (a, b) => (this.copies[a.card.id] ?? 0) - (this.copies[b.card.id] ?? 0) || byNumber(a, b),
    };
    const sorted = [...this.tiles].sort((a, b) => (v.desc ? -1 : 1) * cmp[v.sort](a, b));

    let shown = 0;
    for (const t of sorted) {
      const visible = matches(t);
      t.el.hidden = !visible;
      if (visible) shown++;
      this.grid.append(t.el); // re-append = re-order
    }
    this.resultLabel.textContent = shown === this.tiles.length ? '' : t('gallery.shown', { n: shown });
    this.emptyEl.hidden = shown > 0;
    // Nothing marked yet: say how, rather than blaming the filters.
    const howTo = v.show === 'favourites' ? t('marks.noFavourites') : v.show === 'wishlist' ? t('marks.noWishes') : null;
    this.emptyEl.textContent = howTo && !this.tiles.some(inShow) ? howTo : t('gallery.noMatch');
    this.onChange();
  }
}
