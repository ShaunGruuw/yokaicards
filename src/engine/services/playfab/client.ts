/**
 * Minimal PlayFab client over plain fetch (same approach as Yokai Idle: no SDK dependency).
 *
 * Used by PlayFabBackend when Dev mode is off.
 * Only the public Title ID is used here; the secret key never goes in client code.
 *
 * There is no anonymous/guest PlayFab login: a PlayFab account only exists once a player signs in
 * (Google or email, like Yokai Idle). Until then nothing here talks to PlayFab.
 */
import { game } from '@game';
import { storageKey } from '../storage';

/** The game's PlayFab title, or '' when the game runs offline only (GameDef.playfabTitleId null). */
export const PLAYFAB_TITLE_ID: string = game.playfabTitleId ?? '';
/** false: no PlayFab at all. Players are guests on this device and sign-in is hidden. */
export const ONLINE = PLAYFAB_TITLE_ID !== '';
const BASE = `https://${PLAYFAB_TITLE_ID}.playfabapi.com`;

const SESSION_KEY = storageKey('session');

/** A signed-in player. Kept in localStorage so a reload stays signed in (PlayFab tickets last ~24h). */
export interface PlayFabSession {
  playFabId: string;
  sessionTicket: string;
  /** Display name, or the email for email accounts. */
  name: string;
  provider: 'google' | 'email';
}

function loadSession(): PlayFabSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    const s = raw ? (JSON.parse(raw) as PlayFabSession) : null;
    return s?.playFabId && s.sessionTicket ? s : null;
  } catch {
    return null;
  }
}

function storeSession(s: PlayFabSession | null) {
  try {
    if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    /* storage unavailable: the session lasts until reload */
  }
}

/** An error from PlayFab itself (bad request, not logged in, throttled…). */
export class PlayFabError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'PlayFabError';
  }
}

/** A handled failure returned by one of our CloudScript functions ({ success: false, error }). */
export class CloudScriptError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = 'CloudScriptError';
  }
}

export async function post<T>(api: string, body: unknown, sessionTicket?: string): Promise<T> {
  const res = await fetch(`${BASE}/${api}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(sessionTicket ? { 'X-Authorization': sessionTicket } : {}),
    },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) {
    throw new PlayFabError(json.errorMessage ?? res.statusText ?? 'PlayFab request failed', json.error ?? 'Unknown', res.status);
  }
  return json.data as T;
}

export class PlayFabClient {
  private session: PlayFabSession | null = loadSession();

  get loggedIn() {
    return !!this.session;
  }

  get playFabId() {
    return this.session?.playFabId ?? null;
  }

  get account() {
    return this.session ? { name: this.session.name, provider: this.session.provider } : null;
  }

  /** After a successful sign-in (see auth.ts). */
  setSession(s: PlayFabSession) {
    this.session = s;
    storeSession(s);
  }

  logout() {
    this.session = null;
    storeSession(null);
  }

  /** A plain Client API call as the signed-in player (e.g. 'Client/GetTitleNews'). */
  async call<T>(api: string, body: unknown = {}): Promise<T> {
    if (!this.session) throw new PlayFabError('Not signed in', 'NotSignedIn', 401);
    return post<T>(api, body, this.session.sessionTicket);
  }

  /**
   * Calls one of our CloudScript handlers (docs/yokai/current code/cloudscript.js) and returns its result.
   * Throws PlayFabError for transport/auth problems (including 'NotSignedIn' before any sign-in),
   * CloudScriptError for script crashes or { success: false } results.
   */
  async cloudScript<T>(functionName: string, params: unknown = {}): Promise<T> {
    if (!this.session) throw new PlayFabError('Not signed in', 'NotSignedIn', 401);
    const run = () =>
      post<{
        FunctionResult?: T & { success?: boolean; error?: string; message?: string };
        Error?: { Error: string; Message: string };
      }>(
        'Client/ExecuteCloudScript',
        { FunctionName: functionName, FunctionParameter: params, RevisionSelection: 'Live', GeneratePlayStreamEvent: false },
        this.session!.sessionTicket,
      );

    let data;
    try {
      data = await run();
    } catch (e) {
      // The ticket expired (they last about a day): sign out so the player is asked to sign in again.
      if (e instanceof PlayFabError && (e.code === 'NotAuthenticated' || e.status === 401)) this.logout();
      throw e;
    }

    if (data.Error) throw new CloudScriptError(data.Error.Message || data.Error.Error, data.Error.Error || 'ScriptError');
    const result = data.FunctionResult;
    if (!result) throw new CloudScriptError(`${functionName} returned nothing`, 'EmptyResult');
    if (result.success === false) throw new CloudScriptError(result.message || result.error || 'Request failed', result.error || 'Failed');
    return result;
  }
}

export const playfab = new PlayFabClient();
