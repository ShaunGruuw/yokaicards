import { game } from '@game';
import { lang } from '../text';

/** "Android", "iOS", "Windows"… or "other": enough to tell where a bug happened. */
function device(): string {
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return 'Android';
  // An iPad says it's a Mac, but has a touch screen.
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) return 'iOS';
  if (/Windows/i.test(ua)) return 'Windows';
  if (/Macintosh/i.test(ua)) return 'Mac';
  return /Linux|CrOS/i.test(ua) ? 'Linux' : 'other';
}

/**
 * The game's feedback form (GameDef.feedback), with its version question filled in:
 * "0.1.0 a6631a4 · example.com · Android · 390x844 · en". `extra` is added to the end (a battle's
 * seed). The player sees all of it on the form and can change it. Null: the game has no form.
 */
export function feedbackLink(extra?: string): string | null {
  if (!game.feedback) return null;
  const url = new URL(game.feedback.url);
  const details = [import.meta.env.VITE_BUILD, location.hostname, device(), `${innerWidth}x${innerHeight}`, lang(), extra];
  url.searchParams.set(game.feedback.versionField, details.filter(Boolean).join(' · '));
  return url.href;
}
