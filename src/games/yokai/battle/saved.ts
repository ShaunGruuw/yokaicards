/**
 * The battle being played, kept on this device after every move, so a player who closes the game (or
 * whose phone closes it for them) can carry on from the same place. The dice to come are part of the
 * battle state, so coming back never rolls again. One battle per player: each account, guests and Dev
 * mode have their own. It's gone once the result shows, or the player gives it up.
 *
 * Light on purpose: at launch it's read without loading the battle, and the prompt (resume.ts) only if there is one.
 */
import { messagesIn, type Message } from '../../../engine/battle/words';
import type { BattleState, InPlay } from '../../../engine/battle/types';
import { getCard } from '../../../engine/data/catalog';
import type { Backend } from '../../../engine/services/Backend';
import { storageKey } from '../../../engine/services/storage';

/** Bump when BattleState changes in a way that a battle saved before can't go on with. */
const VERSION = 1;

export interface SavedBattle {
  version: number;
  state: BattleState;
  seed: number;
  /** Challenge id, or a random battle's level. */
  challenge: string | null;
  level: string | null;
  /** The coach's step, in the tutorial. */
  tut: number | null;
  diceColors: [string, string] | null;
  /** The player's deck's sleeve and dice look (missing in battles saved before them). */
  looks?: { sleeve?: string; diceLook?: string };
  benchView: [(number | null)[], (number | null)[]];
  damageDone: number;
  mvp: [string, number][];
  /** The player's deck, for the challenge tasks (missing in battles saved before them). */
  deck?: string[] | null;
  /** How the log's sentences were made, so they can still be translated (battle/words.ts). */
  messages: Record<string, Message>;
}

const keyFor = (backend: Backend) => storageKey(`battle:${backend.playerId ?? backend.mode}`);

export function saveBattle(backend: Backend, b: Omit<SavedBattle, 'version' | 'messages'>) {
  const s = b.state;
  const texts = [...s.log.flatMap((l) => [l.text, ...(l.reveal ? [l.reveal.title] : []), ...(l.rolls ?? []).map((r) => r.what ?? '')]), ...(s.choose?.options ?? [])];
  const saved: SavedBattle = { version: VERSION, ...b, messages: messagesIn(texts) };
  try {
    localStorage.setItem(keyFor(backend), JSON.stringify(saved));
  } catch {
    // Storage full or unavailable: no save is better than one from some moves ago, which would let moves be taken back.
    clearBattle(backend);
  }
}

export function clearBattle(backend: Backend) {
  try {
    localStorage.removeItem(keyFor(backend));
  } catch {
    /* storage unavailable */
  }
}

/** The battle to go back to, or null. One this version of the game can't play is thrown away. */
export function savedBattle(backend: Backend): SavedBattle | null {
  try {
    const raw = localStorage.getItem(keyFor(backend));
    if (!raw) return null;
    const saved = JSON.parse(raw) as SavedBattle;
    if (saved.version !== VERSION) throw new Error('An older save');
    // Every card must still be in the game (getCard throws).
    for (const p of saved.state.players) {
      const inPlay = [p.active, ...p.bench].filter((x): x is InPlay => !!x);
      for (const id of [...p.deck, ...p.hand, ...p.discard, ...inPlay.flatMap((ip) => [ip.card, ...ip.clears, ...ip.gear])]) getCard(id);
    }
    if (saved.state.realm) getCard(saved.state.realm.card);
    return saved;
  } catch {
    clearBattle(backend);
    return null;
  }
}
