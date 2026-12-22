import { game } from '@game';
import { html, t } from '../text';
import { cssUrl } from './theme';
import { sfx } from '../audio/sfx';
/**
 * Simple dialog over the current screen: title, Close button, scrolling body.
 * Closes on Close, Esc, or a tap on the dimmed backdrop. `sheet`: slides up from the bottom of the screen.
 */
export interface Modal {
  el: HTMLElement;
  body: HTMLElement;
  close(): void;
}

/** The dialog's close button: the game's picture (GameDef.theme.closeButton) or the word "Close". */
function closeButtonHtml(): string {
  const pic = game.theme.closeButton;
  if (!pic) return `<button type="button" class="btn small modal-close">${html('common.close')}</button>`;
  const style = `--close-pic:${cssUrl(pic.picture)};--close-lit:${cssUrl(pic.lit)}`.replace(/"/g, '&quot;');
  return `<button type="button" class="modal-close picture" style="${style}" aria-label="${t('common.close')}" title="${t('common.close')}"></button>`;
}

export function openModal(title: string, opts: { className?: string; sheet?: boolean; onClose?: () => void } = {}): Modal {
  const layer = document.createElement('div');
  layer.className = opts.sheet ? 'modal-layer sheet' : 'modal-layer';
  layer.innerHTML = `
    <div class="modal ${opts.className ?? ''}" role="dialog" aria-modal="true">
      <header class="modal-head">
        <h2 class="screen-title"></h2>
        ${closeButtonHtml()}
      </header>
      <div class="modal-body"></div>
    </div>
  `;
  const dialog = layer.querySelector<HTMLElement>('.modal')!;
  const heading = layer.querySelector('h2')!;
  heading.textContent = title;
  heading.id = `modal-${Math.random().toString(36).slice(2)}`;
  dialog.setAttribute('aria-labelledby', heading.id);

  const close = () => {
    if (!layer.isConnected) return;
    sfx.cue('modalClose');
    layer.remove();
    window.removeEventListener('keydown', onKey, true);
    opts.onClose?.();
  };
  const onKey = (e: KeyboardEvent) => {
    // Swallow keys so the screen underneath (carousel arrows etc.) doesn't react.
    e.stopPropagation();
    if (e.key === 'Escape') close();
  };
  layer.addEventListener('pointerdown', (e) => {
    if (e.target === layer) close();
  });
  layer.querySelector('.modal-close')!.addEventListener('click', close);
  window.addEventListener('keydown', onKey, true);
  document.getElementById('app')!.append(layer);
  sfx.cue('modalOpen');
  layer.querySelector<HTMLButtonElement>('.modal-close')!.focus({ preventScroll: true });
  return { el: dialog, body: layer.querySelector('.modal-body')!, close };
}

/**
 * A yes/no question in the game's own window. Use it instead of the browser's confirm(), which a
 * game must never show. Resolves true for yes; No, the close button or a tap outside are no.
 */
export function askYesNo(title: string, question: string, labels: { yes: string; no: string }): Promise<boolean> {
  return new Promise((resolve) => {
    let answer = false;
    const modal = openModal(title, { className: 'ask-modal', onClose: () => resolve(answer) });
    modal.body.innerHTML = `
      <p></p>
      <div class="ask-buttons">
        <button type="button" class="btn small" data-no></button>
        <button type="button" class="btn primary" data-yes></button>
      </div>`;
    modal.body.querySelector('p')!.textContent = question;
    const yes = modal.body.querySelector<HTMLButtonElement>('[data-yes]')!;
    const no = modal.body.querySelector<HTMLButtonElement>('[data-no]')!;
    yes.textContent = labels.yes;
    no.textContent = labels.no;
    yes.addEventListener('click', () => {
      answer = true;
      modal.close();
    });
    no.addEventListener('click', () => modal.close());
    no.focus({ preventScroll: true });
  });
}
