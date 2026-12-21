/** A long page: more than this many screens of scrolling below the first one. */
const LONG_PAGE = 1.5;
/** How long the tab stays after the page stops moving (ms). */
const HIDE_AFTER = 1400;

/**
 * A tab on the right edge of a long page that can be dragged to move through it quickly, like a
 * scroll bar a finger can hold. It slides in while the page scrolls and fades after. Returns its
 * clean-up.
 */
export function fastScroll(el: HTMLElement): () => void {
  const track = document.createElement('div');
  track.className = 'fast-scroll';
  track.setAttribute('aria-hidden', 'true');
  const thumb = document.createElement('div');
  thumb.className = 'fast-scroll-thumb';
  thumb.innerHTML = '<span></span><span></span><span></span>';
  track.append(thumb);
  el.after(track);

  const room = () => el.scrollHeight - el.clientHeight;
  const isLong = () => room() > el.clientHeight * LONG_PAGE;

  let hideTimer = 0;
  let drag: { id: number; grab: number } | null = null;

  const place = () => {
    const max = room();
    const travel = track.clientHeight - thumb.offsetHeight;
    const p = max > 0 ? Math.min(1, Math.max(0, el.scrollTop / max)) : 0;
    thumb.style.transform = `translateY(${p * travel}px)`;
  };
  const hideLater = () => {
    window.clearTimeout(hideTimer);
    hideTimer = window.setTimeout(() => {
      if (!drag && !thumb.matches(':hover')) track.classList.remove('show');
    }, HIDE_AFTER);
  };
  const onScroll = () => {
    place();
    if (!isLong()) {
      track.classList.remove('show');
      return;
    }
    track.classList.add('show');
    hideLater();
  };
  el.addEventListener('scroll', onScroll, { passive: true });

  // Cards load, filters change and the window turns: the page's length follows.
  const sizes = new ResizeObserver(() => {
    if (!isLong()) track.classList.remove('show');
    place();
  });
  sizes.observe(el);
  for (const child of el.children) if (child !== track) sizes.observe(child);

  thumb.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !track.classList.contains('show')) return;
    e.preventDefault();
    e.stopPropagation();
    thumb.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, grab: e.clientY - thumb.getBoundingClientRect().top };
    track.classList.add('dragging');
    window.clearTimeout(hideTimer);
  });
  thumb.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const box = track.getBoundingClientRect();
    const travel = box.height - thumb.offsetHeight;
    if (travel <= 0) return;
    const p = Math.min(1, Math.max(0, (e.clientY - box.top - drag.grab) / travel));
    el.scrollTop = p * room();
  });
  const release = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    track.classList.remove('dragging');
    hideLater();
  };
  thumb.addEventListener('pointerup', release);
  thumb.addEventListener('pointercancel', release);
  thumb.addEventListener('pointerleave', () => track.classList.contains('show') && hideLater());

  place();
  return () => {
    window.clearTimeout(hideTimer);
    sizes.disconnect();
    el.removeEventListener('scroll', onScroll);
    track.remove();
  };
}

/**
 * Gives every `.screen` put into `root` a fast-scroll tab (it only shows on long pages), and takes it
 * away when the screen goes.
 */
export function autoFastScroll(root: HTMLElement) {
  const attached = new Map<HTMLElement, () => void>();
  const watch = new MutationObserver((changes) => {
    for (const change of changes) {
      for (const node of change.removedNodes) {
        const off = node instanceof HTMLElement ? attached.get(node) : undefined;
        if (off) {
          off();
          attached.delete(node as HTMLElement);
        }
      }
      for (const node of change.addedNodes) {
        if (node instanceof HTMLElement && node.classList.contains('screen') && !attached.has(node)) {
          attached.set(node, fastScroll(node));
        }
      }
    }
  });
  watch.observe(root, { childList: true });
}
