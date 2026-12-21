import { getCardThumb } from '../cards/faceRenderer';
import { CARDS, PACKS } from '../data/catalog';
import { HISTORY_SIZE } from '../data/economy';
import { RARITIES } from '../data/rarities';
import type { Backend } from '../services/Backend';
import { openModal } from './modal';
import { lang, t } from '../text';

const cardById = new Map(CARDS.map((c) => [c.id, c]));
const packName = (id: string) => PACKS.find((p) => p.id === id)?.name ?? id;

function ago(at: number): string {
  const s = Math.max(0, (Date.now() - at) / 1000);
  if (s < 60) return t('time.justNow');
  if (s < 3600) return t('time.minAgo', { n: Math.floor(s / 60) });
  if (s < 86400) return t('time.hAgo', { n: Math.floor(s / 3600) });
  return new Date(at).toLocaleDateString(lang());
}

/** The last HISTORY_SIZE cards pulled, newest first. */
export function openHistory(backend: Backend) {
  const { body } = openModal(t('history.title'), { className: 'history-modal' });
  const list = backend.state.history;

  const note = document.createElement('p');
  note.className = 'modal-note';
  note.textContent = list.length
    ? t('history.last', { n: Math.min(list.length, HISTORY_SIZE) })
    : t('history.empty');
  body.append(note);

  const ul = document.createElement('ul');
  ul.className = 'history-list';
  for (const h of list) {
    const card = cardById.get(h.c);
    if (!card) continue;
    const li = document.createElement('li');
    li.style.setProperty('--tier', RARITIES[card.rarity].color);
    const img = document.createElement('img');
    img.alt = '';
    void getCardThumb(card).then((url) => (img.src = url)).catch(() => {});
    const text = document.createElement('div');
    text.className = 'history-text';
    const name = document.createElement('strong');
    name.textContent = card.name;
    const meta = document.createElement('span');
    meta.textContent = `${RARITIES[card.rarity].label} · ${packName(h.p)} · ${ago(h.t)}`;
    text.append(name, meta);
    li.append(img, text);
    if (h.n) {
      const tag = document.createElement('span');
      tag.className = 'recap-new history-new';
      tag.textContent = t('common.new');
      li.append(tag);
    }
    ul.append(li);
  }
  body.append(ul);
}
