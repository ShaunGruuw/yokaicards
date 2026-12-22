import { game } from '@game';
import { sfx } from '../audio/sfx';
import { navigate } from '../router';
import type { Backend } from '../services/Backend';
import { ICONS } from './icons';
import { openSettings } from './settings';
import { isHidden, onOnboardingChange } from './onboarding';
import { t } from '../text';
import { storageKey } from '../services/storage';

/** The player's own pick in Settings: the bar at the top of the screen instead of the bottom. */
const TOP_KEY = storageKey('navTop');
let atTop = false;
try {
  atTop = localStorage.getItem(TOP_KEY) === '1';
} catch {
  /* storage unavailable */
}
let placeNav = () => {};

export const navAtTop = () => atTop;

export function setNavAtTop(top: boolean) {
  atTop = top;
  try {
    localStorage.setItem(TOP_KEY, top ? '1' : '0');
  } catch {
    /* storage unavailable */
  }
  placeNav();
}

/**
 * Navigation bar (at the bottom, or the top if the player picks that in Settings) on every screen except the pack opening and deck builder: Home, Gallery,
 * Decks (games with decks), the game's own tabs, Settings.
 * The current screen's tab is highlighted (from body[data-screen]).
 */
export function mountBottomNav(root: HTMLElement, backend: Backend) {
  const nav = document.createElement('nav');
  nav.className = 'bottom-nav';
  nav.setAttribute('aria-label', t('nav.main'));
  const tab = (key: string, label: string, icon: string, onClick: () => void) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'bottom-tab';
    b.dataset.tab = key;
    b.innerHTML = `${icon}<span>${label}</span>`;
    b.addEventListener('click', () => {
      sfx.unlock();
      sfx.cue('tab');
      onClick();
    });
    return b;
  };
  const tabs = [tab('home', t('nav.home'), ICONS.home, () => navigate('/')), tab('gallery', t('nav.gallery'), ICONS.gallery, () => navigate('/gallery'))];
  if (game.features.decks) tabs.push(tab('decks', t('nav.decks'), ICONS.decks, () => navigate('/decks')));
  const centre: HTMLButtonElement[] = [];
  for (const s of game.screens ?? []) {
    if (!s.tab) continue;
    const b = tab(s.route.replace(/^\//, ''), s.tab.label, s.tab.icon, () => navigate(s.route));
    if (s.tab.center) {
      b.classList.add('center');
      centre.push(b);
    } else tabs.push(b);
  }
  tabs.push(tab('settings', t('nav.settings'), ICONS.settings, () => openSettings(backend)));
  // A game's centre tab (e.g. Battle) sits in the middle of the bar, styled like the others.
  tabs.splice(Math.ceil(tabs.length / 2), 0, ...centre);
  nav.append(...tabs);
  // Tabs a first-time player hasn't unlocked yet stay hidden (GameDef.onboarding).
  const syncHidden = () => {
    for (const b of tabs) b.hidden = isHidden(`tab-${b.dataset.tab}`);
  };
  onOnboardingChange(syncHidden);
  syncHidden();
  const tabKeys = new Set([...nav.querySelectorAll<HTMLElement>('.bottom-tab')].map((b) => b.dataset.tab));
  root.append(nav);

  // Highlight the current tab; the pack screens count as Home.
  const sync = () => {
    const screen = document.body.dataset.screen ?? 'home';
    const active = screen === 'deck' ? 'decks' : tabKeys.has(screen) && screen !== 'settings' ? screen : 'home';
    nav.querySelectorAll<HTMLButtonElement>('.bottom-tab').forEach((b) => {
      const on = b.dataset.tab === active;
      b.classList.toggle('active', on);
      if (on) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
  };
  // body.nav-on-top moves the bar and makes room for it (style.css). Only while the bar shows: some
  // screens hide it, and those keep their full height.
  placeNav = () => {
    const on = atTop && getComputedStyle(nav).display !== 'none';
    if (document.body.classList.contains('nav-on-top') === on) return;
    document.body.classList.toggle('nav-on-top', on);
    // Screens measure their layout when they open, so have them (and the 3D view) measure again.
    window.dispatchEvent(new Event('resize'));
  };
  placeNav();
  new MutationObserver(placeNav).observe(document.body, { attributes: true, attributeFilter: ['data-screen', 'class'] });

  // Follow body[data-screen], which the router sets on every screen change (including the first,
  // which happens after this bar is built, so a reload on #/gallery highlights Gallery).
  new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['data-screen'] });
  sync();
}
