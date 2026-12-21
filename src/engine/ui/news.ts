import { game } from '@game';
import { playfab } from '../services/playfab/client';
import { openModal } from './modal';
import { storageKey } from '../services/storage';
import { lang, t } from '../text';

/**
 * News from the dev: PlayFab Title News (Game Manager → Content → Title News), fetched for signed-in
 * players and cached on the device, so guests see the posts from their last sign-in. With nothing
 * cached, a built-in welcome post is shown.
 */

interface NewsPost {
  id: string;
  /** ms since epoch. */
  at: number;
  title: string;
  body: string;
}

const CACHE_KEY = storageKey('news');
const SEEN_KEY = storageKey('news-seen');

const FALLBACK: NewsPost[] = [
  {
    id: 'welcome',
    at: 0,
    ...game.welcomeNews,
  },
];

function load(): NewsPost[] {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    const posts = raw ? (JSON.parse(raw) as NewsPost[]) : [];
    return posts.length ? posts : FALLBACK;
  } catch {
    return FALLBACK;
  }
}

function store(posts: NewsPost[]) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(posts));
  } catch {
    /* storage unavailable */
  }
}

let posts: NewsPost[] = load();
const listeners = new Set<() => void>();

/** Fetches the latest posts (signed in only); quietly keeps the cache on failure. */
export async function refreshNews() {
  if (!playfab.loggedIn) return;
  try {
    const r = await playfab.call<{ News?: { NewsId: string; Timestamp: string; Title: string; Body: string }[] }>('Client/GetTitleNews', { Count: 20 });
    const fresh = (r.News ?? []).map((n) => ({ id: n.NewsId, at: Date.parse(n.Timestamp) || 0, title: n.Title, body: n.Body }));
    if (fresh.length) {
      posts = fresh.sort((a, b) => b.at - a.at);
      store(posts);
      listeners.forEach((cb) => cb());
    }
  } catch (e) {
    console.warn('[news]', e);
  }
}

function lastSeen(): number {
  try {
    return Number(localStorage.getItem(SEEN_KEY)) || 0;
  } catch {
    return 0;
  }
}

/** True when there's a post newer than the last time News was opened. */
export function hasUnreadNews(): boolean {
  const newest = posts[0]?.at ?? 0;
  return newest > lastSeen() || (newest === 0 && lastSeen() === 0);
}

export function onNewsChange(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function openNews() {
  const { body } = openModal(t('news.title'), { className: 'news-modal' });
  for (const p of posts) {
    const article = document.createElement('article');
    article.className = 'news-post';
    const h = document.createElement('h3');
    h.textContent = p.title;
    const date = document.createElement('time');
    date.className = 'news-date';
    if (p.at) {
      date.dateTime = new Date(p.at).toISOString();
      date.textContent = new Date(p.at).toLocaleDateString(lang(), { year: 'numeric', month: 'short', day: 'numeric' });
    }
    const text = document.createElement('p');
    text.className = 'news-body';
    text.textContent = p.body;
    article.append(h, date, text);
    body.append(article);
  }
  try {
    localStorage.setItem(SEEN_KEY, String(Math.max(Date.now(), posts[0]?.at ?? 0)));
  } catch {
    /* storage unavailable */
  }
  listeners.forEach((cb) => cb());
}
