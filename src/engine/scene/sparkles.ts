import * as THREE from 'three';
import { glowTexture } from './textures';

/** How many there are for each unit of the view's width, so a wide screen is as full as a phone. */
const PER_WIDTH = 8;
const MOST = 240;

/** Soft white specks drifting upward behind everything, across the whole screen whatever its shape. */
export function createSparkles(camera: THREE.PerspectiveCamera) {
  const count = MOST;
  const positions = new Float32Array(count * 3);
  const speeds = new Float32Array(count);
  /** Where each one is across the view: -0.5 (left edge) to 0.5 (right edge). */
  const across = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    across[i] = Math.random() - 0.5;
    positions[i * 3 + 1] = (Math.random() - 0.5) * 9;
    positions[i * 3 + 2] = -2 - Math.random() * 3;
    speeds[i] = 0.08 + Math.random() * 0.25;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    map: glowTexture(),
    size: 0.16,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const points = new THREE.Points(geometry, material);
  points.renderOrder = -1;
  points.frustumCulled = false; // they spread out with the view

  /** Temporary speed multiplier, e.g. a rush of sparkles when a pack opens. */
  let boost = 1;

  return {
    object: points,
    burst() {
      boost = 8;
    },
    update(dt: number) {
      boost += (1 - boost) * Math.min(1, dt * 2.5);
      const pos = geometry.attributes.position as THREE.BufferAttribute;
      const perDepth = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const shown = Math.min(count, Math.round(PER_WIDTH * (camera.position.z + 3.5) * perDepth * camera.aspect));
      geometry.setDrawRange(0, shown);
      for (let i = 0; i < shown; i++) {
        // The view's size at this one's depth, and a little over so none pop in or out at the edges.
        const h = (camera.position.z - pos.getZ(i)) * perDepth + 0.3;
        let y = pos.getY(i) + speeds[i] * dt * boost;
        if (y > h / 2) y = -h / 2;
        pos.setX(i, across[i] * h * camera.aspect);
        pos.setY(i, y);
      }
      pos.needsUpdate = true;
    },
  };
}
