/**
 * Battle rules data (docs/yokai/current code/yokai-battles.md): a turn structure with dice instead
 * of coins, element "ki" to pay for attacks, and Clear cards that power a yokai up.
 *
 * The engine knows nothing about a game's elements, names or wording: a game turns its cards into
 * these definitions (Yokai: src/games/yokai/battle/cards.ts parses the card text into effects).
 */

/** Pays any element in a cost. */
export const ANY = 'Any';

export type Die = 'd4' | 'd6' | 'd8' | 'd10' | 'd12' | 'd20' | '2d6';

/** A roll succeeds when the result is between min and max (both included). */
export interface Roll {
  die: Die;
  min: number;
  max: number;
}

/**
 * What can be wrong with an Active yokai (Battle.checkup, and docs/yokai/current code/yokai-battles.md "Conditions").
 * The first five are the usual ones. The rest:
 *   bleeding     takes 20 damage each time it attacks; any healing stops it
 *   envenomed    a poison that grows: 10 at the first checkup, 10 more at each one after
 *   frozen       can't attack or retreat; thaws when an attack damages it, or on 4–6 at a checkup
 *   afraid       its attacks do 20 less damage; shaken off on 4–6 at a checkup
 *   slowed       its attacks and its retreat cost 1 more ki, until the end of its owner's next turn
 *   drowsy       falls Asleep at the end of its owner's next turn
 *   afflicted    can't be healed, and takes 10 more damage from attacks
 *   frostburned  at each checkup, 10 damage for every 40 HP it has left (at least 10); gone on 4–6
 */
export type Condition = 'poisoned' | 'burned' | 'asleep' | 'paralyzed' | 'confused' | 'bleeding' | 'envenomed' | 'frozen' | 'afraid' | 'slowed' | 'drowsy' | 'afflicted' | 'frostburned';
export const CONDITIONS: readonly Condition[] = ['poisoned', 'burned', 'asleep', 'paralyzed', 'confused', 'bleeding', 'envenomed', 'frozen', 'afraid', 'slowed', 'drowsy', 'afflicted', 'frostburned'];

// ------------------------------------------------------------------ which yokai, how many, if

/** Which yokai a card means ("a hurt Fire yokai", "a Great Yokai"). Every rule given must hold. */
export interface YokaiFilter {
  element?: string;
  /** Any of these elements. */
  elements?: string[];
  /** One of these is the yokai's own name, or that of a Clear card on it. */
  names?: string[];
  /** A group it belongs to (YokaiDef.tags). */
  tag?: string;
  /** The Clear stage it has reached (Battle.stageOf), from and to: [0, 0] none, [1, 2] any, [2, 2] a Clear II. */
  clears?: [number, number];
  /** This Clear card (id) is on it. */
  clear?: string[];
  /** Worth at least this many points when knocked out (Battle.worth). */
  worth?: number;
  /** Worth this many points or fewer: 1 leaves out Great Yokai. */
  maxWorth?: number;
  hurt?: boolean;
  /** At most this much HP left. Not for an aura's group: HP itself asks the auras. */
  hpUpTo?: number;
  /** Half its HP or less left. Not for an aura's group either. */
  half?: boolean;
  /** At most this much HP when unhurt. Not for an aura's group either. */
  maxHp?: number;
  /** It has a blank row for another Clear card. */
  room?: boolean;
  /** Any ki on it, or ki of this element. */
  ki?: boolean | string;
  /** At least n ki (of `element`, if set). */
  kiFrom?: { n: number; element?: string };
  /** Any Gear, or this one (id). */
  gear?: boolean | string;
  ability?: boolean;
  /** It has an ability, but not this one (Ability.id). */
  otherAbility?: string;
  /** It has this attack (AttackDef.id). */
  attack?: string;
  /** It got a Clear card this turn. */
  clearedNow?: boolean;
  /** It moved from the Bench to the Active spot this turn. */
  movedIn?: boolean;
  /** An attack damaged it in the Active spot during the turn before this one. */
  struck?: boolean;
  /** It's using its first attack since it came into play (or hasn't used one). */
  firstAttack?: boolean;
  /** Any condition, or this one. */
  condition?: boolean | Condition;
  /** It can't be affected by at least one condition (Gear, an ability, Ward Dice…). */
  immune?: boolean;
}

/** Yokai in play, seen from the player whose card it is. `self`: the attacker, or the yokai with the ability or Gear. */
export interface Group extends YokaiFilter {
  side: 'mine' | 'theirs' | 'both';
  /** target: the yokai that was picked. */
  spot?: 'active' | 'bench' | 'self' | 'target';
  /** Not `self`. */
  other?: boolean;
}

/** Which cards, in a hand, a deck or a discard pile. */
export interface CardFilter {
  kinds?: BattleCardDef['kind'][];
  element?: string;
  names?: string[];
  tag?: string;
  /** Clear cards of this stage. */
  stage?: 1 | 2;
  /** Clear cards that go on a yokai with one of these names. */
  fits?: { names: string[] };
  /** Yokai and Clear cards with this attack (AttackDef.id). */
  attack?: string;
  /** Yokai and Clear cards with at least this retreat cost. */
  retreat?: number;
  /** Yokai with at most this HP. */
  hp?: number;
  /** Yokai and Clear cards worth at least this many points. */
  worth?: number;
  /** These cards. */
  ids?: string[];
  /** Not cards like this. */
  except?: CardFilter;
}

export type Zone = 'hand' | 'deck' | 'discard';

/** Something a card counts. */
export type Count =
  | { of: 'yokai'; group: Group }
  /**
   * Ki (of `element`, if set) on those yokai, together. `kinds`: how many different elements.
   * `pieces`: one that provides 2 (effect doubleKi) still counts as 1, for moving or discarding them.
   */
  | { of: 'ki'; group: Group; element?: string; kinds?: boolean; pieces?: boolean }
  /** Gear on those yokai, together. */
  | { of: 'gear'; group: Group }
  /** Different elements among those yokai. */
  | { of: 'elements'; group: Group }
  /** The most ki of one element that both this yokai and the opponent's Active have. */
  | { of: 'sharedKi' }
  /** Damage on those yokai, HP they have left, or ki in their retreat costs, together. */
  | { of: 'damage' | 'hp' | 'retreat'; group: Group }
  /** Conditions on those yokai, together. */
  | { of: 'conditions'; group: Group }
  /** `top`: only among that many from the top of the deck. */
  | { of: 'cards'; side: 'mine' | 'theirs'; zone: Zone; top?: number; is?: CardFilter }
  /** `last`: only the ones they got during the turn before this one. */
  | { of: 'points'; side: 'mine' | 'theirs'; last?: boolean }
  /** Points they still need to win. */
  | { of: 'toWin'; side: 'mine' | 'theirs' }
  /** Which of your turns this is: 1 on your first. 0 on the opponent's turns. */
  | { of: 'myTurn' }
  /** Your yokai knocked out this battle. `last`: by an attack, during the turn before this one. */
  | { of: 'lost'; last?: boolean; element?: string }
  /** Times your yokai used this attack (AttackDef.id) this battle. `last`: during your last turn. */
  | { of: 'used'; attack: string; last?: boolean }
  /** Supply cards you played this turn. */
  | { of: 'supplies' }
  /** Misfortunes you drew this turn (effect omikuji), except ones that didn't count. */
  | { of: 'misfortunes' }
  /** Whether a Realm is in play (0 or 1). */
  | { of: 'realm' }
  /**
   * What this card or attack has done so far (BattleState.done): cards it moved, discarded or
   * revealed, ki it discarded, yokai it discarded from play. In an attack, do those things `first`.
   */
  | { of: 'done'; what: 'cards'; is?: CardFilter }
  | { of: 'done'; what: 'ki' | 'yokai' }
  | { of: 'sum'; counts: Count[] };

/**
 * Holds when the count is from `min` (default 1) to `max` (default: no limit). "If it's hurt" counts hurt ones.
 * `than`: how much more it is than this other count (so min 1 is "more than", and 0 to 0 "the same").
 * `only`: exactly one of these numbers, instead.
 */
export interface Test {
  count: Count;
  min?: number;
  max?: number;
  than?: Count;
  only?: number[];
}

/**
 * What a player picks (or chance does: `random`). `n`: how many, default 1; with `upTo`, fewer or none is fine.
 * `top`: only that many cards from the top of the deck, shown in order; picking them all puts them in order.
 * `leaves`: it's going out of play, so it can't be a player's last yokai.
 */
export type Pick =
  | { of: 'yokai'; group: Group; uids?: number[]; n?: number; upTo?: boolean; random?: boolean; leaves?: boolean }
  | { of: 'cards'; side: 'mine' | 'theirs'; zone: Zone; top?: number; is?: CardFilter; n?: number; upTo?: boolean; random?: boolean };

/**
 * When a trigger goes off, for the yokai that has it:
 * played: put on the Bench from the hand. cleared: this Clear card was slid on from the hand.
 * ki: ki from the Ki Well was attached to it. foeKi: the opponent attached ki from their Ki Well (the
 * other yokai is the one that got it). damaged: it's Active and an attack damaged it (the
 * other yokai is the attacker). knockedOut: by an attack. knocksOut: its attack knocked out enemy
 * yokai (amounts count once for each). turnStart, turnEnd: its owner's turn. foeTurnEnd: the
 * opponent's. anyTurnEnd: both. checkup: between turns. foeRetreats: the opponent retreated their
 * Active (the other yokai is the new one).
 */
export type When = 'played' | 'cleared' | 'ki' | 'foeKi' | 'damaged' | 'knockedOut' | 'knocksOut' | 'turnStart' | 'turnEnd' | 'foeTurnEnd' | 'anyTurnEnd' | 'checkup' | 'foeRetreats';

/**
 * How long effects stay: 'turn' until this turn ends, 'foeTurn' until the end of the opponent's next turn, 'myTurn' during the
 * next turn of the player whose card it is, 'active' until the yokai leaves the Active spot.
 */
export type Span = 'turn' | 'foeTurn' | 'myTurn' | 'active';

/**
 * What a card does. Attack effects run in order: the ones that change damage first, the rest after
 * the damage lands. Trainer effects run when the card is played.
 */
export type Effect =
  // ---- anywhere: shapes that hold other effects
  /** Do `then` if the test holds, `else` otherwise. In an attack it's checked before the damage. */
  | { k: 'if'; test: Test; then: Effect[]; else?: Effect[] }
  /** Do `then` with every amount (its `n`) times the count. */
  | { k: 'per'; count: Count; then: Effect[] }
  /**
   * Stop until a player has picked (`who`: default the card's owner). `then` runs for each yokai
   * picked, as its target; or once for the cards picked (see moveCards).
   */
  | { k: 'choose'; who?: 'theirs'; pick: Pick; then: Effect[] }
  /** Stop until the player has picked one of these. */
  | { k: 'chooseOne'; who?: 'theirs'; options: { label: string; then: Effect[] }[] }
  /** Do `then` as many times as the count, one after the other (a choice each time, say). */
  | { k: 'repeat'; count: Count; then: Effect[] }
  /**
   * Roll dice (a number or a count of them; `until`: one at a time until one fails). `then` runs for
   * each success: amounts times the successes, effects with no `n` that many times. `by`: what to do
   * for exactly 0, 1, 2… successes.
   */
  | { k: 'eachRoll'; dice: number | Count; until?: boolean; roll: Roll; then?: Effect[]; by?: Effect[][] }
  /** Where the cards picked by `choose` go. 'deck': shuffled in. 'deckTop': the first one picked is on top. `show`: the log names them, to both players or only to this one. `take`: into the hand of the player whose card this is, even when they're the opponent's. */
  | { k: 'moveCards'; to: 'hand' | 'deck' | 'deckTop' | 'deckBottom' | 'discard' | 'bench'; show?: 'both' | 'me'; take?: boolean }
  /**
   * The yokai in the group have these always-on effects and triggers for a while. `live`: whoever is
   * in the group at the time, yokai played later too. Without it they stick to the ones there now,
   * until those leave the Active spot.
   */
  | { k: 'lasting'; on: Group; for: Span; live?: boolean; then: Effect[] }
  /**
   * At the end of the opponent's next turn, `then` runs for whoever is in the spot where the
   * picked yokai is now (that yokai's side is the owner, and it's `self`).
   */
  | { k: 'markSpot'; then: Effect[] }
  // ---- abilities and gear: always on. `if` and `per` can hold these too: they're worked out each time.
  /** Every yokai in the group has these always-on effects. `single`: two of the same card don't add up. */
  | { k: 'aura'; on: Group; single?: boolean; then: Effect[] }
  /** Runs `then` each time this happens to the yokai. `active`: only while it's in the Active spot. `element`: only for ki of it. `min`: only for a hit of at least this much damage ('damaged'). */
  | { k: 'when'; on: When; active?: boolean; element?: string; min?: number; then: Effect[] }
  /** Its attacks (or only this one: AttackDef.id) do n more damage to the opponent's Active. `all`: to any of their Benched yokai it hits, too. `to`: only to an Active like this. */
  | { k: 'power'; n: number; attack?: string; all?: boolean; to?: YokaiFilter }
  /** Its retreat costs n more ki (less: a negative n). */
  | { k: 'retreatCost'; n: number }
  /** It retreats for free. */
  | { k: 'freeRetreat' }
  /** Its attacks cost n more ki of any element (less: a negative n). */
  | { k: 'attackCost'; n: number }
  /** It can't attack, or can't use this attack (AttackDef.id). */
  | { k: 'noAttack'; attack?: string }
  /** When it attacks, its player rolls first: on this roll the attack fails. Several still mean one roll. */
  | { k: 'falter'; roll: Roll }
  /** It has no ability. Only inside `lasting` or `aura` (see Battle.abilityOf). */
  | { k: 'noAbility' }
  /** It has no weakness. */
  | { k: 'noWeakness' }
  /** Weakness damage is doubled for attacks by yokai matching `from`. */
  | { k: 'doubleWeakness'; from?: YokaiFilter }
  /**
   * Attacks do no damage to it: only those by a yokai like `from`, and only up to `max` damage, if set.
   * `bench`: while it's on the Bench, the opponent's attacks and abilities do none.
   */
  | { k: 'noDamage'; from?: YokaiFilter; max?: number; bench?: boolean }
  /** No ki can be attached to it from the Ki Well. */
  | { k: 'noKi' }
  /** Poison does n more damage to it. */
  | { k: 'poisonUp'; n: number }
  /** It can't be healed. */
  | { k: 'noHeal' }
  /** When it's knocked out, however that happens, the opponent gets no points for it: on a success, if there's a `roll`. */
  | { k: 'noPoints'; roll?: Roll }
  /**
   * An attack's damage to it is n less, or nothing at all with no n: on a success, if there's a `roll`.
   * `once`: only the first time since it came into play.
   */
  | { k: 'ward'; roll?: Roll; n?: number; once?: boolean }
  /** When an attack's damage would knock it out, it keeps 10 HP instead: on a success, if there's a `roll`. */
  | { k: 'endure'; roll?: Roll }
  /** Each `element` ki on it provides 2. Several still mean 2. */
  | { k: 'doubleKi'; element: string }
  /** It's a yokai of these elements too. Only on its own ability (see Battle.elementsOf). */
  | { k: 'alsoElement'; elements: string[] }
  /** It can have up to n Gear. */
  | { k: 'gearSlots'; n: number }
  /** Clear cards that fit a yokai with one of these names fit it too. */
  | { k: 'fitsAs'; names: string[] }
  /** Its player can't put Clear cards from their hand on it. */
  | { k: 'noClear' }
  /** It can take a Clear card from the hand on its player's first turn, and on the turn it was played. */
  | { k: 'earlyClear' }
  /** This attack (AttackDef.id) of its rolls n more dice. */
  | { k: 'moreDice'; attack: string; n: number }
  /** This attack (AttackDef.id) of its picks a yokai at random n more times (randomHits). */
  | { k: 'moreHits'; attack: string; n: number }
  /**
   * Once a turn for all abilities with this name, its player may roll again after rolling for an
   * attack by one of their yokai (of `element`, if set), or for an Item, Supply or Gear ('card').
   * Only on an ability (see Battle.rerollFor).
   */
  | { k: 'reroll'; for: 'attack' | 'card'; element?: string }
  /** The same, after its player draws an omikuji for anything: the stick goes back, the box is shaken, and they draw again. */
  | { k: 'redraw' }
  // ---- omikuji: a hidden box of sticks (BattleState.omikuji)
  /** Draw a stick: `by` says what each fortune does (by[0] a Misfortune, by[1] a Blessing, by[2] a Great Blessing). */
  | { k: 'omikuji'; by: Effect[][] }
  /**
   * Draw up to `max` sticks, stopping when the player likes: `good` or `great` damage for each, and none at all
   * after a Misfortune. Done `first`; `pushedDamage` then does the damage. `drawn`: filled in by the rules.
   */
  | { k: 'pushLuck'; max: number; good: number; great: number; drawn?: number }
  | { k: 'pushedDamage' }
  /** Look at the next stick, then shake the box or leave it. */
  | { k: 'peekOmikuji' }
  /** The sticks in the box change order. */
  | { k: 'shakeOmikuji' }
  /** Its player learns how many sticks are in the box, or how many of them are Misfortunes. */
  | { k: 'countOmikuji'; what: 'sticks' | 'misfortunes' }
  /** The first Misfortune its player draws this turn doesn't count: they draw again. */
  | { k: 'tieOmikuji' }
  /** Always on (Gear): the first Misfortune this yokai draws counts as a Blessing; then the Gear is discarded. */
  | { k: 'luckyCharm' }
  // ---- inside a trigger (when)
  /** n damage to the other yokai: the attacker, or the opponent's Active. An ability you use: the opponent's Active. */
  | { k: 'hitFoe'; n: number }
  /** This yokai is knocked out. */
  | { k: 'faint' }
  /** The Gear this is written on is discarded. */
  | { k: 'discardThis' }
  /** When knocked out: its ki (of `element`, if set) move to one of its player's Benched yokai (the player picks it). `ki`: filled in by the rules. */
  | { k: 'willKi'; element?: string; ki?: string[] }
  // ---- attacks: when and for how much they can be used
  /** It can only be used if the test holds. Abilities, Items and Supplies too. `why`: what to tell a player who tries. */
  | { k: 'needs'; test: Test; why?: string }
  /** If the test holds, this is what it costs. */
  | { k: 'altCost'; test: Test; cost: string[] }
  // ---- attacks: damage
  /** Done before the damage is worked out, choices too, so the damage can count it (see Count 'done'). Not inside other effects. */
  | { k: 'first'; then: Effect[] }
  /** The damage to the opponent's Active ignores its weakness, and/or everything that protects it. */
  | { k: 'pierce'; weakness?: boolean; effects?: boolean }
  /** Do `then` if the attacker has at least `extra` more `element` ki than the attack costs. */
  | { k: 'extraKi'; element: string; extra: number; then: Effect[] }
  /** Roll once; `then` on a success, `else` otherwise. */
  | { k: 'onRoll'; roll: Roll; then: Effect[]; else?: Effect[] }
  /** Roll once; the band the number falls in happens ("On 11–15, X. On 16–20, Y."). No band: nothing. */
  | { k: 'rollTable'; die: Die; bands: { roll: Roll; then: Effect[] }[] }
  /** The attack does nothing at all (no damage, no other effects). */
  | { k: 'nothing' }
  | { k: 'bonus'; n: number }
  /** The attack's damage is n, whatever is printed. */
  | { k: 'damage'; n: number }
  /** Roll `dice` dice: the damage is `per` for each success. With at least `min` of them, `then` too. */
  | { k: 'perRoll'; dice: number; roll: Roll; per: number; min?: number; then?: Effect[] }
  /**
   * Roll this attack's own die (the Weighted Die), which starts with `start` on every face: the damage is the
   * number it lands on. Then that face goes up by `step` and the opposite one down by it, never below 0.
   * The yokai remembers the faces (InPlay.weighted).
   */
  | { k: 'weightedDie'; die: Die; start: number; step: number }
  /**
   * The Daruma Die: on a success, `n` more damage, and both its eyes are blank again. A miss paints an eye; with both
   * painted there's no roll, and it's a sure success. The yokai remembers the eyes (InPlay.eyes).
   */
  | { k: 'daruma'; roll: Roll; n: number }
  /**
   * Chinchirorin, done `first`: 3 d6 up to `rolls` times, stopping when the player likes. A pair is worth `per` times the
   * third die, three of a kind or 4-5-6 `big`; 1-2-3 ends it with `hurt` damage to this yokai. `pushedDamage` then does
   * the damage. Filled in by the rules: `rolled`, how many rolls are done; `dice`, the hand with the kept die in it (at `at`).
   */
  | { k: 'chinchirorin'; rolls: number; per: number; big: number; hurt: number; rolled?: number; dice?: number[]; at?: number }
  /** The Kitsune Die, done `first`: the player picks which way up it stays. The top is the damage (`pushedDamage`), the bottom heals this yokai. Opposite faces: first and last, and so on. */
  | { k: 'twoFaced'; faces: number[] }
  /** The damage `pushedDamage` will do; null: the attack does nothing. Turned: the Kitsune Die is shown turning over onto that face. */
  | { k: 'bank'; n: number | null; turned?: { faces: number[]; face: number } }
  /** The Tanuki Die: the last die the opponent rolled (PlayerState.lastDie), or a d6. On its highest number, `per` times that more damage; special dice do their own thing. */
  | { k: 'tanukiDie'; per: number }
  /** Lights the Candle Die (BattleState.candle), unless one is lit. */
  | { k: 'candle'; n: number }
  /** Always on: the Candle Die does no damage to this yokai. */
  | { k: 'candleProof' }
  /** Roll a d6 and keep it (PlayerState.kept): once, it can take the place of a d6 its player rolled for an attack or a card. */
  | { k: 'keepDie' }
  /** Roll until a failure: the damage is `per` for each success. */
  | { k: 'rollUntilFail'; roll: Roll; per: number }
  /** +bonus if the attacker has at least `extra` more `element` ki than the attack costs. */
  | { k: 'extraKiBonus'; element: string; extra: number; bonus: number }
  /**
   * Use an attack of one of these yokai (default: any of the opponent's; the player picks it, see
   * Battle.copyable). Nothing if the ki doesn't pay for it, unless it's `free`. Inside onRoll's
   * `then`, it's rolled for after the pick.
   */
  | { k: 'copyAttack'; from?: Group; free?: boolean }
  /** Roll `dice` dice: +n if every one succeeds. */
  | { k: 'allRoll'; dice: number; roll: Roll; n: number }
  /** `times` times, n damage to one of the opponent's yokai picked at random. */
  | { k: 'randomHits'; times: number; n: number }
  /** n damage to one of the opponent's yokai (the player picks it; weakness only on the Active). */
  | { k: 'snipe'; n: number }
  /** n damage to the yokai picked by `choose`. Their Active takes it like any attack's damage (boosts, weakness); the rest just n. */
  | { k: 'strike'; n: number }
  // ---- attacks: after the damage
  /** n damage to each yokai in the group: no boosts, no weakness. */
  | { k: 'hitGroup'; on: Group; n: number }
  /** Do `then` if the attack's damage knocks out the defender. */
  | { k: 'ifKnockedOut'; then: Effect[] }
  /** The opponent's Active is knocked out. */
  | { k: 'knockOutFoe' }
  /** The opponent's Active has only n HP left; with no n, half of what it has, rounded down to a ten. */
  | { k: 'setHp'; n?: number }
  /** Return the opponent's newest Clear card to their hand after the attack. */
  | { k: 'returnNewestClear' }
  /** Deal n normal attack damage to the new Active after the current attack's knock-outs. */
  | { k: 'secondAttack'; n: number }
  /** Use an attack from a random yokai in the opponent's hand or deck as this attack. */
  | { k: 'copyRandomAttack' }
  /** Discard the Realm currently in play. */
  | { k: 'discardRealm' }
  /** Use a random Supply's effect without moving the card from the opponent's hand/deck. */
  | { k: 'borrowSupply'; zone: 'hand' | 'deck' }
  /** Shuffle a card from your hand into your deck, then take a random card of this kind. */
  | { k: 'tradeHandCard'; kinds: BattleCardDef['kind'][] }
  /** Discard this turn's ki and generate the next one now. */
  | { k: 'cycleKi' }
  /** This turn's ki and the next one change places. */
  | { k: 'swapKi' }
  /** Your next ki becomes one of your deck's types: the player picks it. `to`: filled in by the rules. */
  | { k: 'pickNextKi'; to?: string }
  /** Roll the Element Die (one of BattleRules.elements on each face): this turn's ki becomes what it lands on. */
  | { k: 'elementDie' }
  /** Your next ki goes onto the yokai picked, and a new next one is generated. */
  | { k: 'attachNextKi' }
  | { k: 'discardOwnKi'; element: string; n: number }
  | { k: 'selfDamage'; n: number }
  | { k: 'healSelf'; n: number }
  /** This yokai (on an Item or Supply, your Active) heals n at the end of its owner's turn, `turns` of their turns from now (1: their next one). */
  | { k: 'healLater'; n: number; turns: number }
  /**
   * The opponent's Active (in a trigger, the other yokai) gets a condition. `to: 'self'`: the
   * attacker or the yokai it's written on; on an Item or Supply, your Active.
   * `poison`: damage at each checkup in place of the usual. `wake`: how many dice must all succeed to wake it.
   * `through`: it lands even on a yokai that can't be affected by it, and stays.
   */
  | { k: 'condition'; c: Condition; to?: 'self'; poison?: number; wake?: number; through?: true }
  /** The attacker's conditions all move to the opponent's Active (the ones it can't have are lost). */
  | { k: 'passConditions' }
  /** The opponent's Active loses this condition, if it has it. */
  | { k: 'cureFoe'; c: Condition }
  /** If this attack knocks out a yokai with this condition, the opponent's new Active gets it. */
  | { k: 'spread'; c: Condition }
  /** A Doom die on the opponent's Active: rolled now, it counts down at each checkup, and after 1 that yokai takes `n` damage. */
  | { k: 'doom'; die: Die; n: number }
  /** Each player rolls this die: `then` if yours is higher, `else` if theirs is, nothing on a tie. */
  | { k: 'contest'; die: Die; then: Effect[]; else?: Effect[] }
  /** Always on: when a condition would affect this yokai, roll; a success stops it. */
  | { k: 'resist'; roll: Roll }
  /** The opponent's Active gets one of these at random, not one it has already. */
  | { k: 'randomCondition'; from: Condition[] }
  /** This yokai loses all its conditions. */
  | { k: 'cureSelf' }
  | { k: 'defenderCantAttack' }
  | { k: 'defenderCantRetreat' }
  /** One of the defender's attacks, picked at random, can't be used during its next turn. */
  | { k: 'sealAttack' }
  | { k: 'discardDefenderKi' }
  | { k: 'benchSpread'; n: number }
  | { k: 'noSupplyNextTurn' }
  /** The attacker takes n less damage from attacks during the opponent's next turn. */
  | { k: 'reduceNextTurn'; n: number }
  /** During the opponent's next turn, attacks do no damage to the attacker and have no effect on it. */
  | { k: 'protect' }
  | { k: 'discardAllKi' }
  /** n damage to one of the opponent's Benched yokai (the player picks it). */
  | { k: 'snipeBench'; n: number }
  /** n damage to one of the attacker's own Benched yokai (the player picks it). */
  | { k: 'hitOwnBench'; n: number }
  /** Heal the attacker by the damage it did to the defender. */
  | { k: 'drain' }
  /** The defender's attacks do n less during its next turn. */
  | { k: 'weakenNextTurn'; n: number }
  /** The attacker changes places with one of its Benched yokai (the player picks it). */
  | { k: 'switchSelf' }
  /** The defender and its Clear cards are shuffled into their owner's deck, or go to their hand or discard pile. No points. */
  | { k: 'shuffleAway'; to?: 'hand' | 'discard' }
  /** The attacker and everything on it but ki is shuffled into its owner's deck. */
  | { k: 'shuffleSelf' }
  /** The opponent discards a random card from their hand. */
  | { k: 'discardOppHand' }
  /** One random yokai with one of these names goes from the deck to the Bench. */
  | { k: 'benchFromDeck'; names: string[] }
  /** Roll `dice` dice: that many `element` ki to one of your Benched `element` yokai (the player picks it). */
  | { k: 'rollKiBench'; dice: number; roll: Roll; element: string }
  /** Attach an `element` ki to this yokai (the attacker, or the one with the ability). */
  | { k: 'attachKiSelf'; element: string }
  // ---- ki, cards and yokai: anywhere
  /** n temporary ki (InPlay.tempKi) to this yokai or your Active: not from the Ki Well, and gone at the end of the turn, used or not. */
  | { k: 'tempKi'; n: number; element: string; to: 'self' | 'active' }
  /** n ki from the Ki Well to the yokai picked (`self`: to this one). `from`: one of these at random; with neither, one of your deck's at random. An `element` of ANY is an Any ki: it pays only Any costs. */
  | { k: 'wellKi'; n: number; element?: string; from?: string[]; self?: boolean }
  /**
   * n ki (all, if not set; of `element`, if set) move from each of these yokai to this one, to your
   * Active, or to the opponent's (foe). One ki from one yokai with several kinds: the player picks which.
   */
  | { k: 'gatherKi'; on: Group; to: 'self' | 'active' | 'foe'; n?: number; element?: string; random?: boolean }
  /** n ki (default 1; of `element`, if set; or random ones) from your discard pile to this yokai, to your Active, or to the one picked. */
  | { k: 'pileKi'; to: 'self' | 'active' | 'target'; n?: number; element?: string }
  /** n ki of different elements from your discard pile, each to one of these yokai (the player picks). `used`: filled in by the rules. */
  | { k: 'spreadPile'; on: Group; n: number; used?: string[] }
  /** n random ki (of `element`, if set) are discarded from among the ones on these yokai. */
  | { k: 'discardKi'; on: Group; n: number; element?: string }
  /** n ki (all, if not set; of `element`, if set) move to the yokai picked, from this one (`fromBefore`: from the one picked before it). */
  | { k: 'giveKi'; n?: number; element?: string; random?: boolean; fromBefore?: boolean }
  /** Move ki between your yokai, one at a time, until you've had enough. */
  | { k: 'shiftKi' }
  /** A random ki on the opponent's Active (`next`: the ki they get next) becomes one of these at random. */
  | { k: 'changeKi'; to: string[]; next?: boolean }
  /** n damage (all of it, if not set) moves from each of these yokai to this one, or to the opponent's Active. */
  | { k: 'moveDamage'; on: Group; n?: number; to?: 'foe' }
  /** This Benched yokai changes places with your Active. */
  | { k: 'switchIn' }
  /** Your turn ends. */
  | { k: 'endTurn' }
  /** Heal each yokai in the group. */
  | { k: 'healGroup'; on: Group; n: number }
  /** The Gear on these yokai is discarded, shuffled into its owner's deck, or goes back to their hand. `one`: only one Gear of each (the player picks it); `only`: this one (id). */
  | { k: 'stripGear'; on: Group; to?: 'deck' | 'hand'; one?: boolean; only?: string }
  /** The yokai picked is discarded from play. No points. */
  | { k: 'discardYokai' }
  /**
   * The yokai picked goes to its owner's hand with its Clear cards (its Gear and ki are discarded),
   * or is shuffled into their deck with its Gear too. No points.
   */
  | { k: 'takeBack'; to: 'hand' | 'deck' }
  /** A random Clear card from your deck that fits this yokai (`target`: the one picked) goes onto it. */
  | { k: 'clearSelf'; target?: boolean }
  /** A Clear II of its line from your hand goes onto one of your yokai with no Clear cards, with no Clear I. */
  | { k: 'skipClear' }
  /** The top n cards of a deck are discarded. */
  | { k: 'mill'; side: 'mine' | 'theirs'; n: number }
  /** Show both players these cards in your hand, or the top n of your deck (which is then shuffled). `deck`: show you these cards in the opponent's deck. */
  | { k: 'reveal'; top?: number; is?: CardFilter; deck?: 'theirs' }
  /** Look at the top n cards of a deck and put them back in any order. */
  | { k: 'arrange'; side: 'mine' | 'theirs'; n: number }
  /** The opponent discards cards (they pick) until they have n in their hand. */
  | { k: 'discardDown'; n: number }
  /** Each player shuffles their hand into their deck and draws as many cards. */
  | { k: 'redrawHands' }
  /** The first of the next dice you roll this turn for an attack, an ability or a card succeeds. */
  | { k: 'sureRoll' }
  /** The cards picked by `choose` are shown, to both players or only to this one. */
  | { k: 'showCards'; to: 'both' | 'me' }
  | { k: 'shuffleDeck' }
  /** Shuffle your hand into your deck. */
  | { k: 'shuffleHand' }
  /** The opponent can't play these kinds of card during their next turn. */
  | { k: 'lockCards'; kinds: BattleCardDef['kind'][] }
  // ---- abilities
  /** Attach an `element` ki to your Active, if it's an `element` yokai. */
  | { k: 'attachKiActive'; element: string }
  | { k: 'healEach'; n: number }
  /** Your Active loses one of its conditions at random. */
  | { k: 'cureRandom' }
  /** n damage to one of the opponent's yokai (the player picks it). */
  | { k: 'abilityHit'; n: number }
  /** One of the opponent's Benched yokai with no Clear cards becomes their Active (the player picks it). */
  | { k: 'pullIn' }
  /** Always on: attacks do n less damage to this yokai (more: a negative n); only those by a yokai like `from`, if set. */
  | { k: 'armor'; n: number; from?: YokaiFilter }
  /** Always on: in the Active spot, the opponent can't play Supply cards. */
  | { k: 'lockSupply' }
  /** While this yokai is Active, its opponent can't play Realms from hand. */
  | { k: 'lockRealm' }
  /** While this yokai is in play, neither player can attach Gear from their hand. */
  | { k: 'lockGear' }
  /** Attach an `element` ki to one of your Benched `element` yokai (the player picks it). */
  | { k: 'attachKiBench'; element: string }
  // ---- items and supplies
  /** Draw n cards. `both`: the opponent too. */
  | { k: 'draw'; n: number; both?: boolean }
  /** A copy of this card (its id), from outside the game, into your hand. */
  | { k: 'makeCard'; card: string }
  /** Draw until you have n cards ('theirs': as many as the opponent). */
  | { k: 'drawTo'; n: number | 'theirs' }
  /** One random yokai, or with `clears` yokai or Clear card (of `element`, if set), from the deck into the hand. */
  | { k: 'drawYokai'; element?: string; clears?: boolean }
  /** Heal one of your yokai (of `element` or these names, if set): the player picks it. It also loses the conditions in `cure`. */
  | { k: 'heal'; n: number; element?: string; names?: string[]; cure?: Condition[] }
  /**
   * Play this card into play as a yokai with `hp` HP, no element, no attacks; it can't retreat.
   * `slots`: Clear cards it takes (an Item that comes to life). With one on, it's a yokai like any other.
   */
  | { k: 'decoy'; hp: number; slots?: number; ownClears?: boolean }
  /** Pick one of your `element` yokai; roll until a failure and attach that many `element` ki to it. */
  | { k: 'rollAttachKi'; element: string; roll: Roll }
  | { k: 'boostAll'; n: number }
  /** This turn, attacks by yokai with these names do +n. */
  | { k: 'boostNamed'; n: number; names: string[] }
  /** This turn, knocking out the opponent's Active with an attack by one of these gives n more points. */
  | { k: 'morePoints'; n: number; names: string[] }
  /** Put your Active (one of these names) and its Clear cards into your hand. */
  | { k: 'returnActive'; names: string[] }
  /** Attach an `element` ki to one of your yokai with these names (the player picks it). */
  | { k: 'attachKiTo'; element: string; names: string[] }
  /** The opponent's Active goes to their Bench; they pick the new Active. `bare`: only one with no Clear cards (Items). */
  | { k: 'switchOpponent'; bare?: boolean }
  /** Move all `element` ki from your Bench to your Active (one of these names). */
  | { k: 'moveBenchKi'; element: string; names: string[] }
  | { k: 'retreatDiscount'; n: number }
  | { k: 'revealOppHand' }
  | { k: 'lookTop'; n: number; side?: 'theirs' }
  /** The opponent shuffles their hand into their deck and draws n. */
  | { k: 'oppShuffleDraw'; n: number }
  /** Attach an `element` ki from your discarded ki to your Active, if it's an `element` yokai. */
  | { k: 'attachKiFromPile'; element: string }
  /** Roll `dice` dice: if every one succeeds, the opponent's Active loses a random ki. */
  | { k: 'rollDiscardKi'; dice: number; roll: Roll }
  /** A random card from either hand is shown and shuffled into its owner's deck. */
  | { k: 'spinHands' }
  /** Pick one of your `element` yokai: a random Clear card from your deck that fits it goes onto it. */
  | { k: 'clearFromDeck'; element: string }
  /** A random yokai from the opponent's discard pile goes onto their Bench. */
  | { k: 'reviveOpp' }
  /** Heal one of your yokai that has ki (the player picks it); it then loses a random ki. */
  | { k: 'healLoseKi'; n: number }
  /** Heal your Active; on a success this card goes back to your hand. */
  | { k: 'healActiveKeep'; n: number; roll: Roll }
  /** Your Active loses all its conditions. */
  | { k: 'cureActive' }
  /** On a success, a random Item goes from your deck to your hand. */
  | { k: 'rollDrawItem'; roll: Roll }
  /** Roll the Status Die (BattleRules.statusDie): both Active yokai are now affected by the condition it lands on. */
  | { k: 'statusDice' }
  /**
   * Roll the Status Die and a `die` together: during the opponent's next turns, as many as the `die`
   * shows, your Active yokai can't be affected by the condition the Status Die lands on.
   */
  | { k: 'wardDice'; die: Die }
  /** Discard the Gear on one of the opponent's yokai (the player picks it). */
  /** Move a ki of one of these elements from one of your Benched yokai (the player picks it) to your Active. */
  | { k: 'moveKi'; elements: string[] }
  /** Shuffle n other cards from your hand (the player picks them: the action's `cards`) into your deck. */
  | { k: 'trim'; n: number }
  /** Heal your Active and cure one of its conditions at random. */
  | { k: 'healCure'; n: number }
  // ---- gear: always on for the yokai it's attached to (armor and triggers too)
  | { k: 'hpUp'; n: number }
  /** No condition can affect it, or only not these. It recovers from the ones it has. */
  | { k: 'immune'; to?: Condition[] }
  /** When knocked out: the yokai goes to its owner's hand. */
  | { k: 'rescue' }
  /** Attacks do nothing to it but damage. */
  | { k: 'veil' }
  /** When knocked out: n of its `element` ki go to its owner's Benched yokai, 1 each. */
  | { k: 'passKi'; element: string; n: number };

/** Effects that are always on: an ability with one of these has no button. */
export const ALWAYS_ON: ReadonlySet<Effect['k']> = new Set<Effect['k']>(['aura', 'when', 'power', 'retreatCost', 'attackCost', 'noAttack', 'falter', 'noAbility', 'noWeakness', 'doubleWeakness', 'noDamage', 'noKi', 'poisonUp', 'noHeal', 'noPoints', 'armor', 'lockSupply', 'lockRealm', 'lockGear', 'hpUp', 'immune', 'veil', 'freeRetreat', 'ward', 'endure', 'doubleKi', 'alsoElement', 'gearSlots', 'fitsAs', 'noClear', 'earlyClear', 'moreDice', 'moreHits', 'reroll', 'redraw', 'luckyCharm', 'candleProof', 'resist']);

/** Effects only an attack can have: what happens to its damage, or after it. The card reader refuses them on an ability. */
export const ATTACK_ONLY: ReadonlySet<Effect['k']> = new Set<Effect['k']>(['first', 'altCost', 'pierce', 'extraKi', 'nothing', 'bonus', 'damage', 'perRoll', 'weightedDie', 'daruma', 'chinchirorin', 'twoFaced', 'bank', 'tanukiDie', 'pushLuck', 'pushedDamage', 'rollUntilFail', 'extraKiBonus', 'copyAttack', 'copyRandomAttack', 'allRoll', 'randomHits', 'snipe', 'strike', 'ifKnockedOut', 'returnNewestClear', 'secondAttack', 'discardOwnKi', 'defenderCantAttack', 'defenderCantRetreat', 'benchSpread', 'noSupplyNextTurn', 'reduceNextTurn', 'discardAllKi', 'snipeBench', 'hitOwnBench', 'drain', 'weakenNextTurn', 'shuffleAway', 'shuffleSelf', 'attachKiBench']);

export interface AttackDef {
  /** What other card text calls it: the name as the cards' file writes it, never translated. */
  id: string;
  name: string;
  /** Element ids, or ANY. */
  cost: string[];
  /** Printed damage (0 for effect-only attacks). */
  damage: number;
  text: string | null;
  effects: Effect[];
}

export interface Ability {
  /** What other card text calls it: the name as the cards' file writes it, never translated. */
  id: string;
  name: string;
  text: string;
  effects: Effect[];
  /** Always on: nothing to use. */
  passive?: boolean;
  /** Only while this yokai is in the Active spot, or only on the Bench. */
  activeOnly?: boolean;
  benchOnly?: boolean;
  /** As often as you like during your turn (without it: once a turn). */
  often?: boolean;
}

/**
 * What a Clear card does to the ability the yokai has under it:
 *   adds       the yokai keeps it, and gets the Clear card's too
 *   replaces   the Clear card's takes its place (and that of every other under it)
 *   unchanged  it stays as it is; the Clear card has none
 *   removes    it's gone; the Clear card has none
 */
export type AbilityChange = 'adds' | 'replaces' | 'unchanged' | 'removes';

/** An ability a yokai in play has, and the card (id) it's written on: its own or a Clear card's. */
export interface HeldAbility {
  ability: Ability;
  card: string;
}

export interface YokaiDef {
  kind: 'yokai';
  id: string;
  name: string;
  element: string | null;
  /** A dual card's second element: it counts as both (for the weakness it hits, and for cards that name either). It still has one weakness. */
  element2?: string;
  hp: number;
  weakness: string | null;
  /** Extra damage this yokai deals to a weakness; defaults to BattleRules.weaknessBonus. */
  weaknessBonus?: number;
  retreat: number;
  /** Points for knocking it out: 1, or more for the stronger tiers. */
  points: number;
  /** The printed attack rows (1 or 2). Clear cards fill the rows after them. */
  attacks: AttackDef[];
  /** Blank rows for Clear cards: 0, 1 (a Clear I) or 2 (a Clear I, then a Clear II). */
  clearSlots: number;
  /** Rows its own line needs, when that is more than `clearSlots`: the extra ones only take Clear cards that name it. */
  ownSlots?: number;
  /** Only takes Clear cards that name it, not the ones for any yokai. */
  ownClears?: boolean;
  /** Once during your turn, or always on. */
  ability?: Ability;
  /** Groups it belongs to, which other cards can name. */
  tags?: string[];
}

export interface ClearDef {
  kind: 'clear';
  id: string;
  name: string;
  /** null: no element, only on Clear cards that fit any yokai. It costs only Any ki, and leaves the yokai its own element. */
  element: string | null;
  /** A dual Clear card's second element: the yokai it's on is this element too, while it's the newest. */
  element2?: string;
  /** 1 fills a yokai's first blank row, 2 its second (after a Clear I). */
  stage: 1 | 2;
  hpBonus: number;
  /** An evolution's whole HP: what its yokai has with it on, whichever printing is under it. Left out: it adds `hpBonus`. */
  hp?: number;
  /** The rows it adds to its yokai: 1 or 2. */
  attacks: AttackDef[];
  /** The yokai it's on gets this ability. */
  ability?: Ability;
  /** What happens to the ability under it. Left out: 'replaces' with an ability of its own, 'unchanged' without. */
  abilityChange?: AbilityChange;
  /** The yokai it's on is worth at least this many points when knocked out. */
  points: number;
  /** Groups the yokai it's on belongs to as well. */
  tags?: string[];
  /**
   * The weakness (null: none) and retreat cost of the yokai while this is its latest Clear card; left
   * out, the yokai keeps its own. On a decoy: those of the yokai it turns into.
   */
  weakness?: string | null;
  /** Overrides the yokai's weakness bonus while this Clear card is on it. */
  weaknessBonus?: number;
  retreat?: number;
  /**
   * Which yokai it can go on: these card ids, and/or yokai of these elements (a yokai passes if it
   * matches either list). Both null = any yokai. Games usually default to the Clear card's element.
   */
  fits: { yokai: string[] | null; elements: string[] | null };
  /** Clear II only: row 2 must hold one of these Clear cards (an evolution line). null = any Clear I. */
  after: string[] | null;
}

export interface TrainerDef {
  /** item: any number a turn. supply/realm: one a turn. gear: any number, each attached to a yokai. */
  kind: 'item' | 'supply' | 'gear' | 'realm';
  id: string;
  name: string;
  text: string;
  effects: Effect[];
  /** Realms can have a button effect each player may use once on their turn. */
  use?: Effect[];
  /**
   * gear only. `element`, `names`, `tag` and `retreat` (at least this retreat cost) say which yokai
   * it can go on; with `clears`, it only works while the yokai is at exactly that Clear stage (0: none).
   */
  needs?: { element?: string; names?: string[]; tag?: string; retreat?: number; clears?: number };
}

export type BattleCardDef = YokaiDef | ClearDef | TrainerDef;

/** Everything the rules need to know about a game. */
export interface BattleRules {
  cards: Record<string, BattleCardDef>;
  /** Element ids a deck may pick for its ki. */
  elements: string[];
  /** Extra damage when the attacker's element is the defender's weakness. */
  weaknessBonus: number;
  pointsToWin: number;
  handLimit: number;
  benchSize: number;
  openingHand: number;
  deckSize: number;
  /** Copies of one card a deck may hold. */
  /** Cards with the same name in one deck. */
  maxCopies: number;
  /** After this many turns (both players' together) the battle ends: most points wins, level is a draw. */
  turnLimit: number;
  /** The Status Die: the condition on each face, face 1 first (effects statusDice, wardDice). Left out: no such die. */
  statusDie?: Condition[];
  /** Element reactions: an attack of this element on an Active with this condition. Left out: none. */
  reactions?: Reaction[];
}

/**
 * An attack whose attacker is `element` hits an Active that is `condition`: `bonus` more damage
 * (counted like weakness, in the preview too), and `cures` takes the condition away once it hits.
 */
export interface Reaction {
  element: string;
  condition: Condition;
  bonus?: number;
  cures?: boolean;
}

/** Always-on effects and triggers that only stay for a while (effect `lasting`). */
export interface Lasting {
  effects: Effect[];
  /** The turns they hold, both included. `until` null: no limit. */
  from: number;
  until: number | null;
  /** The card that gave them. */
  card: string;
  /** A die rolled for how long they last (Ward Dice's d4): the screen shows it beside the yokai, on the turns left. */
  die?: Die;
}

/** A yokai (or decoy) in play. */
export interface InPlay {
  uid: number;
  card: string;
  clears: string[];
  /** The Gear attached to it: one, unless it has room for more (effect gearSlots). */
  gear: string[];
  damage: number;
  /** Element ids, oldest first; temporary ones (tempKi) always at the end. */
  ki: string[];
  /** How many of its ki are temporary: the last ones in `ki`. They count and pay like any other, are the first to go, and fade at the end of the turn. */
  tempKi?: number;
  conditions: Condition[];
  /** Conditions that got past its immunities (effect condition `through`): they stay anyway. */
  through?: Condition[];
  /** A Doom die on it (effect doom): the face it shows, the damage when it runs out, and which die (left out in older saves: a d6). Gone when it leaves the Active spot. */
  doom?: { left: number; n: number; die?: Die };
  /** Poison damage at each checkup, and dice to wake up, when they aren't the usual 10 and 1. */
  poison?: number;
  wake?: number;
  /** Envenomed: the damage at its next checkup. */
  venom?: number;
  /** Slowed, drowsy: the turn at whose end it stops, or falls Asleep. */
  slowUntil?: number;
  drowsyUntil?: number;
  /** Healing on its way (effect healLater): n at the end of that turn. It stays with the yokai wherever it goes. */
  regen?: { n: number; turn: number; card: string }[];
  /** Effects that stay for a while, or until it leaves the Active spot. */
  lasting?: Lasting[];
  /** Turn it was played (no Clear card that turn). */
  playedTurn: number;
  /** Last turn it got a Clear card (one a turn). */
  clearedTurn: number;
  /** The turn it last moved from the Bench to the Active spot, and the last one an attack damaged it there. */
  movedTurn?: number;
  struckTurn?: number;
  /** It has used up its `once` ward. */
  warded?: boolean;
  /** Attacks it has used. */
  attacks?: number;
  /** Its Weighted Dice (effect weightedDie), by attack (AttackDef.id): the number on each face now, face 1 first. Missing until the first roll. They stay with it on the Bench. */
  weighted?: Record<string, number[]>;
  /** The painted eyes on its Daruma Dice (effect daruma), 1 or 2, in the same way. */
  eyes?: Record<string, number>;
  cantAttackUntil: number;
  cantRetreatUntil: number;
  reduce: { n: number; until: number } | null;
  /** Its attacks do n less damage until this turn (included). */
  weaken?: { n: number; until: number } | null;
  /** Attacks do nothing to it until this turn (included). */
  protectedUntil: number;
}

export interface PlayerState {
  name: string;
  /** Top of the deck is the end of the array. */
  deck: string[];
  hand: string[];
  discard: string[];
  /** Ki that has been discarded (elements). */
  kiPile: string[];
  active: InPlay | null;
  bench: InPlay[];
  points: number;
  /** Elements this deck makes ki from. */
  kiTypes: string[];
  /** This turn's ki, until it's attached; null when used or not given. */
  ki: string | null;
  /** The ki coming next turn (shown face up). */
  nextKi: string;
  supplyUsed: boolean;
  retreated: boolean;
  noSupplyUntil: number;
  boostAll: number;
  boostNamed: { names: string[]; n: number }[];
  /** Extra points this turn for knocking out the opponent's Active (effect morePoints). */
  morePoints: { names: string[]; n: number }[];
  retreatDiscount: number;
  /** The first of this player's next dice this turn succeeds (effect sureRoll). */
  sureRoll?: boolean;
  /** The d6 this player keeps on the mat (effect keepDie), for both to see. */
  kept?: number;
  /** They tapped it: it takes the place of the next d6 it would help, without asking (action readyKept). */
  keptReady?: true;
  /** The last die this player rolled this battle, for the Tanuki Die. */
  lastDie?: LastDie;
  /** The first Misfortune this player draws this turn doesn't count (effect tieOmikuji). */
  tied?: boolean;
  /** Misfortunes this player drew, and the turn. */
  misfortunes?: { turn: number; n: number };
  /** Lasting effects for whoever is in a group (seen from this player). */
  lasting: (Lasting & { on: Group })[];
  /** Spots of this player's where something happens at the end of turn `turn` (effect markSpot): the Active spot, or the one this Benched yokai (uid) is in. */
  marks: { spot: 'active' | number; turn: number; effects: Effect[]; card: string }[];
  /** Kinds of card this player can't play until this turn (included). */
  locks: { kinds: BattleCardDef['kind'][]; until: number }[];
  /** Last turn this player played a Realm. */
  realmPlayedTurn: number;
  /** Attacks used (AttackDef.id), and yokai lost, with the turn. */
  used: { turn: number; attack: string }[];
  lost: { turn: number; elements: string[]; byAttack: boolean }[];
  /** The last turn this player got points, and how many. */
  gained: { turn: number; n: number };
  /** uids whose ability was used this turn. */
  abilityUsed: number[];
  /** Which ability that was: "uid:card id" (see HeldAbility). A yokai with several can use each once. Not in older saves. */
  abilityUsedFrom?: string[];
  /** Abilities (Ability.id) that rolled dice again this turn (effect reroll). */
  rerolled: string[];
  /** Done with setup (Active and Bench chosen). */
  ready: boolean;
}

export type Side = 0 | 1;

/** A die someone rolled: its shape, and what was on its faces if they weren't plain numbers (face 1 first). */
export interface LastDie {
  die: Die;
  conditions?: Condition[];
  elements?: string[];
  /** A Weighted Die, as it was after the roll. */
  amounts?: number[];
  /** A Kitsune Die. */
  twoFaced?: number[];
}

/** A Chinchirorin hand. */
export type Hand = 'pair' | 'triple' | '456' | '123' | 'none';

/** A roll as the screen shows it: the dice that landed, and what counted as a success. */
export interface RollShown {
  who: Side;
  die: Die;
  /** One face, or two for 2d6. */
  faces: number[];
  /** Success range (left out for rolls that only compare, like who goes first). */
  min?: number;
  max?: number;
  ok?: boolean;
  /** Several dice rolled together, each one a success or not (min/max per face). */
  each?: boolean;
  /** With `each`: one more success wouldn't add anything (e.g. two are still missing from "if all are"). */
  moot?: true;
  /** A roll against a table: its good bands, the better ones higher. */
  bands?: { min: number; max: number }[];
  /** What a success does, e.g. "Raijin wakes up" (for the dice screen's title). */
  what?: string;
  /** A roll at the checkup between turns, for this condition (asleep, burned, frozen, afraid, frostburned). */
  checkup?: Condition;
  /** The Status Die: the condition on each face, face 1 first. `faces` are still numbers (face 3 is conditions[2]). */
  conditions?: Condition[];
  /** The Element Die: the element on each face, in the same way. */
  elements?: string[];
  /** A Weighted Die: the number on each face when it was rolled, in the same way. */
  amounts?: number[];
  /** One of our own dice, with a look of its own. candle, tanuki, kept: plain faces unless something above says otherwise. */
  look?: 'chinchirorin' | 'daruma' | 'kitsune' | 'candle' | 'tanuki' | 'kept';
  /** Chinchirorin: the hand, and its damage. */
  hand?: Hand;
  worth?: number;
  /** Daruma Die: the eyes painted after this roll. `sure`: both were painted, so it wasn't rolled. */
  eyes?: number;
  sure?: true;
  /** Kitsune Die: it was turned over onto this face, not rolled. */
  turned?: true;
  /** The kept die took the place of this one (its place in `faces`); the others were rolled before. */
  kept?: number;
  /** Another die rolled at the same time, as in "Roll the Status Die and a d4" (shown beside it). */
  with?: { die: Die; faces: number[] };
  /** Both players rolled for an attack or a card (effect contest), not for who goes first. */
  contest?: true;
}

/** An omikuji's fortune: 0 a Misfortune, 1 a Blessing, 2 a Great Blessing. */
export type Fortune = 0 | 1 | 2;

/** A stick as the screen shows it. */
export interface StickShown {
  who: Side;
  fortune: Fortune;
  /** It was a Misfortune, but a card made it not count (drawn again), or count as a Blessing. */
  saved?: 'tied' | 'charm';
}

export interface LogEntry {
  text: string;
  /** Only this player may see it (e.g. the cards they looked at). */
  only?: Side;
  /** The omikuji stick drawn for this line. */
  omikuji?: StickShown;
  /** Dice rolled for this line. */
  rolls?: RollShown[];
  /** Cards shown to `only` (looking at the deck, the opponent's hand). */
  reveal?: { title: string; cards: string[] };
}

/** Who an effect is for: plain data, so a battle can stop for a choice halfway through a card. */
export interface EffectContext {
  /** The player whose card it is. */
  side: Side;
  /** What it's part of. move: the end of an attack, where yokai change places. */
  as: 'card' | 'ability' | 'attack' | 'move' | 'trigger';
  /** uid: the attacker, or the yokai with the ability or Gear. */
  self?: number;
  /** trigger: when it went off, and the other yokai (uid). */
  on?: When;
  foe?: number;
  /** The yokai picked (uid). */
  target?: number;
  /** The yokai already picked by a choose that takes several. */
  picked?: number[];
  /** The cards picked. */
  cards?: { side: Side; zone: Zone; ids: string[] };
  /** The yokai picked before `target`, when a choice leads to another. */
  before?: number;
  /** attack: the damage it did to the defender, and which attack (AttackDef.id). */
  dealt?: number;
  attack?: string;
  /** The randomly copied attack waiting for its target choice. */
  randomAttack?: AttackDef;
  /** The card it's written on. */
  from?: string;
}

/** What's still to happen, in order. A choice or an empty Active spot stops it until it's answered. */
export type Job =
  | { t: 'effects'; effects: Effect[]; ctx: EffectContext }
  /** The current player's attack, after what it does `first`. */
  | { t: 'attack'; attack: AttackDef; target?: number }
  /** The second hit from an attack used twice in a row, after the first hit's knock-outs resolve. */
  | { t: 'secondAttack'; side: Side; n: number; attack: string }
  /** An attack's effects, once the damage is done. */
  | { t: 'attackEffects'; effects: Effect[]; ctx: EffectContext; shielded: boolean }
  /** The attacker's triggers for what it's about to knock out. */
  | { t: 'knocksOut'; side: Side; uid: number }
  | { t: 'beat'; beat: 'hit' | 'checkup' }
  /** One knocked-out yokai at a time. `attack`: the damage is from the current player's attack. `more`: extra points if this yokai is one. */
  | { t: 'knockOuts'; attack?: boolean; any?: boolean; more?: { uid: number; n: number } }
  | { t: 'shuffle'; side: Side }
  | { t: 'endTurn' }
  /** The current player rolls the Candle Die. */
  | { t: 'candle' }
  /** `hurt`: the damage in play when the turn ended. */
  | { t: 'checkup'; hurt: number }
  | { t: 'startTurn'; side: Side };

/** A choice a player has to make now (phase 'choose'), answered with a `choose` action. */
export interface Choice {
  player: Side;
  of: 'yokai' | 'cards' | 'option';
  /** What can be picked: yokai (uids), card ids, or the options' words. */
  uids: number[];
  cards: string[];
  options: string[];
  min: number;
  max: number;
  /** The ki (element) that goes to the yokai picked. */
  ki?: string;
  /** The effect that asked, and who it's for. */
  effect: Extract<Effect, { k: 'choose' | 'chooseOne' }>;
  ctx: EffectContext;
}

export interface BattleState {
  rng: number;
  /** 0 during setup; then 1, 2, 3… (each player's turn counts). */
  turn: number;
  current: Side;
  first: Side;
  /** Who goes first is rolled before setup. pickFirst: it tied three times, and `chooser` says who. */
  phase: 'setup' | 'pickFirst' | 'play' | 'promote' | 'choose' | 'over';
  players: [PlayerState, PlayerState];
  /** The shared Realm in play. `usedTurn` records each side's activation this game turn. */
  realm: { card: string; owner: Side; usedTurn: [number, number] } | null;
  /** Players who must pick a new Active, in order. */
  promote: { players: Side[] } | null;
  /** The choice to make now. */
  choose: Choice | null;
  /**
   * In a choice about dice just rolled: what was rolled for, which ability offers to roll again ('' for none), and the state
   * if the roll is kept. `picks`: what each option does; `at`: the kept die takes the place of that d6 (counted from the first
   * one rolled), which showed `face`. `rng`, `end`: the random state before and after the roll, to show the same dice again.
   */
  again: { job: Job; ability: string; after: BattleState; picks?: ('keep' | 'again' | { at: number; face: number })[]; rng?: number; end?: number } | null;
  /** While dice are being shown again: once the random state is `end`, it goes on from `next` (see dice.ts). */
  replay?: { end: number; next: number };
  /** The Candle Die (effect candle): one for both players. `lit`: the turn it was lit; it's rolled at the end of every turn after that. */
  candle?: { die: Die; n: number; lit: number };
  /** What happens next, once nobody has to pick (empty while a player is free to act). */
  todo: Job[];
  /** What the card or attack being played has done so far (Count 'done'). */
  done: { cards: string[]; ki: string[]; yokai: number; /** The damage pushLuck has built up; null after a Misfortune. */ luck?: number | null };
  /**
   * The omikuji box: one for the whole battle, nobody's, and missing until a card first needs it. What's in it is a
   * secret from both players (guessed() hides it from the NPC). `sticks`: the next one to come out is the last.
   * `out`: how many of each fortune came out since it was filled, which everyone saw. `known`: who has seen the next stick.
   */
  omikuji?: { sticks: Fortune[]; out: [number, number, number]; known: [boolean, boolean] };
  /** In the pickFirst phase: the player who decides who goes first. */
  chooser?: Side | null;
  /** Once phase is 'over': who won, or null for a draw. */
  winner: Side | null;
  log: LogEntry[];
  nextUid: number;
}

export type Action =
  /** Setup: hand indexes of the Active and the Bench yokai. */
  | { t: 'setup'; player: Side; active: number; bench: number[] }
  | { t: 'playYokai'; hand: number }
  | { t: 'attachKi'; target: number }
  | { t: 'playClear'; hand: number; target: number }
  /** target: a yokai uid, when the card needs one. cards: hand indexes, for a card that picks some (trim). */
  | { t: 'playTrainer'; hand: number; target?: number; cards?: number[] }
  | { t: 'useRealm' }
  /** pick: a yokai uid, for abilities that pick one (see Battle.abilityCheck). card: which ability, by the card it's written on (HeldAbility); left out: the newest. */
  | { t: 'useAbility'; target: number; pick?: number; card?: string }
  | { t: 'retreat'; to: number }
  | { t: 'discardDecoy'; target: number }
  /** The kept die is to be used on the next d6 it would help, or not after all. */
  | { t: 'readyKept'; on: boolean }
  /**
   * copy: for copyAttack, the opponent's yokai uid and attack row to use.
   * target: a yokai uid, for attacks that pick one (see Battle.attackTargets).
   */
  | { t: 'attack'; index: number; copy?: { uid: number; index: number }; target?: number }
  | { t: 'endTurn' }
  | { t: 'promote'; player: Side; to: number }
  /** The answer to state.choose: yokai uids, or places in its `cards` or `options`, in the order picked. */
  | { t: 'choose'; player: Side; picks: number[] }
  /** After three tied rolls for first: the chooser names who goes first. */
  | { t: 'goFirst'; player: Side; first: Side }
  | { t: 'concede'; player: Side };

export class BattleError extends Error {}
