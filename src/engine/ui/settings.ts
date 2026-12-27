import { game } from '@game';
import { music, trackName } from '../audio/music';
import { sfx, type Channel } from '../audio/sfx';
import { setVoiceLanguage, voiceLanguage } from '../audio/voice';
import { assetUrl } from '../cards/faceRenderer';
import { CURRENCIES, getCurrency, getItem, ITEMS } from '../data/economy';
import type { GameLink } from '../data/game';
import type { CurrencyCode } from '../data/types';
import type { Backend } from '../services/Backend';
import { ICONS } from './icons';
import { feedbackLink } from '../services/feedback';
import { devFreePacks, DEV_TOGGLE_AVAILABLE, setDevFreePacks, setDevMode, SIGN_IN_POSSIBLE, signInOffered } from '../services/mode';
import { muteButton, themeToggle } from './widgets';
import { ONLINE, playfab, PLAYFAB_TITLE_ID } from '../services/playfab/client';
import { openSignIn } from './signin';
import { openModal } from './modal';
import { navAtTop, setNavAtTop } from './nav';
import { navigate } from '../router';
import { onCrazyGames } from './portal';
import { html, t } from '../text';

/** A sound row: on/off beside the volume slider (Settings, and games' in-play menus). Sound effects unless another channel is given. */
export function soundRow(ch: Channel = sfx.effects, label?: string): HTMLElement {
  const row = document.createElement('div');
  row.className = 'settings-row';
  row.innerHTML = `<input type="range" min="0" max="100" step="5" /><output></output>`;
  row.querySelector('input')!.setAttribute('aria-label', label ?? t('settings.volume'));
  if (label) {
    const span = document.createElement('span');
    span.className = 'sound-label';
    span.textContent = label;
    row.prepend(span);
  }
  const range = row.querySelector('input')!;
  const out = row.querySelector('output')!;
  const show = () => (out.textContent = ch.muted ? t('settings.off') : `${Math.round(ch.volume * 100)}%`);
  range.value = String(Math.round(ch.volume * 100));
  range.addEventListener('input', () => {
    sfx.unlock();
    ch.setVolume(Number(range.value) / 100);
    if (ch.muted && ch.volume > 0) ch.setMuted(false);
    show();
  });
  if (ch === sfx.effects) range.addEventListener('change', () => sfx.place());
  const mute = muteButton(ch);
  mute.addEventListener('click', show);
  row.prepend(mute);
  show();
  return row;
}

// Material "SkipPrevious" / "SkipNext", in the text colour.
const PREV_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M6 6h2v12H6zm3.5 6 8.5 6V6z"/></svg>`;
const NEXT_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M6 18l8.5-6L6 6v12zM16 6v12h2V6z"/></svg>`;

/** Back a track, the track's name, forward a track (Settings, and in-play menus). */
export function musicRow(): HTMLElement {
  const row = document.createElement('div');
  row.className = 'settings-row music-row';
  const button = (icon: string, label: string, dir: 1 | -1) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn small icon-btn';
    btn.innerHTML = icon;
    btn.setAttribute('aria-label', label);
    btn.title = label;
    btn.addEventListener('click', () => {
      sfx.unlock();
      music.skip(dir);
    });
    return btn;
  };
  const name = document.createElement('span');
  name.className = 'music-track';
  const show = () => (name.textContent = trackName(Math.max(0, music.current)));
  row.append(button(PREV_ICON, t('sound.prevTrack'), -1), name, button(NEXT_ICON, t('sound.nextTrack'), 1));
  // Follow the track as it changes; stop once the row is gone.
  const off = music.onChange(() => (row.isConnected ? show() : off()));
  show();
  return row;
}

/**
 * Every sound row, for an in-play menu: sound effects, then music and voice if the game has them,
 * each labelled. A game with neither gets the one unlabelled row.
 */
export function soundRows(): HTMLElement[] {
  if (!game.music?.length && !game.voice) return [soundRow()];
  const rows = [soundRow(sfx.effects, t('settings.effects'))];
  if (game.music?.length) rows.push(soundRow(sfx.music, t('settings.music')), musicRow());
  if (game.voice) rows.push(soundRow(sfx.speech, t('settings.voice')));
  return rows;
}

/** The Day / Night row. */
export function themeRow(): HTMLElement {
  const row = document.createElement('div');
  row.className = 'settings-row';
  row.append(themeToggle());
  return row;
}

/** Settings: sound volume, Dev mode toggle, account status, and testing tools. */
export function openSettings(backend: Backend) {
  const cleanups: (() => void)[] = [];
  const { body, close } = openModal(t('settings.title'), { className: 'settings-modal', onClose: () => cleanups.forEach((f) => f()) });
  const dev = backend.mode === 'dev';

  // ---- Sound effects, music and voice: each an on/off button beside its volume slider
  section(body, game.music?.length || game.voice ? t('settings.effects') : t('settings.sound')).append(soundRow());
  if (game.music?.length) section(body, t('settings.music')).append(soundRow(sfx.music), musicRow());
  const voice = game.voice;
  if (voice) {
    const sec = section(body, t('settings.voice'));
    sec.append(soundRow(sfx.speech));
    // The voice's language, apart from the text's.
    if (voice.languages.length > 1) {
      const select = document.createElement('select');
      select.className = 'settings-language-select';
      select.setAttribute('aria-label', t('settings.voiceLanguage'));
      const now = voiceLanguage();
      select.append(...voice.languages.map((o) => new Option(o.name, o.id, false, o.id === now)));
      select.addEventListener('change', () => setVoiceLanguage(select.value));
      sec.append(select);
    }
  }

  // ---- Look: Day / Night
  const look = section(body, t('settings.theme'));
  look.append(themeRow());

  // ---- Menu bar: bottom or top of the screen
  const bar = document.createElement('label');
  bar.className = 'settings-row settings-toggle';
  bar.innerHTML = `<span>${t('settings.navTop')}</span><input type="checkbox" role="switch" />`;
  const barBox = bar.querySelector('input')!;
  barBox.checked = navAtTop();
  barBox.addEventListener('change', () => setNavAtTop(barBox.checked));
  section(body, t('settings.nav')).append(bar);

  // ---- Language (games with more than one)
  const language = game.language;
  if (language && language.options.length > 1) {
    const lang = section(body, t('settings.language'));
    const select = document.createElement('select');
    select.className = 'settings-language-select';
    select.setAttribute('aria-label', t('settings.language'));
    select.append(...language.options.map((o) => new Option(o.name, o.id, false, o.id === language.current)));
    select.addEventListener('change', () => language.set(select.value));
    lang.append(select);
    note(lang, t('settings.reloads'));
  }

  // ---- Inventory: currencies and items (its own screen; back returns to where Settings was opened)
  const inventory = section(body, t('inventory.title'));
  inventory.append(
    button(t('inventory.open'), () => {
      const from = location.hash.replace(/^#/, '').split('?')[0] || '/';
      close();
      navigate(`/inventory?from=${encodeURIComponent(from)}`);
    }),
  );

  // ---- Dev mode (dev builds only)
  let devSection: HTMLElement | null = null;
  if (DEV_TOGGLE_AVAILABLE) {
    const mode = section(body, t('dev.title'));
    devSection = mode;
    const toggle = document.createElement('label');
    toggle.className = 'settings-row settings-toggle';
    toggle.innerHTML = `<span>${t('dev.mode')}</span><input type="checkbox" role="switch" />`;
    const box = toggle.querySelector('input')!;
    box.checked = dev;
    box.addEventListener('change', () => setDevMode(box.checked));
    mode.append(toggle);
    if (dev) {
      // Off: real prices and the free-pack timer, to test currency (still local and fake).
      const free = document.createElement('label');
      free.className = 'settings-row settings-toggle';
      free.innerHTML = `<span>${t('dev.freePacks')}</span><input type="checkbox" role="switch" />`;
      const freeBox = free.querySelector('input')!;
      freeBox.checked = devFreePacks();
      freeBox.addEventListener('change', () => setDevFreePacks(freeBox.checked));
      mode.append(free);
      if (backend.devGrantAllCards) {
        const result = document.createElement('p');
        result.className = 'modal-note';
        result.setAttribute('aria-live', 'polite');
        mode.append(
          button(t('dev.allCards'), async (b) => {
            b.disabled = true;
            try {
              const added = await backend.devGrantAllCards!();
              result.textContent = added
                ? t('dev.addedCopies', { n: added.toLocaleString() })
                : t('dev.allHave3');
            } catch (e) {
              result.textContent = e instanceof Error ? e.message : String(e);
            }
            b.disabled = false;
          }),
          result,
        );
      }
    }
    note(
      mode,
      dev ? t('dev.noteLocal') : ONLINE ? t('dev.noteOnline', { title: PLAYFAB_TITLE_ID }) : t('dev.noteOffline'),
    );
  }

  // ---- Account (a guest on a shared build has nothing to do here: no sign-in yet)
  // Sign in shows for admins only, and for a sign-in that expired (that player already has an account).
  // Never on CrazyGames: it's guests only there, with no way in for an admin either.
  const canSignIn = SIGN_IN_POSSIBLE && !onCrazyGames();
  const offerSignIn = canSignIn && (signInOffered() || backend.mode !== 'guest');
  const signIn = () => {
    close();
    openSignIn({ fromGuest: backend.mode === 'guest' });
  };
  if (canSignIn && !dev && !backend.account && !offerSignIn) {
    // The admin's way in on a device that hasn't signed in: seven taps on the title.
    let taps = 0;
    body.closest('.modal')?.querySelector('h2')?.addEventListener('click', () => {
      if (++taps >= 7) signIn();
    });
  }
  const account = dev || backend.account || offerSignIn ? section(body, dev ? t('settings.savedData') : t('account.title')) : null;
  if (!account) {
    /* no Account section */
  } else if (dev) {
    note(account, t('settings.savedHere'));
  } else if (!backend.account) {
    // A guest, or a sign-in that expired.
    note(
      account,
      backend.mode === 'guest'
        ? t('account.guestNote')
        : (backend.error ?? t('settings.signInToPlay')),
    );
    account.append(button(t('account.signIn'), signIn));
  } else {
    const status = document.createElement('p');
    status.className = 'modal-note';
    const who = `${backend.account.name} (${backend.account.provider === 'google' ? t('account.google') : t('account.email')})`;
    const render = () => {
      status.textContent =
        backend.status === 'ready' ? who : backend.status === 'loading' ? t('settings.connecting') : `${who} ${backend.error ?? ''}`;
    };
    render();
    cleanups.push(backend.onChange(render));
    account.append(status);
    // Player ID: useful for support and for assigning the PlayFab admin inventory item.
    if (playfab.playFabId) note(account, t('settings.playerId', { id: playfab.playFabId }));
    const buttons = document.createElement('div');
    buttons.className = 'settings-buttons';
    if (backend.status === 'error') buttons.append(button(t('settings.retry'), () => void backend.refresh()));
    buttons.append(
      button(t('account.signOut'), () => {
        playfab.logout();
        location.hash = '#/';
        location.reload();
      }),
    );
    account.append(buttons);
  }

  // ---- Feedback: a form in a new tab, no account needed
  const feedbackUrl = feedbackLink();
  if (feedbackUrl) {
    const feedback = section(body, t('settings.feedback'));
    const link = document.createElement('a');
    link.className = 'btn small new-tab';
    link.href = feedbackUrl;
    link.target = '_blank';
    link.rel = 'noopener';
    link.title = t('settings.newTab');
    link.innerHTML = `${html('settings.sendFeedback')} ${ICONS.newTab}`;
    feedback.append(link);
    note(feedback, t('settings.feedbackNote'));
  }

  // ---- Social pages, and the dev's other games
  if (game.socials?.length) section(body, t('settings.follow')).append(linkRow(game.socials));
  if (game.otherGames?.length && !onCrazyGames()) {
    const others = section(body, t('settings.otherGames'));
    for (const g of game.otherGames) {
      const el = document.createElement('div');
      el.className = 'other-game';
      if (g.icon) {
        const img = document.createElement('img');
        img.src = assetUrl(g.icon);
        img.alt = '';
        el.append(img);
      }
      const text = document.createElement('div');
      const name = document.createElement('strong');
      name.textContent = g.name;
      text.append(name);
      if (g.blurb) note(text, g.blurb);
      text.append(linkRow(g.links));
      el.append(text);
      others.append(el);
    }
  }

  // ---- Testing tools, grouped with Dev
  if (DEV_TOGGLE_AVAILABLE) {
    const tools = devSection!;
    const result = document.createElement('p');
    result.className = 'modal-note settings-result';
    // Paid currencies first (1,000), then earned ones (3,000), then a free pack.
    const grants: [CurrencyCode | 'free', number][] = [
      ...[...CURRENCIES].sort((a, b) => Number(b.paid) - Number(a.paid)).map((c): [CurrencyCode, number] => [c.code, c.paid ? 1000 : 3000]),
      ['free', 1],
      ...ITEMS.map((i): [string, number] => [i.id, 50]),
    ];
    const grantName = (code: string) => (code === 'free' ? t('dev.freePack') : ITEMS.some((i) => i.id === code) ? getItem(code).name : getCurrency(code).name);
    const buttons = document.createElement('div');
    buttons.className = 'settings-buttons';
    for (const [code, n] of grants.filter(([c]) => c !== 'free' || !backend.unlimitedPacks)) {
      buttons.append(
        button(`+${n.toLocaleString()} ${grantName(code)}`, async (b) => {
          b.disabled = true;
          try {
            await backend.devGrant(code, n);
            result.textContent = t('dev.added', { n: n.toLocaleString(), thing: grantName(code) });
          } catch (e) {
            result.textContent = e instanceof Error ? e.message : String(e);
          }
          b.disabled = false;
        }),
      );
    }
    if (backend.devReset) {
      let armed = false;
      const reset = button(t('dev.reset'), (b) => {
        if (!armed) {
          armed = true;
          b.textContent = t('dev.tapAgain');
          b.classList.add('primary');
          return;
        }
        backend.devReset!();
        close();
      });
      buttons.append(reset);
    }
    tools.append(buttons, result);
    if (!dev) note(tools, 'Needs --dev-tools=on.');
  }
}

/** Link buttons with an icon and a name; each opens in a new tab. */
function linkRow(links: GameLink[]): HTMLElement {
  const row = document.createElement('div');
  row.className = 'settings-buttons';
  for (const l of links) {
    const a = document.createElement('a');
    a.className = 'btn small link-btn';
    a.href = l.url;
    a.target = '_blank';
    a.rel = 'noopener';
    if (l.image) a.innerHTML = `<img src="${assetUrl(l.image)}" alt="" />`;
    else if (l.icon) a.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="${l.icon}"/></svg>`;
    a.append(l.name);
    row.append(a);
  }
  return row;
}

function section(parent: HTMLElement, title: string): HTMLElement {
  const s = document.createElement('section');
  s.className = 'settings-section';
  const h = document.createElement('h3');
  h.textContent = title;
  s.append(h);
  parent.append(s);
  return s;
}

function note(parent: HTMLElement, text: string) {
  const p = document.createElement('p');
  p.className = 'modal-note';
  p.textContent = text;
  parent.append(p);
}

function button(label: string, onClick: (b: HTMLButtonElement) => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'btn small';
  b.textContent = label;
  b.addEventListener('click', () => onClick(b));
  return b;
}
