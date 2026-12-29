/**
 * #/battle — a battle on the mat (docs/yokai/current code/yokai-battles.md, Part 3).
 *
 * The whole screen is the table. Phone portrait: the NPC's side at the top, yours below, each with
 * its Active in the middle row (ki on one side, deck and discard on the other) and its Bench beside
 * it; your hand along the bottom with Ready / End turn at the bottom right. Landscape: each side is
 * one row (info | Active | Bench | piles). Cards are the engine's 3D cards (CardTable). Drag a card
 * from your hand onto the mat to play it; drag (or tap) your ki onto a yokai; tap a yokai for its
 * rows and Attack; tap a hand card to read it; tap a pile to look at it.
 *
 * Big moments get the whole screen: dice roll over the dimmed battle, attacks get a callout, the
 * NPC's plays show as a big card, and cards you look at (an Egg, a Mirror) open in an overlay.
 * The rules are all in src/engine/battle; this file only shows them.
 *
 * Layers: the mats (with their backgrounds) behind the 3D canvas (`.bt3-back`), the cards on the
 * canvas, and the HUDs, buttons, sheets and overlays in HTML above it.
 */
import { cssUrl } from '../../../engine/ui/theme';
import { COACH_LINES, markTutorialDone, STEPS, TUTORIAL_NPC, tutorialDone, tutorialPlayers, TUTORIAL_SEED, type Attempt, type TutorialStep } from './tutorial';
import { soundRows, themeRow } from '../../../engine/ui/settings';
import { feedbackLink } from '../../../engine/services/feedback';
import { giftRewardParts, giftRewardText } from '../../../engine/services/gifts';
import { ICONS } from '../../../engine/ui/icons';
import { openPendingGift } from '../../../engine/ui/giftFlow';
import { askYesNo } from '../../../engine/ui/modal';
import { ACHIEVEMENTS, addRewards, ITEMS, playerLevel, type Reward } from '../../../engine/data/economy';
import './battle.css';
import { whoActs } from '../../../engine/battle/ai';
import { thinkAlong } from '../../../engine/battle/think';
import { Battle, copying } from '../../../engine/battle/rules';
import { rememberMessages } from '../../../engine/battle/words';
import { ANY, type Action, type AttackDef, type Effect, type BattleState, type ClearDef, type Condition, type Die, type InPlay, type LogEntry, type RollShown, type Side, type StickShown } from '../../../engine/battle/types';
import { CardTable, SLIDE_IN_MS, SLIDE_MS, type Outcome, type Sticker, type TableItem } from '../../../engine/cards/cardTable';
import { assetUrl, cardArtUrl, FACE_H, FACE_W, getCardFace, getSleeveBack, statFootBox, statRowBox } from '../../../engine/cards/faceRenderer';
import { createBackTexture } from '../../../engine/cards/cardMesh';
import type * as THREE from 'three';
import { getCard, PACKS } from '../../../engine/data/catalog';
import { isAdmin } from '../../../engine/services/mode';
import { game } from '@game';
import agesJson from '../ages.json';
import type { AppContext } from '../../../engine/context';
import { navigate, type Screen } from '../../../engine/router';
import { DiceRoller, type DieColor, type DieKind, type DieProp, type Throw } from '../../../engine/scene/dice';
import { DARUMA_SKIN, KEPT_SKIN, burned, candleFaces, candleFlame, chinaBowl, cushion, darumaFaces, darumaGlow, elementFace, foxfire, keptFaces, type KeptGlow, kitsuneFaces, pipFaces, tanukiDisguise, tanukiFaces, weightedFaces } from './diceLooks';
import { OmikujiBox } from './omikuji';
import { MatDice, type MatDie } from '../../../engine/scene/matDice';
import { DIE_RANGE, keptCouldHelp } from '../../../engine/battle/dice';
import { getElement } from '../elements';
import { faceRows, underAttack } from '../faceRows';
import { battleRules, parseProblems } from './cards';
import { buildPlayers, CHALLENGES, diceColors, challengeChoice, challengeName, challengeMission, CHALLENGE_SETS, challengesOf, challengeTasks, challengeXp, deckChoices, deckMeets, npcChoices, tasksMet, type Challenge, type ChallengeTask } from './setup';
import { TASK_REWARD, taskMission, taskStat } from './taskStats';
import { endStreakBattle, levelChoice, levelDecks, levelName, levelStats, levelTasks, RANDOM_LEVELS, startStreakBattle, streakOf, streakStatsAt, streakTasks, winReward, type RandomLevel } from './randomBattle';
import { wonWithStat } from '../emblems';
import { holdCelebrations } from '../../../engine/ui/celebrate';
import { deckTile, openDeckSheet, paintTiles } from './deckPicker';
import { storageKey } from '../../../engine/services/storage';
import { BattleFx } from './fx';
import { askResume, savedLabel, savedProgress } from './resume';
import { clearBattle, saveBattle, savedBattle } from './saved';
import { coachDone, coachTalking, coachVoice, conditionSound, elementSound, loadSounds, loadVoice, rollSound, sound, stopVoice } from './sounds';
import type { SoundName } from './sounds';
import { local, t as tx } from '../text';
import { t as tEngine } from '../../../engine/text';
import { conditionName, says } from './words';
import { CONDITION_ICON, conditionBadge, HEAL_ART, IMMUNE_ART, STATUS_ART, statusArt, statusFaces, statusImage, turnsHtml } from './conditionArt';
import { openRules } from './rulesPage';
import { loadOpponent, OPPONENT_SET, opponentChallenge, opponentOf, opponentSay, openOpponents, type OpponentChallenge } from './opponents';

const ME: Side = 0;
const NPC: Side = 1;
const SIDE = ['me', 'opp'] as const;

/** Yokai Idle art used by the mat. */
const ART = {
  close: 'assets/icons/ui/CloseButton_Lantern.png',
  closeOn: 'assets/icons/ui/CloseButton_Lantern_On.png',
  matOpp: 'assets/backgrounds/dungeon1.png',
  matMe: 'assets/backgrounds/BG-01-farmland-render-sm.png',
};

/** Damage from one blow that sounds heavy. */
const BIG_HIT = 100;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const CLOSE = `<button class="bt3-x" data-close aria-label="${tx('battle.close')}" title="${tx('battle.close')}"></button>`;

/** Log lines not worth the message line: turn headers, and ki news the ki pool already shows. */
const QUIET = /^—|'s ki: |no ki on the first turn|ki fades/;

/** Something on a yokai in play besides its ki and Clear cards: Gear, a condition, a condition that can't affect it, healing on its way… */
interface Fact {
  /** Its small picture: on the card's side on the mat, and on its chip under the big card. */
  icon: string;
  name: string;
  /** What it does, in full. */
  text: string;
  /** false: not on the card's side on the mat, only on its chip (a 3D die on the mat shows it there instead). */
  onMat?: false;
}

const sentence = (x: string) => x[0].toUpperCase() + x.slice(1);

function factsOf(b: Battle, ip: InPlay): Fact[] {
  const s = b.state;
  const out: Fact[] = [];
  for (const id of ip.gear) {
    const g = b.def(id);
    out.push({ icon: gearIcon(id), name: g.name, text: 'text' in g ? g.text : '' });
  }
  if (ip.tempKi) out.push({ icon: ip.ki.slice(-ip.tempKi).map((k) => kiIcon(k, 'bt3-ki temp')).join(''), name: tx('battle.tempKi'), text: tx('battle.tempKiInfo'), onMat: false });
  const leaves = tx('battle.conditionLeaves');
  for (const c of ip.conditions) {
    const n = c === 'poisoned' ? (ip.poison ?? 10) : c === 'envenomed' ? (ip.venom ?? 10) : c === 'frostburned' ? b.frostburn(ip) : 0;
    out.push({
      icon: conditionBadge(c, b.conditionLeft(ip, c)),
      name: conditionName(c),
      text: `${local(`conditionInfo.${c}`, '').replace('{n}', String(n))} ${leaves}`.trim(),
    });
  }
  // Immunities, for good or for a while (after waking up, a Status Die's ward): the same pictures. One that lasts says until when.
  const { always, forNow } = b.immunitySpans(ip);
  const all = always === 'all' ? '' : forNow.find((x) => !x.to)?.text;
  /** The number on an immunity's icon: the turns until the longest of these ends (none has no set end). */
  const longest = (list: typeof forNow) => turnsHtml(list.some((x) => x.left === null) ? null : Math.max(0, ...list.map((x) => x.left!)));
  if (all !== undefined) out.push({ icon: `<span class="bt3-status immune">${statusArt(IMMUNE_ART.paralyzed!)}${all ? longest(forNow.filter((x) => !x.to)) : ''}</span>`, name: tx('battle.immuneAll'), text: all ? sentence(says(all)) : tx('battle.immuneAllInfo') });
  else {
    const lasts = (c: Condition) => forNow.filter((x) => x.to?.includes(c)).map((x) => sentence(says(x.text)));
    for (const c of new Set([...(always as Condition[]), ...forNow.flatMap((x) => x.to ?? [])])) {
      const art = IMMUNE_ART[c];
      // No "can't be" picture of its own: the condition's, struck through.
      const icon = art ? statusArt(art) : STATUS_ART[c] ? statusArt(STATUS_ART[c]!) : (CONDITION_ICON[c] ?? '?');
      out.push({ icon: `<span class="bt3-status immune${art ? '' : ' struck'}">${icon}${always.includes(c) ? '' : longest(forNow.filter((x) => x.to?.includes(c)))}</span>`, name: tx('battle.immuneTo', { c: conditionName(c) }), text: always.includes(c) ? tx('battle.immuneInfo') : lasts(c).join('\n') });
    }
  }
  for (const r of ip.regen ?? []) {
    const t = Math.max(1, Math.ceil((r.turn - s.turn) / 2));
    out.push({ icon: `<span class="bt3-status heal">${statusArt(HEAL_ART)}${turnsHtml(t)}</span>`, name: tx('battle.healLater'), text: t === 1 ? tx('battle.healNext', { n: r.n }) : tx('battle.healIn', { n: r.n, t }) });
  }
  // A Doom die: the number it shows now; it runs out after 1. On the mat it's a 3D die (syncMatDice), so only its chip shows it.
  if (ip.doom) out.push({ icon: `<span class="bt3-status doom"><i>${ip.doom.left}</i></span>`, name: tx('battle.doom'), text: tx('battle.doomInfo', { left: ip.doom.left, n: ip.doom.n }), onMat: false });
  // A Weighted Die it has rolled: what's on its faces now, opposite faces together.
  for (const n of Object.values(ip.weighted ?? {})) {
    const pairs = n.slice(0, n.length / 2).map((x, i) => `${x} ↔ ${n[n.length - 1 - i]}`).join(' · ');
    out.push({ icon: '<span>🎲</span>', name: tx('battle.weighted'), text: tx('battle.weightedInfo', { pairs }), onMat: false });
  }
  // A Daruma Die with an eye painted, or both.
  for (const n of Object.values(ip.eyes ?? {})) if (n) out.push({ icon: '<span class="bt3-status daruma"><i>' + '●'.repeat(n) + '○'.repeat(2 - n) + '</i></span>', name: tx('battle.daruma'), text: tx(n > 1 ? 'battle.darumaSure' : 'battle.darumaInfo'), onMat: false });
  if (ip.protectedUntil >= s.turn && s.turn) out.push({ icon: '<span>🛡</span>', name: tx('battle.protected'), text: tx('battle.protectedInfo') });
  const lasting = b.lastingText(ip).map(says);
  if (lasting.length) out.push({ icon: `<span class="bt3-lasting">⏳${turnsHtml(b.lastingLeft(ip))}</span>`, name: tx('battle.lasting'), text: lasting.map(sentence).join('\n') });
  return out;
}

/**
 * Particles over a card for a condition, looping while it lasts: poison bubbles, embers, sleep Zs,
 * sparks, circling stars. `fresh` (just given): more of them, and a flash of the colour.
 */
function conditionFx(c: string, fresh: boolean): string {
  const n = fresh ? 10 : 5;
  const glyph = c === 'asleep' ? 'Z' : c === 'drowsy' ? 'z' : c === 'confused' ? '★' : c === 'frozen' || c === 'frostburned' ? '❄' : '';
  const bits = Array.from({ length: n }, (_, i) => `<i style="--i:${i};--x:${(8 + ((i * 37) % 84)).toFixed(0)}%;--d:${(i * 0.37) % 1.8}s">${glyph}</i>`).join('');
  return `<div class="bt3-fx ${c}${fresh ? ' fresh' : ''}" aria-hidden="true">${bits}</div>`;
}

/** A ki icon (element icon, or a grey dot for Any). */
function kiIcon(el: string, cls = 'bt3-ki') {
  const e = getElement(el);
  if (!e) return `<span class="${cls} any" title="${tx('battle.any')}"></span>`;
  return `<img class="${cls}" src="${assetUrl(e.icon)}" alt="${e.name}" title="${e.name}" draggable="false">`;
}

/** The ki on a yokai: temporary ones (its last) have a dashed ring, and fade in and out. */
const kisOn = (ip: InPlay) => ip.ki.map((k, i) => kiIcon(k, i >= ip.ki.length - (ip.tempKi ?? 0) ? 'bt3-ki temp' : 'bt3-ki')).join('');

/**
 * An attack row's contents, laid out like the printed row: cost, name and damage, and under them the
 * attack's text (e.g. "Discard a Fire ki from this yokai.") so what it costs you is never hidden.
 */
function rowInner(atk: AttackDef, hits: number | null = null) {
  const line = `<span class="cost">${atk.cost.map((c) => kiIcon(c)).join('')}</span><b>${esc(atk.name)}</b>${dmgHtml(atk.damage, hits)}`;
  return atk.text ? `<span class="line">${line}</span><small>${esc(atk.text)}</small>` : line;
}

/**
 * An attack's damage. `hits` is what it would really do to the opponent's Active now (Battle.previewDamage):
 * when that differs from the printed number, the row shows it instead, coloured, with an arrow up or down.
 */
function dmgHtml(printed: number, hits: number | null) {
  if (hits === null || hits === printed) return `<span class="dmg">${printed || ''}</span>`;
  const up = hits > printed;
  const why = tx(up ? 'battle.dmgUp' : 'battle.dmgDown', { n: printed });
  return `<span class="dmg ${up ? 'up' : 'down'}" title="${esc(why)}">${hits}<i aria-hidden="true">${up ? '▲' : '▼'}</i></span>`;
}

/** Where a yokai in play's rows sit, its Clear cards' included. */
function rowsOf(b: Battle, ip: InPlay) {
  const y = b.yokaiOf(ip);
  // A Clear II that went on with no Clear I keeps its own row, and the Clear I row stays blank.
  const blank = b.stageOf(ip) - ip.clears.length;
  const rows = faceRows({ ability: y.ability, attacks: y.attacks.length, clearSlots: y.clearSlots, clears: [...Array<number>(blank).fill(1), ...ip.clears.map((id) => (b.def(id) as ClearDef).attacks.length)] });
  return { ...rows, clear: (k: number, i = 0) => rows.clear(k + blank, i) };
}

/**
 * Draws a card's face into a canvas, sharp: at its laid-out size (offsetWidth, which ignores the
 * scale of an animation in progress) times the screen's pixel ratio.
 */
/** A Gear card as a small picture. */
/** A gear's picture; one drawn in code is put in when it's ready. */
const gearIcon = (id: string) => {
  const card = getCard(id);
  const src = cardArtUrl(card, (url) => document.querySelectorAll<HTMLImageElement>(`img[data-gear="${CSS.escape(id)}"]`).forEach((img) => (img.src = url)));
  return `<img class="bt3-gear" data-gear="${esc(id)}" src="${src}" alt="" title="${esc(card.name)}">`;
};

/** Down a card's side: its Gear, conditions, what can't affect it, healing on its way, and a sign for protection and for effects that last a while. */
function tokensHtml(b: Battle, ip: InPlay): string {
  return `<div class="bt3-tokens">${factsOf(b, ip).filter((f) => f.onMat !== false).map((f) => `<span class="bt3-token" title="${esc(`${f.name}: ${f.text}`)}">${f.icon}</span>`).join('')}</div>`;
}

async function drawFace(canvas: HTMLCanvasElement, id: string) {
  const face = await getCardFace(getCard(id));
  const w = canvas.offsetWidth || 240;
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  canvas.width = Math.min(face.width, Math.max(1, Math.round(w * dpr)));
  canvas.height = Math.round((canvas.width * face.height) / face.width);
  // Halve in steps first: one big jump down (1024 px to ~200) leaves the text soft.
  let src: HTMLCanvasElement = face;
  while (src.width > canvas.width * 2) {
    const half = document.createElement('canvas');
    half.width = Math.round(src.width / 2);
    half.height = Math.round(src.height / 2);
    const h = half.getContext('2d')!;
    h.imageSmoothingQuality = 'high';
    h.drawImage(src, 0, 0, half.width, half.height);
    src = half;
  }
  const g = canvas.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, canvas.width, canvas.height);
}

/** Zone ids: me-active, me-bench-0…, opp-active, opp-bench-0…, me-deck, me-discard… */
const activeZone = (side: Side) => `${SIDE[side]}-active`;
const benchZone = (side: Side, i: number) => `${SIDE[side]}-bench-${i}`;
const yKey = (uid: number) => `y${uid}`;
/** The mat dice's colours: the Doom die dark and ominous, Ward Dice's d4 shrine green. */
const DOOM_DIE = '#4b2a6e';
const WARD_DIE = '#2f8f7f';

type Mode =
  | { k: 'idle' }
  | { k: 'retreat' }
  | { k: 'ki' }
  | { k: 'target'; index: number; copy?: { uid: number; index: number }; uids: number[]; side: Side; ability?: number; /** Which ability: the card it's on. */ card?: string; play?: number };

interface Snapshot {
  /** In-play cards by key: where they were and what they were. */
  cards: Map<string, { zone: string; rect: { x: number; y: number; w: number }; card: string; side: Side; damage: number; conds: string[]; ki: string[]; clears: string[]; gear: number }>;
  hand: Set<string>;
  oppHand: number;
  realm: string | null;
}

/** The longest the NPC thinks about one move. It starts at once, so most of this is inside its usual pause. */
const THINK_MS = 1200;

export class BattleTableScreen implements Screen {
  private el: HTMLElement | null = null;
  private back: HTMLElement | null = null;
  private table: CardTable | null = null;
  private dice: DiceRoller | null = null;
  /** The omikuji box, made the first time one is drawn. */
  private omikuji: OmikujiBox | null = null;
  /** Dice that stay on the mat beside an Active yokai (its Doom die, a ward's turns left), and the cards they're on now. */
  private matDice: MatDice | null = null;
  private matKeys = new Set<string>();
  private battle: Battle | null = null;
  /** When the turn ribbon is gone (performance.now()): nobody moves before then. */
  private bannerUntil = 0;
  private seed = 0;
  /** The last deck (DeckChoice id) and opponent element picked. */
  /** The decks picked last time (kept on the device). */
  private settings: { deck: string; npc: string } = (() => {
    try {
      return { deck: '', npc: '', ...JSON.parse(localStorage.getItem(storageKey('battleDecks')) ?? '{}') };
    } catch {
      return { deck: '', npc: '' };
    }
  })();
  private auto = false;
  /** The tutorial fight: the coach's step (tutorial.ts), or null in other battles. */
  private tut: number | null = null;
  /** Particles over the board. */
  private fx: BattleFx | null = null;
  private tutorialMode = false;
  /** XP from the battle just finished, for the result panel. */
  private xpGot = { n: 0, level: 1, up: false };
  /** The challenge being played (or picked), or null. */
  private challenge: Challenge | null = null;
  /** The random battle's level being played (or picked), or null: a challenge, or an opponent the player picked. */
  private level: RandomLevel | null = null;
  /** What the random battle just finished earned: the rewards claimed, once they are. */
  private levelWin: Promise<Reward[]> | null = null;
  /** The challenge just beaten: first time, and its reward claim. */
  private challengeWin: { first: boolean; claim: Promise<boolean> } | null = null;
  /** The challenge tasks done for the first time in the battle just ended, and the ones whose reward was claimed. */
  private tasksWon: ChallengeTask[] = [];
  private taskClaims: Promise<ChallengeTask[]> = Promise.resolve([]);
  /** The player's deck in this battle (for the challenge tasks), or null if not known (an older save). */
  private myDeck: string[] | null = null;
  private coachSaid = '';
  /** The VS intro is on: the coach waits. */
  private introOn = false;
  /** Animating (dice, NPC moves): the player waits. */
  private busy = false;
  private mode: Mode = { k: 'idle' };
  /** Setup: hand indexes placed on the mat before Ready (Active, then Bench spots). */
  private staged: { active: number | null; bench: (number | null)[] } = { active: null, bench: [] };
  /**
   * Which yokai (uid) shows in each Bench spot, per side. The rules keep the Bench as a list that
   * closes up; on screen each yokai stays in the spot it was put in.
   */
  private benchView: [(number | null)[], (number | null)[]] = [[], []];
  /** The yokai being dropped on the Bench, and the spot it was dropped on: that's where it goes. */
  private benchDrop: { uid: number; spot: number } | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** Goes up whenever the NPC should think again: a move thought out for an earlier number is dropped. */
  private thinking = 0;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private diceTimer: ReturnType<typeof setTimeout> | null = null;
  /** Each side's dice colour (its deck's), by side; null: the dice's own colours (the tutorial). */
  private diceColors: [string, string] | null = null;
  /** Clear cards still sliding into their yokai's sleeve, by yokai and row: their attack shows once they're in (performance.now()). */
  private seats = new Map<string, number>();
  /** The player's deck's card sleeve and dice look (item ids; shop cosmetics), used only while the player owns them. */
  private looks: { sleeve?: string; diceLook?: string } = {};
  /** The sleeve's back texture, drawn once it loads. */
  private sleeveTex: { id: string; tex: THREE.Texture } | null = null;
  /** The recorded beat being drawn (a checkup's damage sounds like its condition, not a blow). */
  private beat: 'hit' | 'checkup' | 'ko' | null = null;
  private ro: ResizeObserver | null = null;
  /** What the bottom sheet shows (re-opened after each update for a yokai). */
  private sheet: { k: 'yokai'; uid: number } | { k: 'menu' } | { k: 'card' } | { k: 'result' } | null = null;
  /** Closes the open overlay (a pile, a reveal), if any. */
  private closeOverlay: (() => void) | null = null;
  private lastTurnShown = 0;
  /** The yokai shown big (tapped), kept up to date as the battle moves. */
  private focusUid: number | null = null;
  /** The chip under the big card whose text is showing (factsOf's index). */
  private factOpen: number | null = null;
  /** When that card opened (performance.now()): taps right after are the rest of a double tap. */
  private focusAt = 0;
  /** Damage you did, and by which of your cards (for the end screen's card of the game). */
  private damageDone = 0;
  private mvp = new Map<string, number>();
  private alive = false;

  constructor(private ctx: AppContext) {}

  async mount(params: URLSearchParams) {
    this.alive = true;
    // Dev builds: a handle for scripted tests (scripts/shots.mjs battle-play).
    if (import.meta.env.DEV) (window as unknown as { __battle: unknown }).__battle = this;
    const el = document.createElement('div');
    el.className = 'screen bt3';
    el.style.setProperty('--bt3-close', cssUrl(ART.close));
    el.style.setProperty('--bt3-close-on', cssUrl(ART.closeOn));
    this.ctx.root.append(el);
    this.el = el;
    // Menu sounds for the screens before a battle. Capture: the tap's own handler redraws the screen.
    el.addEventListener(
      'click',
      (e) => {
        const t = e.target as HTMLElement;
        if (!el.classList.contains('bt3-picker')) return;
        if (t.closest('.dk-back')) return sound('cancel');
        if (t.closest('.dk-tile, .bt3-mode-rules')) return sound('menu');
        const row = t.closest<HTMLElement>('[data-ch]');
        if (row && row.dataset.unlocked !== 'true' && !t.closest('[data-claim]')) return sound('cant');
        // Going somewhere (a mode, a set, a challenge, a level): the soft tap. Doing something (start, claim): confirm.
        if (t.closest('.bt3-mode-tut, .bt3-start, [data-claim], [data-free]')) {
          loadSounds();
          sound('confirm');
        } else if (t.closest('.bt3-mode, [data-ch], [data-set], [data-level]')) {
          loadSounds();
          sound('nav');
        }
      },
      true,
    );
    await this.ctx.decks.load();
    if (!this.alive || this.el !== el) return;
    if (params.has('continue')) {
      // From the prompt at launch. Reloading the page asks again.
      history.replaceState(null, '', '#/battle');
      return this.resume();
    }
    this.showModes();
    askResume(this.ctx.backend, { resume: () => this.resume(), giveUp: () => this.showModes() });
  }

  unmount() {
    this.alive = false;
    this.endBattleView();
    this.el?.remove();
    this.el = null;
  }

  private endBattleView() {
    for (const t of [this.timer, this.toastTimer, this.diceTimer]) if (t) clearTimeout(t);
    this.timer = this.toastTimer = this.diceTimer = null;
    this.thinking++;
    stopVoice();
    this.introOn = false;
    this.closeOverlay?.();
    this.closeOverlay = null;
    this.table?.dispose();
    this.table = null;
    this.dice?.dispose();
    this.dice = null;
    this.omikuji?.dispose();
    this.omikuji = null;
    this.matDice?.dispose();
    this.matDice = null;
    this.sleeveTex?.tex.dispose();
    this.sleeveTex = null;
    this.matKeys.clear();
    this.fx?.dispose();
    this.fx = null;
    this.ro?.disconnect();
    this.ro = null;
    this.back?.remove();
    this.back = null;
    document.body.classList.remove('battle-on');
    holdCelebrations('battle', false);
    this.battle = null;
    this.busy = false;
  }

  // ------------------------------------------------------------------ picker

  /** The Battle tab: Tutorial (big until it's done), Random battle, Challenges. */
  private showModes() {
    this.endBattleView();
    const el = this.el!;
    const done = tutorialDone(this.ctx.backend);
    const open = [...this.challengeSets().flatMap(challengesOf), ...this.openOpponents().flat()];
    const cleared = open.filter((c) => this.challengeState(c).cleared).length;
    const toClaim = open.filter((c) => this.challengeState(c).claimable).length;
    const levelClaims = RANDOM_LEVELS.flatMap((l) => levelTasks(this.ctx, l)).filter((x) => x.claimable).length;
    const mode = (cls: string, title: string, sub: string, extra = '') => `<button class="bt3-mode ${cls}"><b>${title}</b><small>${sub}</small>${extra}</button>`;
    const left = savedBattle(this.ctx.backend);
    el.className = 'screen bt3 bt3-picker';
    el.innerHTML = `
      <div class="bt3-modes">
        <h1 class="bt3-modes-title">${tx('battle.title')}</h1>
        ${left ? mode('resume', tx('resume.continue'), esc(`${savedLabel(left)} · ${savedProgress(left)}`)) : ''}
        ${done ? '' : mode('tutorial big', tx('tutorial.title'), tx('tutorial.blurb'))}
        ${mode('random', tx('battle.randomBattle'), tx('battle.randomBlurb'), levelClaims ? `<i class="bt3-mode-badge">${levelClaims}</i>` : '')}
        ${mode('challenges', tx('challenge.title'), tx('challenge.blurb', { n: cleared, of: open.length }), toClaim ? `<i class="bt3-mode-badge">${toClaim}</i>` : '')}
        <div class="bt3-mode-small">
          ${done ? `<button class="btn small bt3-mode-tut">${tx('tutorial.title')}</button>` : ''}
          <button class="btn small bt3-mode-rules">${tx('rulesPage.title')}</button>
        </div>
      </div>`;
    el.querySelector('.bt3-mode.tutorial, .bt3-mode-tut')?.addEventListener('click', () => void this.start(true));
    el.querySelector('.bt3-mode-rules')!.addEventListener('click', () => openRules());
    el.querySelector('.bt3-mode.resume')?.addEventListener('click', () => this.resume());
    el.querySelector('.bt3-mode.random')!.addEventListener('click', () => this.showLevels());
    el.querySelector('.bt3-mode.challenges')!.addEventListener('click', () => this.showChallenges());
  }

  /** Random battle: pick a level (the NPC brings a random deck of it), or pick the opponent's deck yourself. */
  private showLevels() {
    this.endBattleView();
    this.challenge = null;
    this.level = null;
    const el = this.el!;
    el.className = 'screen bt3 bt3-picker';
    const sets = this.challengeSets();
    const rows = RANDOM_LEVELS.map((level, i) => {
      const n = levelDecks(level, sets).length;
      if (!n) return '';
      const tasks = levelTasks(this.ctx, level);
      const claims = tasks.filter((x) => x.claimable).length;
      const next = tasks.find((x) => !x.claimed && !x.claimable);
      const streak = streakOf(level);
      const zeni = winReward(level);
      const won = (this.ctx.backend.state.stats[levelStats(level).wins] ?? 0) > 0;
      const status = claims
        ? `<button class="btn small primary" data-claim="${level}">${tx('challenge.claim')}</button>`
        : next
          ? `<span class="bt3-ch-reward">${esc(tx(next.win ? 'challenge.firstWin' : 'randomLevels.points', { reward: giftRewardText(next.reward), have: next.have, of: next.target }))}</span>`
          : tasks.length
            ? `<span class="bt3-ch-done">✓ ${tx('randomLevels.allDone')}</span>`
            : '';
      return `<div class="bt3-ch" data-level="${level}" role="button" tabindex="0">
        <span class="bt3-ch-n">${i + 1}</span>
        <span class="bt3-ch-text"><b>${esc(levelName(level))}</b><small>${esc([tx('randomLevels.decks', { n }), zeni ? tx(won ? 'randomLevels.eachWin' : 'randomLevels.laterWins', { reward: giftRewardText(zeni) }) : '', streak.best ? tx('randomLevels.streak', streak) : ''].filter(Boolean).join(' · '))}</small>${status}</span>
      </div>`;
    }).join('');
    el.innerHTML = `
      <button class="btn small dk-back">‹ ${tx('battle.back')}</button>
      <div class="bt3-modes bt3-challenges">
        <h1 class="bt3-modes-title">${tx('battle.randomBattle')}</h1>
        <p class="bt3-ch-hint">${tx('randomLevels.hint')}</p>
        ${rows}
        <button class="btn" data-free>${tx('randomLevels.free')}</button>
      </div>`;
    el.querySelector('.dk-back')!.addEventListener('click', () => this.showModes());
    el.querySelector('[data-free]')!.addEventListener('click', () => this.showPicker());
    el.querySelectorAll<HTMLElement>('[data-claim]').forEach((btn) =>
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        btn.setAttribute('disabled', '');
        void this.claimLevel(btn.dataset.claim as RandomLevel).then(() => this.alive && this.level === null && this.showLevels());
      }),
    );
    el.querySelectorAll<HTMLElement>('[data-level]').forEach((row) => {
      const open = () => {
        this.level = row.dataset.level as RandomLevel;
        this.showPicker();
      };
      row.addEventListener('click', open);
      row.addEventListener('keydown', (e) => e.key === 'Enter' && e.target === row && open());
    });
  }

  /** Claims every reward reached at a level; gives what they were. */
  private async claimLevel(level: RandomLevel): Promise<Reward[]> {
    const got: Reward[] = [];
    for (const task of [...levelTasks(this.ctx, level), ...streakTasks(this.ctx, level)]) {
      if (!task.claimable) continue;
      if (!(await this.claim(task.id))) break;
      got.push(task.reward);
    }
    return got;
  }

  /** Has the player beaten this challenge, and is its first-win reward still to claim? */
  private challengeState(c: Challenge) {
    const st = this.ctx.backend.state;
    const m = challengeMission(c.id);
    const cleared = (st.stats[m.stat] ?? 0) > 0;
    const claimed = st.giftsClaimed.includes(`ach:${m.ach}`);
    const list = challengesOf(c.setId);
    const index = list.indexOf(c);
    const previous = index > 0 ? list[index - 1] : null;
    // A character (opponents.ts) is open from the start.
    const unlocked = c.setId === OPPONENT_SET || !previous || (st.stats[challengeMission(previous.id).stat] ?? 0) > 0;
    // Tasks done whose reward wasn't claimed (the claim after the battle failed).
    const tasksToClaim = challengeTasks(c).filter((task) => (st.stats[taskStat(c.id, task.id)] ?? 0) > 0 && !st.giftsClaimed.includes(`ach:${taskMission(c.id, task.id)}`));
    return { cleared, claimed, claimable: (cleared && !claimed) || tasksToClaim.length > 0, tasksToClaim, unlocked };
  }

  /** How many of a challenge's tasks are done. */
  private tasksDone(c: Challenge) {
    const tasks = challengeTasks(c);
    return { n: tasks.filter((task) => this.ctx.backend.state.stats[taskStat(c.id, task.id)]).length, of: tasks.length };
  }

  /** A challenge's tasks on its deck pick: done, or whether the deck picked can do it. */
  private taskList(c: Challenge, deck: string[] | null): string {
    const rows = challengeTasks(c).map((task) => {
      const done = !!this.ctx.backend.state.stats[taskStat(c.id, task.id)];
      const fits = task.id === 'clean' || (!!deck && deckMeets(task, deck));
      const note = done ? tx('challenge.tasks.done') : task.id === 'clean' ? '' : tx(fits ? 'challenge.tasks.deckYes' : 'challenge.tasks.deckNo');
      return `<li class="${done ? 'done' : fits ? 'fits' : 'off'}"><i>${done ? '✓' : '○'}</i><span>${esc(taskText(task))}</span>${note ? `<small>${esc(note)}</small>` : ''}</li>`;
    });
    return `<section class="bt3-tasks"><h2>${esc(tx('challenge.tasks.title', { reward: giftRewardText(TASK_REWARD) }))}</h2><ul>${rows.join('')}</ul></section>`;
  }

  /**
   * The sets whose challenges this player can play: Jōmon, and each later set once they own one of
   * its cards (an admin sees every set whose packs they can see).
   */
  private challengeSets(): string[] {
    const owned = new Set<string>();
    for (const [id, n] of Object.entries(this.ctx.backend.state.owned)) {
      if (!n) continue;
      try {
        owned.add(getCard(id).setId);
      } catch {
        /* a card this client doesn't show */
      }
    }
    const admin = isAdmin();
    return CHALLENGE_SETS.filter((s, i) => i === 0 || owned.has(s) || (admin && PACKS.some((p) => p.setId === s)));
  }

  /** The characters' decks this player can play (opponents.ts): one a set they can play, by character. */
  private openOpponents(): OpponentChallenge[][] {
    return openOpponents(this.challengeSets());
  }

  /**
   * Challenges: straight to Jōmon's, or a pick of set once the player can play another (or
   * a character, opponents.ts, each its own row there).
   */
  private showChallenges() {
    const sets = this.challengeSets();
    if (this.hasChallengeSets()) this.showChallengeSets(sets);
    else this.showChallengeList(sets[0]);
  }

  /** Is there a pick of set (or character) above a set's challenges? */
  private hasChallengeSets() {
    return this.challengeSets().length > 1 || this.openOpponents().length > 0;
  }

  /** The back button from a set's challenges or a challenge's deck pick. */
  private backFromChallenges() {
    if (this.hasChallengeSets()) this.showChallenges();
    else this.showModes();
  }

  /** Back from a challenge's deck pick or result: its set's list, or the character's (or the pick of set, for one deck). */
  private backToChallenge(c: Challenge) {
    if (c.setId !== OPPONENT_SET) return this.showChallengeList(c.setId);
    const decks = this.openOpponents().find((g) => g.some((d) => d.id === c.id));
    if (decks && decks.length > 1) this.showOpponentList(decks[0].id);
    else this.showChallenges();
  }

  /** A challenge's status: its claim button, cleared, locked, or its first-win reward. */
  private challengeStatus(c: Challenge) {
    const st = this.challengeState(c);
    const reward = challengeRewardText(c);
    return st.claimable
      ? `<button class="btn small primary" data-claim="${c.id}">${tx('challenge.claim')}</button>`
      : st.cleared
        ? `<span class="bt3-ch-done">✓ ${tx('challenge.cleared')}</span>`
        : !st.unlocked
          ? `<span class="bt3-ch-reward">${tx('challenge.locked')}</span>`
          : reward
            ? `<span class="bt3-ch-reward">${esc(tx('challenge.firstWin', { reward }))}</span>`
            : '';
  }

  /**
   * A character's row on the pick of set (opponents.ts), with their picture: with one deck
   * open, that challenge (straight to the deck pick); with more, how many are cleared (to their list).
   */
  private opponentRow(decks: OpponentChallenge[]) {
    const [first] = decks;
    const who = first.opponent;
    if (decks.length === 1) {
      const c = first;
      return `<div class="bt3-ch bt3-ch-set bt3-ch-opponent ${this.challengeState(c).cleared ? 'cleared' : ''}" data-opponent="${esc(c.id)}" role="button" tabindex="0">
        <img class="bt3-ch-art" src="${assetUrl(who.art)}" alt="" />
        <span class="bt3-ch-text"><b>${esc(who.name)}</b><small>${esc([local(`challenge.levels.${c.difficulty}`, c.difficulty), local(`challenges.${c.id}.blurb`, c.blurb)].filter(Boolean).join(' · '))}</small>
          <span class="bt3-ch-ki">${c.ki.map((k) => kiIcon(k)).join('')}</span>${this.challengeStatus(c)}</span>
      </div>`;
    }
    const cleared = decks.filter((c) => this.challengeState(c).cleared).length;
    const toClaim = decks.filter((c) => this.challengeState(c).claimable).length;
    return `<div class="bt3-ch bt3-ch-set bt3-ch-opponent ${cleared === decks.length ? 'cleared' : ''}" data-opponent-list="${esc(first.id)}" role="button" tabindex="0">
        <img class="bt3-ch-art" src="${assetUrl(who.art)}" alt="" />
        <span class="bt3-ch-text"><b>${esc(who.name)}</b><small>${esc([local(`challenges.${first.id}.blurb`, first.blurb), tx('challenge.blurb', { n: cleared, of: decks.length })].filter(Boolean).join(' · '))}</small></span>
        ${toClaim ? `<i class="bt3-mode-badge">${toClaim}</i>` : ''}
      </div>`;
  }

  /** A character's decks, one a set the player can play, in any order (opponents.ts). */
  private showOpponentList(firstId: string) {
    const decks = this.openOpponents().find((g) => g[0].id === firstId);
    if (!decks) return this.showChallenges();
    this.endBattleView();
    const el = this.el!;
    el.className = 'screen bt3 bt3-picker';
    const rows = decks.map((c) => `<div class="bt3-ch bt3-ch-set ${this.challengeState(c).cleared ? 'cleared' : ''}" data-ch="${esc(c.id)}" role="button" tabindex="0">
        <img class="bt3-ch-art" src="${assetUrl(challengeSetArt(c.unlockSet))}" alt="" />
        <span class="bt3-ch-text"><b>${esc(game.setNames[c.unlockSet] ?? c.unlockSet)}</b><small>${esc([local(`challenge.levels.${c.difficulty}`, c.difficulty), challengeName(c) !== c.name ? challengeName(c) : ''].filter(Boolean).join(' · '))}</small>
          <span class="bt3-ch-ki">${c.ki.map((k) => kiIcon(k)).join('')}</span>${this.challengeStatus(c)}</span>
      </div>`).join('');
    el.innerHTML = `
      <button class="btn small dk-back">‹ ${tx('battle.back')}</button>
      <div class="bt3-modes bt3-challenges">
        <h1 class="bt3-modes-title">${esc(decks[0].opponent.name)}</h1>
        <p class="bt3-ch-hint">${tx('challenge.opponentHint')}</p>
        ${rows}
      </div>`;
    el.querySelector('.dk-back')!.addEventListener('click', () => this.showChallenges());
    el.querySelectorAll<HTMLElement>('[data-claim]').forEach((btn) =>
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        btn.setAttribute('disabled', '');
        void this.claimChallenge(btn.dataset.claim!).then(() => this.alive && this.showOpponentList(firstId));
      }),
    );
    el.querySelectorAll<HTMLElement>('[data-ch]').forEach((row) => {
      const open = () => {
        this.level = null;
        this.challenge = opponentChallenge(row.dataset.ch);
        this.showPicker();
      };
      row.addEventListener('click', open);
      row.addEventListener('keydown', (e) => e.key === 'Enter' && e.target === row && open());
    });
  }

  /** Which set's challenges to play: each with its festival and how many are cleared. */
  private showChallengeSets(sets: string[]) {
    this.endBattleView();
    const el = this.el!;
    el.className = 'screen bt3 bt3-picker';
    const rows = sets.map((setId) => {
      const list = challengesOf(setId);
      const cleared = list.filter((c) => this.challengeState(c).cleared).length;
      const toClaim = list.filter((c) => this.challengeState(c).claimable).length;
      return `<div class="bt3-ch bt3-ch-set ${cleared === list.length ? 'cleared' : ''}" data-set="${esc(setId)}" role="button" tabindex="0">
        <img class="bt3-ch-art" src="${assetUrl(challengeSetArt(setId))}" alt="" />
        <span class="bt3-ch-text"><b>${esc(game.setNames[setId] ?? setId)}</b><small>${esc(tx('challenge.blurb', { n: cleared, of: list.length }))}</small></span>
        ${toClaim ? `<i class="bt3-mode-badge">${toClaim}</i>` : ''}
      </div>`;
    }).join('') + this.openOpponents().map((decks) => this.opponentRow(decks)).join('');
    el.innerHTML = `
      <button class="btn small dk-back">‹ ${tx('battle.back')}</button>
      <div class="bt3-modes bt3-challenges">
        <h1 class="bt3-modes-title">${tx('challenge.title')}</h1>
        <p class="bt3-ch-hint">${tx(sets.length > 1 ? 'challenge.pickSet' : 'challenge.pickOpponent')}</p>
        ${rows}
      </div>`;
    el.querySelector('.dk-back')!.addEventListener('click', () => this.showModes());
    el.querySelectorAll<HTMLElement>('[data-set]').forEach((row) => {
      const open = () => this.showChallengeList(row.dataset.set!);
      row.addEventListener('click', open);
      row.addEventListener('keydown', (e) => e.key === 'Enter' && open());
    });
    // A character with one deck open: straight to the deck pick, its reward claimed from here; with more, their list.
    el.querySelectorAll<HTMLElement>('[data-opponent-list]').forEach((row) => {
      const open = () => this.showOpponentList(row.dataset.opponentList!);
      row.addEventListener('click', open);
      row.addEventListener('keydown', (e) => e.key === 'Enter' && open());
    });
    el.querySelectorAll<HTMLElement>('[data-claim]').forEach((btn) =>
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        btn.setAttribute('disabled', '');
        void this.claimChallenge(btn.dataset.claim!).then(() => this.alive && this.showChallenges());
      }),
    );
    el.querySelectorAll<HTMLElement>('[data-opponent]').forEach((row) => {
      const open = () => {
        this.level = null;
        this.challenge = opponentChallenge(row.dataset.opponent);
        this.showPicker();
      };
      row.addEventListener('click', open);
      row.addEventListener('keydown', (e) => e.key === 'Enter' && e.target === row && open());
    });
  }

  /** One set's challenges: NPC decks to beat in order, each with a reward the first time. */
  private showChallengeList(setId: string) {
    this.endBattleView();
    const el = this.el!;
    el.className = 'screen bt3 bt3-picker';
    const rows = challengesOf(setId).map((c, i) => {
      const st = this.challengeState(c);
      const reward = challengeRewardText(c);
      const status = st.claimable
        ? `<button class="btn small primary" data-claim="${c.id}">${tx('challenge.claim')}</button>`
        : st.cleared
          ? `<span class="bt3-ch-done">✓ ${tx('challenge.cleared')}</span>`
          : !st.unlocked
            ? `<span class="bt3-ch-reward">${tx('challenge.locked')}</span>`
          : reward
            ? `<span class="bt3-ch-reward">${esc(tx('challenge.firstWin', { reward }))}</span>`
            : '';
      return `<div class="bt3-ch ${st.cleared ? 'cleared' : ''} ${st.unlocked ? '' : 'locked'}" data-ch="${c.id}" data-unlocked="${st.unlocked}" role="button" aria-disabled="${!st.unlocked}" tabindex="${st.unlocked ? 0 : -1}">
        <span class="bt3-ch-n">${i + 1}</span>
        <span class="bt3-ch-text"><b>${esc(challengeName(c))}</b><small>${esc([local(`challenge.levels.${c.difficulty}`, c.difficulty), local(`challenges.${c.id}.blurb`, c.blurb), tx('challenge.tasksCount', this.tasksDone(c))].filter(Boolean).join(' · '))}</small>
          <span class="bt3-ch-ki">${c.ki.map((k) => kiIcon(k)).join('')}</span>${status}</span>
      </div>`;
    }).join('');
    el.innerHTML = `
      <button class="btn small dk-back">‹ ${tx('battle.back')}</button>
      <div class="bt3-modes bt3-challenges">
        <h1 class="bt3-modes-title">${CHALLENGE_SETS.length > 1 && setId !== CHALLENGE_SETS[0] ? esc(game.setNames[setId] ?? setId) : tx('challenge.title')}</h1>
        <p class="bt3-ch-hint">${tx('challenge.hint')}</p>
        ${rows}
      </div>`;
    el.querySelector('.dk-back')!.addEventListener('click', () => this.backFromChallenges());
    el.querySelectorAll<HTMLElement>('[data-claim]').forEach((btn) =>
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        void this.claimChallenge(btn.dataset.claim!).then(() => this.alive && this.showChallengeList(setId));
      }),
    );
    el.querySelectorAll<HTMLElement>('[data-ch]').forEach((row) =>
      row.addEventListener('click', () => {
        if (row.dataset.unlocked !== 'true') return;
        this.level = null;
        this.challenge = challengesOf(setId).find((c) => c.id === row.dataset.ch) ?? null;
        this.showPicker();
      }),
    );
  }

  /** Claims a challenge's first-win reward (packs open right away), then its tasks' still to claim. */
  private async claimChallenge(id: string): Promise<boolean> {
    const c = CHALLENGES.find((x) => x.id === id);
    if (!c) return false;
    const st = this.challengeState(c);
    if (st.cleared && !st.claimed && !(await this.claim(challengeMission(id).ach))) return false;
    for (const task of st.tasksToClaim) if (!(await this.claim(taskMission(id, task.id)))) return false;
    return true;
  }

  /** Claims a mission's reward; says so when it can't. */
  private async claim(mission: string): Promise<boolean> {
    try {
      await this.ctx.backend.claimGift(`ach:${mission}`);
      return true;
    } catch (e) {
      this.toast(e instanceof Error ? e.message : String(e));
      return false;
    }
  }

  private showPicker() {
    this.endBattleView();
    const el = this.el!;
    const mine = deckChoices(this.ctx);
    const theirs = npcChoices();
    // Keep the last picks if they still work, else the first deck that does.
    const me = mine.find((c) => c.id === this.settings.deck && !c.problem) ?? mine.find((c) => !c.problem) ?? null;
    // A challenge's deck, or a level's (a surprise); else one the player picks.
    const fixed = this.challenge ? challengeChoice(this.challenge) : this.level ? levelChoice(this.level) : null;
    const nth = this.challenge ? challengesOf(this.challenge.setId).indexOf(this.challenge) + 1 : fixed ? RANDOM_LEVELS.indexOf(this.level!) + 1 : 0;
    const npc = fixed ?? theirs.find((c) => c.id === this.settings.npc) ?? theirs[0];
    this.settings.deck = me?.id ?? '';
    if (!fixed) this.settings.npc = npc.id;
    el.className = 'screen bt3 bt3-picker';
    // The NPC on top, you at the bottom: the same sides as on the mat.
    el.innerHTML = `
      ${parseProblems.length ? `<p class="bt3-warn">${parseProblems.length} card text problem(s): run npm run battle:test.</p>` : ''}
      <button class="btn small dk-back">‹ ${tx('battle.back')}</button>
      <div class="dk-start">
        <section class="dk-who opp ${fixed ? 'fixed' : ''}"><h2>${this.challenge ? esc(opponentTitle(this.challenge) ?? tx('challenge.vs', { n: nth })) : tx('battle.opponent')}</h2>${deckTile(npc, nth || theirs.indexOf(npc) + 1)}</section>
        <div class="dk-vs">VS</div>
        <section class="dk-who me"><h2>${tx('battle.yourDeck')}</h2>${deckTile(me, me ? mine.indexOf(me) + 1 : 0)}</section>
        ${this.challenge ? this.taskList(this.challenge, me?.cards ?? null) : ''}
        <button class="btn primary bt3-start" ${me && !fixed?.problem ? '' : 'disabled'}>${tx('battle.start')}</button>
      </div>`;
    paintTiles(el);
    const save = () => {
      try {
        localStorage.setItem(storageKey('battleDecks'), JSON.stringify(this.settings));
      } catch {
        /* storage unavailable */
      }
    };
    el.querySelector('.dk-who.me .dk-tile')!.addEventListener('click', async () => {
      const id = await openDeckSheet(
        tx('battle.selectDeck'),
        [
          { id: 'mine', label: tx('battle.myDecks'), choices: mine.filter((c) => c.group === 'mine'), build: true, empty: tx('battle.noDecks') },
          { id: 'rental', label: tx('battle.rentalDecks'), choices: mine.filter((c) => c.group === 'rental') },
        ],
        this.settings.deck,
      );
      if (id === null) return;
      this.settings.deck = id;
      save();
      this.showPicker();
    });
    el.querySelector('.dk-who.opp .dk-tile')!.addEventListener('click', async () => {
      if (fixed) return;
      const id = await openDeckSheet(
        tx('battle.npcDeck'),
        [
          { id: 'random', label: tx('battle.randomDecks'), choices: theirs.filter((c) => c.group !== 'rental') },
          { id: 'rental', label: tx('battle.rentalDecks'), choices: theirs.filter((c) => c.group === 'rental') },
        ],
        this.settings.npc,
      );
      if (id === null) return;
      this.settings.npc = id;
      save();
      this.showPicker();
    });
    el.querySelector('.bt3-start')!.addEventListener('click', () => void this.start());
    el.querySelector('.dk-back')!.addEventListener('click', () => (this.challenge ? this.backToChallenge(this.challenge) : this.showLevels()));
  }

  private async start(tutorial = this.tutorialMode) {
    if (savedBattle(this.ctx.backend) && !(await this.askGiveUp(tx('resume.replace')))) return;
    if (!this.alive) return;
    this.tutorialMode = tutorial;
    if (tutorial) this.challenge = this.level = null;
    this.tut = null;
    this.coachSaid = '';
    try {
      if (tutorial) {
        // Stacked decks and the NPC first, so the coach's steps always line up.
        this.seed = TUTORIAL_SEED;
        this.battle = new Battle(battleRules, { seed: this.seed, players: tutorialPlayers(['Player', 'NPC']), stacked: { first: NPC } });
        this.tut = 0;
        loadSounds();
        loadVoice(COACH_LINES);
        this.auto = false;
        this.diceColors = null;
        this.looks = {};
      } else {
        const choices = deckChoices(this.ctx);
        const choice = choices.find((c) => c.id === this.settings.deck && !c.problem) ?? choices.find((c) => !c.problem);
        if (!choice) return this.showPicker();
        const npc = this.challenge ? challengeChoice(this.challenge) : this.level ? this.surprise(this.level) : (npcChoices().find((c) => c.id === this.settings.npc) ?? npcChoices()[0]);
        // A later set's challenge can wait on cards not made yet (admin stand-ins).
        if (npc.problem && npc.cards) return this.showPicker();
        this.seed = (Date.now() % 1e9) | 0;
        const players = buildPlayers(choice, npc, this.seed);
        this.myDeck = [...players[ME].deck];
        this.battle = new Battle(battleRules, { seed: this.seed, players });
        this.diceColors = diceColors(choice, npc);
        this.looks = { sleeve: choice.sleeve, diceLook: choice.diceLook };
        if (this.level) startStreakBattle(this.level);
        // A character's challenge (opponents.ts): she says hello.
        const opponent = opponentOf(this.challenge?.id);
        if (opponent) {
          loadOpponent(opponent);
          opponentSay(opponent.lines.start);
        }
      }
    } catch (e) {
      this.toast(e instanceof Error ? e.message : String(e));
      return;
    }
    this.benchView = [Array(battleRules.benchSize).fill(null), Array(battleRules.benchSize).fill(null)];
    this.damageDone = 0;
    this.mvp = new Map();
    this.freshBoard();
    this.save();
    void this.opening();
  }

  /** The board for `this.battle`, with nothing picked or open. */
  private freshBoard() {
    this.busy = false;
    this.mode = { k: 'idle' };
    this.staged = { active: null, bench: Array(battleRules.benchSize).fill(null) };
    this.sheet = null;
    this.lastTurnShown = 0;
    this.focusUid = null;
    this.buildBoard();
  }

  /** One of the player's cosmetics by id, if they still own it. */
  private ownedLook(id: string | undefined) {
    const item = id ? ITEMS.find((i) => i.id === id) : undefined;
    return item && (this.ctx.backend.state.items[item.id] ?? 0) > 0 ? item : null;
  }

  /** The player's card sleeve as a texture (drawn into it once it loads), or null for the game's back. */
  private sleeveBack(): THREE.Texture | null {
    const item = this.ownedLook(this.looks.sleeve);
    if (!item?.sleeve) return null;
    if (this.sleeveTex?.id !== item.id) {
      this.sleeveTex?.tex.dispose();
      const canvas = document.createElement('canvas');
      canvas.width = FACE_W;
      canvas.height = FACE_H;
      const tex = createBackTexture(canvas, this.ctx.anisotropy);
      this.sleeveTex = { id: item.id, tex };
      void getSleeveBack(item.id, item.sleeve).then((back) => {
        canvas.getContext('2d')!.drawImage(back, 0, 0, FACE_W, FACE_H);
        tex.needsUpdate = true;
      });
    }
    return this.sleeveTex.tex;
  }

  /** A side's dice: the player's dice look if they have one, else the side's colour. */
  private dieColor(who: Side): DieColor | undefined {
    const look = who === ME ? this.ownedLook(this.looks.diceLook)?.dice : undefined;
    return look ?? this.diceColors?.[who];
  }

  // ------------------------------------------------------------------ leaving and coming back

  /** Keeps the battle on this device as it is now (saved.ts). */
  private save() {
    saveBattle(this.ctx.backend, {
      state: this.battle!.state,
      seed: this.seed,
      challenge: this.challenge?.id ?? null,
      level: this.level,
      tut: this.tut,
      diceColors: this.diceColors,
      looks: this.looks,
      benchView: this.benchView,
      damageDone: this.damageDone,
      mvp: [...this.mvp],
      deck: this.myDeck,
    });
  }

  /** Carries on with the battle left unfinished. */
  private resume() {
    const saved = savedBattle(this.ctx.backend);
    if (!saved) return this.showModes();
    this.endBattleView();
    loadSounds();
    rememberMessages(saved.messages);
    this.tut = saved.tut;
    this.tutorialMode = saved.tut !== null;
    if (this.tutorialMode) loadVoice(COACH_LINES);
    this.coachSaid = '';
    this.challenge = CHALLENGES.find((c) => c.id === saved.challenge) ?? null;
    const opponent = opponentOf(this.challenge?.id);
    if (opponent) loadOpponent(opponent);
    this.level = RANDOM_LEVELS.find((l) => l === saved.level) ?? null;
    this.auto = false;
    this.seed = saved.seed;
    this.diceColors = saved.diceColors;
    this.looks = saved.looks ?? {};
    this.benchView = saved.benchView;
    this.damageDone = saved.damageDone;
    this.mvp = new Map(saved.mvp);
    this.myDeck = saved.deck ?? null;
    const b = (this.battle = Battle.restore(battleRules, saved.state));
    this.freshBoard();
    this.sync(null);
    // Left while the last blow was still being shown: straight to the result.
    if (b.state.phase === 'over') return this.showResult();
    if (b.state.phase === 'setup') this.say(tx(this.tut !== null ? 'battle.setupHint' : b.state.first === ME ? 'battle.setupMeFirst' : 'battle.setupNpcFirst'));
    this.schedule();
  }

  /** A random deck of this level, not the one just played when there's another. */
  private surprise(level: RandomLevel) {
    const all = levelDecks(level, this.challengeSets());
    const fresh = all.filter((d) => d.id !== this.lastSurprise);
    const list = fresh.length ? fresh : all;
    const pick = list[Math.floor(Math.random() * list.length)] ?? npcChoices()[0];
    this.lastSurprise = pick.id;
    return pick;
  }
  private lastSurprise = '';

  /** The start: You VS NPC, the roll for who goes first, then setup. (The tutorial has no roll.) */
  private async opening() {
    const b = this.battle!;
    const alive = () => this.alive && this.battle === b;
    const rolls = b.state.log.filter((l) => l.rolls);
    const intro = this.vsIntro();
    if (this.tut !== null) {
      // The coach waits for the intro: she speaks once the board can be played.
      this.busy = true;
      this.introOn = true;
      this.sync(null);
      await intro;
      if (!alive()) return;
      this.introOn = false;
      this.busy = false;
    }
    if (rolls.length) {
      this.busy = true;
      this.sync(null);
      this.say(tx('battle.whoFirst'));
      await intro;
      for (const roll of rolls) if (alive()) await this.showRoll(roll);
      if (!alive()) return;
      this.hideDice();
      this.busy = false;
    }
    this.sync(null);
    // Short, so it fits beside the Ready button.
    if (b.state.phase === 'setup') this.say(tx(!rolls.length ? 'battle.setupHint' : b.state.first === ME ? 'battle.setupMeFirst' : 'battle.setupNpcFirst'));
    this.schedule();
  }

  // ------------------------------------------------------------------ board

  private buildBoard() {
    const el = this.el!;
    document.body.classList.add('battle-on');
    // Reward windows (collection rewards, emblems) wait until the battle is left.
    holdCelebrations('battle', true);
    el.className = 'screen bt3 bt3-game';
    // A character's challenge (opponents.ts): on a phone her hand fans tighter, leaving room for her head.
    if (opponentOf(this.challenge?.id)) el.classList.add('vs-opponent');
    const slot = (id: string, cls = '') => `<div class="bt3-slot ${cls}" data-zone="${id}"><div class="bt3-hud"></div></div>`;
    // No counts on the piles: tap the deck for its count, the discard pile for its cards.
    const pile = (id: string) => `<div class="bt3-pile">${slot(id, 'pile')}</div>`;
    // The layout: the Active in front, the Bench behind it; the deck beside the Active, the
    // discard beside the Bench, the ki pool in the outer corner. The NPC's side is the same turned round.
    const side = (s: Side) => {
      const n = SIDE[s];
      const bench = `<div class="bt3-row bench">${Array.from({ length: battleRules.benchSize }, (_, i) => slot(benchZone(s, i), 'bench')).join('')}</div>`;
      const front = `<div class="bt3-row front">${slot(activeZone(s), 'active')}</div>`;
      const deck = `<div class="bt3-at deck">${pile(`${n}-deck`)}</div>`;
      const discard = `<div class="bt3-at discard">${pile(`${n}-discard`)}</div>`;
      const pool = `<div class="bt3-pool" data-info="${s}"></div>`;
      return `<section class="bt3-side ${n}" data-side="${s}">${front}${bench}${deck}${discard}${pool}</section>`;
    };
    el.innerHTML = `
      <div class="bt3-vs">
        <button class="bt3-menu" title="${tx('battle.menuLog')}" aria-label="${tx('battle.menu')}">☰</button>
        <div class="bt3-vs-bar">
          <div class="bt3-vs-me"><b>${tx('battle.you')}</b><span class="bt3-pips" data-pips="${ME}"></span></div>
          <div class="bt3-vs-mid">VS</div>
          <div class="bt3-vs-opp"><span class="bt3-pips" data-pips="${NPC}"></span><b>${esc(opponentOf(this.challenge?.id)?.name ?? 'NPC')}</b></div>
        </div>
      </div>
      <div class="bt3-opp-hand" data-zone="opp-hand"></div>
      ${side(NPC)}
      <div class="bt3-mid"><div class="bt3-realm-panel"><div class="bt3-realm-zone" data-zone="realm"></div><button class="bt3-realm-use" hidden>${tx('battle.useRealm')}</button></div><div class="bt3-msg"></div><button class="bt3-end">${tx('battle.endTurn')}</button></div>
      <button class="bt3-kept" hidden></button>
      <button class="bt3-auto" ${this.tut !== null ? 'hidden' : ''}>${tx('battle.auto')}</button>
      <div class="bt3-coach" hidden><p></p></div>
      ${side(ME)}
      <div class="bt3-bottom">
        <div class="bt3-hand" data-zone="hand"></div>
      </div>
      <div class="bt3-sheet" hidden></div>
      <div class="bt3-banner" hidden></div>
      <div class="bt3-callout" hidden></div>
      <div class="bt3-show"></div>
      <div class="bt3-dice"><div class="bt3-dice-title"></div><div class="bt3-dice-rows"></div><div class="bt3-dice-result"></div></div>
      <div class="bt3-toast" hidden></div>
      <div class="bt3-focus"></div>
      <div class="bt3-zoom"></div>`;
    this.fx = new BattleFx(el);
    this.layout();

    // The mats, behind the 3D canvas so the cards sit on them.
    const back = document.createElement('div');
    back.className = 'bt3-back';
    back.innerHTML = '<div class="bt3-mat opp"></div><div class="bt3-mat me"></div><div class="bt3-gloom"></div>';
    back.style.setProperty('--bg-opp', cssUrl(ART.matOpp));
    back.style.setProperty('--bg-me', cssUrl(ART.matMe));
    // A character's challenge (opponents.ts): she stands across the table, over her mat
    // and under the 3D cards, waist up. Placed by placeOpponent().
    const opponent = opponentOf(this.challenge?.id);
    if (opponent) {
      const standing = document.createElement('div');
      standing.className = 'bt3-opponent';
      standing.innerHTML = `<img alt="" src="${esc(assetUrl(opponent.art))}" />`;
      back.append(standing);
    }
    this.ctx.root.prepend(back);
    this.back = back;
    this.ro = new ResizeObserver(() => this.placeMats());
    this.ro.observe(el);

    const table = new CardTable(this.ctx, {
      // The player's side wears their deck's sleeve; the NPC's keeps the game's back, so the two can be told apart.
      backFor: (zone) => (zone && !zone.startsWith(`${SIDE[NPC]}-`) && zone !== 'realm' ? this.sleeveBack() : null),
      canLift: (zone) => this.canLift(zone),
      lifted: (zone, item) => {
        this.highlightDrops(zone, item);
        return { hide: true };
      },
      check: (from, item, to) => this.dropCheck(from, item, to),
      drop: (from, item, to) => this.drop(from, item, to),
      dragEnd: () => this.clearHighlights(),
      tap: (zone, item) => {
        this.tapCard(zone, item);
        return null;
      },
      notify: (text) => this.toast(text),
    });
    this.hoverPicks(el);
    for (const s of [ME, NPC]) {
      // Cards on the mat: tap one for its panel (no hover copy: it would cover the mat).
      table.addZone(activeZone(s), this.zoneEl(activeZone(s)), { kind: 'slot', sharp: true });
      for (let i = 0; i < battleRules.benchSize; i++) table.addZone(benchZone(s, i), this.zoneEl(benchZone(s, i)), { kind: 'slot', sharp: true });
      table.addZone(`${SIDE[s]}-deck`, this.zoneEl(`${SIDE[s]}-deck`), { kind: 'slot' });
      table.addZone(`${SIDE[s]}-discard`, this.zoneEl(`${SIDE[s]}-discard`), { kind: 'slot' });
    }
    table.addZone('hand', this.zoneEl('hand'), { kind: 'fan', sharp: true });
    table.addZone('opp-hand', this.zoneEl('opp-hand'), { kind: 'fan' });
    table.addZone('realm', this.zoneEl('realm'), { kind: 'slot' });
    // Dropping anywhere on your side of the mat (not on a slot): play the card if it needs no target.
    table.addZone('play', el.querySelector<HTMLElement>('.bt3-side.me')!, { kind: 'target' });
    this.table = table;
    this.dice = new DiceRoller(el.querySelector<HTMLElement>('.bt3-dice')!);
    this.matDice = new MatDice(this.ctx.stage);
    // The Status Die's pictures, so they're there by the first roll.
    for (const art of Object.values(STATUS_ART)) statusImage(art);

    el.querySelector('.bt3-end')!.addEventListener('click', () => this.onEnd());
    el.querySelector('.bt3-menu')!.addEventListener('click', () => this.openMenu());
    el.querySelector('.bt3-auto')!.addEventListener('click', () => this.toggleAuto());
    el.querySelector('.bt3-kept')!.addEventListener('click', () => this.tapKept());
    el.querySelector('.bt3-realm-use')!.addEventListener('click', () => {
      if (this.myDecision && !this.busy) void this.perform({ t: 'useRealm' }, ME);
    });
    el.addEventListener('pointerdown', (e) => this.kiPointerDown(e));
    // Holding a finger on a picture (the ki) must not open the phone's "Save image" menu.
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    requestAnimationFrame(() => this.placeMats());
  }

  private zoneEl(id: string) {
    return this.el!.querySelector<HTMLElement>(`[data-zone="${id}"]`)!;
  }

  /**
   * Sizes the cards to fill the screen: the Active and Bench rows share each side's height, the
   * Bench must fit across between the pile columns, and the piles take what's left at the edges.
   */
  private layout() {
    const el = this.el;
    const sideEl = el?.querySelector<HTMLElement>('.bt3-side.me');
    if (!el || !sideEl) return;
    const W = el.clientWidth;
    const S = sideEl.clientHeight;
    const wide = W > el.clientHeight * 0.9;
    const R = 63 / 88;
    const gap = Math.max(6, S * 0.03);
    // The Active row and the Bench row share the side's height; the Bench must fit across between
    // the pile columns.
    let a = (S - gap * 2) / 1.84;
    let b = a * 0.84;
    const minCol = Math.max(58, W * 0.15);
    const room = W - 2 * minCol - 4 * gap;
    if (3 * b * R + 2 * gap > room) {
      b = (room - 2 * gap) / 3 / R;
      a = Math.min(S - b - gap * 2, b * 1.5);
    }
    const center = Math.max(3 * b * R + 2 * gap, a * R);
    const col = (W - center) / 2 - gap * 2;
    // On a wide screen the ki pool (0.56 of a pile's height, plus the next ki) fits beside the discard.
    const ph = Math.min(b * 0.95, wide ? (col - gap * 1.5) / (R + 0.8) : (col * 0.9) / R);
    el.style.setProperty('--a', `${Math.floor(a)}px`);
    el.style.setProperty('--b', `${Math.floor(b)}px`);
    el.style.setProperty('--ph', `${Math.floor(ph)}px`);
    el.style.setProperty('--gap', `${Math.floor(gap)}px`);
    // On a phone the ki pool sits in the space between the Active and the deck: its size, and how
    // far its middle is from the mat's.
    const inner = (a * R) / 2;
    const outer = (3 * b * R + 2 * gap) / 2 + gap * 1.5;
    el.style.setProperty('--pool', `${Math.floor(Math.max(40, Math.min(60, outer - inner - 16)))}px`);
    el.style.setProperty('--pool-x', `${Math.round((inner + outer) / 2)}px`);
    el.classList.toggle('wide', wide);
  }

  private placeMats() {
    if (!this.el || !this.back) return;
    this.layout();
    const root = this.ctx.root.getBoundingClientRect();
    for (const n of SIDE) {
      const r = this.el.querySelector(`.bt3-side.${n}`)?.getBoundingClientRect();
      const m = this.back.querySelector<HTMLElement>(`.bt3-mat.${n}`)!;
      if (r) Object.assign(m.style, { left: `${r.left - root.left}px`, top: `${r.top - root.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    }
    // Each mat's edge takes the colour of its player's main ki.
    const b = this.battle;
    if (b) {
      for (const s of [ME, NPC]) {
        const el = getElement(b.state.players[s].kiTypes[0]);
        this.back.querySelector<HTMLElement>(`.bt3-mat.${SIDE[s]}`)!.style.setProperty('--mat', el?.color ?? '#555');
      }
    }
    this.placeOpponent();
  }

  /**
   * A character's challenge (opponents.ts): she stands at the far end of her mat, in the
   * room right of her cards (slots, piles, ki pool), from the waist up, cut off at the mat's bottom
   * edge. Where there's no such room (phone portrait) she stands behind her mat instead, her head
   * showing above it in the corner under her name on the VS bar (class "peek").
   */
  private placeOpponent() {
    const standing = this.back?.querySelector<HTMLElement>('.bt3-opponent');
    const side = this.el?.querySelector(`.bt3-side.${SIDE[NPC]}`);
    const img = standing?.querySelector('img');
    if (!standing || !side || !img) return;
    const root = this.ctx.root.getBoundingClientRect();
    const mat = side.getBoundingClientRect();
    if (!mat.height) return;
    let used = mat.left;
    side.querySelectorAll('.bt3-slot, .bt3-pool').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width) used = Math.max(used, r.right);
    });
    const height = Math.min(mat.height * 1.3, mat.bottom - root.top);
    const width = Math.min(height * 0.75, mat.right - used - 16);
    if (width >= 120) {
      standing.classList.remove('peek');
      standing.style.visibility = '';
      img.removeAttribute('style');
      Object.assign(standing.style, { left: `${mat.right - root.left - width}px`, top: `${mat.bottom - root.top - height}px`, width: `${width}px`, height: `${height}px` });
      return;
    }
    // Peeking: from just under the VS bar down past the mat's rounded corner (the mat hides the rest).
    // Her art is 2:3 with the hair's top at the image's top and the chin about 0.3 of its width
    // down, the face centred at 0.47 of its width: the chin sits on the mat's edge, the face under her name.
    const bar = this.el!.querySelector('.bt3-vs-bar')?.getBoundingClientRect();
    const name = this.el!.querySelector('.bt3-vs-opp b')?.getBoundingClientRect();
    const top = (bar?.bottom ?? root.top) + 2;
    const room = mat.top - top;
    standing.classList.add('peek');
    standing.style.visibility = room < 50 ? 'hidden' : '';
    const art = room / 0.3;
    const faceX = Math.min(name ? name.left + name.width / 2 : mat.right - 50, mat.right - 0.13 * art) - root.left;
    Object.assign(standing.style, { left: '0px', top: `${top - root.top}px`, width: `${root.width}px`, height: `${room + 20}px` });
    Object.assign(img.style, { left: `${faceX - 0.47 * art}px`, width: `${art}px` });
  }

  /** The end of a character's challenge: her line, and on the player's loss her taunt, across the table and on the banner. */
  private opponentResult(banner: HTMLElement, won: boolean, drawn: boolean) {
    const opponent = opponentOf(this.challenge?.id);
    if (!opponent || drawn) return;
    opponentSay(won ? opponent.lines.playerWon : opponent.lines.playerLost);
    if (won) return;
    const standing = this.back?.querySelector<HTMLElement>('.bt3-opponent');
    const img = standing?.querySelector('img');
    if (standing && img) {
      img.src = assetUrl(opponent.tauntArt);
      standing.classList.add('taunt');
    }
    const art = document.createElement('img');
    art.className = 'bt3-opponent-result';
    art.src = assetUrl(opponent.tauntArt);
    art.alt = '';
    banner.append(art);
    banner.classList.add('with-opponent');
  }

  // ------------------------------------------------------------------ the Bench spots

  /** Keeps each yokai in its Bench spot: gone ones free their spot, new ones take a free spot (the one just freed first). */
  private reconcileBench() {
    const b = this.battle!;
    for (const side of [ME, NPC]) {
      const view = this.benchView[side];
      const uids = b.state.players[side].bench.map((ip) => ip.uid);
      const freed: number[] = [];
      view.forEach((u, i) => {
        if (u !== null && !uids.includes(u)) {
          view[i] = null;
          freed.push(i);
        }
      });
      for (const u of uids) {
        if (view.includes(u)) continue;
        const drop = side === ME && this.benchDrop?.uid === u ? this.benchDrop.spot : -1;
        if (view[drop] === null) {
          view[drop] = u;
          continue;
        }
        const i = freed.length ? freed.shift()! : view.indexOf(null);
        if (i >= 0) view[i] = u;
      }
    }
  }

  private benchAt(side: Side, i: number): InPlay | null {
    const u = this.benchView[side][i];
    return u === null || u === undefined ? null : (this.battle!.find(side, u) ?? null);
  }

  private zoneOfUid(uid: number): string | null {
    const b = this.battle!;
    for (const side of [ME, NPC]) {
      if (b.state.players[side].active?.uid === uid) return activeZone(side);
      const i = this.benchView[side].indexOf(uid);
      if (i >= 0) return benchZone(side, i);
    }
    return null;
  }

  private slotUid(zone: string | null): number | null {
    if (!zone) return null;
    const p = this.battle!.state.players[ME];
    if (zone === activeZone(ME)) return p.active?.uid ?? null;
    const m = zone.match(/^me-bench-(\d)$/);
    return m ? (this.benchAt(ME, Number(m[1]))?.uid ?? null) : null;
  }

  // ------------------------------------------------------------------ showing the state

  private get myDecision(): boolean {
    const b = this.battle;
    return !!b && !this.busy && whoActs(b) === ME && !this.auto;
  }

  private snapshot(): Snapshot {
    const b = this.battle!;
    const cards: Snapshot['cards'] = new Map();
    for (const s of [ME, NPC]) {
      for (const ip of b.inPlay(s)) {
        const zone = this.zoneOfUid(ip.uid);
        const rect = zone ? this.table?.rectOf(zone, yKey(ip.uid)) : null;
        if (zone && rect) cards.set(yKey(ip.uid), { zone, rect, card: ip.card, side: s, damage: ip.damage, conds: [...ip.conditions], ki: [...ip.ki], clears: [...ip.clears], gear: ip.gear.length });
      }
    }
    return { cards, hand: new Set(this.handItems().map((i) => i.key)), oppHand: b.state.players[NPC].hand.length, realm: b.state.realm?.card ?? null };
  }

  /** My hand as table items: keys are card id + copy number, so they stay put as other cards come and go. */
  private handItems(): TableItem[] {
    const b = this.battle!;
    const s = b.state;
    const seen = new Map<string, number>();
    const out: TableItem[] = [];
    const stagedSet = new Set([this.staged.active, ...this.staged.bench].filter((x): x is number => x !== null));
    s.players[ME].hand.forEach((id, i) => {
      const n = seen.get(id) ?? 0;
      seen.set(id, n + 1);
      if (s.phase === 'setup' && !s.players[ME].ready && stagedSet.has(i)) return;
      // What you can play now glows (Clear cards gold, the rest blue); the rest dims.
      const step = this.tutStep();
      const can = this.myDecision && (step && !step.free ? step.hand === id : this.playable(i));
      const glow = can && s.phase === 'play' && b.def(id).kind === 'clear' ? 'gold' : can;
      out.push({ key: `${id}#${n}`, card: getCard(id), dim: this.myDecision && !can, glow });
    });
    return out;
  }

  private handIndex(key: string): number {
    const [id, n] = [key.slice(0, key.lastIndexOf('#')), Number(key.slice(key.lastIndexOf('#') + 1))];
    let seen = 0;
    const hand = this.battle!.state.players[ME].hand;
    for (let i = 0; i < hand.length; i++) if (hand[i] === id && seen++ === n) return i;
    return -1;
  }

  /** Can this yokai of mine do something now: attack or retreat (the Active), or use its ability? */
  private canUse(ip: InPlay): boolean {
    const b = this.battle!;
    const s = b.state;
    if (!this.myDecision || s.phase !== 'play' || s.current !== ME) return false;
    if (b.abilitiesOf(ip).some((a) => !('problem' in b.abilityCheck(ip, a.card)))) return true;
    if (s.players[ME].active !== ip) return false;
    return b.attacksOf(ip).some((_, i) => !b.attackProblem(i)) || !b.retreatProblem();
  }

  /** Could this hand card be played somewhere right now? (Only used to dim the hand.) */
  private playable(i: number): boolean {
    const b = this.battle!;
    const s = b.state;
    const d = b.def(s.players[ME].hand[i]);
    if (s.phase === 'setup') return d.kind === 'yokai';
    if (s.phase !== 'play' || s.current !== ME) return false;
    if (d.kind === 'yokai') return s.players[ME].bench.length < battleRules.benchSize;
    if (d.kind === 'clear') return b.clearTargets(i).length > 0;
    return !('problem' in b.trainerCheck(i));
  }

  /** Redraws everything from the battle state; with a snapshot, animates what moved. */
  private sync(before: Snapshot | null, info: { action?: Action; by?: Side; landed?: string } = {}) {
    const b = this.battle;
    const table = this.table;
    if (!b || !table || !this.el) return;
    const s = b.state;
    const setup = s.phase === 'setup' && !s.players[ME].ready;
    this.reconcileBench();

    // Cards on the mat.
    for (const side of [ME, NPC]) {
      const p = s.players[side];
      // The NPC's setup stays face down until the battle starts.
      const hidden = side === NPC && s.phase === 'setup';
      // Your yokai glow blue when they have something to do: the Active an attack or a retreat, any of them an ability.
      // In the tutorial only what the coach asks for glows.
      const step = this.tutStep();
      const glows = (ip: InPlay) => side === ME && (step && !step.free ? !!step.active && ip === p.active && this.myDecision : this.canUse(ip));
      const item = (ip: InPlay | null): TableItem[] => (ip ? [{ key: yKey(ip.uid), card: getCard(ip.card), faceDown: hidden, glow: glows(ip), sticker: s.phase === 'setup' ? undefined : hpSticker(b.maxHp(ip) - ip.damage, b.maxHp(ip)) }] : []);
      if (side === ME && setup) {
        const st = (i: number | null): TableItem[] => (i === null ? [] : [{ key: `s${i}`, card: getCard(p.hand[i]) }]);
        table.setItems(activeZone(ME), st(this.staged.active));
        for (let i = 0; i < battleRules.benchSize; i++) table.setItems(benchZone(ME, i), st(this.staged.bench[i] ?? null));
      } else {
        table.setItems(activeZone(side), item(p.active));
        for (let i = 0; i < battleRules.benchSize; i++) table.setItems(benchZone(side, i), item(this.benchAt(side, i)));
      }
      const n = SIDE[side];
      table.setItems(`${n}-deck`, p.deck.length ? [{ key: 'deck', card: getCard(p.deck[0]), faceDown: true }] : []);
      const top = p.discard[p.discard.length - 1];
      table.setItems(`${n}-discard`, top ? [{ key: `top:${top}`, card: getCard(top) }] : []);
    }
    table.setItems('hand', this.handItems());
    table.setItems('realm', s.realm ? [{ key: `realm:${s.realm.card}`, card: getCard(s.realm.card) }] : []);
    this.coach();
    table.setItems(
      'opp-hand',
      s.players[NPC].hand.map((id, i) => ({ key: `o${i}`, card: getCard(id), faceDown: true })),
    );

    if (before) this.animateMoves(before, info);
    this.drawHuds(before);
    this.drawInfo();
    this.drawMid();
    if (this.focusUid !== null) this.openFocus(this.focusUid);
    this.placeMats();
    this.syncMatDice();
  }

  /** The dice on the mat beside each Active yokai: its Doom die on the number it shows, and Ward Dice's d4 on the turns it has left. */
  private syncMatDice() {
    const b = this.battle;
    const table = this.table;
    const mat = this.matDice;
    if (!b || !table || !mat) return;
    const s = b.state;
    const seen = new Set<string>();
    const shape = (d: Die | undefined): DieKind | null => (d && d !== '2d6' ? d : null);
    for (const side of [ME, NPC]) {
      const ip = s.players[side].active;
      if (!ip) continue;
      const key = yKey(ip.uid);
      seen.add(key);
      const dice: MatDie[] = [];
      const fits = (k: DieKind, n: number) => Math.min(Math.max(1, n), DIE_RANGE[k][1]);
      if (ip.doom) {
        const k = shape(ip.doom.die) ?? 'd6';
        dice.push({ kind: k, value: fits(k, ip.doom.left), color: DOOM_DIE });
      }
      for (const l of ip.lasting ?? []) {
        const k = shape(l.die);
        // The opponent's turns left, this one included while it's theirs.
        if (k && l.until !== null && l.until >= s.turn) dice.push({ kind: k, value: fits(k, Math.ceil((l.until - s.turn + 1) / 2)), color: WARD_DIE });
      }
      const eyes = Math.max(0, ...Object.values(ip.eyes ?? {}));
      if (eyes) dice.push({ kind: 'd6', value: 1, look: { id: `daruma${eyes}`, make: () => ({ faces: darumaFaces(eyes), skin: DARUMA_SKIN }) } });
      mat.set(key, dice, () => table.rectOf(activeZone(side), key));
    }
    // A kept die, on its cushion at the foot of its player's deck.
    for (const side of [ME, NPC]) {
      const { kept } = s.players[side];
      const at = () => {
        const r = this.zoneEl(`${SIDE[side]}-deck`).getBoundingClientRect();
        const x = r.left + r.width / 2;
        const y = side === ME ? r.top - r.height * 0.02 : r.bottom + r.height * 0.02;
        if (side === ME) this.placeKept(x, y, r.width);
        return { x, y, w: r.width * 1.7, middle: true };
      };
      mat.set(`kept${side}`, kept === undefined ? [] : [{ kind: 'd6', value: kept, look: { id: 'kept', make: () => ({ faces: keptFaces(), skin: KEPT_SKIN, prop: cushion(side === ME ? () => this.keptGlow : undefined) }) } }], at);
    }
    this.syncKept();
    // The Candle Die, between the two sides; the mat gets darker and bluer as it burns down.
    const wax = shape(s.candle?.die);
    mat.set('candle', wax ? [{ kind: wax, value: DIE_RANGE[wax][1], look: { id: `candle-${wax}`, make: () => ({ faces: candleFaces(DIE_RANGE[wax][1]), prop: candleFlame(wax) }) } }] : [], () => {
      const r = this.el!.querySelector('.bt3-mid')!.getBoundingClientRect();
      return { x: r.left + Math.min(r.width * 0.09, 60), y: r.top + r.height * 0.6, w: 125, middle: true };
    });
    const gloom = this.back?.querySelector<HTMLElement>('.bt3-gloom');
    if (gloom) gloom.style.opacity = wax ? String(0.25 + burned(wax) * 0.5) : '0';
    for (const key of this.matKeys) if (!seen.has(key)) mat.set(key, []);
    this.matKeys = seen;
  }

  /** Your kept die: blue when tapping it could help something you can do now, gold once it's ready. */
  private keptGlow: KeptGlow = 'off';

  private syncKept() {
    const b = this.battle!;
    const me = b.state.players[ME];
    const btn = this.el!.querySelector<HTMLButtonElement>('.bt3-kept')!;
    btn.hidden = me.kept === undefined;
    const mine = this.myDecision && b.state.phase === 'play';
    this.keptGlow = me.kept === undefined ? 'off' : me.keptReady ? 'ready' : mine && this.keptHelps() ? 'can' : 'off';
    if (btn.hidden) return;
    btn.setAttribute('aria-label', tx(me.keptReady ? 'battle.keptReady' : 'battle.keptTap', { n: me.kept! }));
    btn.setAttribute('aria-pressed', String(!!me.keptReady));
  }

  /** Could the kept die help this attack, or (left out) anything you can do now? */
  private keptHelps(atk?: AttackDef): boolean {
    const b = this.battle!;
    const me = b.state.players[ME];
    if (me.kept === undefined) return false;
    // The Tanuki Die is a d6 when the opponent's last die was a plain one: only a 6 helps.
    const last = b.state.players[NPC].lastDie;
    const tanuki = me.kept === 6 && (!last || (last.die === 'd6' && !last.conditions && !last.elements && !last.amounts && !last.twoFaced));
    const helps = (effects: Effect[]) => keptCouldHelp(effects, me.kept!) || (tanuki && effects.some((e) => e.k === 'tanukiDie' || (e.k === 'first' && e.then.some((x) => x.k === 'tanukiDie'))));
    if (atk) return helps(atk.effects);
    if (me.active && b.attacksOf(me.active).some((a, i) => !b.attackProblem(i) && helps(a.effects))) return true;
    return me.hand.some((id, i) => {
      const d = b.def(id);
      return 'effects' in d && helps(d.effects) && this.playable(i);
    });
  }

  private placeKept(x: number, y: number, w: number) {
    const btn = this.el?.querySelector<HTMLElement>('.bt3-kept');
    if (!btn || btn.hidden) return;
    const r = this.el!.getBoundingClientRect();
    const size = Math.max(40, w);
    const at = `${Math.round(x - r.left)}px, ${Math.round(y - r.top)}px, ${Math.round(size)}px`;
    if (btn.dataset.at === at) return;
    btn.dataset.at = at;
    Object.assign(btn.style, { left: `${x - r.left - size / 2}px`, top: `${y - r.top - size / 2}px`, width: `${size}px`, height: `${size}px` });
  }

  /** Tapped: it's used on your next d6 that misses. Again: not after all. */
  private tapKept() {
    const b = this.battle;
    if (!b) return;
    const me = b.state.players[ME];
    if (me.kept === undefined) return;
    if (!this.myDecision || b.state.phase !== 'play') return this.toast(tx(me.keptReady ? 'battle.keptReady' : 'battle.keptInfo', { n: me.kept }));
    const on = !me.keptReady;
    this.toast(tx(on ? 'battle.keptReady' : 'battle.keptOff', { n: me.kept }));
    void this.perform({ t: 'readyKept', on }, ME);
  }

  /** Cards the player didn't drag fly to where they went: NPC plays, draws, knock-outs, moves. */
  private animateMoves(before: Snapshot, info: { action?: Action; by?: Side; landed?: string }) {
    const b = this.battle!;
    const table = this.table!;
    const s = b.state;
    const center = (zone: string) => {
      const r = this.zoneEl(zone).getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: Math.min(r.width, r.height * 0.7) * 0.6 };
    };
    // My own setup: the cards are already where I put them.
    const mySetup = info.action?.t === 'setup' && info.action.player === ME;
    const now = new Map<string, { zone: string; side: Side; ip: InPlay }>();
    for (const side of [ME, NPC]) {
      for (const ip of b.inPlay(side)) {
        const zone = this.zoneOfUid(ip.uid);
        if (zone) now.set(yKey(ip.uid), { zone, side, ip });
      }
    }
    for (const [key, n] of now) {
      const was = before.cards.get(key);
      if (key === info.landed || (mySetup && n.side === ME)) continue;
      if (!was) table.flyIn(getCard(n.ip.card), center(n.side === NPC ? 'opp-hand' : 'hand'), { zone: n.zone, key }, { faceDown: n.side === NPC && s.phase === 'setup' });
      else if (was.zone !== n.zone) table.flyIn(getCard(n.ip.card), was.rect, { zone: n.zone, key });
    }
    for (const [key, was] of before.cards) {
      if (now.has(key)) continue;
      const p = s.players[was.side];
      const toHand = p.hand.includes(was.card) && !p.discard.includes(was.card);
      // Knocked out: it goes with 0 HP, not its printed HP.
      const sticker = !toHand && p.discard.includes(was.card) ? hpSticker(0, 1) : undefined;
      table.flyIn(getCard(was.card), was.rect, center(toHand ? (was.side === NPC ? 'opp-hand' : 'hand') : `${SIDE[was.side]}-discard`), { sticker });
    }
    const a = info.action;
    // A Clear card slides into the yokai's sleeve. One the player dropped there is on its way already.
    if (a?.t === 'playClear') {
      const t = now.get(yKey(a.target));
      const had = [...(before.cards.get(yKey(a.target))?.clears ?? [])];
      // Not always the newest: a Clear I can go under a Clear II.
      const k = t?.ip.clears.findIndex((x) => (had.includes(x) ? (had.splice(had.indexOf(x), 1), false) : true)) ?? -1;
      if (t && k >= 0) {
        if (!info.landed) table.flyIn(getCard(t.ip.clears[k]), center(info.by === NPC ? 'opp-hand' : 'hand'), { zone: t.zone, key: yKey(a.target), slide: true }, { keepTarget: true });
        this.seats.set(`${a.target}:${k}`, performance.now() + SLIDE_IN_MS);
        const def = this.battle!.def(t.ip.clears[k]);
        setTimeout(() => this.alive && this.battle && sound(def.kind === 'clear' && def.stage === 2 ? 'clear2' : 'clear'), Math.max(0, SLIDE_IN_MS - 120));
      }
    }
    // The NPC's Items and Supplies fly out of its hand face up, so you see what it played.
    if (a && info.by === NPC && before.oppHand > 0) {
      const p = s.players[NPC];
      if (a.t === 'playTrainer' && a.target !== undefined && now.get(yKey(a.target))?.ip.gear.length !== before.cards.get(yKey(a.target))?.gear) {
        // Gear flies onto the yokai it's for.
        const t = now.get(yKey(a.target));
        const gear = t?.ip.gear.at(-1);
        if (t && gear) table.flyIn(getCard(gear), center('opp-hand'), { zone: t.zone, key: yKey(a.target) }, { keepTarget: true });
      } else if (a.t === 'playTrainer' && s.realm && s.realm.card !== before.realm) {
        const id = s.realm?.card;
        if (id) table.flyIn(getCard(id), center('opp-hand'), { zone: 'realm', key: `realm:${id}` });
      } else if (a.t === 'playTrainer') {
        const id = p.discard[p.discard.length - 1];
        if (id && b.def(id).kind !== 'yokai') table.flyIn(getCard(id), center('opp-hand'), { zone: 'opp-discard', key: `top:${id}` });
      }
    }
    // Draws: new hand cards come from the deck (one sound for them all).
    let drew = false;
    for (const item of this.handItems())
      if (!before.hand.has(item.key) && s.phase !== 'setup') {
        table.flyIn(item.card, center('me-deck'), { zone: 'hand', key: item.key });
        drew = true;
      }
    const oppHand = s.players[NPC].hand.length;
    for (let i = before.oppHand; i < oppHand; i++) {
      table.flyIn(getCard(s.players[NPC].hand[i]), center('opp-deck'), { zone: 'opp-hand', key: `o${i}` }, { faceDown: true });
      if (s.phase !== 'setup') drew = true;
    }
    if (drew) sound('draw');
  }

  /** HP, ki, tokens and Clear rows on each card in play; damage numbers pop up. */
  private drawHuds(before: Snapshot | null) {
    const b = this.battle!;
    const s = b.state;
    const setup = s.phase === 'setup';
    const picking = this.pickable();
    // What to play for this redraw: the biggest damage, a heal, a condition gone.
    let hurt: { dmg: number; conds: string[] } | null = null;
    let healed = false;
    let cured = false;
    let newCondition: string | null = null;
    for (const side of [ME, NPC]) {
      const p = s.players[side];
      const slots: [string, InPlay | null][] = [[activeZone(side), p.active], ...Array.from({ length: battleRules.benchSize }, (_, i): [string, InPlay | null] => [benchZone(side, i), this.benchAt(side, i)])];
      for (const [zone, ip] of slots) {
        const slot = this.zoneEl(zone);
        const hud = slot.querySelector<HTMLElement>('.bt3-hud')!;
        slot.classList.toggle('pick', !!ip && picking.has(ip.uid));
        slot.classList.toggle('turn', side === s.current && zone === activeZone(side) && s.phase === 'play');
        if (!ip || setup) {
          const empty = side === ME && setup && !p.ready && zone === activeZone(ME) && this.staged.active === null;
          hud.innerHTML = empty ? `<span class="bt3-empty">${tx('battle.active')}</span>` : '';
          continue;
        }
        const max = b.maxHp(ip);
        const hp = Math.max(0, max - ip.damage);
        const was = before?.cards.get(yKey(ip.uid));
        // Damage drains the HP from where it was: the bar and the number count down.
        const from = was && was.damage !== ip.damage ? Math.max(0, Math.min(max, max - was.damage)) : hp;
        // Filled Clear rows: the Clear card's attack drawn over the blank row printed on the card.
        const clearRows = this.clearRowsHtml(ip);
        hud.innerHTML = `
          ${clearRows}
          ${ip.conditions.map((c) => conditionFx(c, !!was && !was.conds.includes(c))).join('')}
          ${tokensHtml(b, ip)}
          <div class="bt3-hp ${hp <= max / 4 ? 'low' : hp <= max / 2 ? 'mid' : ''}"><b>${from}</b><div class="bar"><div style="width:${(100 * from) / max}%"></div></div></div>
          <div class="bt3-kis">${kisOn(ip)}</div>`;
        if (was && was.zone === zone && was.conds.some((c) => !ip.conditions.includes(c as Condition))) cured = true;
        newCondition ??= (was && ip.conditions.find((c) => !was.conds.includes(c))) || null;
        if (from !== hp) {
          const dmg = ip.damage - was!.damage;
          if (dmg < 0) healed = true;
          else if (!hurt || dmg > hurt.dmg) hurt = { dmg, conds: was!.conds };
          this.pop(slot, ip.damage - was!.damage);
          if (hp < from) this.table?.shake(zone, yKey(ip.uid), 500);
          this.drainHp(hud.querySelector<HTMLElement>('.bt3-hp')!, from, hp, max);
        }
      }
    }
    if (hurt) {
      // At a checkup it's the poison or the burn; otherwise a blow, heavier for big damage.
      if (this.beat === 'checkup') sound(hurt.conds.includes('burned') && !hurt.conds.includes('poisoned') ? 'fire' : 'poison');
      else sound(hurt.dmg >= BIG_HIT ? 'bigHit' : 'hit');
    }
    if (healed) sound('heal');
    else if (cured && !hurt) sound('cure');
    if (newCondition) conditionSound(newCondition);
  }

  /** Moves an HP box from one value to another: the bar slides, the number counts. */
  private drainHp(box: HTMLElement, from: number, to: number, max: number) {
    const num = box.querySelector('b')!;
    const bar = box.querySelector<HTMLElement>('.bar div')!;
    const t0 = performance.now() + 250;
    const ms = 700;
    requestAnimationFrame(() => {
      setTimeout(() => (bar.style.width = `${(100 * to) / max}%`), 250);
      // The number goes red while it counts down (green while it heals).
      box.classList.add(to < from ? 'drain' : 'gain');
      const tick = () => {
        if (!box.isConnected) return;
        const k = Math.min(1, Math.max(0, (performance.now() - t0) / ms));
        num.textContent = String(Math.round(from + (to - from) * k));
        if (k < 1) requestAnimationFrame(tick);
        else setTimeout(() => box.classList.remove('drain', 'gain'), 300);
      };
      requestAnimationFrame(tick);
    });
  }

  private pop(slot: HTMLElement, dmg: number) {
    const el = document.createElement('div');
    el.className = `bt3-pop ${dmg > 0 ? 'hurt' : 'heal'}`;
    el.textContent = dmg > 0 ? `-${dmg}` : `+${-dmg}`;
    slot.append(el);
    if (dmg > 0) {
      slot.classList.remove('hit');
      void slot.offsetWidth;
      slot.classList.add('hit');
    }
    setTimeout(() => el.remove(), 1700);
  }

  /** Points in the versus bar; each side's ki pool: this turn's ki (yours is draggable) and the next. */
  private drawInfo() {
    const b = this.battle!;
    const s = b.state;
    for (const side of [ME, NPC]) {
      const p = s.players[side];
      const pips = this.el!.querySelector<HTMLElement>(`[data-pips="${side}"]`)!;
      pips.innerHTML = Array.from({ length: battleRules.pointsToWin }, (_, i) => `<i class="${i < p.points ? 'on' : ''}">${i < p.points ? i + 1 : ''}</i>`).join('');
      const box = this.el!.querySelector<HTMLElement>(`[data-info="${side}"]`)!;
      const can = side === ME && !!p.ki && this.myDecision && s.phase === 'play';
      box.innerHTML = `
        <div class="bt3-kinow ${can ? 'live' : ''} ${this.mode.k === 'ki' && side === ME ? 'on' : ''}" title="${side === ME ? tx('battle.kiNowMine') : tx('battle.kiNow')}">${p.ki ? kiIcon(p.ki, 'bt3-ki big') : '<span class="bt3-ki big none"></span>'}</div>
        <div class="bt3-kinext" title="${tx('battle.nextKi')}">${kiIcon(p.nextKi)}<span>${tx('battle.next')}</span></div>`;
    }
  }

  private drawMid() {
    const b = this.battle!;
    const s = b.state;
    // The mat of the player whose turn it is lights up; the other dims.
    for (const side of [ME, NPC]) this.back?.querySelector(`.bt3-mat.${SIDE[side]}`)?.classList.toggle('lit', s.turn > 0 && s.current === side);
    const end = this.el!.querySelector<HTMLButtonElement>('.bt3-end')!;
    const realmButton = this.el!.querySelector<HTMLButtonElement>('.bt3-realm-use')!;
    const realmCheck = b.realmCheck();
    realmButton.hidden = !s.realm || !('effects' in realmCheck);
    realmButton.disabled = !this.myDecision || this.busy || s.phase !== 'play';
    const setup = !s.turn && !s.players[ME].ready;
    const choice = s.phase === 'choose' && s.choose!.player === ME ? s.choose : null;
    end.textContent = setup ? tx('battle.ready') : choice ? tx(choice.of === 'yokai' ? 'battle.skip' : 'battle.pick') : this.mode.k !== 'idle' ? tx('battle.cancel') : tx('battle.endTurn');
    end.classList.toggle('cancel', this.mode.k !== 'idle');
    end.disabled = !(this.myDecision && (setup ? s.phase === 'setup' && this.staged.active !== null : s.phase === 'play' || this.mode.k !== 'idle' || (choice && (choice.of !== 'yokai' || !choice.min))));
    if (s.phase === 'promote' && s.promote?.players[0] === ME && !this.auto) this.say(tx('battle.promoteHint'));
    // Moving ki freely asks three times: from which yokai, which ki, to which yokai.
    const kiFrom = choice?.effect.k === 'choose' && !choice.ki && choice.effect.then.some((e) => e.k === 'shiftKi');
    if (choice?.of === 'yokai' && !this.auto) this.say(kiFrom ? tx('battle.tapKiFrom') : choice.ki ? tx('battle.tapKiTarget', { ki: getElement(choice.ki)?.name ?? choice.ki }) : tx('battle.tapCardTarget'));
    // A banner at the start of each turn.
    if (s.phase === 'play' && s.turn !== this.lastTurnShown) {
      // The conch for the first turn of the battle, a drum for each turn after it (softer for the NPC's).
      if (!this.lastTurnShown) sound('start');
      else sound(s.current === ME ? 'turn' : 'npcTurn');
      this.lastTurnShown = s.turn;
      this.banner(s.current === ME ? tx('battle.yourTurn') : tx('battle.npcTurn'), tx('battle.turn', { n: s.turn }), s.current === ME ? 'me' : 'opp');
    }
  }

  /** Yokai (uids) the player can tap now: promote, retreat, ki, attack target. */
  private pickable(): Set<number> {
    const b = this.battle!;
    const s = b.state;
    const set = new Set<number>();
    if (!this.myDecision && this.mode.k === 'idle') return set;
    if (s.phase === 'promote' && s.promote?.players[0] === ME) s.players[ME].bench.forEach((ip) => set.add(ip.uid));
    else if (s.phase === 'choose') s.choose!.uids.forEach((uid) => set.add(uid));
    else if (this.mode.k === 'retreat') s.players[ME].bench.forEach((ip) => set.add(ip.uid));
    else if (this.mode.k === 'ki') b.inPlay(ME).forEach((ip) => !b.kiProblem(ip) && set.add(ip.uid));
    else if (this.mode.k === 'target') this.mode.uids.forEach((u) => set.add(u));
    return set;
  }

  private say(text: string) {
    const m = this.el?.querySelector('.bt3-msg');
    if (m) m.textContent = says(text);
  }

  /** A ribbon across the screen at the start of each turn. */
  private banner(text: string, sub: string, who: string) {
    const el = this.el?.querySelector<HTMLElement>('.bt3-banner');
    if (!el) return;
    el.innerHTML = `<b>${esc(text)}</b><small>${esc(sub)}</small>`;
    el.className = `bt3-banner ${who}`;
    el.hidden = false;
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
    this.bannerUntil = performance.now() + 1500;
    setTimeout(() => (el.hidden = true), 1500);
  }

  /** A big line across the middle of the screen (an attack's name); resolves when it has been read. */
  private async callout(title: string, sub: string, ms: number) {
    const el = this.el?.querySelector<HTMLElement>('.bt3-callout');
    if (!el) return;
    el.innerHTML = `<b>${esc(title)}</b><small>${esc(sub)}</small>`;
    el.hidden = false;
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
    await wait(ms);
    el.hidden = true;
  }

  /** "Give up?" in the game's own window, never the browser's. */
  private askGiveUp(question: string): Promise<boolean> {
    return askYesNo(tx('battle.giveUp'), question, { yes: tx('battle.giveUp'), no: tx('battle.cancel') });
  }

  /** The sound for an action, other than attacks and Ki (they have their own); `card`: the hand card it plays. */
  private actionSound(a: Action, card: string | null): SoundName | null {
    switch (a.t) {
      case 'retreat':
        return 'retreat';
      case 'promote':
        return 'promote';
      case 'useAbility':
        return 'ability';
      case 'useRealm':
        return 'realm';
    }
    if (!card || !this.battle) return null;
    const d = this.battle.def(card);
    if (d.kind === 'yokai') return a.t === 'playYokai' ? 'bench' : null;
    // A Clear card's plays as it slides in (animateMoves).
    if (d.kind === 'clear') return null;
    return d.kind === 'realm' ? 'realm' : 'trainer';
  }

  /** A card the NPC played, big in the middle for a moment. */
  private async showPlayed(id: string, caption: string, ms: number) {
    const el = this.el?.querySelector<HTMLElement>('.bt3-show');
    if (!el) return;
    el.innerHTML = `<canvas></canvas><p>${esc(caption)}</p>`;
    el.classList.add('on');
    await drawFace(el.querySelector('canvas')!, id).catch(() => undefined);
    await wait(ms);
    el.classList.remove('on');
    await wait(180);
  }

  private toast(text: string) {
    const el = this.el?.querySelector<HTMLElement>('.bt3-toast');
    if (!el) return;
    el.textContent = says(text);
    el.hidden = false;
    sound('cant');
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => (el.hidden = true), 2400);
  }

  // ------------------------------------------------------------------ acting

  /**
   * Runs an action and shows it: a callout or the played card, then dice (they decide what
   * happens) and anything revealed, then the board. `landed`: the key a dragged card landed on
   * (it needs no fly-in).
   */
  private async perform(a: Action, by: Side, landed?: string): Promise<boolean> {
    if (by === ME && !this.auto && !this.tutAllows({ act: a })) {
      this.toast(tx('tutorial.followHint'));
      this.sync(null);
      return false;
    }
    const b = this.battle!;
    const s = b.state;
    const before = this.snapshot();
    const from = s.log.length;
    // What to show before the board changes: who attacks with what, the card the NPC plays.
    let attack: { name: string; atk: string; who: Side; element: string | null } | null = null;
    if (a.t === 'attack' && s.players[s.current].active) {
      const ip = s.players[s.current].active!;
      const atk = a.copy ? b.attacksOf((b.find(NPC, a.copy.uid) ?? b.find(ME, a.copy.uid))!)[a.copy.index] : b.attacksOf(ip)[a.index];
      attack = { name: b.yokaiOf(ip).name, atk: atk?.name ?? tx('battle.attack'), who: s.current, element: b.yokaiOf(ip).element };
    }
    const played = !landed && 'hand' in a && (by === NPC || this.auto) ? s.players[by].hand[a.hand] : null;
    const actSound = this.actionSound(a, 'hand' in a ? (s.players[by].hand[a.hand] ?? null) : null);
    // My setup: where I put each Bench card is where it stays.
    const spots = a.t === 'setup' && a.player === ME ? this.staged.bench.map((x, i) => (x === null ? -1 : i)).filter((i) => i >= 0) : null;
    // For the end screen: damage you do on your turn, and which of your cards did it.
    const myTurn = s.phase === 'play' && s.current === ME;
    const hitter = myTurn ? (s.players[ME].active?.card ?? null) : null;
    const oppBefore = b.inPlay(NPC).map((ip) => ({ uid: ip.uid, dmg: ip.damage, max: b.maxHp(ip) }));
    const pointsBefore = [s.players[ME].points, s.players[NPC].points];
    // Ki you dragged on yourself is already there: it doesn't fly again.
    const skipKi = a.t === 'attachKi' && landed ? a.target : null;
    b.frames = [];
    let failed: string | null = null;
    try {
      b.act(a);
    } catch (e) {
      failed = e instanceof Error ? e.message : String(e);
    }
    const frames = b.frames ?? [];
    b.frames = undefined;
    if (failed !== null) {
      this.toast(failed);
      return false;
    }
    if (spots) {
      const view: (number | null)[] = Array(battleRules.benchSize).fill(null);
      b.state.players[ME].bench.forEach((ip, k) => (view[spots[k] ?? view.indexOf(null)] = ip.uid));
      this.benchView[ME] = view;
    }
    if (myTurn) {
      let dealt = 0;
      for (const o of oppBefore) dealt += Math.max(0, (b.find(NPC, o.uid)?.damage ?? o.max) - o.dmg);
      this.damageDone += dealt;
      if (hitter && dealt) this.mvp.set(hitter, (this.mvp.get(hitter) ?? 0) + dealt);
    }
    // Before anything is shown: leaving during a bad roll doesn't take it back.
    this.save();
    this.mode = { k: 'idle' };
    const shown = (l: LogEntry) => l.only === undefined || l.only === ME;
    if (landed) this.sync(before, { action: a, by, landed });
    this.busy = true;
    const fast = this.auto;
    const alive = () => this.alive && this.battle === b;
    if (actSound && alive()) sound(actSound);
    if (played) {
      const d = b.def(played);
      if (d.kind !== 'yokai') await this.showPlayed(played, by === ME ? tx('battle.youPlay', { card: d.name }) : tx('battle.npcPlays', { card: d.name }), fast ? 450 : 1300);
    }
    // The Clear card is all the way in before anything it does.
    if (a.t === 'playClear' && landed && !fast) await wait(SLIDE_IN_MS);
    // Ki that flies makes its sound when it arrives.
    if (a.t === 'attachKi' && (fast || skipKi !== null) && alive()) sound('ki');
    // An attack: the attacker rises toward the middle and its attack is called; it stays up through
    // the dice, then lunges at its target as the hit lands.
    const lifted = attack && alive() ? await this.attackRise(attack, fast) : null;
    // Then each beat in turn: its dice and reveals, then the board as it was there (the hit lands,
    // HP drains; poison at the checkup; knocked-out yokai burst and leave, points go up), each given
    // time to play out before the next turn starts.
    let at = from;
    let noted = from;
    let snap = before;
    const points = [...pointsBefore];
    const step = async (upTo: number) => {
      for (const entry of b.state.log.slice(at, upTo).filter(shown)) {
        if (!alive()) return;
        if (entry.rolls) await this.showRoll(entry);
        if (entry.omikuji) await this.showOmikuji(entry.omikuji);
        if (entry.reveal && entry.reveal.cards.length) await this.showReveal(entry.reveal.title, entry.reveal.cards);
      }
      at = upTo;
      this.hideDice();
    };
    const scored = async (state: BattleState) => {
      for (const side of [ME, NPC]) {
        const now = state.players[side].points;
        if (now > points[side] && alive()) await this.pointSplash(side, now, now - points[side]);
        points[side] = now;
      }
    };
    // Conditions, checkups and knock-outs also show in a pill at the top.
    const notes = (upTo: number) => {
      const lines = b.state.log
        .slice(noted, upTo)
        .filter((l) => shown(l) && !l.rolls && /is now |^Checkup: |knocked out|can move again|discards .*ki|loses a .* ki|'s next turn\.$|until it leaves the|is marked|^The next stick|left in the omikuji box|is no longer|no damage to/.test(l.text))
        .map((l) => says(l.text).replace(/^Checkup: /, ''));
      noted = upTo;
      const two = lines.slice(-2).join(' ');
      // Two long ones would cover the NPC's Bench.
      if (lines.length) this.note(two.length > 80 ? lines[lines.length - 1] : two);
    };
    for (const f of frames) {
      await step(f.log);
      if (!alive()) return false;
      if (f.beat === 'hit' && lifted) await this.lunge(lifted, f.state, fast);
      if (f.beat === 'ko') await this.koBurst(snap, f.state, fast);
      const last = b.state.log.slice(0, f.log).reverse().find((l) => shown(l) && !l.rolls && !QUIET.test(l.text));
      if (!fast) await this.flyGains(snap, f.state, skipKi);
      this.beat = f.beat;
      snap = this.showFrame(f.state, snap, landed ? {} : { action: a, by });
      this.beat = null;
      if (lifted) this.land(lifted);
      if (last) this.say(last.text);
      notes(f.log);
      await wait(fast ? 450 : f.beat === 'ko' ? 1100 : 1300);
      await scored(f.state);
    }
    if (lifted) this.land(lifted);
    await step(b.state.log.length);
    if (!alive()) return false;
    // New ki flies to the yokai it goes on: from the pool (the NPC's ki for the turn, ki an attack
    // or card gives), or from the yokai it moved off.
    if (!fast) await this.flyGains(snap, b.state, skipKi);
    if (!landed || frames.length) this.sync(snap, frames.length ? {} : { action: a, by });
    if (a.t === 'playClear' && !frames.length && !fast) await wait(landed ? SLIDE_MS - SLIDE_IN_MS : SLIDE_MS);
    if (!alive()) return false;
    notes(b.state.log.length);
    const last = b.state.log.slice(from).reverse().find((l) => shown(l) && !l.rolls && !QUIET.test(l.text));
    if (last) this.say(last.text);
    await scored(b.state);
    this.busy = false;
    if (!alive()) return false;
    if (b.state.phase === 'over') {
      this.sync(null);
      this.showResult();
      return true;
    }
    // Again, now that new yokai have their Bench spots.
    this.save();
    this.schedule();
    return true;
  }

  /** Draws the board as a recorded frame shows it (Battle.frames); returns its snapshot for the next step. */
  private showFrame(state: BattleState, before: Snapshot, info: { action?: Action; by?: Side }): Snapshot {
    const real = this.battle!;
    this.battle = real.at(state);
    try {
      this.sync(before, info);
      return this.snapshot();
    } finally {
      this.battle = real;
    }
  }

  /** The attacker rises off its spot toward the middle, bigger, while its attack's name is called. */
  private async attackRise(attack: { name: string; atk: string; who: Side; element: string | null }, fast: boolean) {
    const ip = this.battle!.state.players[attack.who].active;
    if (!ip) return null;
    const zone = activeZone(attack.who);
    const key = yKey(ip.uid);
    const h = this.zoneEl(zone).getBoundingClientRect().height;
    const up = attack.who === ME ? 1 : -1;
    this.table?.lift(zone, key, h * 0.3 * up, 1.3);
    // Its HP and ki stay on the spot; hide them while the card is up.
    this.zoneEl(zone).classList.add('lifted');
    // The 3D card is drawn under the page: while it's up, fade what it would pass under.
    this.el?.classList.add('attacking');
    await wait(fast ? 150 : 350);
    await this.callout(attack.atk, attack.name, fast ? 450 : 1100);
    return { zone, key, who: attack.who, element: attack.element, up, h };
  }

  /** The attacker back down on its spot. */
  private land(l: { zone: string; key: string }) {
    this.table?.lift(l.zone, l.key, 0);
    this.el?.classList.remove('attacking');
    const slot = this.zoneEl(l.zone);
    setTimeout(() => slot.classList.remove('lifted'), 250);
  }

  /** The lifted attacker lunges at the other Active as the hit lands, and the hit flashes there. */
  private async lunge(l: { zone: string; key: string; who: Side; element: string | null; up: number; h: number }, state: BattleState, fast: boolean) {
    const from = this.zoneEl(l.zone).getBoundingClientRect();
    const target = this.zoneEl(activeZone(other(l.who))).getBoundingClientRect();
    const dist = Math.abs(from.top + from.height / 2 - (target.top + target.height / 2));
    this.table?.lift(l.zone, l.key, dist * 0.55 * l.up, 1.3);
    sound('lunge');
    await wait(fast ? 90 : 170);
    if (!state.players[other(l.who)].active) return;
    const hit = this.zoneEl(activeZone(other(l.who)));
    this.burst(hit, 'hit');
    this.fx?.hit(hit, l.element);
    elementSound(l.element);
  }

  /** Knocked-out yokai (on the mat as last drawn, gone in `state`) burst before they leave. */
  private async koBurst(prev: Snapshot, state: BattleState, fast: boolean) {
    const there = this.battle!.at(state);
    const gone = [...prev.cards].filter(([key, was]) => !there.inPlay(was.side).some((ip) => yKey(ip.uid) === key));
    for (const [key, was] of gone) {
      this.table?.shake(was.zone, key, 600);
      this.burst(this.zoneEl(was.zone), 'ko');
      this.fx?.knockOut(this.zoneEl(was.zone));
    }
    if (gone.length) sound('knockOut');
    if (gone.length) await wait(fast ? 300 : 650);
  }

  /** A flash over a card: a hit landing, or a knock-out. */
  private burst(slot: HTMLElement, kind: 'hit' | 'ko') {
    const el = document.createElement('div');
    el.className = `bt3-burst ${kind}`;
    slot.append(el);
    setTimeout(() => el.remove(), 900);
  }

  /** A ki orb flies from a player's pool to one of their yokai. */
  /**
   * Ki that is on a yokai in `state` but wasn't in `prev` flies there: from the yokai that lost the
   * same ki (a move), else from that side's ki pool. `skip`: a yokai whose new ki is already shown.
   */
  private async flyGains(prev: Snapshot, state: BattleState, skip: number | null) {
    const flights: Promise<void>[] = [];
    for (const side of [ME, NPC]) {
      const inPlay = [state.players[side].active, ...state.players[side].bench].filter((x): x is InPlay => !!x);
      // Ki that left a yokai still in play (or one that left play), per element: where it came from.
      const lost: { ki: string; zone: string }[] = [];
      for (const [key, was] of prev.cards) {
        if (was.side !== side) continue;
        const now = inPlay.find((ip) => yKey(ip.uid) === key);
        const left = [...was.ki];
        for (const k of now?.ki ?? []) {
          const i = left.indexOf(k);
          if (i >= 0) left.splice(i, 1);
        }
        if (now) for (const k of left) lost.push({ ki: k, zone: was.zone });
      }
      for (const ip of inPlay) {
        if (ip.uid === skip) continue;
        const had = [...(prev.cards.get(yKey(ip.uid))?.ki ?? [])];
        for (const k of ip.ki) {
          const i = had.indexOf(k);
          if (i >= 0) {
            had.splice(i, 1);
            continue;
          }
          const src = lost.findIndex((l) => l.ki === k);
          const from = src >= 0 ? this.zoneEl(lost.splice(src, 1)[0].zone) : this.el?.querySelector<HTMLElement>(`[data-info="${side}"] .bt3-kinow`);
          if (from) flights.push(wait(flights.length * 120).then(() => this.flyKi(from, k, ip.uid)));
        }
      }
    }
    await Promise.all(flights);
  }

  private async flyKi(fromEl: HTMLElement, ki: string, uid: number) {
    const from = fromEl.getBoundingClientRect();
    const zone = this.zoneOfUid(uid);
    if (!zone || this.auto) return;
    const to = this.zoneEl(zone).getBoundingClientRect();
    const orb = document.createElement('div');
    orb.className = 'bt3-orb';
    orb.innerHTML = kiIcon(ki, 'bt3-ki big');
    const root = this.el!.getBoundingClientRect();
    Object.assign(orb.style, { left: `${from.left + from.width / 2 - root.left}px`, top: `${from.top + from.height / 2 - root.top}px` });
    this.el!.append(orb);
    const dx = to.left + to.width / 2 - (from.left + from.width / 2);
    const dy = to.top + to.height * 0.8 - (from.top + from.height / 2);
    await orb.animate(
      [
        { transform: 'translate(-50%, -50%) scale(1)' },
        { transform: `translate(calc(-50% + ${dx * 0.5}px), calc(-50% + ${dy * 0.5 - 60}px)) scale(1.4)`, offset: 0.5 },
        { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(0.8)` },
      ],
      { duration: 650, easing: 'ease-in-out' },
    ).finished.catch(() => undefined);
    orb.remove();
    if (this.el) sound('ki');
  }

  /** A pill at the top of the screen: what just happened (a condition, a checkup, a knock-out). */
  private note(text: string) {
    let el = this.el?.querySelector<HTMLElement>('.bt3-note');
    if (!this.el) return;
    if (!el) {
      el = document.createElement('div');
      el.className = 'bt3-note';
      this.el.append(el);
    }
    el.textContent = says(text);
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
  }

  /**
   * Dice over the dimmed battle: the battle fades back, the dice tumble in big and land together
   * (2d6 as two dice side by side; the roll for first as two rows, NPC above you), and the result
   * shows large.
   */
  private async showRoll(entry: LogEntry) {
    const ov = this.el!.querySelector<HTMLElement>('.bt3-dice')!;
    if (this.diceTimer) clearTimeout(this.diceTimer);
    const fast = this.auto;
    const name = (w: Side) => (w === ME ? tx('battle.you') : (opponentOf(this.challenge?.id)?.name ?? 'NPC'));
    const rolls: RollShown[] = [...entry.rolls!].sort((x, y) => (entry.rolls!.length > 1 ? (x.who === NPC ? -1 : 1) - (y.who === NPC ? -1 : 1) : 0));
    const title = ov.querySelector<HTMLElement>('.bt3-dice-title')!;
    const rowsEl = ov.querySelector<HTMLElement>('.bt3-dice-rows')!;
    const result = ov.querySelector<HTMLElement>('.bt3-dice-result')!;
    const need = (r: RollShown) => (r.min === undefined ? '' : r.min === r.max ? `${r.min}` : r.max! >= dieMax(r.die) ? `${r.min}+` : `${r.min}–${r.max}`);
    const total = (r: RollShown) => r.faces.reduce((x, y) => x + y, 0);
    const r0 = rolls[0];
    if (rolls.length > 1 && r0.contest) title.innerHTML = `<b>${tx('battle.duel', { die: r0.die.toUpperCase() })}</b><small>${tx('battle.duelHint')}</small>`;
    else if (r0.look) title.innerHTML = this.lookTitle(r0, name(r0.who), need(r0));
    else if (rolls.length > 1) title.innerHTML = `<b>${tx('battle.whoFirst')}</b><small>${tx('battle.whoFirstHint')}</small>`;
    else if (r0.conditions) title.innerHTML = `<b>${r0.with ? tx('battle.rollsStatusAnd', { who: name(r0.who), die: r0.with.die.toUpperCase() }) : tx('battle.rollsStatus', { who: name(r0.who) })}</b>`;
    else if (r0.elements) title.innerHTML = `<b>${tx('battle.rollsElement', { who: name(r0.who) })}</b>`;
    else if (r0.amounts) title.innerHTML = `<b>${tx('battle.rollsWeighted', { who: name(r0.who) })}</b>`;
    else if (r0.each && !r0.checkup) title.innerHTML = `<b>${tx('battle.rollsMany', { who: name(r0.who), n: r0.faces.length, die: r0.die.toUpperCase() })}</b><small>${tx('battle.eachHit', { need: need(r0) })}</small>`;
    else if (r0.checkup) {
      // A checkup between turns: the condition, and what a success does.
      const why = r0.what ?? '';
      title.innerHTML = `<b>${tx('battle.checkup', { c: conditionName(r0.checkup) })}</b><small>${tx('battle.whyOn', { why: esc(says(why)), need: need(r0) })}</small>`;
    } else {
      // What the roll is for, when it says (a checkup: "Raijin wakes up"), else just what it needs.
      const why = r0.what && !/^(Success$|[×+])/.test(r0.what) ? r0.what : null;
      const sub = r0.min === undefined ? '' : why ? tx('battle.whyOn', { why: esc(says(why)), need: need(r0) }) : tx('battle.needs', { need: need(r0) });
      title.innerHTML = `<b>${tx('battle.rolls', { who: name(r0.who), die: r0.die.toUpperCase() })}</b>${sub ? `<small>${sub}</small>` : ''}`;
    }
    rowsEl.innerHTML = rolls.length > 1 ? rolls.map((r, i) => `<div class="bt3-dice-row" style="--row:${i}"><b>${name(r.who)}</b><span></span></div>`).join('') : '';
    result.textContent = '';
    result.className = 'bt3-dice-result';
    ov.classList.toggle('two', rolls.length > 1);
    // Tinted by who rolls: blue for you, red for the NPC (none for the roll for first).
    ov.classList.toggle('me', rolls.length === 1 && r0.who === ME);
    ov.classList.toggle('opp', rolls.length === 1 && r0.who === NPC);
    ov.classList.toggle('checkup', !!r0.checkup);
    ov.querySelector('.bt3-dice-wait')?.remove();
    if (rolls.length === 1 && r0.who === NPC) ov.insertAdjacentHTML('beforeend', `<div class="bt3-dice-wait">${tx('battle.npcRolling')}</div>`);
    ov.classList.add('on');
    ov.classList.remove('blackout');
    // Each side rolls dice of its deck's colour.
    const rows: Throw[][] = rolls.map((r) => r.faces.map((value) => ({ kind: (r.die === '2d6' ? 'd6' : r.die) as DieKind, value: Math.min(value, dieMax(r.die === '2d6' ? 'd6' : r.die)), color: this.dieColor(r.who) })));
    // The Status Die has a condition on each face; a die rolled with it lands beside it.
    if (r0.conditions) {
      rows[0][0].faces = statusFaces(r0.conditions);
      if (r0.with) rows[0].push(...r0.with.faces.map((value) => ({ kind: r0.with!.die as DieKind, value, color: this.dieColor(r0.who) })));
    }
    if (r0.elements) rows[0][0].faces = r0.elements.map(elementFace);
    if (r0.amounts) rows[0][0].faces = weightedFaces(r0.amounts);
    const cup = this.dressDice(rolls, rows);
    rollSound(rows.flat().map((d) => d.kind));
    await this.dice!.roll(rows, fast, cup);
    if (!this.el) return;
    sound('dice');
    if (r0.look && this.lookResult(r0, result)) {
      if (r0.look === 'candle' && !r0.ok) ov.classList.add('blackout');
    } else if (r0.conditions) {
      const c = conditionName(r0.conditions[r0.faces[0] - 1]);
      result.textContent = r0.with ? tx('battle.statusTurns', { c, n: r0.with.faces.reduce((x, y) => x + y, 0) }) : c;
    } else if (r0.elements) {
      const el = r0.elements[r0.faces[0] - 1];
      result.textContent = getElement(el)?.name ?? el;
    } else if (r0.amounts) {
      const n = r0.amounts[r0.faces[0] - 1];
      result.textContent = String(n);
      result.classList.add(n ? 'ok' : 'no');
    } else if (rolls.length > 1) {
      rolls.forEach((r, i) => (rowsEl.children[i].querySelector('span')!.textContent = String(total(r))));
      const [a, c] = rolls.map(total);
      const won = a === c ? null : rolls[a > c ? 0 : 1].who;
      result.textContent = r0.contest ? tx(won === null ? 'battle.duelTie' : won === ME ? 'battle.duelYou' : 'battle.duelNpc') : tx(won === null ? 'battle.tie' : won === ME ? 'battle.youFirst' : 'battle.npcFirst');
    } else if (r0.each && r0.checkup) {
      // Every die has to succeed.
      result.textContent = tx(r0.ok ? 'battle.success' : 'battle.miss', { n: r0.faces.join(' · ') });
      result.classList.add(r0.ok ? 'ok' : 'no');
    } else if (r0.each) {
      const hits = r0.faces.filter((f) => f >= r0.min! && f <= r0.max!).length;
      result.textContent = tx('battle.hits', { n: hits });
      result.classList.add(r0.ok ? 'ok' : 'no');
    } else {
      const t = total(r0);
      result.textContent = r0.ok === undefined ? String(t) : r0.ok ? tx('battle.success', { n: t }) : tx('battle.miss', { n: t });
      if (r0.ok !== undefined) result.classList.add(r0.ok ? 'ok' : 'no');
    }
    // A roll with a success range: a short "yes" or "no" with the result.
    if (rolls.length === 1 && r0.ok !== undefined) sound(r0.ok ? 'diceOk' : 'diceMiss');
    result.classList.add('show');
    await wait(fast ? 350 : 1100);
  }

  /** What's being rolled, for one of our own dice (RollShown.look). */
  private lookTitle(r: RollShown, who: string, need: string): string {
    const die = r.die.toUpperCase();
    const [title, sub] =
      r.look === 'chinchirorin' ? [tx('battle.rollsChinchirorin', { who }), tx('battle.chinchirorinHint')]
      : r.look === 'daruma' ? (r.sure ? [tx('battle.daruma'), tx('battle.darumaBoth')] : [tx('battle.rollsDaruma', { who }), tx('battle.needs', { need })])
      : r.look === 'kitsune' ? [r.turned ? tx('battle.turnsKitsune', { who }) : tx('battle.rollsKitsune', { who }), '']
      : r.look === 'tanuki' ? [tx('battle.rollsTanuki', { who }), r.min === undefined ? '' : tx('battle.needs', { need })]
      : r.look === 'candle' ? [tx('battle.rollsCandle', { who, die }), tx('battle.candleHint')]
      : [tx('battle.rollsKept', { who }), ''];
    return `<b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}`;
  }

  /** Gives the dice about to be thrown their look; returns the bowl for Chinchirorin. */
  private dressDice(rolls: RollShown[], rows: Throw[][]): DieProp | undefined {
    const [r] = rolls;
    const [row] = rows;
    for (const d of row) {
      if (r.look === 'chinchirorin') Object.assign(d, { faces: pipFaces(), skin: { round: 0.18 } });
      else if (r.look === 'daruma') Object.assign(d, { faces: darumaFaces(r.sure ? 2 : null), skin: DARUMA_SKIN, ...(r.sure && { prop: darumaGlow() }) });
      else if (r.look === 'kitsune') Object.assign(d, { faces: kitsuneFaces(r.amounts!), prop: foxfire(), ...(r.turned && { turnFrom: r.amounts!.length + 1 - d.value }) });
      else if (r.look === 'candle') Object.assign(d, { faces: candleFaces(dieMax(d.kind)), prop: candleFlame(d.kind, !r.ok) });
      else if (r.look === 'kept') Object.assign(d, { faces: keptFaces(), skin: KEPT_SKIN });
      else if (r.look === 'tanuki') {
        // A plain die is brown; a special one keeps its own faces.
        if (!r.conditions && !r.elements && !r.amounts) d.faces = tanukiFaces(dieMax(d.kind));
        d.prop = tanukiDisguise();
      }
    }
    // The kept die drops in where one of the others was.
    rolls.forEach((x, i) => {
      if (x.kept === undefined) return;
      rows[i].forEach((d, j) => {
        if (j !== x.kept) d.still = true;
        else Object.assign(d, { faces: x.look === 'daruma' ? d.faces : keptFaces(), skin: KEPT_SKIN, drop: true, prop: undefined });
      });
    });
    return r.look === 'chinchirorin' ? chinaBowl() : undefined;
  }

  /** What one of our own dice came to; false when it's said as for any other die. */
  private lookResult(r: RollShown, el: HTMLElement): boolean {
    const say = (text: string, good?: boolean) => {
      el.textContent = text;
      el.classList.add('own');
      if (r.look === 'chinchirorin') el.classList.add('bowl');
      if (good !== undefined) el.classList.add(good ? 'ok' : 'no');
      return true;
    };
    if (r.look === 'chinchirorin') {
      const n = r.worth ?? 0;
      return say(r.hand === 'pair' ? tx('battle.handPair', { n }) : r.hand === 'triple' ? tx('battle.handTriple', { n }) : r.hand === '456' ? tx('battle.hand456', { n }) : r.hand === '123' ? tx('battle.hand123') : tx('battle.handNone'), n > 0);
    }
    if (r.look === 'daruma') return say(r.ok ? tx('battle.darumaHit') : tx(r.eyes === 2 ? 'battle.darumaSecond' : 'battle.darumaFirst'), r.ok);
    if (r.look === 'kitsune') return say(tx('battle.kitsuneFaces', { n: r.amounts![r.faces[0] - 1], heal: r.amounts![r.amounts!.length - r.faces[0]] }));
    if (r.look === 'candle') return say(r.ok ? tx('battle.candleOn', { n: r.faces[0] }) : tx('battle.candleOut'), r.ok);
    if (r.look === 'kept') return say(String(r.faces[0]));
    return false;
  }

  private hideDice() {
    const ov = this.el?.querySelector<HTMLElement>('.bt3-dice');
    if (!ov?.classList.contains('on')) return;
    ov.classList.remove('on');
    this.diceTimer = setTimeout(() => {
      this.dice?.clear();
      this.omikuji?.clear();
    }, 260);
  }

  /** An omikuji over the dimmed battle: the box is shaken, a stick comes out, and the slip opens. */
  private async showOmikuji({ who, fortune, saved }: StickShown) {
    const ov = this.el!.querySelector<HTMLElement>('.bt3-dice')!;
    if (this.diceTimer) clearTimeout(this.diceTimer);
    this.dice?.clear();
    const fast = this.auto;
    const result = ov.querySelector<HTMLElement>('.bt3-dice-result')!;
    ov.querySelector<HTMLElement>('.bt3-dice-title')!.innerHTML = `<b>${who === ME ? tx('battle.youDrawOmikuji') : tx('battle.drawsOmikuji', { who: 'NPC' })}</b>`;
    ov.querySelector<HTMLElement>('.bt3-dice-rows')!.innerHTML = '';
    result.textContent = '';
    result.className = 'bt3-dice-result omikuji';
    ov.classList.remove('two', 'checkup');
    ov.classList.toggle('me', who === ME);
    ov.classList.toggle('opp', who === NPC);
    ov.querySelector('.bt3-dice-wait')?.remove();
    ov.classList.add('on');
    this.omikuji ??= new OmikujiBox(ov);
    sound('dice');
    const names = [tx('battle.misfortune'), tx('battle.blessing'), tx('battle.greatBlessing')];
    const kanji = ['凶', '吉', '大吉'][fortune];
    // The number on the stick is only for looks.
    await this.omikuji.draw({ stick: 1 + Math.floor(Math.random() * 50), fortune: kanji, ...(names[fortune] !== kanji && { name: names[fortune] }), tone: (['bad', 'good', 'great'] as const)[fortune] }, fast);
    if (!this.el) return;
    if (saved) {
      result.textContent = tx(saved === 'tied' ? 'battle.omikujiTied' : 'battle.omikujiCharm');
      result.classList.add('ok', 'show');
    }
    await wait(fast ? 350 : 1100);
  }

  /** Cards you're shown (the top of your deck, the NPC's hand), big, until you close them. */
  private async showReveal(title: string, cards: string[]) {
    this.hideDice();
    const done = this.overlay(says(title), this.cardGrid(cards), 'reveal', 'OK');
    if (this.auto) setTimeout(() => this.closeOverlay?.(), 1600);
    await done;
  }

  /**
   * The NPC moves (and, with Auto, your side too) one action at a time. Opponents play as well as they
   * can, Auto a level below, and the tutorial's NPC keeps to its simple ways.
   */
  private schedule() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const thought = ++this.thinking;
    const b = this.battle;
    if (!b || this.busy) return;
    const who = whoActs(b);
    if (who === null || (who === ME && !this.auto)) {
      this.sync(null);
      if (b.state.phase === 'pickFirst' && who === ME) this.askFirst();
      if (b.state.phase === 'choose' && who === ME) this.askChoice();
      return;
    }
    // The NPC takes a moment over each move, like a person would; nobody moves under the turn ribbon.
    const due = performance.now() + Math.max(this.auto ? 260 : 900 + Math.random() * 700, this.bannerUntil - performance.now() + 200);
    const tutorial = this.tut !== null;
    thinkAlong(b, tutorial ? 'simple' : who === ME ? 'smart' : 'best', { ms: THINK_MS }, tutorial ? TUTORIAL_NPC : {}).then(
      (action) => {
        if (thought !== this.thinking) return;
        const go = () => {
          this.timer = null;
          if (thought !== this.thinking || this.battle !== b || !this.alive || this.busy) return;
          // In the tutorial the NPC waits for the coach to finish, then a beat more.
          if (tutorial && coachTalking()) {
            void coachDone().then(() => {
              if (thought === this.thinking) this.timer = setTimeout(go, 400);
            });
            return;
          }
          if (who === ME && b.state.phase === 'setup') this.staged = { active: null, bench: Array(battleRules.benchSize).fill(null) };
          void this.perform(action, who);
        };
        this.timer = setTimeout(go, Math.max(0, due - performance.now()));
      },
      (e) => {
        if (thought === this.thinking) this.toast(tx('battle.npcError', { error: e instanceof Error ? e.message : String(e) }));
      },
    );
  }

  /** The roll for first tied three times: you pick who goes first. */
  private askFirst() {
    const b = this.battle!;
    let picked = false;
    const body = `<p class="bt3-ask">${tx('battle.tiedThree')}</p>
      <div class="bt3-ask-btns"><button class="bt3-ok" data-first="${ME}">${tx('battle.iFirst')}</button><button class="bt3-ok quiet" data-first="${NPC}">${tx('battle.npcFirst')}</button></div>`;
    void this.overlay(tx('battle.whoFirst'), body, 'ask', '', (t) => {
      const btn = t.closest<HTMLElement>('[data-first]');
      if (!btn) return false;
      picked = true;
      this.closeOverlay?.();
      void this.perform({ t: 'goFirst', player: ME, first: Number(btn.dataset.first) as Side }, ME);
      return true;
    }).then(() => {
      // Closed without choosing: ask again.
      if (!picked && this.battle === b && b.state.phase === 'pickFirst') setTimeout(() => this.askFirst(), 200);
    });
  }

  /**
   * A card asks you to pick cards, or one of its options (yokai are tapped on the mat). Closing it
   * lets you look at the mat; the End turn button then says "Pick" and opens it again.
   */
  private askChoice() {
    const b = this.battle!;
    const c = b.state.choose!;
    const from = c.ctx.from ? b.def(c.ctx.from).name : '';
    const answer = (picks: number[]) => {
      if (this.myDecision && b.state.choose === c) void this.perform({ t: 'choose', player: ME, picks }, ME);
    };
    if (c.of === 'cards') {
      const ordered = c.effect.k === 'choose' && c.effect.then.some((e) => e.k === 'moveCards' && e.to === 'deckTop');
      const title = ordered ? tx('battle.pickOrder') : c.min === c.max ? tx('battle.pickN', { n: c.max }) : tx('battle.pickUpTo', { n: c.max });
      return this.pickCards({ title: [from, title].filter(Boolean).join(' · '), ids: c.cards, min: c.min, max: c.max, ordered }, answer);
    }
    if (c.of !== 'option') return;
    const label = (o: string) => {
      const icon = CONDITION_ICON[o.toLowerCase()];
      return icon ? `${icon} ${conditionName(o.toLowerCase())}` : (getElement(o)?.name ?? says(o));
    };
    // What it asks: the card's own text (Yes or No to what?), or the dice that can be rolled again.
    const d = c.ctx.from ? b.def(c.ctx.from) : null;
    const { log, again } = b.state;
    const rolled = again && log.filter((_, i) => log.slice(i).every((l) => l.rolls || l.omikuji)).map((l) => says(l.text));
    // Shake the box or not: the stick you've just seen.
    const peeked = c.effect.k === 'chooseOne' && c.effect.options.some((o) => o.then.some((e) => e.k === 'shakeOmikuji')) ? [says(log.at(-1)!.text)] : null;
    // Chinchirorin and the Kitsune Die: the dice you've just rolled.
    const own = c.effect.k === 'chooseOne' && c.effect.options.some((o) => o.then.some((e) => e.k === 'bank' || e.k === 'chinchirorin')) ? [says(log.at(-1)!.text)] : null;
    const about = rolled ?? peeked ?? own ?? [(d && c.ctx.as !== 'attack' && (('ability' in d && d.ability?.text) || ('text' in d && d.text))) || ''];
    const hint = about.filter(Boolean).map((x) => `<p class="bt3-facts">${esc(x)}</p>`).join('');
    const body = `${hint}<div class="bt3-ask-btns">${c.options.map((o, i) => `<button class="bt3-ok" data-option="${i}">${esc(label(o))}</button>`).join('')}</div>`;
    void this.overlay([from, tx('battle.pickOne')].filter(Boolean).join(' · '), body, 'ask', '', (t) => {
      const btn = t.closest<HTMLElement>('[data-option]');
      if (!btn) return false;
      this.closeOverlay?.();
      answer([Number(btn.dataset.option)]);
      return true;
    });
  }

  // ------------------------------------------------------------------ tutorial

  /** The coach's current step (moving past the ones already done), or null outside the tutorial. */
  private tutStep(): TutorialStep | null {
    const b = this.battle;
    if (this.tut === null || !b) return null;
    const s = b.state;
    const hand = s.players[ME].hand;
    const staged = {
      active: this.staged.active === null ? null : hand[this.staged.active],
      bench: this.staged.bench.filter((x): x is number => x !== null).map((i) => hand[i]),
    };
    while (this.tut < STEPS.length - 1 && STEPS[this.tut].done(s, staged)) this.tut++;
    return STEPS[this.tut];
  }

  /** May the player do this now? Always outside the tutorial, and for picking a new Active or giving up. */
  private tutAllows(a: Attempt): boolean {
    const step = this.tutStep();
    if (!step || step.free) return true;
    if ('act' in a && (a.act.t === 'promote' || a.act.t === 'choose' || a.act.t === 'concede' || a.act.t === 'goFirst')) return true;
    return !!step.allow?.(a, this.battle!.state);
  }

  /** The coach's bubble, a ring round the spot it's talking about, and a ghost ki showing where to drag. */
  private coach() {
    const el = this.el?.querySelector<HTMLElement>('.bt3-coach');
    if (!el) return;
    this.el!.querySelectorAll('.bt3-coach-ring').forEach((e) => e.classList.remove('bt3-coach-ring', 'big'));
    this.el!.querySelector('.bt3-ghost')?.remove();
    const step = this.tutStep();
    const b = this.battle;
    if (!step || !b || b.state.phase === 'over' || this.introOn) {
      el.hidden = true;
      return;
    }
    const s = b.state;
    const tip = step.free ? this.guideTip() : { say: step.say, text: tx(`tutorial.${step.say}` as 'tutorial.guide'), point: step.point, kiTo: step.kiTo ? (step.kiTo === 'active' ? (s.players[ME].active?.uid ?? null) : (s.players[ME].bench.find((ip) => ip.card === step.kiTo)?.uid ?? null)) : null };
    if (!tip) {
      el.hidden = true;
      return;
    }
    if (tip.text !== this.coachSaid) {
      this.coachSaid = tip.text;
      el.querySelector('p')!.textContent = tip.text;
      coachVoice(tip.say);
      el.classList.remove('show');
      void el.offsetWidth;
      el.classList.add('show');
    }
    el.hidden = false;
    if (!this.myDecision) return;
    let target: Element | null = null;
    if (tip.point === 'active') target = this.zoneEl(activeZone(ME));
    else if (tip.point === 'end') target = this.el!.querySelector('.bt3-end');
    else if (tip.point === 'ki') target = this.el!.querySelector(`.bt3-pool[data-info="${ME}"] .bt3-kinow`);
    else if (tip.point === 'bench') {
      const uid = s.players[ME].bench.find((ip) => ip.card === 'bakeneko')?.uid;
      const zone = uid !== undefined ? this.zoneOfUid(uid) : benchZone(ME, s.players[ME].bench.length);
      target = zone ? this.zoneEl(zone) : null;
    }
    target?.classList.add('bt3-coach-ring');
    if (tip.point === 'ki') target?.classList.add('big');
    // The ghost: this turn's ki gliding from the pool onto the yokai it should go on, over and over.
    const ki = s.players[ME].ki;
    const zone = tip.kiTo !== null && tip.kiTo !== undefined ? this.zoneOfUid(tip.kiTo) : null;
    const from = this.el!.querySelector(`.bt3-pool[data-info="${ME}"] .bt3-kinow`)?.getBoundingClientRect();
    if (ki && zone && from && this.mode.k === 'idle') {
      const to = this.zoneEl(zone).getBoundingClientRect();
      const box = this.el!.getBoundingClientRect();
      const ghost = document.createElement('div');
      ghost.className = 'bt3-ghost';
      ghost.innerHTML = kiIcon(ki, 'bt3-ki big');
      ghost.style.setProperty('--x0', `${from.left + from.width / 2 - box.left}px`);
      ghost.style.setProperty('--y0', `${from.top + from.height / 2 - box.top}px`);
      ghost.style.setProperty('--x1', `${to.left + to.width / 2 - box.left}px`);
      ghost.style.setProperty('--y1', `${to.top + to.height / 2 - box.top}px`);
      this.el!.append(ghost);
    }
  }

  /**
   * After the scripted start: a tip for whatever's next, repeating what the script taught (people
   * forget). Not enforced: anything goes.
   */
  private guideTip(): { say: string; text: string; point?: TutorialStep['point']; kiTo: number | null } | null {
    const b = this.battle!;
    const s = b.state;
    const me = s.players[ME];
    if (s.phase === 'promote') return s.promote?.players[0] === ME ? { say: 'gPromote', text: tx('tutorial.gPromote'), point: 'bench', kiTo: null } : null;
    if (s.current !== ME) {
      const say = s.players[ME].points === 1 && s.turn <= 5 ? 'guide' : 'gNpc';
      return { say, text: tx(`tutorial.${say}`), kiTo: null };
    }
    if (!me.active) return null;
    const A = me.active;
    const name = b.yokaiOf(A).name;
    const canAttack = b.attacksOf(A).some((_, i) => !b.attackProblem(i));
    if (me.ki) {
      // Ki where it's needed: the Active until it can attack, then the Bench.
      const to = canAttack && me.bench.length ? me.bench[0].uid : A.uid;
      return { say: 'gKi', text: tx('tutorial.gKi'), point: 'ki', kiTo: to };
    }
    const yokai = me.hand.findIndex((id, i) => b.def(id).kind === 'yokai' && this.playable(i));
    if (yokai >= 0) return { say: 'gBench', text: tx('tutorial.gBench', { name: b.def(me.hand[yokai]).name }), point: 'bench', kiTo: null };
    if (me.hand.some((id, i) => b.def(id).kind === 'clear' && this.playable(i))) return { say: 'gClear', text: tx('tutorial.gClear'), kiTo: null };
    // Badly hurt, with someone fresher on the Bench: swap.
    const hurt = A.damage * 2 >= b.maxHp(A);
    if (hurt && !b.retreatProblem() && me.bench.some((ip) => ip.damage < A.damage && ip.ki.length)) return { say: 'gRetreat', text: tx('tutorial.gRetreat', { name }), point: 'active', kiTo: null };
    if (canAttack) return { say: 'gAttack', text: tx('tutorial.gAttack', { name }), point: 'active', kiTo: null };
    return { say: 'gEnd', text: tx('tutorial.gEnd'), point: 'end', kiTo: null };
  }

  /** Auto on or off (the small button on the right). */
  private toggleAuto() {
    if (this.tut !== null) return;
    this.auto = !this.auto;
    this.el?.querySelector('.bt3-auto')?.classList.toggle('on', this.auto);
    this.mode = { k: 'idle' };
    this.closeSheet();
    if (this.battle?.state.phase === 'choose') this.closeOverlay?.();
    this.schedule();
  }

  private onEnd() {
    const b = this.battle;
    if (!b || !this.myDecision) return;
    if (this.mode.k !== 'idle') {
      this.mode = { k: 'idle' };
      this.say('');
      return this.sync(null);
    }
    if (b.state.phase === 'choose') {
      if (b.state.choose!.of !== 'yokai') return this.askChoice();
      if (!b.state.choose!.min) void this.perform({ t: 'choose', player: ME, picks: [] }, ME);
      return;
    }
    if (b.state.phase === 'setup') {
      const st = this.staged;
      if (st.active === null) return this.toast(tx('battle.needActive'));
      void this.perform({ t: 'setup', player: ME, active: st.active, bench: st.bench.filter((x): x is number => x !== null) }, ME);
      return;
    }
    this.closeSheet();
    if (!this.tutAllows({ act: { t: 'endTurn' } })) return this.toast(tx('tutorial.followHint'));
    const left = this.stillToDo();
    const go = () => void this.perform({ t: 'endTurn' }, ME);
    if (!left.length || skipEndWarning()) return go();
    this.confirmEnd(tx('battle.endTurnQ'), left, go);
  }

  /** What you could still do this turn (for the End turn warning). `attacking`: with this attack, which ends the turn, so attacks aren't listed. */
  private stillToDo(attacking?: AttackDef): string[] {
    const b = this.battle!;
    const s = b.state;
    const me = s.players[ME];
    const out: string[] = [];
    if (me.ki && b.inPlay(ME).length) out.push(tx('battle.leftKi'));
    if (!attacking && me.active && b.attacksOf(me.active).some((_, i) => !b.attackProblem(i))) out.push(tx('battle.leftAttack'));
    const kinds = new Set(me.hand.map((id, i) => ({ kind: b.def(id).kind, i })).filter(({ kind, i }) => kind !== 'yokai' && this.playable(i) && !b.turnCardWasted(i, attacking)).map(({ kind }) => kind));
    if (kinds.has('supply')) out.push(tx('battle.leftSupply'));
    if (kinds.has('item')) out.push(tx('battle.leftItem'));
    if (kinds.has('gear')) out.push(tx('battle.leftGear'));
    if (kinds.has('realm')) out.push(tx('battle.leftRealm'));
    if (kinds.has('clear')) out.push(tx('battle.leftClear'));
    if (attacking && !me.keptReady && this.keptHelps(attacking)) out.push(tx('battle.leftKept', { n: me.kept! }));
    return out;
  }

  /** "End your turn?" (or attack, which ends it too): what's left to do, Don't show again, Cancel and OK. */
  private confirmEnd(title: string, left: string[], go: () => void) {
    const body = `<ul class="bt3-endwarn">${left.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
      <label class="bt3-endskip"><input type="checkbox" class="toggle"> ${esc(tx('battle.dontShowAgain'))}</label>
      <div class="bt3-ask-btns"><button class="bt3-ok quiet" data-close>${esc(tx('battle.cancel'))}</button><button class="bt3-ok" data-end>OK</button></div>`;
    void this.overlay(title, body, 'ask endq', '', (t) => {
      if (!t.closest('[data-end]')) return false;
      if (this.el?.querySelector<HTMLInputElement>('.bt3-endq .bt3-endskip input, .endq .bt3-endskip input')?.checked) setSkipEndWarning(true);
      this.closeOverlay?.();
      if (this.myDecision) go();
      return true;
    });
  }

  // ------------------------------------------------------------------ drag and drop from the hand

  private canLift(zone: string): true | string {
    const b = this.battle;
    if (!b) return tx('battle.notNow');
    if (zone !== 'hand' && !(zone.startsWith('me-') && b.state.phase === 'setup' && !b.state.players[ME].ready)) return tx('battle.tapToSee');
    if (this.busy) return tx('battle.wait');
    if (this.auto) return tx('battle.autoOn');
    if (whoActs(b) !== ME) return tx('battle.npcTurnNow');
    if (b.state.phase === 'promote') return tx('battle.pickActive');
    if (b.state.phase === 'choose') return tx('battle.pickFirst');
    return true;
  }

  /** The hand index a dragged item stands for (hand cards, or a card placed during setup). */
  private dragged(zone: string, item: TableItem): number {
    if (zone === 'hand') return this.handIndex(item.key);
    return item.key.startsWith('s') ? Number(item.key.slice(1)) : -1;
  }

  private dropCheck(from: string, item: TableItem, to: string | null): string | null {
    if (!to || to === 'hand' || to === from) return null;
    if (!to.startsWith('me-') && to !== 'play' && to !== 'realm') return null;
    if (to.endsWith('deck') || to.endsWith('discard')) return null;
    const r = this.dropPlan(from, item, to);
    return typeof r === 'string' ? r : 'ok';
  }

  /** What dropping here would do: an action (or a setup placement), or why it can't. */
  private dropPlan(from: string, item: TableItem, to: string): string | { act?: Action; stage?: { zone: string }; ask?: () => void } {
    const r = this.dropPlanAny(from, item, to);
    const step = this.tutStep();
    if (!step || step.free || typeof r === 'string') return r;
    const card = this.battle!.state.players[ME].hand[this.dragged(from, item)];
    const attempt: Attempt = r.stage ? { stage: r.stage.zone === activeZone(ME) ? 'active' : 'bench', card } : { act: r.act! };
    return this.tutAllows(attempt) ? r : tx('tutorial.followHint');
  }

  private dropPlanAny(from: string, item: TableItem, to: string): string | { act?: Action; stage?: { zone: string }; ask?: () => void } {
    const b = this.battle!;
    const s = b.state;
    const i = this.dragged(from, item);
    if (i < 0) return tx('battle.notHand');
    const d = b.def(s.players[ME].hand[i]);
    if (to === 'realm' && d.kind !== 'realm') return tx('battle.cantGo');
    if (s.phase === 'setup') {
      if (this.busy) return tx('battle.wait');
      if (d.kind !== 'yokai') return tx('battle.onlyYokai');
      if (to === 'play') {
        if (this.staged.active === null) return { stage: { zone: activeZone(ME) } };
        const free = this.staged.bench.findIndex((x) => x === null);
        return free < 0 ? tx('battle.benchFull') : { stage: { zone: benchZone(ME, free) } };
      }
      const taken = to === activeZone(ME) ? this.staged.active !== null : this.staged.bench[Number(to.slice(-1))] !== null;
      return taken && !from.startsWith('me-') ? tx('battle.taken') : { stage: { zone: to } };
    }
    if (s.phase !== 'play' || s.current !== ME) return tx('battle.notNow');
    const uid = this.slotUid(to);
    if (d.kind === 'yokai') {
      if (uid !== null) return tx('battle.emptyBench');
      if (s.players[ME].bench.length >= battleRules.benchSize) return tx('battle.benchFull');
      return { act: { t: 'playYokai', hand: i } };
    }
    if (d.kind === 'clear') {
      const targets = b.clearTargets(i);
      if (uid === null) return targets.length === 1 ? { act: { t: 'playClear', hand: i, target: targets[0] } } : targets.length ? tx('battle.dropOn') : this.clearWhyNot(i);
      return targets.includes(uid) ? { act: { t: 'playClear', hand: i, target: uid } } : b.clearProblem(i, uid);
    }
    const check = b.trainerCheck(i);
    if ('problem' in check) return check.problem;
    const trim = 'effects' in d ? d.effects.find((e) => e.k === 'trim') : undefined;
    if (trim && trim.k === 'trim') return { act: { t: 'playTrainer', hand: i }, ask: () => this.pickTrim(i, trim.n) };
    if (check.targets && check.side === NPC) {
      const uids = check.targets;
      if (uids.length === 1) return { act: { t: 'playTrainer', hand: i, target: uids[0] } };
      return {
        act: { t: 'playTrainer', hand: i },
        ask: () => {
          this.mode = { k: 'target', index: 0, uids, side: NPC, play: i };
          this.say(tx('battle.tapCardTarget'));
          this.sync(null);
        },
      };
    }
    if (check.targets) {
      if (uid !== null) return check.targets.includes(uid) ? { act: { t: 'playTrainer', hand: i, target: uid } } : tx('battle.cantGo');
      if (check.targets.length === 1) return { act: { t: 'playTrainer', hand: i, target: check.targets[0] } };
      return tx('battle.dropOn');
    }
    return { act: { t: 'playTrainer', hand: i } };
  }

  private clearWhyNot(i: number): string {
    const b = this.battle!;
    if (b.firstTurnOf(ME)) return tx('battle.noClearFirst');
    const d = b.def(b.state.players[ME].hand[i]) as ClearDef;
    return tx('battle.noneFit', { fits: says(b.fitsText(d)) });
  }

  private drop(from: string, item: TableItem, to: string | null): Outcome {
    if (!to) return from === 'hand' ? null : this.unstage(from);
    if (to === 'hand') return from === 'hand' ? null : this.unstage(from);
    const plan = this.dropPlan(from, item, to);
    if (typeof plan === 'string') {
      this.toast(plan);
      return null;
    }
    const b = this.battle!;
    if (plan.stage) {
      const i = this.dragged(from, item);
      this.unstageIndex(i);
      if (plan.stage.zone === activeZone(ME)) this.staged.active = i;
      else this.staged.bench[Number(plan.stage.zone.slice(-1))] = i;
      this.sync(null);
      return { zone: plan.stage.zone, key: `s${i}` };
    }
    if (plan.ask) {
      // It needs a choice first: the card goes back to the hand until that's made.
      setTimeout(plan.ask);
      return null;
    }
    const a = plan.act!;
    // Try it on a copy first: a refusal flies the card back; otherwise it tells us where it lands.
    const trial = b.clone();
    try {
      trial.act(a);
    } catch (e) {
      this.toast(e instanceof Error ? e.message : String(e));
      return null;
    }
    const known = new Set(b.inPlay(ME).map((ip) => ip.uid));
    const added = trial.inPlay(ME).find((ip) => !known.has(ip.uid));
    const key = added ? yKey(added.uid) : a.t === 'playClear' ? yKey(a.target) : undefined;
    const spot = to.match(/^me-bench-(\d)$/);
    this.benchDrop = added && spot ? { uid: added.uid, spot: Number(spot[1]) } : null;
    void this.perform(a, ME, key ?? '-');
    this.benchDrop = null;
    if (added) {
      const z = this.zoneOfUid(added.uid);
      if (z) return { zone: z, key: yKey(added.uid) };
    }
    if (a.t === 'playClear') {
      const z = this.zoneOfUid(a.target);
      if (z) return { zone: z, key: yKey(a.target), slide: true };
    }
    // Items and Supplies go to the discard pile.
    const r = this.zoneEl('me-discard').getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  private unstageIndex(i: number) {
    if (this.staged.active === i) this.staged.active = null;
    this.staged.bench = this.staged.bench.map((x) => (x === i ? null : x));
  }

  /** Setup: a placed card dragged off the mat goes back to the hand. */
  private unstage(from: string): Outcome {
    const b = this.battle;
    if (!b || b.state.phase !== 'setup') return null;
    const i = from === activeZone(ME) ? this.staged.active : this.staged.bench[Number(from.slice(-1))];
    if (i === null || i === undefined) return null;
    this.unstageIndex(i);
    this.sync(null);
    const id = b.state.players[ME].hand[i];
    const n = b.state.players[ME].hand.slice(0, i).filter((x) => x === id).length;
    return { zone: 'hand', key: `${id}#${n}` };
  }

  /** While dragging: the spots this card could go light up. */
  private highlightDrops(from: string, item: TableItem) {
    if (!this.battle) return;
    this.closeFocus();
    const zones = [activeZone(ME), ...Array.from({ length: battleRules.benchSize }, (_, i) => benchZone(ME, i))];
    for (const z of zones) {
      const r = this.dropPlan(from, item, z);
      this.zoneEl(z).classList.toggle('can', typeof r !== 'string');
    }
  }

  private clearHighlights() {
    this.el?.querySelectorAll('.bt3-slot.can').forEach((e) => e.classList.remove('can'));
  }

  // ------------------------------------------------------------------ taps

  private tapCard(zone: string, item: TableItem) {
    const b = this.battle;
    if (!b) return;
    if (zone === 'realm') return this.openCard(item.card.id);
    if (zone.endsWith('-deck')) return this.deckCount(zone.startsWith('me') ? ME : NPC);
    if (zone.endsWith('-discard')) return this.openPile(zone.startsWith('me') ? ME : NPC);
    if (zone === 'hand' || (zone.startsWith('me-') && item.key.startsWith('s'))) return this.openCard(item.card.id);
    if (!item.key.startsWith('y')) return;
    if (b.state.phase === 'setup') return;
    const uid = Number(item.key.slice(1));
    const s = b.state;
    if (this.myDecision || this.mode.k !== 'idle') {
      if (s.phase === 'promote' && s.promote?.players[0] === ME) {
        if (zone.startsWith('me-bench')) void this.perform({ t: 'promote', player: ME, to: uid }, ME);
        return;
      }
      if (s.phase === 'choose' && s.choose!.of === 'yokai') {
        if (s.choose!.uids.includes(uid)) void this.perform({ t: 'choose', player: ME, picks: [uid] }, ME);
        else this.toast(tx('battle.cantPick'));
        return;
      }
      const m = this.mode;
      if (m.k === 'retreat') {
        if (zone.startsWith('me-bench')) void this.perform({ t: 'retreat', to: uid }, ME);
        else this.toast(tx('battle.tapBench'));
        return;
      }
      if (m.k === 'ki') {
        if (zone.startsWith('me-')) void this.perform({ t: 'attachKi', target: uid }, ME);
        return;
      }
      if (m.k === 'target') {
        if (m.play !== undefined && m.uids.includes(uid)) void this.perform({ t: 'playTrainer', hand: m.play, target: uid }, ME);
        else if (m.ability !== undefined && m.uids.includes(uid)) void this.perform({ t: 'useAbility', target: m.ability, pick: uid, card: m.card }, ME);
        else if (m.uids.includes(uid)) void this.perform({ t: 'attack', index: m.index, copy: m.copy, target: uid }, ME);
        else this.toast(tx('battle.cantPick'));
        return;
      }
    }
    this.openFocus(uid);
  }

  // ------------------------------------------------------------------ ki: drag or tap

  private kiPointerDown(e: PointerEvent) {
    const token = (e.target as HTMLElement).closest('.bt3-kinow.live');
    if (!token || !this.battle) return;
    e.preventDefault();
    const b = this.battle;
    const ki = b.state.players[ME].ki;
    if (!ki) return;
    const ghost = document.createElement('div');
    ghost.className = 'bt3-kighost';
    ghost.innerHTML = kiIcon(ki, 'bt3-ki big');
    document.body.append(ghost);
    const x0 = e.clientX;
    const y0 = e.clientY;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 8) moved = true;
      ghost.style.transform = `translate(${ev.clientX}px, ${ev.clientY}px)`;
      this.el?.querySelectorAll('.bt3-slot.can').forEach((s) => s.classList.remove('can'));
      const slot = document.elementsFromPoint(ev.clientX, ev.clientY).find((x) => x.classList.contains('bt3-slot')) as HTMLElement | undefined;
      const over = b.find(ME, this.slotUid(slot?.dataset.zone ?? null) ?? -1);
      if (slot && over && !b.kiProblem(over)) slot.classList.add('can');
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      ghost.remove();
      this.clearHighlights();
      // The phone took the touch over (its back swipe, a call): the ki goes back.
      if (ev.type === 'pointercancel') return;
      if (!moved) {
        // A tap: pick the yokai next.
        this.mode = this.mode.k === 'ki' ? { k: 'idle' } : { k: 'ki' };
        this.say(this.mode.k === 'ki' ? tx('battle.tapKi') : '');
        this.sync(null);
        return;
      }
      const slot = document.elementsFromPoint(ev.clientX, ev.clientY).find((x) => x.classList.contains('bt3-slot')) as HTMLElement | undefined;
      const uid = this.slotUid(slot?.dataset.zone ?? null);
      if (uid !== null) void this.perform({ t: 'attachKi', target: uid }, ME);
    };
    move(e);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }

  // ------------------------------------------------------------------ a card, big: on your Active its rows are the buttons

  private attackHtml(a: AttackDef) {
    const cost = a.cost.map((c) => (c === ANY ? kiIcon(ANY) : kiIcon(c))).join('') || `<span class="bt3-free">${tx('battle.free')}</span>`;
    return `<span class="cost">${cost}</span><b>${esc(a.name)}</b><span class="dmg">${a.damage || ''}</span>${a.text ? `<p>${esc(a.text)}</p>` : ''}`;
  }

  /** The Clear cards on a yokai, each drawn over the blank row printed for it. */
  private clearRowsHtml(ip: InPlay): string {
    const b = this.battle!;
    const rowsAt = rowsOf(b, ip);
    return ip.clears
      .flatMap((id, k) => {
        const d = b.def(id) as ClearDef;
        // While its card is sliding in, the row waits, then lights up (however often it's redrawn meanwhile).
        const seat = (this.seats.get(`${ip.uid}:${k}`) ?? -Infinity) - performance.now();
        const sliding = seat > -900;
        if (!sliding) this.seats.delete(`${ip.uid}:${k}`);
        return underAttack(d.attacks, d.ability).map((atk, i) => `<div class="bt3-crow${atk.text ? ' has-text' : ''}${sliding ? ' seating' : ''}" style="${rowPos(rowsAt.n, rowsAt.clear(k, i))}${sliding ? `;animation-delay:${Math.round(seat)}ms` : ''}">${rowInner(atk)}</div>`);
      })
      .join('');
  }

  /** HP over the printed HP, ki, condition tokens and (optionally) filled Clear rows, for a card in play. */
  private hudHtml(ip: InPlay, clearRows: boolean): string {
    const b = this.battle!;
    const max = b.maxHp(ip);
    const hp = Math.max(0, max - ip.damage);
    const rows = clearRows ? this.clearRowsHtml(ip) : '';
    return `
      ${rows}
      ${tokensHtml(b, ip)}
      <div class="bt3-hp ${hp <= max / 4 ? 'low' : hp <= max / 2 ? 'mid' : ''}"><b>${hp}</b><div class="bar"><div style="width:${(100 * hp) / max}%"></div></div></div>
      <div class="bt3-kis">${kisOn(ip)}</div>`;
  }

  /** The big card's width: as large as the screen allows. */
  private focusWidth(): number {
    const W = this.el!.clientWidth;
    const H = this.el!.clientHeight;
    return Math.floor(Math.min(W * 0.88, H * 0.72 * (63 / 88), 560));
  }

  /**
   * Moves the big card so none of its buttons is where the yokai was tapped on the mat (a double tap
   * would attack or retreat): the shortest way that keeps it all on screen, smaller if it has to be.
   */
  private placeFocus(f: HTMLElement, uid: number) {
    const card = f.querySelector<HTMLElement>('.bt3-fcard')!;
    let full = this.focusWidth();
    const move = (x: number, y: number) => {
      f.style.setProperty('--dx', `${Math.round(x)}px`);
      f.style.setProperty('--dy', `${Math.round(y)}px`);
    };
    move(0, 0);
    const at = f.getBoundingClientRect();
    const parts = [...f.querySelectorAll<HTMLElement>('.bt3-ftag, .bt3-fcard, .bt3-facts-row')];
    // Chips and their text under the card: a smaller card, so they all stay on screen.
    for (const scale of [1, 0.9, 0.8, 0.7, 0.6, 0.5]) {
      card.style.width = `${Math.floor(full * scale)}px`;
      const box = unionBox(parts, f);
      if (box.b - box.t <= at.height - 8 || scale === 0.5) {
        full = Math.floor(full * scale);
        break;
      }
    }
    const zone = this.zoneOfUid(uid);
    // The chips only show text, so a double tap on one does no harm.
    const buttons = [...f.querySelectorAll<HTMLElement>('.bt3-flayer button:not(:disabled), .bt3-facts-row .bt3-fbtn')];
    if (!zone || !buttons.length) return;
    const slot = this.zoneEl(zone).getBoundingClientRect();
    const tapped = {
      l: slot.left - at.left - TAP_ROOM,
      t: slot.top - at.top - TAP_ROOM,
      r: slot.right - at.left + TAP_ROOM,
      b: slot.bottom - at.top + TAP_ROOM,
    };
    for (const scale of [1, 0.92, 0.84, 0.76, 0.68]) {
      card.style.width = `${Math.floor(full * scale)}px`;
      const hit = unionBox(buttons, f);
      if (hit.r <= tapped.l || hit.l >= tapped.r || hit.b <= tapped.t || hit.t >= tapped.b) return;
      const all = unionBox([...parts, ...buttons], f);
      const ways = [
        { x: 0, y: tapped.b - hit.t },
        { x: 0, y: tapped.t - hit.b },
        { x: tapped.r - hit.l, y: 0 },
        { x: tapped.l - hit.r, y: 0 },
      ].filter((d) => all.l + d.x >= 4 && all.r + d.x <= at.width - 4 && all.t + d.y >= 4 && all.b + d.y <= at.height - 4);
      if (ways.length) {
        const best = ways.reduce((a, d) => (Math.abs(d.x + d.y) < Math.abs(a.x + a.y) ? d : a));
        return move(best.x, best.y);
      }
      // Nothing clears it even at the smallest: as low as it goes.
      if (scale === 0.68) move(0, Math.max(0, at.height - 4 - all.b));
    }
  }

  private showFocus(): HTMLElement {
    const f = this.el!.querySelector<HTMLElement>('.bt3-focus')!;
    f.style.removeProperty('--dx');
    f.style.removeProperty('--dy');
    f.classList.add('on');
    return f;
  }

  private closeFocus() {
    this.focusUid = null;
    const f = this.el?.querySelector<HTMLElement>('.bt3-focus');
    if (!f) return;
    f.classList.remove('on');
    f.innerHTML = '';
  }

  /** A card from the hand or a pile, big (its face shows its rules). */
  private openCard(id: string) {
    this.focusUid = null;
    const f = this.showFocus();
    f.innerHTML = `<div class="bt3-fcard pop" style="width:${this.focusWidth()}px"><canvas></canvas></div>${CLOSE}`;
    void drawFace(f.querySelector('canvas')!, id).catch(() => undefined);
    f.onclick = (e) => {
      const t = e.target as HTMLElement;
      if (t === f || t.closest('[data-close]') || t.closest('.bt3-fcard')) this.closeFocus();
    };
  }

  /**
   * A yokai in play, big, over the dimmed mat: live HP, ki and filled Clear rows on it. On your
   * Active in your turn the attack rows light up as buttons and Retreat sits under the card; a row
   * that can't be used says why when tapped.
   */
  private openFocus(uid: number) {
    const b = this.battle!;
    const s = b.state;
    const side: Side | null = b.find(ME, uid) ? ME : b.find(NPC, uid) ? NPC : null;
    if (side === null) return this.closeFocus();
    const ip = b.find(side, uid)!;
    const f = this.showFocus();
    const same = this.focusUid === uid && !!f.querySelector('.bt3-fcard canvas');
    this.focusUid = uid;
    const y = b.yokaiOf(ip);
    const mine = side === ME;
    const isActive = s.players[side].active === ip;
    const canAct = mine && this.myDecision && s.phase === 'play';
    const live = canAct && isActive;
    const attacks = b.attacksOf(ip);
    const rowsAt = rowsOf(b, ip);
    /** The Clear card each row after the printed ones is on: which one, and which of its attacks. */
    const clearRows = ip.clears.flatMap((id, k) => (b.def(id) as ClearDef).attacks.map((_, i) => ({ k, i, d: b.def(id) as ClearDef })));
    const rows: string[] = [];
    // On your Active the rows are buttons, stacked from the last row up: a row with text grows to
    // show all of it, pushing the rows above it up (faceRows order: Clear II, Clear I, ability, attacks).
    const stack: { at: number; html: string }[] = [];
    const abilities = b.abilitiesOf(ip);
    // An ability on the Bench needs the room too: two lines of text, or a second ability, don't fit its row.
    const stacked = live || (canAct && abilities.length > 0);
    attacks.forEach((printed, i) => {
      const clear = clearRows[i - y.attacks.length];
      // A Clear card's ability is written under its attack, unless it has a button of its own.
      const atk = clear?.d.ability && !(stacked && abilities.some((a) => a.card === clear.d.id)) ? underAttack(attacks.slice(i - clear.i, i - clear.i + clear.d.attacks.length), clear.d.ability)[clear.i] : printed;
      // Printed rows are on the face already; they become buttons on your Active.
      if (!stacked && !clear) return;
      const at = clear ? rowsAt.clear(clear.k, clear.i) : rowsAt.attack(i);
      const problem = live ? b.attackProblem(i) : null;
      const cls = !live ? 'show' : problem ? 'off' : 'go';
      const why = problem ? ` data-why="${esc(problem)}"` : '';
      const btn = (style: string) => `<button class="bt3-frow ${cls}${atk.text ? ' has-text' : ''}" style="${style}" data-attack="${i}"${why}${live ? '' : ' disabled'}>${rowInner(atk, live ? b.previewDamage(side, printed) : null)}</button>`;
      if (stacked) stack.push({ at, html: btn('') });
      else rows.push(btn(rowPos(rowsAt.n, at, 0)));
    });
    if (canAct) for (const { ability, card } of abilities) {
      // The Clear row it came on (-1: it's the yokai's own).
      const abilityRow = ip.clears.indexOf(card);
      const check = b.abilityCheck(ip, card);
      const why = 'problem' in check ? ` data-why="${esc(check.problem)}"` : '';
      const html = `<button class="bt3-frow ${why ? 'off' : 'go'} ability has-text" data-ability="${esc(card)}"${why}><span class="line"><b>${esc(ability.name)}</b></span><small>${esc(ability.text)}</small></button>`;
      // A Clear card's ability sits just above its attack; on the Bench it covers the attack's row.
      const at = abilityRow >= 0 ? rowsAt.clear(abilityRow) : rowsAt.ability;
      if (stacked) stack.push({ at: abilityRow >= 0 ? at - 0.5 : at, html });
      else rows.push(html.replace('data-ability', `style="${rowPos(rowsAt.n, at, ROW_GAP)}" data-ability`));
    }
    if (stack.length) rows.push(rowStack(rowsAt.n, stack));
    // Retreat is an action on the card too: a button just under the footer line where Retreat is printed, clear of the attacks.
    if (live) {
      const p = b.retreatProblem();
      const n = b.retreatCost();
      const foot = statFootBox();
      // Its right end lines up with the action rows, which stick out past the card.
      const pos = `left:${(foot.left + foot.width * 0.42) * 100}%;top:calc(${foot.top * 100}% + ${BUTTON_GAP}cqw);width:${(foot.width * 0.58 + 0.05) * 100}%;height:${foot.height * 1.8 * 100}%`;
      rows.push(
        `<button class="bt3-frow retreat ${p ? 'off' : 'go'}" style="${pos}" data-retreat${p ? ` data-why="${esc(p)}"` : ''}><b>${tx('battle.retreat')}</b><span class="cost">${n ? Array.from({ length: n }, () => kiIcon(ANY)).join('') : tx('battle.free')}</span></button>`,
      );
    }
    const acts: string[] = [];
    if (canAct && y.decoy) acts.push(`<button class="bt3-fbtn" data-decoy="1">${tx('battle.discardDecoy')}</button>`);
    // Its Gear, conditions and the rest as chips: tap one to read what it does.
    const facts = factsOf(b, ip);
    if (!same) this.factOpen = null;
    if (this.factOpen !== null && !facts[this.factOpen]) this.factOpen = null;
    if (facts.length) {
      // One thing only: its text shows without a tap.
      const at = this.factOpen ?? (facts.length === 1 ? 0 : null);
      const open = at === null ? null : facts[at];
      acts.push(`<div class="bt3-chips">${facts.map((x, i) => `<button class="bt3-chip${i === at ? ' on' : ''}" data-fact="${i}">${x.icon}<b>${esc(x.name)}</b></button>`).join('')}</div>`);
      if (open) acts.push(`<div class="bt3-fgear">${open.icon}<span><b>${esc(open.name)}</b> ${esc(open.text).replace(/\n/g, '<br>')}</span></div>`);
    }
    const tag = tx(mine ? (isActive ? 'battle.yourActive' : 'battle.yourBench') : isActive ? 'battle.npcActive' : 'battle.npcBench');
    const layer = `<div class="bt3-hud">${this.hudHtml(ip, false)}</div>${rows.join('')}`;
    if (same) {
      const pill = f.querySelector('.bt3-ftag')!;
      pill.textContent = tag;
      pill.classList.remove('why');
      f.querySelector('.bt3-flayer')!.innerHTML = layer;
      f.querySelector('.bt3-facts-row')!.innerHTML = acts.join('');
    } else {
      f.innerHTML = `
        <div class="bt3-ftag">${esc(tag)}</div>
        <div class="bt3-fcard pop" style="width:${this.focusWidth()}px"><canvas></canvas><div class="bt3-flayer">${layer}</div></div>
        <div class="bt3-facts-row">${acts.join('')}</div>
        ${CLOSE}`;
      void drawFace(f.querySelector('canvas')!, ip.card).catch(() => undefined);
      this.focusAt = performance.now();
    }
    this.placeFocus(f, uid);
    f.onclick = (e) => this.focusClick(e, uid);
  }

  private focusClick(e: MouseEvent, uid: number) {
    if (performance.now() - this.focusAt < DOUBLE_TAP_MS) return;
    const f = e.currentTarget as HTMLElement;
    const t = e.target as HTMLElement;
    if (t === f || t.closest('[data-close]')) return this.closeFocus();
    const btn = t.closest<HTMLButtonElement>('button');
    if (!btn || btn.disabled) return;
    if (btn.dataset.fact !== undefined) {
      const i = Number(btn.dataset.fact);
      this.factOpen = this.factOpen === i ? null : i;
      return this.openFocus(uid);
    }
    if (btn.dataset.why) {
      // The reason takes the place of "Your Active", so it needs no room of its own.
      const tag = f.querySelector<HTMLElement>('.bt3-ftag')!;
      tag.textContent = says(btn.dataset.why);
      tag.classList.add('why');
      return;
    }
    const b = this.battle!;
    if (btn.dataset.ability) {
      this.closeFocus();
      const ip = b.find(ME, uid);
      const card = btn.dataset.ability;
      const check = ip && b.abilityCheck(ip, card);
      if (check && 'pick' in check && check.pick) {
        this.mode = { k: 'target', index: 0, uids: check.pick.uids, side: check.pick.side, ability: uid, card };
        this.say(tx('battle.tapTarget'));
        return this.sync(null);
      }
      void this.perform({ t: 'useAbility', target: uid, card }, ME);
    } else if (btn.dataset.decoy) {
      this.closeFocus();
      void this.perform({ t: 'discardDecoy', target: uid }, ME);
    } else if (btn.dataset.retreat !== undefined) {
      this.closeFocus();
      this.mode = { k: 'retreat' };
      this.say(tx('battle.tapSwap'));
      this.sync(null);
    } else if (btn.dataset.attack !== undefined) {
      const index = Number(btn.dataset.attack);
      const atk = b.attacksOf(b.state.players[ME].active!)[index];
      this.closeFocus();
      const go = () => (this.battle!.copyable(atk)?.length ? this.showCopy(index, atk) : this.attackWith(index, atk));
      // Attacking ends the turn, so it gets the End turn check too. The tutorial's steps choose the order themselves.
      const step = this.tutStep();
      const left = skipEndWarning() || (step && !step.free) ? [] : this.stillToDo(atk);
      if (!left.length) return go();
      this.confirmEnd(tx('battle.attackQ'), left, go);
    }
  }

  /** Copying: pick one of the attacks it can use. */
  private showCopy(index: number, copier: AttackDef) {
    const b = this.battle!;
    const all = b.copyable(copier)!;
    const of = (uid: number) => b.find(NPC, uid) ?? b.find(ME, uid)!;
    const list = all
      .map((c) => `<button class="bt3-atk pick" data-copy="${c.uid},${c.index}"><small>${esc(b.yokaiOf(of(c.uid)).name)}</small>${this.attackHtml(c.attack)}</button>`)
      .join('');
    const hint = copying(copier)!.copy.free ? '' : `<p class="bt3-facts">${tx('battle.copyHint')}</p>`;
    void this.overlay(tx('battle.copyWhich'), `${hint}<div class="bt3-copy">${list}</div>`, 'copy', '', (t) => {
      const c = t.closest<HTMLElement>('[data-copy]');
      if (!c) return false;
      const [cu, ci] = c.dataset.copy!.split(',').map(Number);
      this.closeOverlay?.();
      this.attackWith(index, b.attacksOf(of(cu))[ci], { uid: cu, index: ci });
      return true;
    });
  }

  private attackWith(index: number, atk: AttackDef, copy?: { uid: number; index: number }) {
    const pick = this.battle!.attackTargets(atk);
    if (pick && pick.uids.length) {
      this.mode = { k: 'target', index, copy, uids: pick.uids, side: pick.side };
      this.say(tx('battle.tapTarget'));
      return this.sync(null);
    }
    void this.perform({ t: 'attack', index, copy }, ME);
  }

  // ------------------------------------------------------------------ overlays: piles, reveals

  /** A card that puts `n` others from the hand back: tap them, then OK. */
  private pickTrim(hand: number, n: number) {
    const ids = this.battle!.state.players[ME].hand;
    const others = ids.map((_, i) => i).filter((i) => i !== hand);
    this.pickCards({ title: tx('battle.pickCards', { n }), ids: others.map((i) => ids[i]), min: n, max: n, cancel: true }, (picks) => {
      if (this.myDecision) void this.perform({ t: 'playTrainer', hand, cards: picks.map((i) => others[i]) }, ME);
    });
  }

  /** Cards to tap, then OK: `done` gets the places in `ids`, in the order tapped. `ordered`: each shows its number. */
  private pickCards(o: { title: string; ids: string[]; min: number; max: number; cancel?: boolean; ordered?: boolean }, done: (picks: number[]) => void) {
    let picked: number[] = [];
    const ok = () => picked.length >= o.min && picked.length <= o.max;
    const cancel = o.cancel ? `<button class="bt3-ok quiet" data-close>${esc(tx('battle.cancel'))}</button>` : '';
    const body = `${this.cardGrid(o.ids)}<div class="bt3-ask-btns">${cancel}<button class="bt3-ok" data-go ${ok() ? '' : 'disabled'}>OK</button></div>`;
    void this.overlay(o.title, body, 'trim', '', (t) => {
      const card = t.closest<HTMLElement>('.bt3-card');
      if (card) {
        const all = [...card.parentElement!.children] as HTMLElement[];
        const i = all.indexOf(card);
        if (picked.includes(i)) picked = picked.filter((x) => x !== i);
        else if (picked.length < o.max) picked.push(i);
        all.forEach((el, k) => {
          el.classList.toggle('picked', picked.includes(k));
          if (o.ordered) el.dataset.order = picked.includes(k) ? String(picked.indexOf(k) + 1) : '';
        });
        this.el!.querySelector<HTMLButtonElement>('.bt3-ov.trim [data-go]')!.disabled = !ok();
        return true;
      }
      if (!t.closest('[data-go]') || !ok()) return false;
      this.closeOverlay?.();
      done(picked);
      return true;
    });
  }

  /** Cards in a grid; `counts`: a "×N" badge on cards there are several of. */
  private cardGrid(ids: string[], counts?: Map<string, number>): string {
    return `<div class="bt3-cards">${ids
      .map((id) => {
        const n = counts?.get(id) ?? 1;
        return `<button class="bt3-card" data-card="${esc(id)}"><canvas></canvas>${n > 1 ? `<i class="bt3-times">×${n}</i>` : ''}<span>${esc(this.battle!.def(id).name)}</span></button>`;
      })
      .join('')}</div>`;
  }

  /**
   * A modal over the dimmed battle: a solid panel, resolves when closed. Hovering a card in it
   * shows that card big; tapping one opens it. `click`: handles other taps (true = handled).
   */
  private overlay(title: string, body: string, cls = '', button = '', click?: (t: HTMLElement) => boolean): Promise<void> {
    this.closeOverlay?.();
    const ov = document.createElement('div');
    ov.className = `bt3-ov ${cls}`;
    ov.innerHTML = `<div class="bt3-ov-in"><header><h2>${esc(title)}</h2>${CLOSE}</header><div class="bt3-ov-body">${body}</div>${button ? `<button class="bt3-ok" data-close>${esc(button)}</button>` : ''}</div>`;
    this.el!.append(ov);
    requestAnimationFrame(() => {
      ov.classList.add('on');
      ov.querySelectorAll<HTMLElement>('.bt3-card').forEach((c) => void drawFace(c.querySelector('canvas')!, c.dataset.card!).catch(() => undefined));
    });
    ov.addEventListener('pointerover', (e) => {
      const card = (e.target as HTMLElement).closest<HTMLElement>('.bt3-card');
      if (e.pointerType === 'mouse' && cls !== 'trim') this.zoom(card?.dataset.card ?? null, e.clientX);
    });
    ov.addEventListener('pointerleave', () => this.zoom(null));
    return new Promise((resolve) => {
      const close = () => {
        if (this.closeOverlay === close) this.closeOverlay = null;
        this.zoom(null);
        ov.remove();
        resolve();
      };
      this.closeOverlay = close;
      ov.addEventListener('click', (e) => {
        const t = e.target as HTMLElement;
        if (t === ov || t.closest('[data-close]')) return close();
        if (click?.(t)) return;
        const card = t.closest<HTMLElement>('.bt3-card');
        if (card) {
          this.zoom(null);
          this.openCard(card.dataset.card!);
        }
      });
    });
  }

  /**
   * Choosing a yokai on the mat (a new Active, a retreat, a target): resting the mouse on one for a
   * moment shows it big, Clear rows and all, so you can read what it does before you pick it.
   */
  private hoverPicks(el: HTMLElement) {
    let timer = 0;
    let over: number | null = null;
    const stop = () => {
      clearTimeout(timer);
      if (over !== null) this.zoom(null);
      over = null;
    };
    el.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || !this.battle || e.buttons) return stop();
      const slot = document.elementsFromPoint(e.clientX, e.clientY).find((x) => x.classList.contains('bt3-slot') && x.classList.contains('pick')) as HTMLElement | undefined;
      const ip = slot ? this.inPlayAt(slot.dataset.zone ?? '') : null;
      if (!ip) return stop();
      if (over === ip.uid) return;
      stop();
      over = ip.uid;
      const x = e.clientX;
      timer = window.setTimeout(() => {
        if (over === ip.uid) this.zoom(ip.card, x, ip);
      }, 500);
    });
    el.addEventListener('pointerleave', stop);
    el.addEventListener('pointerdown', stop);
  }

  /** The yokai in a mat slot, either side. */
  private inPlayAt(zone: string): InPlay | null {
    for (const side of [ME, NPC]) {
      const p = this.battle!.state.players[side];
      if (zone === activeZone(side)) return p.active;
      for (let i = 0; i < battleRules.benchSize; i++) if (zone === benchZone(side, i)) return this.benchAt(side, i);
    }
    return null;
  }

  /** Hovering a card in a modal: that card, big, on the half of the screen away from the pointer. */
  private zoom(id: string | null, x = 0, ip?: InPlay) {
    const z = this.el?.querySelector<HTMLElement>('.bt3-zoom');
    if (!z) return;
    if (!id) {
      z.classList.remove('on');
      z.dataset.card = '';
      return;
    }
    z.classList.toggle('left', x > window.innerWidth / 2);
    const key = ip ? `${id}#${ip.uid}` : id;
    if (z.dataset.card === key) return;
    z.dataset.card = key;
    z.innerHTML = `<canvas></canvas>${ip ? this.clearRowsHtml(ip) : ''}`;
    z.classList.add('on');
    void drawFace(z.querySelector('canvas')!, id).catch(() => undefined);
  }

  /** Every card in a discard pile, once each with how many there are. */
  private openPile(side: Side) {
    const p = this.battle!.state.players[side];
    const counts = new Map<string, number>();
    for (const id of [...p.discard].reverse()) counts.set(id, (counts.get(id) ?? 0) + 1);
    const title = side === ME ? tx('battle.yourDiscard') : tx('battle.npcDiscard');
    void this.overlay(title, counts.size ? this.cardGrid([...counts.keys()], counts) : `<p class="bt3-none">${tx('battle.noDiscard')}</p>`, 'pile');
  }

  /** Tapping a deck: how many cards are left, beside it for a moment. */
  private deckCount(side: Side) {
    const n = this.battle!.state.players[side].deck.length;
    const slot = this.zoneEl(`${SIDE[side]}-deck`);
    slot.querySelector('.bt3-count')?.remove();
    const el = document.createElement('div');
    el.className = 'bt3-count';
    el.textContent = `${n} card${n === 1 ? '' : 's'}`;
    slot.append(el);
    setTimeout(() => el.remove(), 1800);
  }

  // ------------------------------------------------------------------ the menu (a sheet)

  private showSheet(kind: NonNullable<BattleTableScreen['sheet']>): HTMLElement {
    this.sheet = kind;
    const sh = this.el!.querySelector<HTMLElement>('.bt3-sheet')!;
    sh.hidden = false;
    sh.className = `bt3-sheet ${kind.k}`;
    return sh;
  }

  private closeSheet() {
    this.sheet = null;
    const sh = this.el?.querySelector<HTMLElement>('.bt3-sheet');
    if (sh) sh.hidden = true;
  }

  private openMenu() {
    const b = this.battle;
    if (!b) return;
    // The same button closes it.
    if (this.sheet?.k === 'menu') {
      sound('cancel');
      return this.closeSheet();
    }
    const log = b.state.log
      .filter((l) => l.only === undefined || l.only === ME)
      .slice(-80)
      .map((l) => `<div class="${l.text.startsWith('—') ? 'turn' : ''}">${esc(says(l.text))}</div>`)
      .join('');
    const sh = this.showSheet({ k: 'menu' });
    sound('menu');
    sh.innerHTML = `
      <div class="bt3-sheet-in">
        <header><b>${tx('battle.title')}</b>${CLOSE}</header>
        <div class="bt3-extras">
          <button class="btn" data-rules>${tx('rulesPage.title')}</button>
          ${b.state.phase !== 'over' ? `<button class="btn" data-concede>${tx('battle.giveUp')}</button>` : ''}
        </div>
        <div class="bt3-menu-settings">
          <label class="bt3-endskip"><input type="checkbox" class="toggle" data-askend ${skipEndWarning() ? '' : 'checked'}> ${tx('battle.askEndTurn')}</label>
        </div>
        <div class="bt3-log">${log}</div>
        <p class="bt3-facts">${tx('battle.seed', { n: this.seed })}</p>
      </div>`;
    sh.querySelector('.bt3-menu-settings')!.prepend(...soundRows(), themeRow());
    sh.querySelector<HTMLInputElement>('[data-askend]')!.addEventListener('change', (e) => setSkipEndWarning(!(e.target as HTMLInputElement).checked));
    const logEl = sh.querySelector('.bt3-log');
    if (logEl) logEl.scrollTop = logEl.scrollHeight;
    sh.onclick = (e) => {
      const t = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
      if (!t) return;
      if (t.dataset.close !== undefined) {
        sound('cancel');
        return this.closeSheet();
      }
      if (t.dataset.rules !== undefined) {
        sound('menu');
        return openRules();
      }
      if (t.dataset.concede !== undefined) {
        void this.askGiveUp(tx('battle.confirmGiveUp')).then((yes) => {
          if (!yes || !this.alive || this.battle !== b) return;
          this.closeSheet();
          void this.perform({ t: 'concede', player: ME }, ME);
        });
        return;
      }
    };
  }

  // ------------------------------------------------------------------ big moments: VS, points, the end

  /** The start: You VS NPC across the screen. */
  private async vsIntro() {
    const el = document.createElement('div');
    el.className = 'bt3-vsin';
    el.innerHTML = `<div class="band opp"><b>NPC</b></div><div class="vs">VS</div><div class="band me"><b>${tx('battle.you')}</b></div>`;
    this.el!.append(el);
    sound('versus');
    await wait(1700);
    el.classList.add('out');
    await wait(350);
    el.remove();
  }

  /** "+1 point!": the scorer's band across the screen, the new coins popping in. */
  private async pointSplash(side: Side, points: number, gained: number) {
    const el = document.createElement('div');
    el.className = `bt3-point ${side === ME ? 'me' : 'opp'}`;
    // New coins land one after another: an Ancient Yokai gives 3.
    const first = points - gained;
    const pips = Array.from({ length: battleRules.pointsToWin }, (_, i) => `<i class="${i < points ? 'on' : ''} ${i >= first && i < points ? 'new' : ''}" style="--n:${Math.max(0, i - first)}">${i < points ? i + 1 : ''}</i>`).join('');
    el.innerHTML = `<div class="rings"></div><div class="band"><small>${tx('battle.plusPoints', { n: gained })}</small><b>${side === ME ? tx('battle.you') : 'NPC'}</b><div class="pips">${pips}</div></div>`;
    this.el!.append(el);
    sound(side === ME ? 'point' : 'npcPoint');
    await wait(this.auto ? 900 : 1700);
    el.classList.add('out');
    await wait(300);
    el.remove();
  }

  /** Victory or Defeat: a big banner, then the card of the game and how the battle went. */
  /**
   * The end: a flash, then the card of the game (the one that did the most damage) flies in under a
   * big Victory or Defeat; tapping goes on to the panel with the numbers.
   */
  private showResult() {
    const b = this.battle!;
    const s = b.state;
    if (this.el!.querySelector('.bt3-over, .bt3-win')) return;
    this.closeFocus();
    this.closeSheet();
    // Its rewards are counted from here: it can't be gone back to.
    clearBattle(this.ctx.backend);
    const won = s.winner === ME;
    // Missions and XP (economy.json): battles played, won and drawn. Playing the tutorial again doesn't
    // count: it can't be lost, so it would be endless free levels.
    const { backend } = this.ctx;
    const before = playerLevel(backend.state.stats);
    if (!this.tutorialMode || !backend.state.stats.tutorialDone) {
      void backend.addStat('battlesPlayed');
      if (won) void backend.addStat('battlesWon');
      else if (s.winner === null) void backend.addStat('battlesDrawn');
      // Each element the deck made ki from, for its mission and emblem (emblems.ts).
      if (won && !this.tutorialMode) for (const e of new Set(s.players[ME].kiTypes)) void backend.addStat(wonWithStat(e));
    }
    // A challenge beaten for the first time: counted once (its stat gives its XP), and its reward
    // claimed now (shown on the result panel). Beaten again: a flat bonus (economy.json
    // playerLevels.xp "challengesReplayed").
    const ch = this.challenge;
    const first = !!ch && won && !this.challengeState(ch).cleared;
    const counted = first ? backend.addStat(challengeMission(ch.id).stat) : null;
    if (ch && won && !first) void backend.addStat('challengesReplayed');
    // Its tasks done for the first time: each counted once, for XP (taskStats.ts).
    this.tasksWon = ch && won ? tasksMet(ch, this.myDeck, s.players[NPC].points).filter((task) => !backend.state.stats[taskStat(ch.id, task.id)]) : [];
    const taskCounts = this.tasksWon.map((task) => backend.addStat(taskStat(ch!.id, task.id)));
    const firstClaim = counted ? counted.then(() => this.claim(challengeMission(ch!.id).ach)) : Promise.resolve(false);
    this.challengeWin = ch && won ? { first, claim: firstClaim } : null;
    // Their rewards once counted, one claim at a time (after the first win's).
    this.taskClaims = Promise.all([firstClaim, ...taskCounts]).then(async () => {
      const got: ChallengeTask[] = [];
      for (const task of this.tasksWon) {
        if (!(await this.claim(taskMission(ch!.id, task.id)))) break;
        got.push(task);
      }
      return got;
    });
    // A random battle: its streak, the win and each point scored, then the rewards those reach.
    this.levelWin = null;
    const level = this.level;
    if (level) {
      endStreakBattle(level, s.winner === null ? null : won);
      const stat = levelStats(level);
      const counts = Array.from({ length: s.players[ME].points }, () => backend.addStat(stat.points));
      // The first win has its own reward (claimed below); later ones pay as they're counted.
      const win = won ? backend.addStat(stat.wins) : Promise.resolve(null);
      // A streak reaching 3, 5 or 10 (and every 10 after): a reward the first time, Zeni after (economy.json "rbs-…").
      const streaks = won ? streakStatsAt(level, streakOf(level).now).map((n) => backend.addStat(n)) : [];
      this.levelWin = Promise.all([...counts, ...streaks])
        .then(async (paidStreaks) => [await win, ...paidStreaks.slice(counts.length)])
        .then(async (paid) => [...paid.filter((r): r is Reward => !!r), ...(await this.claimLevel(level))]);
    }
    const after = playerLevel(backend.state.stats);
    this.xpGot = { n: after.xp - before.xp, level: after.level, up: after.level > before.level };
    if (this.tut !== null && (won || STEPS[this.tut].free)) markTutorialDone(this.ctx.backend);
    this.el!.querySelector('.bt3-coach')?.setAttribute('hidden', '');
    let best: string | null = null;
    for (const [id, dmg] of this.mvp) if (!best || dmg > (this.mvp.get(best) ?? 0)) best = id;
    best ??= s.players[ME].active?.card ?? null;
    const intro = document.createElement('div');
    intro.className = `bt3-win ${won ? 'won' : 'lost'}`;
    intro.innerHTML = `
      <div class="bt3-win-lines"></div>
      <div class="bt3-win-sparks">${Array.from({ length: 22 }, (_, i) => `<i style="--i:${i};left:${4 + Math.random() * 92}%;top:${4 + Math.random() * 88}%"></i>`).join('')}</div>
      <h2 class="bt3-win-title">${won ? tx('battle.victory') : s.winner === null ? tx('battle.drawn') : tx('battle.defeat')}</h2>
      ${best ? '<canvas class="bt3-win-card"></canvas>' : ''}
      <p class="bt3-win-tap">${tx('battle.tapContinue')}</p>`;
    this.el!.append(intro);
    if (s.winner !== null) sound(won ? 'win' : 'lose');
    this.opponentResult(intro, won, s.winner === null);
    if (best) requestAnimationFrame(() => void drawFace(intro.querySelector('canvas')!, best).catch(() => undefined));
    let done = false;
    const next = () => {
      if (done) return;
      done = true;
      intro.classList.add('out');
      setTimeout(() => intro.remove(), 400);
      this.showStats(best);
    };
    // Taps count once the card has landed.
    setTimeout(() => intro.addEventListener('click', next), 900);
    if (this.auto) setTimeout(next, 3000);
  }

  /** The numbers after a battle, with Battle again / Change deck / Home. */
  private showStats(best: string | null) {
    const b = this.battle!;
    const s = b.state;
    const won = s.winner === ME;
    const pips = (n: number) => Array.from({ length: battleRules.pointsToWin }, (_, i) => `<i class="${i < n ? 'on' : ''}">${i < n ? i + 1 : ''}</i>`).join('');
    const myTurns = Math.ceil((s.turn - (s.first === ME ? 0 : 1)) / 2);
    const el = document.createElement('div');
    el.className = `bt3-over ${won ? 'won' : 'lost'}`;
    el.innerHTML = `
      <div class="bt3-over-sparks">${Array.from({ length: 18 }, (_, i) => `<i style="--i:${i};left:${5 + Math.random() * 90}%;top:${6 + Math.random() * 84}%"></i>`).join('')}</div>
      <h2 class="bt3-over-title">${won ? tx('battle.victory') : s.winner === null ? tx('battle.drawn') : tx('battle.defeat')}</h2>
      <div class="bt3-over-panel">
        <div class="bt3-over-reward" hidden></div>
        <div class="bt3-over-best">
          <div class="bt3-laurel">${tx('battle.cardOfGame')}</div>
          ${best ? '<canvas></canvas>' : `<div class="bt3-over-none">${tx('battle.none')}</div>`}
        </div>
        <div class="bt3-over-stats">
          <span>${tx('battle.xp')}</span><b>${esc(tx(this.xpGot.up ? 'battle.xpUp' : 'battle.xpGot', { n: this.xpGot.n, lv: tEngine('player.lv', { n: this.xpGot.level }) }))}</b>
          <span>${tx('battle.turnOrder')}</span><b>${s.first === ME ? tx('battle.wentFirst') : tx('battle.wentSecond')}</b>
          <span>${tx('battle.turnsPlayed')}</span><b>${Math.max(0, myTurns)}</b>
          <span>${tx('battle.yourPoints')}</span><b class="bt3-pips">${pips(s.players[ME].points)}</b>
          <span>${tx('battle.npcPoints')}</span><b class="bt3-pips">${pips(s.players[NPC].points)}</b>
          <span>${tx('battle.damageDone')}</span><b>${this.damageDone}</b>
          ${this.level ? `<span>${tx('randomLevels.streakLabel')}</span><b>${esc(tx('randomLevels.streakCount', { ...streakOf(this.level) }))}</b>` : ''}
        </div>
        <div class="bt3-over-btns">
          <button class="bt3-ok" data-again>${tx('battle.again')}</button>
          <button class="btn" data-leave>${this.tutorialMode || this.challenge || this.level ? tx('battle.back') : tx('battle.changeDeck')}</button>
          <button class="btn" data-home>${tx('battle.home')}</button>
          <a class="bt3-over-feedback new-tab" title="${esc(tEngine('settings.newTab'))}" href="${esc(feedbackLink(`battle ${this.seed}`) ?? '')}" target="_blank" rel="noopener">${esc(tEngine('settings.sendFeedback'))} ${ICONS.newTab}</a>
        </div>
      </div>`;
    this.el!.append(el);
    if (best) requestAnimationFrame(() => void drawFace(el.querySelector('canvas')!, best).catch(() => undefined));
    // A challenge won: cleared, and the first time its reward (packs open from here).
    const win = this.challengeWin;
    const ch = this.challenge;
    if (win && ch) {
      const box = el.querySelector<HTMLElement>('.bt3-over-reward')!;
      void Promise.all([win.claim, this.taskClaims]).then(([got, paid]) => {
        const tasks = this.tasksWon.map((task) => `<span class="bt3-task-won">✓ ${esc(tx('challenge.tasks.won', { task: taskText(task), reward: giftRewardText(TASK_REWARD) }))}</span>`).join('');
        const unpaid = paid.length < this.tasksWon.length && !(win.first && !got);
        const reward = ACHIEVEMENTS.find((a) => a.id === challengeMission(ch.id).ach)?.reward;
        const packs = got && reward && (reward.packs || Object.keys(reward.packsOf ?? {}).length);
        box.innerHTML = `<b>${esc(tx('challenge.clearedName', { name: challengeName(ch) }))}</b>
          ${win.first && got && reward ? `<span>${esc(tx('challenge.got', { reward: challengeRewardText(ch) }))}</span>` : ''}
          ${win.first && !got ? `<span>${esc(tx('challenge.claimLater'))}</span>` : ''}
          ${tasks}
          ${unpaid ? `<span>${esc(tx('challenge.claimLater'))}</span>` : ''}
          ${packs ? `<button class="bt3-ok" data-open>${tx('challenge.openPack')}</button>` : ''}`;
        box.hidden = false;
      });
    }
    void this.levelWin?.then((got) => {
      if (!got.length) return;
      const box = el.querySelector<HTMLElement>('.bt3-over-reward')!;
      // Added up, one line for each kind of thing.
      const lines = giftRewardParts(addRewards(got)).map(esc).join('<br>');
      box.innerHTML = `<span>${tx('challenge.got', { reward: lines })}</span>`;
      box.hidden = false;
    });
    el.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
      if (!t) return;
      if (t.dataset.open !== undefined) {
        openPendingGift(this.ctx.backend.state);
        return;
      }
      if (t.dataset.again !== undefined) {
        this.endBattleView();
        void this.start();
      } else if (t.dataset.leave !== undefined) {
        if (this.tutorialMode) this.showModes();
        else if (this.challenge) this.backToChallenge(this.challenge);
        else if (this.level) this.showLevels();
        else this.showPicker();
      } else if (t.dataset.home !== undefined) navigate('/');
    });
  }
}

/** How much smaller than its printed row an action button is (a fraction of the row's height). */
const ROW_GAP = 0.12;
/** Room between the buttons on your Active, so a tap can't land on the wrong one (cqw: % of the card's width). */
const BUTTON_GAP = 3.6;
/** Room (px) between a yokai's spot on the mat and the buttons of its big card. */
const TAP_ROOM = 10;
/** Taps this soon after a big card opens are the rest of a double tap. */
const DOUBLE_TAP_MS = 350;

/** The box around some elements, inside `root`. Layout only, so a running pop animation doesn't count. */
function unionBox(els: HTMLElement[], root: HTMLElement) {
  const u = { l: Infinity, t: Infinity, r: -Infinity, b: -Infinity };
  for (const el of els) {
    let x = 0;
    let y = 0;
    for (let p: HTMLElement | null = el; p && p !== root; p = p.offsetParent as HTMLElement | null) {
      x += p.offsetLeft;
      y += p.offsetTop;
    }
    u.l = Math.min(u.l, x);
    u.t = Math.min(u.t, y);
    u.r = Math.max(u.r, x + el.offsetWidth);
    u.b = Math.max(u.b, y + el.offsetHeight);
  }
  return u;
}

/**
 * Action rows as one column whose bottom is the lowest row's bottom: each row is at least its
 * printed height and grows to fit its text, so the column grows upward. Sizes in cqw (the card's width).
 */
function rowStack(rows: number, items: { at: number; html: string }[]): string {
  items.sort((x, y) => x.at - y.at);
  const last = statRowBox(rows, items[items.length - 1].at);
  const tall = (h: number) => `${((h * 88) / 63) * 100}cqw`;
  // A little wider than the card: the buttons stand out and the text has room.
  const out = 0.05;
  const style = `left:${(last.left - out) * 100}%;width:${(last.width + out * 2) * 100}%;bottom:${(1 - last.top - last.height) * 100}%;gap:${BUTTON_GAP}cqw;--row-h:${tall(last.height * (1 - ROW_GAP))}`;
  return `<div class="bt3-frows" style="${style}">${items.map((x) => x.html).join('')}</div>`;
}

/** A row's place on the card, as CSS; `gap` (a fraction of the row's height) leaves room between rows. */
function rowPos(rows: number, i: number, gap = 0): string {
  const r = statRowBox(rows, i);
  const g = r.height * gap;
  return `left:${r.left * 100}%;top:${(r.top + g / 2) * 100}%;width:${r.width * 100}%;height:${(r.height - g) * 100}%`;
}

/** "Don't show again" on the End turn warning, kept on the device. */
const skipEndWarning = () => {
  try {
    return localStorage.getItem(storageKey('battleSkipEndWarning')) === '1';
  } catch {
    return false;
  }
};
const setSkipEndWarning = (skip: boolean) => {
  try {
    if (skip) localStorage.setItem(storageKey('battleSkipEndWarning'), '1');
    else localStorage.removeItem(storageKey('battleSkipEndWarning'));
  } catch {
    /* storage unavailable */
  }
};

/**
 * A yokai's HP now, drawn on its 3D card over the printed HP: the same box as the page's `.bt3-hp`,
 * which hides while cards attack. Keep the two looking alike.
 */
function hpSticker(left: number, max: number): Sticker {
  const hp = Math.max(0, left);
  return {
    id: `hp:${hp}/${max}`,
    box: { left: 0.571, top: 0.026, width: 0.374, height: 0.134 },
    draw: () => {
      const W = 374;
      const c = document.createElement('canvas');
      c.width = W;
      c.height = 188;
      const g = c.getContext('2d')!;
      const x = 34;
      const h = 132;
      g.fillStyle = 'rgb(20, 16, 36)';
      g.beginPath();
      g.roundRect(x, 0, W - x, h, 30);
      g.fill();
      g.font = '900 150px "M PLUS Rounded 1c", system-ui, sans-serif';
      g.textAlign = 'right';
      g.textBaseline = 'alphabetic';
      g.fillStyle = '#fff';
      g.fillText(String(hp), W - 12, h - 12, W - x - 20);
      const y = h + 6;
      const bar = 36;
      g.beginPath();
      g.roundRect(2, y, W - 4, bar, 16);
      g.fillStyle = 'rgb(20, 16, 24)';
      g.fill();
      g.lineWidth = 4;
      g.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      g.stroke();
      g.clip();
      const fill = g.createLinearGradient(0, 0, W, 0);
      const [a, b] = hp <= max / 4 ? ['#f04a3a', '#ff8a5a'] : hp <= max / 2 ? ['#f0a020', '#ffd060'] : ['#3fd48a', '#8cf0b0'];
      fill.addColorStop(0, a);
      fill.addColorStop(1, b);
      g.fillStyle = fill;
      g.fillRect(0, y, (W * hp) / max, bar);
      return c;
    },
  };
}

const other = (s: Side): Side => (s === 0 ? 1 : 0);

function dieMax(die: Die): number {
  return DIE_RANGE[die][1];
}

/** A challenge's first-win reward in words: the mission's reward, and the XP its stat gives. */
function challengeRewardText(c: Challenge): string {
  const reward = ACHIEVEMENTS.find((a) => a.id === challengeMission(c.id).ach)?.reward;
  const xp = challengeXp(c.id);
  return [reward && giftRewardText(reward), xp && tx('challenge.xp', { n: xp })].filter(Boolean).join(' · ');
}

/** A challenge task in words. */
function taskText(task: ChallengeTask): string {
  switch (task.id) {
    case 'weak':
      return tx('challenge.tasks.weak', { elements: task.elements.map((e) => getElement(e)?.name ?? e).join(tx('challenge.tasks.or')) });
    case 'noRealm':
      return tx('challenge.tasks.noRealm');
    case 'setCards':
      return tx('challenge.tasks.setCards', { n: task.n, set: game.setNames[task.setId] ?? task.setId });
    case 'clean':
      return tx('challenge.tasks.clean');
  }
}


/** A character's challenge's title (opponents.ts): their name, and the set for any but Jōmon's ("Mari · Yayoi"). */
function opponentTitle(c: Challenge): string | null {
  const o = opponentChallenge(c.id);
  if (!o) return null;
  return o.unlockSet === CHALLENGE_SETS[0] ? o.opponent.name : `${o.opponent.name} · ${game.setNames[o.unlockSet] ?? o.unlockSet}`;
}

/** A set's picture on the challenge sets list: its festival (Jōmon's shrine), or the game's icon. */
function challengeSetArt(setId: string): string {
  if (setId === CHALLENGE_SETS[0]) return 'assets/icons/festivals/icon_shrine_01jomon.png';
  return agesJson.find((a) => a.id === setId)?.festival ?? 'assets/brand/icon-512.png';
}
