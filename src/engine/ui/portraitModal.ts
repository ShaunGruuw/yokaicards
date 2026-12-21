import { game } from '@game';
import { sfx } from '../audio/sfx';
import { getCard } from '../data/catalog';
import type { Portrait, ProfileStore } from '../services/profile';
import { t } from '../text';
import { setPicture } from './levelRing';
import { openModal } from './modal';

/** Choose a profile picture: the game's own, or the portrait of any card the player owns. */
export function openPortraits(profile: ProfileStore) {
  const { body, close } = openModal(t('player.picture'), { className: 'portrait-modal' });
  const note = document.createElement('p');
  note.className = 'portrait-note';
  note.setAttribute('aria-live', 'polite');
  const unlocked = profile.unlocked;
  const total = game.portraits?.length ?? 0;
  note.textContent = t(unlocked.length < total ? 'player.picturesMore' : 'player.picturesAll', { have: unlocked.length, total });

  const grid = document.createElement('div');
  grid.className = 'portrait-grid';
  const now = profile.portrait?.card ?? null;
  const option = (portrait: Portrait | null) => {
    const name = portrait ? getCard(portrait.card).name : t('player.pictureDefault');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'portrait-option';
    b.setAttribute('aria-pressed', String((portrait?.card ?? null) === now));
    const img = document.createElement('img');
    img.alt = '';
    setPicture(img, portrait);
    const label = document.createElement('span');
    label.textContent = name;
    b.append(img, label);
    b.addEventListener('click', async () => {
      sfx.unlock();
      const all = [...grid.querySelectorAll('button')];
      all.forEach((o) => (o.disabled = true));
      try {
        await profile.choose(portrait?.card ?? null);
        close();
      } catch {
        note.textContent = t('player.pictureFailed');
        all.forEach((o) => (o.disabled = false));
      }
    });
    return b;
  };
  grid.append(option(null), ...unlocked.map(option));
  body.append(note, grid);
}
