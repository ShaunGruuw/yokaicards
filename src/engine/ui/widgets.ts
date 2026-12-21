import { sfx, type Channel } from '../audio/sfx';
import { game } from '@game';
import { assetUrl } from '../cards/faceRenderer';
import { getTheme, onThemeChange, setTheme } from './theme';
import { t } from '../text';

// Material "VolumeUp" / "VolumeOff" (same icons as Yokai Idle's sound toggle), drawn in the text colour.
const SOUND_ON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/></svg>`;
const SOUND_OFF = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3 3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4 9.91 6.09 12 8.18V4z"/></svg>`;

/**
 * Sound on/off toggle (speaker icon). Without a channel (every screen's top bar) it turns everything
 * off or on: sound effects, music and voice; it shows off only when all three are off.
 */
export function muteButton(ch?: Channel): HTMLButtonElement {
  const channels = ch ? [ch] : [sfx.effects, sfx.music, sfx.speech];
  const isMuted = () => channels.every((c) => c.muted);
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn small icon-btn sound-btn';
  const render = () => {
    const muted = isMuted();
    btn.innerHTML = muted ? SOUND_OFF : SOUND_ON;
    const label = muted ? t('sound.offTurnOn') : t('sound.onTurnOff');
    btn.setAttribute('aria-label', label);
    btn.title = muted ? t('sound.off') : t('sound.on');
    btn.setAttribute('aria-pressed', String(!muted));
  };
  btn.addEventListener('click', () => {
    sfx.unlock();
    const mute = !isMuted();
    for (const c of channels) c.setMuted(mute);
    render();
  });
  render();
  return btn;
}

/**
 * Day / night switch: a pill track with the game's sun or moon icon riding on the handle, which
 * rolls across when toggled.
 */
export function themeToggle(): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'theme-switch';
  btn.innerHTML = `<span class="theme-switch-handle"><img alt="" /></span>`;
  const img = btn.querySelector('img')!;
  const render = () => {
    const theme = getTheme();
    btn.dataset.mode = theme;
    img.src = assetUrl(game.theme.switchIcons[theme === 'day' ? 'day' : 'night']);
    btn.setAttribute('aria-label', theme === 'day' ? t('theme.toNight') : t('theme.toDay'));
    btn.setAttribute('aria-pressed', String(theme === 'night'));
  };
  btn.addEventListener('click', () => setTheme(getTheme() === 'day' ? 'night' : 'day'));
  // Stay in sync if another toggle (or anything else) changes the theme; stop when removed.
  const off = onThemeChange(() => (btn.isConnected ? render() : off()));
  render();
  return btn;
}

export function backButton(label: string, onClick: () => void): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn small';
  btn.textContent = `‹ ${label}`;
  btn.addEventListener('click', onClick);
  return btn;
}
