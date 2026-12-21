import { game } from '@game';
import { html, t } from '../text';
import { cssUrl } from './theme';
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
  layer.querySelector<HTMLButtonElement>('.modal-close')!.focus({ preventScroll: true });
  return { el: dialog, body: layer.querySelector('.modal-body')!, close };
}
