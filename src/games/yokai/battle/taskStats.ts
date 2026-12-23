/**
 * Challenge tasks: extra goals on each challenge, each done once, for 3 Zeni. Only the names here,
 * so index.ts can add their missions without loading the challenges; what each asks is in setup.ts
 * (challengeTasks). The server makes the same missions itself: keep TASK_IDS in step with TASKS in
 * docs/yokai/current code/cloudscript.js, and TASK_REWARD with scripts/playfab-build.mjs.
 */
import type { AchievementDef, Reward } from '../../../engine/data/economy';

/**
 * weak: win with only yokai of an element the NPC deck is strong against.
 * noRealm: win with no Realm in your deck.
 * setCards: win with enough cards of the challenge's own set in your deck.
 * clean: win before the NPC scores a point.
 */
export const TASK_IDS = ['weak', 'noRealm', 'setCards', 'clean'] as const;
export type TaskId = (typeof TASK_IDS)[number];

/** What each task pays, the first time it's done. */
export const TASK_REWARD: Reward = { ZE: 3 };

/** The stat a task counts (once): "chTask-<challenge id>-<task>". */
export const taskStat = (challengeId: string, task: TaskId) => `chTask-${challengeId}-${task}`;

/** The hidden mission that pays a task's reward: "cht-<challenge id>-<task>". */
export const taskMission = (challengeId: string, task: TaskId) => `cht-${challengeId}-${task}`;

/** Every task's mission, for the challenges behind these stats ("challenge-<id>", the first-win missions' kinds). */
export function taskMissions(challengeStats: string[]): AchievementDef[] {
  const ids = challengeStats.filter((s) => s.startsWith('challenge-')).map((s) => s.slice('challenge-'.length));
  return ids.flatMap((id) =>
    TASK_IDS.map((task) => ({ id: taskMission(id, task), hidden: true, title: 'Challenge task', description: `${id}: ${task}`, kind: taskStat(id, task), target: 1, reward: TASK_REWARD })),
  );
}
