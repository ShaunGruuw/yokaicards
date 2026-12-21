/**
 * The language of the game's spoken lines (GameDef.voice), chosen in Settings apart from the text's
 * language. Until a player picks one it follows the text, if there's a voice in that language.
 */
import { game } from '@game';
import { storageKey } from '../services/storage';
import { lang } from '../text';

const KEY = storageKey('voiceLanguage');

/** The voice language's id ("en", "ja"), or null when the game has no voices. */
export function voiceLanguage(): string | null {
  const options = game.voice?.languages;
  if (!options?.length) return null;
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(KEY);
  } catch {
    /* ignore */
  }
  const has = (id: string | null) => id !== null && options.some((o) => o.id === id);
  if (has(saved)) return saved;
  return has(lang()) ? lang() : options[0].id;
}

export function setVoiceLanguage(id: string) {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* ignore */
  }
}
