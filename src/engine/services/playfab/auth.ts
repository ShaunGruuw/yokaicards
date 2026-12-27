/**
 * Sign-in, the same methods as Yokai Idle on the web: Google, and email + password (with sign-up
 * and password reset). Steam and Apple come later and not on the web. There is no anonymous login:
 * a PlayFab account only exists once a player signs in or registers.
 */
import { playfab, PlayFabError, PLAYFAB_TITLE_ID, post, type PlayFabSession } from './client';
import { t } from '../../text';

/** Google OAuth client ID (public; same one as Yokai Idle). Unset = no Google button. */
export const GOOGLE_CLIENT_ID: string = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '';

interface LoginData {
  PlayFabId: string;
  SessionTicket: string;
  InfoResultPayload?: { PlayerProfile?: { DisplayName?: string } };
}

const PROFILE = { GetPlayerProfile: true, ProfileConstraints: { ShowDisplayName: true } };

function start(data: LoginData, name: string, provider: PlayFabSession['provider']) {
  playfab.setSession({
    playFabId: data.PlayFabId,
    sessionTicket: data.SessionTicket,
    name: data.InfoResultPayload?.PlayerProfile?.DisplayName || name,
    provider,
  });
}

/**
 * Whether a Google sign-in may make a new account. Only on the dev server (localhost) for now: on the websites
 * a Google account PlayFab doesn't know is turned away, so existing accounts (the admins) sign in and nobody
 * new joins. Only our client holds this back (PlayFab can't refuse it without refusing every Google sign-in),
 * but each account still takes a real Google account. To open sign-up to everyone, make this `true`.
 */
const GOOGLE_SIGN_UP: boolean = import.meta.env.DEV;

/** Our own code for a Google account with no PlayFab account while sign-up is closed. */
const SIGN_UP_CLOSED = 'SignUpClosed';

/** A message a player can act on; the PlayFab details go to the console for the developer. */
export function authMessage(e: unknown): string {
  console.warn('[PlayFab sign-in]', e instanceof PlayFabError ? `${e.code}: ${e.message}` : e);
  if (!(e instanceof PlayFabError)) {
    return e instanceof TypeError ? t('errors.offline') : t('errors.signInFailed');
  }
  switch (e.code) {
    case SIGN_UP_CLOSED:
      return t('errors.signUpClosed');
    case 'AccountNotFound':
    case 'InvalidEmailOrPassword':
    case 'InvalidUsernameOrPassword':
      return t('errors.wrongLogin');
    case 'EmailAddressNotAvailable':
      return t('errors.emailTaken');
    case 'UsernameNotAvailable':
    case 'NameNotAvailable':
      return t('errors.nameTaken');
    case 'InvalidEmailAddress':
      return t('signin.badEmail');
    case 'InvalidPassword':
      return t('errors.passwordLength');
    case 'InvalidUsername':
      return t('errors.nameRules');
    case 'InvalidParams':
      return t('errors.checkDetails');
    default:
      return t('errors.signInLater');
  }
}

export async function signInWithEmail(email: string, password: string) {
  const data = await post<LoginData>('Client/LoginWithEmailAddress', {
    TitleId: PLAYFAB_TITLE_ID,
    Email: email,
    Password: password,
    InfoRequestParameters: PROFILE,
  });
  start(data, email, 'email');
}

/** Creates the account (this is the only place an email account is made) and signs in. */
export async function registerWithEmail(name: string, email: string, password: string) {
  const data = await post<{ PlayFabId: string; SessionTicket: string }>('Client/RegisterPlayFabUser', {
    TitleId: PLAYFAB_TITLE_ID,
    Username: name,
    DisplayName: name,
    Email: email,
    Password: password,
  });
  start(data, name, 'email');
}

export async function sendPasswordReset(email: string) {
  await post('Client/SendAccountRecoveryEmail', { TitleId: PLAYFAB_TITLE_ID, Email: email });
}

// ---------------------------------------------------------------- Google

interface TokenResponse {
  access_token?: string;
  error?: string;
}
interface GoogleOAuth2 {
  initTokenClient(config: {
    client_id: string;
    scope: string;
    callback: (r: TokenResponse) => void;
    error_callback?: (e: { type: string }) => void;
  }): { requestAccessToken(): void };
}
declare global {
  interface Window {
    google?: { accounts?: { oauth2?: GoogleOAuth2 } };
  }
}

let gisLoading: Promise<GoogleOAuth2> | null = null;

/** Loads Google Identity Services (the script @react-oauth/google wraps in Yokai Idle). */
function loadGoogle(): Promise<GoogleOAuth2> {
  gisLoading ??= new Promise((resolve, reject) => {
    const ready = () => (window.google?.accounts?.oauth2 ? resolve(window.google.accounts.oauth2) : reject(new Error('Google sign-in unavailable')));
    if (window.google?.accounts?.oauth2) return ready();
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = ready;
    s.onerror = () => {
      gisLoading = null;
      reject(new Error('Google sign-in unavailable'));
    };
    document.head.append(s);
  });
  return gisLoading;
}

/** Starts loading Google's script early, so the popup opens straight from the button tap. */
export function preloadGoogle() {
  if (GOOGLE_CLIENT_ID) void loadGoogle().catch(() => {});
}

/** Google popup → access token → PlayFab LoginWithGoogleAccount (which makes the account at the first sign-in, where `GOOGLE_SIGN_UP` allows). */
export async function signInWithGoogle() {
  if (!GOOGLE_CLIENT_ID) throw new Error('Google sign-in is not set up (VITE_GOOGLE_CLIENT_ID)');
  const oauth2 = await loadGoogle();
  const token = await new Promise<string>((resolve, reject) => {
    oauth2
      .initTokenClient({
        client_id: GOOGLE_CLIENT_ID,
        scope: 'openid email profile',
        callback: (r) => (r.access_token ? resolve(r.access_token) : reject(new Error(r.error || 'Google sign-in cancelled'))),
        error_callback: (e) => reject(new Error(`Google sign-in ${e.type}`)),
      })
      .requestAccessToken();
  });
  // A friendly name for the account line in Settings (with a fallback).
  let name = t('signin.googlePlayer');
  try {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: `Bearer ${token}` } });
    const info = (await res.json()) as { name?: string; email?: string };
    name = info.name || info.email || name;
  } catch {
    /* keep the fallback */
  }
  const data = await post<LoginData>('Client/LoginWithGoogleAccount', {
    TitleId: PLAYFAB_TITLE_ID,
    AccessToken: token,
    CreateAccount: GOOGLE_SIGN_UP,
    InfoRequestParameters: PROFILE,
  }).catch((e: unknown) => {
    if (!GOOGLE_SIGN_UP && e instanceof PlayFabError && e.code === 'AccountNotFound') throw new PlayFabError(e.message, SIGN_UP_CLOSED, e.status);
    throw e;
  });
  start(data, name, 'google');
}
