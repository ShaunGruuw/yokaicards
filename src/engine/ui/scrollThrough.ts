/**
 * Scrolls a screen whose empty parts let the pointer through to the 3D canvas behind (Home and the
 * pack screen): the wheel, or dragging up and down with a finger, on the canvas scrolls `el`.
 * `ownWheel` says which wheel events the screen uses itself (e.g. Home's wheel over the packs turns the carousel).
 * Returns its clean-up.
 */
export function scrollThrough(el: HTMLElement, canvas: HTMLElement, ownWheel?: (e: WheelEvent) => boolean): () => void {
  let lastY: number | null = null;
  const onWheel = (e: WheelEvent) => {
    if (ownWheel?.(e)) return;
    el.scrollTop += e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * 16 : e.deltaY;
  };
  const onDown = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' && e.isPrimary) lastY = e.clientY;
  };
  const onMove = (e: PointerEvent) => {
    if (lastY === null || !e.isPrimary) return;
    el.scrollTop -= e.clientY - lastY;
    lastY = e.clientY;
  };
  const onUp = () => {
    lastY = null;
  };
  canvas.addEventListener('wheel', onWheel, { passive: true });
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  return () => {
    canvas.removeEventListener('wheel', onWheel);
    canvas.removeEventListener('pointerdown', onDown);
    canvas.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('pointerup', onUp);
    canvas.removeEventListener('pointercancel', onUp);
  };
}
