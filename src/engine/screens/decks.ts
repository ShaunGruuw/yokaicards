import { getCard } from '../data/catalog';
import { DECK_RULES, deckSize, validateDeck, type DeckDef } from '../data/decks';
import { RARITIES } from '../data/rarities';
import { getCardThumb } from '../cards/faceRenderer';
import type { AppContext } from '../context';
import { navigate, type Screen } from '../router';
import { backButton, muteButton, themeToggle } from '../ui/widgets';
import { openModal } from '../ui/modal';
import { sfx } from '../audio/sfx';
import { html, t } from '../text';

/** #/decks — the player's saved decks: open one to edit it, make a new one, copy or delete. */
export class DecksScreen implements Screen {
  private el: HTMLElement | null = null;
  private cleanups: (() => void)[] = [];

  constructor(private ctx: AppContext) {}

  mount() {
    const el = document.createElement('div');
    el.className = 'screen decks-screen';
    el.innerHTML = `
      <header class="topbar">
        <h1 class="screen-title">${html('decks.title')}</h1>
        <span class="pill decks-count"></span>
        <span class="topbar-spacer"></span>
      </header>
      <p class="decks-status" role="status"></p>
      <ul class="deck-list"></ul>
      <button type="button" class="btn primary new-deck">${html('decks.new')}</button>
    `;
    const top = el.querySelector('.topbar')!;
    top.prepend(backButton(t('nav.home'), () => navigate('/')));
    top.append(themeToggle(), muteButton());
    el.querySelector('.new-deck')!.addEventListener('click', () => {
      sfx.unlock();
      try {
        const deck = this.ctx.decks.create();
        navigate(`/deck?id=${encodeURIComponent(deck.id)}`);
      } catch (e) {
        this.status(e instanceof Error ? e.message : String(e));
      }
    });
    this.ctx.root.append(el);
    this.el = el;
    this.render();
    this.cleanups.push(this.ctx.decks.onChange(() => this.render()), this.ctx.backend.onChange(() => this.render()));
  }

  unmount() {
    for (const c of this.cleanups) c();
    this.cleanups = [];
    this.el?.remove();
    this.el = null;
  }

  private status(text: string) {
    const s = this.el?.querySelector('.decks-status');
    if (s) s.textContent = text;
  }

  private render() {
    const el = this.el;
    if (!el) return;
    const store = this.ctx.decks;
    el.querySelector('.decks-count')!.textContent = `${store.decks.length} / ${DECK_RULES.maxDecks}`;
    el.querySelector<HTMLButtonElement>('.new-deck')!.disabled = store.status !== 'ready' || !store.canCreate;
    this.status(store.status === 'loading' ? t('decks.loading') : store.status === 'error' ? (store.error ?? t('decks.wrong')) : store.decks.length ? '' : t('decks.none'));

    const list = el.querySelector('.deck-list')!;
    list.replaceChildren(...store.decks.map((d) => this.row(d)));
  }

  private row(deck: DeckDef): HTMLLIElement {
    const owned = this.ctx.backend.state.owned;
    const total = deckSize(deck.cards);
    const problems = validateDeck(deck.cards, owned, deck.picks);
    const li = document.createElement('li');
    li.className = 'deck-row';
    li.innerHTML = `
      <button type="button" class="deck-open">
        <span class="deck-cover"><img alt="" hidden /></span>
        <span class="deck-info">
          <strong class="deck-name"></strong>
          <span class="deck-meta"></span>
        </span>
        <span class="deck-state"></span>
      </button>
      <span class="deck-actions">
        <button type="button" class="btn small primary deck-edit">${html('decks.edit')}</button>
        <button type="button" class="btn small deck-copy">${html('decks.copy')}</button>
        <button type="button" class="btn small deck-delete">${html('decks.delete')}</button>
      </span>
    `;
    li.querySelector('.deck-name')!.textContent = deck.name;
    // The box colour the player picked frames the cover.
    if (deck.color) li.querySelector<HTMLElement>('.deck-cover')!.style.boxShadow = `0 0 0 3px ${deck.color}`;
    li.querySelector('.deck-meta')!.textContent = t('decks.cards', { n: total, max: DECK_RULES.size.max });
    const state = li.querySelector<HTMLElement>('.deck-state')!;
    state.textContent = problems.length ? t('decks.toFix', { n: problems.length }) : t('decks.ready');
    state.classList.toggle('ok', !problems.length);

    // Cover: the player's first cover card, else the deck's rarest card.
    const best = [...(deck.cover ?? []).filter((id) => deck.cards[id]), ...Object.keys(deck.cards)]
      .map((id) => {
        try {
          return getCard(id);
        } catch {
          return null;
        }
      })
      .filter((c) => c !== null)
      .sort((a, b) => (deck.cover?.[0] === a.id ? -1 : deck.cover?.[0] === b.id ? 1 : (RARITIES[b.rarity]?.order ?? 0) - (RARITIES[a.rarity]?.order ?? 0)))[0];
    if (best) {
      const img = li.querySelector('img')!;
      void getCardThumb(best).then((url) => {
        img.src = url;
        img.hidden = false;
      });
    }

    for (const b of li.querySelectorAll('.deck-open, .deck-edit')) {
      b.addEventListener('click', () => {
        sfx.unlock();
        navigate(`/deck?id=${encodeURIComponent(deck.id)}`);
      });
    }
    const copy = li.querySelector<HTMLButtonElement>('.deck-copy')!;
    copy.disabled = !this.ctx.decks.canCreate;
    copy.addEventListener('click', () => {
      try {
        this.ctx.decks.duplicate(deck.id);
      } catch (e) {
        this.status(e instanceof Error ? e.message : String(e));
      }
    });
    li.querySelector('.deck-delete')!.addEventListener('click', () => this.confirmDelete(deck));
    return li;
  }

  private confirmDelete(deck: DeckDef) {
    const m = openModal(t('decks.deleteQ'), { className: 'confirm-modal' });
    const p = document.createElement('p');
    p.className = 'modal-note';
    p.textContent = t('decks.confirmDelete', { name: deck.name });
    const buttons = document.createElement('div');
    buttons.className = 'settings-buttons';
    const yes = document.createElement('button');
    yes.type = 'button';
    yes.className = 'btn primary';
    yes.textContent = t('decks.delete');
    yes.addEventListener('click', () => {
      this.ctx.decks.remove(deck.id);
      m.close();
    });
    const no = document.createElement('button');
    no.type = 'button';
    no.className = 'btn';
    no.textContent = t('decks.keep');
    no.addEventListener('click', () => m.close());
    buttons.append(no, yes);
    m.body.append(p, buttons);
  }
}
