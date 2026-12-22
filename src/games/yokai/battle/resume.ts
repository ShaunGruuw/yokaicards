/**
 * "Continue your battle?": shown at launch, and on the Battle tab, when a battle was left unfinished
 * (saved.ts). Closing it decides nothing: the battle stays at the top of the Battle tab.
 */
import { navigate } from '../../../engine/router';
import type { Backend } from '../../../engine/services/Backend';
import { askYesNo, openModal } from '../../../engine/ui/modal';
import { html, t } from '../text';
import { levelName, RANDOM_LEVELS } from './randomBattle';
import { clearBattle, savedBattle, type SavedBattle } from './saved';
import { challengeName, CHALLENGES } from './setup';

/** What it is, in the player's language now: "Random battle · Expert". */
export function savedLabel(saved: SavedBattle): string {
  if (saved.tut !== null) return t('tutorial.title');
  const challenge = CHALLENGES.find((c) => c.id === saved.challenge);
  if (challenge) return `${t('challenge.title')} · ${challengeName(challenge)}`;
  const level = RANDOM_LEVELS.find((l) => l === saved.level);
  return level ? `${t('battle.randomBattle')} · ${levelName(level)}` : t('battle.randomBattle');
}

/** Where the battle had got to: "Turn 5 · You 1 – 2 NPC". */
export const savedProgress = ({ state: s }: SavedBattle) =>
  s.turn ? t('resume.progress', { turn: s.turn, me: s.players[0].points, npc: s.players[1].points }) : t('resume.setup');

export function askResume(backend: Backend, then: { resume: () => void; giveUp?: () => void }) {
  const saved = savedBattle(backend);
  if (!saved) return;
  // Leaving the screen under it closes it too.
  const modal = openModal(t('resume.title'), { className: 'resume-battle', onClose: () => window.removeEventListener('hashchange', close) });
  function close() {
    modal.close();
  }
  window.addEventListener('hashchange', close);
  modal.body.innerHTML = `
    <p><b></b><br><span></span></p>
    <button type="button" class="btn primary" data-resume>${html('resume.continue')}</button>
    <button type="button" class="btn small" data-giveup>${html('battle.giveUp')}</button>`;
  modal.body.querySelector('b')!.textContent = savedLabel(saved);
  modal.body.querySelector('span')!.textContent = savedProgress(saved);
  const go = modal.body.querySelector<HTMLButtonElement>('[data-resume]')!;
  go.addEventListener('click', () => {
    close();
    then.resume();
  });
  modal.body.querySelector('[data-giveup]')!.addEventListener('click', async () => {
    if (!(await askYesNo(t('battle.giveUp'), t('battle.confirmGiveUp'), { yes: t('battle.giveUp'), no: t('battle.cancel') }))) return;
    clearBattle(backend);
    close();
    then.giveUp?.();
  });
  go.focus({ preventScroll: true });
}

/** At launch: the Battle tab asks for itself, and nothing interrupts a pack being opened. */
export function askAtLaunch(backend: Backend) {
  if (/^#\/(battle|open)\b/.test(location.hash)) return;
  askResume(backend, { resume: () => navigate('/battle?continue=1') });
}
