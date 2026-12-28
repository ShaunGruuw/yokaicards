import { CardTable, type Outcome, type TableItem } from '../cards/cardTable';
import { filterMenus, matchesPicks, type FilterPicks } from '../data/cardFilters';
import { CARDS } from '../data/catalog';
import { cantAddReason, COVER_CARDS, DECK_RULES, deckSize, rulesSummary, validateDeck } from '../data/decks';
import { cardSearch } from '../data/search';
import { assetUrl, canvasToUrl, getCardThumb, getSleeveBack, scaleCanvas } from '../cards/faceRenderer';
import { ITEMS } from '../data/economy';
import { dieFacePicture } from '../scene/dice';
import { RARITIES, RARITY_LADDER } from '../data/rarities';
import type { AppContext } from '../context';
import { navigate, type Screen } from '../router';
import { ICONS } from '../ui/icons';
import { backButton, muteButton } from '../ui/widgets';
import { openModal, type Modal } from '../ui/modal';
import { html, t } from '../text';

/**
 * #/deck?id=… — build a deck with 3D cards. The deck is on top (or on the right on wide screens),
 * the player's collection in a tray below (or on the left). Tap a tray card to add a copy, tap a
 * deck card to take one out, or drag cards between the two; hold a card or tap its magnifier to read
 * it. The deck's ki, cover, colours and sleeve are behind the Edit button. Every change is checked
 * against the game's deck rules and saved automatically.
 */
export class DeckBuilderScreen implements Screen {
  private el: HTMLElement | null = null;
  private table: CardTable | null = null;
  private toastEl!: HTMLElement;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private cleanups: (() => void)[] = [];
  private token = 0;

  private deckId = '';
  private cards: Record<string, number> = {};
  private filter: { picks: FilterPicks; rarity: string; query: string } = { picks: {}, rarity: '', query: '' };
  /** The open Edit or Filters window. */
  private sheet: Modal | null = null;

  constructor(private ctx: AppContext) {}

  mount(params: URLSearchParams) {
    const token = ++this.token;
    const store = this.ctx.decks;
    if (store.status === 'loading') {
      const off = store.onChange(() => {
        if (store.status === 'loading') return;
        off();
        if (token === this.token) this.mount(params);
      });
      this.cleanups.push(off);
      return;
    }
    const deck = store.get(params.get('id') ?? '');
    if (!deck) {
      navigate('/decks');
      return;
    }
    this.deckId = deck.id;
    this.cards = { ...deck.cards };

    const el = document.createElement('div');
    el.className = 'screen deck-builder';
    el.innerHTML = `
      <header class="topbar deck-top">
        <input class="deck-name-input" maxlength="32" aria-label="${html('builder.name')}" />
      </header>
      <div class="deck-panel">
        <button type="button" class="btn small deck-edit-open"></button>
        <button type="button" class="pill deck-count" aria-label="${html('builder.rulesAria')}"></button>
      </div>
      <div class="deck-zone"><p class="zone-hint deck-hint">${html('builder.dropHint')}</p></div>
      <div class="tray-bar">
        <input type="search" class="tray-search" enterkeyhint="search" autocomplete="off" placeholder="${html('builder.search')}" aria-label="${html('gallery.searchAria')}" />
        ${filterMenus()}
        <select class="tray-rarity" aria-label="${html('builder.rarity')}">
          <option value="">${html('builder.allRarities')}</option>
          ${RARITY_LADDER.filter((r) => CARDS.some((c) => c.rarity === r))
            .map((r) => `<option value="${r}">${RARITIES[r].label}</option>`)
            .join('')}
        </select>
        <button type="button" class="btn small tray-filters"></button>
        <span class="tray-hint">${html('builder.trayHint')}</span>
      </div>
      <div class="tray-zone"><p class="zone-hint tray-empty" hidden>${html('builder.trayEmpty')}</p></div>
      <p class="deck-toast" role="status" aria-live="polite"></p>
    `;
    const top = el.querySelector('.deck-top')!;
    top.prepend(backButton(t('decks.title'), () => navigate('/decks')));
    top.append(muteButton());

    const name = el.querySelector<HTMLInputElement>('.deck-name-input')!;
    name.value = deck.name;
    name.addEventListener('change', () => {
      store.rename(this.deckId, name.value);
      name.value = store.get(this.deckId)?.name ?? name.value;
    });
    name.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') name.blur();
    });
    el.querySelector('.deck-count')!.addEventListener('click', () => this.openRules());
    el.querySelector('.deck-edit-open')!.addEventListener('click', () => this.openEdit());
    el.querySelector('.tray-filters')!.addEventListener('click', () => this.openFilters());

    const menus = [...el.querySelectorAll<HTMLSelectElement>('.tray-bar select[data-filter]')];
    const rarity = el.querySelector<HTMLSelectElement>('.tray-rarity')!;
    const search = el.querySelector<HTMLInputElement>('.tray-search')!;
    const onFilter = () => {
      this.filter = { picks: Object.fromEntries(menus.map((m) => [m.dataset.filter!, m.value])), rarity: rarity.value, query: search.value };
      this.table?.resetScroll('tray');
      this.refresh();
    };
    for (const m of menus) m.addEventListener('change', onFilter);
    rarity.addEventListener('change', onFilter);
    search.addEventListener('input', onFilter);
    // Puts the phone's keyboard away, which covers the tray.
    search.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) search.blur();
    });

    this.toastEl = el.querySelector('.deck-toast')!;
    this.ctx.root.append(el);
    this.el = el;

    const table = new CardTable(this.ctx, {
      tap: (zone, item) => (zone === 'tray' ? this.add(item.card.id) : this.remove(item.card.id)),
      canLift: (zone, item) => (zone === 'tray' ? (cantAddReason(this.cards, item.card, this.owned) ?? true) : true),
      check: (from, item, to) => {
        if (from === 'tray') return to === 'deck' ? (cantAddReason(this.cards, item.card, this.owned) ?? 'ok') : null;
        return to === 'deck' ? null : 'remove';
      },
      drop: (from, item, to) => {
        if (from === 'tray') return to === 'deck' ? this.add(item.card.id) : null;
        return to === 'deck' ? null : this.remove(item.card.id);
      },
      lifted: (zone, item) => {
        if (zone !== 'deck') return {};
        const n = this.cards[item.card.id] ?? 0;
        return n <= 1 ? { hide: true } : { badge: n - 1 > 1 ? `×${n - 1}` : '' };
      },
      notify: (text) => this.toast(text),
    });
    table.addZone('deck', el.querySelector('.deck-zone')!, { kind: 'grid', maxCardW: 120, preview: true, compact: true });
    table.addZone('tray', el.querySelector('.tray-zone')!, {
      kind: 'strip',
      // Read at every layout: three or four cards across on a phone, turned either way.
      get minCardW() {
        return Math.min(window.innerWidth, window.innerHeight) < 600 ? 88 : 118;
      },
      preview: true,
      compact: true,
    });
    this.table = table;
    this.refresh();

    // Cards arriving later (PlayFab still loading, or a refresh).
    this.cleanups.push(this.ctx.backend.onChange(() => this.refresh()));
  }

  unmount() {
    this.token++;
    this.ctx.decks.flush();
    this.sheet?.close();
    this.sheet = null;
    for (const c of this.cleanups) c();
    this.cleanups = [];
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.table?.dispose();
    this.table = null;
    this.el?.remove();
    this.el = null;
  }

  private get owned() {
    return this.ctx.backend.state.owned;
  }

  /** Adds one copy; returns where it lands, or null with the reason shown. */
  private add(id: string): Outcome {
    const card = CARDS.find((c) => c.id === id);
    if (!card) return null;
    const reason = cantAddReason(this.cards, card, this.owned);
    if (reason) {
      this.toast(reason);
      return null;
    }
    this.cards = { ...this.cards, [id]: (this.cards[id] ?? 0) + 1 };
    this.commit();
    return { zone: 'deck', key: id };
  }

  /** Takes one copy out; it flies back to its tray card (or off screen if that's filtered out). */
  private remove(id: string): Outcome {
    if (!(this.cards[id] > 0)) return null;
    const next = { ...this.cards, [id]: this.cards[id] - 1 };
    if (next[id] <= 0) delete next[id];
    this.cards = next;
    this.commit();
    return this.trayItems().some((i) => i.key === id) ? { zone: 'tray', key: id } : 'away';
  }

  private commit() {
    this.ctx.decks.setCards(this.deckId, this.cards);
    this.refresh();
  }

  private trayItems(): TableItem[] {
    const found = cardSearch(this.filter.query);
    return CARDS.filter(
      (c) =>
        (this.owned[c.id] ?? 0) > 0 &&
        matchesPicks(c, this.filter.picks) &&
        (!this.filter.rarity || c.rarity === this.filter.rarity) &&
        found(c),
    )
      .sort((a, b) => a.number - b.number)
      .map((card) => {
        const left = (this.owned[card.id] ?? 0) - (this.cards[card.id] ?? 0);
        // Dimmed whenever another copy can't go in: none left, a copy limit, or a full deck.
        return { key: card.id, card, badge: `×${Math.max(0, left)}`, dim: cantAddReason(this.cards, card, this.owned) !== null };
      });
  }

  private refresh() {
    const table = this.table;
    if (!table || !this.el) return;
    const deck = Object.entries(this.cards)
      .map(([id, n]) => ({ card: CARDS.find((c) => c.id === id), n }))
      .filter((x) => x.card)
      .sort(
        (a, b) => (RARITIES[a.card!.rarity]?.order ?? 0) - (RARITIES[b.card!.rarity]?.order ?? 0) || a.card!.number - b.card!.number,
      )
      .map(({ card, n }) => ({ key: card!.id, card: card!, badge: n > 1 ? `×${n}` : '' }));
    const tray = this.trayItems();
    table.setItems('deck', deck);
    table.setItems('tray', tray);
    this.el.querySelector<HTMLElement>('.deck-hint')!.hidden = deck.length > 0;
    const empty = this.el.querySelector<HTMLElement>('.tray-empty')!;
    const on = Object.values(this.filter.picks).filter(Boolean).length + (this.filter.rarity ? 1 : 0);
    this.el.querySelector('.tray-filters')!.textContent = on ? t('builder.filtersOn', { n: on }) : t('builder.filters');
    const filtered = !!(Object.values(this.filter.picks).some(Boolean) || this.filter.rarity || this.filter.query.trim());
    empty.textContent = filtered && Object.values(this.owned).some((n) => n > 0) ? t('gallery.noMatch') : t('builder.trayEmpty');
    empty.hidden = tray.length > 0 || this.ctx.backend.status === 'loading';
    this.renderHeader();
  }

  private renderHeader() {
    const btn = this.el?.querySelector<HTMLButtonElement>('.deck-count');
    if (!btn) return;
    const total = deckSize(this.cards);
    const problems = validateDeck(this.cards, this.owned, this.deck?.picks);
    btn.textContent = `${total} / ${DECK_RULES.size.max}${problems.length ? '' : ' ✓'}`;
    this.renderEditButton();
    btn.classList.toggle('ok', !problems.length);
    // Missions: the first deck that's ready to play (engine stat "decksReady").
    if (!problems.length && !this.ctx.backend.state.stats.decksReady) void this.ctx.backend.addStat('decksReady');
    btn.title = problems.length ? t('builder.thingsToFix', { n: problems.length }) : t('builder.readyToPlay');
  }

  private get deck() {
    return this.ctx.decks.get(this.deckId);
  }

  /** The Edit button: the ki picked (or how many to pick), and the box's colour if it has its own. */
  private renderEditButton() {
    const btn = this.el?.querySelector<HTMLButtonElement>('.deck-edit-open');
    const deck = this.deck;
    if (!btn || !deck) return;
    btn.replaceChildren();
    let need = false;
    for (const c of DECK_RULES.choices ?? []) {
      const picked = c.options.filter((o) => deck.picks?.[c.id]?.includes(o.id));
      need ||= picked.length < c.min;
      if (!picked.length) btn.append(t('builder.choiceCount', { label: c.label, n: 0, max: c.max }));
      for (const o of picked) {
        if (!o.icon) {
          btn.append(o.name);
          continue;
        }
        const img = document.createElement('img');
        img.src = assetUrl(o.icon);
        img.alt = o.name;
        btn.append(img);
      }
    }
    if (deck.color) {
      const dot = document.createElement('span');
      dot.className = 'deck-edit-dot';
      dot.style.background = deck.color;
      btn.append(dot);
    }
    const label = document.createElement('span');
    label.className = 'deck-edit-label';
    label.innerHTML = `${ICONS.edit}${html('builder.edit')}`;
    btn.append(label);
    btn.classList.toggle('need', need);
  }

  /** Everything about the deck besides its cards: ki, cover cards, colours, sleeve and dice pattern. */
  private openEdit() {
    const m = this.openSheet(t('builder.editTitle'), 'deck-edit-modal');
    this.renderEdit(m.body);
  }

  private openSheet(title: string, className: string): Modal {
    this.sheet?.close();
    const m = openModal(title, { className, sheet: window.innerWidth <= 600, onClose: () => (this.sheet = this.sheet === m ? null : this.sheet) });
    return (this.sheet = m);
  }

  /** Phones: the filter menus as buttons in a sheet. The menus in the bar hold what's picked. */
  private openFilters() {
    const m = this.openSheet(t('builder.filters'), 'deck-filter-modal');
    const menus = [...this.el!.querySelectorAll<HTMLSelectElement>('.tray-bar select')];
    const chips: (() => void)[] = [];
    const set = (menu: HTMLSelectElement, value: string) => {
      menu.value = value;
      menu.dispatchEvent(new Event('change'));
      for (const c of chips) c();
    };
    for (const menu of menus) {
      const h = document.createElement('h3');
      h.textContent = menu.getAttribute('aria-label');
      const row = document.createElement('div');
      row.className = 'filter-chips';
      for (const o of menu.options) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'deck-chip';
        b.textContent = o.text;
        const mark = () => {
          b.classList.toggle('on', menu.value === o.value);
          b.setAttribute('aria-pressed', String(menu.value === o.value));
        };
        mark();
        chips.push(mark);
        // A second tap on a picked one takes it off.
        b.addEventListener('click', () => set(menu, menu.value === o.value ? '' : o.value));
        row.append(b);
      }
      m.body.append(h, row);
    }
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'btn small filter-clear';
    clear.textContent = t('builder.clearFilters');
    clear.addEventListener('click', () => menus.forEach((menu) => set(menu, '')));
    m.body.append(clear);
  }

  private renderEdit(body: HTMLElement) {
    const deck = this.deck;
    if (!deck) return;
    const store = this.ctx.decks;
    const panel = document.createDocumentFragment();
    /** After a change: draws the window again, with the focus on the same button. */
    const changed = () => {
      const at = [...body.querySelectorAll('button')].indexOf(document.activeElement as HTMLButtonElement);
      this.renderHeader();
      this.renderEdit(body);
      body.querySelectorAll('button')[at]?.focus({ preventScroll: true });
    };
    for (const c of DECK_RULES.choices ?? []) {
      const picked = deck.picks?.[c.id] ?? [];
      const group = document.createElement('div');
      group.className = `deck-choice${picked.length < c.min ? ' need' : ''}`;
      const range = c.min === c.max ? `${c.min}` : `${c.min}–${c.max}`;
      group.title = `${c.hint ?? ''} ${t('builder.pick', { range })}`.trim();
      const label = document.createElement('span');
      label.className = 'deck-choice-lbl';
      label.textContent = t('builder.choiceCount', { label: c.label, n: picked.length, max: c.max });
      group.append(label);
      for (const o of c.options) {
        const on = picked.includes(o.id);
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `deck-chip${on ? ' on' : ''}${o.icon ? ' icon' : ''}`;
        b.title = o.name;
        b.setAttribute('aria-pressed', String(on));
        b.innerHTML = o.icon ? `<img src="${assetUrl(o.icon)}" alt="${o.name}">` : `<span>${o.name}</span>`;
        b.addEventListener('click', () => {
          if (on) store.setPicks(deck.id, c.id, picked.filter((v) => v !== o.id));
          // Full: the newest pick replaces the oldest.
          else store.setPicks(deck.id, c.id, [...picked, o.id].slice(-c.max));
          changed();
        });
        group.append(b);
      }
      panel.append(group);
    }

    // The cards on the deck's box (none picked = its best cards): the deck's own cards, the first one picked is the big one.
    const cover = this.cover();
    const box = document.createElement('div');
    box.className = 'deck-choice';
    const boxLabel = document.createElement('span');
    boxLabel.className = 'deck-choice-lbl';
    boxLabel.textContent = t('builder.choiceCount', { label: t('builder.cover'), n: cover.length, max: COVER_CARDS });
    const hint = document.createElement('p');
    hint.className = 'modal-note';
    const ids = Object.keys(this.cards);
    hint.textContent = ids.length ? t('builder.coverHint') : t('builder.addFirst');
    const thumbs = document.createElement('div');
    thumbs.className = 'deck-cover-picks';
    for (const id of ids) {
      const on = cover.indexOf(id);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `deck-cover-slot${on >= 0 ? ' on' : ''}`;
      b.title = CARDS.find((c) => c.id === id)?.name ?? id;
      b.setAttribute('aria-label', b.title);
      b.setAttribute('aria-pressed', String(on >= 0));
      b.append(this.thumb(id));
      if (on >= 0) {
        const n = document.createElement('span');
        n.textContent = String(on + 1);
        b.append(n);
      }
      b.addEventListener('click', () => {
        if (on >= 0) store.setCover(deck.id, cover.filter((x) => x !== id));
        // Full: the newest pick replaces the last.
        else store.setCover(deck.id, [...cover.slice(0, COVER_CARDS - 1), id]);
        changed();
      });
      thumbs.append(b);
    }
    box.append(boxLabel, hint, thumbs);
    panel.append(box);

    // The box's colour and the dice's: "auto" (the game's default, e.g. the deck's element) or one of the game's colours.
    const swatches = (colors: string[] | undefined, label: string, auto: string, now: string | undefined, set: (color: string | undefined) => void) => {
      if (!colors?.length) return;
      const group = document.createElement('div');
      group.className = 'deck-choice deck-colors';
      const lbl = document.createElement('span');
      lbl.className = 'deck-choice-lbl';
      lbl.textContent = label;
      group.append(lbl);
      for (const color of [null, ...colors]) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `deck-swatch${(now ?? null) === color ? ' on' : ''}${color ? '' : ' auto'}`;
        if (color) b.style.setProperty('--sw', color);
        b.title = color ? color : auto;
        b.setAttribute('aria-label', `${label}: ${b.title}`);
        b.addEventListener('click', () => {
          set(color ?? undefined);
          changed();
        });
        group.append(b);
      }
      panel.append(group);
    };
    swatches(DECK_RULES.boxColors, t('builder.boxColor'), t('builder.boxColorAuto'), deck.color, (c) => store.setColor(deck.id, c));
    swatches(DECK_RULES.diceColors, t('builder.diceColor'), t('builder.diceColorAuto'), deck.dice, (c) => store.setDice(deck.id, c));

    // Card sleeves and dice looks the player owns (shop cosmetics): none, or one of them.
    const looks = (which: 'sleeve' | 'diceLook', label: string) => {
      const all = ITEMS.filter((i) => (which === 'sleeve' ? i.sleeve : i.dice));
      if (!all.length) return;
      const owned = all.filter((i) => (this.ctx.backend.state.items[i.id] ?? 0) > 0);
      const group = document.createElement('div');
      group.className = 'deck-choice deck-looks';
      const lbl = document.createElement('span');
      lbl.className = 'deck-choice-lbl';
      lbl.textContent = label;
      group.append(lbl);
      const now = deck[which];
      for (const item of [null, ...owned]) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `deck-look ${which === 'sleeve' ? 'sleeve' : 'dice'}${(now ?? null) === (item?.id ?? null) ? ' on' : ''}`;
        b.title = item ? item.name : t('builder.lookNone');
        b.setAttribute('aria-label', `${label}: ${b.title}`);
        if (item) {
          const img = document.createElement('img');
          img.alt = '';
          b.append(img);
          if (item.sleeve) void getSleeveBack(item.id, item.sleeve).then((c) => canvasToUrl(scaleCanvas(c, 72))).then((url) => (img.src = url));
          else if (item.dice) void canvasToUrl(dieFacePicture(item.dice)).then((url) => (img.src = url));
        } else b.textContent = '–';
        b.addEventListener('click', () => {
          store.setLook(deck.id, which, item?.id);
          changed();
        });
        group.append(b);
      }
      if (!owned.length) {
        const shop = document.createElement('a');
        shop.className = 'deck-look-shop';
        shop.href = `#/shop?from=${encodeURIComponent(`/deck?id=${deck.id}`)}`;
        shop.textContent = t('builder.lookShop');
        group.append(shop);
      }
      panel.append(group);
    };
    looks('sleeve', t('builder.sleeve'));
    looks('diceLook', t('builder.diceLook'));
    body.replaceChildren(panel);
  }

  /** The deck's cover cards that are still in it. */
  private cover(): string[] {
    return (this.deck?.cover ?? []).filter((id) => this.cards[id]);
  }

  private thumb(id: string): HTMLImageElement {
    const img = document.createElement('img');
    img.alt = '';
    const card = CARDS.find((c) => c.id === id);
    if (card) void getCardThumb(card).then((url) => (img.src = url)).catch(() => undefined);
    return img;
  }

  private openRules() {
    const m = openModal(t('builder.rulesTitle'), { className: 'deck-rules-modal' });
    const problems = validateDeck(this.cards, this.owned, this.deck?.picks);
    const status = document.createElement('p');
    status.className = 'modal-note';
    status.textContent = problems.length ? t('builder.toFix') : t('builder.isReady');
    m.body.append(status);
    if (problems.length) {
      const ul = document.createElement('ul');
      ul.className = 'deck-problems';
      for (const pr of problems) {
        const li = document.createElement('li');
        li.textContent = pr.message;
        ul.append(li);
      }
      m.body.append(ul);
    }
    const h = document.createElement('h3');
    h.textContent = t('builder.rules');
    const rules = document.createElement('ul');
    for (const line of rulesSummary()) {
      const li = document.createElement('li');
      li.textContent = line;
      rules.append(li);
    }
    const how = document.createElement('p');
    how.className = 'modal-note';
    how.textContent = t('builder.how');
    m.body.append(h, rules, how);
  }

  private toast(text: string) {
    this.toastEl.textContent = text;
    this.toastEl.classList.add('show');
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toastEl.classList.remove('show'), 2000);
  }
}
