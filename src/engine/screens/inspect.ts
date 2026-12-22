import * as THREE from 'three';
import gsap from 'gsap';
import { createCardObject, type CardObject } from '../cards/cardMesh';
import { faceIsGlass, getCardFace } from '../cards/faceRenderer';
import { foilStrength, sideColor } from '../data/rarities';
import type { CardDef } from '../data/types';
import type { AppContext } from '../context';
import { markButton } from '../ui/markButton';
import { shareButton } from '../ui/shareCard';
import { html } from '../text';

const BASE_SCALE = 1.35;
const MIN_ZOOM = 0.8;
const MAX_ZOOM = 2.2;

/**
 * Full-screen 3D view of one card. Drag to turn it (it settles on its front or back),
 * mouse wheel or pinch to zoom, tap outside / Esc / Close to dismiss.
 */
export class CardInspector {
  private layer: HTMLElement | null = null;
  private card: CardObject | null = null;
  private cleanups: (() => void)[] = [];
  private token = 0;

  // Rotation state (radians) and velocity (radians/s).
  private rotY = 0;
  private rotX = 0;
  private velY = 0;
  private velX = 0;
  private zoom = 1;
  private dragging = false;

  constructor(private ctx: AppContext) {}

  /** Opens the viewer; `extra` (e.g. an upgrade panel) is shown under the card. */
  async open(def: CardDef, extra?: HTMLElement) {
    this.close();
    const token = ++this.token;
    const stage = this.ctx.stage;

    const layer = document.createElement('div');
    layer.className = 'inspect-layer';
    layer.innerHTML = `
      <button type="button" class="btn small inspect-close">${html('common.close')}</button>
      <p class="inspect-hint">${html('inspect.hint')}</p>
    `;
    layer.querySelector('.inspect-close')!.addEventListener('click', () => this.close());
    layer.append(shareButton('inspect-share', () => def));
    if (this.ctx.backend.state.owned[def.id]) {
      const heart = markButton(this.ctx.marks, 'favourites', def.id, 'inspect-heart');
      layer.append(heart.el);
      this.cleanups.push(heart.dispose);
    }
    if (extra) {
      extra.classList.add('inspect-extra');
      layer.append(extra);
    }
    this.ctx.root.append(layer);
    this.layer = layer;
    stage.setInFront(true);

    const face = await getCardFace(def);
    if (token !== this.token) return;

    const obj = createCardObject(face, this.ctx.cardBack, this.ctx.anisotropy, sideColor(def.rarity), foilStrength(def.rarity), { glass: faceIsGlass(def), clearBack: true });
    this.card = obj;
    this.rotY = -0.5;
    this.rotX = 0.15;
    this.velY = this.velX = 0;
    this.zoom = 1;
    obj.group.position.set(0, 0, 0.4);
    obj.group.scale.setScalar(BASE_SCALE * 0.6);
    stage.scene.add(obj.group);
    gsap.to(obj.group.scale, { x: BASE_SCALE, y: BASE_SCALE, z: BASE_SCALE, duration: 0.4, ease: 'back.out(1.6)' });

    this.bindInput();
    this.cleanups.push(stage.onFrame((dt) => this.frame(dt)));
  }

  close() {
    this.token++;
    for (const c of this.cleanups) c();
    this.cleanups = [];
    if (this.card) {
      gsap.killTweensOf(this.card.group.scale);
      this.card.dispose();
      this.card = null;
    }
    this.layer?.remove();
    this.layer = null;
    this.ctx.stage.setInFront(false);
  }

  private frame(dt: number) {
    const g = this.card?.group;
    if (!g) return;
    if (!this.dragging) {
      // Coast, then settle on whichever side (front or back) is facing the camera.
      this.rotY += this.velY * dt;
      this.rotX += this.velX * dt;
      const decay = Math.exp(-dt * 4);
      this.velY *= decay;
      this.velX *= decay;
      if (Math.abs(this.velY) < 1.5) {
        const target = Math.round(this.rotY / Math.PI) * Math.PI;
        this.rotY += (target - this.rotY) * Math.min(1, dt * 5);
      }
      this.rotX += (0 - this.rotX) * Math.min(1, dt * 5);
    }
    g.rotation.set(this.rotX, this.rotY, 0);
    const s = BASE_SCALE * this.zoom;
    if (!gsap.isTweening(g.scale)) g.scale.setScalar(s);
  }

  private hitsCard(clientX: number, clientY: number): boolean {
    const g = this.card?.group;
    if (!g) return false;
    const rect = this.ctx.stage.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.ctx.stage.camera);
    return ray.intersectObject(g, true).length > 0;
  }

  private bindInput() {
    const canvas = this.ctx.stage.canvas;
    const pointers = new Map<number, { x: number; y: number }>();
    let last = { x: 0, y: 0, t: 0 };
    let start = { x: 0, y: 0, t: 0, onCard: false };
    let pinchStart = 0;
    let zoomStart = 1;

    const pinchDistance = () => {
      const [a, b] = [...pointers.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };

    const onDown = (e: PointerEvent) => {
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        pinchStart = pinchDistance();
        zoomStart = this.zoom;
        return;
      }
      this.dragging = true;
      this.velX = this.velY = 0;
      last = { x: e.clientX, y: e.clientY, t: performance.now() };
      start = { ...last, onCard: this.hitsCard(e.clientX, e.clientY) };
    };

    const onMove = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        this.zoom = THREE.MathUtils.clamp(zoomStart * (pinchDistance() / Math.max(1, pinchStart)), MIN_ZOOM, MAX_ZOOM);
        return;
      }
      if (!this.dragging) return;
      const now = performance.now();
      const dt = Math.max(1, now - last.t) / 1000;
      const dx = e.clientX - last.x;
      const dy = e.clientY - last.y;
      const k = 0.0105;
      this.rotY += dx * k;
      this.rotX = THREE.MathUtils.clamp(this.rotX + dy * k * 0.7, -0.8, 0.8);
      this.velY = this.velY * 0.5 + ((dx * k) / dt) * 0.5;
      this.velX = this.velX * 0.5 + ((dy * k * 0.7) / dt) * 0.5;
      last = { x: e.clientX, y: e.clientY, t: now };
    };

    const onUp = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size > 0) return;
      this.dragging = false;
      // Ignore stale velocity if the pointer paused before release.
      if (performance.now() - last.t > 80) this.velX = this.velY = 0;
      const moved = Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8;
      if (!moved && !start.onCard) this.close();
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      this.zoom = THREE.MathUtils.clamp(this.zoom * Math.exp(-e.deltaY * 0.0015), MIN_ZOOM, MAX_ZOOM);
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') this.close();
      else if (e.key === 'ArrowLeft') this.velY -= 6;
      else if (e.key === 'ArrowRight') this.velY += 6;
    };

    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKey);
    this.cleanups.push(() => {
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKey);
    });
  }
}
