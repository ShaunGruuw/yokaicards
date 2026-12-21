/**
 * A guest signs in: their cards, packs opened and battle record move to the account, once, while the account is
 * new (the server checks and caps them: importGuest in docs/yokai/current code/cloudscript.js). Decks, marked cards and the
 * profile picture come too. Money, items and points stay behind, since a save on the device can be edited.
 * The guest's own save stays on the device.
 */
import { GUEST_KEY, LocalCollectionStore } from '../CollectionStore';
import { storageKey } from '../storage';
import { importGuest } from './api';
import { CloudScriptError, playfab } from './client';

const read = (name: string): string | null => {
  try {
    return localStorage.getItem(storageKey(name));
  } catch {
    return null;
  }
};

/** Call once signed in, before the account's data loads. Does nothing (no PlayFab call) once it has been answered. */
export async function moveGuestProgress(): Promise<void> {
  const id = playfab.playFabId;
  if (!id) return;
  const done = `guest-moved:${id}`;
  if (read(done)) return;
  const guest = new LocalCollectionStore(GUEST_KEY).load();
  if (!guest.packsOpened && !Object.keys(guest.owned).length) return;
  try {
    await importGuest({ cards: guest.owned, packsOpened: guest.packsOpened, stats: guest.stats });
    const marks = JSON.parse(read('marks:guest') ?? '{}') as Record<string, string>;
    const data = { decks: read('decks:guest'), profile: read('profile:guest'), favourites: marks.favourites, wishlist: marks.wishlist };
    const Data = Object.fromEntries(Object.entries(data).filter((e): e is [string, string] => typeof e[1] === 'string'));
    if (Object.keys(Data).length) await playfab.call('Client/UpdateUserData', { Data, Permission: 'Private' });
  } catch (e) {
    console.warn('[PlayFab] moving the guest save', e);
    // Refused (already moved, or the account has been played) is an answer; anything else is tried again next time.
    if (!(e instanceof CloudScriptError && (e.code === 'AlreadyImported' || e.code === 'AlreadyPlayed'))) return;
  }
  try {
    localStorage.setItem(storageKey(done), '1');
  } catch {
    /* storage unavailable */
  }
}
