/** Fastest fling, radians/s — a hard flick turns it about one and a half times. */
const MAX_SPEED = 9;
const clamp = (v: number, max: number) => Math.max(-max, Math.min(max, v));

/**
 * Turn-it-with-your-finger rotation around one axis: follows a horizontal drag, coasts with the
 * release speed, then settles on whichever side (front or back) ended up facing the camera.
 */
export class Spinner {
  /** Current angle (radians). 0 = front, ±π = back. */
  angle = 0;
  private velocity = 0;
  private dragging = false;
  private lastX = 0;
  private lastT = 0;
  /** Radians per pixel dragged. */
  constructor(private sensitivity = 0.011) {}

  get isDragging() {
    return this.dragging;
  }

  /** True when the back is the side facing the camera. */
  get showingBack() {
    return Math.abs(Math.round(this.angle / Math.PI)) % 2 === 1;
  }

  /** True when resting (front or back facing), i.e. not mid-turn. */
  get settled() {
    const off = this.angle - Math.round(this.angle / Math.PI) * Math.PI;
    return Math.abs(off) < 0.35 && Math.abs(this.velocity) < 1 && !this.dragging;
  }

  /** True when settled close enough to the front for normal interaction. */
  get facingFront() {
    const a = ((this.angle % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
    return Math.abs(a) < 0.35 && Math.abs(this.velocity) < 1;
  }

  start(x: number) {
    this.dragging = true;
    this.velocity = 0;
    this.lastX = x;
    this.lastT = performance.now();
  }

  move(x: number) {
    if (!this.dragging) return;
    const now = performance.now();
    const dt = Math.max(1, now - this.lastT) / 1000;
    const d = (x - this.lastX) * this.sensitivity;
    this.angle += d;
    this.velocity = clamp(this.velocity * 0.5 + (d / dt) * 0.5, MAX_SPEED);
    this.lastX = x;
    this.lastT = now;
  }

  end() {
    if (!this.dragging) return;
    this.dragging = false;
    // A pause before letting go means no fling.
    if (performance.now() - this.lastT > 80) this.velocity = 0;
  }

  /** Give it a push (keyboard / buttons). */
  nudge(v: number) {
    this.velocity += v;
  }

  update(dt: number) {
    if (this.dragging) return;
    this.angle += this.velocity * dt;
    this.velocity *= Math.exp(-dt * 5.5);
    if (Math.abs(this.velocity) < 2.2) {
      const target = Math.round(this.angle / Math.PI) * Math.PI;
      this.angle += (target - this.angle) * Math.min(1, dt * 6);
      if (Math.abs(this.velocity) < 0.05) this.velocity = 0;
    }
  }
}
