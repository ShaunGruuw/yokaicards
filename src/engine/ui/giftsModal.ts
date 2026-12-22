import { sfx } from '../audio/sfx';
import type { Backend } from '../services/Backend';
import { addRewards, type Reward } from '../data/economy';
import { giftRewardText, giftsToClaim, type GiftItem } from '../services/gifts';
import { ICONS } from './icons';
import { openModal } from './modal';
import { openPendingGift } from './giftFlow';
import { showRewardCards } from './rewardCards';
import { t } from '../text';

/**
 * Gifts inbox: gifts from the dev (for everyone, or sent to this player), achievement rewards and
 * collection rewards. Each has a Claim button; Claim all takes everything.
 */
export function openGifts(backend: Backend) {
  const cleanups: (() => void)[] = [];
  const { body, close } = openModal(t('gifts.title'), { className: 'gifts-modal', onClose: () => cleanups.forEach((c) => c()) });
  const result = document.createElement('p');
  result.className = 'gifts-result';
  result.setAttribute('aria-live', 'polite');
  const list = document.createElement('div');
  list.className = 'gifts-list';
  const claimAll = document.createElement('button');
  claimAll.type = 'button';
  claimAll.className = 'btn primary gifts-claim-all';
  claimAll.textContent = t('gifts.claimAll');
  body.append(result, list, claimAll);

  let busy = false;
  const claim = async (g: GiftItem) => {
    if (g.kind === 'milestone') await backend.claimMilestone(g.id);
    else await backend.claimGift(g.id);
  };

  const run = async (gifts: GiftItem[]) => {
    if (busy || !gifts.length) return;
    sfx.unlock();
    busy = true;
    render();
    const got: Reward[] = [];
    try {
      for (const g of gifts) {
        await claim(g);
        got.push(g.reward);
      }
      sfx.cue('claim', () => sfx.place());
      result.textContent = t('gifts.claimed', { list: giftRewardText(addRewards(got)) });
      // The cards they got, shown before any pack opens.
      const cards: Record<string, number> = {};
      for (const g of gifts) for (const [id, n] of Object.entries(g.reward.cards ?? {})) cards[id] = (cards[id] ?? 0) + n;
      if (Object.keys(cards).length) await showRewardCards(cards);
      // A gift with packs: open them now.
      if (gifts.some((g) => g.reward.packs || Object.keys(g.reward.packsOf ?? {}).length)) {
        close();
        openPendingGift(backend.state);
        return;
      }
    } catch (e) {
      result.textContent = e instanceof Error ? e.message : String(e);
    }
    busy = false;
    render();
  };

  const render = () => {
    const ready = backend.status === 'ready';
    const gifts = ready ? giftsToClaim(backend.state) : [];
    list.replaceChildren(
      ...gifts.map((g) => {
        const row = document.createElement('div');
        row.className = 'gift-row';
        const icon = document.createElement('span');
        icon.className = 'gift-icon';
        icon.innerHTML = ICONS.gift;
        const text = document.createElement('div');
        text.className = 'gift-text';
        const from = document.createElement('span');
        from.className = 'gift-from';
        from.textContent = g.from;
        const title = document.createElement('strong');
        title.textContent = g.title;
        const what = document.createElement('span');
        what.className = 'gift-reward';
        what.textContent = giftRewardText(g.reward);
        text.append(from, title);
        if (g.message) {
          const msg = document.createElement('span');
          msg.className = 'gift-message';
          msg.textContent = g.message;
          text.append(msg);
        }
        text.append(what);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn small primary';
        btn.textContent = t('gifts.claim');
        btn.disabled = busy;
        btn.addEventListener('click', () => void run([g]));
        row.append(icon, text, btn);
        return row;
      }),
    );
    if (!gifts.length) {
      const empty = document.createElement('p');
      empty.className = 'modal-note gifts-empty';
      empty.textContent = ready ? t('gifts.none') : '…';
      list.append(empty);
    }
    claimAll.hidden = gifts.length < 2;
    claimAll.disabled = busy;
    claimAll.onclick = () => void run(gifts);
  };
  cleanups.push(backend.onChange(render));
  render();
}
