/**
 * Yokai Cards' emblems (GameDef.emblems, engine/services/emblems.ts): badges on the player page. Each one is
 * worked out from stats the save already keeps, so nothing new is stored. The pictures are ones the game
 * already has.
 *
 * The stats they count must be counted by something the server knows (a mission, XP or a repeat reward), or a
 * signed-in player's count stays 0: element wins and streaks are missions in economy.json for that reason.
 */
import type { EmblemDef } from '../../engine/services/emblems';
import challengeJson from './battle/challenges.json';
import elementsJson from './elements.json';
import packsJson from './packs.json';
import { local } from './text';

const ICON = 'assets/icons/';
const LEVELS = ['beginner', 'intermediate', 'advanced', 'expert'] as const;

/** Wins with a deck whose ki includes this element (counted at the end of a battle, tableScreen.ts). */
export const wonWithStat = (element: string) => `wonWith-${element}`;
/** Wins that bring a random battle streak at a level to `n` (and, for the longest, every `n` after). */
export const streakStat = (n: number, level: string) => `streak${n}-${level}`;
/** The streak lengths that count, shortest first. */
export const STREAKS = [3, 5, 10] as const;
/** Wins with an element for its emblem and mission. */
export const ELEMENT_WINS = 10;

const text = (id: string, title: string, description: string) => ({
  title: local(`emblems.${id}.title`, title),
  description: local(`emblems.${id}.description`, description),
});

/** The sets players can open: the ones with a pack. */
const openSets = [...new Set(packsJson.map((p) => p.setId))];

function emblems(): EmblemDef[] {
  const out: EmblemDef[] = [];
  // A set's challenges, all beaten: its shrine (Jōmon) or festival.
  for (const setId of openSets) {
    const ids = challengeJson.filter((c) => c.setId === setId).map((c) => `challenge-${c.id}`);
    if (!ids.length) continue;
    const set = local(`sets.${setId}`, setId === 'set1' ? 'Jōmon' : setId);
    out.push({ id: `challenges-${setId}`, ...text(`challenges-${setId}`, `${set} Champion`, `Beat all ${ids.length} ${set} challenges`), icon: `${ICON}ui/icon_skill_03shrine.png`, tier: 'gold', stats: ids, each: true });
    // A finished collection: the set's coin.
    out.push({ id: `collection-${setId}`, ...text(`collection-${setId}`, `${set} Collector`, `Collect every card in ${set}`), icon: `${ICON}coins/icon_coin_06JomonShell.png`, tier: 'gold', milestone: `${setId}-100` });
  }
  // Random battles at Expert.
  out.push({ id: 'expert', ...text('expert', 'Expert Slayer', 'Win a random battle at Expert'), icon: `${ICON}_ITEMS/Media_36_KusanagiNoTsurugi.png`, tier: 'silver', stats: ['randomWins-expert'] });
  out.push({ id: 'expert-10', ...text('expert-10', 'Expert Master', 'Win 10 random battles at Expert'), icon: `${ICON}_ITEMS/Media_36_KusanagiNoTsurugi.png`, tier: 'gold', stats: ['randomWins-expert'], target: 10 });
  // Win streaks in random battles, at any level.
  const tiers = ['bronze', 'silver', 'gold'] as const;
  STREAKS.forEach((n, i) => {
    out.push({ id: `streak-${n}`, ...text(`streak-${n}`, `${n} in a Row`, `Win ${n} random battles in a row at one level`), icon: `${ICON}ui/icon_skill_06festival.png`, tier: tiers[i], stats: LEVELS.map((l) => streakStat(n, l)) });
  });
  // Battles won.
  ([[25, 'bronze'], [100, 'silver'], [250, 'gold']] as const).forEach(([n, tier]) => {
    out.push({ id: `wins-${n}`, ...text(`wins-${n}`, `${n} Victories`, `Win ${n} battles`), icon: `${ICON}ui/icon_skill_02combat.png`, tier, stats: ['battlesWon'], target: n });
  });
  // Player levels.
  out.push({ id: 'level-10', ...text('level-10', 'Shrine Visitor', 'Reach player level 10'), icon: `${ICON}ui/icon_skill_03shrine.png`, tier: 'bronze', level: 10 });
  out.push({ id: 'level-25', ...text('level-25', 'Mirror Keeper', 'Reach player level 25'), icon: `${ICON}_ITEMS/Media_35.png`, tier: 'silver', level: 25 });
  // Each element: wins with a deck that makes its ki; then all of them.
  for (const e of elementsJson) {
    const name = local(`elements.${e.id}`, e.name);
    out.push({ id: `element-${e.id}`, ...text(`element-${e.id}`, `${name} Adept`, `Win ${ELEMENT_WINS} battles with ${name} in your deck's ki`), icon: e.icon, tier: 'bronze', stats: [wonWithStat(e.id)], target: ELEMENT_WINS });
  }
  out.push({ id: 'elements-all', ...text('elements-all', 'Master of Elements', `Earn every element's emblem`), icon: `${ICON}elements/big/icon_elem_physical.png`, tier: 'gold', stats: elementsJson.map((e) => wonWithStat(e.id)), target: ELEMENT_WINS, each: true });
  return out;
}

export const EMBLEMS: EmblemDef[] = emblems();
