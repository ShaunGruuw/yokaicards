import { game } from '@game';
import { sfx } from '../audio/sfx';
import { groupMilestones, milestoneSets, setProgress, type Backend } from '../services/Backend';
import { assetUrl } from '../cards/faceRenderer';
import { milestoneTitle } from '../services/gifts';
import { giftRewardText } from '../services/gifts';
import { t } from '../text';

const SET_NAMES: Record<string, string> = game.setNames;

/**
 * Collection progress per set: a bar with the reward milestones on it (25/50/75/100%), a Claim button for each
 * reward reached (they normally claim themselves: ui/celebrate.ts), and the set's group goals (every Fire card…)
 * with how far the player is. Updates itself from the backend.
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
      const goals = groupMilestones(backend.state, setId);
      if (goals.length) row.append(goalList(goals));
      el.append(row);
    }
  };

  const off = backend.onChange(render);
  render();
  return { el, dispose: off };
}

/** A set's group goals: picture, name, have / total (or Done), and the reward. */
function goalList(goals: ReturnType<typeof groupMilestones>): HTMLElement {
  const box = document.createElement('details');
  box.className = 'progress-goals';
  const done = goals.filter((g) => g.claimed || g.reached).length;
  const head = document.createElement('summary');
  head.textContent = `${t('progress.goals')} · ${done} / ${goals.length}`;
  const list = document.createElement('ul');
  for (const g of goals) {
    const li = document.createElement('li');
    const finished = g.claimed || g.reached;
    li.className = `progress-goal${finished ? ' done' : ''}`;
    li.title = giftRewardText(g.def.reward);
    if (g.def.icon) {
      const img = document.createElement('img');
      img.src = assetUrl(g.def.icon);
      img.alt = '';
      li.append(img);
    }
    const name = document.createElement('span');
    name.className = 'progress-goal-name';
    name.textContent = milestoneTitle(g.def);
    const bar = document.createElement('span');
    bar.className = 'progress-goal-bar';
    bar.style.setProperty('--p', String(g.total ? g.have / g.total : 0));
    const n = document.createElement('small');
    n.textContent = finished ? t('progress.goalDone') : `${g.have} / ${g.total}`;
    const reward = document.createElement('small');
    reward.className = 'progress-goal-reward';
    reward.textContent = giftRewardText(g.def.reward);
    li.append(name, n, bar, reward);
    list.append(li);
  }
  box.append(head, list);
  return box;
}
