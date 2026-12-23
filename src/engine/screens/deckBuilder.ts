import { game } from '@game';
import { CardTable, type Outcome, type TableItem } from '../cards/cardTable';
import { CARDS } from '../data/catalog';
import { cantAddReason, COVER_CARDS, DECK_RULES, deckSize, rulesSummary, validateDeck } from '../data/decks';
import { cardSearch } from '../data/search';
import { assetUrl, canvasToUrl, getCardThumb, getSleeveBack, scaleCanvas } from '../cards/faceRenderer';
import { ITEMS } from '../data/economy';
import { dieFacePicture } from '../scene/dice';
import { RARITIES, RARITY_LADDER } from '../data/rarities';
import type { AppContext } from '../context';
import { navigate, type Screen } from '../router';
import { filterValues } from '../ui/galleryFilters';
import { backButton, muteButton } from '../ui/widgets';
import { openModal } from '../ui/modal';
import { html, t } from '../text';

/**
 * #/deck?id=… — build a deck with 3D cards. The deck is on top (or on the right on wide screens),
 * the player's collection in a tray below (or on the left). Tap a tray card to add a copy, tap a
 * deck card to take one out, or drag cards between the two. Every change is checked against the
 * game's deck rules and saved automatically.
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
  private filter = { attr: '', rarity: '', query: '' };
  /** An empty cover slot was tapped: the next deck card tapped goes on the box. */
  private coverPick = false;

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
        <button type="button" class="pill deck-count" aria-label="${html('builder.rulesAria')}"></button>
      </header>
      <div class="deck-panel"></div>
      <div class="deck-zone"><p class="zone-hint deck-hint">${html('builder.dropHint')}</p></div>
      <div class="tray-bar">
        <input type="search" class="tray-search" enterkeyhint="search" autocomplete="off" placeholder="${html('builder.search')}" aria-label="${html('gallery.searchAria')}" />
        <select class="tray-attr" aria-label="${game.filter?.label ?? t('builder.filter')}" ${game.filter ? '' : 'hidden'}>
          <option value="">${game.filter?.allLabel ?? ''}</option>
          ${(game.filter?.options ?? []).map((o) => `<option value="${o.id}">${o.name}</option>`).join('')}
        </select>
        <select class="tray-rarity" aria-label="${html('builder.rarity')}">
          <option value="">${html('builder.allRarities')}</option>
          ${RARITY_LADDER.filter((r) => CARDS.some((c) => c.rarity === r))
            .map((r) => `<option value="${r}">${RARITIES[r].label}</option>`)
            .join('')}
        </select>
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

    const attr = el.querySelector<HTMLSelectElement>('.tray-attr')!;
    const rarity = el.querySelector<HTMLSelectElement>('.tray-rarity')!;
    const search = el.querySelector<HTMLInputElement>('.tray-search')!;
    const onFilter = () => {
      this.filter = { attr: attr.value, rarity: rarity.value, query: search.value };
      this.table?.resetScroll('tray');
      this.refresh();
    };
    attr.addEventListener('change', onFilter);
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
      tap: (zone, item) => (zone === 'tray' ? this.add(item.card.id) : this.coverPick ? this.pickCover(item.card.id) : this.remove(item.card.id)),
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
    table.addZone('deck', el.querySelector('.deck-zone')!, { kind: 'grid', preview: true });
    table.addZone('tray', el.querySelector('.tray-zone')!, { kind: 'strip', minCardW: 140, preview: true });
    this.table = table;
    this.refresh();

    // Cards arriving later (PlayFab still loading, or a refresh).
    this.cleanups.push(this.ctx.backend.onChange(() => this.refresh()));
  }

  unmount() {
    this.token++;
    this.ctx.decks.flush();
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
        (!this.filter.attr || filterValues(c).includes(this.filter.attr)) &&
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
    const filtered = !!(this.filter.attr || this.filter.rarity || this.filter.query.trim());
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
    this.renderPanel();
    btn.classList.toggle('ok', !problems.length);
    // Missions: the first deck that's ready to play (engine stat "decksReady").
    if (!problems.length && !this.ctx.backend.state.stats.decksReady) void this.ctx.backend.addStat('decksReady');
    btn.title = problems.length ? t('builder.thingsToFix', { n: problems.length }) : t('builder.readyToPlay');
  }

  private get deck() {
    return this.ctx.decks.get(this.deckId);
  }

  /**
   * Under the name: the game's deck choices (Yokai: its 1–3 ki) as chips, and the cards shown on
   * the deck's box when picking a deck (up to COVER_CARDS; none picked = its best cards). Tap an
   * empty cover slot, then a card in the deck; tap a filled slot to clear it.
   */
  private renderPanel() {
    const panel = this.el?.querySelector<HTMLElement>('.deck-panel');
    const deck = this.deck;
    if (!panel || !deck) return;
    const store = this.ctx.decks;
    panel.replaceChildren();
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
          this.renderHeader();
        });
        group.append(b);
      }
      panel.append(group);
    }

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
          this.renderPanel();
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
          this.renderPanel();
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

    const cover = this.cover();
    const slots = document.createElement('div');
    slots.className = 'deck-cover-slots';
    slots.title = t('builder.coverHint');
    for (let i = 0; i < COVER_CARDS; i++) {
      const slot = document.createElement('button');
      slot.type = 'button';
      const id = cover[i];
      slot.className = `deck-cover-slot${i === 0 ? ' big' : ''}${!id && this.coverPick && i === cover.length ? ' picking' : ''}`;
      if (id) {
        slot.append(this.thumb(id));
        slot.setAttribute('aria-label', t('builder.coverClear'));
      } else slot.textContent = '+';
      slot.addEventListener('click', () => {
        if (id) {
          store.setCover(deck.id, cover.filter((x) => x !== id));
          this.coverPick = false;
        } else if (!Object.keys(this.cards).length) return this.toast(t('builder.addFirst'));
        else {
          this.coverPick = !this.coverPick;
          if (this.coverPick) this.toast(t('builder.coverPick'));
        }
        this.renderPanel();
      });
      slots.append(slot);
    }
    panel.append(slots);
  }

  /** The deck's cover cards that are still in it. */
  private cover(): string[] {
    return (this.deck?.cover ?? []).filter((id) => this.cards[id]);
  }

  /** Cover-picking: a tapped deck card goes on the box (it stays in the deck). */
  private pickCover(id: string): Outcome {
    const cover = this.cover();
    this.coverPick = false;
    if (!cover.includes(id)) {
      if (cover.length >= COVER_CARDS) this.toast(t('builder.coverFull', { n: COVER_CARDS }));
      else this.ctx.decks.setCover(this.deckId, [...cover, id]);
    }
    this.renderPanel();
    return null;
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
