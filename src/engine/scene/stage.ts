import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

/** World-space area that must always be visible (portrait 9:16-ish stage). */
const VIEW_W = 3.55;
const VIEW_H = 6.7;
const FOV = 32;

/**
 * Render-resolution steps (pixel ratio) tried in turn while the frame rate stays low. Never below 1:
 * under the screen's own resolution card text turns to mush.
 */
const QUALITY_STEPS = [2, 1.5, 1.25, 1];
/** Average frame time above this (≈ under 48 fps) over a sample window counts as slow. */
const SLOW_FRAME = 1 / 48;
/** Seconds of frames averaged per sample. */
const SAMPLE_WINDOW = 1.5;
/** Single frames longer than this are hitches (tab switch, image decode), not steady load. */
const HITCH = 0.25;

/** Renderer, camera and frame loop. The camera distance is fitted so the stage always fits the screen. */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100);
  readonly canvas: HTMLCanvasElement;
  private frameCallbacks: ((dt: number, t: number) => void)[] = [];
  private timer = new THREE.Timer();
  private raycaster = new THREE.Raycaster();
  /** Current render pixel ratio; lowered automatically on machines that can't keep up. */
  private pixelRatio = Math.min(window.devicePixelRatio, 2);
  private perf = { time: 0, frames: 0, slowSamples: 0 };
  /** Canvas size in CSS pixels (it always fills the window), cached so per-frame maths needs no layout. */
  private size = { w: window.innerWidth, h: window.innerHeight };

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Neutral keeps the pack art's colours close to the source (ACES washes them out).
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.canvas = this.renderer.domElement;
    this.canvas.className = 'stage';
    container.append(this.canvas);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Key light from the lower right, so its highlight on the pack sits off to the side and low,
    // not across the faces in the art.
    const key = new THREE.DirectionalLight(0xffffff, 1.1);
    key.position.set(5, -3, 3);
    this.scene.add(key, new THREE.AmbientLight(0xffffff, 0.35));

    window.addEventListener('resize', () => this.resize());
    this.resize();

    this.renderer.setAnimationLoop((time) => {
      this.timer.update(time);
      const raw = this.timer.getDelta();
      const dt = Math.min(raw, 0.05);
      const t = this.timer.getElapsed();
      this.trackPerformance(raw);
      for (const cb of this.frameCallbacks) cb(dt, t);
      this.renderer.render(this.scene, this.camera);
    });
  }

  /**
   * Adaptive quality: if frames stay slow for two samples in a row, render at the next lower
   * resolution and turn off costly CSS effects (body.low-power). Never steps back up, so it
   * doesn't flicker between levels.
   */
  private trackPerformance(dt: number) {
    if (dt <= 0 || dt > HITCH) return;
    const p = this.perf;
    p.time += dt;
    p.frames++;
    if (p.time < SAMPLE_WINDOW) return;
    const slow = p.time / p.frames > SLOW_FRAME;
    p.slowSamples = slow ? p.slowSamples + 1 : 0;
    p.time = 0;
    p.frames = 0;
    if (p.slowSamples < 2) return;
    p.slowSamples = 0;

    document.body.classList.add('low-power');
    const next = QUALITY_STEPS.find((s) => s < this.pixelRatio - 0.01);
    if (next === undefined) return;
    this.pixelRatio = next;
    this.renderer.setPixelRatio(next);
    this.resize();
    console.info(`[stage] frames running slow, render scale lowered to ${next}`);
  }

  get maxAnisotropy() {
    return this.renderer.capabilities.getMaxAnisotropy();
  }

  /** Runs cb every frame. Returns a function that stops it. */
  onFrame(cb: (dt: number, t: number) => void): () => void {
    this.frameCallbacks.push(cb);
    return () => {
      this.frameCallbacks = this.frameCallbacks.filter((c) => c !== cb);
    };
  }

  /** Put the 3D canvas above the HTML screens (card viewer) or back behind them. */
  setInFront(front: boolean) {
    this.canvas.classList.toggle('in-front', front);
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.size = { w, h };
    this.renderer.setSize(w, h, false);
    const aspect = w / h;
    this.camera.aspect = aspect;
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const distForH = VIEW_H / 2 / tanHalf;
    const distForW = VIEW_W / 2 / (tanHalf * aspect);
    this.camera.position.set(0, 0, Math.max(distForH, distForW));
    this.camera.lookAt(0, 0, 0);
    this.camera.updateProjectionMatrix();
  }

  /** Pointer position projected onto the plane z = planeZ, in world units. */
  screenToWorld(clientX: number, clientY: number, planeZ = 0): THREE.Vector3 {
    const { w, h } = this.size;
    const ndc = new THREE.Vector2((clientX / w) * 2 - 1, -(clientY / h) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -planeZ);
    const hit = new THREE.Vector3();
    this.raycaster.ray.intersectPlane(plane, hit);
    return hit;
  }

  worldToScreen(v: THREE.Vector3): { x: number; y: number } {
    const p = v.clone().project(this.camera);
    const { w, h } = this.size;
    return { x: ((p.x + 1) / 2) * w, y: ((1 - p.y) / 2) * h };
  }
}
