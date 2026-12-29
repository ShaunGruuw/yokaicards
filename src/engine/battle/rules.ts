/**
 * The battle rules (docs/yokai/current code/yokai-battles.md), as a state machine: `battle.act(action)` checks the action
 * is allowed (throws BattleError if not), applies it and writes what happened to `state.log`.
 * No DOM: the screen, the NPC and the tests all drive the same object.
 */
import { DIE_RANGE, fillBox, flipRoll, handOf, keptSwaps, randInt, rollFaces, rollText, shuffle } from './dice';
import { en } from './words';

/** "empty", for a list with nothing in it. */
const empty = () => en`empty`;
import {
  ANY,
  BattleError,
  type Action,
  type Ability,
  type AttackDef,
  type BattleCardDef,
  type BattleRules,
  type BattleState,
  type CardFilter,
  type Choice,
  type ClearDef,
  type HeldAbility,
  type Condition,
  type Count,
  type Die,
  type Effect,
  type EffectContext,
  type Fortune,
  type Group,
  type InPlay,
  type Job,
  type Lasting,
  type LastDie, type LogEntry,
  type Pick,
  type PlayerState,
  type Roll,
  type Side,
  type Test,
  type TrainerDef,
  type When,
  type YokaiDef,
  type YokaiFilter,
} from './types';

export interface PlayerSetup {
  name: string;
  /** Card ids, rules.deckSize of them. */
  deck: string[];
  /** 1–3 element ids. */
  kiTypes: string[];
}

/**
 * The kinds of effect a card's list can give while it's always on, those inside an if, per or aura
 * too. Remembered for each list (a card's never changes): looking ahead asks this all the time.
 */
const given = new WeakMap<Effect[], Set<Effect['k']>>();
function canGive(effects: Effect[], want: Effect['k']): boolean {
  let kinds = given.get(effects);
  if (!kinds) {
    const all = (list: Effect[]): Effect['k'][] => list.flatMap((e) => [e.k, ...(e.k === 'if' || e.k === 'per' || e.k === 'aura' ? all(e.then) : []), ...(e.k === 'if' && e.else ? all(e.else) : [])]);
    given.set(effects, (kinds = new Set(all(effects))));
  }
  return kinds.has(want);
}

/** A yokai in play, or a decoy played as one. */
export type InPlayDef = YokaiDef & { decoy: boolean };

/** The names of the omikuji fortunes (Fortune). */
const FORTUNES = [en`Misfortune`, en`Blessing`, en`Great Blessing`] as const;

/** Poison damage at each checkup, unless a card says otherwise. */
const POISON = 10;
/** Only one of these at a time: a new one takes the old one's place. */
const ROTATION: readonly Condition[] = ['asleep', 'paralyzed', 'confused', 'frozen'];
/** It can't attack or retreat. */
export const STUCK: readonly Condition[] = ['asleep', 'paralyzed', 'frozen'];
/** Does this lasting effect only keep conditions off? */
const onlyImmune = (l: Lasting) => l.effects.length > 0 && l.effects.every((e) => e.k === 'immune');
/** Our conditions' numbers (types.ts, Condition). */
const BLEED = 20;
const VENOM_STEP = 10;
const FEAR = 20;
const SLOW = 1;
const AFFLICTION = 10;
const FROSTBURN = { per: 40, n: 10 };
const SHAKE_OFF: Roll = { die: 'd6', min: 4, max: 6 };
const other = (p: Side): Side => (p === 0 ? 1 : 0);
/** The elements printed on a card: none, one, or two on a dual card. */
const elementsOn = (d: BattleCardDef): string[] => (d.kind === 'yokai' || d.kind === 'clear' ? [d.element, d.element2].filter((x) => x !== null && x !== undefined) : []);

type EffectsJob = Extract<Job, { t: 'effects' }>;

/** An always-on effect on a yokai, and the card it's written on. */
interface Source {
  e: Effect;
  card: string;
}

/** A copy of the state partway through an action (see Battle.frames). */
export interface BattleFrame {
  state: BattleState;
  /** Log length at that point: the entries (dice too) that came before it. */
  log: number;
  /** hit: an attack has landed; checkup: poison or burn did damage; ko: knocked-out yokai have left play. */
  beat: 'hit' | 'checkup' | 'ko';
}

/** A ki that has come off a yokai. */
type LooseKi = { k: string; temp: boolean };

export class Battle {
  readonly state: BattleState;
  /**
   * Set to [] before act() and it fills with a copy of the state at each beat the action passes
   * through, so a screen can show an attack, a checkup and knock-outs one after another before the
   * next turn starts. Left unset, nothing is recorded.
   */
  frames?: BattleFrame[];

  constructor(
    readonly rules: BattleRules,
    setup: {
      seed: number;
      players: [PlayerSetup, PlayerSetup];
      /**
       * A scripted battle (a tutorial): decks aren't shuffled at the start, so each player draws
       * their deck in order (deck[0] first), and `first` goes first without a roll.
       */
      stacked?: { first: Side };
    },
  ) {
    for (const p of setup.players) this.checkDeck(p);
    const s: BattleState = {
      rng: setup.seed | 0,
      turn: 0,
      current: 0,
      first: 0,
      phase: 'setup',
      players: [this.newPlayer(setup.players[0]), this.newPlayer(setup.players[1])],
      realm: null,
      promote: null,
      choose: null,
      todo: [],
      done: { cards: [], ki: [], yokai: 0 },
      again: null,
      winner: null,
      log: [],
      nextUid: 1,
    };
    this.state = s;
    for (const side of [0, 1] as Side[]) {
      const p = s.players[side];
      p.nextKi = this.randomKi(p);
      if (setup.stacked) {
        // Drawing takes from the end of the array.
        p.deck.reverse();
        this.draw(side, rules.openingHand, false);
        continue;
      }
      shuffle(s, p.deck);
      // The opening hand always has a yokai: take a random one, then draw the rest.
      const yokai = p.deck.map((id, i) => [id, i] as const).filter(([id]) => this.def(id).kind === 'yokai');
      const [, at] = yokai[randInt(s, yokai.length)];
      p.hand.push(p.deck.splice(at, 1)[0]);
      shuffle(s, p.deck);
      this.draw(side, rules.openingHand - 1, false);
    }
    if (setup.stacked) {
      s.first = setup.stacked.first;
      this.firstIs();
    } else this.rollFirst();
  }

  /** A battle carried on from a saved state. The state is plain data: JSON keeps all of it. */
  static restore(rules: BattleRules, state: BattleState): Battle {
    const b = Object.create(Battle.prototype) as Battle;
    Object.assign(b, { rules, state });
    return b;
  }

  /** A read-only view of a recorded state (a frame), for drawing it. */
  at(state: BattleState): Battle {
    const b = Object.create(Battle.prototype) as Battle;
    Object.assign(b, { rules: this.rules, state });
    return b;
  }

  private beat(beat: BattleFrame['beat']) {
    this.frames?.push({ state: structuredClone(this.state), log: this.state.log.length, beat });
  }

  /** A copy to try things on (the NPC uses it to check an action is allowed). */
  clone(): Battle {
    const b = Object.create(Battle.prototype) as Battle;
    Object.assign(b, { rules: this.rules, state: structuredClone(this.state) });
    return b;
  }

  // ------------------------------------------------------------------ lookups

  def(id: string) {
    const d = this.rules.cards[id];
    if (!d) throw new BattleError(en`Unknown card ${id}`);
    return d;
  }

  /** What the newest Clear card that says so makes its weakness or retreat cost: one that says nothing leaves it as it was. */
  private changedBy<K extends 'weakness' | 'retreat'>(ip: InPlay, what: K): ClearDef[K] | undefined {
    for (let i = ip.clears.length - 1; i >= 0; i--) {
      const value = (this.def(ip.clears[i]) as ClearDef)[what];
      if (value !== undefined) return value;
    }
    return undefined;
  }

  /** The yokai a card in play is: its own definition, or a decoy's. */
  yokaiOf(ip: InPlay): InPlayDef {
    const d = this.def(ip.card);
    if (d.kind === 'yokai') {
      const clear = ip.clears.length ? (this.def(ip.clears.at(-1)!) as ClearDef) : null;
      const weakness = this.changedBy(ip, 'weakness');
      const retreat = this.changedBy(ip, 'retreat');
      return {
        ...d,
        // A dual Clear card adds its second element; any other newest Clear card leaves the yokai its own.
        ...(clear?.element2 === undefined ? {} : { element2: clear.element2 }),
        ...(weakness === undefined ? {} : { weakness }),
        ...(retreat === undefined ? {} : { retreat }),
        ...(clear?.weaknessBonus === undefined ? {} : { weaknessBonus: clear.weaknessBonus }),
        decoy: false,
      };
    }
    const decoy = d.kind !== 'clear' ? d.effects.find((e) => e.k === 'decoy') : undefined;
    if (!decoy || decoy.k !== 'decoy') throw new BattleError(en`${d.name} isn't a yokai`);
    // A decoy with a Clear card on it has come to life: the Clear card's element, weakness and retreat.
    const clear = ip.clears.length ? (this.def(ip.clears[0]) as ClearDef) : null;
    return { kind: 'yokai', id: d.id, name: d.name, element: clear?.element ?? null, ...(clear?.element2 === undefined ? {} : { element2: clear.element2 }), hp: decoy.hp, weakness: this.changedBy(ip, 'weakness') ?? null, ...(clear?.weaknessBonus === undefined ? {} : { weaknessBonus: clear.weaknessBonus }), retreat: clear ? this.changedBy(ip, 'retreat') ?? 1 : 0, points: 1, attacks: [], clearSlots: decoy.slots ?? 0, ...(decoy.ownClears ? { ownClears: true } : {}), decoy: !clear };
  }

  /** The Clear stage it has reached: 0, 1 or 2. Not always how many Clear cards it has (effect skipClear). */
  stageOf(ip: InPlay): number {
    return Math.max(0, ...ip.clears.map((id) => (this.def(id) as ClearDef).stage));
  }

  maxHp(ip: InPlay): number {
    return this.clearedHp(ip) + this.total(ip, 'hpUp');
  }

  /**
   * Its own HP with its Clear cards. One that states the HP sets it, whatever is under it; any other adds to it,
   * and so does a Clear II with no Clear I under it (effect skipClear): only its own bonus until the Clear I is on.
   */
  private clearedHp(ip: InPlay): number {
    return ip.clears.reduce((hp, id) => {
      const d = this.def(id) as ClearDef;
      return d.hp === undefined || this.hasGap(ip) ? hp + d.hpBonus : d.hp;
    }, this.yokaiOf(ip).hp);
  }

  /** Has it a Clear II with no Clear I under it (effect skipClear)? Its Clear I can still go on. */
  private hasGap(ip: InPlay): boolean {
    return ip.clears.length === 1 && (this.def(ip.clears[0]) as ClearDef).stage === 2;
  }

  /** Attack rows: the printed ones, then each Clear card's. Their costs are what they cost it now. */
  attacksOf(ip: InPlay): AttackDef[] {
    const more = this.total(ip, 'attackCost') + this.slow(ip);
    return this.rowsOf(ip).map((a) => {
      const alt = a.effects.find((e) => e.k === 'altCost');
      return costing(alt?.k === 'altCost' && this.test(this.sideOf(ip), alt.test, ip.uid) ? { ...a, cost: alt.cost } : a, more);
    });
  }

  /** Whose yokai it is. */
  private sideOf(ip: InPlay): Side {
    return this.find(0, ip.uid) ? 0 : 1;
  }

  /** The attacks a copying attack of the current Active's can use (see effect copyAttack; never one that copies), or null if it doesn't copy. */
  copyable(atk: AttackDef): { uid: number; index: number; attack: AttackDef }[] | null {
    const copy = copying(atk)?.copy;
    const side = this.state.current;
    const a = this.state.players[side].active;
    if (!copy || !a) return null;
    return this.group(side, copy.from ?? { side: 'theirs' }, a.uid).flatMap((ip) => this.attacksOf(ip).map((attack, index) => ({ uid: ip.uid, index, attack })).filter((x) => !copies(x.attack)));
  }

  /** Attacks on yokai cards in the other player's hand or deck (for a random-copy effect), except the ones that copy. */
  randomAttacks(side: Side): AttackDef[] {
    const p = this.state.players[other(side)];
    return [...p.hand, ...p.deck].flatMap((id) => {
      const d = this.def(id);
      return d.kind === 'yokai' || d.kind === 'clear' ? d.attacks.filter((a) => !copies(a)) : [];
    });
  }

  private rowsOf(ip: InPlay): AttackDef[] {
    return [...this.yokaiOf(ip).attacks, ...ip.clears.flatMap((id) => (this.def(id) as ClearDef).attacks)];
  }

  /** The newest ability of a yokai in play. It can have more than one: see abilitiesOf. */
  abilityOf(ip: InPlay): Ability | undefined {
    return this.abilitiesOf(ip)[0]?.ability;
  }

  /** The abilities of a yokai in play, newest first: its Clear cards' and its own, as each Clear card leaves them (AbilityChange). */
  abilitiesOf(ip: InPlay): HeldAbility[] {
    const own = this.ownAbilities(ip);
    if (!own.length) return own;
    // An ability that switches others off. This can't ask alwaysOn, which asks for abilities itself,
    // so one that does this isn't switched off by another, and its group can't go by ability or element.
    for (const side of [0, 1] as Side[]) {
      const { active } = this.state.players[side];
      for (const x of this.inPlay(side)) {
        for (const { ability: a } of this.ownAbilities(x)) {
          if (x === active ? a.benchOnly : a.activeOnly) continue;
          if (a.effects.some((e) => e.k === 'aura' && e.then.some((y) => y.k === 'noAbility') && this.group(side, e.on, x.uid).some((y) => y.uid === ip.uid))) return [];
        }
      }
    }
    return own;
  }

  /** The ability it has from this card, or its newest. */
  private held(ip: InPlay, card?: string): HeldAbility | undefined {
    const all = this.abilitiesOf(ip);
    return card === undefined ? all[0] : all.find((a) => a.card === card);
  }

  /** The abilities written on it, newest first, unless an attack took them away. Other yokai aren't asked. */
  private ownAbilities(ip: InPlay): HeldAbility[] {
    if (ip.lasting?.some((l) => this.holds(l) && l.effects.some((e) => e.k === 'noAbility'))) return [];
    const d = this.def(ip.card);
    let held: HeldAbility[] = d.kind === 'yokai' && d.ability ? [{ ability: d.ability, card: d.id }] : [];
    for (const id of ip.clears) {
      const { ability, abilityChange = ability ? 'replaces' : 'unchanged' } = this.def(id) as ClearDef;
      if (abilityChange === 'unchanged') continue;
      held = [...(ability ? [{ ability, card: id }] : []), ...(abilityChange === 'adds' ? held : [])];
    }
    return held;
  }

  /** Its elements: its own (two on a dual card), and any its abilities add. */
  elementsOf(ip: InPlay): string[] {
    const { element, element2 } = this.yokaiOf(ip);
    const added = this.abilitiesOf(ip).flatMap((a) => a.ability.effects.flatMap((e) => (e.k === 'alsoElement' ? e.elements : [])));
    return [...new Set([element, element2, ...added].filter((x) => x !== null && x !== undefined))];
  }

  /** Is it a yokai of this element? */
  is(ip: InPlay, element: string): boolean {
    return this.yokaiOf(ip).element === element || this.elementsOf(ip).includes(element);
  }

  /** What its ki are worth when it pays with them or a card counts them: some provide 2. `ki`: these instead of the ones on it. */
  kiOf(ip: InPlay, ki: string[] = ip.ki): string[] {
    const twice = new Set(this.alwaysOn(ip, 'doubleKi').map(({ e }) => (e.k === 'doubleKi' ? e.element : '')));
    return twice.size ? ki.flatMap((k) => (twice.has(k) ? [k, k] : [k])) : ki;
  }

  /** Points for knocking it out: the most that it or a Clear card on it is worth. */
  worth(ip: InPlay): number {
    return Math.max(this.yokaiOf(ip).points, ...ip.clears.map((id) => (this.def(id) as ClearDef).points));
  }

  // ------------------------------------------------------------------ which yokai, how many, if

  /** Does it have one of these names? Its own, or that of a Clear card on it. */
  called(ip: InPlay, names: string[]): boolean {
    return [ip.card, ...ip.clears].some((id) => names.includes(this.def(id).name));
  }

  matches(ip: InPlay, f: YokaiFilter): boolean {
    const y = this.yokaiOf(ip);
    const n = this.stageOf(ip);
    const has = (want: boolean | string | undefined, list: string[]) => want === undefined || (typeof want === 'string' ? list.includes(want) : want === list.length > 0);
    return (
      (f.element === undefined || this.is(ip, f.element)) &&
      (!f.elements || f.elements.some((x) => this.is(ip, x))) &&
      (!f.names || this.called(ip, f.names)) &&
      (f.tag === undefined || !!y.tags?.includes(f.tag) || ip.clears.some((id) => (this.def(id) as ClearDef).tags?.includes(f.tag!))) &&
      (!f.clears || (n >= f.clears[0] && n <= f.clears[1])) &&
      (f.clear === undefined || f.clear.some((id) => ip.clears.includes(id))) &&
      (f.worth === undefined || this.worth(ip) >= f.worth) &&
      (f.maxWorth === undefined || this.worth(ip) <= f.maxWorth) &&
      (f.hurt === undefined || f.hurt === ip.damage > 0) &&
      (f.hpUpTo === undefined || this.hpLeft(ip) <= f.hpUpTo) &&
      (f.half === undefined || f.half === this.hpLeft(ip) * 2 <= this.maxHp(ip)) &&
      (f.maxHp === undefined || this.maxHp(ip) <= f.maxHp) &&
      (f.room === undefined || f.room === (n < this.rowsFor(y) || this.hasGap(ip))) &&
      has(f.ki, ip.ki) &&
      (!f.kiFrom || this.kiOf(ip).filter((k) => !f.kiFrom!.element || k === f.kiFrom!.element).length >= f.kiFrom.n) &&
      has(f.gear, ip.gear) &&
      (f.ability === undefined || f.ability === !!this.abilityOf(ip)) &&
      (f.otherAbility === undefined || this.abilitiesOf(ip).some((a) => a.ability.id !== f.otherAbility)) &&
      (f.attack === undefined || this.rowsOf(ip).some((a) => a.id === f.attack)) &&
      (f.clearedNow === undefined || f.clearedNow === (ip.clearedTurn === this.state.turn)) &&
      (f.movedIn === undefined || f.movedIn === (ip.movedTurn === this.state.turn)) &&
      (f.struck === undefined || f.struck === (ip.struckTurn === this.state.turn - 1)) &&
      (f.firstAttack === undefined || f.firstAttack === (ip.attacks ?? 0) <= 1) &&
      has(f.condition, ip.conditions) &&
      (f.immune === undefined || f.immune === (this.immunities(ip) === 'all' || this.immunities(ip).length > 0))
    );
  }

  /** HP it has left. */
  hpLeft(ip: InPlay): number {
    return Math.max(0, this.maxHp(ip) - ip.damage);
  }

  /**
   * The yokai a card means: `side` is the player whose card it is, `self` the attacker or the yokai
   * it's written on, `target` the one picked.
   */
  group(side: Side, g: Group, self?: number, target?: number): InPlay[] {
    const of: Side[] = g.side === 'both' ? [side, other(side)] : [g.side === 'mine' ? side : other(side)];
    const list = of.flatMap((x) => {
      const p = this.state.players[x];
      return g.spot === 'bench' ? p.bench : g.spot === 'active' ? (p.active ? [p.active] : []) : this.inPlay(x);
    });
    return list.filter((ip) => (g.spot !== 'self' || ip.uid === self) && (g.spot !== 'target' || ip.uid === target) && (!g.other || ip.uid !== self) && this.matches(ip, g));
  }

  /** The retreat cost a yokai or Clear card has in the deck: a Clear card without its own has the one under it. Others: none. */
  private printedRetreat(d: BattleCardDef): number {
    if (d.kind === 'yokai') return d.retreat;
    if (d.kind !== 'clear') return -1;
    const under = d.after?.[0] ?? d.fits.yokai?.[0];
    return d.retreat ?? (under ? this.printedRetreat(this.def(under)) : -1);
  }

  private cardMatches(id: string, f: CardFilter = {}): boolean {
    const d = this.def(id);
    return (
      (!f.kinds || f.kinds.includes(d.kind)) &&
      (f.element === undefined || elementsOn(d).includes(f.element)) &&
      (!f.names || f.names.includes(d.name)) &&
      (f.tag === undefined || ('tags' in d && !!d.tags?.includes(f.tag))) &&
      (f.stage === undefined || (d.kind === 'clear' && d.stage === f.stage)) &&
      (!f.fits || (d.kind === 'clear' && !!d.fits.yokai?.some((y) => f.fits!.names.includes(this.def(y).name)))) &&
      (f.attack === undefined || ('attacks' in d && d.attacks.some((a) => a.id === f.attack))) &&
      (f.retreat === undefined || this.printedRetreat(d) >= f.retreat) &&
      (f.hp === undefined || (d.kind === 'yokai' && d.hp <= f.hp)) &&
      (f.worth === undefined || ('points' in d && d.points >= f.worth)) &&
      (!f.ids || f.ids.includes(id)) &&
      (!f.except || !this.cardMatches(id, f.except))
    );
  }

  count(side: Side, c: Count, self?: number, target?: number): number {
    const s = this.state;
    const of = (who: 'mine' | 'theirs') => s.players[who === 'mine' ? side : other(side)];
    const each = (g: Group, n: (ip: InPlay) => number) => this.group(side, g, self, target).reduce((sum, ip) => sum + n(ip), 0);
    switch (c.of) {
      case 'yokai':
        return this.group(side, c.group, self, target).length;
      case 'ki':
        if (c.kinds) return new Set(this.group(side, c.group, self, target).flatMap((ip) => ip.ki)).size;
        return each(c.group, (ip) => (c.pieces ? ip.ki : this.kiOf(ip)).filter((k) => !c.element || k === c.element).length);
      case 'gear':
        return each(c.group, (ip) => ip.gear.length);
      case 'elements':
        return new Set(this.group(side, c.group, self, target).flatMap((ip) => this.elementsOf(ip))).size;
      case 'sharedKi': {
        const [a, b] = [this.anyone(self), s.players[other(side)].active].map((ip) => (ip ? this.kiOf(ip) : []));
        return Math.max(0, ...a.map((k) => Math.min(a.filter((x) => x === k).length, b.filter((x) => x === k).length)));
      }
      case 'damage':
        return each(c.group, (ip) => ip.damage);
      case 'hp':
        return each(c.group, (ip) => this.hpLeft(ip));
      case 'retreat':
        return each(c.group, (ip) => this.retreatOf(ip));
      case 'conditions':
        return each(c.group, (ip) => ip.conditions.length);
      case 'cards':
        return (c.top ? of(c.side)[c.zone].slice(-c.top) : of(c.side)[c.zone]).filter((id) => this.cardMatches(id, c.is)).length;
      case 'points':
        return c.last ? (of(c.side).gained.turn === s.turn - 1 ? of(c.side).gained.n : 0) : of(c.side).points;
      case 'toWin':
        return Math.max(0, this.rules.pointsToWin - of(c.side).points);
      case 'myTurn':
        return s.current !== side ? 0 : side === s.first ? Math.ceil(s.turn / 2) : Math.floor(s.turn / 2);
      case 'lost':
        return of('mine').lost.filter((x) => (!c.last || (x.byAttack && x.turn === s.turn - 1)) && (!c.element || x.elements.includes(c.element))).length;
      case 'used':
        return of('mine').used.filter((x) => x.attack === c.attack && (!c.last || x.turn === s.turn - 2)).length;
      case 'supplies':
        return of('mine').supplyUsed ? 1 : 0;
      case 'misfortunes':
        return of('mine').misfortunes?.turn === s.turn ? of('mine').misfortunes!.n : 0;
      case 'realm':
        return s.realm ? 1 : 0;
      case 'done':
        return c.what === 'cards' ? s.done.cards.filter((id) => this.cardMatches(id, c.is)).length : c.what === 'ki' ? s.done.ki.length : s.done.yokai;
      case 'sum':
        return c.counts.reduce((n, x) => n + this.count(side, x, self, target), 0);
    }
  }

  test(side: Side, t: Test, self?: number, target?: number): boolean {
    const n = this.count(side, t.count, self, target) - (t.than ? this.count(side, t.than, self, target) : 0);
    return t.only ? t.only.includes(n) : n >= (t.min ?? 1) && n <= (t.max ?? Infinity);
  }

  // ------------------------------------------------------------------ always-on effects and triggers

  /** What its own ability and Gear do for it, auras it gives out included. Cards that can't give a `want` are left out. */
  private ownEffects(ip: InPlay, active: boolean, want: Effect['k']): Source[] {
    const out: Source[] = [];
    if (this.ownAbilities(ip).some((a) => canGive(a.ability.effects, want))) {
      for (const { ability: a, card } of this.abilitiesOf(ip)) if (canGive(a.effects, want) && !(active ? a.benchOnly : a.activeOnly)) for (const e of a.effects) out.push({ e, card });
    }
    for (const id of ip.gear) {
      const d = this.def(id) as TrainerDef;
      if (canGive(d.effects, want) && this.gearFits(d, ip) && (d.needs?.clears === undefined || d.needs.clears === this.stageOf(ip))) for (const e of d.effects) out.push({ e, card: d.id });
    }
    for (const l of ip.lasting ?? []) if (this.holds(l)) for (const e of l.effects) out.push({ e, card: l.card });
    return out;
  }

  /** Does this lasting effect count this turn? */
  private holds(l: Lasting): boolean {
    return this.state.turn >= l.from && (l.until === null || this.state.turn <= l.until);
  }

  /** Could anything in play (or on this yokai) give a `want`? A quick look at what's written, before alwaysOn works it out. */
  private anyGives(ip: InPlay, want: Effect['k']): boolean {
    const on = (x: InPlay) => {
      const d = this.def(x.card);
      if (d.kind === 'yokai' && d.ability && canGive(d.ability.effects, want)) return true;
      for (const id of x.clears) {
        const { ability } = this.def(id) as ClearDef;
        if (ability && canGive(ability.effects, want)) return true;
      }
      for (const id of x.gear) if (canGive((this.def(id) as TrainerDef).effects, want)) return true;
      return !!x.lasting?.some((l) => canGive(l.effects, want));
    };
    const { players, realm } = this.state;
    return on(ip) || players.some((p) => (p.active && on(p.active)) || p.bench.some(on) || p.lasting.some((l) => canGive(l.effects, want))) || (!!realm && canGive((this.def(realm.card) as TrainerDef).effects, want));
  }

  /**
   * Every always-on effect on this yokai now: its own ability and Gear, the auras that reach it
   * from either side, and the ones that only last a while. The one place to ask: total, has and fire
   * all read it. It gives only those of kind `want`: an "if this, it has that" is worked out only when
   * "that" is asked for, so an effect can go by the HP left while HP itself is being added up.
   */
  private alwaysOn(ip: InPlay, want: Effect['k']): Source[] {
    if (!this.anyGives(ip, want)) return [];
    const out: Source[] = [];
    let found = false;
    const gives = (e: Effect): boolean => e.k === want || ((e.k === 'if' || e.k === 'per' || e.k === 'aura') && [...e.then, ...((e.k === 'if' && e.else) || [])].some(gives));
    /** What an effect comes down to now, for the yokai it's written on (`self`). */
    const open = (e: Effect, side: Side, self: number): Effect[] => {
      if (!gives(e)) return [];
      if (e.k === 'if') return ((this.test(side, e.test, self) ? e.then : e.else) ?? []).flatMap((x) => open(x, side, self));
      if (e.k === 'per') return scaled(e.then, this.count(side, e.count, self)).flatMap((x) => open(x, side, self));
      return [e];
    };
    /** Cards whose `single` aura has reached it already. */
    const singles = new Set<string>();
    for (const side of [0, 1] as Side[]) {
      const active = this.state.players[side].active;
      for (const x of this.inPlay(side)) {
        for (const { e: written, card } of this.ownEffects(x, x === active, want)) {
          for (const e of open(written, side, x.uid)) {
            if (e.k !== 'aura') {
              if (x.uid === ip.uid) out.push({ e, card });
            } else if (!(e.single && singles.has(card)) && this.group(side, e.on, x.uid).some((y) => y.uid === ip.uid)) {
              if (e.single) singles.add(card);
              out.push(...e.then.flatMap((y) => open(y, side, x.uid)).map((y) => ({ e: y, card })));
            }
          }
        }
        found ||= x.uid === ip.uid;
      }
      for (const l of this.state.players[side].lasting) {
        if (this.holds(l) && l.effects.some(gives) && this.group(side, l.on).some((y) => y.uid === ip.uid)) out.push(...l.effects.flatMap((e) => open(e, side, ip.uid)).map((e) => ({ e, card: l.card })));
      }
    }
    const realm = this.state.realm;
    if (realm) {
      const d = this.def(realm.card) as TrainerDef;
      for (const written of d.effects) {
        for (const e of open(written, realm.owner, ip.uid)) {
          if (e.k === 'aura' && this.group(realm.owner, e.on, ip.uid).some((y) => y.uid === ip.uid)) out.push(...e.then.flatMap((y) => open(y, realm.owner, ip.uid)).map((y) => ({ e: y, card: d.id })));
          else if (e.k !== 'aura' && e.k !== 'when') out.push({ e, card: d.id });
        }
      }
    }
    // One that isn't in play (a screen asking about a yokai that just left): only its own.
    return found ? out : this.ownEffects(ip, false, want).flatMap(({ e, card }) => open(e, this.sideOf(ip), ip.uid).filter((x) => x.k !== 'aura').map((x) => ({ e: x, card })));
  }

  /** The total of an always-on effect on this yokai (0 = it hasn't got it). */
  private total(ip: InPlay, k: 'hpUp' | 'retreatCost' | 'attackCost' | 'poisonUp'): number {
    return this.alwaysOn(ip, k).reduce((n, { e }) => n + (e.k === k ? e.n : 0), 0);
  }

  /** How much less damage it takes from an attack by `by` (below 0: more). */
  private armor(ip: InPlay, by: InPlay | null): number {
    return this.alwaysOn(ip, 'armor').reduce((n, { e }) => n + (e.k === 'armor' && (!e.from || (by && this.matches(by, e.from))) ? e.n : 0), 0);
  }

  /** How much more damage this attack of its does to the opponent's Active, from always-on effects. */
  attackPower(ip: InPlay, atk: { id: string }, bench = false): number {
    const foe = this.state.players[other(this.sideOf(ip))].active;
    return this.alwaysOn(ip, 'power').reduce((n, { e }) => n + (e.k === 'power' && (!e.attack || e.attack === atk.id) && (!bench || e.all) && (!e.to || (!!foe && this.matches(foe, e.to))) ? e.n : 0), 0);
  }

  /** Does a Realm double the weakness bonus for attacks by this yokai? */
  doublesWeakness(ip: InPlay): boolean {
    return this.alwaysOn(ip, 'doubleWeakness').some(({ e }) => e.k === 'doubleWeakness' && (!e.from || this.matches(ip, e.from)));
  }

  /** Does something keep this much damage from an attack by `by` off it altogether? */
  private untouched(ip: InPlay, by: InPlay | null, n: number): boolean {
    if (by && this.sideOf(by) !== this.sideOf(ip) && this.benchSafe(ip)) return true;
    return this.alwaysOn(ip, 'noDamage').some(({ e }) => e.k === 'noDamage' && !e.bench && n <= (e.max ?? Infinity) && (!e.from || (!!by && this.matches(by, e.from))));
  }

  /** Is it on the Bench, where something keeps the opponent's attacks and abilities from hurting it? */
  private benchSafe(ip: InPlay): boolean {
    return !this.state.players.some((p) => p.active === ip) && this.alwaysOn(ip, 'noDamage').some(({ e }) => e.k === 'noDamage' && e.bench);
  }

  /** An ability's (or a card's) damage to a yokai: none to the opponent's when it's safe on the Bench. */
  private abilityDamage(side: Side, ip: InPlay, n: number) {
    const { name } = this.yokaiOf(ip);
    if (this.sideOf(ip) !== side && this.benchSafe(ip)) return this.log(en`${name} is safe on the Bench: it takes no damage.`);
    ip.damage += n;
    this.log(en`${name} takes ${n} damage.`);
  }

  /** What's left of an attack's damage to it, once its abilities and Gear have tried to stop it (effect ward). */
  private warded(ip: InPlay, dmg: number): number {
    for (const { e } of this.alwaysOn(ip, 'ward')) {
      if (e.k !== 'ward' || dmg <= 0 || (e.once && ip.warded)) continue;
      if (e.once) ip.warded = true;
      const { name } = this.yokaiOf(ip);
      if (e.roll && !this.roll(e.roll, e.n === undefined ? en`${name} avoids the damage` : en`${name} takes ${e.n} less damage`, this.sideOf(ip))) continue;
      dmg = e.n === undefined ? 0 : Math.max(0, dmg - e.n);
      if (!e.roll) this.log(en`${name} avoids the damage.`);
    }
    return dmg;
  }

  /** An attack just did `dmg` to it: does it hold on (effect endure)? */
  private endure(ip: InPlay, dmg: number) {
    const max = this.maxHp(ip);
    if (!dmg || ip.damage < max || ip.damage - dmg >= max) return;
    for (const { e } of this.alwaysOn(ip, 'endure')) {
      const { name } = this.yokaiOf(ip);
      if (e.k !== 'endure' || (e.roll && !this.roll(e.roll, en`${name} holds on`, this.sideOf(ip)))) continue;
      ip.damage = max - 10;
      return this.log(en`${name} holds on with 10 HP.`);
    }
  }

  /** How many Gear it can have. */
  private gearRoom(ip: InPlay): number {
    return Math.max(1, ...this.alwaysOn(ip, 'gearSlots').map(({ e }) => (e.k === 'gearSlots' ? e.n : 1)));
  }

  /** Dice this attack of its rolls on top of the ones printed. */
  moreDice(ip: InPlay, attack: string): number {
    return this.alwaysOn(ip, 'moreDice').reduce((n, { e }) => n + (e.k === 'moreDice' && e.attack === attack ? e.n : 0), 0);
  }

  /** Times this attack of its picks a yokai at random, on top of the ones printed. */
  moreHits(ip: InPlay, attack: string): number {
    return this.alwaysOn(ip, 'moreHits').reduce((n, { e }) => n + (e.k === 'moreHits' && e.attack === attack ? e.n : 0), 0);
  }

  private immuneTo(ip: InPlay, c: Condition): boolean {
    return this.alwaysOn(ip, 'immune').some(({ e }) => e.k === 'immune' && (!e.to || e.to.includes(c)));
  }

  /** The conditions that can't affect it ('all': none can), for the screen. */
  immunities(ip: InPlay): Condition[] | 'all' {
    const list = this.alwaysOn(ip, 'immune').flatMap(({ e }) => (e.k === 'immune' ? [e.to] : []));
    return list.some((to) => !to) ? 'all' : [...new Set(list.flat() as Condition[])];
  }

  /** Extra ki its attacks and its retreat cost while it's Slowed. */
  private slow(ip: InPlay): number {
    return ip.conditions.includes('slowed') ? SLOW : 0;
  }

  /** The damage a Frostburned yokai takes at a checkup: more the more HP it has left. */
  frostburn(ip: InPlay): number {
    return Math.max(FROSTBURN.n, Math.floor(this.hpLeft(ip) / FROSTBURN.per) * FROSTBURN.n);
  }

  /** Why no ki from the Ki Well can be attached to it now, or null if it can. */
  kiProblem(ip: InPlay): string | null {
    return this.has(ip, 'noKi') ? en`${this.yokaiOf(ip).name} can't take ki from the Ki Well now.` : null;
  }

  /** Would attaching the turn's ki to it give it a condition? */
  kiHurts(ip: InPlay): boolean {
    return this.alwaysOn(ip, 'when').some(({ e }) => e.k === 'when' && e.on === 'ki' && e.then.some((x) => x.k === 'condition' && x.to === 'self'));
  }

  /** The card that gives this yokai an always-on effect, if one does. */
  private has(ip: InPlay, k: 'veil' | 'noHeal' | 'lockSupply' | 'lockRealm' | 'lockGear' | 'noWeakness' | 'noKi' | 'freeRetreat' | 'noClear' | 'earlyClear'): string | undefined {
    return this.alwaysOn(ip, k)[0]?.card;
  }

  // ------------------------------------------------------------------ effects that last a while

  /** The player's next turn, as a turn number. */
  private nextTurnOf(side: Side): number {
    return this.state.turn + (this.state.current === side ? 2 : 1);
  }

  private giveLasting(e: Extract<Effect, { k: 'lasting' }>, ctx: EffectContext) {
    const { side } = ctx;
    const p = this.state.players[side];
    const until = e.for === 'active' ? null : e.for === 'turn' ? this.state.turn : this.nextTurnOf(e.for === 'myTurn' ? side : other(side));
    const l: Lasting = { effects: e.then, from: e.for === 'myTurn' ? until! : this.state.turn, until, card: ctx.from ?? this.anyone(ctx.self)!.card };
    if (e.live) {
      p.lasting.push({ ...l, on: e.on });
      const owner = e.on.side === 'mine' ? p : this.state.players[other(side)];
      const which = e.on.names?.join(' / ') ?? e.on.element ?? e.on.tag;
      const who = which ? en`${owner.name}'s ${which} yokai` : e.on.spot === 'active' ? en`${owner.name}'s Active yokai` : en`${owner.name}'s yokai`;
      return this.log(en`${who}: ${this.describe(l)}.`);
    }
    for (const ip of this.group(side, e.on, ctx.self)) {
      (ip.lasting ??= []).push(l);
      this.log(en`${this.yokaiOf(ip).name}: ${this.describe(l, ip)}.`);
    }
  }

  /** The effects that last a while on this yokai, those that start on a coming turn included. */
  private lastingOn(ip: InPlay): Lasting[] {
    const s = this.state;
    const live = ([0, 1] as Side[]).flatMap((x) => s.players[x].lasting.filter((l) => this.group(x, l.on).some((y) => y.uid === ip.uid)));
    return [...(ip.lasting ?? []), ...live].filter((l) => l.until === null || l.until >= s.turn);
  }

  /**
   * The conditions this yokai can't get (for the screen): `always`, from abilities and Gear, and
   * `forNow`, from effects that last a while, each in words that say until when (no `to`: every condition).
   */
  immunitySpans(ip: InPlay): { always: Condition[] | 'all'; forNow: { to?: Condition[]; text: string; left: number | null }[] } {
    const spans = this.lastingOn(ip).filter(onlyImmune);
    const passing = new Set(spans.flatMap((l) => l.effects));
    const list = this.alwaysOn(ip, 'immune').flatMap(({ e }) => (e.k === 'immune' && !passing.has(e) ? [e.to] : []));
    return {
      always: list.some((to) => !to) ? 'all' : [...new Set(list.flat() as Condition[])],
      forNow: spans.map((l) => {
        const to = l.effects.map((e) => (e.k === 'immune' ? e.to : undefined));
        return { to: to.some((x) => !x) ? undefined : (to.flat() as Condition[]), text: this.describe(l, ip), left: l.until === null ? null : this.turnsLeft(l.until) };
      }),
    };
  }

  /** The turns left of whoever's turn it ends on, that one and the current one included (what an icon's number shows). */
  turnsLeft(until: number): number {
    return Math.max(1, Math.ceil((until - this.state.turn + 1) / 2));
  }

  /** The turns until the last of lastingText's effects ends, or null if one has no set end. */
  lastingLeft(ip: InPlay): number | null {
    const ends = this.lastingOn(ip).filter((l) => !onlyImmune(l)).map((l) => l.until).concat(this.marksOn(this.find(0, ip.uid) ? 0 : 1, ip).map((m) => m.turn));
    return !ends.length || ends.includes(null) ? null : this.turnsLeft(Math.max(...(ends as number[])));
  }

  /** The turns until a condition ends by itself (or Drowsy turns to sleep), or null if only a roll or a card ends it. */
  conditionLeft(ip: InPlay, c: Condition): number | null {
    if (c === 'paralyzed') return 1;
    const until = c === 'slowed' ? ip.slowUntil : c === 'drowsy' ? ip.drowsyUntil : undefined;
    return until === undefined ? null : this.turnsLeft(until);
  }

  /** What's on this yokai or its spot for a while, in words (for the screen). Immunities are in immunitySpans. */
  lastingText(ip: InPlay): string[] {
    const side: Side = this.find(0, ip.uid) ? 0 : 1;
    const marks = this.marksOn(side, ip);
    return this.lastingOn(ip).filter((l) => !onlyImmune(l)).map((l) => this.describe(l, ip))
      .concat(marks.map((m) => this.describe({ effects: [{ k: 'when', on: 'turnEnd', then: m.effects }], from: m.turn, until: m.turn, card: m.card })));
  }

  private marksOn(side: Side, ip: InPlay) {
    const p = this.state.players[side];
    return p.marks.filter((m) => (m.spot === 'active' ? p.active === ip : m.spot === ip.uid));
  }

  private describe(l: Lasting, ip?: InPlay): string {
    const s = this.state;
    const signed = (n: number) => (n < 0 ? `-${-n}` : `+${n}`);
    const called = (id: string) => (ip && this.rowsOf(ip).find((a) => a.id === id)?.name) ?? id;
    const say = (e: Effect): string => {
      switch (e.k) {
        case 'power':
          if (e.to) return e.to.worth === 2 ? en`attacks do ${signed(e.n)} damage to a yokai worth 2 points or more` : en`attacks do ${signed(e.n)} damage to some yokai`;
          return e.attack ? en`${called(e.attack)} does ${signed(e.n)} damage` : en`attacks do ${signed(e.n)} damage`;
        case 'moreHits':
          return en`${called(e.attack)} hits ${e.n} more at random`;
        case 'armor':
          return en`takes ${signed(-e.n)} damage from attacks`;
        case 'attackCost':
          return en`attacks cost ${signed(e.n)} ki`;
        case 'retreatCost':
          return en`retreating costs ${signed(e.n)} ki`;
        case 'freeRetreat':
          return en`retreats for free`;
        case 'noClear':
          return en`can't take Clear cards from the hand`;
        case 'noHeal':
          return en`can't be healed`;
        case 'ward':
          return e.n === undefined ? en`may avoid an attack's damage` : en`may take ${e.n} less damage from an attack`;
        case 'endure':
          return e.roll ? en`may hold on with 10 HP` : en`holds on with 10 HP`;
        case 'noPoints':
          return e.roll ? en`may give no points when knocked out` : en`gives no points when knocked out`;
        case 'noAttack':
          return e.attack ? en`can't use ${called(e.attack)}` : en`can't attack`;
        case 'falter':
          return en`attacks fail on a ${e.roll.die} roll of ${rollText(e.roll).replace(e.roll.die + ' ', '')}`;
        case 'noAbility':
          return en`has no ability`;
        case 'noWeakness':
          return en`has no weakness`;
        case 'noDamage':
          return e.max ? en`attacks of ${e.max} damage or less do nothing to it` : e.from ? en`some yokai's attacks do no damage to it` : en`attacks do no damage to it`;
        case 'noKi':
          return en`can't take ki from the Ki Well`;
        case 'immune':
          return e.to ? en`can't be ${e.to.map(title).join(' or ')}` : en`can't be affected by conditions`;
        case 'when':
          return e.then.map((x) => {
            if (x.k === 'hitFoe') return e.on === 'damaged' ? en`hits back for ${x.n} damage` : en`${x.n} damage to the new Active if the other retreats`;
            if (x.k === 'selfDamage') return en`${x.n} damage when the turn ends`;
            if (x.k === 'faint') return en`knocked out when the turn ends`;
            if (x.k === 'condition') return en`will be ${title(x.c)} if ki is attached`;
            return '';
          }).filter(Boolean).join(', ');
      }
      return '';
    };
    const what = l.effects.map(say).filter(Boolean).join(', ') || this.def(l.card).name;
    if (l.until === null) return en`${what}, until it leaves the Active spot`;
    const left = l.until - s.turn;
    const whose = s.players[left % 2 ? other(s.current) : s.current].name;
    // Their turns still to come (a Status Die's ward lasts up to four of them).
    const more = Math.ceil(left / 2);
    if (more > 1) return left % 2 ? en`${what}, on ${whose}'s next ${more} turns` : en`${what}, this turn and ${whose}'s next ${more} turns`;
    return l.until === s.turn ? en`${what}, this turn` : en`${what}, on ${whose}'s next turn`;
  }

  /**
   * The jobs for what `on` sets off on this yokai. `foe`: the other yokai. `times`: amounts count
   * this often. `card`: only triggers written on this card. `element`: the ki that was attached.
   * `dealt`: the damage done to it ('damaged').
   */
  private fire(on: When, ip: InPlay, { foe, times = 1, card, element, dealt = 0 }: { foe?: InPlay | null; times?: number; card?: string; element?: string; dealt?: number } = {}): EffectsJob[] {
    const side: Side = this.find(0, ip.uid) ? 0 : 1;
    const active = this.state.players[side].active?.uid === ip.uid;
    const out: EffectsJob[] = [];
    let hit: { k: 'hitFoe'; n: number } | null = null;
    for (const src of this.alwaysOn(ip, 'when')) {
      if (src.e.k !== 'when' || src.e.on !== on || (src.e.active && !active) || (card && src.card !== card) || (src.e.element && src.e.element !== element) || (src.e.min && dealt < src.e.min)) continue;
      const effects: Effect[] = [];
      for (const e of times === 1 ? src.e.then : scaled(src.e.then, times)) {
        if (e.k !== 'hitFoe') effects.push(e);
        // Damage from several cards lands as one hit.
        else if (hit) hit.n += e.n;
        else effects.push((hit = { ...e }));
      }
      out.push({ t: 'effects', effects, ctx: { side, as: 'trigger', self: ip.uid, on, foe: foe?.uid, from: src.card } });
    }
    return out;
  }

  /** The triggers that ki from the Ki Well sets off, once it's on this yokai. */
  private kiTriggers(ip: InPlay, element: string): EffectsJob[] {
    const foes = other(this.sideOf(ip));
    return [...this.fire('ki', ip, { foe: this.state.players[foes].active, element }), ...this.inPlay(foes).flatMap((x) => this.fire('foeKi', x, { foe: ip, element }))];
  }

  /** Can this Gear go on this yokai (ignoring Gear already on it)? */
  private gearFits(d: TrainerDef, ip: InPlay): boolean {
    const y = this.yokaiOf(ip);
    const { element, names, tag, retreat = 0 } = d.needs ?? {};
    return y.retreat >= retreat && this.matches(ip, { element, names, tag });
  }

  /** Has it used this ability this turn? With only one, any it used counts, so a Clear card that replaces it gives no second go. */
  private abilitySpent(ip: InPlay, card: string): boolean {
    const me = this.state.players[this.state.current];
    return me.abilityUsed.includes(ip.uid) && (this.abilitiesOf(ip).length < 2 || !!me.abilityUsedFrom?.includes(`${ip.uid}:${card}`));
  }

  /** Why the current player can't use this yokai's ability now (the one written on `card`, or the newest), or the yokai it must pick one of (null: none). */
  abilityCheck(ip: InPlay, card?: string): { problem: string } | { pick: { side: Side; uids: number[] } | null } {
    const s = this.state;
    const side = s.current;
    const me = s.players[side];
    const opp = s.players[other(side)];
    const held = this.held(ip, card);
    const a = held?.ability;
    if (s.phase !== 'play') return { problem: en`Not now.` };
    if (!held || !a) return { problem: en`No ability.` };
    if (a.passive) return { problem: en`This ability is always on.` };
    if (!a.often && this.abilitySpent(ip, held.card)) return { problem: en`Already used this turn.` };
    if (a.activeOnly && me.active !== ip) return { problem: en`Only in the Active spot.` };
    if (a.benchOnly && me.active === ip) return { problem: en`Only on the Bench.` };
    for (const e of a.effects) {
      if (e.k === 'needs' && !this.test(side, e.test, ip.uid)) return { problem: en`It can't be used now: see its text.` };
      if (e.k === 'healGroup' && !this.group(side, e.on, ip.uid).some((x) => x.damage > 0)) return { problem: en`No yokai is hurt.` };
      if (e.k === 'gatherKi' && !this.group(side, e.on, ip.uid).some((x) => x !== (e.to === 'self' ? ip : me.active) && x.ki.some((k) => !e.element || k === e.element))) return { problem: en`No ki to move.` };
      if (e.k === 'pileKi' && !me.kiPile.some((k) => !e.element || k === e.element)) return { problem: e.element ? en`No ${e.element} ki in your discard pile.` : en`No ki in your discard pile.` };
      if (e.k === 'discardKi' && e.on.spot === 'self' && ip.ki.filter((k) => !e.element || k === e.element).length < e.n) return { problem: en`Not enough ki.` };
      if (e.k === 'stripGear' && !this.group(side, e.on, ip.uid).some((x) => x.gear.length)) return { problem: en`There's no Gear to discard.` };
      if (e.k === 'moveDamage' && !this.group(side, e.on, ip.uid).some((x) => x !== ip && x.damage > 0)) return { problem: en`No yokai is hurt.` };
      if (e.k === 'switchOpponent' && e.bare && opp.active?.clears.length) return { problem: en`Their Active yokai has Clear cards.` };
      if (e.k === 'healEach' && !this.inPlay(side).some((x) => x.damage > 0)) return { problem: en`No yokai is hurt.` };
      if (e.k === 'attachKiActive' && (!me.active || !this.is(me.active, e.element))) return { problem: en`Needs a ${e.element} yokai in the Active spot.` };
      if (e.k === 'switchOpponent' && !opp.bench.length) return { problem: en`Your opponent has no Bench.` };
      if (e.k === 'cureRandom' && !me.active?.conditions.length) return { problem: en`Your Active yokai has no conditions.` };
      if (e.k === 'randomCondition' && e.from.every((c) => opp.active?.conditions.includes(c))) return { problem: en`It has those conditions already.` };
      if (e.k === 'choose' && !this.canPick(side, e.pick, ip.uid)) return { problem: en`Nothing to pick.` };
      if (e.k === 'abilityHit') return { pick: { side: other(side), uids: this.inPlay(other(side)).map((x) => x.uid) } };
      if (e.k === 'pullIn') {
        const uids = opp.bench.filter((x) => !x.clears.length).map((x) => x.uid);
        return uids.length ? { pick: { side: other(side), uids } } : { problem: en`Nothing on their Bench can be pulled in.` };
      }
    }
    return { pick: null };
  }

  inPlay(side: Side): InPlay[] {
    const p = this.state.players[side];
    return p.active ? [p.active, ...p.bench] : [...p.bench];
  }

  find(side: Side, uid: number): InPlay | undefined {
    return this.inPlay(side).find((ip) => ip.uid === uid);
  }

  /** Is this the player's own first turn (no Clear cards yet)? */
  firstTurnOf(side: Side): boolean {
    const s = this.state;
    return s.turn === 1 || (s.turn === 2 && s.current === side && side !== s.first);
  }

  // ------------------------------------------------------------------ checks the screen and NPC use

  /** Why the current player can't use attack row `index` now, or null if they can. `by`: one on their Bench, as if it were Active. `more`: as if it cost that much more Any ki (below 0: less). */
  attackProblem(index: number, by?: InPlay, more = 0): string | null {
    const s = this.state;
    if (s.phase !== 'play') return en`Not now.`;
    const me = s.players[s.current];
    const a = by ?? me.active;
    if (!a) return en`No Active yokai.`;
    const atk = this.attacksOf(a)[index];
    if (!atk) return en`No such attack.`;
    if (a.conditions.includes('asleep')) return en`Asleep: it can't attack.`;
    if (a.conditions.includes('paralyzed')) return en`Paralyzed: it can't attack.`;
    if (a.conditions.includes('frozen')) return en`Frozen: it can't attack.`;
    if (a.cantAttackUntil >= s.turn) return en`It can't attack this turn.`;
    for (const { e } of this.alwaysOn(a, 'noAttack')) {
      if (e.k !== 'noAttack') continue;
      if (!e.attack) return en`It can't attack this turn.`;
      if (e.attack === atk.id) return en`It can't use ${atk.name} this turn.`;
    }
    if (!canPay(this.kiOf(a), costing(atk, more).cost)) return en`Not enough ki.`;
    if (atk.effects.some((e) => e.k === 'copyRandomAttack') && !this.randomAttacks(s.current).length) return en`No attack to copy.`;
    if (atk.effects.some((e) => e.k === 'needs' && !this.test(s.current, e.test, a.uid))) return en`${atk.name} can't be used now: see its text.`;
    return null;
  }

  /**
   * Would this Item or Supply from the current player's hand be wasted: does it only help this turn's
   * attacks or retreat, and change nothing? A boost needs someone it boosts who can attack, a cheaper
   * attack one that can't be paid for without it, and a cheaper retreat a retreat that costs ki and can
   * be made with it. Counts the Active, and the Bench if the Active can retreat. `attacking`: the Active
   * is about to use this attack, so the turn is as good as over (a cheaper attack could still replace it).
   */
  turnCardWasted(hand: number, attacking?: AttackDef): boolean {
    const side = this.state.current;
    const me = this.state.players[side];
    const foe = this.state.players[other(side)].active;
    const d = this.def(me.hand[hand]);
    if ((d.kind !== 'item' && d.kind !== 'supply') || !d.effects.length) return false;
    const could = attacking ? [me.active] : [me.active, ...(this.retreatProblem() ? [] : me.bench)];
    const attackers = could.flatMap((ip) => {
      if (!ip) return [];
      const attacks = attacking ? [attacking] : this.attacksOf(ip).filter((_, i) => !this.attackProblem(i, ip));
      return attacks.length ? [{ ip, attacks }] : [];
    });
    const wasted = (e: Effect): boolean => {
      switch (e.k) {
        case 'boostAll':
          return !attackers.length;
        case 'boostNamed':
        case 'morePoints':
          return !attackers.some(({ ip }) => this.called(ip, e.names));
        case 'onRoll':
          return [...e.then, ...(e.else ?? [])].every(wasted);
        case 'retreatDiscount':
          return !!attacking || !this.retreatCost() || !!this.retreatProblem(e.n);
        case 'lasting': {
          if (e.for !== 'turn') return false;
          const on = this.group(side, e.on);
          return e.then.every((x) => {
            if (x.k === 'attackCost') {
              // An attack that copies pays for the one it copies, so a discount can help it even when it can be used.
              return !could.some((ip) => ip && on.includes(ip) && this.attacksOf(ip).some((a, i) => !this.attackProblem(i, ip, x.n) && (copies(a) || !!this.attackProblem(i, ip))));
            }
            if (x.k !== 'power' && x.k !== 'moreHits') return false;
            if (x.k === 'power' && x.to && !(foe && this.matches(foe, x.to))) return true;
            return !attackers.some(({ ip, attacks }) => on.includes(ip) && attacks.some((a) => !x.attack || a.id === x.attack));
          });
        }
        default:
          return false;
      }
    };
    return d.effects.every(wasted);
  }

  /** Why the current player can't retreat now, or null if they can. `less`: as if it cost that much less. */
  retreatProblem(less = 0): string | null {
    const s = this.state;
    if (s.phase !== 'play') return en`Not now.`;
    const me = s.players[s.current];
    const a = me.active;
    if (!a) return en`No Active yokai.`;
    if (me.retreated) return en`Already retreated this turn.`;
    if (!me.bench.length) return en`Nothing on the Bench to swap in.`;
    if (this.yokaiOf(a).decoy) return en`A decoy can't retreat.`;
    if (a.conditions.includes('asleep') || a.conditions.includes('paralyzed')) return en`Asleep or Paralyzed: it can't retreat.`;
    if (a.conditions.includes('frozen')) return en`Frozen: it can't retreat.`;
    if (a.cantRetreatUntil >= s.turn) return en`It can't retreat this turn.`;
    if (this.kiOf(a).length < this.retreatCost() - less) return en`Not enough ki to retreat.`;
    return null;
  }

  retreatCost(): number {
    const me = this.state.players[this.state.current];
    if (!me.active || this.has(me.active, 'freeRetreat')) return 0;
    return Math.max(0, this.yokaiOf(me.active).retreat + this.total(me.active, 'retreatCost') + this.slow(me.active) - me.retreatDiscount);
  }

  /** What it costs this yokai to retreat, before what this turn's cards take off. */
  private retreatOf(ip: InPlay): number {
    return this.has(ip, 'freeRetreat') ? 0 : Math.max(0, this.yokaiOf(ip).retreat + this.total(ip, 'retreatCost') + this.slow(ip));
  }

  /**
   * For attack row `index` of the current Active: the yokai the player must pick one of (whose side
   * and uids), or null when it needs no pick. A copied attack is checked by its own row.
   */
  attackTargets(atk: AttackDef): { side: Side; uids: number[] } | null {
    const side = this.state.current;
    const walk = (effects: Effect[]): Effect[] => effects.flatMap((e) => (e.k === 'onRoll' || e.k === 'if' ? [...walk(e.then), ...walk(e.else ?? [])] : e.k === 'rollTable' ? e.bands.flatMap((x) => walk(x.then)) : [e]));
    for (const e of walk(atk.effects)) {
      if (e.k === 'snipe') return { side: other(side), uids: this.inPlay(other(side)).map((ip) => ip.uid) };
      if (e.k === 'attachKiBench') {
        const uids = this.state.players[side].bench.filter((ip) => this.is(ip, e.element)).map((ip) => ip.uid);
        return uids.length > 1 ? { side, uids } : null;
      }
      if (e.k === 'rollKiBench') {
        const uids = this.state.players[side].bench.filter((ip) => this.is(ip, e.element)).map((ip) => ip.uid);
        return uids.length > 1 ? { side, uids } : null;
      }
      if (e.k === 'snipeBench' || e.k === 'hitOwnBench' || e.k === 'switchSelf') {
        const of = e.k === 'snipeBench' ? other(side) : side;
        const uids = this.state.players[of].bench.map((ip) => ip.uid);
        return uids.length > 1 ? { side: of, uids } : null;
      }
    }
    return null;
  }

  /** Yokai (uids) a Clear card from the hand can go on now. */
  clearTargets(hand: number): number[] {
    const s = this.state;
    const side = s.current;
    const d = this.def(s.players[side].hand[hand]);
    if (s.phase !== 'play' || d.kind !== 'clear' || this.locked(side, 'clear')) return [];
    const first = this.firstTurnOf(side);
    return this.inPlay(side)
      .filter((ip) => {
        const early = !!this.has(ip, 'earlyClear');
        return (!first || early) && this.clearFits(d, ip, early) && !this.has(ip, 'noClear');
      })
      .map((ip) => ip.uid);
  }

  /** Can this Clear card go on this yokai this turn? (The owner's first turn is checked by the callers.) */
  private clearFits(d: ClearDef, ip: InPlay, early = false): boolean {
    const y = this.yokaiOf(ip);
    return (!y.decoy || y.clearSlots > 0) && this.clearLine(d, ip) && this.clearReady(ip, early);
  }

  /** Did an attack stop this player from playing this kind of card this turn? */
  private locked(side: Side, kind: BattleCardDef['kind']): boolean {
    return this.state.players[side].locks.some((l) => l.until >= this.state.turn && l.kinds.includes(kind));
  }

  /** Can this yokai take any Clear card this turn: not just played (unless `early`), and none yet? */
  private clearReady(ip: InPlay, early = false): boolean {
    return (early || ip.playedTurn !== this.state.turn) && ip.clearedTurn !== this.state.turn;
  }

  /**
   * For an Item or Supply in the hand: why it can't be played now (string), or which yokai it can
   * target (uids; null = it needs no target), and whose they are when they're the opponent's (`side`).
   */
  trainerCheck(hand: number): { problem: string } | { targets: number[] | null; side?: Side } {
    const s = this.state;
    const side = s.current;
    const me = s.players[side];
    const opp = s.players[other(side)];
    const d = this.def(me.hand[hand]);
    if (s.phase !== 'play') return { problem: en`Not now.` };
    if (this.locked(side, d.kind)) return { problem: en`An attack stops you from playing this card this turn.` };
    if (d.kind === 'realm') {
      if (opp.active && this.has(opp.active, 'lockRealm')) return { problem: en`Your opponent's Active yokai stops you playing Realms.` };
      if (me.realmPlayedTurn === s.turn) return { problem: en`You have already played a Realm this turn.` };
      if (s.realm?.card === d.id) return { problem: en`That Realm is already in play.` };
      return { targets: null };
    }
    if (d.kind === 'gear') {
      if (([0, 1] as Side[]).some((x) => this.inPlay(x).some((ip) => this.has(ip, 'lockGear')))) return { problem: en`An ability stops both players attaching Gear.` };
      const free = this.inPlay(side).filter((ip) => ip.gear.length < this.gearRoom(ip) && this.gearFits(d, ip));
      return free.length ? { targets: free.map((ip) => ip.uid) } : { problem: en`No yokai can take this Gear.` };
    }
    if (d.kind !== 'item' && d.kind !== 'supply') return { problem: en`Not an Item or Supply.` };
    if (d.kind === 'supply') {
      if (me.supplyUsed) return { problem: en`Only one Supply a turn.` };
      if (me.noSupplyUntil >= s.turn || (opp.active && this.has(opp.active, 'lockSupply'))) return { problem: en`No Supply cards this turn.` };
    }
    let targets: number[] | null = null;
    const named = (names: string[]) => (ip: InPlay) => this.called(ip, names);
    for (const e of d.effects) {
      switch (e.k) {
        case 'heal':
          targets = this.inPlay(side).filter((ip) => !this.yokaiOf(ip).decoy && (!e.element || this.is(ip, e.element)) && (!e.names || named(e.names)(ip))).map((ip) => ip.uid);
          if (!targets.length) return { problem: e.names ? en`Needs ${e.names.join(' / ')} in play.` : e.element ? en`No ${e.element} yokai in play.` : en`No yokai in play.` };
          // Only a hurt yokai can be healed (or one with a condition it cures): at full HP there's nothing to do.
          targets = targets.filter((uid) => this.find(side, uid)!.damage > 0 || this.find(side, uid)!.conditions.some((c) => e.cure?.includes(c)));
          if (!targets.length) return { problem: e.element ? en`No hurt ${e.element} yokai.` : en`No yokai is hurt.` };
          break;
        case 'rollAttachKi':
          targets = this.inPlay(side).filter((ip) => this.is(ip, e.element)).map((ip) => ip.uid);
          if (!targets.length) return { problem: en`No ${e.element} yokai in play.` };
          break;
        case 'attachKiTo':
          targets = this.inPlay(side).filter(named(e.names)).map((ip) => ip.uid);
          if (!targets.length) return { problem: en`Needs ${e.names.join(' / ')} in play.` };
          break;
        case 'decoy':
          if (me.bench.length >= this.rules.benchSize) return { problem: en`The Bench is full.` };
          break;
        case 'returnActive':
          if (!me.active || !named(e.names)(me.active)) return { problem: en`Needs ${e.names.join(' / ')} in the Active spot.` };
          if (!me.bench.length) return { problem: en`Needs a yokai on the Bench to take its place.` };
          break;
        case 'moveBenchKi':
          if (!me.active || !named(e.names)(me.active)) return { problem: en`Needs ${e.names.join(' / ')} in the Active spot.` };
          break;
        case 'switchOpponent':
          if (!opp.bench.length) return { problem: en`Your opponent has no Bench.` };
          if (e.bare && opp.active?.clears.length) return { problem: en`Their Active yokai has Clear cards.` };
          break;
        case 'attachKiFromPile':
          if (!me.active || !this.is(me.active, e.element)) return { problem: en`Needs a ${e.element} yokai in the Active spot.` };
          if (!me.kiPile.includes(e.element)) return { problem: en`No ${e.element} ki in your discard pile.` };
          break;
        case 'rollKiBench':
          targets = me.bench.filter((ip) => this.is(ip, e.element)).map((ip) => ip.uid);
          if (!targets.length) return { problem: en`No ${e.element} yokai on your Bench.` };
          break;
        case 'rollDiscardKi':
          if (!opp.active?.ki.length) return { problem: en`Your opponent's Active yokai has no ki.` };
          break;
        case 'spinHands':
          if (me.hand.length + opp.hand.length < 2) return { problem: en`No other cards in either hand.` };
          break;
        case 'clearFromDeck':
          targets = this.firstTurnOf(side) ? [] : this.inPlay(side).filter((ip) => this.is(ip, e.element) && this.stageOf(ip) < this.rowsFor(this.yokaiOf(ip)) && this.clearReady(ip)).map((ip) => ip.uid);
          if (!targets.length) return { problem: en`No ${e.element} yokai can take a Clear card now.` };
          break;
        case 'reviveOpp':
          if (opp.bench.length >= this.rules.benchSize) return { problem: en`Your opponent's Bench is full.` };
          if (!opp.discard.some((id) => this.def(id).kind === 'yokai')) return { problem: en`No yokai in your opponent's discard pile.` };
          break;
        case 'healLoseKi':
          targets = this.inPlay(side).filter((ip) => ip.damage > 0 && ip.ki.length).map((ip) => ip.uid);
          if (!targets.length) return { problem: en`No hurt yokai with ki.` };
          break;
        case 'healActiveKeep':
          if (!me.active?.damage) return { problem: en`Your Active yokai isn't hurt.` };
          break;
        case 'moveKi':
          targets = me.bench.filter((ip) => ip.ki.some((k) => e.elements.includes(k))).map((ip) => ip.uid);
          if (!targets.length) return { problem: en`No ki on your Bench it can move.` };
          break;
        case 'trim':
          if (me.hand.length <= e.n) return { problem: en`Needs ${e.n} other cards in your hand.` };
          break;
        case 'healCure':
          if (!me.active?.damage && !me.active?.conditions.length) return { problem: en`Your Active yokai isn't hurt.` };
          break;
        case 'cureActive':
          if (!me.active?.conditions.length) return { problem: en`Your Active yokai has no conditions.` };
          break;
        case 'cycleKi':
        case 'elementDie':
          if (!me.ki) return { problem: en`There's no ki in your Ki Well now.` };
          break;
        case 'swapKi':
          if (!me.ki) return { problem: en`There's no ki in your Ki Well now.` };
          if (me.ki === me.nextKi) return { problem: en`It would do nothing now.` };
          break;
        case 'pickNextKi':
          if (!this.otherKi(me).length) return { problem: en`It would do nothing now.` };
          break;
        case 'statusDice':
        case 'wardDice':
          if (!this.rules.statusDie?.length) return { problem: en`This game has no Status Die.` };
          if (!me.active) return { problem: en`You have no Active yokai.` };
          break;
        case 'choose':
          // What's in a deck is a secret, so only an empty one stops you.
          if (e.pick.of === 'cards' && e.pick.zone === 'deck') {
            if (!s.players[e.pick.side === 'mine' ? side : other(side)].deck.length) return { problem: en`The deck is empty.` };
          } else if (!this.canPick(side, e.pick, undefined, hand)) return { problem: en`Nothing to pick.` };
          if (e.then.some((x) => x.k === 'moveCards' && x.to === 'bench') && (e.pick.of === 'cards' && e.pick.side === 'theirs' ? opp : me).bench.length >= this.rules.benchSize) return { problem: en`The Bench is full.` };
          for (const x of e.then) {
            const problem = this.pileProblem(x, me);
            if (problem) return { problem };
          }
          break;
        case 'chooseOne':
          if (!e.options.some((o) => this.possible(side, o.then))) return { problem: en`Nothing to pick.` };
          break;
        case 'needs':
          if (!this.test(side, e.test)) return { problem: e.why ?? en`It can't be used now: see its text.` };
          break;
        case 'skipClear':
          if (this.locked(side, 'clear')) return { problem: en`An attack stops you from playing this card this turn.` };
          targets = this.firstTurnOf(side) ? [] : this.inPlay(side).filter((ip) => this.skipping(me, ip).length).map((ip) => ip.uid);
          if (!targets.length) return { problem: en`No yokai can take a Clear II from your hand now.` };
          break;
        case 'healGroup':
          if (!this.group(side, e.on).some((x) => x.damage > 0)) return { problem: en`No yokai is hurt.` };
          break;
        case 'gatherKi':
          if (!this.group(side, e.on).some((x) => x !== me.active && x.ki.some((k) => !e.element || k === e.element))) return { problem: en`No ki to move.` };
          break;
        case 'pileKi':
        case 'spreadPile': {
          const problem = e.k === 'spreadPile' && !this.group(side, e.on).length ? en`Nothing to pick.` : this.pileProblem(e, me);
          if (problem) return { problem };
          break;
        }
        case 'discardKi':
          if (!this.group(side, e.on).some((x) => x.ki.some((k) => !e.element || k === e.element))) return { problem: en`There's no ki to discard.` };
          break;
        case 'stripGear':
          if (!this.group(side, e.on).some((x) => x.gear.length)) return { problem: en`No yokai has Gear.` };
          break;
        case 'discardDown':
          if (opp.hand.length <= e.n) return { problem: en`Your opponent has no more than ${e.n} cards in their hand.` };
          break;
        case 'redrawHands':
          if (me.hand.length < 2 && !opp.hand.length) return { problem: en`No other cards in either hand.` };
          break;
        case 'reveal':
          if (e.deck && !opp.deck.length) return { problem: en`The deck is empty.` };
          break;
        case 'per':
          if (!this.count(side, e.count)) return { problem: en`It would do nothing now.` };
          if (e.then.some((x) => x.k === 'arrange' && !(x.side === 'mine' ? me : opp).deck.length)) return { problem: en`The deck is empty.` };
          break;
      }
    }
    return { targets };
  }

  /** Whether the shared Realm's button can be used now. */
  realmCheck(): { problem: string } | { effects: Effect[] } {
    const s = this.state;
    const realm = s.realm;
    if (s.phase !== 'play' || !realm) return { problem: en`No Realm is in play.` };
    if (realm.usedTurn[s.current] === s.turn) return { problem: en`You have already used this Realm this turn.` };
    const d = this.def(realm.card) as TrainerDef;
    if (!d.use?.length) return { problem: en`This Realm has no button effect.` };
    for (const e of d.use) {
      if (e.k === 'needs' && !this.test(s.current, e.test)) return { problem: e.why ?? en`This Realm can't be used now.` };
      if (e.k === 'cycleKi' && !s.players[s.current].ki) return { problem: en`No ki has been generated this turn.` };
    }
    return { effects: d.use };
  }

  /** Why this effect can't take ki from `p`'s discard pile, if that's what it does. */
  private pileProblem(e: Effect, p: PlayerState): string | null {
    if (e.k !== 'pileKi' && e.k !== 'spreadPile') return null;
    if (e.k === 'pileKi' && e.element) return p.kiPile.includes(e.element) ? null : en`No ${e.element} ki in your discard pile.`;
    return p.kiPile.length ? null : en`No ki in your discard pile.`;
  }

  /** The different Clear II cards in `p`'s hand that can go on this yokai with no Clear I (effect skipClear). */
  private skipping(p: PlayerState, ip: InPlay): string[] {
    if (ip.clears.length || this.rowsFor(this.yokaiOf(ip)) < 2 || !this.clearReady(ip) || this.has(ip, 'noClear')) return [];
    const list = p.hand.filter((id) => {
      const d = this.def(id);
      // Its line: a Clear I it would follow goes on this yokai as well.
      return d.kind === 'clear' && d.stage <= this.rowsFor(this.yokaiOf(ip), d) && d.stage === 2 && this.fitsOn(d, ip) && (!d.after || d.after.some((x) => this.fitsOn(this.def(x) as ClearDef, ip)));
    });
    return [...new Set(list)];
  }

  // ------------------------------------------------------------------ actions

  act(a: Action): void {
    this.take(a);
    this.recover();
    this.work();
  }

  private take(a: Action): void {
    const s = this.state;
    if (s.phase === 'over') throw new BattleError(en`The battle is over.`);
    if (a.t === 'concede') {
      this.log(en`${s.players[a.player].name} gives up.`);
      this.over(other(a.player));
      return;
    }
    if (a.t === 'setup') return this.setup(a.player, a.active, a.bench);
    if (a.t === 'promote') return this.promote(a.player, a.to);
    if (a.t === 'choose') return this.chosen(a.player, a.picks);
    if (a.t === 'goFirst') {
      if (s.phase !== 'pickFirst' || a.player !== s.chooser) throw new BattleError(en`Not your choice now.`);
      s.first = a.first;
      s.chooser = null;
      s.phase = 'setup';
      this.log(en`Picked: ${s.players[s.first].name} goes first (no ki on the first turn).`);
      return this.askSetup();
    }
    if (s.phase !== 'play') throw new BattleError(s.phase === 'promote' ? en`Pick a new Active first.` : s.phase === 'choose' ? en`Finish picking first.` : en`Finish setup first.`);
    const side = s.current;
    const me = s.players[side];
    switch (a.t) {
      case 'playYokai': {
        const id = this.handCard(me, a.hand);
        if (this.def(id).kind !== 'yokai') throw new BattleError(en`Not a yokai.`);
        if (me.bench.length >= this.rules.benchSize) throw new BattleError(en`The Bench is full.`);
        me.hand.splice(a.hand, 1);
        const ip = this.newInPlay(id);
        me.bench.push(ip);
        this.log(en`${me.name} puts ${this.def(id).name} on the Bench.`);
        this.after(this.fire('played', ip, { foe: s.players[other(side)].active }));
        return;
      }
      case 'attachKi': {
        if (!me.ki) throw new BattleError(en`No ki to attach this turn.`);
        const ip = this.mine(a.target);
        const problem = this.kiProblem(ip);
        if (problem) throw new BattleError(problem);
        this.addKi(ip, me.ki);
        this.log(en`${me.name} attaches ${me.ki} ki to ${this.yokaiOf(ip).name}.`);
        const element = me.ki;
        me.ki = null;
        this.after(this.kiTriggers(ip, element));
        return;
      }
      case 'playClear': {
        const id = this.handCard(me, a.hand);
        if (!this.clearTargets(a.hand).includes(a.target)) throw new BattleError(this.clearProblem(a.hand, a.target));
        const d = this.def(id) as ClearDef;
        me.hand.splice(a.hand, 1);
        const ip = this.mine(a.target);
        this.putClear(me, d, ip);
        this.after(this.fire('cleared', ip, { foe: s.players[other(side)].active, card: d.id }));
        return;
      }
      case 'playTrainer':
        return this.playTrainer(side, a.hand, a.target, a.cards);
      case 'readyKept':
        if (me.kept === undefined) throw new BattleError(en`You have no kept die.`);
        if (a.on) me.keptReady = true;
        else delete me.keptReady;
        return;
      case 'useRealm': {
        const check = this.realmCheck();
        if ('problem' in check) throw new BattleError(check.problem);
        const realm = s.realm!;
        realm.usedTurn[side] = s.turn;
        this.startDoing();
        this.log(en`${me.name} uses ${this.def(realm.card).name}.`);
        this.queue({ t: 'effects', effects: check.effects, ctx: { side, as: 'card', from: realm.card } });
        return;
      }
      case 'useAbility': {
        const ip = this.mine(a.target);
        const check = this.abilityCheck(ip, a.card);
        if ('problem' in check) throw new BattleError(check.problem);
        if (check.pick && (a.pick === undefined || !check.pick.uids.includes(a.pick))) throw new BattleError(en`Pick a yokai for this ability.`);
        const { ability, card } = this.held(ip, a.card)!;
        me.abilityUsed.push(ip.uid);
        (me.abilityUsedFrom ??= []).push(`${ip.uid}:${card}`);
        this.startDoing();
        this.log(en`${this.yokaiOf(ip).name} uses ${ability.name}.`);
        this.queue({ t: 'effects', effects: ability.effects, ctx: { side, as: 'ability', self: ip.uid, target: a.pick, from: card } });
        return;
      }
      case 'retreat': {
        const problem = this.retreatProblem();
        if (problem) throw new BattleError(problem);
        const to = me.bench.find((ip) => ip.uid === a.to);
        if (!to) throw new BattleError(en`Pick a yokai on your Bench.`);
        const old = me.active!;
        const cost = this.retreatCost();
        // The newest first, until it's paid: one that provides 2 pays for 2.
        let pays = 0;
        while (this.kiOf(old, old.ki.slice(old.ki.length - pays)).length < cost) pays++;
        this.discardOff(me, old, old.ki.length - pays, pays);
        this.swapIn(me, to);
        me.retreated = true;
        this.log(en`${me.name} retreats ${this.yokaiOf(old).name} (${cost} ki) for ${this.yokaiOf(to).name}.`);
        this.after(this.inPlay(other(side)).flatMap((ip) => this.fire('foeRetreats', ip, { foe: to })));
        return;
      }
      case 'discardDecoy': {
        const ip = this.mine(a.target);
        if (!this.yokaiOf(ip).decoy) throw new BattleError(en`Only a decoy can be discarded from play.`);
        if (ip === me.active && !me.bench.length) throw new BattleError(en`Nothing on the Bench to take its place.`);
        this.removeFromPlay(side, ip);
        this.log(en`${me.name} discards ${this.yokaiOf(ip).name} from play.`);
        if (!me.active) this.askPromote([side]);
        return;
      }
      case 'attack':
        return this.attack(side, a.index, a.copy, a.target);
      case 'endTurn':
        this.log(en`${me.name} ends the turn.`);
        return this.queue({ t: 'endTurn' });
    }
  }

  // ------------------------------------------------------------------ what's still to happen

  /** Puts jobs at the front: they happen next, in this order. */
  private queue(...jobs: Job[]) {
    this.state.todo.unshift(...jobs);
  }

  /** Triggers outside an attack, then anything they knocked out. */
  private after(jobs: Job[]) {
    if (jobs.length) this.queue(...jobs, { t: 'knockOuts' });
  }

  /** Knock-outs after damage or lost HP: now, unless they're already coming at the end of an attack or a turn. */
  private settle(): Job[] {
    return this.state.todo.some((j) => j.t === 'knockOuts') ? [] : [{ t: 'knockOuts' }];
  }

  /** Does the jobs in order, until a player has to pick something or there are none left. */
  private work() {
    const s = this.state;
    while (s.phase === 'play') {
      if (!s.todo.length) {
        // Nothing left to do. But a yokai may just have lost HP something gave it, and now have too much damage.
        if (!s.turn || ![...this.inPlay(0), ...this.inPlay(1)].some((ip) => ip.damage > 0 && ip.damage >= this.maxHp(ip))) return;
        s.todo.push({ t: 'knockOuts' });
      }
      this.run(s.todo.shift()!);
      this.recover();
    }
  }

  /**
   * Does a job. If it rolled dice that an ability can roll again, the player decides that first (effect reroll).
   * A kept die that's ready takes a missed one's place by itself.
   */
  private run(job: Job) {
    const s = this.state;
    const can = this.rerollFor(job);
    const { kept: die, keptReady } = s.players[s.current];
    const kept = keptReady && this.rollsFor(job) ? die : undefined;
    if (!can.dice && !can.stick && kept === undefined) return this.doJob(job);
    // Filled now, so a stick that's put back goes into the same box.
    if (can.stick) this.omikujiBox();
    const before = structuredClone(s);
    const seen: number[] = [];
    this.d6s = { seen };
    this.doJob(job);
    this.d6s = null;
    const since = s.log.slice(before.log.length);
    const rolled = since.some((l) => l.rolls?.some((r) => r.who === s.current && !r.checkup));
    const by = (rolled ? can.dice : undefined) ?? (since.some((l) => l.omikuji?.who === s.current) ? can.stick : undefined);
    const swaps = kept === undefined ? [] : keptSwaps(since.flatMap((l) => l.rolls ?? []), seen, kept, s.current);
    const again = !!by && (s.phase === 'play' || (by === can.stick && s.phase === 'choose'));
    if (!again && !(swaps.length && (s.phase === 'play' || s.phase === 'choose'))) return;
    // Back to just before, with the dice on show: what they did only happens if the roll is kept.
    const chance = (l: LogEntry) => !!l.rolls || !!l.omikuji;
    const dice = since.filter(chance);
    const after = { ...structuredClone(s), log: [...before.log, ...dice, ...since.filter((l) => !chance(l))] };
    Object.assign(s, before, { rng: s.rng, omikuji: before.omikuji, candle: before.candle, log: [...before.log, ...dice] });
    s.again = { job, ability: again ? by!.ability.id : '', after, picks: swaps.length ? [swaps[0]] : ['keep', 'again'], rng: before.rng, end: s.rng };
    if (swaps.length) return this.keepRoll(0);
    s.phase = 'choose';
    const [keep, more] = by === can.stick ? ['Keep it', 'Draw again'] : ['Keep the roll', 'Roll again'];
    const options = [keep, more];
    s.choose = { player: s.current, of: 'option', uids: [], cards: [], options, min: 1, max: 1, effect: { k: 'chooseOne', options: options.map((label) => ({ label, then: [] })) }, ctx: { side: s.current, as: 'ability', from: by!.card } };
  }

  /**
   * While a job runs in run(): the d6s the current player rolls for it, in order. `swap`: the kept die is `n`, in place of the
   * one at `at`. Never kept between actions, so it isn't part of the state.
   */
  private d6s: { seen: number[]; swap?: { at: number; n: number }; shown?: true } | null = null;

  /** Dice for an attack or a card: their d6s are noted for the kept die, which may take one's place. */
  private noted(faces: number[], die: Die, who: Side): number[] {
    const d = this.d6s;
    if (!d || who !== this.state.current || (die !== 'd6' && die !== '2d6')) return faces;
    return faces.map((f) => {
      const n = d.swap?.at === d.seen.length ? d.swap.n : f;
      d.seen.push(n);
      return n;
    });
  }

  /** Logs a roll for the screen, and remembers it as its player's last die (for the Tanuki Die). `after`: what's on its faces now, when that's not what was rolled. */
  private show(entry: LogEntry, after?: LastDie) {
    const d = this.d6s;
    for (const r of entry.rolls ?? []) {
      this.state.players[r.who].lastDie = after ?? {
        die: r.die === '2d6' ? 'd6' : r.die,
        ...(r.conditions ? { conditions: r.conditions } : {}),
        ...(r.elements ? { elements: r.elements } : {}),
        ...(r.amounts ? { [r.look === 'kitsune' ? 'twoFaced' : 'amounts']: r.amounts } : {}),
      };
      if (!d?.swap || d.shown || r.who !== this.state.current) continue;
      const at = r.faces.length - (d.seen.length - d.swap.at);
      if (d.seen.length > d.swap.at && at >= 0) {
        r.kept = at;
        d.shown = true;
      }
    }
    this.state.log.push(entry);
  }

  /** What the current player is rolling for in this job, if it's their attack or card. */
  private rollsFor(job: Job): 'attack' | 'card' | null {
    const as = job.t === 'attack' ? 'attack' : job.t === 'effects' && job.ctx.side === this.state.current ? job.ctx.as : undefined;
    return as === 'attack' || as === 'move' ? 'attack' : as === 'card' ? 'card' : null;
  }

  /** The current player's abilities that can roll this job's dice again, or draw its omikuji again: the first of each it hasn't used this turn. */
  private rerollFor(job: Job): { dice?: HeldAbility; stick?: HeldAbility } {
    const s = this.state;
    const me = s.players[s.current];
    const as = job.t === 'attack' ? 'attack' : job.t === 'effects' && job.ctx.side === s.current ? job.ctx.as : undefined;
    const what = this.rollsFor(job);
    if (!as) return {};
    const free = this.inPlay(s.current).flatMap((ip) => this.abilitiesOf(ip)).filter((a) => !me.rerolled.includes(a.ability.id));
    return {
      dice: what ? free.find((a) => a.ability.effects.some((e) => e.k === 'reroll' && e.for === what && (what === 'card' || !e.element || (!!me.active && this.is(me.active, e.element))))) : undefined,
      stick: free.find((a) => a.ability.effects.some((e) => e.k === 'redraw')),
    };
  }

  private useKept(p: PlayerState) {
    delete p.kept;
    delete p.keptReady;
  }

  /** The answer to a choice about dice just rolled (BattleState.again). */
  private keepRoll(option: number) {
    const s = this.state;
    const { job, ability, after, picks = ['keep', 'again'], rng, end } = s.again!;
    const pick = picks[option];
    s.again = null;
    if (pick === 'keep') {
      Object.assign(s, after, { omikuji: after.omikuji, candle: after.candle });
      return;
    }
    if (pick !== 'again') {
      const me = s.players[s.current];
      const n = me.kept!;
      this.useKept(me);
      this.log(en`${me.name} uses the kept ${n} in place of the ${pick.face}.`);
      // The same dice again, except that one; anything rolled after them is new.
      s.replay = { end: end!, next: s.rng };
      s.rng = rng!;
      this.d6s = { seen: [], swap: { at: pick.at, n } };
      this.doJob(job);
      this.d6s = null;
      if (s.replay) {
        s.rng = s.replay.next;
        delete s.replay;
      }
      return;
    }
    s.players[s.current].rerolled.push(ability);
    if (this.redraws(ability)) {
      this.log(en`${s.players[s.current].name} puts the stick back and draws again (${ability}).`);
      // The box is as it was before the draw: shaken, another stick can come out.
      this.shakeBox();
    } else this.log(en`${s.players[s.current].name} rolls the dice again (${ability}).`);
    this.queue(job);
  }

  /** Is this the name of an ability in play that draws omikuji again (and not dice)? */
  private redraws(ability: string): boolean {
    return this.inPlay(this.state.current).some((ip) => this.abilitiesOf(ip).some((a) => a.ability.id === ability && a.ability.effects.some((e) => e.k === 'redraw')));
  }

  private doJob(job: Job) {
    const s = this.state;
    switch (job.t) {
      case 'effects': {
        const [e, ...rest] = job.effects;
        if (!e) return;
        // The rest waits behind whatever this one starts (a choice, a knock-out).
        if (rest.length) this.queue({ ...job, effects: rest });
        return this.effect(e, job.ctx);
      }
      case 'attack':
        return this.resolveAttack(s.current, job.attack, job.target);
      case 'secondAttack': {
        const me = s.players[job.side];
        const foe = s.players[other(job.side)];
        if (!me.active || !foe.active) return;
        const attacker = me.active;
        const defender = foe.active;
        this.log(en`${this.yokaiOf(attacker).name} makes its second attack.`);
        const shielded = defender.protectedUntil >= s.turn;
        if (shielded) this.log(en`${this.yokaiOf(defender).name} is protected: the attack does nothing to it.`);
        const dealt = shielded ? 0 : this.hitActive(job.side, { id: job.attack }, job.n);
        this.queue(...(dealt ? this.fire('damaged', defender, { foe: attacker, dealt }) : []), { t: 'beat', beat: 'hit' }, { t: 'knocksOut', side: job.side, uid: attacker.uid }, { t: 'knockOuts', attack: true });
        return;
      }
      case 'attackEffects':
        return this.attackEffects(job);
      case 'knocksOut': {
        const A = this.find(job.side, job.uid);
        const out = this.inPlay(other(job.side)).filter((ip) => ip.damage >= this.maxHp(ip)).length;
        if (A && out) this.queue(...this.fire('knocksOut', A, { times: out }));
        return;
      }
      case 'beat':
        return this.beat(job.beat);
      case 'knockOuts':
        return this.knockOuts(job);
      case 'shuffle':
        return shuffle(s, s.players[job.side].deck);
      case 'endTurn':
        return this.endTurn();
      case 'candle':
        return this.burnCandle();
      case 'checkup':
        return this.checkup(s.current, job.hurt);
      case 'startTurn':
        return this.startTurn(job.side);
    }
  }

  /** One effect of a card: the ones that hold others here, the rest by what they're part of. */
  private effect(e: Effect, ctx: EffectContext) {
    const then = (effects: Effect[] = []) => this.queue({ t: 'effects', effects, ctx });
    switch (e.k) {
      case 'onRoll':
        if (this.pointless(e, this.find(ctx.side, ctx.self ?? -1), this.state.players[other(ctx.side)].active)) return;
        return then(this.roll(e.roll, en`Success`, ctx.side) ? e.then : e.else);
      case 'rollTable':
        if (this.pointless(e, this.find(ctx.side, ctx.self ?? -1), this.state.players[other(ctx.side)].active)) return;
        return then(this.rollTable(e, ctx.side));
      case 'if':
        return then(this.test(ctx.side, e.test, ctx.self, ctx.target) ? e.then : e.else);
      case 'per':
        return then(scaled(e.then, this.count(ctx.side, e.count, ctx.self, ctx.target)));
      case 'repeat':
        return then(Array.from({ length: this.count(ctx.side, e.count, ctx.self, ctx.target) }, () => e.then).flat());
      case 'eachRoll':
        return then(this.rollEach(e, ctx.side, ctx.self, ctx.attack));
      case 'omikuji':
        return then(e.by[this.drawOmikuji(ctx.side, ctx.self)]);
      case 'pushLuck':
        return this.pushLuck(e, ctx);
      case 'chinchirorin':
        return this.chinchirorin(e, ctx);
      case 'twoFaced':
        return this.rollTwoFaced(e, ctx);
      case 'bank':
        this.state.done.luck = e.n;
        if (e.turned) {
          const { faces, face } = e.turned;
          this.show({ text: en`The Kitsune Die is turned over: ${faces[face - 1]} on top.`, rolls: [{ who: ctx.side, die: 'd6', faces: [face], amounts: faces, look: 'kitsune', turned: true }] });
        }
        return;
      case 'candle': {
        const s = this.state;
        if (s.candle) return this.log(en`The Candle Die is still burning.`);
        s.candle = { die: 'd12', n: e.n, lit: s.turn };
        return this.log(en`🕯 The Candle Die is lit.`);
      }
      case 'keepDie': {
        // Not one of the dice the kept die could replace.
        const [n] = rollFaces(this.state, 'd6');
        this.useKept(this.state.players[ctx.side]);
        this.state.players[ctx.side].kept = n;
        return this.show({ text: en`🎲 ${this.state.players[ctx.side].name} keeps a ${n}.`, rolls: [{ who: ctx.side, die: 'd6', faces: [n], look: 'kept' }] });
      }
      case 'peekOmikuji': {
        const box = this.omikujiBox();
        box.known[ctx.side] = true;
        this.log(en`The next stick in the box is a ${FORTUNES[box.sticks.at(-1)!]}.`, ctx.side);
        return this.ask({ k: 'chooseOne', options: [{ label: 'Leave it', then: [] }, { label: 'Shake the box', then: [{ k: 'shakeOmikuji' }] }] }, ctx);
      }
      case 'shakeOmikuji':
        this.shakeBox();
        return this.log(en`${this.state.players[ctx.side].name} shakes the omikuji box.`);
      case 'countOmikuji': {
        const { sticks } = this.omikujiBox();
        const bad = sticks.filter((f) => f === 0).length;
        return this.log(e.what === 'sticks' ? en`Sticks left in the omikuji box: ${sticks.length}.` : en`Misfortunes left in the omikuji box: ${bad}.`, ctx.side);
      }
      case 'tieOmikuji':
        this.state.players[ctx.side].tied = true;
        return this.log(en`${this.state.players[ctx.side].name}'s next Misfortune this turn won't count.`);
      // Only about when it can be used.
      case 'needs':
        return;
      case 'shiftKi':
        return this.shiftKi(ctx);
      case 'choose':
      case 'chooseOne':
        return this.ask(e, ctx);
      case 'moveCards':
        return this.moveCards(ctx, e);
    }
    // Each hands on what it doesn't know: attack and trigger to ability, ability to Item.
    if (ctx.as === 'move') this.attackMove(e, ctx);
    else if (ctx.as === 'attack') this.attackAfter(e, ctx);
    else if (ctx.as === 'trigger') this.triggerEffect(e, ctx);
    else this.abilityEffect(e, ctx);
  }

  // ------------------------------------------------------------------ choices

  /** What can be picked now: yokai (uids), or cards in the order they're shown. */
  private offer(pick: Pick, { side, self, as, from: card, picked = [] }: EffectContext): { uids: number[]; cards: string[] } {
    // A player's last yokai can't leave play.
    if (pick.of === 'yokai' && pick.leaves && this.inPlay(pick.group.side === 'theirs' ? other(side) : side).length < 2) return { uids: [], cards: [] };
    if (pick.of === 'yokai') return { uids: this.group(side, pick.group, self).map((ip) => ip.uid).filter((uid) => (!pick.uids || pick.uids.includes(uid)) && !picked.includes(uid)), cards: [] };
    const list = [...this.state.players[pick.side === 'mine' ? side : other(side)][pick.zone]];
    // The Item or Supply being played is on the discard pile already, but it can't pick itself.
    if (as === 'card' && pick.zone === 'discard' && pick.side === 'mine' && list.includes(card!)) list.splice(list.lastIndexOf(card!), 1);
    const from = pick.zone === 'deck' && pick.top ? list.slice(-pick.top).reverse() : list;
    const cards = from.filter((id) => this.cardMatches(id, pick.is));
    // A whole deck is shown sorted, so its order stays a secret.
    return { uids: [], cards: pick.zone === 'deck' && !pick.top ? cards.sort() : cards };
  }

  /** Is there anything to pick? `played`: the hand card asking, which can't pick itself. */
  private canPick(side: Side, pick: Pick, self?: number, played?: number): boolean {
    const { uids, cards } = this.offer(pick, { side, as: 'ability', self });
    const itself = played !== undefined && pick.of === 'cards' && pick.zone === 'hand' && pick.side === 'mine' && this.cardMatches(this.state.players[side].hand[played], pick.is);
    return uids.length + cards.length - (itself ? 1 : 0) > 0;
  }

  /** Can one side of "Choose 1" be done now? Only looks at what it picks or discards first. */
  private possible(side: Side, then: Effect[], self?: number): boolean {
    const [e] = then;
    if (e?.k === 'choose') return this.canPick(side, e.pick, self);
    return e?.k !== 'discardRealm' || !!this.state.realm;
  }

  /** Stops for a player to pick, unless there's nothing to decide. */
  private ask(e: Extract<Effect, { k: 'choose' | 'chooseOne' }>, ctx: EffectContext) {
    const s = this.state;
    const player = e.who === 'theirs' ? other(ctx.side) : ctx.side;
    const stop = (what: Partial<Choice> & { of: Choice['of']; min: number; max: number }) => {
      // An attack that asks something has landed by then: show the hit first. Unless this picks who it hits.
      const hit = ctx.as === 'attack' && !(e.k === 'choose' && e.then.some((x) => x.k === 'strike')) ? s.todo.findIndex((j) => j.t === 'beat') : -1;
      if (hit >= 0) {
        s.todo.splice(hit, 1);
        this.beat('hit');
      }
      s.choose = { player, uids: [], cards: [], options: [], effect: e, ctx, ...what };
      s.phase = 'choose';
    };
    if (e.k === 'chooseOne') {
      // Only what can be done now; with one thing left there's nothing to ask.
      const options = e.options.filter((o) => this.possible(ctx.side, o.then, ctx.self));
      if (options.length === 1 && e.options.length > 1) return this.queue({ t: 'effects', effects: options[0].then, ctx });
      const open = options.length ? { ...e, options } : e;
      return stop({ of: 'option', options: open.options.map((o) => o.label), min: 1, max: 1, effect: open });
    }
    const { pick } = e;
    const n = pick.n ?? 1;
    const { uids, cards } = this.offer(pick, ctx);
    const all = pick.of === 'yokai' ? uids : cards.map((_, i) => i);
    if (!all.length) {
      if (!ctx.picked) this.log(en`Nothing to pick.`);
      return this.picked(e, ctx, [], cards);
    }
    if (pick.random) {
      const list = [...all];
      shuffle(s, list);
      return this.picked(e, ctx, list.slice(0, n), cards);
    }
    const ordered = pick.of === 'cards' && !!pick.top && all.length > 1;
    if (!pick.upTo && !ordered && all.length <= n) return this.picked(e, ctx, all, cards);
    // Several yokai are picked one at a time, so each is one tap on the mat.
    let max = pick.of === 'yokai' ? 1 : Math.min(n, all.length);
    // No more than the Bench has room for.
    if (pick.of === 'cards' && pick.upTo && e.then.some((x) => x.k === 'moveCards' && x.to === 'bench')) max = Math.min(max, Math.max(1, this.rules.benchSize - s.players[pick.side === 'mine' ? ctx.side : other(ctx.side)].bench.length));
    const ki = this.kiToGive(e.then[0], ctx);
    stop({ of: pick.of, uids, cards, min: pick.upTo ? 0 : max, max, ...(ki ? { ki } : {}) });
  }

  /** A player answers state.choose. */
  private chosen(player: Side, picks: number[]) {
    const s = this.state;
    const c = s.choose;
    if (s.phase !== 'choose' || !c || c.player !== player) throw new BattleError(en`Nothing to pick now.`);
    const ok = (i: number) => (c.of === 'yokai' ? c.uids.includes(i) : (c.of === 'cards' ? c.cards : c.options)[i] !== undefined);
    if (new Set(picks).size !== picks.length || !picks.every(ok)) throw new BattleError(en`That can't be picked.`);
    if (picks.length < c.min || picks.length > c.max) throw new BattleError(c.min === c.max ? en`Pick ${c.max}.` : en`Pick ${c.min} to ${c.max}.`);
    s.choose = null;
    s.phase = 'play';
    if (s.again) return this.keepRoll(picks[0]);
    if (c.ctx.randomAttack) return this.queue({ t: 'attack', attack: c.ctx.randomAttack, target: picks[0] });
    if (c.effect.k === 'chooseOne') this.queue({ t: 'effects', effects: c.effect.options[picks[0]].then, ctx: c.ctx });
    else this.picked(c.effect, c.ctx, picks, c.cards);
  }

  /** Carries on with what was picked. */
  private picked(e: Extract<Effect, { k: 'choose' }>, ctx: EffectContext, picks: number[], cards: string[]) {
    const { pick } = e;
    if (pick.of === 'yokai') {
      const left = (pick.n ?? 1) - picks.length;
      const again: Job[] = picks.length && left > 0 ? [{ t: 'effects', effects: [{ ...e, pick: { ...pick, n: left } }], ctx: { ...ctx, picked: [...(ctx.picked ?? []), ...picks] } }] : [];
      return this.queue(...picks.map((uid): Job => ({ t: 'effects', effects: e.then, ctx: { ...ctx, target: uid, picked: undefined, before: ctx.target } })), ...again);
    }
    const side = pick.side === 'mine' ? ctx.side : other(ctx.side);
    const jobs: Job[] = picks.length ? [{ t: 'effects', effects: e.then, ctx: { ...ctx, cards: { side, zone: pick.zone, ids: picks.map((i) => cards[i]) } } }] : [];
    // Whoever looked through a whole deck shuffles it.
    if (pick.zone === 'deck' && !pick.top) jobs.push({ t: 'shuffle', side });
    this.queue(...jobs);
  }

  /** The one ki the next yokai picked will get, for the screen to say. */
  private kiToGive(e: Effect | undefined, ctx: EffectContext): string | undefined {
    if (e?.k === 'wellKi' || e?.k === 'pileKi') return e.element;
    if (e?.k === 'attachNextKi') return this.state.players[ctx.side].nextKi;
    if (e?.k === 'willKi') return e.ki?.length === 1 ? e.ki[0] : undefined;
    if (e?.k !== 'giveKi' || e.n !== 1 || e.random) return undefined;
    return e.element ?? this.anyone(ctx.self)?.ki.slice(-1)[0];
  }

  /** The picked cards go from where they are to somewhere else of their owner's. */
  private moveCards(ctx: EffectContext, { to, show, take }: Extract<Effect, { k: 'moveCards' }>) {
    const s = this.state;
    if (!ctx.cards) return;
    const { side, zone, ids } = ctx.cards;
    const p = s.players[side];
    /** Whose hand they go to. */
    const taker = take ? s.players[ctx.side] : p;
    if (show) this.showCards(ctx, show);
    let n = 0;
    // The first one picked ends up on top, so it goes on last.
    for (const id of to === 'deckTop' ? [...ids].reverse() : ids) {
      if (to === 'hand' && taker.hand.length >= this.rules.handLimit) {
        this.log(en`${taker.name}'s hand is full (${this.rules.handLimit}).`);
        break;
      }
      if (to === 'bench' && p.bench.length >= this.rules.benchSize) {
        this.log(en`The Bench is full.`);
        break;
      }
      const at = p[zone].lastIndexOf(id);
      if (at < 0) continue;
      p[zone].splice(at, 1);
      s.done.cards.push(id);
      n++;
      const name = this.def(id).name;
      if (to === 'hand') {
        taker.hand.push(id);
        if (taker !== p) this.log(en`${taker.name} takes ${name} from ${p.name}'s cards.`);
        else this.log(zone === 'discard' ? en`${p.name} takes ${name} from the discard pile.` : en`${p.name} takes ${name} from the deck.`);
      } else if (to === 'bench') {
        p.bench.push(this.newInPlay(id));
        this.log(en`${p.name} puts ${name} on the Bench.`);
      } else if (to === 'discard') {
        p.discard.push(id);
        this.log(zone === 'hand' ? en`${p.name} discards ${name} from their hand.` : en`${p.name} discards ${name} from their deck.`);
      } else if (to === 'deckBottom') p.deck.unshift(id);
      else p.deck.push(id);
    }
    if (!n) return;
    if (to === 'deck') {
      shuffle(s, p.deck);
      this.log(n === 1 ? en`${p.name} shuffles a card into their deck.` : en`${p.name} shuffles ${n} cards into their deck.`);
    } else if (to === 'deckTop') {
      const by = s.players[ctx.side];
      this.log(by === p ? en`${p.name} puts ${n} cards on top of their deck.` : en`${by.name} puts ${n} cards back on top of ${p.name}'s deck.`);
    } else if (to === 'deckBottom') this.log(n === 1 ? en`${p.name} puts a card under their deck.` : en`${p.name} puts ${n} cards under their deck.`);
  }

  /** Both players, or only the one whose card it is, see the cards picked. */
  private showCards(ctx: EffectContext, to: 'both' | 'me') {
    if (!ctx.cards) return;
    const { side, zone, ids } = ctx.cards;
    const { name } = this.state.players[side];
    const title = zone === 'hand' ? en`${name}'s hand` : en`${name}'s cards`;
    this.state.log.push({ text: en`${title}: ${ids.map((id) => this.def(id).name).join(', ')}.`, ...(to === 'me' ? { only: ctx.side } : {}), reveal: { title, cards: ids } });
  }

  /** "Only on Rokurokubi or Shadow yokai", "Only after Haunt", or "Any yokai". */
  fitsText(d: ClearDef): string {
    const parts = [...(d.fits.yokai ?? []).map((id) => this.def(id).name), ...(d.fits.elements ?? []).map((e) => en`${e} yokai`)];
    const on = d.fits.yokai || d.fits.elements ? en`Only on ${parts.join(' / ') || '—'}` : en`Any yokai`;
    return d.after ? en`${on}, after ${d.after.map((id) => this.def(id).name).join(' / ')}` : on;
  }

  // ------------------------------------------------------------------ setup and turns

  /**
   * Who goes first, before anyone sets up: both roll 2d6, the higher total goes first; ties roll
   * again. After three ties in a row, player 0 picks, so it can't go on for ever.
   */
  private rollFirst() {
    const s = this.state;
    for (let tries = 0; tries < 3; tries++) {
      const f0 = rollFaces(s, '2d6');
      const f1 = rollFaces(s, '2d6');
      const r0 = f0[0] + f0[1];
      const r1 = f1[0] + f1[1];
      s.log.push({
        text: en`Roll for first: ${s.players[0].name} 2d6 ${r0}, ${s.players[1].name} 2d6 ${r1}.`,
        rolls: [
          { who: 0, die: '2d6', faces: f0 },
          { who: 1, die: '2d6', faces: f1 },
        ],
      });
      if (r0 === r1) continue;
      s.first = r0 > r1 ? 0 : 1;
      return this.firstIs();
    }
    s.phase = 'pickFirst';
    s.chooser = 0;
    this.log(en`Three ties! ${s.players[0].name} picks who goes first.`);
  }

  private firstIs() {
    this.log(en`${this.state.players[this.state.first].name} goes first (no ki on the first turn).`);
    this.askSetup();
  }

  private askSetup() {
    this.log(en`Setup: each player picks an Active yokai and up to ${this.rules.benchSize} for the Bench.`);
  }

  private setup(side: Side, active: number, bench: number[]) {
    const s = this.state;
    const p = s.players[side];
    if (s.phase !== 'setup') throw new BattleError(en`Setup is over.`);
    if (p.ready) throw new BattleError(en`Already set up.`);
    const picks = [active, ...bench];
    if (new Set(picks).size !== picks.length) throw new BattleError(en`Pick each card once.`);
    if (bench.length > this.rules.benchSize) throw new BattleError(en`Up to ${this.rules.benchSize} on the Bench.`);
    for (const i of picks) if (this.def(this.handCard(p, i)).kind !== 'yokai') throw new BattleError(en`Only yokai can start in play.`);
    const ids = picks.map((i) => p.hand[i]);
    for (const i of [...picks].sort((x, y) => y - x)) p.hand.splice(i, 1);
    p.active = this.newInPlay(ids[0]);
    p.bench = ids.slice(1).map((id) => this.newInPlay(id));
    p.ready = true;
    this.log(en`${p.name} is ready.`);
    if (!s.players[0].ready || !s.players[1].ready) return;
    for (const pl of s.players) {
      this.log(en`${pl.name}: Active ${this.yokaiOf(pl.active!).name}; Bench ${pl.bench.map((ip) => this.yokaiOf(ip).name).join(', ') || empty()}.`);
    }
    this.startTurn(s.first);
  }

  private startTurn(side: Side) {
    const s = this.state;
    if (s.turn >= this.rules.turnLimit) {
      // Two yokai that can't hurt each other would go on for ever.
      this.log(en`Turn limit reached.`);
      return this.over(null);
    }
    s.turn++;
    s.current = side;
    s.phase = 'play';
    for (const side of [0, 1] as Side[]) {
      const over = (l: Lasting) => l.until !== null && l.until < s.turn;
      s.players[side].lasting = s.players[side].lasting.filter((l) => !over(l));
      for (const ip of this.inPlay(side)) if (ip.lasting) ip.lasting = ip.lasting.filter((l) => !over(l));
    }
    const p = s.players[side];
    Object.assign(p, { supplyUsed: false, retreated: false, boostAll: 0, boostNamed: [], morePoints: [], retreatDiscount: 0, abilityUsed: [], abilityUsedFrom: [], rerolled: [], ki: null });
    for (const x of s.players) {
      delete x.sureRoll;
      delete x.tied;
    }
    this.log(en`— Turn ${s.turn}: ${p.name} —`);
    this.draw(side, 1, true);
    if (s.turn === 1) {
      this.log(en`${p.name} gets no ki on the first turn (next: ${p.nextKi}).`);
    } else {
      p.ki = p.nextKi;
      p.nextKi = this.randomKi(p);
      this.log(en`${p.name}'s ki: ${p.ki} (next: ${p.nextKi}).`);
    }
    this.after(this.inPlay(side).flatMap((ip) => this.fire('turnStart', ip, { foe: s.players[other(side)].active })));
  }

  private damageInPlay(): number {
    return [...this.inPlay(0), ...this.inPlay(1)].reduce((n, ip) => n + ip.damage, 0);
  }

  private endTurn() {
    const s = this.state;
    const me = s.players[s.current];
    if (me.ki) this.log(en`${me.name}'s unused ${me.ki} ki fades.`);
    me.ki = null;
    const now = s.current;
    for (const ip of [...this.inPlay(0), ...this.inPlay(1)]) {
      for (const k of this.dropTempKi(ip)) this.log(en`${this.yokaiOf(ip).name}'s temporary ${k} ki fades.`);
      const due = (ip.regen ?? []).filter((r) => r.turn <= s.turn);
      if (!due.length) continue;
      ip.regen = ip.regen!.filter((r) => r.turn > s.turn);
      if (!ip.regen.length) delete ip.regen;
      for (const r of due) {
        this.log(en`${this.def(r.card).name}'s healing reaches ${this.yokaiOf(ip).name}.`);
        this.heal(ip, r.n);
      }
    }
    const fire = (side: Side, ...when: When[]) => this.inPlay(side).flatMap((ip) => when.flatMap((on) => this.fire(on, ip, { foe: s.players[other(side)].active })));
    const realmDef = s.realm ? (this.def(s.realm.card) as TrainerDef) : null;
    const realmFrom = realmDef?.id;
    const realmEnd: Job[] = (realmDef?.effects ?? []).flatMap((e): Job[] => e.k === 'when' && e.on === 'anyTurnEnd' ? [{ t: 'effects', effects: e.then, ctx: { side: now, as: 'trigger', on: 'anyTurnEnd', from: realmFrom! } }] : []);
    const atCheckup = [...fire(now, 'checkup'), ...fire(other(now), 'checkup')];
    this.queue(
      ...this.dueMarks(),
      ...fire(now, 'turnEnd'),
      ...([0, 1] as Side[]).flatMap((side) => (side === now ? fire(side, 'anyTurnEnd') : fire(side, 'anyTurnEnd', 'foeTurnEnd'))),
      ...realmEnd,
      ...(s.candle && s.candle.lit < s.turn ? [{ t: 'candle' } as const] : []),
      { t: 'checkup', hurt: this.damageInPlay() },
      // The conditions first, then what abilities do at the checkup.
      ...atCheckup,
      ...(atCheckup.length ? [{ t: 'beat', beat: 'checkup' } as const] : []),
      { t: 'knockOuts' },
      { t: 'startTurn', side: other(now) },
    );
  }

  /** The player whose turn ends rolls the Candle Die: on a 1 it goes out and burns their Active; otherwise the next smaller die, down to a d4. */
  private burnCandle() {
    const s = this.state;
    const c = s.candle;
    if (!c) return;
    const who = s.current;
    const [n] = rollFaces(s, c.die);
    const out = n === 1;
    this.show({ text: en`🕯 Candle Die, ${c.die}: ${n}.`, rolls: [{ who, die: c.die, faces: [n], min: 2, max: DIE_RANGE[c.die][1], ok: !out, look: 'candle' }] });
    if (!out) {
      const sizes: Die[] = ['d12', 'd10', 'd8', 'd6', 'd4'];
      c.die = sizes[Math.min(sizes.indexOf(c.die) + 1, sizes.length - 1)];
      return;
    }
    delete s.candle;
    const ip = s.players[who].active;
    if (!ip) return this.log(en`The last candle goes out.`);
    const { name } = this.yokaiOf(ip);
    if (this.alwaysOn(ip, 'candleProof').length) return this.log(en`The last candle goes out, but ${name} isn't afraid of the dark.`);
    ip.damage += c.n;
    this.log(en`The last candle goes out: ${name} takes ${c.n} damage.`);
  }

  /** The spots whose time is up this turn: what happens to whoever is there. */
  private dueMarks(): Job[] {
    const s = this.state;
    return ([0, 1] as Side[]).flatMap((side) => {
      const p = s.players[side];
      const jobs = this.inPlay(side).flatMap((ip) => this.marksOn(side, ip).filter((m) => m.turn <= s.turn).map((m): Job => ({ t: 'effects', effects: m.effects, ctx: { side, as: 'trigger', self: ip.uid, on: 'turnEnd', from: m.card } })));
      p.marks = p.marks.filter((m) => m.turn > s.turn);
      return jobs;
    });
  }

  /**
   * Between turns: poison, burn, sleep and paralysis on both Active yokai. The damage comes first (with its
   * own beat, so a screen shows it land), then the rolls to shake a condition off. One with no HP left
   * doesn't roll. `hurt`: the damage in play before the checkup began.
   */
  private checkup(ending: Side, hurt: number) {
    const s = this.state;
    const sides: Side[] = [ending, other(ending)];
    for (const side of sides) {
      const ip = s.players[side].active;
      if (!ip) continue;
      const name = this.yokaiOf(ip).name;
      if (ip.conditions.includes('poisoned')) {
        const n = (ip.poison ?? POISON) + this.total(ip, 'poisonUp');
        ip.damage += n;
        this.log(en`Checkup: ${name} takes ${n} poison damage.`);
      }
      if (ip.conditions.includes('burned')) {
        ip.damage += 20;
        this.log(en`Checkup: ${name} takes 20 burn damage.`);
      }
      if (ip.conditions.includes('envenomed')) {
        const n = (ip.venom ?? VENOM_STEP) + this.total(ip, 'poisonUp');
        ip.damage += n;
        ip.venom = (ip.venom ?? VENOM_STEP) + VENOM_STEP;
        this.log(en`Checkup: ${name} takes ${n} venom damage. The venom spreads.`);
      }
      if (ip.conditions.includes('frostburned')) {
        const n = this.frostburn(ip);
        ip.damage += n;
        this.log(en`Checkup: ${name} takes ${n} frostburn damage.`);
      }
      if (ip.doom) {
        if (ip.doom.left <= 1) {
          ip.damage += ip.doom.n;
          this.log(en`Checkup: the Doom die runs out. ${name} takes ${ip.doom.n} damage.`);
          delete ip.doom;
        } else {
          ip.doom.left--;
          this.log(en`Checkup: ${name}'s Doom die goes down to ${ip.doom.left}.`);
        }
      }
    }
    if (this.damageInPlay() !== hurt) this.beat('checkup');
    for (const side of sides) {
      const ip = s.players[side].active;
      if (!ip || this.hpLeft(ip) <= 0) continue;
      const name = this.yokaiOf(ip).name;
      if (ip.conditions.includes('burned') && this.roll({ die: 'd6', min: 4, max: 6 }, en`${name} shakes off the burn`, side, 'burned')) this.cure(ip, 'burned');
      if (ip.conditions.includes('frostburned') && this.roll(SHAKE_OFF, en`${name} warms up`, side, 'frostburned')) this.cure(ip, 'frostburned');
      if (ip.conditions.includes('frozen') && this.roll(SHAKE_OFF, en`${name} thaws`, side, 'frozen')) this.shakeOff(ip, 'frozen');
      if (ip.conditions.includes('afraid') && this.roll(SHAKE_OFF, en`${name} finds its courage`, side, 'afraid')) this.cure(ip, 'afraid');
      if (ip.conditions.includes('asleep')) {
        const r: Roll = { die: 'd6', min: 4, max: 6 };
        const wakes = en`${name} wakes up`;
        const dice = ip.wake ?? 1;
        if (dice > 1 ? this.rollAll(r, dice, wakes, side, 'asleep') : this.roll(r, wakes, side, 'asleep')) this.shakeOff(ip, 'asleep');
      }
      if (ip.conditions.includes('paralyzed') && side === ending) {
        this.log(en`Checkup: ${name} can move again.`);
        this.shakeOff(ip, 'paralyzed');
      }
      if (ip.conditions.includes('slowed') && side === ending && (ip.slowUntil ?? 0) <= s.turn) {
        this.cure(ip, 'slowed');
        this.log(en`Checkup: ${name} is back up to speed.`);
      }
      // After the roll to wake up: this sleep gets its first one at the next checkup.
      if (ip.conditions.includes('drowsy') && side === ending && (ip.drowsyUntil ?? 0) <= s.turn) {
        this.cure(ip, 'drowsy');
        this.log(en`Checkup: ${name} can't keep its eyes open.`);
        this.inflict(ip, 'asleep');
      }
    }
  }

  private promote(side: Side, uid: number) {
    const s = this.state;
    if (s.phase !== 'promote' || !s.promote || s.promote.players[0] !== side) throw new BattleError(en`No new Active needed now.`);
    const p = s.players[side];
    const i = p.bench.findIndex((ip) => ip.uid === uid);
    if (i < 0) throw new BattleError(en`Pick a yokai on the Bench.`);
    p.active = p.bench.splice(i, 1)[0];
    p.active.movedTurn = s.turn;
    p.marks = p.marks.filter((m) => m.spot !== uid);
    this.log(en`${p.name} moves ${this.yokaiOf(p.active).name} to the Active spot.`);
    s.promote.players.shift();
    if (s.promote.players.length) return;
    s.promote = null;
    s.phase = 'play';
  }

  /** These players pick a new Active before anything else happens. */
  private askPromote(players: Side[]) {
    this.state.promote = { players };
    this.state.phase = 'promote';
  }

  // ------------------------------------------------------------------ attacks

  private attack(side: Side, index: number, copy?: { uid: number; index: number }, target?: number) {
    const problem = this.attackProblem(index);
    if (problem) throw new BattleError(problem);
    const s = this.state;
    const me = s.players[side];
    const a = me.active!;
    let atk = this.attacksOf(a)[index];
    const name = this.yokaiOf(a).name;
    const copier = copying(atk);
    const randomCopy = atk.effects.some((e) => e.k === 'copyRandomAttack');
    const fizzle = () => this.queue({ t: 'beat', beat: 'hit' }, { t: 'knockOuts' }, { t: 'endTurn' });
    this.startDoing();
    if (randomCopy) {
      const list = this.randomAttacks(side);
      const copied = list.length ? list[randInt(s, list.length)] : undefined;
      if (!copied) {
        this.log(en`${name} uses ${atk.name}.`);
        this.log(en`There's no attack to copy.`);
        return fizzle();
      }
      this.log(en`${name} uses ${atk.name}, copying ${copied.name}.`);
      atk = { ...atk, id: copied.id, name: copied.name, damage: copied.damage, text: copied.text, effects: copied.effects };
      const pick = this.attackTargets(atk);
      if (pick) {
        if (!pick.uids.length) {
          this.log(en`No yokai can be picked for that attack.`);
          return fizzle();
        }
        if (pick.uids.length > 1 && target === undefined) {
          this.ask(
            { k: 'choose', pick: { of: 'yokai', group: { side: pick.side === side ? 'mine' : 'theirs' }, uids: pick.uids }, then: [] },
            { side, as: 'attack', self: a.uid, from: a.card, randomAttack: atk },
          );
          return;
        }
        target ??= pick.uids[0];
      }
    } else if (copier) {
      const list = this.copyable(atk)!;
      const from = copy && list.find((x) => x.uid === copy.uid && x.index === copy.index);
      const row = from && this.rowsOf(this.anyone(from.uid)!)[from.index];
      const copied = row && costing(row, this.total(a, 'attackCost'));
      if (!copied && list.length) throw new BattleError(en`Pick one of your opponent's attacks to copy.`);
      if (!copied) {
        this.log(en`${name} uses ${atk.name}.`);
        this.log(en`There's no attack to copy.`);
        return fizzle();
      }
      this.log(en`${name} uses ${atk.name}, copying ${copied.name}.`);
      if (!copier.copy.free && !canPay(this.kiOf(a), copied.cost)) {
        this.log(en`It doesn't have the ki for that attack, so nothing happens.`);
        return fizzle();
      }
      atk = copied;
    } else {
      this.log(en`${name} uses ${atk.name}.`);
    }
    const pick = this.attackTargets(atk);
    if (pick && (target === undefined || !pick.uids.includes(target))) throw new BattleError(en`Pick a yokai for this attack.`);
    if (a.conditions.includes('confused') && this.roll({ die: 'd6', min: 1, max: 3 }, en`Confused: the attack fails`, side, undefined, true)) return fizzle();
    const falter = this.alwaysOn(a, 'falter')[0]?.e;
    if (falter?.k === 'falter') {
      // The dice show it the attacker's way round, as with "this attack does nothing".
      const works = flipRoll(falter.roll);
      if (works ? !this.roll(works, en`The attack works`, side, undefined, true) : this.roll(falter.roll, en`The attack fails`, side, undefined, true)) {
        this.log(en`The attack does nothing.`);
        return fizzle();
      }
    }
    if (copier?.roll && !this.roll(copier.roll, en`The attack works`)) {
      this.log(en`The attack does nothing.`);
      return fizzle();
    }
    a.attacks = (a.attacks ?? 0) + 1;
    me.used.push({ turn: s.turn, attack: atk.id });
    if (a.conditions.includes('bleeding')) {
      a.damage += BLEED;
      this.log(en`${name} is Bleeding: it takes ${BLEED} damage for attacking.`);
    }
    const more = me.morePoints.filter((m) => this.called(a, m.names)).reduce((n, m) => n + m.n, 0);
    this.queue({ t: 'knocksOut', side, uid: a.uid }, { t: 'knockOuts', attack: true, ...(more ? { more: { uid: s.players[other(side)].active!.uid, n: more } } : {}) }, { t: 'endTurn' });
    const first = atk.effects.flatMap((e) => (e.k === 'first' ? e.then : []));
    this.queue({ t: 'attack', attack: atk, target });
    if (first.length) this.queue({ t: 'effects', effects: first, ctx: { side, as: 'attack', self: a.uid, foe: s.players[other(side)].active!.uid, attack: atk.id } });
  }

  /** Works out an attack's damage and does it; the triggers it set off and its other effects come next. */
  private resolveAttack(side: Side, atk: AttackDef, target?: number) {
    const s = this.state;
    const me = s.players[side];
    const opp = s.players[other(side)];
    const A = me.active!;
    const D = opp.active!;
    const ctx = { damage: atk.damage, nothing: false, after: [] as Effect[], snipe: null as number | null, hits: new Map<number, number>(), pierce: { weakness: false, effects: false } };
    // The dice come before the damage. A condition it has now may be gone by the time the attack's effects
    // come (the hit breaks ice or sets off a reaction, a trigger, an earlier effect): then the roll counts.
    const mayChange = D.conditions.includes('frozen') || this.reactions(A, D).some((r) => r.cures) || this.alwaysOn(D, 'when').some(({ e }) => e.k === 'when' && e.on === 'damaged');
    const skips = (e: Extract<Effect, { k: 'onRoll' | 'rollTable' }>) => !mayChange && !ctx.after.length && this.pointless(e, A, D);
    const run = (effects: Effect[]) => {
      for (const e of effects) {
        if (ctx.nothing) return;
        switch (e.k) {
          case 'onRoll': {
            if (skips(e)) break;
            // "On 1–3, this attack does nothing": the dice show it the attacker's way round, as
            // what the attack needs (4–6), so a success on screen is always good news.
            const flip = !e.else?.length && e.then.some((x) => x.k === 'nothing') ? flipRoll(e.roll) : null;
            if (flip) {
              if (!this.roll(flip, en`The attack works`)) run(e.then);
            } else run(this.roll(e.roll, en`Success`) ? e.then : (e.else ?? []));
            break;
          }
          case 'rollTable':
            if (skips(e)) break;
            run(this.rollTable(e, side));
            break;
          case 'nothing':
            ctx.nothing = true;
            break;
          case 'if':
            run(this.test(side, e.test, A.uid) ? e.then : (e.else ?? []));
            break;
          case 'per':
            run(scaled(e.then, this.count(side, e.count, A.uid)));
            break;
          case 'eachRoll':
            run(this.rollEach(e, side, A.uid, atk.id));
            break;
          case 'omikuji':
            run(e.by[this.drawOmikuji(side, A.uid)]);
            break;
          case 'pushedDamage':
            if (s.done.luck === undefined || s.done.luck === null) ctx.nothing = true;
            else ctx.damage = s.done.luck;
            break;
          case 'contest': {
            const won = this.contest(side, e.die);
            run(won > 0 ? e.then : won < 0 ? (e.else ?? []) : []);
            break;
          }
          case 'pierce':
            ctx.pierce.weakness ||= !!e.weakness;
            ctx.pierce.effects ||= !!e.effects;
            break;
          case 'extraKi':
            if (this.kiOf(A).filter((k) => k === e.element).length - atk.cost.filter((k) => k === e.element).length >= e.extra) run(e.then);
            break;
          // Done already, or only about when it can be used.
          case 'first':
          case 'needs':
          case 'altCost':
            break;
          case 'bonus':
            ctx.damage += e.n;
            break;
          case 'damage':
            ctx.damage = e.n;
            break;
          case 'perRoll': {
            const hits = this.rollTogether(e.roll, e.dice + this.moreDice(A, atk.id), en`×${e.per}`);
            ctx.damage = e.per * hits;
            if (e.min !== undefined && hits >= e.min) run(e.then ?? []);
            break;
          }
          case 'weightedDie':
            ctx.damage = this.rollWeighted(A, atk.id, e, side);
            break;
          case 'daruma':
            if (this.rollDaruma(A, atk.id, e, side)) ctx.damage += e.n;
            break;
          case 'tanukiDie':
            run(this.rollTanuki(e, side));
            break;
          case 'rollUntilFail': {
            let hits = 0;
            while (hits < 50 && this.roll(e.roll, en`+${e.per}`)) hits++;
            ctx.damage = e.per * hits;
            break;
          }
          case 'extraKiBonus': {
            const have = this.kiOf(A).filter((k) => k === e.element).length;
            const need = atk.cost.filter((k) => k === e.element).length;
            if (have - need >= e.extra) ctx.damage += e.bonus;
            break;
          }
          case 'allRoll':
            if (this.rollTogether(e.roll, e.dice, en`+${e.n}`, (hits) => hits + 1 === e.dice) === e.dice) ctx.damage += e.n;
            break;
          case 'randomHits':
            for (let i = 0, hits = e.times + this.moreHits(A, atk.id); i < hits; i++) {
              const all = this.inPlay(other(side));
              const hit = all[randInt(s, all.length)];
              if (hit === D) ctx.damage += e.n;
              else ctx.hits.set(hit.uid, (ctx.hits.get(hit.uid) ?? 0) + e.n);
            }
            break;
          case 'snipe':
            // At the Active: normal damage (boosts, weakness). At the Bench: just n.
            if (target === D.uid) ctx.damage += e.n;
            else ctx.snipe = e.n;
            break;
          default:
            ctx.after.push(e);
        }
      }
    };
    run(atk.effects);
    if (ctx.nothing) {
      this.log(en`The attack does nothing.`);
      return this.queue({ t: 'beat', beat: 'hit' });
    }
    if (ctx.snipe !== null) {
      this.hitOff(this.find(other(side), target!)!, ctx.snipe, atk.id);
    }
    for (const [uid, n] of ctx.hits) this.hitOff(this.find(other(side), uid)!, n, atk.id);
    const shielded = D.protectedUntil >= s.turn;
    const name = this.yokaiOf(D).name;
    if (shielded) this.log(ctx.pierce.effects ? en`${name} is protected: the attack only does damage to it.` : en`${name} is protected: the attack does nothing to it.`);
    const dealt = ctx.damage > 0 && (!shielded || ctx.pierce.effects) ? this.hitActive(side, atk, ctx.damage, ctx.pierce) : 0;
    this.queue(...(dealt > 0 ? this.fire('damaged', D, { foe: A, dealt }) : []), { t: 'attackEffects', effects: ctx.after, ctx: { side, as: 'attack', self: A.uid, foe: D.uid, target, dealt, attack: atk.id }, shielded });
  }

  /**
   * An attack's damage to the opponent's Active once boosts, weakness, conditions and armor are counted,
   * before anything that rolls or is used up (ward). Changes nothing: the hit and its preview share it.
   */
  private struck(side: Side, atk: { id: string }, damage: number, pierce: { weakness?: boolean; effects?: boolean } = {}) {
    const s = this.state;
    const me = s.players[side];
    const A = me.active!;
    const D = s.players[other(side)].active!;
    const attacker = this.yokaiOf(A);
    const defender = this.yokaiOf(D);
    let dmg = damage + me.boostAll + this.attackPower(A, atk);
    for (const b of me.boostNamed) if (this.called(A, b.names)) dmg += b.n;
    const weak = !pierce.weakness && defender.weakness !== null && this.is(A, defender.weakness) && (pierce.effects || !this.has(D, 'noWeakness'));
    const baseWeakness = attacker.weaknessBonus ?? this.rules.weaknessBonus;
    const doubled = weak && this.doublesWeakness(A);
    if (weak) dmg += baseWeakness * (doubled ? 2 : 1);
    if (A.weaken && A.weaken.until >= s.turn) dmg -= A.weaken.n;
    if (A.conditions.includes('afraid')) dmg -= FEAR;
    if (dmg > 0 && D.conditions.includes('afflicted')) dmg += AFFLICTION;
    const reactions = this.reactions(A, D);
    for (const r of reactions) dmg += r.bonus ?? 0;
    if (!pierce.effects) {
      if (D.reduce && D.reduce.until >= s.turn) dmg -= D.reduce.n;
      dmg -= this.armor(D, A);
    }
    dmg = Math.max(0, dmg);
    const none = dmg > 0 && !pierce.effects && this.untouched(D, A, dmg);
    return { A, D, defender, dmg: none ? 0 : dmg, none, weak, weaknessBonus: baseWeakness * (doubled ? 2 : 1), reactions };
  }

  /** The element reactions (BattleRules.reactions) this attacker sets off on this defender. */
  private reactions(A: InPlay, D: InPlay) {
    return (this.rules.reactions ?? []).filter((r) => D.conditions.includes(r.condition) && this.is(A, r.element));
  }

  /**
   * What this attack of `side`'s Active would do to the opponent's Active now, for the attack button: its
   * printed damage with everything above counted. What its own text adds (dice, "+30 if…") is left out.
   * Null when there's nothing to show (no printed damage, or no Active on either side).
   */
  previewDamage(side: Side, atk: { id: string; damage: number }): number | null {
    const s = this.state;
    if (!atk.damage || !s.players[side].active || !s.players[other(side)].active) return null;
    return this.struck(side, atk, atk.damage).dmg;
  }

  /** An attack's damage to the opponent's Active, with boosts, weakness and armor. Returns what it did. */
  private hitActive(side: Side, atk: { id: string }, damage: number, pierce: { weakness?: boolean; effects?: boolean } = {}): number {
    const s = this.state;
    const { D, defender, none, weak, weaknessBonus, dmg: struck, reactions } = this.struck(side, atk, damage, pierce);
    for (const r of none ? [] : reactions) {
      this.log(r.bonus ? en`${r.element} meets ${title(r.condition)}: +${r.bonus} damage.` : en`${r.element} meets ${title(r.condition)}.`);
    }
    let dmg = struck;
    if (!none && !pierce.effects) dmg = this.warded(D, dmg);
    D.damage += dmg;
    if (dmg) D.struckTurn = s.turn;
    if (dmg) this.thaw(D);
    for (const r of none ? [] : reactions) if (r.cures && D.conditions.includes(r.condition)) this.recoverFrom(D, r.condition);
    this.log(none ? en`The attack does no damage to ${defender.name}.` : weak ? en`${defender.name} takes ${dmg} damage (weak to ${defender.weakness}: +${weaknessBonus}).` : en`${defender.name} takes ${dmg} damage.`);
    if (!pierce.effects) this.endure(D, dmg);
    return dmg;
  }

  /** What an attack does besides damage. Yokai change places last, once the hit has been seen. */
  private attackEffects({ effects, ctx, shielded }: Extract<Job, { t: 'attackEffects' }>) {
    const D = this.find(other(ctx.side), ctx.foe!)!;
    const onDefender = new Set<Effect['k']>(['condition', 'randomCondition', 'sealAttack', 'defenderCantAttack', 'defenderCantRetreat', 'discardDefenderKi', 'weakenNextTurn', 'switchOpponent', 'shuffleAway', 'pullIn', 'knockOutFoe', 'setHp', 'returnNewestClear']);
    const moving = new Set<Effect['k']>(['switchOpponent', 'switchSelf', 'shuffleAway', 'shuffleSelf', 'pullIn']);
    const moves = (e: Effect): boolean => moving.has(e.k) || (e.k === 'choose' ? e.then.some(moves) : e.k === 'chooseOne' && e.options.some((o) => o.then.some(moves)));
    const veil = this.has(D, 'veil');
    const aimed = (e: Effect): boolean =>
      e.k === 'lasting' ? e.on.side === 'theirs' && !e.live
      : e.k === 'chooseOne' ? e.options.every((o) => o.then.some(aimed))
      : e.k === 'choose' ? e.then.some((x) => x.k === 'pullIn')
      : e.k === 'discardKi' || e.k === 'stripGear' ? e.on.side === 'theirs' && e.on.spot === 'active'
      : e.k === 'changeKi' ? !e.next
      : onDefender.has(e.k) && !(e.k === 'condition' && e.to === 'self');
    const blocks = (e: Effect) => (shielded || !!veil) && aimed(e);
    if (!shielded && veil && effects.some(blocks)) this.log(en`${this.def(veil).name} shields ${this.yokaiOf(D).name} from the attack's effect.`);
    const left = effects.filter((e) => !blocks(e));
    this.queue(
      { t: 'effects', effects: left.filter((e) => !moves(e)), ctx },
      { t: 'beat', beat: 'hit' },
      { t: 'effects', effects: left.filter(moves), ctx: { ...ctx, as: 'move' } },
    );
  }

  /** Damage from an attack (AttackDef.id) to a yokai that isn't the one being attacked: no weakness, and only the boosts that are for any yokai (power's `all`). */
  private hitOff(ip: InPlay, n: number, attack = '') {
    const name = this.yokaiOf(ip).name;
    if (ip.protectedUntil >= this.state.turn) return this.log(en`${name} is protected: nothing happens to it.`);
    const by = this.state.players[this.state.current].active;
    if (by && this.sideOf(ip) !== this.state.current) n += this.attackPower(by, { id: attack }, true);
    let dmg = Math.max(0, n - this.armor(ip, by));
    if (dmg && this.untouched(ip, by, dmg)) return this.log(en`The attack does no damage to ${name}.`);
    dmg = this.warded(ip, dmg);
    ip.damage += dmg;
    this.log(en`${name} takes ${dmg} damage.`);
    if (dmg) this.thaw(ip);
    this.endure(ip, dmg);
  }

  /** The end of an attack that moves yokai around. A defender that's knocked out stays to be knocked out. */
  private attackMove(e: Effect, ctx: EffectContext) {
    const { side, target } = ctx;
    const s = this.state;
    const me = s.players[side];
    const opp = s.players[other(side)];
    if (e.k === 'switchSelf') {
      const to = me.bench.find((ip) => ip.uid === target) ?? me.bench[0];
      const A = me.active;
      if (!to || !A) return;
      this.swapIn(me, to);
      this.log(en`${this.yokaiOf(A).name} changes places with ${this.yokaiOf(to).name}.`);
      return;
    }
    if (e.k === 'shuffleSelf') {
      const A = me.active;
      if (!A || A.uid !== ctx.self || A.damage >= this.maxHp(A)) return;
      me.active = null;
      me.deck.push(A.card, ...A.clears, ...A.gear);
      me.kiPile.push(...this.keptKi(A));
      shuffle(s, me.deck);
      this.log(en`${this.yokaiOf(A).name} is shuffled into ${me.name}'s deck.`);
      return;
    }
    // Something a choice led to.
    if (e.k !== 'shuffleAway' && e.k !== 'switchOpponent' && e.k !== 'pullIn') return this.attackAfter(e, ctx);
    const D = opp.active;
    if (!D || D.damage >= this.maxHp(D)) return;
    if (e.k === 'pullIn') this.abilityEffect(e, ctx);
    else if (e.k === 'shuffleAway') {
      const { name } = this.yokaiOf(D);
      opp.active = null;
      (e.to === 'hand' ? opp.hand : e.to === 'discard' ? opp.discard : opp.deck).push(D.card, ...D.clears);
      opp.kiPile.push(...this.keptKi(D));
      opp.discard.push(...D.gear);
      if (!e.to) shuffle(s, opp.deck);
      this.log(e.to === 'hand' ? en`${name} goes back to ${opp.name}'s hand.` : e.to === 'discard' ? en`${name} is discarded from play.` : en`${name} is shuffled into ${opp.name}'s deck.`);
    } else if (opp.bench.length) {
      // With no Active, knockOuts asks for a new one.
      this.leaveActive(D);
      opp.bench.push(D);
      opp.active = null;
      this.log(en`${this.yokaiOf(D).name} is pulled back to ${opp.name}'s Bench.`);
    }
  }

  /** An ability's effects: the ones about this yokai or its pick here, the rest as an Item's. */
  private abilityEffect(e: Effect, ctx: EffectContext) {
    const { side } = ctx;
    const me = this.state.players[side];
    const opp = this.state.players[other(side)];
    /** The yokai it's written on; for an Item or Supply, the Active. */
    const own = (ctx.self === undefined ? me.active : this.find(side, ctx.self)) ?? undefined;
    switch (e.k) {
      case 'condition': {
        const ip = e.to === 'self' ? own : opp.active;
        if (ip) this.inflict(ip, e.c, e);
        break;
      }
      case 'randomCondition': {
        const ip = opp.active;
        const left = e.from.filter((c) => !ip?.conditions.includes(c));
        if (ip && left.length) this.inflict(ip, left[randInt(this.state, left.length)]);
        break;
      }
      case 'cureFoe':
        if (opp.active?.conditions.includes(e.c)) this.recoverFrom(opp.active, e.c);
        break;
      case 'doom': {
        const foe = opp.active;
        if (!foe) break;
        const face = this.noted(rollFaces(this.state, e.die), e.die, side).reduce((a, b) => a + b, 0);
        this.show({ text: en`🎲 Doom ${e.die}: ${face}.`, rolls: [{ who: side, die: e.die, faces: [face], what: en`Doom` }] });
        foe.doom = { left: face, n: e.n, die: e.die };
        this.log(en`A Doom die showing ${face} sits on ${this.yokaiOf(foe).name}.`);
        break;
      }
      case 'contest': {
        const won = this.contest(side, e.die);
        const then = won > 0 ? e.then : won < 0 ? (e.else ?? []) : [];
        if (then.length) this.queue({ t: 'effects', effects: then, ctx });
        break;
      }
      case 'passConditions': {
        const foe = opp.active;
        if (!own || !foe || !own.conditions.length) break;
        const list = [...own.conditions];
        const how = { poison: own.poison, wake: own.wake };
        this.log(en`${this.yokaiOf(own).name} throws its conditions onto ${this.yokaiOf(foe).name}.`);
        for (const c of list) this.cure(own, c);
        for (const c of list) this.inflict(foe, c, c === 'poisoned' && how.poison ? { poison: how.poison } : c === 'asleep' && how.wake && how.wake > 1 ? { wake: how.wake } : {});
        break;
      }
      case 'cureSelf':
        if (!own) break;
        own.conditions = [];
        this.log(en`${this.yokaiOf(own).name} recovers from all conditions.`);
        break;
      case 'cureRandom':
        if (me.active) this.cureOne(me.active);
        break;
      case 'lasting':
        this.giveLasting(e, ctx);
        break;
      case 'sealAttack': {
        const rows = opp.active ? this.rowsOf(opp.active) : [];
        if (rows.length) this.giveLasting({ k: 'lasting', on: { side: 'theirs', spot: 'active' }, for: 'foeTurn', then: [{ k: 'noAttack', attack: rows[randInt(this.state, rows.length)].id }] }, ctx);
        break;
      }
      case 'markSpot': {
        const ip = this.find(other(side), ctx.target ?? opp.active!.uid);
        if (!ip) break;
        opp.marks.push({ spot: ip === opp.active ? 'active' : ip.uid, turn: this.nextTurnOf(other(side)), effects: e.then, card: ctx.from ?? own!.card });
        this.log(ip === opp.active ? en`${opp.name}'s Active spot is marked.` : en`${this.yokaiOf(ip).name}'s spot on the Bench is marked.`);
        break;
      }
      case 'protect':
        if (!own) break;
        own.protectedUntil = this.nextTurnOf(other(side));
        this.log(en`${this.yokaiOf(own).name} is protected from attacks next turn.`);
        break;
      case 'attachKiSelf':
      case 'attachKiActive': {
        const ip = e.k === 'attachKiSelf' ? this.find(side, ctx.self!) : me.active;
        if (!ip || !this.fromWell(ip, e.element)) break;
        this.log(en`${this.yokaiOf(ip).name} gets a ${e.element} ki.`);
        break;
      }
      case 'healEach':
        for (const ip of this.inPlay(side)) if (ip.damage) this.heal(ip, e.n);
        break;
      case 'abilityHit': {
        const ip = this.anyone(ctx.target);
        if (!ip) break;
        this.abilityDamage(side, ip, e.n);
        this.queue({ t: 'beat', beat: 'hit' }, ...this.settle());
        break;
      }
      case 'hitFoe':
        if (!opp.active) break;
        opp.active.damage += e.n;
        this.log(en`${this.yokaiOf(opp.active).name} takes ${e.n} damage.`);
        this.queue({ t: 'beat', beat: 'hit' }, ...this.settle());
        break;
      // Not an attack's damage, so nothing that stops attacks stops it.
      case 'hitGroup':
        for (const ip of this.group(side, e.on, ctx.self, ctx.target)) this.abilityDamage(side, ip, e.n);
        this.queue(...this.settle());
        break;
      case 'selfDamage':
        if (!own) break;
        own.damage += e.n;
        this.log(en`${this.yokaiOf(own).name} takes ${e.n} damage.`);
        this.queue(...this.settle());
        break;
      case 'healSelf':
        if (own) this.heal(own, e.n);
        break;
      case 'healLater': {
        if (!own) break;
        const turn = this.nextTurnOf(this.sideOf(own)) + 2 * (e.turns - 1);
        (own.regen ??= []).push({ n: e.n, turn, card: ctx.from ?? own.card });
        this.log(e.turns === 1 ? en`${this.yokaiOf(own).name} will heal ${e.n} at the end of its next turn.` : en`${this.yokaiOf(own).name} will heal ${e.n} in ${e.turns} turns.`);
        break;
      }
      case 'discardDefenderKi':
        if (opp.active) this.loseKi(opp, opp.active);
        break;
      case 'gatherKi': {
        const to = e.to === 'self' ? own : e.to === 'foe' ? opp.active : me.active;
        if (!to) break;
        const from = this.group(side, e.on, ctx.self, ctx.target).filter((ip) => ip !== to);
        const kinds = from.length === 1 && e.n === 1 && !e.element && !e.random ? [...new Set(from[0].ki)] : [];
        if (kinds.length > 1) this.queue({ t: 'effects', effects: [{ k: 'chooseOne', options: kinds.map((element) => ({ label: element, then: [{ ...e, element }] })) }], ctx });
        else this.kiMoves(from.flatMap((ip) => this.takeKi(ip, e)), to);
        break;
      }
      case 'willKi': {
        const to = this.anyone(ctx.target);
        if (to) this.kiMoves((e.ki ?? []).map((k) => ({ k, temp: false })), to);
        break;
      }
      case 'pileKi': {
        const to = e.to === 'self' ? own : e.to === 'target' ? this.anyone(ctx.target) : me.active;
        for (let i = 0; to && i < (e.n ?? 1); i++) {
          const can = me.kiPile.flatMap((k, at) => (!e.element || k === e.element ? [at] : []));
          if (!can.length) break;
          const [k] = me.kiPile.splice(can[randInt(this.state, can.length)], 1);
          this.addKi(to, k);
          this.log(en`${this.yokaiOf(to).name} gets a ${k} ki.`);
        }
        break;
      }
      case 'spreadPile': {
        const used = e.used ?? [];
        const kinds = [...new Set(me.kiPile)].filter((k) => !used.includes(k));
        if (!e.n || !kinds.length) break;
        const give = (element: string): Effect[] => [
          { k: 'choose', pick: { of: 'yokai', group: e.on }, then: [{ k: 'pileKi', to: 'target', element }] },
          { ...e, n: e.n - 1, used: [...used, element] },
        ];
        this.queue({ t: 'effects', effects: kinds.length > e.n ? [{ k: 'chooseOne', options: kinds.map((k) => ({ label: k, then: give(k) })) }] : give(kinds[0]), ctx });
        break;
      }
      case 'moveDamage': {
        const to = e.to === 'foe' ? opp.active : own;
        if (!to) break;
        for (const ip of this.group(side, e.on, ctx.self, ctx.target)) {
          const n = ip === to ? 0 : Math.min(ip.damage, e.n ?? ip.damage);
          if (!n) continue;
          ip.damage -= n;
          to.damage += n;
          this.log(en`${n} damage moves from ${this.yokaiOf(ip).name} to ${this.yokaiOf(to).name}.`);
        }
        this.queue(...this.settle());
        break;
      }
      case 'switchIn':
      case 'switchSelf': {
        const to = e.k === 'switchIn' ? own : this.anyone(ctx.target);
        const old = me.active;
        if (!old || !to || !me.bench.includes(to)) break;
        this.swapIn(me, to);
        this.log(en`${this.yokaiOf(old).name} changes places with ${this.yokaiOf(to).name}.`);
        break;
      }
      case 'endTurn':
        this.log(en`${me.name}'s turn ends.`);
        this.queue({ t: 'endTurn' });
        break;
      case 'showCards':
        this.showCards(ctx, e.to);
        break;
      case 'wellKi': {
        const ip = e.self ? own : this.anyone(ctx.target);
        if (!ip || !e.n) break;
        const element = e.element ?? (e.from ? e.from[randInt(this.state, e.from.length)] : this.randomKi(me));
        if (this.fromWell(ip, element, e.n)) this.log(e.n === 1 && element === ANY ? en`${this.yokaiOf(ip).name} gets an Any ki.` : e.n === 1 ? en`${this.yokaiOf(ip).name} gets a ${element} ki.` : en`${this.yokaiOf(ip).name} gets ${e.n} ${element} ki.`);
        break;
      }
      case 'tempKi': {
        const ip = e.to === 'self' ? own : me.active;
        if (!ip) break;
        for (let i = 0; i < e.n; i++) {
          this.addKi(ip, e.element, true);
          this.log(en`${this.yokaiOf(ip).name} gets a temporary ${e.element} ki.`);
        }
        break;
      }
      case 'giveKi': {
        const from = e.fromBefore ? this.anyone(ctx.before) : own;
        const to = this.anyone(ctx.target);
        if (!from || !to) break;
        this.kiMoves(this.takeKi(from, e), to);
        break;
      }
      case 'clearSelf': {
        const to = e.target ? this.anyone(ctx.target) : own;
        const list = to ? me.deck.flatMap((id, i) => {
          const d = this.def(id);
          return d.kind === 'clear' && this.clearLine(d, to) ? [{ d, i }] : [];
        }) : [];
        if (to && list.length) {
          const { d, i } = list[randInt(this.state, list.length)];
          me.deck.splice(i, 1);
          this.putClear(me, d, to);
        } else this.log(en`No Clear card found.`);
        shuffle(this.state, me.deck);
        break;
      }
      case 'healGroup':
        for (const ip of this.group(side, e.on, ctx.self, ctx.target)) if (ip.damage) this.heal(ip, e.n);
        break;
      case 'discardKi':
        for (let i = 0; i < e.n; i++) {
          const all = this.group(side, e.on, ctx.self, ctx.target).flatMap((ip) => ip.ki.flatMap((k, at) => (!e.element || k === e.element ? [{ ip, at }] : [])));
          if (!all.length) break;
          const { ip, at } = all[randInt(this.state, all.length)];
          this.loseKi(this.state.players[this.sideOf(ip)], ip, at);
        }
        break;
      case 'stripGear':
        for (const ip of this.group(side, e.on, ctx.self, ctx.target)) {
          const p = this.state.players[this.sideOf(ip)];
          if (e.one && ip.gear.length > 1) {
            this.queue({ t: 'effects', effects: [{ k: 'chooseOne', options: [...new Set(ip.gear)].map((id) => ({ label: this.def(id).name, then: [{ k: 'stripGear', on: e.on, only: id }] })) }], ctx });
            continue;
          }
          if (e.to === 'hand') {
            for (const id of ip.gear.splice(0)) {
              const full = p.hand.length >= this.rules.handLimit;
              (full ? p.discard : p.hand).push(id);
              this.log(full ? en`${this.yokaiOf(ip).name}'s ${this.def(id).name} is discarded.` : en`${this.yokaiOf(ip).name}'s ${this.def(id).name} goes back to ${p.name}'s hand.`);
            }
            continue;
          }
          if (e.to !== 'deck') {
            this.dropGear(p, ip, e.only);
            continue;
          }
          for (const id of ip.gear.splice(0)) {
            p.deck.push(id);
            shuffle(this.state, p.deck);
            this.log(en`${this.yokaiOf(ip).name}'s ${this.def(id).name} is shuffled into ${p.name}'s deck.`);
          }
        }
        // They may have been held up by that Gear's HP.
        this.queue(...this.settle());
        break;
      case 'discardYokai': {
        const ip = this.anyone(ctx.target);
        if (!ip) break;
        this.removeFromPlay(this.sideOf(ip), ip);
        this.state.done.yokai++;
        this.log(en`${this.yokaiOf(ip).name} is discarded from play.`);
        this.queue(...this.settle());
        break;
      }
      case 'takeBack': {
        const ip = this.anyone(ctx.target);
        if (!ip) break;
        const p = this.state.players[this.sideOf(ip)];
        const { name } = this.yokaiOf(ip);
        if (p.active === ip) p.active = null;
        else p.bench = p.bench.filter((x) => x !== ip);
        p.kiPile.push(...this.keptKi(ip));
        if (e.to === 'hand') {
          p.hand.push(ip.card, ...ip.clears);
          p.discard.push(...ip.gear);
          this.log(en`${name} goes back to ${p.name}'s hand.`);
        } else {
          p.deck.push(ip.card, ...ip.clears, ...ip.gear);
          shuffle(this.state, p.deck);
          this.log(en`${name} is shuffled into ${p.name}'s deck.`);
        }
        // If it was the Active, its player picks another.
        this.queue(...this.settle());
        break;
      }
      case 'knockOutFoe':
        if (!opp.active) break;
        opp.active.damage = Math.max(opp.active.damage, this.maxHp(opp.active));
        this.queue(...this.settle());
        break;
      case 'setHp': {
        const ip = opp.active;
        if (!ip) break;
        const left = this.hpLeft(ip);
        const to = Math.min(left, e.n ?? Math.floor(left / 20) * 10);
        ip.damage += left - to;
        this.log(en`${this.yokaiOf(ip).name} has ${to} HP left.`);
        this.queue(...this.settle());
        break;
      }
      case 'changeKi': {
        const to = e.to[randInt(this.state, e.to.length)];
        if (e.next) {
          opp.nextKi = to;
          this.log(en`${opp.name}'s next ki will be ${to}.`);
        } else if (opp.active?.ki.length) {
          const { ki } = opp.active;
          const at = randInt(this.state, ki.length);
          this.log(en`A ${ki[at]} ki on ${this.yokaiOf(opp.active).name} becomes ${to} ki.`);
          ki[at] = to;
        }
        break;
      }
      case 'lockCards':
        opp.locks.push({ kinds: e.kinds, until: this.nextTurnOf(other(side)) });
        this.log(e.kinds.includes('clear') ? en`${opp.name} can't play Clear cards next turn.` : e.kinds.length > 1 ? en`${opp.name} can't play Items, Supplies or Gear next turn.` : en`${opp.name} can't play Items next turn.`);
        break;
      case 'pullIn': {
        const ip = opp.bench.find((x) => x.uid === ctx.target)!;
        this.swapIn(opp, ip);
        this.log(en`${this.yokaiOf(ip).name} is pulled into the Active spot.`);
        break;
      }
      default:
        this.trainerEffect(e, ctx);
    }
  }

  /** What a trigger does (`when`): to its own yokai or the other one here, the rest as an ability's. */
  private triggerEffect(e: Effect, ctx: EffectContext) {
    const self = this.find(ctx.side, ctx.self!);
    const foe = ctx.foe === undefined ? undefined : this.find(other(ctx.side), ctx.foe);
    switch (e.k) {
      case 'hitFoe':
        if (!foe) break;
        foe.damage += e.n;
        this.log(
          ctx.on === 'damaged' && self
            ? en`${this.yokaiOf(self).name} hits back: ${this.yokaiOf(foe).name} takes ${e.n} damage.`
            : en`${this.yokaiOf(foe).name} takes ${e.n} damage from ${this.def(ctx.from!).name}.`,
        );
        break;
      case 'condition': {
        const ip = e.to === 'self' ? self : foe;
        if (ip) this.inflict(ip, e.c, e);
        break;
      }
      case 'knockOutFoe':
        if (!foe) break;
        foe.damage = Math.max(foe.damage, this.maxHp(foe));
        this.queue(...this.settle());
        break;
      case 'faint':
        if (!self) break;
        self.damage = Math.max(self.damage, this.maxHp(self));
        this.log(en`${this.yokaiOf(self).name}'s time is up.`);
        break;
      case 'discardThis':
        if (self?.gear.includes(ctx.from!)) this.dropGear(this.state.players[ctx.side], self, ctx.from);
        break;
      default:
        this.abilityEffect(e, ctx);
    }
  }

  private attackAfter(e: Effect, ctx: EffectContext) {
    const { side, target, dealt = 0 } = ctx;
    const s = this.state;
    const me = s.players[side];
    const opp = s.players[other(side)];
    const A = me.active!;
    const D = opp.active;
    switch (e.k) {
      case 'strike': {
        const ip = this.anyone(target);
        if (!ip) break;
        if (ip !== D) this.hitOff(ip, e.n, ctx.attack);
        else if (D.protectedUntil >= s.turn) this.log(en`${this.yokaiOf(D).name} is protected: nothing happens to it.`);
        else {
          const hit = this.hitActive(side, { id: ctx.attack ?? '' }, e.n);
          if (hit) this.queue(...this.fire('damaged', D, { foe: A, dealt: hit }));
        }
        // After yokai changed places, it's a hit of its own to see.
        if (ctx.as === 'move') this.queue({ t: 'beat', beat: 'hit' });
        break;
      }
      case 'returnNewestClear':
        if (D?.clears.length) {
          const id = D.clears.pop()!;
          // Its Weighted Die or Daruma Die goes with it: put on again, it starts over.
          for (const a of (this.def(id) as ClearDef).attacks) {
            delete D.weighted?.[a.id];
            delete D.eyes?.[a.id];
          }
          opp.hand.push(id);
          this.log(en`${this.yokaiOf(D).name}'s newest Clear card goes to ${opp.name}'s hand.`);
        }
        break;
      case 'secondAttack': {
        const at = s.todo.findIndex((job) => job.t === 'knockOuts');
        const job: Job = { t: 'secondAttack', side, n: e.n, attack: ctx.attack ?? '' };
        s.todo.splice(at < 0 ? s.todo.length : at + 1, 0, job);
        break;
      }
      case 'hitGroup':
        for (const ip of this.group(side, e.on, ctx.self, target)) this.hitOff(ip, e.n, ctx.attack);
        break;
      case 'spread':
        // After the knock-out, once the new Active is in.
        if (D && D.uid === ctx.foe && dealt && D.damage >= this.maxHp(D) && D.conditions.includes(e.c)) {
          const at = s.todo.findIndex((job) => job.t === 'knockOuts');
          s.todo.splice(at < 0 ? s.todo.length : at + 1, 0, { t: 'effects', effects: [{ k: 'condition', c: e.c }], ctx: { side, as: 'ability' } });
        }
        break;
      case 'ifKnockedOut':
        if (D && D.uid === ctx.foe && dealt && D.damage >= this.maxHp(D)) this.queue({ t: 'effects', effects: e.then, ctx });
        break;
      case 'discardOwnKi':
        for (let i = 0; i < e.n; i++) {
          const at = e.element === ANY ? A.ki.length - 1 : A.ki.lastIndexOf(e.element);
          if (at < 0) continue;
          s.done.ki.push(...this.discardOff(me, A, at));
        }
        this.log(e.element === ANY ? en`${this.yokaiOf(A).name} discards ${e.n} ki.` : en`${this.yokaiOf(A).name} discards ${e.n} ${e.element} ki.`);
        break;
      case 'selfDamage':
        A.damage += e.n;
        this.log(en`${this.yokaiOf(A).name} takes ${e.n} damage itself.`);
        break;
      case 'healSelf':
        this.heal(A, e.n);
        break;
      case 'defenderCantAttack':
        if (D) {
          D.cantAttackUntil = s.turn + 1;
          this.log(en`${this.yokaiOf(D).name} can't attack next turn.`);
        }
        break;
      case 'defenderCantRetreat':
        if (D) {
          D.cantRetreatUntil = s.turn + 1;
          this.log(en`${this.yokaiOf(D).name} can't retreat next turn.`);
        }
        break;
      case 'benchSpread': {
        const n = e.n + this.attackPower(A, { id: ctx.attack ?? '' }, true);
        for (const ip of opp.bench) {
          let dmg = Math.max(0, n - this.armor(ip, A));
          if (ip.protectedUntil >= s.turn || (dmg && this.untouched(ip, A, dmg))) {
            this.log(en`The attack does no damage to ${this.yokaiOf(ip).name}.`);
            continue;
          }
          dmg = this.warded(ip, dmg);
          ip.damage += dmg;
          this.endure(ip, dmg);
        }
        if (opp.bench.length) this.log(en`Each of ${opp.name}'s Benched yokai takes ${n} damage.`);
        break;
      }
      case 'noSupplyNextTurn':
        opp.noSupplyUntil = s.turn + 1;
        this.log(en`${opp.name} can't play Supply cards next turn.`);
        break;
      case 'reduceNextTurn':
        A.reduce = { n: e.n, until: s.turn + 1 };
        this.log(en`${this.yokaiOf(A).name} takes ${e.n} less damage next turn.`);
        break;
      case 'discardAllKi':
        s.done.ki.push(...this.discardOff(me, A, 0, A.ki.length));
        this.log(en`${this.yokaiOf(A).name} discards all its ki.`);
        break;
      case 'snipeBench': {
        const ip = opp.bench.find((x) => x.uid === target) ?? opp.bench[0];
        if (ip) this.hitOff(ip, e.n, ctx.attack);
        break;
      }
      case 'hitOwnBench': {
        const ip = me.bench.find((x) => x.uid === target) ?? me.bench[0];
        if (ip) this.hitOff(ip, e.n);
        break;
      }
      case 'drain':
        this.heal(A, dealt);
        break;
      case 'weakenNextTurn':
        if (D) {
          D.weaken = { n: e.n, until: s.turn + 1 };
          this.log(en`${this.yokaiOf(D).name}'s attacks do ${e.n} less damage next turn.`);
        }
        break;
      case 'rollKiBench': {
        const list = me.bench.filter((ip) => this.is(ip, e.element));
        const t = list.find((ip) => ip.uid === target) ?? list[0];
        if (!t) {
          this.log(en`No Benched ${e.element} yokai to take the ki.`);
          break;
        }
        const n = this.rollTogether(e.roll, e.dice, en`+1 ${e.element} ki`);
        this.fromWell(t, e.element, n);
        this.log(en`${this.yokaiOf(t).name} gets ${n} ${e.element} ki.`);
        break;
      }
      case 'abilityHit': {
        // Part of the attack: knock-outs wait for the end of it.
        const ip = this.anyone(target);
        if (ip) this.hitOff(ip, e.n);
        break;
      }
      case 'copyAttack':
        // Copying a copy attack: there's nothing left to copy.
        break;
      case 'attachKiBench': {
        const list = me.bench.filter((ip) => this.is(ip, e.element));
        const t = list.find((ip) => ip.uid === target) ?? (list.length === 1 ? list[0] : undefined);
        if (t) {
          this.fromWell(t, e.element);
          this.log(en`${this.yokaiOf(t).name} gets a ${e.element} ki.`);
        } else this.log(en`No Benched ${e.element} yokai to take the ki.`);
        break;
      }
      default:
        this.abilityEffect(e, ctx);
    }
  }

  /**
   * Knock-outs, points, the winner, and who must pick a new Active. One yokai at a time, looking
   * again after each, since one leaving can take away HP it gave to others.
   */
  private knockOuts(job: Extract<Job, { t: 'knockOuts' }>) {
    const s = this.state;
    const sides = [other(s.current), s.current] as Side[];
    for (const side of sides) {
      const ip = this.inPlay(side).find((x) => x.damage >= this.maxHp(x));
      if (!ip) continue;
      const p = s.players[side];
      const y = this.yokaiOf(ip);
      const safe = this.alwaysOn(ip, 'noPoints')[0]?.e;
      const none = safe?.k === 'noPoints' && (!safe.roll || this.roll(safe.roll, en`No points for ${y.name}`, side));
      const pts = none ? 0 : this.worth(ip) + (job.more?.uid === ip.uid ? job.more.n : 0);
      const winner = s.players[other(side)];
      winner.points += pts;
      winner.gained = { turn: s.turn, n: pts + (winner.gained.turn === s.turn ? winner.gained.n : 0) };
      p.lost.push({ turn: s.turn, elements: this.elementsOf(ip), byAttack: !!job.attack && side !== s.current });
      // Triggers: what takes something off it happens before it goes, the rest after.
      const fired = job.attack && side !== s.current ? this.fire('knockedOut', ip, { foe: s.players[s.current].active }) : [];
      const effects = fired.flatMap((f) => f.effects);
      for (const e of effects) if (e.k === 'passKi') this.passKi(side, ip, e);
      for (const f of fired) f.effects = f.effects.flatMap((e) => (e.k === 'willKi' ? this.will(side, ip, e) : [e]));
      const rescued = effects.some((e) => e.k === 'rescue');
      this.removeFromPlay(side, ip, rescued);
      this.log(!pts ? en`${y.name} is knocked out! ${winner.name} gets no points for it.` : pts > 1 ? en`${y.name} is knocked out! ${winner.name} gets ${pts} points (${winner.points}).` : en`${y.name} is knocked out! ${winner.name} gets 1 point (${winner.points}).`);
      if (rescued) this.log(en`${y.name} goes back to ${p.name}'s hand.`);
      return this.queue(...fired.map((f) => ({ ...f, effects: f.effects.filter((e) => e.k !== 'passKi' && e.k !== 'rescue') })), { ...job, any: true });
    }
    if (job.any) this.beat('ko');
    // Nobody left in play loses, whatever the points. Both out, or else both at the points, is a draw.
    const standing = ([0, 1] as Side[]).filter((side) => this.inPlay(side).length);
    if (standing.length < 2) return this.over(standing[0] ?? null);
    const wins = standing.filter((side) => s.players[side].points >= this.rules.pointsToWin);
    if (wins.length) return this.over(wins.length > 1 ? null : wins[0]);
    const need = sides.filter((side) => !s.players[side].active);
    if (need.length) this.askPromote(need);
  }

  /** Ends the battle: the winner, or null for a draw. */
  private over(winner: Side | null) {
    const s = this.state;
    s.winner = winner;
    s.phase = 'over';
    s.promote = null;
    s.choose = null;
    s.todo = [];
    this.log(winner === null ? en`It's a draw!` : en`${s.players[winner].name} wins!`);
  }

  // ------------------------------------------------------------------ items and supplies

  private playTrainer(side: Side, hand: number, target?: number, cards?: number[]) {
    const s = this.state;
    const me = s.players[side];
    const id = this.handCard(me, hand);
    const check = this.trainerCheck(hand);
    if ('problem' in check) throw new BattleError(check.problem);
    if (check.targets && (target === undefined || !check.targets.includes(target))) throw new BattleError(en`Pick a yokai for this card.`);
    const d = this.def(id) as TrainerDef;
    const trim = d.effects.find((e) => e.k === 'trim');
    const picked = [...new Set(cards ?? [])].filter((i) => i !== hand && me.hand[i] !== undefined);
    if (trim && trim.k === 'trim' && picked.length !== trim.n) throw new BattleError(en`Pick ${trim.n} cards.`);
    const trimmed = trim ? picked.map((i) => me.hand[i]) : [];
    for (const i of [hand, ...(trim ? picked : [])].sort((x, y) => y - x)) me.hand.splice(i, 1);
    if (trimmed.length) {
      me.deck.push(...trimmed);
      shuffle(s, me.deck);
    }
    if (d.kind === 'supply') me.supplyUsed = true;
    this.startDoing();
    this.log(en`${me.name} plays ${d.name}.`);
    if (d.kind === 'realm') {
      me.realmPlayedTurn = s.turn;
      if (s.realm) {
        const old = s.realm;
        const oldDef = this.def(old.card);
        s.players[old.owner].discard.push(old.card);
        this.log(en`${oldDef.name} is replaced by ${d.name}.`);
      }
      s.realm = { card: id, owner: side, usedTurn: [0, 0] };
      return;
    }
    if (d.kind === 'gear') {
      const ip = this.mine(target!);
      ip.gear.push(id);
      ip.conditions = ip.conditions.filter((c) => !this.immuneTo(ip, c));
      this.log(en`${this.yokaiOf(ip).name} gets ${d.name}.`);
      return;
    }
    if (d.effects.some((e) => e.k === 'decoy')) {
      me.bench.push(this.newInPlay(id));
      this.log(en`${d.name} goes on the Bench as a ${(d.effects.find((e) => e.k === 'decoy') as { hp: number }).hp}-HP decoy.`);
      return;
    }
    me.discard.push(id);
    this.queue({ t: 'effects', effects: d.effects, ctx: { side, as: 'card', target, from: id } });
  }

  private trainerEffect(e: Effect, ctx: EffectContext): void {
    const { side, target, from } = ctx;
    const s = this.state;
    const me = s.players[side];
    const opp = s.players[other(side)];
    const t = () => {
      const ip = this.find(side, target!);
      if (!ip) throw new BattleError(en`Pick one of your yokai.`);
      return ip;
    };
    switch (e.k) {
      case 'draw':
        this.draw(side, e.n, true);
        if (e.both) this.draw(other(side), e.n, true);
        break;
      case 'makeCard':
        if (me.hand.length >= this.rules.handLimit) this.log(en`${me.name}'s hand is full (${this.rules.handLimit}).`);
        else {
          me.hand.push(e.card);
          this.log(en`${me.name} gets a new ${this.def(e.card).name}.`);
        }
        break;
      case 'drawTo': {
        const n = (e.n === 'theirs' ? opp.hand.length : e.n) - me.hand.length;
        if (n > 0) this.draw(side, n, true);
        break;
      }
      case 'discardOppHand':
        if (opp.hand.length) {
          const [id] = opp.hand.splice(randInt(s, opp.hand.length), 1);
          opp.discard.push(id);
          this.log(en`${opp.name} discards ${this.def(id).name} from their hand.`);
        }
        break;
      case 'benchFromDeck': {
        const found = me.deck.map((id, i) => [id, i] as const).filter(([id]) => this.def(id).kind === 'yokai' && e.names.includes(this.def(id).name));
        if (found.length && me.bench.length < this.rules.benchSize) {
          const [id, at] = found[randInt(s, found.length)];
          me.deck.splice(at, 1);
          me.bench.push(this.newInPlay(id));
          this.log(en`${me.name} puts ${this.def(id).name} on the Bench.`);
        } else this.log(en`No yokai found.`);
        shuffle(s, me.deck);
        break;
      }
      case 'shuffleDeck':
        shuffle(s, me.deck);
        break;
      case 'shuffleHand':
        me.deck.push(...me.hand);
        me.hand = [];
        shuffle(s, me.deck);
        this.log(en`${me.name} shuffles their hand into their deck.`);
        break;
      case 'mill': {
        const p = e.side === 'mine' ? me : opp;
        for (let i = 0; i < e.n; i++) {
          const id = p.deck.pop();
          if (id === undefined) break;
          p.discard.push(id);
          s.done.cards.push(id);
          this.log(en`${p.name} discards ${this.def(id).name} from their deck.`);
        }
        break;
      }
      case 'reveal': {
        if (e.deck) {
          // Sorted, so its order stays a secret.
          const cards = opp.deck.filter((id) => this.cardMatches(id, e.is)).sort();
          const title = en`${opp.name}'s deck`;
          s.log.push({ text: en`${title}: ${cards.map((id) => this.def(id).name).join(', ') || empty()}.`, only: side, reveal: { title, cards } });
          break;
        }
        const ids = (e.top ? me.deck.slice(-e.top).reverse() : me.hand).filter((id) => this.cardMatches(id, e.is));
        s.done.cards.push(...ids);
        const title = e.top ? en`Top of ${me.name}'s deck` : en`${me.name}'s hand`;
        s.log.push({ text: en`${title}: ${ids.map((id) => this.def(id).name).join(', ') || empty()}.`, reveal: { title, cards: ids } });
        if (e.top) shuffle(s, me.deck);
        break;
      }
      case 'drawYokai': {
        const yokai = me.deck
          .map((id, i) => [id, i] as const)
          .filter(([id]) => {
            const d = this.def(id);
            return (d.kind === 'yokai' || (!!e.clears && d.kind === 'clear')) && (!e.element || elementsOn(d).includes(e.element));
          });
        if (yokai.length && me.hand.length < this.rules.handLimit) {
          const [id, at] = yokai[randInt(s, yokai.length)];
          me.deck.splice(at, 1);
          me.hand.push(id);
          this.log(en`${me.name} takes ${this.def(id).name} from the deck.`);
        } else this.log(en`No yokai found.`);
        shuffle(s, me.deck);
        break;
      }
      case 'cycleKi': {
        if (!me.ki) break;
        const used = me.ki;
        me.ki = me.nextKi;
        me.nextKi = this.randomKi(me);
        this.log(en`${me.name} replaces ${used} ki with ${me.ki} ki (next: ${me.nextKi}).`);
        break;
      }
      case 'swapKi':
        if (!me.ki) break;
        [me.ki, me.nextKi] = [me.nextKi, me.ki];
        this.log(en`${me.name}'s ki: ${me.ki} (next: ${me.nextKi}).`);
        break;
      case 'pickNextKi': {
        const kinds = e.to ? [e.to] : this.otherKi(me);
        if (kinds.length > 1) this.queue({ t: 'effects', effects: [{ k: 'chooseOne', options: kinds.map((to) => ({ label: to, then: [{ k: 'pickNextKi', to }] })) }], ctx });
        else if (kinds.length) {
          me.nextKi = kinds[0];
          this.log(en`${me.name}'s next ki will be ${me.nextKi}.`);
        }
        break;
      }
      case 'elementDie':
        if (!me.ki) break;
        me.ki = this.rollElement(side);
        this.log(en`${me.name}'s ki: ${me.ki} (next: ${me.nextKi}).`);
        break;
      case 'attachNextKi': {
        const ip = this.anyone(ctx.target);
        const element = me.nextKi;
        if (!ip || !this.fromWell(ip, element)) break;
        me.nextKi = this.randomKi(me);
        this.log(en`${this.yokaiOf(ip).name} gets a ${element} ki.`);
        break;
      }
      case 'tradeHandCard': {
        if (!ctx.cards) {
          this.queue({ t: 'effects', effects: [{ k: 'choose', pick: { of: 'cards', side: 'mine', zone: 'hand' }, then: [{ ...e }] }], ctx });
          break;
        }
        const old = ctx.cards.ids[0];
        const at = me.hand.indexOf(old);
        if (at < 0) break;
        const pool = me.deck.map((id, i) => [id, i] as const).filter(([id]) => this.cardMatches(id, { kinds: e.kinds }));
        if (!pool.length) break;
        me.hand.splice(at, 1);
        me.deck.push(old);
        shuffle(s, me.deck);
        const found = me.deck.map((id, i) => [id, i] as const).filter(([id]) => this.cardMatches(id, { kinds: e.kinds }));
        const [id, index] = found[randInt(s, found.length)];
        me.deck.splice(index, 1);
        me.hand.push(id);
        shuffle(s, me.deck);
        this.log(en`${me.name} switches ${this.def(old).name} for ${this.def(id).name}.`);
        break;
      }
      case 'borrowSupply': {
        const owner = s.players[other(side)];
        // Never a copy of the card doing the looking ("a random Supply card that's not …"): it would go round for ever.
        const own = ctx.from === undefined ? undefined : this.def(ctx.from).name;
        const cards = owner[e.zone].map((id, i) => [id, i] as const).filter(([id]) => this.def(id).kind === 'supply' && this.def(id).name !== own);
        if (!cards.length) {
          this.log(en`No Supply card to use.`);
          break;
        }
        const [id] = cards[randInt(s, cards.length)];
        const d = this.def(id) as TrainerDef;
        const title = en`${owner.name}'s ${e.zone}`;
        s.log.push({ text: en`${title}: ${d.name}.`, only: side, reveal: { title, cards: [id] } });
        if (e.zone === 'deck') shuffle(s, owner.deck);
        this.log(en`${me.name} uses ${d.name}'s effect.`);
        const hand = me.hand;
        const supplyUsed = me.supplyUsed;
        const noSupplyUntil = me.noSupplyUntil;
        me.hand = [...hand, id];
        me.supplyUsed = false;
        me.noSupplyUntil = 0;
        let check: ReturnType<Battle['trainerCheck']>;
        try {
          check = this.trainerCheck(me.hand.length - 1);
        } finally {
          me.hand = hand;
          me.supplyUsed = supplyUsed;
          me.noSupplyUntil = noSupplyUntil;
        }
        if ('problem' in check) {
          this.log(en`The Supply has no usable target.`);
          break;
        }
        const borrowed = { side, as: 'card' as const, from: id };
        if (check.targets && check.targets.length > 1) {
          this.queue({
            t: 'effects',
            effects: [{ k: 'choose', pick: { of: 'yokai', group: { side: check.side === undefined || check.side === side ? 'mine' : 'theirs' }, uids: check.targets }, then: d.effects }],
            ctx: borrowed,
          });
        } else {
          this.queue({ t: 'effects', effects: d.effects, ctx: { ...borrowed, ...(check.targets ? { target: check.targets[0] } : {}) } });
        }
        break;
      }
      case 'heal': {
        const ip = t();
        if (ip.damage || !e.cure) this.heal(ip, e.n);
        for (const c of ip.conditions.filter((x) => e.cure?.includes(x))) this.recoverFrom(ip, c);
        break;
      }
      case 'rollAttachKi': {
        const ip = t();
        let n = 0;
        while (n < 50 && this.roll(e.roll, en`+1 ${e.element} ki`)) n++;
        if (this.fromWell(ip, e.element, n)) this.log(en`${this.yokaiOf(ip).name} gets ${n} ${e.element} ki.`);
        break;
      }
      case 'boostAll':
        me.boostAll += e.n;
        break;
      case 'boostNamed':
        me.boostNamed.push({ names: e.names, n: e.n });
        break;
      case 'morePoints':
        me.morePoints.push({ names: e.names, n: e.n });
        break;
      case 'returnActive': {
        const ip = me.active!;
        me.active = null;
        me.hand.push(ip.card, ...ip.clears);
        me.kiPile.push(...this.keptKi(ip));
        me.discard.push(...ip.gear);
        this.log(en`${this.yokaiOf(ip).name} goes back to ${me.name}'s hand.`);
        this.askPromote([side]);
        break;
      }
      case 'attachKiTo':
        if (this.fromWell(t(), e.element)) this.log(en`${this.yokaiOf(t()).name} gets a ${e.element} ki.`);
        break;
      case 'switchOpponent': {
        const ip = opp.active;
        // An ability can ask for it when nobody could take its place.
        if (!ip || !opp.bench.length || (e.bare && ip.clears.length)) break;
        this.leaveActive(ip);
        opp.bench.push(ip);
        opp.active = null;
        this.log(en`${this.yokaiOf(ip).name} is pulled back to ${opp.name}'s Bench.`);
        this.askPromote([other(side)]);
        break;
      }
      case 'moveBenchKi': {
        const moved = me.bench.flatMap((ip) => this.takeKi(ip, e));
        for (const { k, temp } of moved) this.addKi(me.active!, k, temp);
        this.log(en`${moved.length} ${e.element} ki move to ${this.yokaiOf(me.active!).name}.`);
        break;
      }
      case 'retreatDiscount':
        me.retreatDiscount += e.n;
        break;
      case 'revealOppHand':
        s.log.push({
          text: en`${opp.name}'s hand: ${opp.hand.map((id) => this.def(id).name).join(', ') || empty()}.`,
          only: side,
          reveal: { title: en`${opp.name}'s hand`, cards: [...opp.hand] },
        });
        break;
      case 'lookTop': {
        const p = e.side === 'theirs' ? opp : me;
        const top = p.deck.slice(-e.n).reverse();
        s.log.push({
          text: en`Top of ${p.name}'s deck: ${top.map((id) => this.def(id).name).join(', ') || empty()}.`,
          only: side,
          reveal: { title: en`Top of ${p.name}'s deck`, cards: top },
        });
        break;
      }
      case 'oppShuffleDraw':
        opp.deck.push(...opp.hand);
        opp.hand = [];
        shuffle(s, opp.deck);
        this.log(en`${opp.name} shuffles their hand into their deck.`);
        this.draw(other(side), e.n, true);
        break;
      case 'attachKiFromPile': {
        const at = me.kiPile.indexOf(e.element);
        if (at < 0) break;
        this.addKi(me.active!, me.kiPile.splice(at, 1)[0]);
        this.log(en`${this.yokaiOf(me.active!).name} gets a ${e.element} ki.`);
        break;
      }
      case 'rollKiBench': {
        const n = this.rollTogether(e.roll, e.dice, en`+1 ${e.element} ki`);
        this.fromWell(t(), e.element, n);
        this.log(en`${this.yokaiOf(t()).name} gets ${n} ${e.element} ki.`);
        break;
      }
      case 'rollDiscardKi':
        if (this.rollTogether(e.roll, e.dice, en`Success`, (hits) => hits + 1 === e.dice) === e.dice && opp.active) this.loseKi(opp, opp.active);
        break;
      case 'spinHands': {
        const at = randInt(s, me.hand.length + opp.hand.length);
        const owner = at < me.hand.length ? me : opp;
        const [id] = owner.hand.splice(owner === me ? at : at - me.hand.length, 1);
        owner.deck.push(id);
        shuffle(s, owner.deck);
        s.log.push({ text: en`${this.def(id).name} goes from ${owner.name}'s hand back into the deck.`, reveal: { title: en`${owner.name}'s hand`, cards: [id] } });
        break;
      }
      case 'clearFromDeck': {
        const list: [ClearDef, number][] = [];
        me.deck.forEach((id, i) => {
          const d = this.def(id);
          if (d.kind === 'clear' && this.clearFits(d, t())) list.push([d, i]);
        });
        if (list.length) {
          const [d, at] = list[randInt(s, list.length)];
          me.deck.splice(at, 1);
          this.putClear(me, d, t());
        } else this.log(en`No Clear card found.`);
        shuffle(s, me.deck);
        break;
      }
      case 'reviveOpp': {
        const list = opp.discard.map((id, i) => [id, i] as const).filter(([id]) => this.def(id).kind === 'yokai');
        if (!list.length) break;
        const [id, at] = list[randInt(s, list.length)];
        opp.discard.splice(at, 1);
        opp.bench.push(this.newInPlay(id));
        this.log(en`${this.def(id).name} goes from the discard pile onto ${opp.name}'s Bench.`);
        break;
      }
      case 'healLoseKi':
        this.heal(t(), e.n);
        this.loseKi(me, t());
        break;
      case 'healActiveKeep':
        this.heal(me.active!, e.n);
        // The card was just discarded: take it off the pile.
        if (this.roll(e.roll, en`The card comes back`)) me.hand.push(...me.discard.splice(me.discard.lastIndexOf(from!), 1));
        break;
      case 'cureActive':
        me.active!.conditions = [];
        this.log(en`${this.yokaiOf(me.active!).name} recovers from all conditions.`);
        break;
      case 'discardRealm':
        if (s.realm) {
          const old = s.realm;
          const realm = this.def(old.card);
          s.players[old.owner].discard.push(old.card);
          s.realm = null;
          this.log(en`${realm.name} is discarded from play.`);
        }
        break;
      case 'moveKi': {
        const from = t();
        const own = this.yokaiOf(me.active!).element;
        const k = from.ki.find((x) => x === own && e.elements.includes(x)) ?? from.ki.find((x) => e.elements.includes(x))!;
        this.addKi(me.active!, k, this.takeOff(from, from.ki.indexOf(k)).temp);
        this.log(en`${1} ${k} ki move to ${this.yokaiOf(me.active!).name}.`);
        break;
      }
      case 'arrange': {
        const n = Math.min(e.n, (e.side === 'mine' ? me : opp).deck.length);
        // One card has only one order: it's just a look.
        if (n < 2) return this.trainerEffect({ k: 'lookTop', n: 1, ...(e.side === 'theirs' ? { side: e.side } : {}) }, ctx);
        this.queue({ t: 'effects', effects: [{ k: 'choose', pick: { of: 'cards', side: e.side, zone: 'deck', top: n, n }, then: [{ k: 'moveCards', to: 'deckTop' }] }], ctx });
        break;
      }
      case 'discardDown': {
        const n = opp.hand.length - e.n;
        if (n > 0) this.queue({ t: 'effects', effects: [{ k: 'choose', who: 'theirs', pick: { of: 'cards', side: 'theirs', zone: 'hand', n }, then: [{ k: 'moveCards', to: 'discard' }] }], ctx });
        break;
      }
      case 'redrawHands':
        for (const x of [side, other(side)]) {
          const p = s.players[x];
          const n = p.hand.length;
          p.deck.push(...p.hand);
          p.hand = [];
          shuffle(s, p.deck);
          this.log(en`${p.name} shuffles their hand into their deck.`);
          this.draw(x, n, true);
        }
        break;
      case 'sureRoll':
        me.sureRoll = true;
        this.log(en`${me.name}'s next roll this turn will succeed.`);
        break;
      case 'skipClear': {
        const ip = t();
        const list = ctx.cards?.ids ?? this.skipping(me, ip);
        if (list.length > 1) {
          this.queue({ t: 'effects', effects: [{ k: 'choose', pick: { of: 'cards', side: 'mine', zone: 'hand', is: { ids: list } }, then: [{ k: 'skipClear' }] }], ctx });
          break;
        }
        const at = me.hand.indexOf(list[0]);
        if (at < 0) break;
        const [id] = me.hand.splice(at, 1);
        this.putClear(me, this.def(id) as ClearDef, ip);
        this.after(this.fire('cleared', ip, { foe: opp.active, card: id }));
        break;
      }
      case 'trim':
        // playTrainer has moved the cards.
        this.log(en`${me.name} shuffles ${e.n} cards into their deck.`);
        break;
      case 'healCure': {
        const ip = me.active!;
        this.heal(ip, e.n);
        this.cureOne(ip);
        break;
      }
      case 'statusDice': {
        const c = this.rollStatus(side);
        for (const ip of [me.active, opp.active]) if (ip) this.inflict(ip, c);
        break;
      }
      case 'wardDice': {
        const [c, n] = this.rollStatus(side, e.die);
        const ip = me.active;
        if (!ip) break;
        // The opponent's next n turns: the first is the next turn, then every other one.
        const l: Lasting = { effects: [{ k: 'immune', to: [c] }], from: s.turn, until: this.nextTurnOf(other(side)) + 2 * (n - 1), card: ctx.from ?? ip.card, die: e.die };
        (ip.lasting ??= []).push(l);
        this.log(en`${this.yokaiOf(ip).name}: ${this.describe(l, ip)}.`);
        if (ip.conditions.includes(c)) this.recoverFrom(ip, c);
        break;
      }
      case 'rollDrawItem': {
        if (!this.roll(e.roll, en`Success`)) break;
        const list = me.deck.map((id, i) => [id, i] as const).filter(([id]) => this.def(id).kind === 'item');
        if (list.length && me.hand.length < this.rules.handLimit) {
          const [id, at] = list[randInt(s, list.length)];
          me.deck.splice(at, 1);
          me.hand.push(id);
          this.log(en`${me.name} takes ${this.def(id).name} from the deck.`);
        } else this.log(en`No Item found.`);
        shuffle(s, me.deck);
        break;
      }
      default:
        throw new BattleError(en`Effect ${e.k} can't be used here.`);
    }
  }

  // ------------------------------------------------------------------ helpers

  private checkDeck(p: PlayerSetup) {
    const r = this.rules;
    if (p.deck.length !== r.deckSize) throw new BattleError(en`${p.name}'s deck has ${p.deck.length} cards, not ${r.deckSize}.`);
    for (const id of p.deck) if (!r.cards[id]) throw new BattleError(en`${p.name}'s deck has a card the battle rules don't know: ${id}.`);
    for (const name of new Set(p.deck.map((id) => r.cards[id].name))) {
      const n = p.deck.filter((id) => r.cards[id].name === name).length;
      if (n > r.maxCopies) throw new BattleError(en`${p.name}'s deck has ${n} copies of ${name} (at most ${r.maxCopies}).`);
    }
    if (!p.deck.some((id) => r.cards[id].kind === 'yokai')) throw new BattleError(en`${p.name}'s deck has no yokai.`);
    if (p.kiTypes.length < 1 || p.kiTypes.length > 3) throw new BattleError(en`Pick 1 to 3 ki elements.`);
    for (const k of p.kiTypes) if (!r.elements.includes(k)) throw new BattleError(en`${k} isn't a ki element.`);
  }

  private newPlayer(p: PlayerSetup): PlayerState {
    return {
      name: p.name,
      deck: [...p.deck],
      hand: [],
      discard: [],
      kiPile: [],
      active: null,
      bench: [],
      points: 0,
      kiTypes: [...p.kiTypes],
      ki: null,
      nextKi: p.kiTypes[0],
      supplyUsed: false,
      retreated: false,
      noSupplyUntil: 0,
      boostAll: 0,
      boostNamed: [],
      morePoints: [],
      retreatDiscount: 0,
      lasting: [],
      marks: [],
      locks: [],
      realmPlayedTurn: 0,
      used: [],
      lost: [],
      gained: { turn: 0, n: 0 },
      abilityUsed: [],
      abilityUsedFrom: [],
      rerolled: [],
      ready: false,
    };
  }

  private newInPlay(card: string): InPlay {
    const s = this.state;
    return { uid: s.nextUid++, card, clears: [], gear: [], damage: 0, ki: [], conditions: [], playedTurn: s.turn, clearedTurn: -1, cantAttackUntil: 0, cantRetreatUntil: 0, reduce: null, protectedUntil: 0 };
  }

  /** The types of ki in this player's deck that its next one isn't. */
  private otherKi(p: PlayerState): string[] {
    return [...new Set(p.kiTypes)].filter((k) => k !== p.nextKi);
  }

  private randomKi(p: PlayerState): string {
    return p.kiTypes[randInt(this.state, p.kiTypes.length)];
  }

  private draw(side: Side, n: number, say: boolean) {
    const p = this.state.players[side];
    let got = 0;
    for (let i = 0; i < n; i++) {
      if (!p.deck.length) {
        if (say) this.log(en`${p.name} has no cards left to draw.`);
        break;
      }
      if (p.hand.length >= this.rules.handLimit) {
        if (say) this.log(en`${p.name}'s hand is full (${this.rules.handLimit}).`);
        break;
      }
      p.hand.push(p.deck.pop()!);
      got++;
    }
    if (say && got) this.log(got > 1 ? en`${p.name} draws ${got} cards.` : en`${p.name} draws a card.`);
  }

  private handCard(p: PlayerState, i: number): string {
    const id = p.hand[i];
    if (id === undefined) throw new BattleError(en`No such card in hand.`);
    return id;
  }

  /** The yokai with this uid, on either side. */
  private anyone(uid?: number): InPlay | undefined {
    return uid === undefined ? undefined : (this.find(0, uid) ?? this.find(1, uid));
  }

  private mine(uid: number): InPlay {
    const ip = this.find(this.state.current, uid);
    if (!ip) throw new BattleError(en`Pick one of your yokai.`);
    return ip;
  }

  /** Why the Clear card at `hand` can't go on yokai `target` now (for the screen and errors). */
  clearProblem(hand: number, target: number): string {
    const s = this.state;
    const d = this.def(s.players[s.current].hand[hand]);
    if (d.kind !== 'clear') return en`Not a Clear card.`;
    const ip = this.find(s.current, target);
    const early = !!ip && !!this.has(ip, 'earlyClear');
    if (this.firstTurnOf(s.current) && !early) return en`No Clear cards on your first turn.`;
    if (this.locked(s.current, 'clear')) return en`An attack stops you from playing this card this turn.`;
    if (!ip) return en`Pick one of your yokai.`;
    const y = this.yokaiOf(ip);
    if (y.decoy && !y.clearSlots) return en`A decoy can't take Clear cards.`;
    if (this.has(ip, 'noClear')) return en`An ability keeps Clear cards off ${y.name}.`;
    if (!this.fits(d, ip)) return this.fitsText(d) + '.';
    if (ip.playedTurn === s.turn && !early) return en`Not on a yokai played this turn.`;
    if (ip.clearedTurn === s.turn) return en`One Clear card per yokai a turn.`;
    const rows = this.rowsFor(y, d);
    if (rows === 0) return en`${y.name} has no Clear rows.`;
    if (d.stage > rows) return en`${y.name} has only 1 Clear row (Clear I).`;
    if (d.stage === 1 && this.hasGap(ip)) return en`${this.def(ip.clears[0]).name} needs a Clear I of its own line.`;
    return d.stage === 1 ? en`Its Clear I row is already filled.` : en`Needs its Clear I first.`;
  }

  /** Lays a Clear card (already out of the hand or deck) on a yokai. */
  private putClear(p: PlayerState, d: ClearDef, ip: InPlay) {
    const before = this.clearedHp(ip);
    // A Clear I slides in under a Clear II that went on first, which stays the newest.
    if (this.fillsGap(d, ip)) ip.clears.unshift(d.id);
    else ip.clears.push(d.id);
    const gain = this.clearedHp(ip) - before;
    const hp = `${gain < 0 ? '' : '+'}${gain}`;
    ip.clearedTurn = this.state.turn;
    ip.conditions = [];
    const stage = d.stage === 1 ? 'I' : 'II';
    this.log(
      d.attacks.length > 1
        ? en`${p.name} slides Clear ${stage} "${d.name}" onto ${this.yokaiOf(ip).name}: ${hp} HP and ${d.attacks.length} new attacks.`
        : en`${p.name} slides Clear ${stage} "${d.name}" onto ${this.yokaiOf(ip).name}: ${hp} HP and a new attack.`,
    );
  }

  /** A yokai of `p`'s loses its Gear: all of it, or only this one. */
  private dropGear(p: PlayerState, ip: InPlay, only?: string) {
    for (const id of only ? [only] : [...ip.gear]) {
      this.log(en`${this.yokaiOf(ip).name}'s ${this.def(id).name} is discarded.`);
      p.discard.push(id);
      ip.gear.splice(ip.gear.indexOf(id), 1);
    }
  }

  // Every ki that goes on or comes off goes through these, so ip.tempKi stays right: the last ones in
  // ip.ki are the temporary ones. "The newest first" then takes a temporary ki before one that stays.

  private addKi(ip: InPlay, k: string, temp = false) {
    if (temp) {
      ip.ki.push(k);
      ip.tempKi = (ip.tempKi ?? 0) + 1;
    } else ip.ki.splice(ip.ki.length - (ip.tempKi ?? 0), 0, k);
  }

  private takeOff(ip: InPlay, at: number): LooseKi {
    const temp = at >= ip.ki.length - (ip.tempKi ?? 0);
    const [k] = ip.ki.splice(at, 1);
    if (temp && !--ip.tempKi!) delete ip.tempKi;
    return { k, temp };
  }

  /** Discards n ki from this spot on: they go to its player's discard pile, but temporary ones are just gone. Returns them all. */
  private discardOff(p: PlayerState, ip: InPlay, at: number, n = 1): string[] {
    const off = Array.from({ length: n }, () => this.takeOff(ip, at));
    p.kiPile.push(...off.filter((x) => !x.temp).map((x) => x.k));
    return off.map((x) => x.k);
  }

  /** Its ki without the temporary ones. */
  private keptKi(ip: InPlay): string[] {
    return ip.ki.slice(0, ip.ki.length - (ip.tempKi ?? 0));
  }

  /** Its temporary ki are gone; returns them. */
  private dropTempKi(ip: InPlay): string[] {
    const gone = ip.ki.splice(ip.ki.length - (ip.tempKi ?? 0));
    delete ip.tempKi;
    return gone;
  }

  /** Takes n ki off a yokai (all, if not set): the newest, or random ones. */
  private takeKi(ip: InPlay, { n = Infinity, element, random }: { n?: number; element?: string; random?: boolean }): LooseKi[] {
    const out: LooseKi[] = [];
    while (out.length < n) {
      const can = ip.ki.flatMap((k, i) => (!element || k === element ? [i] : []));
      if (!can.length) break;
      out.push(this.takeOff(ip, can[random ? randInt(this.state, can.length) : can.length - 1]));
    }
    return out;
  }

  /** Ki taken off other yokai goes onto this one. */
  private kiMoves(ki: LooseKi[], to: InPlay) {
    for (const { k, temp } of ki) this.addKi(to, k, temp);
    for (const k of new Set(ki.map((x) => x.k))) this.log(en`${ki.filter((x) => x.k === k).length} ${k} ki move to ${this.yokaiOf(to).name}.`);
  }

  /** Takes the ki off a knocked-out yokai before it leaves play: its player then picks who on the Bench gets them. */
  private will(side: Side, ip: InPlay, e: Extract<Effect, { k: 'willKi' }>): Effect[] {
    if (!this.state.players[side].bench.some((x) => x !== ip)) return [];
    this.dropTempKi(ip);
    const ki = this.takeKi(ip, e).map((x) => x.k);
    return ki.length ? [{ k: 'choose', pick: { of: 'yokai', group: { side: 'mine', spot: 'bench' } }, then: [{ ...e, ki }] }] : [];
  }

  /** A knocked-out yokai leaves some of its ki to the Bench. */
  private passKi(side: Side, ip: InPlay, e: Extract<Effect, { k: 'passKi' }>) {
    const bench = this.state.players[side].bench.filter((x) => x.damage < this.maxHp(x));
    shuffle(this.state, bench);
    this.dropTempKi(ip);
    for (const to of bench.slice(0, e.n)) {
      const at = ip.ki.indexOf(e.element);
      if (at < 0) return;
      this.addKi(to, this.takeOff(ip, at).k);
      this.log(en`${this.yokaiOf(to).name} gets a ${e.element} ki.`);
    }
  }

  /** A yokai of `p`'s loses a random ki, or the one at `at`. */
  private loseKi(p: PlayerState, ip: InPlay, at?: number) {
    if (!ip.ki.length) return;
    const [k] = this.discardOff(p, ip, at ?? randInt(this.state, ip.ki.length));
    this.state.done.ki.push(k);
    this.log(en`${this.yokaiOf(ip).name} loses a ${k} ki.`);
  }

  /** Discards it and everything on it (`toHand`: the yokai itself goes to its owner's hand). */
  private removeFromPlay(side: Side, ip: InPlay, toHand = false) {
    const p = this.state.players[side];
    if (p.active === ip) p.active = null;
    else p.bench = p.bench.filter((b) => b !== ip);
    (toHand ? p.hand : p.discard).push(ip.card);
    p.discard.push(...ip.clears, ...ip.gear);
    p.kiPile.push(...this.keptKi(ip));
  }

  private heal(ip: InPlay, n: number) {
    if (this.has(ip, 'noHeal')) return this.log(en`${this.yokaiOf(ip).name} can't be healed.`);
    if (ip.conditions.includes('afflicted')) return this.log(en`${this.yokaiOf(ip).name} is Afflicted: it can't be healed.`);
    const healed = Math.min(n, ip.damage);
    ip.damage -= healed;
    this.log(en`${this.yokaiOf(ip).name} heals ${healed}.`);
    if (ip.conditions.includes('bleeding')) {
      this.cure(ip, 'bleeding');
      this.log(en`The healing stops ${this.yokaiOf(ip).name}'s bleeding.`);
    }
  }

  /** Damage from an attack breaks the ice. */
  private thaw(ip: InPlay) {
    if (!ip.conditions.includes('frozen')) return;
    this.log(en`The blow breaks the ice: ${this.yokaiOf(ip).name} is no longer Frozen.`);
    this.shakeOff(ip, 'frozen', true);
  }

  /**
   * A condition that stopped it attacking (Asleep, Paralyzed, Frozen) ends on its own: it can't
   * get that one again for one of the opponent's turns, so no yokai stays locked for good. That's
   * the opponent's next turn, or this one if an attack of theirs broke it (`midTurn`). Not when a
   * card cures it.
   */
  private shakeOff(ip: InPlay, c: Condition, midTurn = false) {
    this.cure(ip, c);
    if (!STUCK.includes(c)) return;
    const foe = other(this.sideOf(ip));
    const turn = midTurn && this.state.current === foe ? this.state.turn : this.nextTurnOf(foe);
    const l: Lasting = { effects: [{ k: 'immune', to: [c] }], from: turn, until: turn, card: ip.card };
    (ip.lasting ??= []).push(l);
    this.log(en`${this.yokaiOf(ip).name}: ${this.describe(l, ip)}.`);
  }

  /**
   * Would this condition change nothing, because the yokai has it already (or a stronger one that
   * keeps it off)? Not when it would be a stronger poison, a deeper sleep or a longer slow. As in inflict.
   */
  private hasAlready(ip: InPlay, c: Condition, how: { poison?: number; wake?: number; through?: true }): boolean {
    if (how.through && this.immuneTo(ip, c) && !ip.through?.includes(c)) return false;
    if (c === 'poisoned' && ip.conditions.includes('envenomed')) return true;
    if (c === 'drowsy' && ip.conditions.includes('asleep')) return true;
    if (!ip.conditions.includes(c)) return false;
    if (c === 'poisoned') return (ip.poison ?? POISON) >= (how.poison ?? POISON);
    if (c === 'asleep') return (ip.wake ?? 1) >= (how.wake ?? 1);
    if (c === 'slowed') return (ip.slowUntil ?? 0) >= this.nextTurnOf(this.sideOf(ip));
    return true;
  }

  /**
   * A roll that only gives conditions the yokai has already, whatever it lands on: it's skipped, with a
   * log line in its place.
   */
  private pointless(e: Extract<Effect, { k: 'onRoll' | 'rollTable' }>, own: InPlay | null | undefined, foe: InPlay | null): boolean {
    const effects = e.k === 'onRoll' ? [...e.then, ...(e.else ?? [])] : e.bands.flatMap((b) => b.then);
    let first: { ip: InPlay; c: Condition } | undefined;
    for (const x of effects) {
      if (x.k !== 'condition') return false;
      const ip = x.to === 'self' ? own : foe;
      if (!ip || !this.hasAlready(ip, x.c, x)) return false;
      first ??= { ip, c: ip.conditions.includes(x.c) ? x.c : x.c === 'drowsy' ? 'asleep' : 'envenomed' };
    }
    if (!first) return false;
    this.log(en`${this.yokaiOf(first.ip).name} is ${title(first.c)} already: no roll needed.`);
    return true;
  }

  /** `how`: a stronger poison, or a deeper sleep. A weaker one doesn't replace it. */
  private inflict(ip: InPlay, c: Condition, how: { poison?: number; wake?: number; through?: true } = {}) {
    const name = this.yokaiOf(ip).name;
    if (how.through && this.immuneTo(ip, c)) {
      if (!ip.through?.includes(c)) (ip.through ??= []).push(c);
    } else if (this.immuneTo(ip, c)) return this.log(this.alwaysOn(ip, 'immune').some(({ e }) => e.k === 'immune' && !e.to) ? en`${name} can't be affected by conditions.` : en`${name} can't be ${title(c)}.`);
    if (!how.through && !ip.conditions.includes(c)) {
      for (const { e } of this.alwaysOn(ip, 'resist')) if (e.k === 'resist' && this.roll(e.roll, en`${name} shakes off ${title(c)}`, this.sideOf(ip))) return;
    }
    const had = ip.conditions.includes(c);
    // The stronger poison stays; it takes a plain one's place.
    if (c === 'poisoned' && ip.conditions.includes('envenomed')) return this.log(en`${name} is Envenomed already.`);
    if (c === 'envenomed') {
      ip.conditions = ip.conditions.filter((x) => x !== 'poisoned');
      if (!had) ip.venom = VENOM_STEP;
    }
    // A yokai that is fast asleep can't get drowsy.
    if (c === 'drowsy' && ip.conditions.includes('asleep')) return this.log(en`${name} is Asleep already.`);
    if (c === 'asleep') ip.conditions = ip.conditions.filter((x) => x !== 'drowsy');
    if (c === 'slowed') ip.slowUntil = this.nextTurnOf(this.sideOf(ip));
    if (c === 'drowsy' && !had) ip.drowsyUntil = this.nextTurnOf(this.sideOf(ip));
    if (c === 'poisoned') ip.poison = Math.max(how.poison ?? POISON, had ? (ip.poison ?? POISON) : 0);
    if (c === 'asleep') ip.wake = Math.max(how.wake ?? 1, had ? (ip.wake ?? 1) : 0);
    if (ROTATION.includes(c)) ip.conditions = ip.conditions.filter((x) => !ROTATION.includes(x));
    if (!ip.conditions.includes(c)) ip.conditions.push(c);
    this.log(how.poison ? en`${name} is now ${title(c)} (${how.poison} damage).` : how.wake ? en`${name} is now ${title(c)} (${how.wake} dice to wake up).` : en`${name} is now ${title(c)}.`);
  }

  /** Yokai that can't be affected by a condition lose it, however they came to be so. */
  private recover() {
    for (const side of [0, 1] as Side[]) {
      for (const ip of this.inPlay(side)) {
        if (ip.through) ip.through = ip.through.filter((c) => ip.conditions.includes(c));
        if (!ip.through?.length) delete ip.through;
        for (const c of ip.conditions) if (this.immuneTo(ip, c) && !ip.through?.includes(c)) this.recoverFrom(ip, c);
      }
    }
  }

  private recoverFrom(ip: InPlay, c: Condition) {
    this.cure(ip, c);
    this.log(en`${this.yokaiOf(ip).name} is no longer ${title(c)}.`);
  }

  /** Loses one of its conditions at random. */
  private cureOne(ip: InPlay) {
    if (ip.conditions.length) this.recoverFrom(ip, ip.conditions[randInt(this.state, ip.conditions.length)]);
  }

  /** A yokai that stops being the Active loses its conditions and every effect an attack left on it. */
  private leaveActive(ip: InPlay) {
    ip.conditions = [];
    delete ip.through;
    delete ip.doom;
    delete ip.lasting;
    delete ip.venom;
    Object.assign(ip, { cantAttackUntil: 0, cantRetreatUntil: 0, reduce: null, weaken: null, protectedUntil: 0 });
  }

  /** A new card, ability or attack: nothing done yet (Count 'done'). */
  private startDoing() {
    this.state.done = { cards: [], ki: [], yokai: 0 };
  }

  /** Can this Clear card go on this yokai (ignoring rows and turns)? */
  private fits(d: ClearDef, ip: InPlay): boolean {
    return (!d.after || d.after.includes(ip.clears[0])) && this.fitsOn(d, ip);
  }

  /** The same, whatever Clear I it must follow. */
  private fitsOn(d: ClearDef, ip: InPlay): boolean {
    const { yokai, elements } = d.fits;
    if (!yokai && !elements) return !this.yokaiOf(ip).ownClears;
    if (yokai?.includes(ip.card) || elements?.some((e) => this.is(ip, e))) return true;
    return !!yokai && this.alwaysOn(ip, 'fitsAs').some(({ e }) => e.k === 'fitsAs' && yokai.some((id) => e.names.includes(this.def(id).name)));
  }

  /** How many Clear rows a yokai has: for this Clear card, or for its own line's (the most it can have). */
  private rowsFor(y: YokaiDef, d?: ClearDef): number {
    return !d || d.fits.yokai ? Math.max(y.clearSlots, y.ownSlots ?? 0) : y.clearSlots;
  }

  /** Is this the Clear I missing under its Clear II: one that Clear II can follow? */
  private fillsGap(d: ClearDef, ip: InPlay): boolean {
    if (d.stage !== 1 || !this.hasGap(ip)) return false;
    const { after } = this.def(ip.clears[0]) as ClearDef;
    return !after || after.includes(d.id);
  }

  /** Is this the next Clear card of this yokai's line (whatever else it got this turn)? */
  private clearLine(d: ClearDef, ip: InPlay): boolean {
    const y = this.yokaiOf(ip);
    return this.fits(d, ip) && d.stage <= this.rowsFor(y, d) && (this.stageOf(ip) === d.stage - 1 || this.fillsGap(d, ip));
  }

  /** Rolls eachRoll's dice: the effects for how many succeeded. */
  private rollEach(e: Extract<Effect, { k: 'eachRoll' }>, side: Side, self?: number, attack?: string): Effect[] {
    const by = attack === undefined ? undefined : this.anyone(self);
    const dice = typeof e.dice === 'number' ? e.dice + (by ? this.moreDice(by, attack!) : 0) : this.count(side, e.dice, self);
    let hits = 0;
    if (e.until) while (hits < 50 && this.roll(e.roll, en`Success`)) hits++;
    else if (dice > 0) hits = this.rollTogether(e.roll, dice, en`Success`, (n) => !!e.then?.length || (!!e.by?.[n + 1]?.length && JSON.stringify(e.by[n + 1]) !== JSON.stringify(e.by[n])));
    return [...times(e.then ?? [], hits), ...(e.by?.[hits] ?? [])];
  }

  /** Moving ki about: pick a yokai, one of its ki, where it goes, and again. Picking no yokai ends it. */
  private shiftKi(ctx: EffectContext) {
    const { target, side } = ctx;
    const bare = { ...ctx, target: undefined, before: undefined };
    const from = target === undefined ? undefined : this.find(side, target);
    if (!from) return this.queue({ t: 'effects', effects: [{ k: 'choose', pick: { of: 'yokai', group: { side: 'mine', ki: true }, upTo: true }, then: [{ k: 'shiftKi' }] }], ctx: bare });
    const kinds = [...new Set(from.ki)];
    if (!kinds.length || this.inPlay(side).length < 2) return;
    const to = (element: string): Effect => ({ k: 'choose', pick: { of: 'yokai', group: { side: 'mine' } }, then: [{ k: 'giveKi', n: 1, element, fromBefore: true }] });
    this.queue(
      // `picked` keeps the yokai it comes from out of the choice.
      { t: 'effects', effects: [kinds.length === 1 ? to(kinds[0]) : { k: 'chooseOne', options: kinds.map((k) => ({ label: k, then: [to(k)] })) }], ctx: { ...ctx, picked: [from.uid] } },
      { t: 'effects', effects: [{ k: 'shiftKi' }], ctx: bare },
    );
  }

  /** A Benched yokai of `p`'s changes places with the Active. */
  private swapIn(p: PlayerState, to: InPlay) {
    const old = p.active!;
    this.leaveActive(old);
    p.bench[p.bench.indexOf(to)] = old;
    p.active = to;
    to.movedTurn = this.state.turn;
    for (const m of p.marks) if (m.spot === to.uid) m.spot = old.uid;
  }

  /** Attaches ki from the Ki Well, for a card; false (and a log line) when it can't take any now. */
  private fromWell(ip: InPlay, element: string, n = 1): boolean {
    const problem = this.kiProblem(ip);
    if (problem) {
      this.log(problem);
      return false;
    }
    for (let i = 0; i < n; i++) this.addKi(ip, element);
    const set = n ? this.kiTriggers(ip, element) : [];
    if (set.length) this.queue(...set, ...this.settle());
    return true;
  }

  private cure(ip: InPlay, c: Condition) {
    ip.conditions = ip.conditions.filter((x) => x !== c);
    if (ip.through) ip.through = ip.through.filter((x) => x !== c);
    if (c === 'envenomed') delete ip.venom;
  }

  /** One roll's faces, for a card. The first one after a `sureRoll` succeeds: it's rolled until it does. */
  private faces(r: Roll, who: Side): number[] {
    const p = this.state.players[who];
    const ok = (f: number[]) => {
      const n = f.reduce((a, b) => a + b, 0);
      return n >= r.min && n <= r.max;
    };
    let faces = rollFaces(this.state, r.die);
    if (p.sureRoll) for (let i = 0; i < 500 && !ok(faces); i++) faces = rollFaces(this.state, r.die);
    delete p.sureRoll;
    return this.noted(faces, r.die, who);
  }

  /** Rolls and logs; true on a success. `plain`: a condition's roll, which `sureRoll` isn't for. */
  private roll(r: Roll, what: string, who: Side = this.state.current, checkup?: Condition, plain = !!checkup): boolean {
    const faces = plain ? rollFaces(this.state, r.die) : this.faces(r, who);
    const n = faces.reduce((a, b) => a + b, 0);
    const ok = n >= r.min && n <= r.max;
    const result = ok ? what : en`no`;
    this.show({
      text: en`🎲 ${r.die}: ${n} (needs ${rollText(r).replace(r.die + ' ', '')}) → ${result}.`,
      rolls: [{ who, die: r.die, faces, min: r.min, max: r.max, ok, what, ...(checkup ? { checkup } : {}) }],
    });
    return ok;
  }

  /**
   * One roll against a table of bands: the effects of the band it lands in (none: nothing). The
   * dice screen shows the whole stretch the bands cover as what it needs, unless a band is a
   * fumble ("this attack does nothing"), which it shows the attacker's way round.
   */
  private rollTable(e: Extract<Effect, { k: 'rollTable' }>, who: Side): Effect[] {
    const bad = (x: { then: Effect[] }) => x.then.some((y) => y.k === 'nothing');
    const good = e.bands.filter((x) => !bad(x));
    const [lo, hi] = DIE_RANGE[e.die];
    const want: Roll = { die: e.die, min: good.length ? Math.min(...good.map((x) => x.roll.min)) : lo, max: good.length ? Math.max(...good.map((x) => x.roll.max)) : hi };
    const faces = this.faces(want, who);
    const n = faces.reduce((a, b) => a + b, 0);
    const band = e.bands.find((x) => n >= x.roll.min && n <= x.roll.max);
    const ok = !!band && !bad(band);
    const result = ok ? en`Success` : en`no`;
    this.show({
      text: en`🎲 ${e.die}: ${n} (needs ${rollText(want).replace(e.die + ' ', '')}) → ${result}.`,
      rolls: [{ who, die: e.die, faces, min: want.min, max: want.max, ok, what: en`Success`, bands: good.map((x) => ({ min: x.roll.min, max: x.roll.max })) }],
    });
    return band?.then ?? [];
  }

  /**
   * The Status Die (BattleRules.statusDie): the condition it lands on. With `also`, another die is
   * rolled at the same time, and its number comes back too. Neither is a success or a miss, so
   * `sureRoll` isn't for them.
   */
  /** Both players roll `die`: 1 if `side` rolled higher, -1 if the other did, 0 on a tie. */
  private contest(side: Side, die: Die): number {
    const [mine, theirs] = [side, other(side)].map((x) => this.noted(rollFaces(this.state, die), die, x).reduce((a, b) => a + b, 0));
    const names = [side, other(side)].map((x) => this.state.players[x].name);
    this.show({
      text: en`🎲 ${die}: ${names[0]} ${mine}, ${names[1]} ${theirs}.`,
      rolls: [{ who: side, die, faces: [mine], contest: true }, { who: other(side), die, faces: [theirs], contest: true }],
    });
    return Math.sign(mine - theirs);
  }

  /** The die with this many faces. */
  private dieWith(faces: number): Die | undefined {
    return (Object.keys(DIE_RANGE) as Die[]).find((d) => d !== '2d6' && DIE_RANGE[d][1] === faces);
  }

  /** The Element Die: the element it lands on. No success or miss, so `sureRoll` isn't for it. */
  private rollElement(who: Side): string {
    const { elements } = this.rules;
    const shape = this.dieWith(elements.length);
    if (!shape) throw new BattleError(en`An Element Die needs 4, 6, 8, 10, 12 or 20 faces, not ${elements.length}.`);
    const face = 1 + randInt(this.state, elements.length);
    const element = elements[face - 1];
    this.show({ text: en`🎲 Element Die: ${element}.`, rolls: [{ who, die: shape, faces: [face], elements, what: element }] });
    return element;
  }

  /** The numbers on this attack's Weighted Die now (InPlay.weighted), face 1 first. */
  weightedFaces(ip: InPlay, attack: string, e: Extract<Effect, { k: 'weightedDie' }>): number[] {
    return ip.weighted?.[attack] ?? Array<number>(DIE_RANGE[e.die][1]).fill(e.start);
  }

  /**
   * Rolls a yokai's Weighted Die: the number it lands on. That face then goes up and the opposite one down
   * (opposite faces add up to the number of faces + 1, as on the 3D die). No success or miss, so `sureRoll` isn't for it.
   */
  private rollWeighted(ip: InPlay, attack: string, e: Extract<Effect, { k: 'weightedDie' }>, who: Side): number {
    const amounts = this.weightedFaces(ip, attack, e);
    const at = randInt(this.state, amounts.length);
    const across = amounts.length - 1 - at;
    const next = [...amounts];
    next[at] += e.step;
    next[across] = Math.max(0, next[across] - e.step);
    (ip.weighted ??= {})[attack] = next;
    this.show({ text: en`🎲 Weighted Die: ${amounts[at]}.`, rolls: [{ who, die: e.die, faces: [at + 1], amounts, what: String(amounts[at]) }] }, { die: e.die, amounts: next });
    this.log(en`Weighted Die: that face is now ${next[at]}, and the opposite face ${next[across]}.`);
    return amounts[at];
  }

  /** A yokai's Daruma Die: is it a success? A miss paints an eye; with both painted it's sure, without a roll. A success wipes them. */
  private rollDaruma(ip: InPlay, attack: string, e: Extract<Effect, { k: 'daruma' }>, who: Side): boolean {
    const painted = ip.eyes?.[attack] ?? 0;
    const eyes = (n: number) => ((ip.eyes ??= {})[attack] = n);
    if (painted >= 2) {
      eyes(0);
      const top = DIE_RANGE[e.roll.die][1];
      this.show({ text: en`🎲 Daruma Die: both eyes are painted, so it can't miss.`, rolls: [{ who, die: e.roll.die, faces: [top], look: 'daruma', eyes: 2, sure: true, ok: true }] });
      return true;
    }
    const faces = this.faces(e.roll, who);
    const n = faces.reduce((a, b) => a + b, 0);
    const ok = n >= e.roll.min && n <= e.roll.max;
    const now = eyes(ok ? 0 : painted + 1);
    this.show({
      text: ok ? en`🎲 Daruma Die: ${n}. It hits, and its eyes are blank again.` : now === 2 ? en`🎲 Daruma Die: ${n}. Its second eye is painted: the next one can't miss.` : en`🎲 Daruma Die: ${n}. One of its eyes is painted.`,
      rolls: [{ who, die: e.roll.die, faces, min: e.roll.min, max: e.roll.max, ok, look: 'daruma', eyes: now }],
    });
    return ok;
  }

  /** The Tanuki Die as the opponent's last die: rolls it, and says what it does for the attack. */
  private rollTanuki(e: Extract<Effect, { k: 'tanukiDie' }>, who: Side): Effect[] {
    const as = this.state.players[other(who)].lastDie ?? { die: 'd6' as Die };
    const top = DIE_RANGE[as.die][1];
    const special = as.conditions ?? as.elements ?? as.amounts ?? as.twoFaced;
    if (!special) {
      const faces = this.faces({ die: as.die, min: top, max: top }, who);
      const ok = faces[0] === top;
      this.show({ text: en`🎲 Tanuki Die, as a ${as.die}: ${faces[0]} (needs ${top}).`, rolls: [{ who, die: as.die, faces, min: top, max: top, ok, look: 'tanuki' }] });
      return ok ? [{ k: 'bonus', n: e.per * top }] : [];
    }
    const face = 1 + randInt(this.state, special.length);
    const got = special[face - 1];
    const what = as.conditions ? title(got as Condition) : String(got);
    const amounts = as.amounts ?? as.twoFaced;
    this.show(
      { text: en`🎲 Tanuki Die, as the opponent's last die: ${what}.`, rolls: [{ who, die: as.die, faces: [face], look: 'tanuki', what, ...(as.conditions ? { conditions: as.conditions } : as.elements ? { elements: as.elements } : { amounts }) }] },
      as,
    );
    if (as.conditions) return [{ k: 'condition', c: got as Condition }];
    if (as.elements) return [{ k: 'attachKiSelf', element: got as string }];
    const n: Effect = { k: 'bonus', n: got as number };
    const under = as.twoFaced?.[special.length - face];
    return under ? [n, { k: 'healSelf', n: under }] : [n];
  }

  /** The Kitsune Die: it lands, then its player may turn it upside down. */
  private rollTwoFaced({ faces }: Extract<Effect, { k: 'twoFaced' }>, ctx: EffectContext) {
    const face = 1 + randInt(this.state, faces.length);
    const under = faces.length + 1 - face;
    const [top, bottom] = [faces[face - 1], faces[under - 1]];
    this.show({ text: en`🎲 Kitsune Die: ${top} on top, ${bottom} underneath.`, rolls: [{ who: ctx.side, die: 'd6', faces: [face], amounts: faces, look: 'kitsune' }] });
    const heal = (n: number): Effect[] => (n ? [{ k: 'healSelf', n }] : []);
    const keep: Effect[] = [{ k: 'bank', n: top }, ...heal(bottom)];
    const turn: Effect[] = [{ k: 'bank', n: bottom, turned: { faces, face: under } }, ...heal(top)];
    // With nothing to heal, the bigger number goes on top without asking.
    if (top === bottom || !this.anyone(ctx.self)?.damage) return this.queue({ t: 'effects', effects: bottom > top ? turn : keep, ctx });
    this.ask({ k: 'chooseOne', options: [
      { label: en`Leave it: ${top} damage, heal ${bottom}`, then: keep },
      { label: en`Turn it over: ${bottom} damage, heal ${top}`, then: turn },
    ] }, ctx);
  }

  /** One roll of Chinchirorin. The player stops, rolls again, or puts their kept die in place of one of the three. */
  private chinchirorin(e: Extract<Effect, { k: 'chinchirorin' }>, ctx: EffectContext) {
    const me = this.state.players[ctx.side];
    const { dice: put, at, ...plain } = e;
    const dice = put ?? Array.from({ length: 3 }, () => rollFaces(this.state, 'd6')[0]);
    const { hand, n } = handOf(dice, e);
    if (put) {
      this.log(en`${me.name} uses the kept ${put[at!]}.`);
      this.useKept(me);
    }
    this.show({
      text: hand === 'none' ? en`🎲 Chinchirorin: ${dice.join('-')}, no hand.` : hand === '123' ? en`🎲 Chinchirorin: 1-2-3, bad luck!` : en`🎲 Chinchirorin: ${dice.join('-')}, worth ${n} damage.`,
      rolls: [{ who: ctx.side, die: 'd6', faces: dice, look: 'chinchirorin', hand, worth: n, ...(put ? { kept: at } : {}) }],
    });
    const rolled = (e.rolled ?? 0) + 1;
    const end: Effect[] = hand === '123' ? [{ k: 'bank', n: null }, { k: 'selfDamage', n: e.hurt }] : [{ k: 'bank', n: n || null }];
    const more = !put && hand !== '123' && n < e.big && rolled < e.rolls;
    const roll: Effect[] = [{ ...plain, rolled }];
    const kept = put ? undefined : me.kept;
    const swaps = kept === undefined ? [] : [...new Set(dice)].flatMap((face) => {
      const i = dice.indexOf(face);
      const swapped = dice.map((d, j) => (j === i ? kept : d));
      return handOf(swapped, e).n > n ? [{ label: en`Use the kept ${kept} in place of the ${face}: ${handOf(swapped, e).n} damage`, then: [{ ...plain, rolled, dice: swapped, at: i }] as Effect[] }] : [];
    });
    const options = [
      // With no hand and a roll left, there's nothing to stop for.
      ...(n || !more ? [{ label: n ? en`Stop: ${n} damage` : 'Stop', then: end }] : []),
      ...(more ? [{ label: en`Roll again (${e.rolls - rolled} left)`, then: roll }] : []),
      ...swaps,
    ];
    // The kept die is one more choice when there's a choice anyway. Otherwise only if it's ready; after the last roll it
    // makes the best hand it can by itself.
    const plainOptions = options.length - swaps.length;
    if (plainOptions === 1 && swaps.length) {
      if (!me.keptReady) options.splice(1);
      else if (!more) return this.queue({ t: 'effects', effects: swaps.reduce((x, y) => (handOf((y.then[0] as typeof e).dice!, e).n > handOf((x.then[0] as typeof e).dice!, e).n ? y : x)).then, ctx });
    }
    if (options.length === 1) return this.queue({ t: 'effects', effects: options[0].then, ctx });
    this.ask({ k: 'chooseOne', options }, ctx);
  }

  /** The omikuji box, filled in secret when it's needed. */
  private omikujiBox(): NonNullable<BattleState['omikuji']> {
    const s = this.state;
    return (s.omikuji ??= { sticks: fillBox(s), out: [0, 0, 0], known: [false, false] });
  }

  /** The sticks left in the box change order: nobody knows the next one any more. */
  private shakeBox() {
    const box = this.omikujiBox();
    shuffle(this.state, box.sticks);
    box.known = [false, false];
  }

  /** `who` draws a stick, for their yokai `self` if it's an attack or ability: the fortune that counts. It stays out until the box is empty. */
  private drawOmikuji(who: Side, self?: number): Fortune {
    const s = this.state;
    const p = s.players[who];
    const box = this.omikujiBox();
    const fortune = box.sticks.pop()!;
    box.out[fortune]++;
    box.known = [false, false];
    if (!box.sticks.length) delete s.omikuji;
    const ip = self === undefined ? undefined : this.find(who, self);
    const charm = ip?.gear.find((id) => (this.def(id) as TrainerDef).effects.some((e) => e.k === 'luckyCharm'));
    const saved = fortune !== 0 ? undefined : p.tied ? 'tied' : charm ? 'charm' : undefined;
    s.log.push({ text: en`🎋 ${p.name} draws an omikuji: ${FORTUNES[fortune]}.`, omikuji: { who, fortune, ...(saved ? { saved } : {}) } });
    if (!s.omikuji) this.log(en`That was the last stick: the omikuji box is filled again.`);
    if (saved === 'tied') {
      delete p.tied;
      this.log(en`The Misfortune is tied to the pine, and ${p.name} draws again.`);
      return this.drawOmikuji(who, self);
    }
    if (saved === 'charm') {
      this.log(en`${this.def(charm!).name} turns the Misfortune into a Blessing.`);
      this.dropGear(p, ip!, charm);
      return 1;
    }
    if (fortune === 0) p.misfortunes = { turn: s.turn, n: (p.misfortunes?.turn === s.turn ? p.misfortunes.n : 0) + 1 };
    return fortune;
  }

  /** One more stick (effect pushLuck): a Misfortune loses it all; otherwise the player goes on or stops. */
  private pushLuck(e: Extract<Effect, { k: 'pushLuck' }>, ctx: EffectContext) {
    const { done } = this.state;
    const fortune = this.drawOmikuji(ctx.side, ctx.self);
    if (fortune === 0) {
      done.luck = null;
      return;
    }
    done.luck = (done.luck ?? 0) + (fortune === 2 ? e.great : e.good);
    const drawn = (e.drawn ?? 0) + 1;
    if (drawn >= e.max) return;
    this.ask({ k: 'chooseOne', options: [{ label: en`Stop: ${done.luck} damage`, then: [] }, { label: 'Draw another', then: [{ ...e, drawn }] }] }, ctx);
  }

  private rollStatus(who: Side): Condition;
  private rollStatus(who: Side, also: Die): [Condition, number];
  private rollStatus(who: Side, also?: Die): Condition | [Condition, number] {
    const conditions = this.rules.statusDie!;
    const shape = this.dieWith(conditions.length);
    if (!shape) throw new BattleError(en`A Status Die needs 4, 6, 8, 10, 12 or 20 faces, not ${conditions.length}.`);
    const face = 1 + randInt(this.state, conditions.length);
    const c = conditions[face - 1];
    const other = also ? rollFaces(this.state, also) : null;
    const n = other ? other.reduce((a, b) => a + b, 0) : 0;
    this.show({
      text: other ? en`🎲 Status Die: ${title(c)}, ${also}: ${n}.` : en`🎲 Status Die: ${title(c)}.`,
      rolls: [{ who, die: shape, faces: [face], conditions, what: title(c), ...(other ? { with: { die: also!, faces: other } } : {}) }],
    });
    return other ? [c, n] : c;
  }

  /** Rolls `n` dice at once; returns how many succeeded. One log line, all the dice on it. `more`: would one more success add anything? */
  private rollTogether(r: Roll, n: number, what: string, more: (hits: number) => boolean = () => true): number {
    const faces = Array.from({ length: n }, () => this.faces(r, this.state.current).reduce((a, b) => a + b, 0));
    const hits = faces.filter((f) => f >= r.min && f <= r.max).length;
    this.show({
      text: en`🎲 ${n} ${r.die}: ${faces.join(', ')} (each needs ${rollText(r).replace(r.die + ' ', '')}) → ${hits} × ${what}.`,
      rolls: [{ who: this.state.current, die: r.die, faces, min: r.min, max: r.max, ok: hits > 0, each: true, ...(more(hits) ? {} : { moot: true }), what }],
    });
    return hits;
  }

  /** A checkup's roll with several dice: true when every one succeeds. */
  private rollAll(r: Roll, n: number, what: string, who: Side, checkup: Condition): boolean {
    const faces = Array.from({ length: n }, () => rollFaces(this.state, r.die)[0]);
    const ok = faces.every((f) => f >= r.min && f <= r.max);
    const result = ok ? what : en`no`;
    this.show({
      text: en`🎲 ${n} ${r.die}: ${faces.join(', ')} (all need ${rollText(r).replace(r.die + ' ', '')}) → ${result}.`,
      rolls: [{ who, die: r.die, faces, min: r.min, max: r.max, ok, each: true, what: en`${what}, with all ${n} dice`, checkup }],
    });
    return ok;
  }

  private log(text: string, only?: Side) {
    this.state.log.push(only === undefined ? { text } : { text, only });
  }
}

/** "poisoned" → "Poisoned" */
const title = (c: Condition) => c[0].toUpperCase() + c.slice(1);


/** The effects with every amount `times` over. None: nothing is left but an attack's damage, which becomes 0. */
export function scaled(effects: Effect[], times: number): Effect[] {
  return effects.filter((e) => times > 0 || e.k === 'damage').map((e) => ('n' in e && typeof e.n === 'number' && e.k !== 'drawTo' && e.k !== 'setHp' ? ({ ...e, n: e.n * times } as Effect) : e));
}

/** The effects for k successes: amounts k times over, the ones with no amount k times in a row. */
const times = (effects: Effect[], k: number): Effect[] => effects.flatMap((e) => ('n' in e ? scaled([e], k) : Array<Effect>(k).fill(e)));

/** The copying an attack does, and the roll it needs first, if any. */
export function copying(atk: AttackDef): { copy: Extract<Effect, { k: 'copyAttack' }>; roll?: Roll } | null {
  for (const e of atk.effects) {
    if (e.k === 'copyAttack') return { copy: e };
    const inside = e.k === 'onRoll' ? e.then.find((x) => x.k === 'copyAttack') : undefined;
    if (e.k === 'onRoll' && inside?.k === 'copyAttack') return { copy: inside, roll: e.roll };
  }
  return null;
}

/** Does this attack use another one (one you choose, or a random one)? Such an attack can't be copied itself. */
const copies = (atk: AttackDef): boolean => !!copying(atk) || atk.effects.some((e) => e.k === 'copyRandomAttack');

/** An attack that costs `more` ki of any element; a negative number takes that many Any off its cost. */
function costing(a: AttackDef, more: number): AttackDef {
  if (!more) return a;
  const cost = [...a.cost];
  for (let i = 0; i < more; i++) cost.push(ANY);
  for (let i = 0; i > more; i--) if (cost.includes(ANY)) cost.splice(cost.lastIndexOf(ANY), 1);
  return { ...a, cost };
}

/** Can these ki pay this cost? Element costs need that element; ANY takes whatever is left. */
export function canPay(ki: string[], cost: string[]): boolean {
  const left = [...ki];
  for (const c of cost) {
    if (c === ANY) continue;
    const i = left.indexOf(c);
    if (i < 0) return false;
    left.splice(i, 1);
  }
  return left.length >= cost.filter((c) => c === ANY).length;
}
