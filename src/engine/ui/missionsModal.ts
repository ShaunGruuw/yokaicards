import { sfx } from '../audio/sfx';
import { formatCountdown, type Backend } from '../services/Backend';
import { dayOf, untilNextDay } from '../services/daily';
import { giftRewardText, missions, type Mission } from '../services/gifts';
import { ICONS } from './icons';
import { openModal } from './modal';
import { openPendingGift } from './giftFlow';
import { t } from '../text';
import { navigate } from '../router';

/**
 * Missions: the daily ones first, with the time until they start over, then beginner missions (they
 * walk a new player through packs, decks and battles), then the long-term ones. Each shows its progress and a Claim button once done; claimed ones stay
 * listed, ticked, at the bottom of their group.
 */
export function openMissions(backend: Backend) {
  const cleanups: (() => void)[] = [];
  const { body, close } = openModal(t('missions.title'), { className: 'gifts-modal missions-modal', onClose: () => cleanups.forEach((c) => c()) });
  const result = document.createElement('p');
  result.className = 'gifts-result';
  result.setAttribute('aria-live', 'polite');
  const list = document.createElement('div');
  list.className = 'gifts-list';
  body.append(result, list);

  let busy = false;
  const claim = async (m: Mission) => {
    if (busy) return;
    sfx.unlock();
    busy = true;
    render();
    try {
      await backend.claimGift(m.id);
      sfx.cue('claim', () => sfx.place());
      result.textContent = t('gifts.claimed', { list: giftRewardText(m.def.reward) });
      // Packs: open them now.
      if (m.def.reward.packs || Object.keys(m.def.reward.packsOf ?? {}).length) {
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

  const row = (m: Mission) => {
    const el = document.createElement('div');
    el.className = `gift-row mission-row${m.claimed ? ' claimed' : m.done ? ' done' : ''}`;
    const icon = document.createElement('span');
    icon.className = 'gift-icon';
    icon.innerHTML = m.claimed ? ICONS.check : ICONS.missions;
    const text = document.createElement('div');
    text.className = 'gift-text';
    const title = document.createElement('strong');
    title.textContent = m.def.title;
    const msg = document.createElement('span');
    msg.className = 'gift-message';
    msg.textContent = m.def.description;
    const bar = document.createElement('span');
    bar.className = 'mission-bar';
    bar.style.setProperty('--p', String(m.progress / m.def.target));
    bar.dataset.n = `${m.progress} / ${m.def.target}`;
    const what = document.createElement('span');
    what.className = 'gift-reward';
    what.textContent = giftRewardText(m.def.reward);
    text.append(title, msg, bar, what);
    el.append(icon, text);
    if (m.done && !m.claimed) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn small primary';
      btn.textContent = t('gifts.claim');
      btn.disabled = busy;
      btn.addEventListener('click', () => void claim(m));
      el.append(btn);
    } else if (!m.done && m.def.go) {
      const go = m.def.go;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn small';
      btn.textContent = t('missions.go');
      btn.addEventListener('click', () => {
        close();
        navigate(go);
      });
      el.append(btn);
    }
    return el;
  };

  const group = (name: string, ms: Mission[]) => {
    if (!ms.length) return [];
    const h = document.createElement('h3');
    h.className = 'missions-group';
    h.textContent = `${name} (${ms.filter((m) => m.claimed).length} / ${ms.length})`;
    // Ready to claim first, then in progress, then claimed.
    const rank = (m: Mission) => (m.done && !m.claimed ? 0 : m.claimed ? 2 : 1);
    return [h, ...[...ms].sort((a, b) => rank(a) - rank(b)).map(row)];
  };

  // Daily missions: the countdown ticks, and a new day starts them over while the window is open.
  const countdown = document.createElement('span');
  countdown.className = 'missions-reset';
  let day = '';
  const tick = () => {
    const now = Date.now();
    if (day && dayOf(now) !== day) return render();
    countdown.textContent = t('missions.newIn', { time: formatCountdown(untilNextDay(now)) });
  };

  const render = () => {
    if (backend.status !== 'ready') {
      list.replaceChildren(Object.assign(document.createElement('p'), { className: 'modal-note', textContent: '…' }));
      return;
    }
    const all = missions(backend.state);
    const daily = group(t('missions.daily'), all.filter((m) => m.daily));
    day = dayOf(Date.now());
    if (daily.length) {
      daily[0].append(countdown);
      tick();
    }
    const beginner = all.filter((m) => m.def.beginner);
    const rest = all.filter((m) => !m.daily && !m.def.beginner);
    // Once every beginner mission is claimed, they go to the bottom.
    const beginnerDone = beginner.every((m) => m.claimed);
    const groups = [group(t('missions.beginner'), beginner), group(t('missions.more'), rest)];
    if (beginnerDone) groups.reverse();
    list.replaceChildren(...daily, ...groups.flat());
  };
  cleanups.push(backend.onChange(render));
  const timer = window.setInterval(tick, 1000);
  cleanups.push(() => window.clearInterval(timer));
  render();
}
