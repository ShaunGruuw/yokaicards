import { game } from '@game';
import { sfx } from '../audio/sfx';
import { milestoneSets, setProgress, type Backend } from '../services/Backend';
import { giftRewardText } from '../services/gifts';
import { t } from '../text';

const SET_NAMES: Record<string, string> = game.setNames;

/**
 * Collection progress per set: a bar with the reward milestones on it (25/50/75/100%), and a
 * Claim button for each reward the player has reached. Updates itself from the backend.
 */
export function progressPanel(backend: Backend): { el: HTMLElement; dispose(): void } {
  const el = document.createElement('div');
  el.className = 'progress-panel';
  let busy = false;
  let message = '';

  const render = () => {
    el.replaceChildren();
    for (const setId of milestoneSets()) {
      const p = setProgress(backend.state, setId);
      const percent = p.total ? (p.have / p.total) * 100 : 0;
      const row = document.createElement('div');
      row.className = 'progress-row';

      const label = document.createElement('div');
      label.className = 'progress-label';
      label.textContent = t('progress.label', { set: SET_NAMES[setId] ?? setId, have: p.have, total: p.total, pct: Math.floor(percent) });

      const bar = document.createElement('div');
      bar.className = 'progress-bar';
      bar.setAttribute('role', 'progressbar');
      bar.setAttribute('aria-valuenow', String(Math.floor(percent)));
      bar.setAttribute('aria-valuemin', '0');
      bar.setAttribute('aria-valuemax', '100');
      const fill = document.createElement('span');
      fill.className = 'progress-fill';
      fill.style.width = `${percent}%`;
      bar.append(fill);
      for (const m of p.milestones) {
        const mark = document.createElement('span');
        mark.className = `progress-mark${m.claimed ? ' claimed' : m.reached ? ' ready' : ''}`;
        mark.style.left = `${m.def.percent}%`;
        mark.title = `${m.def.percent}%: ${giftRewardText(m.def.reward)}${m.claimed ? t('progress.claimed') : ''}`;
        bar.append(mark);
      }

      const actions = document.createElement('div');
      actions.className = 'progress-actions';
      const ready = p.milestones.filter((m) => m.reached && !m.claimed);
      for (const m of ready) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn small primary claim-btn';
        b.textContent = t('progress.claim', { pct: m.def.percent, reward: giftRewardText(m.def.reward) });
        b.disabled = busy || backend.status !== 'ready';
        b.addEventListener('click', async () => {
          busy = true;
          message = '';
          render();
          try {
            await backend.claimMilestone(m.def.id);
            sfx.chime();
            message = t('progress.claimedMsg', { reward: giftRewardText(m.def.reward) });
          } catch (e) {
            message = e instanceof Error ? e.message : String(e);
          }
          busy = false;
          render();
        });
        actions.append(b);
      }
      const next = p.milestones.find((m) => !m.reached);
      if (!ready.length && next) {
        const hint = document.createElement('span');
        hint.className = 'progress-next';
        hint.textContent = t('progress.next', { pct: next.def.percent, n: next.required - p.have, reward: giftRewardText(next.def.reward) });
        actions.append(hint);
      }
      if (message) {
        const msg = document.createElement('span');
        msg.className = 'progress-next';
        msg.textContent = message;
        actions.append(msg);
      }

      row.append(label, bar, actions);
      el.append(row);
    }
  };

  const off = backend.onChange(render);
  render();
  return { el, dispose: off };
}
