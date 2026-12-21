import type { Action, BattleState, Side } from '../../../engine/battle/types';
import type { PlayerSetup } from '../../../engine/battle/rules';
import type { Backend } from '../../../engine/services/Backend';
import { storageKey } from '../../../engine/services/storage';

/**
 * The tutorial fight: a scripted battle against an easy NPC. Both decks are stacked (drawn in the
 * order below) and the NPC goes first, so the coach's steps always line up: set up, attach ki,
 * attack into a weakness, play a Clear card, power up the Bench, knock out. After that the coach
 * keeps giving tips (the "guide" step: what to do next, every turn) until the battle is won.
 * Finishing it counts the "tutorialDone" mission stat.
 */

const ME: Side = 0;

/** The player's deck, in draw order: the opening hand, then a card a turn. */
const PLAYER_DECK = [
  // Opening hand
  'gashadokuro', 'bakeneko', 'clear-fire-rising-flame', 'warm-broth', 'travel-sack',
  // Turns 2, 4, 6, 8, 10…
  'oni-festival-spirit', 'bakecyochin', 'kitsune', 'clear-fire-festival-blaze', 'oni', 'clear-fire-flame-dash',
  'gozu', 'festival-lantern', 'oni', 'gashadokuro', 'bakeneko', 'warm-broth', 'travel-sack', 'kitsune', 'gozu',
];

/**
 * The NPC's: Tanuki (weak to Fire) alone at first, then a yokai every other turn. It only ever
 * plays Warm Broth (TUTORIAL_NPC); the other Items and Supplies just fill the deck.
 */
const NPC_DECK = [
  'tanuki', 'warm-broth', 'truth-mirror', 'fortune-egg', 'truth-mirror',
  // Turns 1, 3, 5, 7, 9…
  'fortune-egg', 'tofu-kozo', 'jubokko', 'tanuki', 'tofu-kozo', 'warm-broth', 'jubokko',
  'yokai-bait', 'yokai-bait', 'travel-sack', 'travel-sack', 'kusanagi', 'kusanagi', 'light-yukata', 'light-yukata',
];

/** The tutorial NPC plays no Item or Supply but Warm Broth. */
export const TUTORIAL_NPC = { plays: (id: string) => id === 'warm-broth' };

export const TUTORIAL_SEED = 20261210;

export function tutorialPlayers(names: [string, string]): [PlayerSetup, PlayerSetup] {
  return [
    { name: names[0], deck: [...PLAYER_DECK], kiTypes: ['Fire'] },
    { name: names[1], deck: [...NPC_DECK], kiTypes: ['Wood'] },
  ];
}

/** Something the player is trying to do: an action, or placing a card during setup. */
export type Attempt = { act: Action } | { stage: 'active' | 'bench'; card: string };

/** What the screen needs to know about setup, which isn't in the battle state yet. */
export interface Staged {
  active: string | null;
  bench: string[];
}

export interface TutorialStep {
  /** i18n key under "tutorial". */
  say: string;
  /** The hand card to glow (the only one). */
  hand?: string;
  /** Glow your Active. */
  active?: boolean;
  /** A spot to point at: "active", "bench", "ki", "end". */
  point?: 'active' | 'bench' | 'ki' | 'end';
  /** Ki goes here: a ghost ki shows the drag from the ki pool. */
  kiTo?: 'active' | 'bakeneko';
  /** What's allowed now; missing = nothing (watch the NPC). */
  allow?: (a: Attempt, s: BattleState) => boolean;
  /** Done: move on to the next step. */
  done: (s: BattleState, staged: Staged) => boolean;
  /** The last step: anything goes, and the coach gives tips for whatever's next. */
  free?: boolean;
}

const myTurn = (s: BattleState, turn: number) => s.phase === 'play' && s.current === ME && s.turn >= turn;
const activeUid = (s: BattleState) => s.players[ME].active?.uid ?? -1;
const benchUid = (s: BattleState, card: string) => s.players[ME].bench.find((ip) => ip.card === card)?.uid ?? -1;

export const STEPS: TutorialStep[] = [
  {
    say: 'active',
    hand: 'gashadokuro',
    point: 'active',
    allow: (a) => 'stage' in a && a.stage === 'active' && a.card === 'gashadokuro',
    done: (s, st) => s.phase !== 'setup' || st.active === 'gashadokuro',
  },
  {
    say: 'bench',
    hand: 'bakeneko',
    point: 'bench',
    allow: (a) => 'stage' in a && a.stage === 'bench' && a.card === 'bakeneko',
    done: (s, st) => s.phase !== 'setup' || st.bench.includes('bakeneko'),
  },
  {
    say: 'ready',
    point: 'end',
    allow: (a) => 'act' in a && a.act.t === 'setup',
    done: (s) => s.phase !== 'setup' || s.players[ME].ready,
  },
  { say: 'npcFirst', done: (s) => myTurn(s, 2) },
  {
    say: 'ki',
    active: true,
    point: 'ki',
    kiTo: 'active',
    allow: (a, s) => 'act' in a && a.act.t === 'attachKi' && a.act.target === activeUid(s),
    done: (s) => s.turn > 2 || s.players[ME].ki === null,
  },
  {
    say: 'attack',
    active: true,
    allow: (a) => 'act' in a && a.act.t === 'attack',
    done: (s) => s.turn > 2 || s.phase === 'over',
  },
  { say: 'npcTurn', done: (s) => myTurn(s, 4) || s.phase === 'over' },
  {
    say: 'clear',
    hand: 'clear-fire-rising-flame',
    point: 'bench',
    allow: (a, s) => 'act' in a && a.act.t === 'playClear' && a.act.target === benchUid(s, 'bakeneko'),
    done: (s) => s.turn > 4 || s.phase === 'over' || s.players[ME].bench.some((ip) => ip.clears.length > 0),
  },
  {
    say: 'kiBench',
    point: 'ki',
    kiTo: 'bakeneko',
    allow: (a, s) => 'act' in a && a.act.t === 'attachKi' && a.act.target === benchUid(s, 'bakeneko'),
    done: (s) => s.turn > 4 || s.phase === 'over' || s.players[ME].ki === null,
  },
  {
    say: 'ko',
    active: true,
    allow: (a) => 'act' in a && a.act.t === 'attack',
    done: (s) => s.turn > 4 || s.phase === 'over',
  },
  { say: 'guide', free: true, done: () => false },
];

/** Every line the coach can say (keys under "tutorial"), each with a voice clip: the steps, then the tips. */
export const COACH_LINES = [...STEPS.map((s) => s.say), 'gKi', 'gBench', 'gClear', 'gRetreat', 'gAttack', 'gEnd', 'gPromote', 'gNpc'];

const DONE_KEY = storageKey('tutorialDone');

/** Has this player finished the tutorial (on this device, or counted in their save)? */
export function tutorialDone(backend: Backend): boolean {
  if ((backend.state.stats.tutorialDone ?? 0) > 0) return true;
  try {
    return localStorage.getItem(DONE_KEY) === '1';
  } catch {
    return false;
  }
}

export function markTutorialDone(backend: Backend) {
  try {
    localStorage.setItem(DONE_KEY, '1');
  } catch {
    /* storage unavailable */
  }
  if (!backend.state.stats.tutorialDone) void backend.addStat('tutorialDone');
}
