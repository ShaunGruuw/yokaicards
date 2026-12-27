/**
 * Pictures of objects for Yokai's cards (dice, omikuji, charms), built from 3D shapes in code and drawn when a card
 * needs one: a card's `art` is "code:<name>" (GameDef.artFromCode), and there's no picture file. The dice and the omikuji
 * box are the ones thrown in battle. To add one: write what it looks like in OBJECTS, and point the card's `art` at it.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { type DieFace, type DieKind, type DieSkin, makeDie } from '../../engine/scene/dice';
import { statusFaces } from './battle/conditionArt';
import { chinaBowl, cushion, DARUMA_SKIN, darumaFaces, elementFace, KEPT_SKIN, keptFaces, pipFaces, weightedFaces } from './battle/diceLooks';
import { makeBox, picture, SLIP_H, SLIP_W, slipTexture, solid, STICK_H, stickTexture, unroll, vertical, wood } from './battle/omikuji';
import { STATUS_DIE } from './battle/statusDie';
import { ELEMENTS } from './elements';

const SERIF = '"Yu Mincho", "Hiragino Mincho ProN", "Noto Serif JP", "Noto Serif CJK JP", serif';
const RED = '#b3261e';
const INK = '#231a17';

/** An object to photograph. */
interface Shot {
  object: THREE.Object3D;
  /** Seen from the front of (0, 0, 0), with this many units from the picture's top to its bottom. Left out: it fills the picture. */
  tall?: number;
  /** How wide the camera sees, in degrees: less is flatter. */
  fov?: number;
  /** Space left round one that fills the picture: 1 is none. */
  room?: number;
}

/** The same "random" marks every time, so a picture only changes when its code does. */
function seeded(seed: number) {
  return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
}

const mesh = (geo: THREE.BufferGeometry, look: THREE.MeshStandardMaterialParameters) => new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.6, ...look }));

/** Turns a die so this face looks at the camera with its picture upright, then tips it to show its other faces. */
function pose(die: ReturnType<typeof makeDie>, face: number, tip: THREE.Euler) {
  const front = new THREE.Vector3(0, 0, 1);
  const q = new THREE.Quaternion().setFromUnitVectors(die.normals.get(face)!, front);
  const up = die.ups.get(face)!.clone().applyQuaternion(q);
  q.premultiply(new THREE.Quaternion().setFromAxisAngle(front, Math.atan2(up.x, up.y)));
  die.mesh.quaternion.copy(new THREE.Quaternion().setFromEuler(tip).multiply(q));
}

/** Edges picked out in a light line, so faces of a similar colour stay apart. */
function edged(kind: DieKind, die: ReturnType<typeof makeDie>, color: string) {
  const width = kind === 'd4' ? 0.012 : 0.014;
  const p = new THREE.EdgesGeometry(die.mesh.geometry, 20).getAttribute('position');
  for (let i = 0; i < p.count; i += 2) {
    const a = new THREE.Vector3().fromBufferAttribute(p, i);
    const b = new THREE.Vector3().fromBufferAttribute(p, i + 1);
    const bar = mesh(new THREE.CapsuleGeometry(width, a.distanceTo(b), 4, 10), { color, roughness: 0.4 });
    bar.position.copy(a).add(b).multiplyScalar(0.5);
    bar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    die.mesh.add(bar);
  }
}

/** A die with faces of its own, sharp enough for a still picture, once their icons have loaded. */
async function sharpDie(kind: DieKind, faces: DieFace[], skin: DieSkin = {}) {
  await Promise.all(faces.map((f) => f.image?.decode()));
  return makeDie(kind, '#ffffff', faces, { ...skin, detail: 4 });
}

/** One die alone, turned so it reads as a die. */
async function oneDie(kind: DieKind, faces: DieFace[], face: number, skin?: DieSkin, tip = new THREE.Euler(0.36, -0.5, 0)) {
  const die = await sharpDie(kind, faces, skin);
  pose(die, face, tip);
  return die.mesh;
}

/** The Status Die as rolled in battle, its edges picked out. */
async function statusDie() {
  const die = await sharpDie('d12', statusFaces(STATUS_DIE));
  edged('d12', die, '#f7ecd6');
  return die;
}

async function statusDice() {
  const root = new THREE.Group();
  const die = await statusDie();
  pose(die, 2, new THREE.Euler(0.42, -0.36, 0.1));
  die.mesh.scale.setScalar(1.55);
  root.add(die.mesh);
  return root;
}

/** A zigzag paper streamer (shide), hanging from y = 0. */
function shide(): THREE.Mesh {
  const w = 0.17;
  const h = 0.19;
  const s = new THREE.Shape();
  const left: [number, number][] = [];
  const right: [number, number][] = [];
  for (let i = 0; i < 4; i++) {
    const x = (i % 2) * w * 0.62;
    left.push([x, -i * h], [x, -(i + 1) * h - 0.035]);
    right.push([x + w, -i * h + (i ? -0.035 : 0)], [x + w, -(i + 1) * h]);
  }
  [...left, ...right.reverse()].forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  return mesh(new THREE.ExtrudeGeometry(s, { depth: 0.012, bevelEnabled: false }), { color: '#ffffff', roughness: 0.85, side: THREE.DoubleSide });
}

/** The Status Die roped off like something sacred, with the green d4 that says for how long. */
async function wardDice() {
  const root = new THREE.Group();
  const die = await statusDie();
  pose(die, 5, new THREE.Euler(0.36, 0.3, -0.06));
  die.mesh.scale.setScalar(1.3);
  root.add(die.mesh);

  const rope = new THREE.Group();
  const R = 0.95;
  for (let strand = 0; strand < 3; strand++) {
    const pts = Array.from({ length: 240 }, (_, i) => {
      const a = (i / 240) * Math.PI * 2;
      const twist = a * 15 + (strand * Math.PI * 2) / 3;
      const r = R + Math.cos(twist) * 0.052;
      return new THREE.Vector3(Math.cos(a) * r, Math.sin(twist) * 0.052, Math.sin(a) * r);
    });
    rope.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 480, 0.062, 10, true), { color: ['#e2bf74', '#d3aa5a', '#ecd090'][strand], roughness: 0.9 }));
  }
  for (const a of [0.25, 0.5, 0.75]) {
    const paper = shide();
    const angle = Math.PI * a;
    paper.position.set(Math.cos(angle) * (R + 0.1) - 0.12, -0.04, Math.sin(angle) * (R + 0.1));
    paper.rotation.y = (Math.PI / 2 - angle) * 0.6;
    rope.add(paper);
  }
  rope.rotation.set(0.3, 0, 0.1);
  root.add(rope);

  const d4 = makeDie('d4', '#2f8f7f');
  edged('d4', d4, '#d8f5e6');
  pose(d4, 4, new THREE.Euler(0.35, -0.62, 0.05));
  d4.mesh.scale.setScalar(0.66);
  d4.mesh.position.set(0.68, -0.8, 1.05);
  root.add(d4.mesh);
  return root;
}

/** A brass tuning fork, ringing. */
function tuningFork() {
  const root = new THREE.Group();
  const brass = { color: '#f0bb4a', metalness: 0.6, roughness: 0.26 };
  const half = 0.36;
  const t = 0.105;
  // The U: two prongs and the bend, cut from one plate with soft edges.
  const s = new THREE.Shape();
  s.moveTo(-half - t, 1.5);
  s.lineTo(-half - t, 0);
  s.absarc(0, 0, half + t, Math.PI, Math.PI * 2, false);
  s.lineTo(half + t, 1.5);
  s.lineTo(half - t, 1.5);
  s.lineTo(half - t, 0);
  s.absarc(0, 0, half - t, Math.PI * 2, Math.PI, true);
  s.lineTo(-half + t, 1.5);
  s.closePath();
  const u = new THREE.ExtrudeGeometry(s, { depth: 0.16, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 5, curveSegments: 48 });
  u.translate(0, 0, -0.08);
  root.add(mesh(u, brass));
  const stem = mesh(new THREE.CylinderGeometry(0.085, 0.1, 0.95, 32), brass);
  stem.position.y = -0.9;
  const collar = mesh(new THREE.TorusGeometry(0.115, 0.045, 16, 40), brass);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = -0.5;
  const ball = mesh(new THREE.SphereGeometry(0.16, 40, 28), brass);
  ball.position.y = -1.42;
  // A red cord tied round the stem.
  const cord = new THREE.Group();
  for (const y of [-0.62, -0.69, -0.76]) {
    const loop = mesh(new THREE.TorusGeometry(0.112, 0.036, 12, 40), { color: '#c42a20', roughness: 0.8 });
    loop.rotation.x = Math.PI / 2;
    loop.position.y = y;
    cord.add(loop);
  }
  for (const [x, y] of [[0.42, -1.22], [0.26, -1.36]]) {
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0.05, -0.7, 0.12), new THREE.Vector3(x * 0.8, -0.78, 0.2), new THREE.Vector3(x, y, 0.16)]);
    cord.add(mesh(new THREE.TubeGeometry(curve, 40, 0.03, 10), { color: '#c42a20', roughness: 0.8 }));
    const end = mesh(new THREE.ConeGeometry(0.065, 0.18, 20), { color: '#c42a20', roughness: 0.8 });
    end.position.set(x, y - 0.06, 0.16);
    cord.add(end);
  }
  root.add(stem, collar, ball, cord);
  // The note it's ringing.
  for (const side of [0, Math.PI]) {
    for (const [r, tube] of [[0.3, 0.034], [0.5, 0.028], [0.7, 0.022]]) {
      const arc = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 12, 48, 1.5), new THREE.MeshBasicMaterial({ color: '#fff3c4', toneMapped: false }));
      arc.rotation.z = side - 0.75;
      arc.position.set(side ? -half : half, 1.1, 0);
      root.add(arc);
    }
  }
  root.rotation.set(0.12, -0.35, -0.3);
  return root;
}

/** A paper charm (ofuda): 祈願, "a prayer", in ink, with a red seal and a red and white cord. */
function prayerSlip() {
  const W = 1.12;
  const H = 2.7;
  const paper = picture(560, 1350, (g) => {
    const random = seeded(27);
    g.fillStyle = '#fcf5e3';
    g.fillRect(0, 0, 560, 1350);
    g.strokeStyle = '#b79f72';
    for (let i = 0; i < 170; i++) {
      const [x, y] = [random() * 560, random() * 1350];
      g.globalAlpha = 0.12 + random() * 0.18;
      g.lineWidth = 1 + random() * 1.5;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (random() - 0.5) * 80, y + (random() - 0.5) * 80);
      g.stroke();
    }
    g.globalAlpha = 1;
    g.strokeStyle = RED;
    g.lineWidth = 9;
    g.strokeRect(36, 480, 488, 834);
    g.lineWidth = 3;
    g.strokeRect(52, 496, 456, 802);
    g.fillStyle = INK;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `bold 310px ${SERIF}`;
    g.fillText('祈', 280, 655);
    g.fillText('願', 280, 970);
    // The seal.
    g.fillStyle = RED;
    g.beginPath();
    g.roundRect(218, 1166, 124, 112, 14);
    g.fill();
    g.fillStyle = '#fff4dc';
    g.font = `bold 88px ${SERIF}`;
    g.fillText('印', 280, 1225);
  });
  const geo = new THREE.PlaneGeometry(W, H, 24, 60);
  const pos = geo.getAttribute('position');
  const lift = (x: number, y: number) => 0.16 * Math.cos((x / W) * Math.PI) + 0.14 * Math.sin((y / H) * Math.PI * 1.5);
  for (let i = 0; i < pos.count; i++) {
    const [x, y] = [pos.getX(i), pos.getY(i)];
    // The top is cut to a low peak, like a shrine's ofuda.
    const v = (y + H / 2) / H;
    const cut = v * v * Math.abs(x) * 0.42;
    pos.setXYZ(i, x, y - cut, lift(x, y));
  }
  geo.computeVertexNormals();
  const root = new THREE.Group();
  root.add(mesh(geo, { map: paper, side: THREE.DoubleSide, roughness: 0.85 }));
  // The cord, tied in a bow near the top.
  const at = 0.72;
  const tube = (pts: [number, number, number][], color: string, r = 0.026) => root.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), 80, r, 10), { color, roughness: 0.6 }));
  [['#c42a20', 0], ['#ffffff', -0.055], ['#c42a20', -0.11]].forEach(([color, dy]) => {
    const y = at + (dy as number);
    tube(Array.from({ length: 13 }, (_, i) => { const x = (i / 12 - 0.5) * (W + 0.03); return [x, y, lift(x, y) + 0.025] as [number, number, number]; }), color as string);
  });
  const z = lift(0, at) + 0.07;
  const y = at - 0.055;
  for (const side of [-1, 1]) {
    tube([[0, y, z], [side * 0.2, y + 0.2, z + 0.06], [side * 0.42, y + 0.13, z + 0.04], [side * 0.36, y - 0.04, z + 0.05], [0, y, z + 0.03]], '#c42a20', 0.032);
    tube([[0, y, z], [side * 0.14, y - 0.16, z + 0.05], [side * 0.3, y - 0.36, z + 0.01]], side < 0 ? '#c42a20' : '#ffffff', 0.03);
  }
  const knot = mesh(new THREE.SphereGeometry(0.075, 24, 18), { color: '#c42a20', roughness: 0.6 });
  knot.position.set(0, y, z + 0.04);
  root.add(knot);
  root.rotation.set(-0.08, 0.3, 0.16);
  return root;
}

const at = <T extends THREE.Object3D>(o: T, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): T => {
  o.position.set(x, y, z);
  o.rotation.set(rx, ry, rz);
  return o;
};
const group = (...parts: THREE.Object3D[]) => new THREE.Group().add(...parts);
const points = (list: number[][]) => list.map(([x, y, z]) => new THREE.Vector3(x, y, z));
/** An omikuji stick with its number. */
const stick = (n: number) => solid(new THREE.BoxGeometry(0.24, STICK_H, 0.06), { map: stickTexture(n) });

/** The kept die, on its cushion. */
async function keptDie() {
  return group(await oneDie('d6', keptFaces(), 6, KEPT_SKIN), cushion().object);
}

/** 4, 5, 6 in the china bowl. */
async function chinchirorin() {
  const root = group(at(chinaBowl().object, 0, 0, -0.26));
  for (const [i, value] of [4, 5, 6].entries()) {
    const die = await sharpDie('d6', pipFaces(), { round: 0.18 });
    const round = Math.PI * (0.5 + (2 * i) / 3);
    pose(die, value, new THREE.Euler(0, 0, [0.08, -0.07, 0.05][i]));
    die.mesh.scale.setScalar(0.52);
    die.mesh.position.set(Math.cos(round) * 0.38, Math.sin(round) * 0.36 - 0.05, 0);
    root.add(die.mesh);
  }
  return root;
}

/** The box with stick 7 out of its hole. */
function omikujiBox() {
  const box = makeBox();
  box.add(at(stick(7), 0, 1.75, 0));
  return at(group(box), 0, -0.45, 0, 0.3, 0.35, -0.16);
}

/** Three sticks, fanned out. */
function omikujiSticks() {
  return group(
    ...[3, 8, 21].map((n, i) => {
      const s = at(stick(n), 0, 1.7, 0);
      s.scale.setScalar(1.35);
      return at(group(s), 0, -1.7, i * 0.1, 0, 0, (1 - i) * 0.42);
    }),
  );
}

/** The best fortune, 大吉, not quite unrolled. */
function omikujiSlip() {
  const paper = solid(new THREE.PlaneGeometry(SLIP_W, SLIP_H, 1, 160), { map: slipTexture({ stick: 7, fortune: '大吉', tone: 'great' }), roughness: 0.95, side: THREE.DoubleSide });
  unroll(paper.geometry, 0.9);
  return at(group(at(paper, 0, 1.75, 0)), 0, 0, 0, 0.05, 0.3, -0.08);
}

/** Slips tied to a pine branch, to leave bad luck behind. */
function omikujiTied() {
  const root = new THREE.Group();
  const branch = new THREE.CatmullRomCurve3(points([[-2.3, 0.2, 0], [-1, 0.65, 0], [0.4, 0.6, 0], [1.5, 1.05, 0], [2.2, 1, 0]]));
  root.add(solid(new THREE.TubeGeometry(branch, 40, 0.1, 8), { map: wood('#6b4427', '#2b170b') }));
  const NEEDLES = 46;
  const clumps = [0.06, 0.3, 0.52, 0.76, 0.97];
  const colors = ['#2f6b3a', '#3f8247', '#24552e'].map((c) => new THREE.Color(c));
  const needles = new THREE.InstancedMesh(new THREE.ConeGeometry(0.022, 0.95, 5), new THREE.MeshStandardMaterial({ roughness: 0.7 }), NEEDLES * clumps.length);
  clumps.forEach((t, c) => {
    const from = branch.getPoint(t);
    for (let i = 0; i < NEEDLES; i++) {
      const a = (i / NEEDLES) * Math.PI * 2;
      const tilt = 0.25 + (i % 5) * 0.24;
      const way = new THREE.Vector3(Math.sin(tilt) * Math.cos(a), Math.cos(tilt), Math.sin(tilt) * Math.sin(a) * 0.6).normalize();
      const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way);
      needles.setMatrixAt(c * NEEDLES + i, new THREE.Matrix4().compose(from.clone().addScaledVector(way, 0.47), turn, new THREE.Vector3(1, 1, 1)));
      needles.setColorAt(c * NEEDLES + i, colors[i % 3]);
    }
  });
  root.add(needles);
  const tail = () =>
    picture(64, 256, (g) => {
      g.fillStyle = '#fdf8ea';
      g.fillRect(0, 0, 64, 256);
      g.fillStyle = 'rgba(179, 38, 30, 0.75)';
      g.fillRect(8, 0, 4, 256);
      g.fillRect(52, 0, 4, 256);
      g.fillStyle = 'rgba(60, 40, 30, 0.45)';
      for (let y = 20; y < 230; y += 26) g.fillRect(24, y, 16, 12);
    });
  // Folded slips, knotted round the branch with two tails hanging.
  [0.2, 0.42, 0.64, 0.86].forEach((t, i) => {
    const long = 1.45 - (i % 2) * 0.25;
    const slip = group(
      at(solid(new THREE.CylinderGeometry(0.17, 0.17, 0.3, 20, 1), { color: '#f7efdc' }), 0, 0, 0, 0, 0, Math.PI / 2),
      at(solid(new THREE.BoxGeometry(0.28, long, 0.02), { map: tail() }), -0.17, -long / 2 - 0.02, 0.17, 0, 0.15, -0.2),
      at(solid(new THREE.BoxGeometry(0.28, long * 0.86, 0.02), { map: tail() }), 0.17, -long * 0.43 - 0.02, 0.2, 0, -0.15, 0.24),
      at(solid(new THREE.BoxGeometry(0.34, 0.24, 0.1), { color: '#fffaf0' }), 0, -0.1, 0.22, 0, 0, 0.35),
    );
    slip.position.copy(branch.getPoint(t));
    root.add(slip);
  });
  return at(root, 0, -0.25, 0);
}

/** The box, rattling. */
function omikujiListen() {
  const rattle = [0.55, 0.95, 1.35].map((r) => at(solid(new THREE.TorusGeometry(r, 0.075, 10, 40, 1.5), { color: '#e2ab45', roughness: 0.4 }), 0.35, 0.95, 0.3, 0, 0, Math.PI / 2 - 1.37));
  return group(at(makeBox(), -0.75, -0.35, 0, 0.35, 0.3, -0.62), ...rattle);
}

/** A brocade charm bag: 御守. */
function omamori() {
  const s = new THREE.Shape();
  s.moveTo(-0.95, -1.5);
  s.lineTo(0.95, -1.5);
  s.quadraticCurveTo(1.08, -1.5, 1.08, -1.35);
  s.lineTo(1.08, 0.85);
  s.lineTo(0.55, 1.45);
  s.lineTo(-0.55, 1.45);
  s.lineTo(-1.08, 0.85);
  s.lineTo(-1.08, -1.35);
  s.quadraticCurveTo(-1.08, -1.5, -0.95, -1.5);
  const cloth = picture(512, 512, (g) => {
    g.fillStyle = RED;
    g.fillRect(0, 0, 512, 512);
    g.strokeStyle = '#e0a63f';
    g.lineWidth = 3;
    g.globalAlpha = 0.6;
    for (let y = 0; y < 10; y++) for (let x = -1; x < 10; x++) for (const r of [28, 19, 10]) {
      g.beginPath();
      g.arc(x * 56 + (y % 2) * 28 + 28, y * 56 + 40, r, Math.PI, 0);
      g.stroke();
    }
  });
  cloth.wrapS = cloth.wrapT = THREE.RepeatWrapping;
  cloth.repeat.set(0.4, 0.4);
  cloth.offset.set(0.5, 0.5);
  const label = picture(160, 400, (g) => {
    g.fillStyle = '#fbf4e2';
    g.fillRect(0, 0, 160, 400);
    g.strokeStyle = '#d9a94e';
    g.lineWidth = 9;
    g.strokeRect(9, 9, 142, 382);
    g.fillStyle = INK;
    vertical(g, '御守', 80, 34, 332, 120);
  });
  const cord = (path: number[][], closed = false) => solid(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points(path), closed), 60, 0.055, 8, closed), { color: '#fff3d6', roughness: 0.6 });
  const bag = group(
    solid(new THREE.ExtrudeGeometry(s, { depth: 0.22, bevelSize: 0.08, bevelThickness: 0.1, bevelSegments: 5 }), { map: cloth, roughness: 0.75 }),
    at(solid(new THREE.PlaneGeometry(0.76, 1.8), { map: label }), 0, -0.42, 0.335),
    ...[-1, 1].map((x) => cord([[0, 0.95, 0.36], [x * 0.35, 1.2, 0.36], [x * 0.62, 1, 0.36], [x * 0.35, 0.8, 0.36]], true)),
    cord([[-0.05, 0.95, 0.36], [-0.3, 1.6, 0.2], [-0.32, 2.2, 0.1], [0, 2.55, 0.1], [0.32, 2.2, 0.1], [0.3, 1.6, 0.2], [0.05, 0.95, 0.36]]),
    at(solid(new THREE.SphereGeometry(0.13, 16, 12), { color: '#fff3d6' }), 0, 0.96, 0.38),
  );
  return at(group(at(bag, 0, -0.5, 0)), 0, 0, 0, 0.05, -0.32, 0.06);
}

const OBJECTS: Record<string, () => Shot | Promise<Shot>> = {
  'status-dice': async () => ({ object: await statusDice() }),
  'ward-dice': async () => ({ object: await wardDice() }),
  'tuning-fork': () => ({ object: tuningFork() }),
  'prayer-slip': () => ({ object: prayerSlip() }),
  'element-die': async () => ({ object: await oneDie('d10', ELEMENTS.map((e) => elementFace(e.id)), 1, {}, new THREE.Euler(0.3, 0.45, 0.1)) }),
  'weighted-die': async () => ({ object: await oneDie('d6', weightedFaces([10, 10, 10, 10, 10, 10]), 1), room: 1.1 }),
  'daruma-die': async () => ({ object: await oneDie('d6', darumaFaces(1), 1, DARUMA_SKIN), fov: 10 }),
  'kept-die': async () => ({ object: await keptDie(), fov: 10 }),
  chinchirorin: async () => ({ object: await chinchirorin(), fov: 10 }),
  'omikuji-box': () => ({ object: omikujiBox(), tall: 5 }),
  'omikuji-sticks': () => ({ object: omikujiSticks(), tall: 4.1 }),
  'omikuji-slip': () => ({ object: omikujiSlip(), tall: 4.1 }),
  'omikuji-tied': () => ({ object: omikujiTied(), tall: 5.6 }),
  'omikuji-listen': () => ({ object: omikujiListen(), tall: 4.9 }),
  omamori: () => ({ object: omamori(), tall: 4.7 }),
};

const SIZE = 768;
/** How long the studio stays open after its last picture, in ms: phones only allow a few 3D canvases at once. */
const CLOSE_AFTER = 3000;

let studio: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; room: THREE.WebGLRenderTarget } | null = null;
let closing = 0;

function openStudio() {
  if (studio) return studio;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setSize(SIZE, SIZE, false);
  renderer.toneMapping = THREE.NeutralToneMapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = pmrem.fromScene(new RoomEnvironment(), 0.04);
  pmrem.dispose();
  const scene = new THREE.Scene();
  scene.environment = room.texture;
  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(-3, 5, 8);
  scene.add(key, new THREE.AmbientLight(0xffffff, 0.35));
  return (studio = { renderer, scene, room });
}

function closeStudio() {
  if (!studio) return;
  studio.room.dispose();
  studio.renderer.dispose();
  studio.renderer.forceContextLoss();
  studio = null;
}

/** Frees everything an object is made of. */
function dispose(object: THREE.Object3D) {
  object.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.dispose();
    if (o instanceof THREE.InstancedMesh) o.dispose();
    for (const m of [o.material].flat() as THREE.MeshStandardMaterial[]) {
      m.map?.dispose();
      m.dispose();
    }
  });
}

async function photograph(name: string): Promise<HTMLCanvasElement> {
  const make = OBJECTS[name];
  if (!make) throw new Error(`No object called ${name}`);
  const { object, tall, fov = tall ? 22 : 24, room = 1.03 } = await make();
  try {
    const { renderer, scene } = openStudio();
    const camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 100);
    const reach = Math.tan(THREE.MathUtils.degToRad(fov / 2));
    if (tall) camera.position.z = tall / 2 / reach + 0.5;
    else {
      object.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(object, true);
      const span = box.getSize(new THREE.Vector3());
      box.getCenter(camera.position);
      camera.position.z += (Math.max(span.x, span.y) / 2 / reach) * room + span.z / 2;
    }
    scene.add(object);
    renderer.render(scene, camera);
    scene.remove(object);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    // Straight away: the 3D canvas is wiped once the browser has shown a frame.
    canvas.getContext('2d')!.drawImage(renderer.domElement, 0, 0);
    if (renderer.getContext().isContextLost()) {
      closeStudio();
      throw new Error('The browser took its 3D canvas away');
    }
    return canvas;
  } finally {
    dispose(object);
  }
}

let last: Promise<unknown> = Promise.resolve();

/** Draws one of the objects on a square canvas with a clear background. One at a time, a frame apart, so scrolling stays smooth. */
export function drawObject(name: string): Promise<HTMLCanvasElement> {
  clearTimeout(closing);
  const picture = last.then(() => photograph(name));
  const done = picture.then(
    () => undefined,
    () => undefined,
  );
  last = done.then(() => new Promise((next) => setTimeout(next, 16)));
  void done.then(() => {
    clearTimeout(closing);
    closing = window.setTimeout(closeStudio, CLOSE_AFTER);
  });
  return picture;
}
