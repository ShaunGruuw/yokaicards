import { haptic, sfx } from '../audio/sfx';
import { assetUrl } from '../cards/faceRenderer';
import { addRewards, type Reward } from '../data/economy';
import { milestonesToClaim, pendingGiftPack, type Backend, type MilestoneState } from '../services/Backend';
import { EMBLEMS, hasEmblem, type EmblemDef } from '../services/emblems';
import { giftRewardText, milestoneTitle, milestoneWhy } from '../services/gifts';
import { storageKey } from '../services/storage';
import { t } from '../text';
import { openPendingGift } from './giftFlow';
import { openModal } from './modal';

/**
 * Rewards that come by themselves: a collection reward is claimed as soon as its cards are in the collection, and a
 * window celebrates it (what it gives, and why); a new emblem is announced in the same window. Waits while
 * something has the player's attention: a pack being opened, another window, or a screen that holds them
 * (holdCelebrations, e.g. a battle on the mat).
 */

/** Screens that never get the window: it comes once the player has left them. */
const QUIET_SCREENS = ['open'];
/** After a change or a new screen, wait this long (new cards drop into the gallery first). */
const SETTLE_MS = 1200;
const SEEN_KEY = storageKey('emblemsSeen');

const holds = new Set<string>();

/** While `on`, no celebration window opens (e.g. during a battle); one that's waiting comes when the last hold ends. */
export function holdCelebrations(who: string, on: boolean) {
  if (on) holds.add(who);
  else if (holds.delete(who)) wake?.();
}

let wake: (() => void) | null = null;

function seenEmblems(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]'));
  } catch {
    return new Set();
  }
}
function markSeen(ids: string[]) {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...new Set([...seenEmblems(), ...ids])]));
  } catch {
    /* storage unavailable: it may be announced again */
  }
}

interface Entry {
  icon: string | null;
  kind: string;
  title: string;
  why: string;
  reward: Reward | null;
  tier?: EmblemDef['tier'];
}

export function startCelebrations(backend: Backend) {
  let timer = 0;
  let busy = false;
  /** Claims that failed this session (e.g. a server that doesn't know the reward yet): not tried again until reload. */
  const failed = new Set<string>();

  const quiet = () =>
    holds.size > 0 || QUIET_SCREENS.includes(document.body.dataset.screen ?? '') || !!document.querySelector('.modal-layer') || backend.status !== 'ready';

  const check = async () => {
    if (busy) return;
    if (quiet()) return schedule();
    const claims = milestonesToClaim(backend.state).filter((m) => !failed.has(m.def.id));
    const seen = seenEmblems();
    const emblems = EMBLEMS.filter((e) => !seen.has(e.id) && hasEmblem(e, backend.state));
    if (!claims.length && !emblems.length) return;
    busy = true;
    const got: MilestoneState[] = [];
    for (const m of claims) {
      try {
        await backend.claimMilestone(m.def.id);
        got.push(m);
      } catch (e) {
        failed.add(m.def.id);
        console.warn('[celebrate] claim failed', m.def.id, e);
      }
    }
    // Claiming can earn an emblem (a finished collection).
    const more = EMBLEMS.filter((e) => !seen.has(e.id) && !emblems.includes(e) && hasEmblem(e, backend.state));
    const allEmblems = [...emblems, ...more];
    markSeen(allEmblems.map((e) => e.id));
    const entries: Entry[] = [
      ...got.map((m) => ({ icon: m.def.icon ?? null, kind: t('celebrate.collection'), title: milestoneTitle(m.def), why: milestoneWhy(m), reward: m.def.reward })),
      ...allEmblems.map((e) => ({ icon: e.icon, kind: t('celebrate.emblem'), title: e.title, why: e.description, reward: null, tier: e.tier })),
    ];
    if (entries.length) await show(entries, backend);
    busy = false;
    schedule();
  };

  const schedule = () => {
    clearTimeout(timer);
    timer = window.setTimeout(() => void check(), SETTLE_MS);
  };
  wake = schedule;
  backend.onChange(schedule);
  window.addEventListener('hashchange', schedule);
  schedule();
}

/** The window: each reward or emblem with its picture, why it came, and what it gave. Resolves when closed. */
function show(entries: Entry[], backend: Backend): Promise<void> {
  return new Promise((resolve) => {
    const rewards = entries.filter((e) => e.reward).map((e) => e.reward!);
    const title = entries.every((e) => !e.reward) ? t('celebrate.titleEmblem', { n: entries.length }) : t('celebrate.title', { n: entries.length });
    const modal = openModal(title, { className: 'celebrate-modal', onClose: () => resolve() });
    const list = document.createElement('ul');
    list.className = 'celebrate-list';
    for (const e of entries) {
      const li = document.createElement('li');
      li.className = `celebrate-item${e.tier ? ` tier-${e.tier}` : ''}${e.reward ? '' : ' is-emblem'}`;
      const pic = document.createElement('span');
      pic.className = 'celebrate-pic';
      if (e.icon) {
        const img = document.createElement('img');
        img.src = assetUrl(e.icon);
        img.alt = '';
        pic.append(img);
      } else pic.textContent = '★';
      const text = document.createElement('div');
      text.className = 'celebrate-text';
      const kind = document.createElement('small');
      kind.textContent = e.kind;
      const name = document.createElement('b');
      name.textContent = e.title;
      const why = document.createElement('span');
      why.className = 'celebrate-why';
      why.textContent = e.why;
      text.append(kind, name, why);
      if (e.reward) {
        const got = document.createElement('span');
        got.className = 'celebrate-reward';
        got.textContent = t('celebrate.reward', { reward: giftRewardText(e.reward) });
        text.append(got);
      }
      li.append(pic, text);
      list.append(li);
    }
    const sum = document.createElement('p');
    sum.className = 'celebrate-sum';
    sum.textContent = rewards.length > 1 ? t('celebrate.total', { reward: giftRewardText(addRewards(rewards)) }) : '';
    sum.hidden = rewards.length < 2;
    const go = document.createElement('button');
    go.type = 'button';
    go.className = 'btn primary celebrate-go';
    // A pack in the reward: open it from here (it also waits in the gift bar).
    const pack = !!pendingGiftPack(backend.state) && rewards.some((r) => r.packs || Object.keys(r.packsOf ?? {}).length);
    go.textContent = pack ? t('celebrate.openPack') : t('celebrate.ok');
    go.addEventListener('click', () => {
      modal.close();
      if (pack) openPendingGift(backend.state);
    });
    modal.body.append(list, sum, go);
    sfx.chime();
    haptic([20, 40, 20]);
    go.focus({ preventScroll: true });
  });
}
