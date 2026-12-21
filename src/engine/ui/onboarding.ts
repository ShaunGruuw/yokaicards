/**
 * First-time player steps (GameDef.onboarding): which parts of the UI are held back right now.
 *
 * The step is worked out from the player's save (packs opened, saved flags) whenever it changes.
 * Hidden parts are marked on <body> as `hide-<part>` classes (style.css hides them) and read by the
 * screens that need to act differently (Home's single pack, the bottom bar's tabs).
 */
import { game } from '@game';
import type { Onboarding } from '../data/game';
import type { Backend } from '../services/Backend';

let current: Onboarding | null = null;
const listeners = new Set<() => void>();

/** The current step, or null when the game has no onboarding or the player is past it all. */
export function onboarding(): Onboarding | null {
  return current;
}

export function isHidden(part: string): boolean {
  return !!current?.hide.includes(part);
}

export function onOnboardingChange(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Follows the player's save from now on (called once at start-up). */
export function startOnboarding(backend: Backend) {
  if (!game.onboarding) return;
  const update = () => {
    // Wait for the save to load, so a returning player never sees the first steps flash by.
    if (backend.status !== 'ready') return;
    const next = game.onboarding!({ packsOpened: backend.state.packsOpened, flags: backend.state.flags ?? [] });
    const changed = JSON.stringify(next) !== JSON.stringify(current);
    current = next;
    if (!changed) return;
    const body = document.body;
    for (const c of [...body.classList]) if (c.startsWith('hide-')) body.classList.remove(c);
    for (const part of next.hide) body.classList.add(`hide-${part}`);
    body.dataset.onboarding = next.step;
    for (const l of listeners) l();
  };
  backend.onChange(update);
  update();
}
