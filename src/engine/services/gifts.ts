import { game } from '@game';
import { achievementProgress, ACHIEVEMENTS, type MilestoneDef, currentReward, DAILY_MISSIONS, formatAmount, levelCards, levelReward, packPoints, playerLevel, PLAYER_LEVELS, rewardCurrencies, type AchievementDef, type Reward } from '../data/economy';
import { getCard, getPack } from '../data/catalog';
import { getCurrency, ITEMS } from '../data/economy';
import { milestonesToClaim, rewardText, type MilestoneState, type PlayerState } from './Backend';
import { lang, t } from '../text';

/** A gift for every player (src/games/<game>/gifts.json; also title data "gifts" on the server). */
export interface DevGift {
  id: string;
  title: string;
  message?: string;
  reward: Reward;
  /** ISO dates: only claimable inside this window. */
  from?: string;
  until?: string;
}

/** A gift sent to one player (their inbox; written by scripts/playfab-gift.mjs). */
export interface MailGift {
  id: string;
  title: string;
  message?: string;
  reward: Reward;
  sentAt: number;
}

export const DEV_GIFTS: DevGift[] = game.gifts;

/**
 * Claim id for one of a level's cards. It names the card, so when a level's card changes, players
 * already past that level get the new one in Gifts (the server makes the same ids).
 */
export const levelCardClaim = (level: number, cardId: string) => `lvlc:${level}:${cardId}`;

/** One row in the Gifts inbox. */
export interface GiftItem {
  /** What claimGift takes: "dev:…", "mail:…", "ach:…", "lvl:…", "lvlc:<level>:<card>"; or a milestone id (claimed via claimMilestone). */
  id: string;
  kind: 'dev' | 'mail' | 'ach' | 'lvl' | 'milestone';
  /** "From the dev", "Achievement", "Collection reward". */
  from: string;
  title: string;
  message: string;
  reward: Reward;
  /** For sorting, newest first (ms). */
  at: number;
}

function live(g: DevGift, now: number) {
  return !(g.from && Date.parse(g.from) > now) && !(g.until && Date.parse(g.until) < now);
}

/** Every gift the player can claim right now, newest first. */
export function giftsToClaim(state: PlayerState, now = Date.now()): GiftItem[] {
  const claimed = new Set(state.giftsClaimed);
  const items: GiftItem[] = [];
  for (const g of DEV_GIFTS) {
    if (live(g, now) && !claimed.has(`dev:${g.id}`)) {
      items.push({ id: `dev:${g.id}`, kind: 'dev', from: t('gifts.devFrom'), title: g.title, message: g.message ?? '', reward: g.reward, at: g.from ? Date.parse(g.from) : 0 });
    }
  }
  for (const g of state.inbox) {
    if (!claimed.has(`mail:${g.id}`)) {
      items.push({ id: `mail:${g.id}`, kind: 'mail', from: t('gifts.devFrom'), title: g.title, message: g.message ?? '', reward: g.reward, at: g.sentAt });
    }
  }
  for (const m of milestonesToClaim(state)) {
    items.push({ id: m.def.id, kind: 'milestone', from: t('gifts.milestoneFrom'), title: milestoneTitle(m.def), message: milestoneWhy(m), reward: m.def.reward, at: 1 });
  }
  if (PLAYER_LEVELS) {
    // A level-up gift for every level reached.
    for (let n = 2; n <= playerLevel(state.stats).level; n++) {
      if (!claimed.has(`lvl:${n}`)) {
        items.push({ id: `lvl:${n}`, kind: 'lvl', from: t('player.levelUp'), title: t('player.reached', { n }), message: '', reward: levelReward(n), at: 2 });
        continue;
      }
      // Claimed before this level gave this card: it's still owed.
      for (const [card, count] of Object.entries(levelCards(n))) {
        const id = levelCardClaim(n, card);
        if (!claimed.has(id)) items.push({ id, kind: 'lvl', from: t('player.levelUp'), title: t('player.newReward', { n }), message: '', reward: { cards: { [card]: count } }, at: 2 });
      }
    }
  }
  return items.sort((a, b) => b.at - a.at);
}

/** A collection reward's name: its own, or "25% of the set collected". */
export function milestoneTitle(def: MilestoneDef): string {
  return def.title ?? t('gifts.milestoneTitle', { pct: def.percent });
}

/** Why it was earned: "You own all 26 cards." / "You own 77+ different cards." */
export function milestoneWhy(m: MilestoneState): string {
  return m.def.percent >= 100 ? t('gifts.milestoneAll', { n: m.total }) : t('gifts.milestoneMessage', { n: m.required });
}

/** A mission and how far the player is. */
export interface Mission {
  /** What claimGift takes: "ach:…", or "day:…" for a daily one. */
  id: string;
  /** Starts over every day. */
  daily: boolean;
  def: AchievementDef;
  progress: number;
  done: boolean;
  claimed: boolean;
}

/** Every mission: today's daily ones first, then the beginner ones, then the rest, in the order the game lists them. */
export function missions(state: PlayerState): Mission[] {
  const claimed = new Set(state.giftsClaimed);
  const all = ACHIEVEMENTS.filter((def) => !def.hidden).map((def) => {
    const progress = Math.min(def.target, achievementProgress(def, state));
    return { id: `ach:${def.id}`, daily: false, def, progress, done: progress >= def.target, claimed: claimed.has(`ach:${def.id}`) };
  });
  return [...dailyMissions(state), ...all.filter((m) => m.def.beginner), ...all.filter((m) => !m.def.beginner)];
}

/** The daily missions, as far as the player is today (none where the backend doesn't count them). */
function dailyMissions({ daily }: PlayerState): Mission[] {
  if (!daily) return [];
  return DAILY_MISSIONS.map((def) => {
    const progress = Math.min(def.target, daily.counts[def.kind] ?? 0);
    return { id: `day:${def.id}`, daily: true, def, progress, done: progress >= def.target, claimed: daily.claimed.includes(def.id) };
  });
}

/** Missions done and not yet claimed. */
export function missionsToClaim(state: PlayerState): Mission[] {
  return missions(state).filter((m) => m.done && !m.claimed);
}

/** "1 free pack + 6 Toki Lantern + 5 Jomon Shells". */
export function giftRewardText(reward: Reward): string {
  return giftRewardParts(reward).join(' + ') || t('gifts.surprise');
}

/** The same, one text for each kind of thing: ["1 free pack", "6 Toki Lantern"]. */
export function giftRewardParts(reward: Reward): string[] {
  const r = currentReward(reward);
  const parts: string[] = [];
  if (r.packs) parts.push(t('gifts.packsOfChoice', { n: r.packs }));
  for (const [packId, n] of Object.entries(r.packsOf ?? {})) {
    let name = packId;
    try {
      name = getPack(packId).name;
    } catch {
      /* unknown pack: show its id */
    }
    parts.push(t('gifts.packsOf', { n, pack: name }));
  }
  for (const [id, n] of Object.entries(r.cards ?? {})) {
    let name = id;
    try {
      name = getCard(id).name;
    } catch {
      /* unknown card: show its id */
    }
    parts.push(n > 1 ? t('gifts.cards', { n, card: name }) : name);
  }
  for (const [id, n] of Object.entries(r.items ?? {})) {
    const name = ITEMS.find((i) => i.id === id)?.name ?? id;
    parts.push(`${n.toLocaleString(lang())} ${name}`);
  }
  for (const [code, n] of rewardCurrencies(r)) parts.push(rewardText({ [code]: n }));
  for (const [key, n] of Object.entries(r.pts ?? {})) parts.push(pointsRewardText(key, n));
  return parts;
}

/** "5 Jomon Shells", or "5 Fire Booster pts" for a pack with its own. `key`: a points currency's code or a pack id. */
function pointsRewardText(key: string, n: number): string {
  let name = key;
  try {
    const pack = getPack(key);
    const points = packPoints(pack);
    if (points) return formatAmount(points.code, n);
    name = pack.name;
  } catch {
    try {
      return formatAmount(key, n);
    } catch {
      /* neither: show the id */
    }
  }
  return t('gifts.pts', { n, pack: name });
}

export { getCurrency };
