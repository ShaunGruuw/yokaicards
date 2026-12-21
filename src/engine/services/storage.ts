import { game } from '@game';

/** localStorage key for this game: "<storagePrefix>:<name>", so games on one origin never share saves. */
export const storageKey = (name: string) => `${game.storagePrefix}:${name}`;

/**
 * Play tests: when GameDef.saveVersion goes up, delete every key this game stored on the device
 * (collection, decks, settings, sign-in) so old cards can't linger. Call before anything reads storage.
 */
export function wipeOutdatedSave(): void {
  if (game.saveVersion === undefined) return;
  try {
    const versionKey = storageKey('saveVersion');
    if (Number(localStorage.getItem(versionKey) ?? 0) >= game.saveVersion) return;
    const prefix = `${game.storagePrefix}:`;
    const old = Object.keys(localStorage).filter((k) => k.startsWith(prefix));
    for (const k of old) localStorage.removeItem(k);
    localStorage.setItem(versionKey, String(game.saveVersion));
  } catch {
    // Storage unavailable: nothing saved to wipe.
  }
}
