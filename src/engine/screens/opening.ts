import * as THREE from 'three';
import gsap from 'gsap';
import { PackObject, PACK_D, PACK_H, PACK_W, TEAR_Y } from '../pack/packMesh';
import { CARD_H, createCardObject, type CardObject } from '../cards/cardMesh';
import { faceIsGlass, getCardFace, getCardFaceOrBackup } from '../cards/faceRenderer';
import { getCard, PACKS } from '../data/catalog';
import { isCurrencyCode, PAY_ORDER, TIMER_ITEM } from '../data/economy';
import { foilOf, RARITIES, bigPullLevel, RARITY_LADDER, sideColor } from '../data/rarities';
import type { CardDef, PackResult, Payment, PulledCard } from '../data/types';
import { glowTexture } from '../scene/textures';
import { playMoment, type Moment } from '../scene/revealFx';
import { OpeningHud } from '../ui/hud';
import { haptic, sfx } from '../audio/sfx';
import { PACK_ID, type AppContext } from '../context';
import { navigate, type Screen } from '../router';
import { showRecap } from '../ui/recap';
import { Spinner } from '../scene/spinner';
import { t as tx } from '../text';

/**
 * Pack opening. Handles 1 pack or a stack of N (Open 10):
 * the player tears the front pack, the rest auto-rip one by one, then each pack in turn
 * drops its wrapper and its cards are revealed. New cards are shown at the end, then home.
 */

type State =
  | 'Loading'
  | 'PackFocused'
  | 'Tearing'
  | 'AutoRip'
  | 'WrapperExit'
  | 'StackSettle'
  | 'Revealing'
  | 'NextPack'
  | 'Done';

const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Duration multiplier. Reduced motion = shorter, calmer transitions. */
const M = REDUCED_MOTION ? 0.5 : 1;

const PACK_Y = 0.1;
/** Where pack i in the line-up sits: each one further back and a little higher so its top peeks out. */
const slot = (i: number) => ({ y: PACK_Y + i * 0.24, z: -i * 0.5 });
/** Card stack centre inside the pack (pack-local), just below the tear line. */
const STACK_Y_IN_PACK = TEAR_Y - 0.12 - CARD_H / 2;
/** Inside the wrapper the cards are pressed close together, centred between the two faces. */
const GAP_PACKED = 0.003;
const PACKED_Z0 = 0.006;
const GAP_OPEN = 0.032;
const STACK_REST = { y: 0.05, z: 0.3 };

/** Tear must travel this far before letting go completes it. */
const TEAR_COMMIT = 0.6;
/** Flick commits past this drag distance (world units) or speed (units/s). */
const FLICK_DIST = 1.0;
const FLICK_SPEED = 3.5;
/** Sliding a face-down card this far (world units) turns it all the way over. */
const TURN_DRAG = 2.0;

interface CardInPlay {
  def: CardDef;
  pulled: PulledCard;
  obj: CardObject;
  /** Cards come out of the pack face down and flip over when tapped. */
  faceUp: boolean;
}

interface PackRun {
  /** Only the front pack is ever opened on screen; the others are disposed once it has. */
  pack: PackObject | null;
  stack: THREE.Group | null;
  cards: CardInPlay[];
}

type Gesture =
  | { kind: 'tear'; startX: number; dir: 1 | -1 | 0; lastTick: number; moved: boolean }
  | { kind: 'spin'; startX: number; moved: boolean }
  | { kind: 'turnStack'; startX: number; startY: number; moved: boolean }
  | { kind: 'flick'; startX: number; startY: number; startT: number; lastX: number; lastT: number; vx: number; moved: boolean };

declare global {
  interface Window {
    __debug?: { tearLine(): { x0: number; x1: number; y: number } | null; state(): string; settled?(): boolean };
  }
}

export class OpeningScreen implements Screen {
  private state: State = 'Done';
  private hud: OpeningHud | null = null;
  private runs: PackRun[] = [];
  private current = 0;
  private revealIndex = 0;
  private results: Promise<PackResult[]> | null = null;
  /** Jomon Shells paid for duplicates in this opening (shown on the recap). */
  private shellsEarned = 0;
  private packId = PACK_ID;
  private count: 1 | 10 = 1;
  private pay: Payment = PAY_ORDER[0];
  private activeTl: gsap.core.Timeline | null = null;
  private gesture: Gesture | null = null;
  private pointer = { x: 0, y: 0 };
  /** Turning the unopened pack around to see its back. */
  private spinner = new Spinner();
  /** Extra turn on the revealed stack while the player drags beside it, to look at the edges. */
  private stackTurn = { x: 0, y: 0 };
  /** Pointer-follow tilt, smoothed. */
  private tilt = { x: 0, y: 0 };
  private hintText: string | null = null;
  /** Pack was torn open from its back: cards come out face down and are flipped one by one. */
  private openedFaceDown = false;
  /** Bumped on every mount/unmount so async work from an old visit can tell it is stale. */
  private generation = 0;
  private cleanups: (() => void)[] = [];
  /** The effect round the card just revealed (RarityDef.moment); a hurried one may still be fading. */
  private moments: Moment[] = [];

  constructor(private ctx: AppContext) {}

  private get scene() {
    return this.ctx.stage.scene;
  }

  private get run(): PackRun | undefined {
    return this.runs[this.current];
  }

  private setState(s: State) {
    this.state = s;
    document.body.dataset.state = s;
  }

  // ---------------------------------------------------------------- lifecycle

  mount(params: URLSearchParams) {
    const count = Number(params.get('count')) === 10 ? 10 : 1;
    this.count = count;
    const requested = params.get('pack');
    this.packId = requested && PACKS.some((p) => p.id === requested) ? requested : PACK_ID;
    const pay = params.get('pay');
    this.pay = pay === 'free' || pay === 'gift' || pay === 'timer' || isCurrencyCode(pay) ? pay : TIMER_ITEM ? 'free' : PAY_ORDER[0];
    this.shellsEarned = 0;
    const gen = ++this.generation;
    this.setState('Loading');
    this.current = 0;
    this.spinner = new Spinner();
    this.tilt = { x: 0, y: 0 };
    this.stackTurn = { x: 0, y: 0 };
    this.hintText = null;
    this.openedFaceDown = false;
    this.results = null;

    this.hud = new OpeningHud(this.ctx.root, () => void this.skip(), () => this.shownCard());
    this.hud.setPackCounter(1, count);

    this.runs = Array.from({ length: count }, (_, i) => {
      const pack = new PackObject(this.ctx.packAssetsFor(this.packId));
      const s = slot(i);
      pack.group.position.set(0, s.y, s.z);
      this.scene.add(pack.group);
      gsap.from(pack.group.position, { y: s.y - 1.6, duration: 0.6 * M, delay: i * 0.04 * M, ease: 'back.out(1.3)' });
      return { pack, stack: null, cards: [] };
    });

    this.bindInput();
    this.cleanups.push(this.ctx.stage.onFrame((dt, t) => this.frame(dt, t)));
    window.__debug = {
      state: () => this.state,
      tearLine: () => this.tearLineOnScreen(),
      settled: () => this.spinner.settled,
    };

    gsap.delayedCall(0.3 * M, () => {
      if (gen !== this.generation) return;
      this.setState('PackFocused');
      const front = this.runs[0]?.pack;
      if (front) front.hintActive = true;
      this.setHint(count > 1 ? tx('opening.swipeAll', { n: count }) : tx('opening.swipe'));
    });
  }

  unmount() {
    this.generation++;
    this.activeTl?.kill();
    this.activeTl = null;
    gsap.killTweensOf(this);
    for (const r of this.runs) this.disposeRun(r);
    this.runs = [];
    for (const m of this.moments) m.dispose();
    this.moments = [];
    for (const c of this.cleanups) c();
    this.cleanups = [];
    this.hud?.remove();
    this.hud = null;
    this.gesture = null;
    this.ctx.stage.canvas.style.cursor = '';
    this.setState('Done');
    delete document.body.dataset.state;
  }

  private disposeRun(r: PackRun) {
    for (const c of r.cards) {
      gsap.killTweensOf([c.obj.group.position, c.obj.group.rotation, c.obj.group.scale]);
      c.obj.dispose();
    }
    r.cards = [];
    if (r.stack) {
      gsap.killTweensOf([r.stack.position, r.stack.rotation]);
      r.stack.removeFromParent();
      r.stack = null;
    }
    r.pack?.dispose();
    r.pack = null;
  }

  // ---------------------------------------------------------------- frame

  private frame(dt: number, t: number) {
    const run = this.run;
    const k = Math.min(1, dt * 6);
    for (const r of this.runs) r.pack?.update(dt, t);
    this.moments = this.moments.filter((m) => m.tick(dt) || m.dispose());

    if (run?.pack && (this.state === 'PackFocused' || this.state === 'Tearing')) {
      this.spinner.update(dt);
      const spinning = this.spinner.isDragging || !this.spinner.settled;
      const sway = REDUCED_MOTION || spinning ? 0 : Math.sin(t * 0.9) * 0.05;
      // Follow the pointer a little, but not while the pack is being turned.
      this.tilt.y += ((spinning ? 0 : this.pointer.x * 0.18) - this.tilt.y) * k;
      this.tilt.x += ((spinning ? 0 : -this.pointer.y * 0.1) - this.tilt.x) * k;
      const g = run.pack.group;
      g.rotation.y = this.spinner.angle + sway + this.tilt.y;
      g.rotation.x = this.tilt.x;
      g.position.y = slot(0).y + (REDUCED_MOTION ? 0 : Math.sin(t * 1.3) * 0.035);
      if (this.state === 'PackFocused') {
        run.pack.hintActive = this.spinner.settled;
        if (this.spinner.settled) run.pack.setSide(this.spinner.showingBack ? -1 : 1);
        this.setHint(this.runs.length > 1 ? tx('opening.swipeAll', { n: this.runs.length }) : tx('opening.swipe'));
      }
    }

    if (this.state === 'Revealing' && run?.stack) {
      const turning = this.gesture?.kind === 'turnStack';
      // While turning, follow the finger exactly; otherwise lean gently toward the pointer.
      const lean = turning ? 0 : 1;
      const ty = -0.06 + this.stackTurn.y + this.pointer.x * 0.12 * lean;
      const tx = 0.03 + this.stackTurn.x - this.pointer.y * 0.08 * lean;
      const kk = turning ? Math.min(1, dt * 18) : k;
      run.stack.rotation.y += (ty - run.stack.rotation.y) * kk;
      run.stack.rotation.x += (tx - run.stack.rotation.x) * kk;
    }

    this.hud?.setShareVisible(!!this.shownCard());

    // NEW badge sits above the current top card.
    const top = run?.cards[this.revealIndex];
    const dragging = this.gesture?.kind === 'flick' && this.gesture.moved;
    if (this.state === 'Revealing' && top?.faceUp && top.pulled.isNew && !dragging) {
      const p = top.obj.group.localToWorld(new THREE.Vector3(0, CARD_H / 2, 0));
      this.hud?.setNewBadge(true, this.ctx.stage.worldToScreen(p).y, this.ctx.marks.has('wishlist', top.def.id));
    } else {
      this.hud?.setNewBadge(false);
    }
  }

  /** The face-up card on top of the stack: the one the Share button sends. */
  private shownCard(): CardDef | null {
    const top = this.state === 'Revealing' ? this.run?.cards[this.revealIndex] : undefined;
    return top?.faceUp ? top.def : null;
  }

  /** Only touches the DOM when the hint actually changes (called every frame). */
  private setHint(text: string | null) {
    if (text === this.hintText) return;
    this.hintText = text;
    this.hud?.setHint(text);
  }

  // ---------------------------------------------------------------- sequence

  /** Front pack's tear completed: roll every pack, auto-rip the rest, then open the first. */
  private commitTear() {
    const front = this.runs[0];
    if (!front?.pack || this.results) return;
    const gen = this.generation;
    this.gesture = null;
    this.setState('AutoRip');
    const frontPack = front.pack;
    frontPack.hintActive = false;
    this.openedFaceDown = this.spinner.showingBack;
    this.setHint(null);
    this.hud?.setSkipVisible(true);

    // Contents are decided (and paid for) the moment the first tear completes. With PlayFab this is
    // a server round trip; the rip animation below plays while it's in flight.
    const opening = this.ctx.backend.openPacks(this.packId, this.count, this.pay);
    this.results = opening.then((r) => {
      this.shellsEarned = r.shellsEarned;
      return r.packs;
    });
    opening.catch((e: unknown) => {
      if (gen === this.generation) this.fail(e);
    });
    const firstReady = this.prepareRun(0).catch((e: unknown) => {
      // Not when the opening itself failed: fail() has taken over.
      void this.results?.then(() => this.showWithoutReveal(e, gen), () => {});
      return false as const;
    });

    const tl = gsap.timeline();
    this.activeTl = tl;
    tl.call(() => {
      sfx.rip();
      haptic(30);
      this.ctx.sparkles.burst();
    });
    tl.add(frontPack.tearOff(M), 0);
    // The packs behind rip their seals off one by one.
    this.runs.slice(1).forEach((r, i) => {
      const pack = r.pack;
      if (!pack) return;
      const at = (0.25 + i * 0.12) * M;
      pack.tearDir = i % 2 ? -1 : 1;
      tl.call(() => {
        sfx.rip(0.25);
        haptic(8);
      }, undefined, at);
      tl.add(pack.tearOff(0.55 * M), at);
    });
    tl.then(async () => {
      if ((await firstReady) === false) return; // failed: the recap or fail() has taken over
      if (gen === this.generation && this.state === 'AutoRip') this.exitWrapper();
    });
  }

  /** Opening the packs failed (no connection, not enough currency…): say so and offer the way home. */
  private fail(e: unknown) {
    this.activeTl?.kill();
    this.activeTl = null;
    this.results = null;
    this.gesture = null;
    this.setState('Done');
    this.setHint(null);
    this.hud?.clearForRecap();
    const message = e instanceof Error ? e.message : String(e);
    this.hud?.showError(message, () => navigate('/'));
  }

  /** The packs are open and paid for, but their cards can't be laid out: go straight to the recap, or say what's wrong. */
  private showWithoutReveal(e: unknown, gen: number) {
    if (gen !== this.generation || this.state === 'Done') return;
    console.error('Showing the recap without the reveal', e);
    this.finish().catch((err: unknown) => {
      if (gen === this.generation) this.fail(err);
    });
  }

  /**
   * Builds a run's card stack. The first pack's stack goes inside its wrapper, ready for the
   * wrapper to drop; later stacks are created already out of the pack, just below the screen.
   */
  private async prepareRun(index: number) {
    const gen = this.generation;
    const results = await this.results!;
    const result = results[index];
    const defs = result.cards.map((p) => getCard(p.cardId));
    const faces = await Promise.all(defs.map((d) => getCardFaceOrBackup(d)));
    if (gen !== this.generation) return;
    const run = this.runs[index];
    if (!run || run.stack) return;

    const stack = new THREE.Group();
    const inPack = index === 0 && run.pack;
    if (inPack) {
      stack.position.y = STACK_Y_IN_PACK;
      // Squashed flat while inside the thin wrapper so no card corner pokes through; it expands
      // back as the wrapper drops away.
      stack.scale.z = 0.35;
      run.pack!.group.add(stack);
    } else {
      stack.position.set(0, -7, STACK_REST.z);
      this.scene.add(stack);
    }
    run.stack = stack;
    run.cards = result.cards.map((pulled, i) => {
      const rarity = defs[i].rarity;
      // A Clear card gets a paper backing so the next card doesn't show through it; the set's last
      // card has nothing behind it, so it stays see-through.
      const paper = i < result.cards.length - 1;
      const obj = createCardObject(faces[i], this.ctx.cardBack, this.ctx.anisotropy, sideColor(rarity), foilOf(rarity), { glass: faceIsGlass(defs[i]), paper });
      obj.group.position.z = inPack ? PACKED_Z0 - i * GAP_PACKED : -i * GAP_OPEN;
      // Inside the wrapper cards face the pack's front; if it was opened from the back they come out
      // face down. Later sets (Open 10) arrive the same way up as the first pack.
      if (!inPack && this.openedFaceDown) obj.group.rotation.y = Math.PI;
      stack.add(obj.group);
      return { def: defs[i], pulled, obj, faceUp: !this.openedFaceDown };
    });
  }

  /** Warm the face cache for a later pack so it is ready when that pack comes forward. */
  private preloadFaces(index: number) {
    void this.results
      ?.then((results) => {
        const r = results[index];
        if (r) for (const p of r.cards) getCardFace(getCard(p.cardId)).catch(() => {}); // prepareRun tries again
      })
      .catch(() => {});
  }

  private exitWrapper() {
    const run = this.run;
    if (!run?.stack || !run.pack) return;
    const { pack, stack } = run;
    this.setState('WrapperExit');
    this.hud?.setPackCounter(this.current + 1, this.runs.length);

    const burstMat = pack.burst.material as THREE.SpriteMaterial;
    // A tell before the reveal: the light from the pack takes the colour of the best card inside
    // when it's Epic or better, and is bigger the rarer it is.
    const best = this.bestRarity(run);
    const tell = bigPullLevel(best) >= 0;
    if (tell) burstMat.color.set(RARITIES[best].color).lerp(new THREE.Color(0xffffff), 0.25);
    const burstSize = tell ? 1 + bigPullLevel(best) * 0.18 : 1;
    const tl = gsap.timeline({ onComplete: () => this.settleStack() });
    this.activeTl = tl;
    tl.call(() => {
      // Burst and cards stay put while the wrapper drops away.
      this.scene.attach(pack.burst);
      this.scene.attach(stack);
      if (this.openedFaceDown) this.flipStackFrame(run);
      sfx.whoosh();
      if (tell) {
        this.ctx.sparkles.burst();
        this.hud?.flash(RARITIES[best].color, 0.18);
      }
    });
    tl.to(burstMat, { opacity: 1, duration: 0.1 * M });
    tl.to(pack.burst.scale, { x: 6 * burstSize, y: 3.5 * burstSize, duration: 0.55 * M, ease: 'power2.out' }, '<');
    tl.to(burstMat, { opacity: 0, duration: 0.45 * M }, '<0.2');
    tl.to(stack.position, { y: '+=0.35', duration: 0.5 * M, ease: 'power2.out' }, 0.05);
    tl.to(stack.scale, { z: 1, duration: 0.35 * M, ease: 'power2.out' }, 0.05);
    tl.to(pack.group.position, { y: -8, duration: 0.75 * M, ease: 'power2.in' }, 0.1);
    tl.to(pack.group.rotation, { x: 0.3, y: 0, duration: 0.75 * M, ease: 'power2.in' }, '<');
    // The other (already ripped) packs drop away with it; their cards arrive later already unpacked.
    for (let j = this.current + 1; j < this.runs.length; j++) {
      const g = this.runs[j].pack?.group;
      if (g) tl.to(g.position, { y: -8, duration: 0.75 * M, ease: 'power2.in' }, 0.1 + (j - this.current) * 0.03);
    }
  }

  /**
   * A stack pulled out of the pack's back is turned half round. Re-express it so the stack faces
   * the camera and each card is turned face down instead (same picture on screen), with the first
   * card nearest the camera, so the rest of the sequence works the same either way.
   */
  private flipStackFrame(run: PackRun) {
    const stack = run.stack!;
    stack.rotation.y -= Math.PI;
    for (const c of run.cards) {
      const g = c.obj.group;
      g.rotation.y += Math.PI;
      g.position.x = -g.position.x;
    }
    // Keep reveal order: first card nearest the camera.
    run.cards.forEach((c, i) => (c.obj.group.position.z = PACKED_Z0 - i * GAP_PACKED));
  }

  private settleStack() {
    const run = this.run;
    if (!run?.stack) return;
    const stack = run.stack;
    // Every wrapper has left the screen now.
    for (const r of this.runs) {
      r.pack?.dispose();
      r.pack = null;
    }
    this.setState('StackSettle');
    const tl = gsap.timeline({ onComplete: () => this.startReveal() });
    this.activeTl = tl;
    const d = 0.45 * M;
    tl.to(stack.position, { x: 0, y: STACK_REST.y, z: STACK_REST.z, duration: d, ease: 'power3.out' });
    // Tilt to show off the stack's thickness, then ease toward facing the camera.
    tl.to(stack.rotation, { x: 0.08, y: -0.3, z: 0, duration: d, ease: 'power3.out' }, '<');
    run.cards.forEach((c, i) => tl.to(c.obj.group.position, { z: -i * GAP_OPEN, duration: d, ease: 'power3.out' }, '<'));
    tl.to(stack.rotation, { x: 0.03, y: -0.06, duration: 0.4 * M, ease: 'sine.inOut' });
    this.preloadFaces(this.current + 1);
  }

  private startReveal() {
    this.activeTl = null;
    this.setState('Revealing');
    this.revealIndex = 0;
    const top = this.run?.cards[0];
    if (this.current === 0) this.setHint(top && !top.faceUp ? tx('opening.tapFlip') : tx('opening.reveal'));
    if (top?.faceUp) this.onTopCardShown();
  }

  /** Completes a slide-to-turn: the card keeps turning the way it was going until face up. */
  private finishTurn(dir: number) {
    const c = this.run?.cards[this.revealIndex];
    if (!c || c.faceUp || this.state !== 'Revealing') return;
    c.faceUp = true;
    const g = c.obj.group;
    gsap.killTweensOf([g.position, g.rotation]);
    sfx.flick();
    const d = 0.28 * M;
    // Face up is rotation 0 or 2π depending on the direction; land on 2π then normalise to 0.
    const target = dir > 0 ? Math.PI * 2 : 0;
    gsap.to(g.position, { x: 0, y: 0, z: 0, duration: d, ease: 'power2.out' });
    gsap.to(g.rotation, {
      y: target,
      z: 0,
      duration: d,
      ease: 'power2.out',
      onComplete: () => {
        g.rotation.y = 0;
        this.onTopCardShown();
        if (this.current === 0 && this.revealIndex === 0) this.setHint(tx('opening.next'));
      },
    });
  }

  /** Turns the top card face up. */
  private flipTop() {
    const c = this.run?.cards[this.revealIndex];
    if (!c || c.faceUp || this.state !== 'Revealing') return;
    c.faceUp = true;
    const g = c.obj.group;
    gsap.killTweensOf([g.position, g.rotation]);
    sfx.flick();
    const d = 0.42 * M;
    const z = g.position.z;
    const tl = gsap.timeline({
      onComplete: () => {
        this.onTopCardShown();
        if (this.current === 0 && this.revealIndex === 0) this.setHint(tx('opening.next'));
      },
    });
    // Lift toward the camera, turn over, settle back.
    tl.to(g.position, { x: 0, y: 0.08, z: z + 0.6, duration: d * 0.45, ease: 'power2.out' }, 0);
    tl.to(g.rotation, { y: 0, duration: d, ease: 'power2.inOut' }, 0);
    tl.fromTo(g.rotation, { z: 0 }, { z: 0.04, duration: d * 0.5, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 0);
    tl.to(g.position, { y: 0, z, duration: d * 0.55, ease: 'power2.in' }, d * 0.45);
  }

  private onTopCardShown() {
    const run = this.run;
    const c = run?.cards[this.revealIndex];
    if (!run || !c) return;
    const tier = RARITIES[c.def.rarity];
    const moment = REDUCED_MOTION ? undefined : tier.reveal && tier.moment;
    // In an eclipse, the sound and the flash wait for the light to break.
    if (moment !== 'eclipse') sfx.reveal(tier.order);
    if (!tier.reveal) {
      if (tier.shine) {
        haptic(15);
        this.ctx.sparkles.burst();
        this.flare(run, tier.color, 0.55, 2.4, 0.6);
      }
      return;
    }
    // Epic and up: a flare of the tier colour behind the card, sparkles, and (reveal 2) a flash.
    const burst = () => {
      haptic([20, 40, 20]);
      this.ctx.sparkles.burst();
      this.flare(run, tier.color, 1 + Math.max(0, bigPullLevel(tier.id)) * 0.35);
      if (tier.reveal === 2) this.hud?.flash(tier.color, 0.3);
    };
    if (moment && run.stack) {
      const onBreak = () => {
        sfx.reveal(tier.order);
        burst();
      };
      this.moments.push(playMoment(moment, this.scene, run.stack.position, tier.color, onBreak));
    }
    if (moment !== 'eclipse') burst();
  }

  /** Coloured light swelling and fading behind the stack. */
  /** `seconds`: how long it swells and fades; `opacity`: how bright it starts. */
  private flare(run: PackRun, color: string, size: number, seconds = 0.9, opacity = 0.9) {
    if (!run.stack) return;
    const mat = new THREE.SpriteMaterial({
      map: glowTexture(),
      color,
      transparent: true,
      opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.position.copy(run.stack.position).add(new THREE.Vector3(0, 0, -0.6));
    sprite.scale.setScalar(1.5);
    this.scene.add(sprite);
    const s = (REDUCED_MOTION ? 4 : 7) * size;
    const done = () => {
      sprite.removeFromParent();
      mat.dispose();
    };
    gsap.to(sprite.scale, { x: s, y: s, duration: seconds * M, ease: 'power2.out' });
    gsap.to(mat, { opacity: 0, duration: seconds * M, ease: 'power1.in', onComplete: done });
    this.cleanups.push(() => {
      gsap.killTweensOf([sprite.scale, mat]);
      done();
    });
  }

  private bestRarity(run: PackRun) {
    return run.cards.reduce((best, c) => (RARITIES[c.def.rarity].order > RARITIES[best].order ? c.def.rarity : best), run.cards[0]?.def.rarity ?? RARITY_LADDER[0]);
  }

  private flickOut(dir: 1 | -1, dragged = false) {
    const run = this.run;
    const c = run?.cards[this.revealIndex];
    if (!run || !c || this.state !== 'Revealing') return;
    if (!c.faceUp) {
      this.flipTop();
      return;
    }
    this.revealIndex++;
    for (const m of this.moments) m.hurry();
    this.setHint(null);
    sfx.flick();
    haptic(10);
    const g = c.obj.group;
    gsap.killTweensOf([g.position, g.rotation]);
    const d = 0.3 * M;
    gsap.to(g.position, { x: dir * 6.5, y: g.position.y + 0.5, z: g.position.z + 0.3, duration: d, ease: dragged ? 'power2.out' : 'power2.in' });
    gsap.to(g.rotation, { z: -dir * 0.55, y: dir * 0.3, duration: d, ease: 'power2.out', onComplete: () => void (g.visible = false) });

    // Remaining cards move up one slot so the new top card sits where the old one was.
    run.cards.slice(this.revealIndex).forEach((rest, i) => {
      gsap.to(rest.obj.group.position, { z: -i * GAP_OPEN, duration: 0.25 * M, ease: 'power2.out' });
    });

    const next = run.cards[this.revealIndex];
    if (next) {
      gsap.fromTo(next.obj.group.scale, { x: 0.97, y: 0.97 }, { x: 1, y: 1, duration: 0.3 * M, ease: 'back.out(3)' });
      if (next.faceUp) this.onTopCardShown();
    } else {
      this.setState('NextPack');
      const gen = this.generation;
      gsap.delayedCall(0.35 * M, () => {
        if (gen === this.generation) void this.nextPack();
      });
    }
  }

  /** Current set is done: slide the next set of cards (already out of its pack) in, or finish. */
  private async nextPack() {
    const gen = this.generation;
    const done = this.runs[this.current];
    if (done) this.disposeRun(done);
    this.current++;
    if (this.current >= this.runs.length) {
      void this.finish();
      return;
    }

    try {
      await this.prepareRun(this.current);
    } catch (e) {
      this.showWithoutReveal(e, gen);
      return;
    }
    const run = this.run;
    if (gen !== this.generation || !run?.stack) return;
    const stack = run.stack;
    this.setState('StackSettle');
    this.hud?.setPackCounter(this.current + 1, this.runs.length);

    const d = 0.55 * M;
    const tl = gsap.timeline({ onComplete: () => this.startReveal() });
    this.activeTl = tl;
    tl.call(() => sfx.whoosh());
    tl.to(stack.position, { y: STACK_REST.y, duration: d, ease: 'power3.out' }, 0);
    tl.fromTo(stack.rotation, { x: 0.3, y: -0.35, z: 0.06 }, { x: 0.03, y: -0.06, z: 0, duration: d, ease: 'power3.out' }, 0);
    this.preloadFaces(this.current + 1);
  }

  private async finish() {
    if (this.state === 'Done') return;
    const gen = this.generation;
    this.setState('Done');
    this.activeTl?.kill();
    this.activeTl = null;
    this.gesture = null;
    for (const r of this.runs) this.disposeRun(r);
    this.runs = [];

    const results = this.results ? await this.results : [];
    if (gen !== this.generation) return;
    // Every card that was new to the collection, once each, in pull order.
    const seen = new Set<string>();
    const newCards: CardDef[] = [];
    for (const r of results) {
      for (const p of r.cards) {
        if (p.isNew && !seen.has(p.cardId)) {
          seen.add(p.cardId);
          newCards.push(getCard(p.cardId));
        }
      }
    }
    // Recap of everything pulled; flicking the new-card stack goes on to place them in the gallery,
    // or Continue goes home when nothing was new.
    this.hud?.clearForRecap();
    const wished = new Set([...seen].filter((id) => this.ctx.marks.has('wishlist', id)));
    showRecap(this.hud!.el, results, newCards, wished, this.shellsEarned, () => {
      this.ctx.pendingNewCards = newCards.map((c) => c.id);
      navigate(newCards.length ? '/gallery' : '/');
    });
  }

  private skip() {
    if (!this.results) return;
    void this.finish();
  }

  private autoTear() {
    const p = this.runs[0]?.pack;
    if (!p || this.state !== 'PackFocused' || !this.spinner.settled) return;
    p.setSide(this.spinner.showingBack ? -1 : 1);
    this.setState('Tearing');
    p.hintActive = false;
    this.setHint(null);
    const proxy = { t: 0 };
    let lastTick = 0;
    gsap.to(proxy, {
      t: 1,
      duration: 0.5 * M,
      ease: 'power1.inOut',
      onUpdate: () => {
        p.setTear(proxy.t, 1);
        if (proxy.t - lastTick > 0.08) {
          lastTick = proxy.t;
          sfx.tearTick();
        }
      },
      onComplete: () => this.commitTear(),
    });
  }

  private wigglePack() {
    const g = this.runs[0]?.pack?.group;
    if (!g) return;
    gsap.fromTo(g.rotation, { z: 0 }, { z: 0.035, duration: 0.06, yoyo: true, repeat: 3, ease: 'sine.inOut' });
    this.setHint(tx('opening.swipe'));
  }

  /** True if the pointer is over the current top card. */
  private hitsTopCard(clientX: number, clientY: number): boolean {
    const c = this.run?.cards[this.revealIndex];
    if (!c) return false;
    const rect = this.ctx.stage.canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(
      new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1),
      this.ctx.stage.camera,
    );
    return ray.intersectObject(c.obj.group, true).length > 0;
  }

  /** Springs a dragged card back to its place in the stack (rotY = π for a face-down card). */
  private snapBack(g: THREE.Object3D, rotY = 0) {
    // The top card always rests at z = 0 in the stack (a half-turned card is lifted toward you).
    gsap.to(g.position, { x: 0, y: 0, z: 0, duration: 0.35 * M, ease: 'back.out(2)' });
    gsap.to(g.rotation, { z: 0, y: rotY, duration: 0.35 * M, ease: 'back.out(2)' });
  }

  private tearLineOnScreen() {
    const pack = this.runs[0]?.pack;
    if (!pack) return null;
    const stage = this.ctx.stage;
    const a = stage.worldToScreen(pack.group.localToWorld(new THREE.Vector3(-PACK_W / 2 + 0.1, TEAR_Y + 0.15, PACK_D / 2)));
    const b = stage.worldToScreen(pack.group.localToWorld(new THREE.Vector3(PACK_W / 2 - 0.1, TEAR_Y + 0.15, PACK_D / 2)));
    return { x0: a.x, x1: b.x, y: (a.y + b.y) / 2 };
  }

  // ---------------------------------------------------------------- input

  private bindInput() {
    const canvas = this.ctx.stage.canvas;
    const stage = this.ctx.stage;

    const updatePointer = (e: PointerEvent) => {
      this.pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      this.pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
    };

    const onDown = (e: PointerEvent) => {
      sfx.unlock();
      canvas.setPointerCapture(e.pointerId);
      updatePointer(e);
      const run = this.run;

      if (this.state === 'PackFocused' && run?.pack) {
        const local = run.pack.group.worldToLocal(stage.screenToWorld(e.clientX, e.clientY, PACK_D / 2));
        const inX = Math.abs(local.x) < PACK_W / 2 + 0.4;
        if (this.spinner.settled && inX && local.y > TEAR_Y - 0.7 && local.y < PACK_H / 2 + 0.5) {
          run.pack.setSide(this.spinner.showingBack ? -1 : 1);
          this.gesture = { kind: 'tear', startX: local.x, dir: 0, lastTick: 0, moved: false };
          this.setState('Tearing');
          run.pack.hintActive = false;
          this.setHint(null);
        } else if (inX && Math.abs(local.y) < PACK_H / 2 + 0.3) {
          // Anywhere else on the pack: grab it and turn it around.
          this.gesture = { kind: 'spin', startX: e.clientX, moved: false };
          this.spinner.start(e.clientX);
          canvas.style.cursor = 'grabbing';
        }
      } else if (this.state === 'AutoRip' || this.state === 'WrapperExit' || this.state === 'StackSettle') {
        // Tap to fast-forward.
        this.activeTl?.progress(1);
      } else if (this.state === 'Revealing' && run?.cards[this.revealIndex] && !this.hitsTopCard(e.clientX, e.clientY)) {
        // Off the card: turn the whole stack to look at the card edges.
        gsap.killTweensOf(this.stackTurn);
        this.gesture = { kind: 'turnStack', startX: e.clientX, startY: e.clientY, moved: false };
      } else if (this.state === 'Revealing' && run?.cards[this.revealIndex]) {
        const g = run.cards[this.revealIndex].obj.group;
        gsap.killTweensOf([g.position, g.rotation]);
        const w = stage.screenToWorld(e.clientX, e.clientY, STACK_REST.z);
        const now = performance.now();
        this.gesture = { kind: 'flick', startX: w.x, startY: w.y, startT: now, lastX: w.x, lastT: now, vx: 0, moved: false };
      }
    };

    const onMove = (e: PointerEvent) => {
      updatePointer(e);
      const gesture = this.gesture;
      const run = this.run;
      if (!gesture && this.state === 'PackFocused' && run?.pack) {
        const local = run.pack.group.worldToLocal(stage.screenToWorld(e.clientX, e.clientY, PACK_D / 2));
        const onPack = Math.abs(local.x) < PACK_W / 2 && Math.abs(local.y) < PACK_H / 2;
        const onSeal = this.spinner.settled && local.y > TEAR_Y - 0.7;
        canvas.style.cursor = onPack ? (onSeal ? 'pointer' : 'grab') : '';
      }
      if (!gesture || !run) return;

      if (gesture.kind === 'turnStack') {
        const dx = e.clientX - gesture.startX;
        const dy = e.clientY - gesture.startY;
        if (Math.hypot(dx, dy) > 6) gesture.moved = true;
        this.stackTurn.y = THREE.MathUtils.clamp(dx * 0.009, -1.25, 1.25);
        this.stackTurn.x = THREE.MathUtils.clamp(dy * 0.004, -0.45, 0.45);
        return;
      }

      if (gesture.kind === 'spin') {
        if (Math.abs(e.clientX - gesture.startX) > 6) gesture.moved = true;
        this.spinner.move(e.clientX);
        return;
      }

      if (gesture.kind === 'tear' && this.state === 'Tearing' && run.pack) {
        const local = run.pack.group.worldToLocal(stage.screenToWorld(e.clientX, e.clientY, PACK_D / 2));
        const dx = local.x - gesture.startX;
        if (gesture.dir === 0 && Math.abs(dx) > 0.05) gesture.dir = dx > 0 ? 1 : -1;
        if (gesture.dir === 0) return;
        gesture.moved = true;
        const p = THREE.MathUtils.clamp((dx * gesture.dir) / (PACK_W * 0.8), 0, 1);
        run.pack.setTear(p, gesture.dir);
        if (p - gesture.lastTick > 0.07) {
          gesture.lastTick = p;
          sfx.tearTick();
          haptic(6);
        } else if (p < gesture.lastTick) {
          gesture.lastTick = p;
        }
        if (p >= 1) this.commitTear();
      } else if (gesture.kind === 'flick' && this.state === 'Revealing') {
        const c = run.cards[this.revealIndex];
        if (!c) return;
        const w = stage.screenToWorld(e.clientX, e.clientY, STACK_REST.z);
        const now = performance.now();
        const dt = Math.max(1, now - gesture.lastT) / 1000;
        gesture.vx = gesture.vx * 0.6 + ((w.x - gesture.lastX) / dt) * 0.4;
        gesture.lastX = w.x;
        gesture.lastT = now;
        const dx = w.x - gesture.startX;
        const dy = w.y - gesture.startY;
        if (Math.abs(dx) > 0.06 || Math.abs(dy) > 0.06) gesture.moved = true;
        const g = c.obj.group;
        if (!c.faceUp) {
          // Sliding turns the card over with the finger: a little is a peek at the tier-coloured
          // edge, past halfway it will finish turning face up on release.
          const p = THREE.MathUtils.clamp(dx / TURN_DRAG, -1, 1);
          g.position.x = Math.sin(Math.abs(p) * Math.PI) * 0.35 * Math.sign(p);
          g.position.y = dy * 0.15;
          g.position.z = Math.sin(Math.abs(p) * Math.PI) * 0.5; // lift while on edge
          g.rotation.y = Math.PI + p * Math.PI;
          g.rotation.z = -p * 0.05;
          return;
        }
        g.position.x = dx;
        g.position.y = dy * 0.3;
        g.rotation.z = -dx * 0.12;
        g.rotation.y = dx * 0.08;
      }
    };

    const onUp = (e: PointerEvent) => {
      if (e.pointerType === 'touch') this.pointer.x = this.pointer.y = 0;
      const g = this.gesture;
      this.gesture = null;
      const run = this.run;
      if (!g || !run) return;

      if (g.kind === 'turnStack') {
        // Spring back to facing the camera. A plain tap beside the stack acts like a tap on it.
        gsap.to(this.stackTurn, { x: 0, y: 0, duration: 0.6 * M, ease: 'back.out(1.6)' });
        if (!g.moved) this.flickOut(-1);
        return;
      }

      if (g.kind === 'spin') {
        this.spinner.end();
        canvas.style.cursor = 'grab';
        if (!g.moved && this.spinner.settled) this.wigglePack();
        return;
      }

      if (g.kind === 'tear' && this.state === 'Tearing' && run.pack) {
        const p = run.pack;
        if (p.tearProgress >= TEAR_COMMIT) {
          this.commitTear();
          return;
        }
        this.setState('PackFocused');
        p.hintActive = true;
        if (!g.moved) this.wigglePack();
        else this.setHint(tx('opening.swipe'));
        const proxy = { t: p.tearProgress };
        gsap.to(proxy, { t: 0, duration: 0.25 * M, ease: 'power2.out', onUpdate: () => p.setTear(proxy.t) });
      } else if (g.kind === 'flick' && this.state === 'Revealing') {
        const c = run.cards[this.revealIndex];
        if (!c) return;
        if (!c.faceUp) {
          // Tap flips it. A slide past halfway (or a flick) finishes turning it over;
          // a shorter slide was a peek, so it settles back face down.
          if (!g.moved) this.flipTop();
          else {
            // How far it has been turned: rotation runs π (face down) → 0 or 2π (face up).
            const p = THREE.MathUtils.clamp((c.obj.group.rotation.y - Math.PI) / Math.PI, -1, 1);
            const flung = Math.abs(g.vx) > FLICK_SPEED;
            if (Math.abs(p) >= 0.5 || flung) this.finishTurn(flung ? Math.sign(g.vx) || 1 : Math.sign(p) || 1);
            else this.snapBack(c.obj.group, Math.PI);
          }
          return;
        }
        const dx = c.obj.group.position.x;
        const quick = performance.now() - g.startT < 350;
        if (!g.moved && quick) {
          this.flickOut(-1);
        } else if (Math.abs(dx) > FLICK_DIST || Math.abs(g.vx) > FLICK_SPEED) {
          const sign = Math.abs(g.vx) > FLICK_SPEED ? Math.sign(g.vx) : Math.sign(dx);
          this.flickOut(sign >= 0 ? 1 : -1, true);
        } else {
          this.snapBack(c.obj.group);
        }
      }
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      sfx.unlock();
      if (e.key === 'Escape') {
        // Skip to the end once the pack is torn; there's no leaving before that.
        if (this.results) this.skip();
        return;
      }
      if (this.state === 'PackFocused' && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        this.autoTear();
      } else if (this.state === 'PackFocused' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        this.spinner.nudge(e.key === 'ArrowRight' ? 7 : -7);
      } else if (this.state === 'AutoRip' || this.state === 'WrapperExit' || this.state === 'StackSettle') {
        this.activeTl?.progress(1);
      } else if (this.state === 'Revealing') {
        if (e.key === 'ArrowLeft') this.flickOut(-1);
        else if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          this.flickOut(1);
        }
      }
    };

    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    window.addEventListener('keydown', onKey);
    this.cleanups.push(() => {
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      window.removeEventListener('keydown', onKey);
    });
  }
}
