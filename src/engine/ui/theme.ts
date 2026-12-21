/**
 * Day / night theme. The theme is a data-theme attribute on <html>; all colours live in CSS variables
 * in style.css. Until the player picks one with the switch, it follows the browser or system setting
 * (dark gives night, anything else gives day).
 */
import { game } from '@game';
import { storageKey } from '../services/storage';

export type Theme = 'day' | 'night';

/** The player's own pick. Absent means "follow the system". */
const KEY = storageKey('themeChoice');
/** Before the theme followed the system, every visit saved one here, so only "day" was surely a pick. */
const OLD_KEY = storageKey('theme');
const META_COLORS: Record<Theme, string> = game.theme.metaColor;
const listeners = new Set<(t: Theme) => void>();

export function getTheme(): Theme {
  return document.documentElement.dataset.theme === 'day' ? 'day' : 'night';
}

function apply(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', META_COLORS[theme]);
  for (const l of listeners) l(theme);
}

/** The player picks a theme: it is saved and no longer follows the system. */
export function setTheme(theme: Theme) {
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    /* storage unavailable */
  }
  apply(theme);
}

function savedTheme(): Theme | null {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'day' || saved === 'night') return saved;
    if (localStorage.getItem(OLD_KEY) === 'day') return 'day';
  } catch {
    /* storage unavailable */
  }
  return null;
}

export function onThemeChange(fn: (t: Theme) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * A public file as a CSS `url(...)` for a CSS variable. The address has to be absolute: a relative one
 * in a variable resolves against the stylesheet, which in a build sits in /assets/.
 */
export function cssUrl(path: string): string {
  return `url("${new URL(import.meta.env.BASE_URL + path, document.baseURI).href}")`;
}

/** Applies the saved theme (or the system's) before anything renders, and points CSS at the game's background art. */
export function initTheme() {
  const root = document.documentElement.style;
  root.setProperty('--bg-portrait', cssUrl(game.theme.background.portrait));
  root.setProperty('--bg-landscape', cssUrl(game.theme.background.landscape));
  const dark = window.matchMedia?.('(prefers-color-scheme: dark)');
  apply(savedTheme() ?? (dark?.matches ? 'night' : 'day'));
  // Follow the system while the player has not picked a theme.
  dark?.addEventListener?.('change', (e) => {
    if (!savedTheme()) apply(e.matches ? 'night' : 'day');
  });
}
