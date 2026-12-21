import { muteButton, themeToggle } from './widgets';
import { markIcon } from './markButton';
import { shareButton } from './shareCard';
import type { CardDef } from '../data/types';
import { html, t } from '../text';

/**
 * HTML overlay for the opening screen: pack counter, hints, skip, share, NEW badge.
 * No Home button: once you're opening packs you finish (or Skip) before leaving.
 */
export class OpeningHud {
  readonly el = document.createElement('div');
  private packCounter = document.createElement('div');
  private hint = document.createElement('div');
  private skipBtn = document.createElement('button');
  private newBadge = document.createElement('div');
  private shareBtn: HTMLButtonElement;

  constructor(container: HTMLElement, onSkip: () => void, shownCard: () => CardDef | null) {
    this.el.className = 'hud';
    const top = document.createElement('div');
    top.className = 'topbar';
    this.packCounter.className = 'pill';
    this.packCounter.hidden = true;
    const spacer = document.createElement('span');
    spacer.className = 'topbar-spacer';
    top.append(this.packCounter, spacer, themeToggle(), muteButton());

    this.hint.className = 'hint';
    this.skipBtn.className = 'btn small skip';
    this.skipBtn.type = 'button';
    this.skipBtn.textContent = t('hud.skip');
    this.skipBtn.hidden = true;
    this.skipBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      onSkip();
    });
    this.newBadge.className = 'new-badge';
    this.newBadge.textContent = t('common.new');

    this.shareBtn = shareButton('hud-share', shownCard);
    this.shareBtn.hidden = true;

    this.el.append(top, this.hint, this.newBadge, this.shareBtn, this.skipBtn);
    container.append(this.el);
  }

  remove() {
    this.el.remove();
  }

  /** Hides the in-opening bits (hint, skip, share, badge, counter) before the recap is shown. */
  clearForRecap() {
    this.setHint(null);
    this.setSkipVisible(false);
    this.setShareVisible(false);
    this.setNewBadge(false);
    this.packCounter.hidden = true;
  }

  setPackCounter(current: number, total: number) {
    this.packCounter.hidden = total <= 1;
    this.packCounter.textContent = t('hud.pack', { current, total });
  }

  setHint(text: string | null) {
    this.hint.style.opacity = text ? '1' : '0';
    if (text) this.hint.textContent = text;
  }

  /** Brief full-screen wash of colour (big pulls). Skipped with reduced motion. */
  flash(color: string, strength: number) {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const f = document.createElement('div');
    f.className = 'screen-flash';
    f.style.background = `radial-gradient(circle at 50% 45%, ${color}, transparent 70%)`;
    this.el.append(f);
    f.animate([{ opacity: strength }, { opacity: 0 }], { duration: 650, easing: 'ease-out' }).finished.finally(() => f.remove());
  }

  /** Opening failed: a message and a way home, over everything else. */
  showError(message: string, onHome: () => void) {
    const panel = document.createElement('div');
    panel.className = 'hud-error';
    panel.setAttribute('role', 'alert');
    panel.innerHTML = `<h2 class="screen-title">${html('hud.errorTitle')}</h2><p></p><button type="button" class="btn primary">‹ ${html('common.home')}</button>`;
    panel.querySelector('p')!.textContent = message;
    const btn = panel.querySelector('button')!;
    btn.addEventListener('click', onHome);
    this.el.append(panel);
    btn.focus({ preventScroll: true });
  }

  setSkipVisible(v: boolean) {
    this.skipBtn.hidden = !v;
  }

  /** Called every frame, so it only touches the DOM when something changed. */
  setShareVisible(v: boolean) {
    if (this.shareBtn.hidden === v) this.shareBtn.hidden = !v;
  }

  /** Show/hide the NEW badge; y is the screen position of the card's top edge. `wished`: the card was on the wishlist. */
  setNewBadge(show: boolean, y = 0, wished = false) {
    // Called every frame: only touch the DOM when something changed, and move the badge with
    // `translate` (compositor only) rather than `top` (which would re-run layout).
    if (show !== this.badgeShown) {
      this.badgeShown = show;
      this.newBadge.classList.toggle('show', show);
      if (show) {
        this.newBadge.textContent = t('common.new');
        if (wished) {
          this.newBadge.innerHTML = markIcon('wishlist', true);
          this.newBadge.append(t('marks.wishCame'));
        }
      }
    }
    const top = Math.round(Math.max(8, y - 34));
    if (show && top !== this.badgeTop) {
      this.badgeTop = top;
      this.newBadge.style.translate = `0 ${top}px`;
    }
  }
  private badgeShown = false;
  private badgeTop = -1;
}
