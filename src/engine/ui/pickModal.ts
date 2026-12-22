import { game } from '@game';
import { haptic, sfx } from '../audio/sfx';
import { assetUrl, canvasToUrl, getCardBack, getCardThumb, scaleCanvas } from '../cards/faceRenderer';
import { getCard, getPack } from '../data/catalog';
import { PICK_ITEM, SHOP } from '../data/economy';
import { RARITIES } from '../data/rarities';
import { formatCountdown, type Backend, type PickResult } from '../services/Backend';
import { pickLeft, usefulTreats, type PickState } from '../services/pick';
import { navigate } from '../router';
import { t } from '../text';
import { openModal } from './modal';
import { enlarge } from './recap';

const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/** How long a card takes to turn over or move (style.css .pick-card). */
const MOVE_MS = REDUCED_MOTION ? 0 : 420;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, REDUCED_MOTION ? Math.min(ms, 60) : ms));

let backUrl: Promise<string> | null = null;
const cardBackUrl = () => (backUrl ??= getCardBack().then((c) => canvasToUrl(scaleCanvas(c, 320))));

interface Slot {
  el: HTMLButtonElement;
  front: HTMLImageElement;
}

/**
 * The daily pick (services/pick.ts): the cards face up, then shuffled face down; the player
 * taps one, keeps it, and sees where the others were. Closing before choosing loses nothing: the same cards are
 * there on coming back. Once chosen, it shows what was kept, the time until the next one, and the item that brings it sooner.
 */
export function openPick(backend: Backend) {
  const def = game.dailyPick;
  if (!def || !backend.dealPick || !backend.takePick) return;
  let timer = 0;
  const { el, body, close } = openModal(def.title, { className: 'pick-modal', onClose: () => window.clearInterval(timer) });
  const note = document.createElement('p');
  note.className = 'pick-note';
  note.setAttribute('aria-live', 'polite');
  const table = document.createElement('div');
  table.className = 'pick-cards';
  const footer = document.createElement('div');
  footer.className = 'pick-footer';
  body.append(note, table, footer);

  const open = () => el.isConnected;
  let slots: Slot[] = [];
  /** look: face up, tap to enlarge. busy: moving. choose: face down, tap to keep. done: face up again. */
  let phase: 'look' | 'busy' | 'choose' | 'done' = 'busy';

  const button = (text: string, primary: boolean, onClick: () => void) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `btn${primary ? ' primary' : ''}`;
    b.textContent = text;
    b.addEventListener('click', onClick);
    return b;
  };

  const showFront = async (slot: Slot, cardId: string) => {
    const card = getCard(cardId);
    slot.front.src = await getCardThumb(card);
    await slot.front.decode().catch(() => undefined);
    slot.el.setAttribute('aria-label', `${card.name}, ${RARITIES[card.rarity].label}`);
  };
  const faceDown = (slot: Slot, i: number) => {
    slot.el.classList.add('down');
    slot.el.setAttribute('aria-label', t('pick.faceDown', { n: i + 1 }));
  };

  const start = async () => {
    phase = 'busy';
    window.clearInterval(timer);
    footer.replaceChildren();
    note.textContent = '…';
    try {
      const [pick, back] = await Promise.all([backend.dealPick!(), cardBackUrl()]);
      if (!open()) return;
      slots = pick.cards.map((_, i) => {
        const slot = document.createElement('button');
        slot.type = 'button';
        slot.className = 'pick-card';
        slot.innerHTML = '<span class="pick-turn"><img class="pick-front" alt=""><img class="pick-back" alt=""></span>';
        slot.querySelector<HTMLImageElement>('.pick-back')!.src = back;
        const s = { el: slot, front: slot.querySelector<HTMLImageElement>('.pick-front')! };
        slot.addEventListener('click', () => tap(i));
        return s;
      });
      await Promise.all(slots.map((s, i) => showFront(s, pick.cards[i])));
      if (!open()) return;
      table.replaceChildren(...slots.map((s) => s.el));
      if (pick.taken !== null) {
        finish(pick.taken, t('pick.kept', { card: getCard(pick.cards[pick.taken]).name }));
        return;
      }
      phase = 'look';
      note.textContent = `${def.intro} ${t('pick.rules', { n: pick.cards.length, pack: getPack(pick.packId).name })}`;
      const shuffleButton = button(t('pick.shuffle'), true, () => void shuffle());
      footer.replaceChildren(shuffleButton);
      shuffleButton.focus({ preventScroll: true });
    } catch (e) {
      fail(e);
    }
  };

  const fail = (e: unknown) => {
    note.textContent = e instanceof Error ? e.message : String(e);
    footer.replaceChildren(button(t('pick.ok'), true, close));
  };

  /** Turns every card over, gathers them in one pile and deals them out again, so nobody can follow a card. */
  const shuffle = async () => {
    if (phase !== 'look') return;
    phase = 'busy';
    sfx.unlock();
    // The shorter texts from here on must not move the cards.
    for (const part of [note, footer]) part.style.minHeight = `${part.offsetHeight}px`;
    footer.replaceChildren();
    note.textContent = t('pick.shuffling');
    sfx.flick();
    slots.forEach(faceDown);
    await wait(MOVE_MS + 120);
    const box = table.getBoundingClientRect();
    const toPile = slots.map(({ el: card }) => {
      const r = card.getBoundingClientRect();
      return { x: box.left + box.width / 2 - (r.left + r.width / 2), y: box.top + box.height / 2 - (r.top + r.height / 2) };
    });
    const place = (i: number, dx: number, turn: number) => (slots[i].el.style.transform = `translate(${toPile[i].x + dx}px, ${toPile[i].y}px) rotate(${turn}deg)`);
    if (!REDUCED_MOTION) {
      slots.forEach((_, i) => place(i, 0, (i - 2) * 3));
      await wait(MOVE_MS);
      // One shuffle sound for all three rounds if the game has one; otherwise a flick each round.
      const shuffleFile = sfx.has('shuffle');
      if (shuffleFile) sfx.cue('shuffle');
      for (let round = 0; round < 3 && open(); round++) {
        if (!shuffleFile) sfx.flick();
        slots.forEach((_, i) => place(i, ((i + round) % 2 ? 1 : -1) * 44, ((i + round) % 2 ? 1 : -1) * 7));
        await wait(230);
        slots.forEach((_, i) => place(i, 0, (i - 2) * 2));
        await wait(230);
      }
      if (!open()) return;
      for (const s of slots) {
        sfx.cue('deal', () => sfx.place());
        s.el.style.transform = '';
        await wait(90);
      }
      await wait(MOVE_MS);
    }
    if (!open()) return;
    // The faces go away until the choice is made: the cards' places mean nothing before that.
    for (const s of slots) s.front.removeAttribute('src');
    phase = 'choose';
    note.textContent = t('pick.choose');
    slots[0]?.el.focus({ preventScroll: true });
  };

  const tap = (i: number) => {
    if (phase === 'look' || phase === 'done') enlarge(el, slots[i].front);
    else if (phase === 'choose') void choose(i);
  };

  const choose = async (i: number) => {
    phase = 'busy';
    sfx.unlock();
    haptic(12);
    slots[i].el.classList.add('chosen');
    let r: PickResult;
    try {
      r = await backend.takePick!();
    } catch (e) {
      slots[i].el.classList.remove('chosen');
      fail(e);
      return;
    }
    if (!open()) return;
    const { pick } = r;
    const kept = getCard(pick.cards[pick.taken!]);
    // The kept card goes where the player tapped; the others fall in any order.
    const others = pick.cards.filter((_, n) => n !== pick.taken);
    for (let n = others.length - 1; n > 0; n--) {
      const m = Math.floor(Math.random() * (n + 1));
      [others[n], others[m]] = [others[m], others[n]];
    }
    const order = [...others.slice(0, i), kept.id, ...others.slice(i)];
    await Promise.all(slots.map((s, n) => showFront(s, order[n]))).catch(() => undefined);
    if (!open()) return;
    slots[i].el.classList.remove('down');
    sfx.reveal(RARITIES[kept.rarity].order);
    note.textContent = t(r.isNew ? 'pick.gotNew' : 'pick.got', { card: kept.name });
    if (r.isNew) {
      const tag = document.createElement('span');
      tag.className = 'recap-new';
      tag.textContent = t('common.new');
      slots[i].el.append(tag);
    }
    await wait(MOVE_MS + 700);
    if (!open()) return;
    sfx.flick();
    finish(i, note.textContent);
  };

  /** Everything face up with the kept card marked, and the time until the next pick. */
  const finish = (kept: number, text: string) => {
    phase = 'done';
    note.textContent = text;
    slots.forEach((s, i) => {
      s.el.classList.remove('down');
      s.el.classList.toggle('chosen', i === kept);
      s.el.classList.toggle('left', i !== kept);
    });
    const next = document.createElement('p');
    next.className = 'pick-next';
    const ok = button(t('pick.ok'), true, close);
    const treats = backend.unlimitedPacks ? null : treatRow(() => tick());
    footer.replaceChildren(next, ...(treats ? [treats.el] : []), ok);
    // Packs are free and unlimited in Dev mode, and so is this.
    if (backend.unlimitedPacks) footer.append(button(t('pick.again'), false, () => void start()));
    const tick = () => {
      // The wait ended while this was open: the next one is ready.
      if (pickWaiting(backend.state.pick)) {
        window.clearInterval(timer);
        next.textContent = t('pick.ready');
        if (!backend.unlimitedPacks) {
          const again = button(t('pick.again'), true, () => void start());
          footer.replaceChildren(next, again);
          again.focus({ preventScroll: true });
        }
        return;
      }
      next.textContent = t('pick.next', { time: formatCountdown(pickLeft(backend.state.pick!, Date.now())) });
      treats?.update();
    };
    window.clearInterval(timer);
    timer = window.setInterval(tick, 1000);
    tick();
    ok.focus({ preventScroll: true });
  };

  /** The item that brings the next one sooner: how many the player has, how many to give, and Give (none: the shop). */
  const treatRow = (changed: () => void) => {
    const item = PICK_ITEM;
    if (!item) return null;
    const row = document.createElement('div');
    row.className = 'pick-treats';
    const icon = document.createElement('img');
    icon.src = assetUrl(item.icon);
    icon.alt = '';
    const text = document.createElement('span');
    const name = document.createElement('strong');
    const about = document.createElement('small');
    about.textContent = t('pick.treatHours', { n: item.pickHours });
    text.append(name, about);
    let n = Infinity; // as many as help, until the player says otherwise
    let busy = false;
    const step = (label: string, aria: string, by: number) => {
      const b = button(label, false, () => {
        n += by;
        update();
      });
      b.classList.add('inv-step');
      b.setAttribute('aria-label', aria);
      return b;
    };
    const less = step('−', t('inventory.less'), -1);
    const more = step('+', t('inventory.more'), 1);
    const count = document.createElement('strong');
    count.className = 'inv-n';
    const give = button(t('pick.give'), false, async () => {
      busy = true;
      update();
      try {
        await backend.useItem(item.id, n);
        sfx.place();
        n = Infinity;
      } catch (e) {
        note.textContent = e instanceof Error ? e.message : String(e);
      }
      busy = false;
      if (open()) changed();
    });
    give.classList.add('small');
    const shop = button(t('shop.visit'), false, () => {
      close();
      navigate('/shop');
    });
    shop.classList.add('small');
    const controls = document.createElement('span');
    controls.className = 'pick-treats-use';
    controls.append(less, count, more, give);
    row.append(icon, text, controls, shop);
    const update = () => {
      const have = backend.state.items[item.id] ?? 0;
      const pick = backend.state.pick;
      const max = pick ? Math.min(have, usefulTreats(pick, item.pickHours, Date.now())) : 0;
      n = Math.max(1, Math.min(n, max));
      name.textContent = `${item.name} ×${have}`;
      count.textContent = String(n);
      less.disabled = busy || n <= 1;
      more.disabled = busy || n >= max;
      give.disabled = busy || max < 1;
      controls.hidden = have < 1;
      shop.hidden = have > 0 || !SHOP.some((o) => o.reward.items?.[item.id]);
    };
    return { el: row, update };
  };

  void start();
}

/** A pick is ready to be made (the dot on Home's button). */
export const pickWaiting = (pick: PickState | null): boolean => !!pick && pick.taken === null;
