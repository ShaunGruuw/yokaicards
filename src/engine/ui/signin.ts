import { game } from '@game';
import { sfx } from '../audio/sfx';
import {
  authMessage,
  GOOGLE_CLIENT_ID,
  preloadGoogle,
  registerWithEmail,
  sendPasswordReset,
  signInWithEmail,
  signInWithGoogle,
} from '../services/playfab/auth';
import { openModal } from './modal';
import { t } from '../text';

/**
 * Sign in, laid out like Yokai Idle's (src/components/signinUp.tsx): a Google button with the
 * popup hint, then the email form (labels above inputs, password eye toggle, sign-up with confirm
 * password), a full-width vermilion SIGN IN / SIGN UP button, and text links for "Forgot Password?"
 * and switching between signing in and signing up.
 */

const GOOGLE_ICON = `<svg viewBox="0 0 48 48" width="22" height="22" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>`;
const EYE_OPEN = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 4.5C7 4.5 2.7 7.6 1 12c1.7 4.4 6 7.5 11 7.5s9.3-3.1 11-7.5c-1.7-4.4-6-7.5-11-7.5zM12 17a5 5 0 1 1 0-10 5 5 0 0 1 0 10zm0-8a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"/></svg>`;
const EYE_SHUT = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 7a5 5 0 0 1 5 5c0 .6-.1 1.3-.4 1.8l2.9 2.9c1.5-1.3 2.7-2.9 3.4-4.7-1.7-4.4-6-7.5-11-7.5-1.4 0-2.7.3-4 .7l2.2 2.2c.6-.3 1.2-.4 1.9-.4zM2 4.3l2.3 2.3.5.5C3.1 8.4 1.8 10.1 1 12c1.7 4.4 6 7.5 11 7.5 1.5 0 3-.3 4.4-.8l.4.4 2.9 2.9 1.3-1.3L3.3 3 2 4.3zm5.5 5.5 1.5 1.5c0 .2-.1.5-.1.7a3 3 0 0 0 3 3c.2 0 .5 0 .7-.1l1.5 1.5c-.7.3-1.4.5-2.2.5a5 5 0 0 1-5-5c0-.8.2-1.5.6-2.1zm4.3-.8 3.2 3.2V12a3 3 0 0 0-3-3h-.2z"/></svg>`;

/** New accounts are Google only: PlayFab refuses email sign-up, since a script can invent emails (scripts/playfab-lock.mjs). */
const EMAIL_SIGN_UP: boolean = false;

/** Reloads into the signed-in game (every screen holds the backend it started with). */
function enterGame() {
  location.hash = '#/';
  location.reload();
}

function field(label: string, input: HTMLInputElement): HTMLElement {
  const group = document.createElement('div');
  group.className = 'signin-group';
  const l = document.createElement('label');
  l.className = 'signin-label';
  l.textContent = label;
  input.id = `signin-${Math.random().toString(36).slice(2)}`;
  l.htmlFor = input.id;
  input.className = 'signin-input';
  group.append(l, input);
  return group;
}

/** Password input with the eye toggle, as in Yokai Idle. */
function passwordField(label: string, autocomplete: AutoFill): { group: HTMLElement; input: HTMLInputElement } {
  const input = document.createElement('input');
  input.type = 'password';
  input.autocomplete = autocomplete;
  input.maxLength = 24;
  const group = field(label, input);
  const wrap = document.createElement('div');
  wrap.className = 'signin-password';
  const eye = document.createElement('button');
  eye.type = 'button';
  eye.className = 'signin-eye';
  const show = (visible: boolean) => {
    input.type = visible ? 'text' : 'password';
    eye.innerHTML = visible ? EYE_OPEN : EYE_SHUT;
    eye.setAttribute('aria-label', visible ? t('signin.hidePassword') : t('signin.showPassword'));
  };
  show(false);
  eye.addEventListener('click', () => show(input.type === 'password'));
  input.replaceWith(wrap);
  wrap.append(input, eye);
  return { group, input };
}

/**
 * Sign in with Google or email (or sign up with email). Guests' progress stays on their device; an
 * account starts its own cloud collection, so the player is told before signing in.
 */
export function openSignIn(opts: { fromGuest: boolean }) {
  const { body } = openModal(t('signin.title'), { className: 'signin-modal' });
  preloadGoogle();
  if (!GOOGLE_CLIENT_ID) console.warn('[sign-in] VITE_GOOGLE_CLIENT_ID is not set (restart npm start after editing .env.local): no Google button.');

  if (opts.fromGuest) {
    const note = document.createElement('p');
    note.className = 'signin-subtitle';
    note.textContent = t('signin.fromGuest');
    body.append(note);
  }

  let busy = false;
  const error = document.createElement('div');
  error.className = 'signin-error';
  error.setAttribute('role', 'alert');
  error.hidden = true;
  const info = document.createElement('div');
  info.className = 'signin-info';
  info.setAttribute('role', 'status');
  info.hidden = true;
  const showError = (text: string) => {
    info.hidden = true;
    error.textContent = text;
    error.hidden = !text;
  };
  const showInfo = (text: string) => {
    error.hidden = true;
    info.textContent = text;
    info.hidden = !text;
  };
  const setBusy = (on: boolean) => {
    busy = on;
    body.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button, input').forEach((el) => (el.disabled = on));
  };
  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    sfx.unlock();
    showError('');
    setBusy(true);
    try {
      await fn();
      enterGame();
    } catch (e) {
      showError(authMessage(e));
      setBusy(false);
    }
  };

  // Google, with the popup hint underneath (web).
  if (GOOGLE_CLIENT_ID) {
    const row = document.createElement('div');
    row.className = 'signin-providers';
    const google = document.createElement('button');
    google.type = 'button';
    google.className = 'signin-provider';
    google.innerHTML = `${GOOGLE_ICON}<span>Google</span>`;
    google.setAttribute('aria-label', t('signin.withGoogle'));
    google.addEventListener('click', () => void run(signInWithGoogle));
    row.append(google);
    const hint = document.createElement('p');
    hint.className = 'signin-hint';
    hint.textContent = t('signin.googleHint');
    body.append(row, hint);
  }

  // Email form.
  const form = document.createElement('form');
  form.className = 'signin-form';
  form.noValidate = true;

  const nameIn = document.createElement('input');
  nameIn.type = 'text';
  nameIn.autocomplete = 'username';
  nameIn.maxLength = 20;
  nameIn.placeholder = t('signin.namePlaceholder');
  const nameGroup = field(t('signin.username'), nameIn);

  const emailIn = document.createElement('input');
  emailIn.type = 'email';
  emailIn.autocomplete = 'email';
  emailIn.placeholder = game.emailPlaceholder ?? t('signin.emailPlaceholder');
  const emailGroup = field(t('signin.email'), emailIn);

  const pass = passwordField(t('signin.password'), 'current-password');
  const rules = document.createElement('div');
  rules.className = 'signin-rules';
  rules.innerHTML = t('signin.rules');
  pass.group.append(rules);
  const confirm = passwordField(t('signin.confirm'), 'new-password');

  const links = document.createElement('div');
  links.className = 'signin-links';
  const forgot = document.createElement('button');
  forgot.type = 'button';
  forgot.className = 'signin-link';
  forgot.textContent = t('signin.forgot');
  links.append(forgot);

  const submit = document.createElement('button');
  submit.type = 'submit';
  submit.className = 'signin-submit';

  const toggleText = document.createElement('p');
  toggleText.className = 'signin-toggle';
  const toggleLabel = document.createElement('span');
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'signin-link';
  toggleText.append(toggleLabel, ' ', toggle);

  form.append(nameGroup, emailGroup, pass.group, confirm.group, error, info, links, submit);
  if (EMAIL_SIGN_UP) form.append(toggleText);
  body.append(form);

  let signingUp = false;
  const setMode = (up: boolean) => {
    signingUp = up;
    nameGroup.hidden = !up;
    confirm.group.hidden = !up;
    rules.hidden = !up;
    links.hidden = up;
    pass.input.autocomplete = up ? 'new-password' : 'current-password';
    submit.textContent = up ? t('signin.signUp') : t('signin.signIn');
    toggleLabel.textContent = up ? t('signin.haveAccount') : t('signin.noAccount');
    toggle.textContent = up ? t('signin.signIn') : t('signin.signUp');
    showError('');
  };
  setMode(false);
  toggle.addEventListener('click', () => setMode(!signingUp));

  const validEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
  const validPassword = (v: string) => /^[A-Za-z0-9@&.?/-]{8,24}$/.test(v);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const email = emailIn.value.trim();
    const password = pass.input.value;
    if (signingUp) {
      const name = nameIn.value.trim();
      if (!/^[A-Za-z0-9]{3,20}$/.test(name)) return showError(t('signin.badName'));
      if (!validEmail(email)) return showError(t('signin.badEmail'));
      if (!validPassword(password)) return showError(t('signin.badPassword'));
      if (password !== confirm.input.value) return showError(t('signin.mismatch'));
      void run(() => registerWithEmail(name, email, password));
    } else {
      if (!validEmail(email)) return showError(t('signin.badEmail'));
      if (!password) return showError(t('signin.enterPassword'));
      void run(() => signInWithEmail(email, password));
    }
  });

  forgot.addEventListener('click', async () => {
    const email = emailIn.value.trim();
    if (!validEmail(email)) {
      showError(t('signin.forgotFirst'));
      emailIn.focus();
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      await sendPasswordReset(email);
    } catch (e) {
      // Same answer whether or not the account exists; anything else is logged.
      if ((e as { code?: string }).code !== 'AccountNotFound') console.warn('[sign-in] password reset', e);
    }
    showInfo(t('signin.resetSent', { email }));
    setBusy(false);
  });

  (body.querySelector<HTMLElement>('.signin-provider') ?? emailIn).focus({ preventScroll: true });
}
