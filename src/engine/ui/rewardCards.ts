import { getCard } from '../data/catalog';
import { getCardThumb } from '../cards/faceRenderer';
import { t } from '../text';
import { openModal } from './modal';

/** Shows the cards a gift gave ({ cardId: copies }); resolves when the player closes it. */
export function showRewardCards(cards: Record<string, number>): Promise<void> {
  return new Promise((resolve) => {
    const { body, close } = openModal(t('gifts.newCards'), { className: 'reward-cards', onClose: resolve });
    const list = document.createElement('div');
    list.className = 'reward-cards-list';
    for (const [id, n] of Object.entries(cards)) {
      const card = getCard(id);
      const img = document.createElement('img');
      img.alt = card.name;
      void getCardThumb(card).then((url) => (img.src = url)).catch(() => undefined);
      const name = document.createElement('figcaption');
      name.textContent = n > 1 ? t('gifts.cards', { n, card: card.name }) : card.name;
      const fig = document.createElement('figure');
      fig.append(img, name);
      list.append(fig);
    }
    const ok = document.createElement('button');
    ok.type = 'button';
    ok.className = 'btn primary';
    ok.textContent = t('gifts.ok');
    ok.addEventListener('click', close);
    body.append(list, ok);
  });
}
