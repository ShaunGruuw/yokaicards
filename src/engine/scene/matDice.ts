/**
 * Dice that stay on the table: small 3D dice on a card's left edge, low down, on the shared stage
 * with the cards (a battle's Doom die counting down, how many turns a ward has left). When the number
 * changes the die hops and tumbles onto its new face; it drops in when it first appears and shrinks
 * away when it's gone.
 *
 *   const mat = new MatDice(ctx.stage);
 *   mat.set('y12', [{ kind: 'd6', value: 3, color: '#4b2a6e' }], () => table.rectOf('op-active', 'y12'));
 *   mat.set('y12', []);   // gone
 *   mat.dispose();
 *
 * `at` is asked every frame, so the dice follow the card as it moves; null hides them.
 */
import * as THREE from 'three';
import { disposeDie, disposeProp, makeDie, type Die, type DieFace, type DieKind, type DieProp, type DieSkin } from './dice';
import type { Stage } from './stage';

export interface MatDie {
  kind: DieKind;
  value: number;
  /** The faces' colour; left out, the kind's own. */
  color?: string;
  /** A die that isn't plain: `id` says which look it is (another id: another die takes its place), `make` makes it. */
  look?: { id: string; make: () => { faces?: DieFace[]; skin?: DieSkin; prop?: DieProp } };
}

/** The card (its middle and width) the dice sit on the edge of. `middle`: one die right there instead, `w` / 3 across. */
type At = () => { x: number; y: number; w: number; middle?: boolean } | null;

interface Placed {
  die: Die;
  kind: DieKind;
  color: string | undefined;
  look: string | undefined;
  prop: DieProp | undefined;
  value: number;
  /** Seconds since it appeared; since the number last changed; since it began to leave (null: staying). */
  age: number;
  turned: number;
  leaving: number | null;
  from: THREE.Quaternion;
  axis: THREE.Vector3;
}

/** In front of the cards (which sit near z = 0), so a die is never behind the card it's on. */
const DEPTH = 0.45;
/** A die is this much of its card's width across. */
const SIZE = 0.3;
const ASPECT = 1.4;
const APPEAR = 0.45;
const TURN = 0.6;
const LEAVE = 0.25;
/** Tipped towards the viewer so it reads as a die, not a flat badge. */
const TILT = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.5, 0.4, 0));

export class MatDice {
  private groups = new Map<string, { at: At; dice: Placed[] }>();
  private stop: () => void;

  constructor(private stage: Stage) {
    this.stop = stage.onFrame((dt) => this.frame(dt));
  }

  /** The dice on one card (by any key of the caller's), in order from the lowest up. */
  set(key: string, dice: MatDie[], at?: At) {
    let g = this.groups.get(key);
    if (!g) {
      if (!dice.length || !at) return;
      g = { at, dice: [] };
      this.groups.set(key, g);
    }
    if (at) g.at = at;
    const staying = g.dice.filter((p) => p.leaving === null);
    dice.forEach((d, i) => {
      const p = staying[i];
      if (p && p.kind === d.kind && p.color === d.color && p.look === d.look?.id) {
        if (p.value !== d.value) {
          p.from.copy(p.die.mesh.quaternion);
          p.axis.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
          p.value = d.value;
          p.turned = 0;
        }
        return;
      }
      if (p) p.leaving = 0;
      const own = d.look?.make();
      const die = makeDie(d.kind, d.color, own?.faces, own?.skin);
      if (own?.prop) {
        own.prop.object.visible = false;
        this.stage.scene.add(own.prop.object);
      }
      die.mesh.visible = false;
      this.stage.scene.add(die.mesh);
      const fresh: Placed = { die, kind: d.kind, color: d.color, look: d.look?.id, prop: own?.prop, value: d.value, age: 0, turned: TURN, leaving: null, from: new THREE.Quaternion(), axis: new THREE.Vector3(0, 1, 0) };
      // A new one tumbles in onto its face.
      fresh.from.setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, 0));
      fresh.turned = 0;
      g.dice.splice(g.dice.indexOf(p as Placed) + 1 || g.dice.length, 0, fresh);
    });
    for (const p of staying.slice(dice.length)) p.leaving ??= 0;
  }

  /** Every die off the table at once. */
  clear() {
    for (const g of this.groups.values()) for (const p of g.dice) this.drop(p);
    this.groups.clear();
  }

  private drop(p: Placed) {
    disposeDie(p.die);
    if (p.prop) disposeProp(p.prop);
  }

  dispose() {
    this.stop();
    this.clear();
  }

  private target(p: Placed): THREE.Quaternion {
    const n = p.die.normals.get(p.value) ?? new THREE.Vector3(0, 0, 1);
    return new THREE.Quaternion().setFromUnitVectors(n, new THREE.Vector3(0, 0, 1)).premultiply(TILT);
  }

  private frame(dt: number) {
    for (const [key, g] of this.groups) {
      const r = g.at();
      let slot = 0;
      for (const p of [...g.dice]) {
        p.age += dt;
        p.turned += dt;
        if (p.leaving !== null) p.leaving += dt;
        if (p.leaving !== null && p.leaving >= LEAVE) {
          this.drop(p);
          g.dice.splice(g.dice.indexOf(p), 1);
          continue;
        }
        const m = p.die.mesh;
        m.visible = !!r;
        if (p.prop) p.prop.object.visible = !!r;
        if (!r) continue;
        const px = r.w * SIZE;
        // Over the card's left edge, a little below the middle, more of them stacking upwards: clear of the
        // mat's border below and of the card's chips, which run down its left side from the top.
        const cx = r.middle ? r.x : r.x - r.w / 2 + px * 0.1;
        const cy = r.middle ? r.y : r.y + r.w * ASPECT * 0.2 - slot * px * 1.15;
        if (p.leaving === null) slot++;
        // Its size in world units at that depth (the camera is a perspective one).
        const a = this.stage.screenToWorld(cx - px / 2, cy, DEPTH);
        const b = this.stage.screenToWorld(cx + px / 2, cy, DEPTH);
        const size = a.distanceTo(b);
        const pos = this.stage.screenToWorld(cx, cy, DEPTH);
        const turn = THREE.MathUtils.clamp(p.turned / TURN, 0, 1);
        const e = 1 - Math.pow(1 - turn, 3);
        // A hop while it turns over.
        pos.y += Math.sin(turn * Math.PI) * size * 0.6;
        m.position.copy(pos);
        m.quaternion.copy(this.target(p)).slerp(p.from, 1 - e);
        if (turn < 1) m.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(p.axis, Math.PI * 2 * (1 - e)));
        const grow = THREE.MathUtils.clamp(p.age / APPEAR, 0, 1);
        // Overshoots a little, then settles.
        const pop = grow < 1 ? 1 + Math.sin(grow * Math.PI) * 0.25 - (1 - grow) : 1;
        const shrink = p.leaving === null ? 1 : 1 - p.leaving / LEAVE;
        m.scale.setScalar(size * Math.max(0.001, pop * shrink));
        if (p.prop) {
          p.prop.object.position.copy(pos);
          p.prop.object.scale.copy(m.scale);
          p.prop.tick?.(1, p.age, m);
        }
      }
      if (!g.dice.length) this.groups.delete(key);
    }
  }
}
