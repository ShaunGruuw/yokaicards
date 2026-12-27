import type { Condition } from '../../../engine/battle/types';

/**
 * The Status Die: a d12 with one condition on each face, the twelve that have a picture
 * (conditionArt.ts STATUS_ART; Confused is left off: a d12 has no room for 13). Face 1 first. Cards: Status Dice, Ward Dice.
 */
export const STATUS_DIE: Condition[] = ['poisoned', 'burned', 'asleep', 'paralyzed', 'frozen', 'bleeding', 'envenomed', 'afraid', 'slowed', 'drowsy', 'afflicted', 'frostburned'];
