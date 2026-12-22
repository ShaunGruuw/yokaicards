/**
 * Challenges against a character instead of a deck: Mari (Hienma from Yokai Idle,
 * where she plays you from the inn): a deck of hers for each set, beside the sets' challenges.
 * While her battle is on she stands across the table, says a line at the start and at the end (her voice from Yokai Idle, en / ja), and on your loss she changes to her
 * taunt, also shown on the Defeat banner. Art: public/yokai/assets/opponents/; clips:
 * public/yokai/voice/mari_cards_*.<en|ja>.mp3 (scripts in Yokai Idle's docs/yokai-personalities.md).
 */
import { sfx } from '../../../engine/audio/sfx';
import { voiceLanguage } from '../../../engine/audio/voice';
import { assetUrl } from '../../../engine/cards/faceRenderer';
import type { Challenge } from './setup';
import opponentJson from './opponents.json';

export interface Opponent {
  /** Shown on the VS bar instead of "NPC". */
  name: string;
  /** Standing across the table during the battle. */
  art: string;
  /** Instead of `art` when the player loses, and on the Defeat banner. */
  tauntArt: string;
  /** Voice clips (public/yokai/voice/<clip>.<lang>.mp3): one picked at random. */
  lines: { start: string[]; playerWon: string[]; playerLost: string[] };
}

const range = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => `${prefix}_${i + 1}`);

const MARI: Opponent = {
  name: 'Mari',
  art: 'assets/opponents/mari.webp',
  tauntArt: 'assets/opponents/mari-taunt.webp',
  lines: {
    start: range('mari_cards_start', 2),
    playerWon: range('mari_cards_player_win', 4),
    playerLost: range('mari_cards_player_lose', 4),
  },
};

/**
 * Their challenges (opponents.json: the fields of challenges.json, plus `opponent`, the character, and
 * `unlockSet`): one deck a set, open once the player can play that set's challenges (Jōmon's from the
 * start), in any order. They sit together on the Challenges screen, beside the sets: their set
 * "opponents" isn't a card set, and their ids have no set prefix ("mari", "mari_yayoi"), so the server
 * doesn't chain them after anyone (playfab-build.mjs adds the open sets' to title data "battles" →
 * challenges). A first win pays economy.json mission "ch-<id>", like every challenge; a later win gives
 * the "challengesReplayed" XP.
 */
export const OPPONENT_SET = 'opponents';

const BY_NAME: Record<string, Opponent> = { mari: MARI };

export type OpponentChallenge = Challenge & { opponent: Opponent; unlockSet: string };

type OpponentJson = Challenge & { opponent: string; unlockSet: string };

export const OPPONENT_CHALLENGES: OpponentChallenge[] = (opponentJson as unknown as OpponentJson[]).map((c) => {
  const opponent = BY_NAME[c.opponent];
  if (!opponent) throw new Error(`opponents.json: no character "${c.opponent}" for ${c.id}`);
  return { ...c, opponent };
});

/** The characters' decks this player can play (their sets among `sets`), grouped by character, in order. */
export function openOpponents(sets: string[]): OpponentChallenge[][] {
  const groups = new Map<Opponent, OpponentChallenge[]>();
  for (const c of OPPONENT_CHALLENGES) {
    if (!sets.includes(c.unlockSet)) continue;
    if (!groups.has(c.opponent)) groups.set(c.opponent, []);
    groups.get(c.opponent)!.push(c);
  }
  return [...groups.values()];
}

/** The character behind a challenge, or null for an ordinary deck. */
export const opponentOf = (challengeId: string | null | undefined): Opponent | null =>
  OPPONENT_CHALLENGES.find((c) => c.id === challengeId)?.opponent ?? null;

/** A character's challenge by id, or null. */
export const opponentChallenge = (challengeId: string | null | undefined): OpponentChallenge | null =>
  OPPONENT_CHALLENGES.find((c) => c.id === challengeId) ?? null;

const lastSaid = new Map<string[], string>();
const voiceUrl = (clip: string) => assetUrl(`voice/${clip}.${voiceLanguage() ?? 'en'}.mp3`);

/** Says one of these lines, not the same one as last time. */
export function opponentSay(lines: string[]) {
  if (!lines.length) return;
  const choices = lines.length > 1 ? lines.filter((l) => l !== lastSaid.get(lines)) : lines;
  const line = choices[Math.floor(Math.random() * choices.length)];
  lastSaid.set(lines, line);
  sfx.voice(voiceUrl(line));
}

/** Fetches the opponent's lines and pictures ahead of time. Needs loadSounds() first. */
export function loadOpponent(o: Opponent) {
  sfx.preload(Object.values(o.lines).flat().map(voiceUrl));
  for (const src of [o.art, o.tauntArt]) new Image().src = assetUrl(src);
}
