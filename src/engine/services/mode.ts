/**
 * Dev mode: on = local backend, unlimited free packs; off = PlayFab.
 *
 * The toggle (Settings on the home screen) only exists on the admin dev server (`npm run dev`) or in a
 * build made with VITE_DEV_TOGGLE=true, except that a verified PlayFab admin can use it on any build.
 * `npm start` is the same dev server as a player sees it: no admin tools until an admin signs in.
 * Changing it reloads the page, since every screen holds the backend it started with.
 */
import { ONLINE, playfab } from './playfab/client';
import { storageKey } from './storage';

const KEY = storageKey('dev-mode');

const DEV_BUILD: boolean = import.meta.env.DEV || import.meta.env.VITE_DEV_TOGGLE === 'true';

/** The dev server started with `npm run dev` (not `npm start`): admin without signing in. Set in vite.config.ts. */
const LOCAL_ADMIN: boolean = import.meta.env.DEV && import.meta.env.VITE_LOCAL_ADMIN !== 'false';

/** Admin status is held only in memory and refreshed from PlayFab at startup. */
let verifiedAdmin = LOCAL_ADMIN;
export function isAdmin(): boolean { return verifiedAdmin; }

/** Refresh the admin mark from the player's read-only PlayFab data ("admin": "true", set in Game Manager). The admin dev server needs no check. */
export async function refreshAdminStatus(): Promise<void> {
  let admin = LOCAL_ADMIN;
  if (!LOCAL_ADMIN && ONLINE && playfab.loggedIn) {
    try {
      // Read-only: players can see it but only Game Manager and the server can write it.
      const result = await playfab.call<{ Data?: Record<string, { Value: string }> }>('Client/GetUserReadOnlyData', { Keys: ['admin'] });
      admin = result.Data?.admin?.Value === 'true';
    } catch {
      // Fail closed if PlayFab cannot be reached.
      admin = false;
    }
  }
  verifiedAdmin = admin;
  DEV_TOGGLE_AVAILABLE = verifiedAdmin || (DEV_BUILD && import.meta.env.DEV && !ONLINE);
}

/**
 * The admin dev server (`npm run dev`) allows local admin testing. `npm start` and release builds expose
 * admin tools only after PlayFab verifies the player's `admin` mark. Offline games retain the local dev-server tools.
 */
export let DEV_TOGGLE_AVAILABLE: boolean = isAdmin() || (DEV_BUILD && import.meta.env.DEV && !ONLINE);

/**
 * The Sign in button shows on the dev server (localhost: `npm start` and `npm run dev`) and for admins. On the live
 * site everyone else plays as a guest and never sees it; an admin who isn't signed in yet gets to it by tapping the
 * Settings title seven times (`SIGN_IN_POSSIBLE`), since admin status can only be checked after signing in.
 */
export function signInOffered(): boolean { return ONLINE && (import.meta.env.DEV || isAdmin()); }
export const SIGN_IN_POSSIBLE: boolean = ONLINE;

/** Defaults to on for an admin, so the game works before anything is deployed to PlayFab. Off for everyone else. */
export function isDevMode(): boolean {
  if (!DEV_TOGGLE_AVAILABLE) return false;
  try {
    return localStorage.getItem(KEY) !== '0';
  } catch {
    return true;
  }
}

export function setDevMode(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    /* storage unavailable */
  }
  // Start over on the home screen with the other backend.
  location.hash = '#/';
  location.reload();
}

const FREE_KEY = storageKey('dev-free-packs');

/** Dev mode only: packs free and unlimited (default), or off to test real prices and the free-pack timer. */
export function devFreePacks(): boolean {
  try {
    return localStorage.getItem(FREE_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setDevFreePacks(on: boolean) {
  try {
    localStorage.setItem(FREE_KEY, on ? '1' : '0');
  } catch {
    /* storage unavailable */
  }
  location.reload();
}
