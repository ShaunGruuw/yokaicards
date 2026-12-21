/** How far the mouse moves before a press counts as a drag instead of a click. */
const DRAG_START = 6;

/**
 * Lets a row that scrolls sideways be dragged with the mouse too (fingers already scroll it), and
 * marks which sides have more to see (`more-left` / `more-right`, for the faded edges in style.css).
 */
export function dragScroll(row: HTMLElement) {
  const overflows = () => row.scrollWidth > row.clientWidth + 1;

  const mark = () => {
    row.classList.toggle('more-left', row.scrollLeft > 2);
    row.classList.toggle('more-right', row.scrollLeft + row.clientWidth < row.scrollWidth - 2);
  };
  row.addEventListener('scroll', mark, { passive: true });
  // The children too: their widths change when the fonts arrive or a label changes.
  const sizes = new ResizeObserver(mark);
  sizes.observe(row);
  for (const child of row.children) sizes.observe(child);

  let press: { x: number; left: number } | null = null;
  let dragging = false;

  row.addEventListener('pointerdown', (e) => {
    dragging = false;
    // Dragging inside a text box selects its text.
    if (e.pointerType !== 'mouse' || e.button !== 0 || !overflows() || e.target instanceof HTMLInputElement) return;
    press = { x: e.clientX, left: row.scrollLeft };
  });
  row.addEventListener('pointermove', (e) => {
    if (!press) return;
    if (!(e.buttons & 1)) {
      press = null;
      return;
    }
    const dx = e.clientX - press.x;
    if (!dragging && Math.abs(dx) > DRAG_START) {
      dragging = true;
      row.setPointerCapture(e.pointerId);
    }
    if (dragging) row.scrollLeft = press.left - dx;
  });
  const release = () => (press = null);
  row.addEventListener('pointerup', release);
  row.addEventListener('pointercancel', release);

  // A menu normally opens as soon as the mouse goes down, so hold it back until we know it's a click.
  let heldMenu: HTMLSelectElement | null = null;
  row.addEventListener('mousedown', (e) => {
    heldMenu = press && e.target instanceof HTMLSelectElement && 'showPicker' in e.target ? e.target : null;
    if (heldMenu) e.preventDefault();
  });
  row.addEventListener(
    'click',
    (e) => {
      const menu = heldMenu;
      heldMenu = null;
      // Enter and Space also click (detail 0): those are never the end of a drag.
      if (dragging && e.detail > 0) {
        e.preventDefault();
        e.stopPropagation();
      } else if (menu && menu === e.target) {
        menu.focus();
        menu.showPicker();
      }
      dragging = false;
    },
    true,
  );
}
