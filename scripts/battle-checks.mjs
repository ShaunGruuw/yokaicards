/**
 * One small check for each kind of battle effect: a card with the sentence, a set-up table, one or
 * two actions, then the state. npm run battle:test runs them all, and fails when an effect in
 * types.ts has no check. Games between NPCs show that an effect runs; these show it's right.
 *
 * To add one: check('what it shows', { attack: '…' }, (t) => { … }). The first card is the test card,
 * in our wording, read by the real reader. Which kind it is: attack (with damage, default 30, and
 * cost), ability, item, supply, gear, or clear (a Clear I with that attack). In place of a sentence
 * it can be a list of effects, for a shape no sentence reads into yet. The table `t`:
 *   me / opp        the two players (PlayerState); me is the current player, on turn 5
 *   A / D           the Active yokai at the start: mine and theirs (they stay the same objects)
 *   A is the test card (attack, ability), or a plain Fire yokai. Both sides have 2 on the Bench.
 *   dice(4, 1)      the next d6 rolled show these (diceOf('d12', 3) another die, diceSeq(['d12', 3], ['d4', 2]) a mix)
 *   attack(target, index) / play(target, cards) / use(pick) / end() / act(action)
 *   foe.attack()    their turn's attack, 30 damage (after attack() or end())
 *   pick(...picks)  answers state.choose, for whoever has to; npc() lets the NPC do the next thing
 *   eq(got, want, what)   compares, as JSON
 */
import { readFileSync } from 'node:fs';
import { kindsOf } from './battle-games.mjs';

const attack = (text, damage = '30', cost = []) => ({ name: 'Test Attack', cost, damage, text });
const yokai = (id, name, element, more = {}) => ({ id, kind: 'yokai', name, element, hp: 100, retreat: 1, clearSlots: 2, attacks: [attack(null)], ...more });
const clear = (id, name, more = {}) => ({ id, kind: 'clear', name, element: 'Fire', clearStage: 1, hpBonus: 30, fits: 'any', attack: attack(null, '50'), ...more });

/** Cards every check can use. "Other" yokai are the opponent's. */
const CARDS = [
  yokai('fire', 'Ember', 'Fire'),
  yokai('fire2', 'Cinder', 'Fire'),
  yokai('water', 'Ripple', 'Water'),
  yokai('other', 'Moss', 'Wood'),
  yokai('other2', 'Fern', 'Wood'),
  yokai('weak', 'Frost', 'Ice', { weakness: 'Fire' }),
  yokai('great', 'Elder', 'Wood', { great: true }),
  yokai('ancient', 'Primal', 'Wood', { points: 3 }),
  yokai('heavy', 'Boulder', 'Earth', { retreat: 3 }),
  clear('clear1', 'Glow'),
  clear('clear2', 'Blaze', { clearStage: 2 }),
  clear('costly', 'Toll', { attack: attack(null, '200', ['Water', 'Water']) }),
  { id: 'item', kind: 'item', name: 'Tea', element: null, effect: 'Draw 2 cards.' },
  { id: 'supply', kind: 'supply', name: 'Friend', element: null, effect: 'Draw 2 cards.' },
  { id: 'targetSupply', kind: 'supply', name: 'Medic', element: null, effect: 'Heal 20 damage from 1 of your yokai.' },
  { id: 'tool', kind: 'gear', name: 'Charm', element: null, effect: 'The yokai this is on gets +20 HP.' },
  { id: 'hp', kind: 'gear', name: 'Coat', element: null, effect: 'The yokai this is on gets +20 HP.' },
  yokai('copyTarget', 'Copy Target', 'Water', { attacks: [attack(null, '60')] }),
  yokai('copyPickTarget', 'Copy Pick Target', 'Water', { attacks: [attack("This attack does 20 damage to 1 of your opponent's yokai.", null)] }),
  { id: 'realm', kind: 'realm', name: 'Test Realm', element: null, effect: "Each yokai with no Clear cards in play (both yours and your opponent's) gets +20 HP." },
  clear('clearOwn', 'Shift', { weakness: 'Fire', retreat: 3 }),
  clear('clearFit', 'Halo', { fits: { yokai: ['water'] } }),
  clear('clearNone', 'Shed', { weakness: null, retreat: 0 }),
  { id: 'doubleWeaknessRealm', kind: 'realm', name: 'Mirror Ground', element: null, effect: "When applying the opponent's Active yokai's weakness to damage from attacks used by yokai in play (both yours and your opponent's) that aren't Ancient Yokai, apply weakness as \u00d72." },
  { id: 'cycleRealm', kind: 'realm', name: 'Rainbow Realm', element: null, effect: "Once during each player's turn, that player may discard the ki that has been generated in their ki well. If they do, the next ki is produced." },
  { id: 'tradeRealm', kind: 'realm', name: 'Toy Room', element: null, effect: "Once during each player's turn, that player may choose a card in their hand and switch it with a random Gear in their deck." },
  yokai('lockRealmYokai', 'Realm Warden', 'Water', { ability: { name: 'Realm Lock', text: "In the Active spot, your opponent can't play any Realm from their hand." } }),
];

const CHECKS = [];
const check = (name, card, run) => CHECKS.push({ name, card, run });

// ------------------------------------------------------------------ the basics

check('who goes first is rolled before setup, and takes turn 1', { attack: null }, (t) => {
  let picked = 0;
  for (let seed = 1; seed <= 1500; seed++) {
    const deck = Array.from({ length: t.b.rules.deckSize }, (_, i) => Object.keys(t.b.rules.cards)[i % 12]);
    const b = new t.b.constructor(t.b.rules, { seed, players: [{ name: 'Me', deck, kiTypes: ['Fire'] }, { name: 'Foe', deck, kiTypes: ['Wood'] }] });
    if (!b.state.log.some((l) => l.rolls)) throw new Error('no roll before setup');
    if (b.state.phase === 'pickFirst') {
      picked++;
      t.fails(() => b.act({ t: 'setup', player: 0, active: 0, bench: [] }), 'setting up before picking');
      b.act({ t: 'goFirst', player: 0, first: 1 });
      t.eq(b.state.first, 1, 'the pick');
    }
    const { first } = b.state;
    const rolls = b.state.log.filter((l) => l.rolls).length;
    for (const player of [0, 1]) b.act({ t: 'setup', player, active: b.state.players[player].hand.findIndex((id) => b.def(id).kind === 'yokai'), bench: [] });
    t.eq([b.state.phase, b.state.turn, b.state.current, b.state.log.filter((l) => l.rolls).length], ['play', 1, first, rolls], 'after setup');
  }
  if (!picked) throw new Error('no seed tied three times');
});
check('a plain attack: damage, then the turn passes', { attack: null }, (t) => {
  t.attack();
  t.eq(t.D.damage, 30, 'damage');
  t.eq([t.b.state.turn, t.b.state.current], [6, 1], 'turn');
});
check('weakness adds the bonus', { attack: null }, (t) => {
  t.D.card = 'weak';
  t.attack();
  t.eq(t.D.damage, 50, 'damage');
});
check('a Clear card with its own weakness and retreat cost replaces the yokai\'s; one without keeps them', { attack: null }, (t) => {
  t.D.clears = ['clearOwn'];
  t.attack();
  t.eq(t.D.damage, 50, 'the Clear card\'s weakness');
  const u = t.again();
  u.D.card = 'weak';
  u.D.clears = ['clear1'];
  u.attack();
  u.eq(u.D.damage, 50, 'a plain Clear card keeps the yokai\'s weakness');
  const v = t.again();
  v.D.card = 'weak';
  v.D.clears = ['clearNone'];
  v.attack();
  v.eq(v.D.damage, 30, 'a Clear card with no weakness removes it');
  const w = t.again();
  w.eq(w.b.retreatCost(), 1, 'the yokai\'s own');
  w.A.clears = ['clear1'];
  w.eq(w.b.retreatCost(), 1, 'kept under a plain Clear card');
  w.A.clears = ['clearOwn'];
  w.eq(w.b.retreatCost(), 3, 'the Clear card\'s');
  w.A.clears = ['clear1', 'clearNone'];
  w.eq(w.b.retreatCost(), 0, 'the latest Clear card\'s');
  w.A.clears = ['clearOwn', 'clear1'];
  w.eq(w.b.retreatCost(), 3, 'a plain one on top leaves the change under it');
});
check('doubleWeakness: the Realm doubles either yokai\'s weakness bonus', { attack: null, more: { weaknessBonus: 30 } }, (t) => {
  t.b.state.realm = { card: 'doubleWeaknessRealm', owner: 0, usedTurn: [0, 0] };
  t.D.card = 'weak';
  t.attack();
  t.eq(t.D.damage, 90, 'the attacker\'s +30 becomes +60');
  t.A.card = 'weak';
  t.D.card = 'fire2';
  t.foe.attack();
  t.eq(t.A.damage, 70, 'the opponent gets the default +40');
});
check('a knock-out gives 1 point, a Great Yokai 2', { attack: null }, (t) => {
  t.D.damage = 70;
  t.attack();
  t.eq(t.me.points, 1, 'points');
  const u = t.again();
  u.D.card = 'great';
  u.D.damage = 70;
  u.attack();
  u.eq(u.me.points, 2, 'points for a Great Yokai');
});
check('an Ancient Yokai gives 3 points, which wins', { attack: null }, (t) => {
  t.D.card = 'ancient';
  t.D.damage = 70;
  t.attack();
  t.eq([t.me.points, t.b.state.phase, t.b.state.winner], [3, 'over', 0], 'points, phase and winner');
});
check('nobody left in play loses whatever the points; both out, both at 3 points or turn 50 is a draw', { attack: 'This yokai also does 30 damage to itself.' }, (t) => {
  // [my points, theirs, do I have a Bench, do they, the winner]
  for (const [mine, theirs, myBench, theirBench, winner] of [[2, 2, true, true, null], [2, 2, false, true, 1], [2, 2, true, false, 0], [2, 0, false, true, 1], [2, 0, false, false, null], [2, 1, true, true, 0]]) {
    const u = t.again();
    u.me.points = mine;
    u.opp.points = theirs;
    if (!myBench) u.me.bench = [];
    if (!theirBench) u.opp.bench = [];
    u.A.damage = u.b.maxHp(u.A) - 10;
    u.D.damage = u.b.maxHp(u.D) - 10;
    u.attack();
    u.eq([u.b.state.phase, u.b.state.winner], ['over', winner], JSON.stringify([mine, theirs, myBench, theirBench]));
  }
  t.eq(t.b.rules.turnLimit, 50, 'the limit');
  t.b.state.turn = 50;
  t.me.points = 2;
  t.end();
  t.eq([t.b.state.phase, t.b.state.winner], ['over', null], 'turn limit, with more points');
});
check('a Clear card can make its yokai Ancient; the highest counts', { clear: null, more: { points: 3 } }, (t) => {
  t.eq(t.b.worth(t.D), 1, 'without it');
  t.D.clears = ['test'];
  t.eq([t.b.worth(t.D), t.b.matches(t.D, { worth: 2 })], [3, true], 'with it, and it counts as Great');
  t.D.clears = ['test', 'clear2'];
  t.eq(t.b.worth(t.D), 3, 'under a plain Clear II');
  t.D.clears = ['clear1'];
  t.D.card = 'great';
  t.eq(t.b.worth(t.D), 2, 'a Great Yokai with a plain Clear card');
});
check('noPoints: a roll when it is knocked out', { ability: "When this yokai is knocked out, roll a d6. On 4–6, your opponent can't get any points for it." }, (t) => {
  t.A.damage = 90;
  t.end();
  t.dice(4);
  t.foe.attack();
  t.eq([t.opp.points, t.me.active], [0, null], 'a success: no points, and it still goes');
  const u = t.again();
  u.A.damage = 90;
  u.end();
  u.dice(3);
  u.foe.attack();
  u.eq(u.opp.points, 1, 'a failure');
  const v = t.again();
  v.A.damage = 90;
  v.A.conditions = ['poisoned'];
  v.dice(4);
  v.end();
  v.eq([v.opp.points, v.me.active], [0, null], 'poison');
});
check('morePoints: the Active, by a named yokai, this turn', { supply: "During this turn, if your opponent's Active yokai is knocked out by damage from an attack used by your Ember, you get 1 more point." }, (t) => {
  t.D.damage = 70;
  t.play();
  t.attack();
  t.eq(t.me.points, 2, 'points');
  const u = t.again();
  u.A.card = 'fire2';
  u.D.damage = 70;
  u.play();
  u.attack();
  u.eq(u.me.points, 1, 'another yokai');
  const v = t.again();
  v.play();
  v.end();
  v.end();
  v.D.damage = 70;
  v.attack();
  v.eq(v.me.points, 1, 'the next turn');
});
check('the NPC goes for the points', { ability: "Once during your turn, you may do 20 damage to 1 of your opponent's yokai." }, (t) => {
  t.D.damage = 80;
  t.opp.bench[0].card = 'ancient';
  t.opp.bench[0].damage = 80;
  t.me.hand = [];
  t.npc();
  t.eq([t.me.points, t.b.state.winner], [3, 0], 'the Ancient Yokai first');
});
check('confused: the attack fails on 1–3', { attack: null }, (t) => {
  t.A.conditions = ['confused'];
  t.dice(2);
  t.attack();
  t.eq(t.D.damage, 0, 'damage');
});

// ------------------------------------------------------------------ attacks: damage

check('onRoll, bonus: more damage on a success only', { attack: 'Roll a d6. On 4–6, this attack does 40 more damage.' }, (t) => {
  t.dice(4);
  t.attack();
  t.eq(t.D.damage, 70, 'on a 4');
  const u = t.again();
  u.dice(3);
  u.attack();
  u.eq(u.D.damage, 30, 'on a 3');
});
check('onRoll, selfDamage: the other branch', { attack: 'Roll a d6. On 4–6, this attack does 40 more damage. On 1–3, this yokai also does 20 damage to itself.' }, (t) => {
  t.dice(1);
  t.attack();
  t.eq([t.D.damage, t.A.damage], [30, 20], 'damage');
});
check('nothing', { attack: 'Roll a d6. On 1–3, this attack does nothing.' }, (t) => {
  t.dice(1);
  t.attack();
  t.eq(t.D.damage, 0, 'on a 1');
  const u = t.again();
  u.dice(6);
  u.attack();
  u.eq(u.D.damage, 30, 'on a 6');
});
check('perRoll', { attack: 'Roll 3 d6. This attack does 50 damage for each 4–6.' }, (t) => {
  t.dice(4, 1, 6);
  t.attack();
  t.eq(t.D.damage, 100, 'damage');
});
const WEIGHTED = 'Roll the Weighted Die (10 on each face). This attack does that much damage. Then that face gets +10, and the opposite face gets -10.';
check('weightedDie: the face it lands on goes up, the opposite one down', { attack: WEIGHTED }, (t) => {
  const faces = () => Object.values(t.A.weighted)[0];
  t.dice(2);
  t.attack();
  t.eq([t.D.damage, faces()], [10, [10, 20, 10, 10, 0, 10]], 'first roll: 10, then 2 is up and 5 (opposite) down');
  const roll = t.b.state.log.findLast((l) => l.rolls).rolls[0];
  t.eq([roll.faces, roll.amounts, roll.ok], [[2], [10, 10, 10, 10, 10, 10], undefined], 'the roll the screen shows: the faces before it');
  t.foe.attack();
  t.dice(2);
  t.attack();
  t.eq([t.D.damage, faces()], [30, [10, 30, 10, 10, 0, 10]], 'the same face: 20 more, and the opposite one stays at 0');
  t.foe.attack();
  t.dice(5);
  t.attack();
  t.eq([t.D.damage, faces()], [30, [10, 20, 10, 10, 10, 10]], 'the empty face: no damage, and it comes back up');
});
check('weightedDie: each yokai has its own, and it goes back to 10s when its Clear card comes off', { clear: WEIGHTED }, (t) => {
  const def = t.b.rules.cards.test;
  t.eq(def.attacks[0].effects, [{ k: 'weightedDie', die: 'd6', start: 10, step: 10 }], 'read');
  t.b.rules.cards.other.attacks[0].effects = [{ k: 'returnNewestClear' }];
  t.D.card = 'other';
  t.A.clears = ['test'];
  t.A.weighted = { [def.attacks[0].id]: [20, 10, 10, 10, 10, 0] };
  t.eq(t.b.weightedFaces(t.me.bench[0], def.attacks[0].id, def.attacks[0].effects[0]), [10, 10, 10, 10, 10, 10], 'another yokai');
  t.end();
  t.foe.attack();
  t.eq([t.A.clears, t.A.weighted], [[], {}], 'off');
});
check('rollUntilFail', { attack: 'Roll a d6 until you get 1–3. This attack does 20 damage for each 4–6.' }, (t) => {
  t.dice(5, 4, 2);
  t.attack();
  t.eq(t.D.damage, 40, 'damage');
});
check('allRoll', { attack: 'Roll 2 d6. If both are 4–6, this attack does 60 more damage.' }, (t) => {
  t.dice(4, 6);
  t.attack();
  t.eq(t.D.damage, 90, 'both');
  const u = t.again();
  u.dice(4, 3);
  u.attack();
  u.eq(u.D.damage, 30, 'only one');
});
check('d8: its own faces, and the roll the text asks for', { attack: 'Roll a d8. On 6–8, this attack does 40 more damage.' }, (t) => {
  t.eq(t.effects.attacks[0].effects[0].roll, { die: 'd8', min: 6, max: 8 }, 'the roll');
  t.diceOf('d8', 8);
  t.attack();
  t.eq(t.D.damage, 70, 'on an 8');
  const u = t.again();
  u.diceOf('d8', 5);
  u.attack();
  u.eq(u.D.damage, 30, 'on a 5');
});
check('d10: several dice, damage for each success', { attack: 'Roll 2 d10. This attack does 30 damage for each 7–10.' }, (t) => {
  t.diceOf('d10', 10, 7);
  t.attack();
  t.eq(t.D.damage, 60, 'a 10 and a 7');
  const u = t.again();
  u.diceOf('d10', 6, 9);
  u.attack();
  u.eq(u.D.damage, 30, 'a 6 and a 9');
});
check('d12: rolled until it fails', { attack: 'Roll a d12 until you get 1–4. This attack does 20 damage for each 5–12.' }, (t) => {
  t.diceOf('d12', 12, 5, 11, 4);
  t.attack();
  t.eq(t.D.damage, 60, 'three successes, then a 4');
});
check('rollTable: each range of one roll has its own effects, and the rest do nothing', { attack: "Roll a d20. On 11–15, your opponent's Active yokai is now Poisoned. On 16–20, your opponent's Active yokai is now Poisoned and Confused." }, (t) => {
  t.eq(t.effects.attacks[0].effects[0].k, 'rollTable', 'read as a table');
  t.diceOf('d20', 10);
  t.attack();
  t.eq([t.D.damage, t.D.conditions], [30, []], 'on a 10');
  const u = t.again();
  u.diceOf('d20', 13);
  u.attack();
  u.eq(u.D.conditions, ['poisoned'], 'on a 13');
  const v = t.again();
  v.diceOf('d20', 20);
  v.attack();
  v.eq([...v.D.conditions].sort(), ['confused', 'poisoned'], 'on a 20');
});
check('rollTable: a fumble at the bottom, more damage higher up', { attack: 'Roll a d12. On 1–2, this attack does nothing. On 7–11, this attack does 20 more damage. On 12, this attack does 60 more damage.' }, (t) => {
  const damage = (face) => {
    const u = t.again();
    u.diceOf('d12', face);
    u.attack();
    return u.D.damage;
  };
  t.eq([1, 2, 3, 6, 7, 11, 12].map(damage), [0, 0, 30, 30, 50, 50, 90], 'damage by face');
  const u = t.again();
  u.diceOf('d12', 2);
  u.attack();
  u.eq(u.b.state.log.findLast((l) => l.rolls).rolls[0].ok, false, 'a fumble shows as a miss');
});
check('rollTable: two ranges that split the die are still a plain success or not', { attack: 'Roll a d8. On 5–8, this attack does 40 more damage. On 1–4, this yokai also does 20 damage to itself.' }, (t) => {
  t.eq(t.effects.attacks[0].effects[0].k, 'onRoll', 'read as one roll');
});
check('extraKiBonus counts ki above the cost', { attack: 'If this yokai has at least 2 extra Fire ki attached, this attack does 40 more damage.', cost: ['Fire'] }, (t) => {
  t.A.ki = ['Fire', 'Fire', 'Water'];
  t.attack();
  t.eq(t.D.damage, 30, '1 extra');
  const u = t.again();
  u.A.ki = ['Fire', 'Fire', 'Fire'];
  u.attack();
  u.eq(u.D.damage, 70, '2 extra');
});
check('perDefenderKi', { attack: "This attack does 20 more damage for each ki attached to your opponent's Active yokai." }, (t) => {
  t.D.ki = ['Wood', 'Wood'];
  t.attack();
  t.eq(t.D.damage, 70, 'damage');
});
check('perBench', { attack: 'This attack does 30 damage for each of your Benched Fire yokai.' }, (t) => {
  t.attack();
  t.eq(t.D.damage, 30, '1 of 2 is Fire');
});
check('perBenchClear', { attack: 'This attack does 40 more damage for each of your Benched yokai with Glow.' }, (t) => {
  t.me.bench[0].clears = ['clear1'];
  t.attack();
  t.eq(t.D.damage, 70, 'damage');
});
check('bonusIfDefender', { attack: "If your opponent's Active yokai is Poisoned, this attack does 40 more damage." }, (t) => {
  t.attack();
  t.eq(t.D.damage, 30, 'healthy');
  const u = t.again();
  u.D.conditions = ['poisoned'];
  u.attack();
  u.eq(u.D.damage, 80, 'poisoned (and 10 at the checkup)');
});
check('bonusIfHurt: the defender', { attack: "If your opponent's Active yokai has damage on it, this attack does 40 more damage." }, (t) => {
  t.D.damage = 10;
  t.attack();
  t.eq(t.D.damage, 80, 'damage');
});
check('bonusIfHurt: the attacker', { attack: 'If this yokai has damage on it, this attack does 40 more damage.' }, (t) => {
  t.D.damage = 10;
  t.attack();
  t.eq(t.D.damage, 40, 'not hurt itself');
  const u = t.again();
  u.A.damage = 10;
  u.attack();
  u.eq(u.D.damage, 70, 'hurt');
});
check('randomHits: all of it lands somewhere', { attack: "1 of your opponent's yokai is chosen at random 4 times: each time, do 10 damage to it.", damage: null }, (t) => {
  t.attack();
  t.eq([t.D, ...t.opp.bench].reduce((n, ip) => n + ip.damage, 0), 40, 'total');
});
check('snipe: no weakness on the Bench', { attack: "This attack does 30 damage to 1 of your opponent's yokai.", damage: null }, (t) => {
  t.opp.bench[1].card = 'weak';
  t.attack(t.opp.bench[1].uid);
  t.eq([t.D.damage, t.opp.bench[1].damage], [0, 30], 'damage');
});
check('copyAttack', { attack: "Choose 1 of your opponent's yokai's attacks and use it as this attack. If this yokai doesn't have the necessary ki to use that attack, this attack does nothing.", damage: null }, (t) => {
  t.D.clears = ['clear1'];
  t.act({ t: 'attack', index: 0, copy: { uid: t.D.uid, index: 1 } });
  t.eq(t.D.damage, 50, 'damage');
});
check('copyRandomAttack: one attack from the opponent\'s hand or deck', { attack: "1 attack from among the yokai and Clear cards in your opponent's hand and deck is chosen at random, and you use the chosen attack as this attack", damage: null }, (t) => {
  t.opp.deck = ['copyTarget'];
  t.attack();
  t.eq(t.D.damage, 60, 'the only attack in their hand and deck');
});
check('copyRandomAttack: ask for the copied attack\'s target', { attack: "1 attack from among the yokai and Clear cards in your opponent's hand and deck is chosen at random, and you use the chosen attack as this attack", damage: null }, (t) => {
  t.opp.deck = ['copyPickTarget'];
  t.attack();
  t.eq(t.b.state.choose.uids, [t.D.uid, ...t.opp.bench.map((ip) => ip.uid)], 'the copied attack\'s targets');
  t.pick(t.opp.bench[0].uid);
  t.eq([t.D.damage, t.opp.bench[0].damage], [0, 20], 'chosen target');
});

const COPY_RANDOM = "1 attack from among the yokai and Clear cards in your opponent's hand and deck is chosen at random, and you use the chosen attack as this attack";
const COPY_PICK = "Choose 1 of your opponent's yokai's attacks and use it as this attack. If this yokai doesn't have the necessary ki to use that attack, this attack does nothing.";
check('copyRandomAttack: never an attack that copies', { attack: COPY_RANDOM, damage: null }, (t) => {
  t.b.rules.cards.fire2.attacks[0].effects = [{ k: 'copyAttack' }];
  t.opp.hand = [];
  t.opp.deck = ['test', 'fire2'];
  t.fails(() => t.attack(), 'with nothing else to copy');
  for (let i = 0; i < 20; i++) {
    const u = t.again();
    u.b.rules.cards.fire2.attacks[0].effects = [{ k: 'copyAttack' }];
    u.b.state.rng = i * 7919 + 1;
    u.opp.hand = [];
    u.opp.deck = ['test', 'copyTarget', 'fire2', 'test'];
    u.attack();
    u.eq(u.D.damage, 60, 'always the other one');
  }
});
check('copyAttack: never an attack that copies', { attack: COPY_PICK, damage: null }, (t) => {
  t.D.card = 'test';
  t.D.clears = ['clear1'];
  t.opp.bench = [];
  t.eq(t.b.copyable(t.b.attacksOf(t.A)[0]).map((x) => x.index), [1], 'what can be picked');
  t.D.clears = [];
  t.attack();
  t.eq([t.D.damage, t.b.state.current], [0, 1], 'nothing to copy: the attack does nothing');
});

// ------------------------------------------------------------------ attacks: after the damage

check('discardOwnKi', { attack: 'Discard 2 Fire ki from this yokai.' }, (t) => {
  t.A.ki = ['Fire', 'Water', 'Fire'];
  t.attack();
  t.eq([t.A.ki, t.me.kiPile], [['Water'], ['Fire', 'Fire']], 'ki');
});
check('discardAllKi', { attack: 'Discard all ki from this yokai.' }, (t) => {
  t.attack();
  t.eq([t.A.ki.length, t.me.kiPile.length], [0, 3], 'ki');
});
check('selfDamage', { attack: 'This yokai also does 20 damage to itself.' }, (t) => {
  t.attack();
  t.eq([t.D.damage, t.A.damage], [30, 20], 'damage');
});
check('healSelf', { attack: 'Heal 30 damage from this yokai.' }, (t) => {
  t.A.damage = 50;
  t.attack();
  t.eq(t.A.damage, 20, 'damage left');
});
check('drain heals what it dealt', { attack: "Heal from this yokai the same amount of damage you did to your opponent's Active yokai." }, (t) => {
  t.A.damage = 80;
  t.D.card = 'weak';
  t.attack();
  t.eq(t.A.damage, 30, 'damage left');
});
check('condition: poison does 10 at each checkup', { attack: "Your opponent's Active yokai is now Poisoned." }, (t) => {
  t.attack();
  t.eq([t.D.conditions, t.D.damage], [['poisoned'], 40], 'after the attack');
});
check('condition: burn does 20 and can go out', { attack: "Your opponent's Active yokai is now Burned." }, (t) => {
  t.dice(6);
  t.attack();
  t.eq([t.D.conditions, t.D.damage], [[], 50], 'after the checkup');
  const u = t.again();
  u.dice(6);
  u.b.frames = [];
  u.attack();
  const f = u.b.frames.find((x) => x.beat === 'checkup');
  const foe = f.state.players.flatMap((p) => (p.active ? [p.active] : [])).find((ip) => ip.uid === u.D.uid);
  const rollAt = u.b.state.log.findIndex((l) => l.rolls?.some((r) => r.checkup === 'burned'));
  u.eq([foe.conditions, foe.damage, rollAt >= f.log], [['burned'], 50, true], 'shown burned and hurt before the roll');
  const v = t.again();
  v.D.damage = 60;
  v.attack();
  v.eq(v.b.state.log.some((l) => l.rolls?.some((r) => r.checkup === 'burned')), false, 'no roll once the burn knocks it out');
});
check('condition: paralyzed lasts their turn', { attack: "Your opponent's Active yokai is now Paralyzed." }, (t) => {
  t.attack();
  t.eq([t.D.conditions, !!t.b.attackProblem(0), !!t.b.retreatProblem()], [['paralyzed'], true, true], 'their turn');
  t.end();
  t.eq(t.D.conditions, [], 'after it');
});
check('condition: asleep until 4–6, and it replaces confused', { attack: "Your opponent's Active yokai is now Asleep." }, (t) => {
  t.D.conditions = ['confused', 'poisoned'];
  t.dice(3);
  t.attack();
  t.eq([t.D.conditions, !!t.b.attackProblem(0)], [['poisoned', 'asleep'], true], 'their turn');
});
// A roll that can only give a condition it has already is skipped (patch notes 2026-12-28).
const sleepRoll = "Roll a d6. On 4–6, your opponent's Active yokai is now Asleep.";
const attackRolls = (t) => t.b.state.log.flatMap((l) => l.rolls ?? []).filter((r) => !r.checkup).length;
check('no roll: already Asleep', { attack: sleepRoll }, (t) => {
  t.D.conditions = ['asleep'];
  t.me.sureRoll = true;
  const before = attackRolls(t);
  t.dice(1);
  t.attack();
  t.eq([attackRolls(t) - before, t.D.conditions, t.D.damage], [0, ['asleep'], 30], 'only the roll to wake up');
  t.eq(t.b.state.log.some((l) => l.text.includes('already: no roll needed')), true, 'the log says so');
});
check('no roll: it still rolls when the condition is new', { attack: sleepRoll }, (t) => {
  t.D.conditions = ['paralyzed'];
  const before = attackRolls(t);
  t.dice(5, 1);
  t.attack();
  t.eq([attackRolls(t) - before, t.D.conditions], [1, ['asleep']], 'Asleep takes the place of Paralyzed');
});
check('no roll: it still rolls when another result would add something', { attack: "Roll a d6. On 1–3, your opponent's Active yokai is now Asleep. On 4–6, your opponent's Active yokai is now Asleep and Burned." }, (t) => {
  t.D.conditions = ['asleep'];
  const before = attackRolls(t);
  t.attack();
  t.eq(attackRolls(t) - before, 1, 'it could be Burned too');
});
check('no roll: it still rolls when the hit breaks the ice', { attack: "Roll a d6. On 4–6, your opponent's Active yokai is now Frozen." }, (t) => {
  t.D.conditions = ['frozen'];
  const before = attackRolls(t);
  t.attack();
  t.eq(attackRolls(t) - before, 1, 'a roll');
});
check('no roll: an ability too', { ability: "Once during your turn, you may roll a d6. On 4–6, your opponent's Active yokai is now Asleep." }, (t) => {
  t.D.conditions = ['asleep'];
  const before = attackRolls(t);
  t.use();
  t.eq([attackRolls(t) - before, t.D.conditions], [0, ['asleep']], 'no roll');
});
// ---- our own conditions (types.ts, Condition)
check('condition: bleeding costs 20 for each attack', { attack: "Your opponent's Active yokai is now Bleeding." }, (t) => {
  t.attack();
  t.eq([t.D.conditions, t.D.damage], [['bleeding'], 30], 'after the attack');
  t.foe.attack();
  t.eq([t.D.damage, t.A.damage, t.D.conditions], [50, 30, ['bleeding']], 'after it attacks');
});
check('condition: any healing stops bleeding', { attack: 'Heal 30 damage from this yokai.' }, (t) => {
  t.A.conditions = ['bleeding'];
  t.A.damage = 50;
  t.attack();
  t.eq([t.A.damage, t.A.conditions], [40, []], '20 for attacking, then healed');
});
check('condition: envenomed grows by 10 each checkup, and takes poison\'s place', { attack: "Your opponent's Active yokai is now Envenomed." }, (t) => {
  t.D.conditions = ['poisoned'];
  t.attack();
  t.eq([t.D.conditions, t.D.damage, t.D.venom], [['envenomed'], 40, 20], 'first checkup');
  t.foe.attack();
  t.eq([t.D.damage, t.D.venom], [60, 30], 'second checkup');
});
check('condition: poison does not replace envenomed', { attack: "Your opponent's Active yokai is now Poisoned." }, (t) => {
  t.D.conditions = ['envenomed'];
  t.attack();
  t.eq([t.D.conditions, t.D.damage], [['envenomed'], 40], 'still envenomed');
});
check('condition: frozen until 4–6, and it replaces confused', { attack: "Your opponent's Active yokai is now Frozen." }, (t) => {
  t.D.conditions = ['confused'];
  t.dice(3, 6);
  t.attack();
  t.eq([t.D.conditions, !!t.b.attackProblem(0), !!t.b.retreatProblem()], [['frozen'], true, true], 'their turn');
  t.end();
  t.eq(t.D.conditions, [], 'thawed at the next checkup');
});
check('condition: an attack\'s damage thaws a frozen yokai', { attack: null }, (t) => {
  t.D.conditions = ['frozen'];
  t.attack();
  t.eq([t.D.conditions, t.D.damage], [[], 60], 'after the attack (the Fire tester melts it: +30)');
});
// Asleep, Paralyzed and Frozen ending on their own: one of the opponent's turns without that one.
check('resist: paralysis that wears off can\'t come back on the opponent\'s next turn', { attack: "Your opponent's Active yokai is now Paralyzed." }, (t) => {
  t.attack();
  t.end();
  t.eq([t.D.conditions, t.b.immunities(t.D)], [[], ['paralyzed']], 'it moves again');
  t.attack();
  t.eq(t.D.conditions, [], 'not Paralyzed again');
  t.foe.attack();
  t.attack();
  t.eq(t.D.conditions, ['paralyzed'], 'a turn later it can be');
});
check('resist: waking up keeps sleep off for the opponent\'s next turn only', { attack: "Your opponent's Active yokai is now Asleep." }, (t) => {
  t.dice(5);
  t.attack();
  t.eq(t.D.conditions, [], 'woke at the checkup');
  t.foe.attack();
  t.attack();
  t.eq(t.D.conditions, [], 'not Asleep again');
  t.foe.attack();
  t.dice(1);
  t.attack();
  t.eq(t.D.conditions, ['asleep'], 'a turn later it can be');
});
check('resist: an attack that breaks the ice can\'t freeze it again', { attack: "Your opponent's Active yokai is now Frozen." }, (t) => {
  t.D.conditions = ['frozen'];
  t.attack();
  t.eq([t.D.conditions, t.D.damage], [[], 60], 'thawed (Fire: +30), and not frozen again');
  t.foe.attack();
  t.dice(1);
  t.attack();
  t.eq(t.D.conditions, ['frozen'], 'next time it can be');
});
check('condition: afraid does 20 less', { attack: "Your opponent's Active yokai is now Afraid." }, (t) => {
  t.dice(3, 6);
  t.attack();
  t.foe.attack();
  t.eq([t.A.damage, t.D.conditions], [10, []], 'its attack, then the checkup');
});
check('condition: slowed pays 1 more to attack and retreat, for its next turn', { attack: "Your opponent's Active yokai is now Slowed." }, (t) => {
  t.attack();
  t.eq([t.D.conditions, t.b.attacksOf(t.D)[0].cost.length, t.b.retreatCost()], [['slowed'], 1, 2], 'their turn');
  t.end();
  t.eq([t.D.conditions, t.b.attacksOf(t.D)[0].cost.length], [[], 0], 'after it');
});
check('condition: drowsy falls asleep at the end of its next turn', { attack: "Your opponent's Active yokai is now Drowsy." }, (t) => {
  t.attack();
  t.eq([t.D.conditions, t.b.attackProblem(0)], [['drowsy'], null], 'their turn: it can still attack');
  t.end();
  t.eq(t.D.conditions, ['asleep'], 'after it');
});
check('condition: drowsy is gone if it leaves the Active spot first', { attack: "Your opponent's Active yokai is now Drowsy." }, (t) => {
  t.attack();
  t.act({ t: 'retreat', to: t.opp.bench[0].uid });
  t.end();
  t.eq([t.D.conditions, t.opp.active.conditions], [[], []], 'nobody falls asleep');
});
check('condition: afflicted takes 10 more', { attack: null }, (t) => {
  t.D.conditions = ['afflicted'];
  t.attack();
  t.eq(t.D.damage, 40, 'damage');
});
check('condition: afflicted can\'t be healed', { attack: 'Heal 30 damage from this yokai.' }, (t) => {
  t.A.conditions = ['afflicted'];
  t.A.damage = 50;
  t.attack();
  t.eq(t.A.damage, 50, 'damage left');
});
check('condition: frostburn does 10 for each 40 HP left, at least 10', { attack: "Your opponent's Active yokai is now Frostburned.", damage: '10' }, (t) => {
  t.dice(3);
  t.attack();
  t.eq([t.D.conditions, t.D.damage], [['frostburned'], 30], '90 HP left: 20');
  const u = t.again();
  u.D.damage = 60;
  u.dice(6);
  u.attack();
  u.eq([u.D.conditions, u.D.damage], [[], 80], '30 HP left: 10, and it warms up');
});
check('healLater: at the end of your next turn, wherever it is', { attack: 'At the end of your next turn, heal 30 damage from this yokai.' }, (t) => {
  t.A.damage = 50;
  t.attack();
  t.eq([t.A.damage, t.A.regen], [50, [{ n: 30, turn: 7, card: 'test' }]], 'not yet');
  t.foe.attack();
  t.act({ t: 'retreat', to: t.me.bench[0].uid });
  t.eq(t.A.damage, 80, 'during that turn');
  t.end();
  t.eq([t.A.damage, t.A.regen], [50, undefined], 'at its end, on the Bench');
});
check('healLater: in 2 turns', { attack: 'In 2 turns, heal 30 damage from this yokai.' }, (t) => {
  t.attack();
  t.eq(t.A.regen[0].turn, 9, 'the turn');
});
check('immune: the screen can list what can\'t affect it', { ability: "This yokai can't be Frozen." }, (t) => {
  t.eq(t.b.immunities(t.A), ['frozen'], 'one condition');
  t.eq(t.b.immunities(t.D), [], 'none');
});
check('defenderCantAttack, for one turn', { attack: "During your opponent's next turn, the defending yokai can't attack." }, (t) => {
  t.attack();
  t.eq(!!t.b.attackProblem(0), true, 'their next turn');
  t.end();
  t.end();
  t.eq(t.b.attackProblem(0), null, 'the turn after');
});
check('defenderCantRetreat', { attack: "During your opponent's next turn, the defending yokai can't retreat." }, (t) => {
  t.attack();
  t.eq(!!t.b.retreatProblem(), true, 'their next turn');
  t.end();
  t.end();
  t.eq(t.b.retreatProblem(), null, 'the turn after');
});
check('discardDefenderKi', { attack: "Discard a random ki from your opponent's Active yokai." }, (t) => {
  t.attack();
  t.eq([t.D.ki.length, t.opp.kiPile.length], [2, 1], 'ki');
});
check('benchSpread', { attack: "This attack also does 10 damage to each of your opponent's Benched yokai." }, (t) => {
  t.attack();
  t.eq([t.D.damage, ...t.opp.bench.map((ip) => ip.damage)], [30, 10, 10], 'damage');
});
check('noSupplyNextTurn', { attack: "Your opponent can't use any Supply cards from their hand during their next turn." }, (t) => {
  t.opp.hand = ['supply', 'item'];
  t.attack();
  t.eq([0, 1].map((i) => 'problem' in t.b.trainerCheck(i)), [true, false], 'Supply and Item blocked');
  t.end();
  t.end();
  t.eq('problem' in t.b.trainerCheck(0), false, 'Supply blocked the turn after');
});
check('reduceNextTurn, for one turn', { attack: "During your opponent's next turn, this yokai takes -20 damage from attacks." }, (t) => {
  t.attack();
  t.foe.attack();
  t.eq(t.A.damage, 10, 'their next turn');
  t.end();
  t.foe.attack();
  t.eq(t.A.damage, 40, 'the turn after');
});
check('weakenNextTurn', { attack: "During your opponent's next turn, attacks used by the defending yokai do -20 damage." }, (t) => {
  t.attack();
  t.foe.attack();
  t.eq(t.A.damage, 10, 'damage');
});
check('protect: no damage and no effects', { attack: "During your opponent's next turn, prevent all damage from—and effects of—attacks done to this yokai." }, (t) => {
  t.attack();
  // Their attack poisons too.
  t.b.rules.cards.other.attacks[0].effects = [{ k: 'condition', c: 'poisoned' }];
  t.foe.attack();
  t.eq([t.A.damage, t.A.conditions], [0, []], 'damage and conditions');
});
check('snipeBench', { attack: "This attack does 30 damage to 1 of your opponent's Benched yokai.", damage: null }, (t) => {
  t.attack(t.opp.bench[1].uid);
  t.eq([t.D.damage, ...t.opp.bench.map((ip) => ip.damage)], [0, 0, 30], 'damage');
});
check('hitOwnBench', { attack: 'This attack also does 30 damage to 1 of your Benched yokai.' }, (t) => {
  t.attack(t.me.bench[1].uid);
  t.eq([t.D.damage, ...t.me.bench.map((ip) => ip.damage)], [30, 0, 30], 'damage');
});
check('switchSelf', { attack: 'Switch this yokai with 1 of your Benched yokai.' }, (t) => {
  const to = t.me.bench[1];
  t.attack(to.uid);
  t.eq([t.me.active.uid, t.me.bench[1].uid, t.D.damage], [to.uid, t.A.uid, 30], 'places and damage');
});
check('switchOpponent in an attack: they pick', { attack: "Switch out your opponent's Active yokai to the Bench." }, (t) => {
  const to = t.opp.bench[0];
  t.attack();
  t.eq([t.b.state.phase, t.opp.active], ['promote', null], 'waiting');
  t.act({ t: 'promote', player: 1, to: to.uid });
  t.eq([t.opp.active.uid, t.opp.bench.at(-1).uid, t.D.damage], [to.uid, t.D.uid, 30], 'places and damage');
});
check('shuffleAway: no points, their deck grows', { attack: 'Your opponent shuffles their Active yokai back into their deck.' }, (t) => {
  t.D.clears = ['clear1'];
  const n = t.opp.deck.length;
  t.attack();
  t.eq([t.b.state.phase, t.opp.active, t.opp.deck.length, t.me.points], ['promote', null, n + 2, 0], 'state');
});
check('discardOppHand', { attack: "Discard a random card from your opponent's hand." }, (t) => {
  t.opp.hand = ['item'];
  t.attack();
  t.eq(t.opp.discard, ['item'], 'their discard pile');
});
check('returnNewestClear: returns the latest Clear, unless shielded', { attack: "If your opponent has a Realm in play, discard it. Put its newest Clear card into your opponent's hand." }, (t) => {
  t.b.state.realm = { card: 'realm', owner: 1, usedTurn: [0, 0] };
  t.D.clears = ['clear1', 'clear2'];
  t.attack();
  t.eq([t.D.clears, t.opp.hand[0], t.b.state.realm], [['clear1'], 'clear2', null], 'latest Clear and Realm');
  const u = t.again();
  u.D.clears = ['clear1'];
  u.D.protectedUntil = u.b.state.turn;
  u.attack();
  u.eq([u.D.clears, u.opp.hand[0]], [['clear1'], 'item'], 'the shield blocks the Clear return');
});
check('discardRealm: the shared Realm goes to its owner\'s discard pile', { attack: 'If your opponent has a Realm in play, discard it.' }, (t) => {
  t.b.state.realm = { card: 'realm', owner: 1, usedTurn: [0, 0] };
  t.attack();
  t.eq([t.b.state.realm, t.opp.discard], [null, ['realm']], 'field and owner discard');
  const u = t.again();
  u.attack();
  u.eq(u.b.state.realm, null, 'there is no Realm to discard');
});
check('secondAttack: waits for promotion after the first hit knocks out', { attack: "This attack is used twice in a row. The second attack does 30 damage. (If the first attack knocks out your opponent's Active yokai, the second attack is used after your opponent chooses a new Active yokai.)" }, (t) => {
  t.D.damage = 70;
  t.attack();
  t.eq(t.b.state.phase, 'promote', 'the first attack knocks out the Active');
  const next = t.opp.bench[0];
  t.act({ t: 'promote', player: 1, to: next.uid });
  t.eq([next.damage, t.b.state.current], [30, 1], 'second hit on the new Active before the turn ends');
});
check('secondAttack: respects protection from attacks', { attack: "This attack is used twice in a row. The second attack does 30 damage. (If the first attack knocks out your opponent's Active yokai, the second attack is used after your opponent chooses a new Active yokai.)" }, (t) => {
  t.D.protectedUntil = t.b.state.turn;
  t.attack();
  t.eq(t.D.damage, 0, 'the second attack does not bypass protection');
});
check('benchFromDeck', { attack: 'Put 1 random Cinder from your deck onto your Bench.' }, (t) => {
  t.me.deck = ['fire', 'fire2', 'item'];
  t.attack();
  t.eq([t.me.bench.length, t.me.bench[2].card, [...t.me.deck].sort()], [3, 'fire2', ['fire', 'item']], 'Bench and deck');
});
check('rollKiBench in an attack', { attack: 'Roll 3 d6. For each 4–6, take a Fire ki from your Ki Well and attach it to 1 of your Benched Fire yokai.' }, (t) => {
  t.dice(4, 2, 5);
  t.attack();
  t.eq(t.me.bench.map((ip) => ip.ki), [['Fire', 'Fire'], []], 'ki');
});
check('attachKiBench: only that element can be picked', { attack: 'Take a Fire ki from your Ki Well and attach it to 1 of your Benched Fire yokai.' }, (t) => {
  t.attack();
  t.eq(t.me.bench.map((ip) => ip.ki), [['Fire'], []], 'ki');
});
check('attachKiSelf in an attack', { attack: 'Take a Fire ki from your Ki Well and attach it to this yokai.' }, (t) => {
  t.attack();
  t.eq(t.A.ki.length, 4, 'ki');
});
check('draw in an attack', { attack: 'Draw a card.' }, (t) => {
  t.attack();
  t.eq(t.me.hand.length, 1, 'hand');
});

// ------------------------------------------------------------------ abilities

check('healEach, once a turn', { ability: 'Once during your turn, you may heal 20 damage from each of your yokai.' }, (t) => {
  t.A.damage = 50;
  t.me.bench[0].damage = 10;
  t.use();
  t.eq([t.A.damage, t.me.bench[0].damage, 'problem' in t.b.abilityCheck(t.A)], [30, 0, true], 'damage left, and used up');
});
check('attachKiActive', { ability: 'Once during your turn, you may attach a Fire ki from your Ki Well to your Active Fire yokai.' }, (t) => {
  t.use();
  t.eq(t.A.ki.length, 4, 'ki');
  const u = t.again();
  u.swap();
  u.me.active.card = 'water';
  u.eq('problem' in u.b.abilityCheck(u.A), true, 'blocked with a Water yokai Active');
});
check('attachKiSelf from the Bench', { ability: 'Once during your turn, you may attach a Fire ki from your Ki Well to this yokai.' }, (t) => {
  t.swap();
  t.use();
  t.eq(t.A.ki.length, 4, 'ki');
});
check('abilityHit, and its knock-out', { ability: "Once during your turn, you may do 20 damage to 1 of your opponent's yokai." }, (t) => {
  t.opp.bench[0].damage = 80;
  t.use(t.opp.bench[0].uid);
  t.eq([t.opp.bench.length, t.me.points, t.b.state.phase], [1, 1, 'play'], 'Bench, points, phase');
});
check('borrowSupply: use an effect from a random Supply in their hand', { ability: "Once during your turn, you may look at a random Supply card from your opponent's hand. Use the effect of that card as the effect of this ability." }, (t) => {
  t.opp.hand = ['supply'];
  t.use();
  t.eq([t.me.hand.length, t.opp.hand], [2, ['supply']], 'the borrowed Supply stays in their hand');
});
check('borrowSupply: choose a target for the borrowed card effect', { ability: "Once during your turn, you may look at a random Supply card from your opponent's hand. Use the effect of that card as the effect of this ability." }, (t) => {
  t.opp.hand = ['targetSupply'];
  t.A.damage = 50;
  t.me.bench[0].damage = 40;
  t.use();
  t.eq(t.b.state.choose.uids, [t.A.uid, t.me.bench[0].uid], 'eligible yokai');
  t.act({ t: 'choose', player: 0, picks: [t.me.bench[0].uid] });
  t.eq([t.A.damage, t.me.bench[0].damage], [50, 20], 'the picked yokai heals');
});
const NECKLACE = "Look at a random Supply card that's not Test from your opponent's deck and shuffle it back into their deck. Use the effect of that card as the effect of this card.";
check('borrowSupply: from their deck, never a copy of itself', { supply: NECKLACE }, (t) => {
  t.opp.deck = ['test', 'test', 'fire'];
  const hand = t.me.hand.length;
  t.play();
  t.eq([t.me.hand.length, t.b.state.log.some((l) => l.text === 'No Supply card to use.')], [hand - 1, true], 'only copies: nothing to use');
  for (let i = 0; i < 20; i++) {
    const u = t.again();
    u.b.state.rng = i * 7919 + 1;
    u.opp.deck = ['test', 'supply', 'test'];
    const had = u.me.hand.length;
    u.play();
    u.eq([u.me.hand.length, [...u.opp.deck].sort()], [had + 1, ['supply', 'test', 'test']], 'always the other one: draws 2, and it stays in their deck');
  }
});
check('pullIn: only one with no Clear cards, only from the Active spot', { ability: 'In the Active spot, once a turn, you may make a Benched enemy yokai with no Clear cards the Active one.' }, (t) => {
  t.opp.bench[0].clears = ['clear1'];
  const to = t.opp.bench[1];
  t.eq(t.b.abilityCheck(t.A).pick.uids, [to.uid], 'who can be picked');
  t.use(to.uid);
  t.eq([t.opp.active.uid, t.opp.bench[1].uid], [to.uid, t.D.uid], 'places');
  const u = t.again();
  u.swap();
  u.eq('problem' in u.b.abilityCheck(u.A), true, 'blocked on the Bench');
});
check('armor', { ability: 'This yokai takes -20 damage from attacks.' }, (t) => {
  t.end();
  t.foe.attack();
  t.eq(t.A.damage, 10, 'damage');
});
check('counter', { ability: 'In the Active spot, when an attack damages this yokai, do 20 damage to the attacker.' }, (t) => {
  t.end();
  t.foe.attack();
  t.eq([t.A.damage, t.D.damage], [30, 20], 'damage');
});
check('lockSupply, only from the Active spot', { ability: "In the Active spot, your opponent can't use any Supply cards." }, (t) => {
  t.opp.hand = ['supply'];
  t.end();
  t.eq('problem' in t.b.trainerCheck(0), true, 'blocked');
  const u = t.again();
  u.opp.hand = ['supply'];
  u.swap();
  u.end();
  u.eq('problem' in u.b.trainerCheck(0), false, 'blocked from the Bench');
});
check('lockRealm: the opponent cannot play a Realm from hand', { ability: "In the Active spot, your opponent can't play any Realm from their hand." }, (t) => {
  t.D.card = 'lockRealmYokai';
  t.eq(t.b.alwaysOn(t.D, 'lockRealm').map((x) => x.e.k), ['lockRealm'], 'the Active ability');
  t.me.hand = ['realm'];
  t.eq('problem' in t.b.trainerCheck(0), true, 'the Active ability');
  t.D.card = 'other';
  t.eq('problem' in t.b.trainerCheck(0), false, 'after the lock leaves the Active spot');
});
check('Realm: one shared field, one play per turn, replace to the owner\'s discard', { realm: "Each yokai with no Clear cards in play (both yours and your opponent's) gets +20 HP." }, (t) => {
  t.play();
  t.me.hand = ['test'];
  t.me.realmPlayedTurn = 4;
  t.eq('problem' in t.b.trainerCheck(0), true, 'the active Realm cannot be played again');
  t.me.hand = ['realm'];
  t.me.realmPlayedTurn = 5;
  t.eq('problem' in t.b.trainerCheck(0), true, 'one Realm this turn');
  t.end();
  t.end();
  t.act({ t: 'playTrainer', hand: t.me.hand.indexOf('realm') });
  t.eq([t.b.state.realm?.card, t.b.state.realm?.owner, t.me.discard], ['realm', 0, ['test']], 'new shared Realm and replaced card');
});
check('Realm: end-of-turn effect runs for each player', { realm: "At the end of each player's turn, that player draws cards until they have 3 cards in their hand." }, (t) => {
  t.play();
  t.end();
  t.eq(t.me.hand.length, 3, 'my end step');
  t.end();
  t.eq(t.opp.hand.length, 3, 'the opponent\'s end step');
});
check('Realm button: each player may use it once during their own turn', { realm: "Once during each player's turn, that player may discard the ki that has been generated in their ki well. If they do, the next ki is produced." }, (t) => {
  t.play();
  t.me.ki = 'Fire';
  t.me.nextKi = 'Water';
  t.useRealm();
  t.eq([t.me.ki, t.me.nextKi], ['Water', 'Fire'], 'cycle to the next ki');
  t.fails(() => t.useRealm(), 'a second activation this turn');
  t.end();
  t.useRealm();
  t.eq(t.b.state.realm.usedTurn, [5, 6], 'the opponent gets a separate use');
});
check('Realm button: switch a hand card for a random Gear from the deck', { realm: "Once during each player's turn, that player may choose a card in their hand and switch it with a random Gear in their deck." }, (t) => {
  t.play();
  t.me.hand = ['item', 'item'];
  t.me.deck = ['hp'];
  t.eq(t.b.realmCheck().effects.map((e) => e.k), ['needs', 'tradeHandCard'], 'the parsed button effect');
  t.useRealm();
  t.eq(t.b.state.phase, 'choose', 'choose a card to trade');
  t.npc();
  t.eq([t.me.hand.filter((id) => id === 'hp').length, t.me.hand.filter((id) => id === 'item').length, t.me.deck.includes('item')], [1, 1, true], 'Gear to hand, old card to deck');
});
check('switchOpponent as an ability', { ability: "Once during your turn, you may switch out your opponent's Active yokai to the Bench." }, (t) => {
  t.use();
  t.act({ t: 'promote', player: 1, to: t.opp.bench[0].uid });
  t.eq([t.b.state.phase, t.b.state.current, t.opp.bench.at(-1).uid], ['play', 0, t.D.uid], 'still my turn');
});
check('a condition as an ability', { ability: "Once during your turn, you may roll a d6. On 4–6, your opponent's Active yokai is now Asleep." }, (t) => {
  t.dice(4);
  t.use();
  t.eq(t.D.conditions, ['asleep'], 'conditions');
});

// ------------------------------------------------------------------ items and supplies

check('draw; a second Supply is blocked', { supply: 'Draw 2 cards.' }, (t) => {
  t.me.hand.push('supply');
  t.play();
  t.eq([t.me.hand.length, t.me.discard, 'problem' in t.b.trainerCheck(0)], [3, ['test'], true], 'hand, discard, blocked');
});
check('a decoy with only its own Clear cards', { item: [{ k: 'decoy', hp: 40, slots: 2, ownClears: true }] }, (t) => {
  t.me.bench.length = 1;
  t.play();
  const decoy = t.me.bench[1];
  decoy.playedTurn = 0;
  const clear = t.b.rules.cards.clear1;
  t.me.hand = ['clear1'];
  clear.fits = { yokai: null, elements: null };
  t.fails(() => t.act({ t: 'playClear', hand: 0, target: decoy.uid }), 'a Clear card for any yokai');
  clear.fits = { yokai: ['test'], elements: null };
  t.act({ t: 'playClear', hand: 0, target: decoy.uid });
  t.eq(decoy.clears, ['clear1'], 'its own');
});
check('a row only for its own line', { attack: [] }, (t) => {
  const [clear, y] = [t.b.rules.cards.clear1, t.b.rules.cards.test];
  [y.clearSlots, y.ownSlots] = [0, 1];
  t.me.active.playedTurn = 0;
  t.me.hand = ['clear1'];
  clear.fits = { yokai: null, elements: null };
  t.fails(() => t.act({ t: 'playClear', hand: 0, target: t.me.active.uid }), 'a Clear card for any yokai');
  clear.fits = { yokai: ['test'], elements: null };
  t.act({ t: 'playClear', hand: 0, target: t.me.active.uid });
  t.eq(t.me.active.clears, ['clear1'], 'its own');
});
check('makeCard: a new card into your hand, unless it is full', { ability: [{ k: 'when', on: 'played', then: [{ k: 'makeCard', card: 'item' }] }] }, (t) => {
  const deck = t.me.deck.length;
  t.me.hand = ['test'];
  t.act({ t: 'playYokai', hand: 0 });
  t.eq([t.me.hand, t.me.deck.length], [['item'], deck], 'hand, and the deck untouched');
});
check('drawYokai', { item: 'Put 1 random yokai from your deck into your hand.' }, (t) => {
  t.me.deck = ['item', 'fire', 'clear1'];
  t.play();
  t.eq([t.me.hand, t.me.deck.length], [['fire'], 2], 'hand and deck');
});
check('heal: only hurt yokai of the element', { item: 'Heal 20 damage from 1 of your Fire yokai.' }, (t) => {
  t.A.damage = 50;
  t.me.bench[1].damage = 50;
  t.eq(t.b.trainerCheck(0).targets, [t.A.uid], 'targets');
  t.play(t.A.uid);
  t.eq(t.A.damage, 30, 'damage left');
});
check("decoy: on the Bench, can't retreat", { item: "Play this card as if it were a 40-HP yokai with no element. At any time during your turn, you may discard this card from play. This card can't retreat." }, (t) => {
  t.play();
  const ip = t.me.bench[2];
  t.eq([ip.card, t.b.maxHp(ip), t.b.yokaiOf(ip).decoy], ['test', 40, true], 'decoy');
  t.act({ t: 'discardDecoy', target: ip.uid });
  t.eq([t.me.bench.length, t.me.discard], [2, ['test']], 'discarded');
});
check('rollAttachKi', { supply: 'Choose 1 of your Water yokai, and roll a d6 until you get 1–3. For each 4–6, take a Water ki from your Ki Well and attach it to that yokai.' }, (t) => {
  t.dice(6, 4, 1);
  t.play(t.me.bench[1].uid);
  t.eq(t.me.bench[1].ki, ['Water', 'Water'], 'ki');
});
check('boostAll, this turn only', { supply: "During this turn, attacks used by your yokai do +10 damage to your opponent's Active yokai." }, (t) => {
  t.play();
  t.attack();
  t.eq(t.D.damage, 40, 'this turn');
  t.end();
  t.attack();
  t.eq(t.D.damage, 70, 'the next one');
});
check('turnCardWasted: a boost with nobody to use it', { supply: "During this turn, attacks used by your yokai do +10 damage to your opponent's Active yokai." }, (t) => {
  t.eq(t.b.turnCardWasted(0), false, 'the Active can attack');
  t.A.conditions = ['paralyzed'];
  t.me.bench[0].ki = ['Fire'];
  t.eq(t.b.turnCardWasted(0), true, "it can't attack or retreat");
  t.A.conditions = [];
  t.A.cantAttackUntil = 5;
  t.eq(t.b.turnCardWasted(0), false, 'it can retreat for one that can attack');
  t.me.retreated = true;
  t.eq(t.b.turnCardWasted(0), true, "it can't any more");
  t.me.hand = ['supply'];
  t.eq(t.b.turnCardWasted(0), false, 'a card that draws');
});
check('turnCardWasted: named', { supply: "During this turn, attacks used by your Ripple or Cinder do +30 damage to your opponent's Active yokai." }, (t) => {
  t.eq(t.b.turnCardWasted(0, t.b.attacksOf(t.A)[0]), true, 'attacking with another yokai');
  t.eq(t.b.turnCardWasted(0), false, 'a named one can come in');
  t.A.card = 'fire2';
  t.eq(t.b.turnCardWasted(0, t.b.attacksOf(t.A)[0]), false, 'attacking with a named one');
});
check('turnCardWasted: only against a Great Yokai', { supply: "During this turn, attacks used by your yokai do +20 damage to your opponent's Active Great Yokai." }, (t) => {
  t.eq(t.b.turnCardWasted(0), true, 'another yokai');
  t.D.card = 'great';
  t.eq(t.b.turnCardWasted(0), false, 'a Great Yokai');
});
check('turnCardWasted: cheaper attacks', { supply: 'During this turn, attacks used by your Ember cost 2 less Any ki.' }, (t) => {
  const row = t.b.def('fire').attacks[0];
  t.eq(t.b.turnCardWasted(0), true, 'it can already pay');
  row.cost = Array(5).fill('Any');
  t.eq(t.b.turnCardWasted(0), false, 'it can pay with the card');
  t.eq(t.b.turnCardWasted(0, row), false, 'or use that attack instead of another');
  t.A.conditions = ['asleep'];
  t.eq(t.b.turnCardWasted(0), true, 'asleep');
  t.A.conditions = [];
  row.cost = Array(6).fill('Any');
  t.eq(t.b.turnCardWasted(0), true, 'still too much');
  row.cost = Array(5).fill('Any');
  t.A.card = 'water';
  t.eq(t.b.turnCardWasted(0), true, 'not one it names');
});
check('turnCardWasted: a cheaper retreat', { item: 'During this turn, the retreat cost of your Active yokai is 1 less.' }, (t) => {
  t.A.card = 'heavy';
  t.eq(t.b.turnCardWasted(0), false, 'it saves a ki');
  t.eq(t.b.turnCardWasted(0, t.b.attacksOf(t.A)[0]), true, 'attacking');
  t.A.ki = ['Fire', 'Fire'];
  t.eq(t.b.turnCardWasted(0), false, 'it can retreat with the card');
  t.A.ki = ['Fire'];
  t.eq(t.b.turnCardWasted(0), true, 'still not enough ki');
  t.A.ki = ['Fire', 'Fire', 'Fire'];
  t.me.retreated = true;
  t.eq(t.b.turnCardWasted(0), true, 'already retreated');
  t.me.retreated = false;
  t.me.retreatDiscount = 3;
  t.eq(t.b.turnCardWasted(0), true, 'already free');
});
check('boostNamed', { supply: "During this turn, attacks used by your Ripple or Cinder do +30 damage to your opponent's Active yokai." }, (t) => {
  t.play();
  t.attack();
  t.eq(t.D.damage, 30, 'another yokai');
  const u = t.again();
  u.A.card = 'fire2';
  u.play();
  u.attack();
  u.eq(u.D.damage, 60, 'a named one');
});
check('returnActive', { supply: 'Put your Ember in the Active spot into your hand.' }, (t) => {
  t.A.clears = ['clear1'];
  t.play();
  t.eq([t.me.hand, t.me.kiPile.length, t.b.state.phase], [['fire', 'clear1'], 3, 'promote'], 'state');
});
check('attachKiTo', { supply: 'Take an Earth ki from your Ki Well and attach it to Ripple or Moss.' }, (t) => {
  t.eq(t.b.trainerCheck(0).targets, [t.me.bench[1].uid], 'targets');
  t.play(t.me.bench[1].uid);
  t.eq(t.me.bench[1].ki, ['Earth'], 'ki');
});
check('switchOpponent, only with no Clear cards', { item: "Switch out your opponent's Active yokai to the Bench if it has no Clear cards. (Your opponent chooses the new Active yokai.)" }, (t) => {
  t.D.clears = ['clear1'];
  t.eq('problem' in t.b.trainerCheck(0), true, 'blocked');
  t.D.clears = [];
  t.play();
  t.eq([t.b.state.phase, t.opp.bench.at(-1).uid], ['promote', t.D.uid], 'state');
});
check('moveBenchKi', { supply: 'Move all Fire ki from your Benched yokai to your Ember in the Active spot.' }, (t) => {
  t.me.bench[0].ki = ['Fire', 'Water'];
  t.me.bench[1].ki = ['Fire'];
  t.play();
  t.eq([t.A.ki.length, ...t.me.bench.map((ip) => ip.ki)], [5, ['Water'], []], 'ki');
});
check('retreatDiscount', { item: 'During this turn, the retreat cost of your Active yokai is 1 less.' }, (t) => {
  t.A.card = 'heavy';
  t.play();
  t.eq(t.b.retreatCost(), 2, 'cost');
  t.act({ t: 'retreat', to: t.me.bench[0].uid });
  t.eq(t.A.ki.length, 1, 'ki left');
});
check('revealOppHand: only I see it', { item: 'Your opponent reveals their hand.' }, (t) => {
  t.opp.hand = ['item', 'fire'];
  t.play();
  const l = t.b.state.log.at(-1);
  t.eq([l.only, l.reveal.cards], [0, ['item', 'fire']], 'shown');
});
check('lookTop: the top card first', { item: 'Look at the top 2 cards of your deck.' }, (t) => {
  t.me.deck = ['fire', 'item', 'supply'];
  t.play();
  t.eq([t.b.state.log.at(-1).reveal.cards, t.me.deck], [['supply', 'item'], ['fire', 'item', 'supply']], 'shown, deck');
});
check('oppShuffleDraw', { item: 'Your opponent shuffles their hand into their deck and draws 3 cards.' }, (t) => {
  t.opp.hand = ['item'];
  const n = t.opp.deck.length;
  t.play();
  t.eq([t.opp.hand.length, t.opp.deck.length], [3, n - 2], 'hand and deck');
});
check('attachKiFromPile', { item: 'Attach a Fire ki from your discard pile to your Active Fire yokai.' }, (t) => {
  t.eq('problem' in t.b.trainerCheck(0), true, 'blocked with none there');
  t.me.kiPile = ['Water', 'Fire'];
  t.play();
  t.eq([t.A.ki.length, t.me.kiPile], [4, ['Water']], 'ki');
});
check('rollDiscardKi', { item: "Roll 2 d6. If both are 4–6, discard a random ki from your opponent's Active yokai." }, (t) => {
  t.dice(4, 4);
  t.play();
  t.eq(t.D.ki.length, 2, 'both');
  const u = t.again();
  u.dice(4, 3);
  u.play();
  u.eq(u.D.ki.length, 3, 'only one');
});
check('rollKiBench on an Item', { item: 'Choose 1 of your Benched Water yokai, and roll a d6. On 4–6, take a Water ki from your Ki Well and attach it to that yokai.' }, (t) => {
  t.dice(4);
  t.play(t.me.bench[1].uid);
  t.eq(t.me.bench[1].ki, ['Water'], 'ki');
});
check('spinHands', { item: "A random card from either player's hand is revealed and shuffled into its owner's deck." }, (t) => {
  t.opp.hand = ['supply'];
  const n = t.opp.deck.length;
  t.play();
  t.eq([t.opp.hand, t.opp.deck.length], [[], n + 1], 'their hand and deck');
});
check('clearFromDeck', { item: "Choose 1 of your Fire yokai. Put a random Clear card that fits it from your deck onto it. You can't use this during your first turn, or on a yokai played this turn." }, (t) => {
  t.me.bench[0].playedTurn = 5;
  t.eq(t.b.trainerCheck(0).targets, [t.A.uid], 'targets');
  t.me.deck = ['clear2', 'clear1', 'item'];
  t.play(t.A.uid);
  t.eq([t.A.clears, t.me.deck.length], [['clear1'], 2], 'Clear card and deck');
});
check('reviveOpp', { item: "Put a random yokai from your opponent's discard pile onto their Bench." }, (t) => {
  t.opp.discard = ['item', 'fire'];
  t.play();
  t.eq([t.opp.bench[2].card, t.opp.discard], ['fire', ['item']], 'Bench and discard pile');
});
check('healLoseKi', { item: 'Heal 40 damage from 1 of your yokai that has ki attached, then discard a random ki from it.' }, (t) => {
  t.A.damage = 50;
  t.me.bench[0].damage = 50;
  t.eq(t.b.trainerCheck(0).targets, [t.A.uid], 'targets');
  t.play(t.A.uid);
  t.eq([t.A.damage, t.A.ki.length], [10, 2], 'damage left and ki');
});
check('healActiveKeep', { item: 'Heal 20 damage from your Active yokai. Roll a d6. On 4–6, put this card back into your hand.' }, (t) => {
  t.A.damage = 50;
  t.dice(4);
  t.play();
  t.eq([t.A.damage, t.me.hand], [30, ['test']], 'on a 4');
  t.dice(1);
  t.play();
  t.eq([t.A.damage, t.me.hand, t.me.discard], [10, [], ['test']], 'on a 1');
});
check('cureActive', { item: 'Your Active yokai recovers from all conditions.' }, (t) => {
  t.A.conditions = ['poisoned', 'asleep'];
  t.play();
  t.eq(t.A.conditions, [], 'conditions');
});
check('healCure', { item: 'Heal 10 damage from your Active yokai, and cure 1 of its conditions at random.' }, (t) => {
  t.A.conditions = ['poisoned', 'asleep'];
  t.A.damage = 30;
  t.play();
  t.eq([t.A.damage, t.A.conditions.length], [20, 1], 'damage left and conditions');
});
check('rollDrawItem', { item: 'Roll a d6. On 4–6, put a random Item from your deck into your hand.' }, (t) => {
  t.me.deck = ['fire', 'item', 'supply'];
  t.dice(4);
  t.play();
  t.eq(t.me.hand, ['item'], 'hand');
});
check('statusDice: both Actives get what the Status Die lands on', { item: 'Roll the Status Die. Both Active yokai are now affected by the condition it lands on.' }, (t) => {
  const face = t.b.rules.statusDie.indexOf('frozen') + 1;
  t.diceOf(`d${t.b.rules.statusDie.length}`, face);
  t.play();
  t.eq([t.A.conditions, t.D.conditions], [['frozen'], ['frozen']], 'both Frozen');
  const roll = t.b.state.log.findLast((l) => l.rolls).rolls[0];
  t.eq([roll.faces, roll.conditions === t.b.rules.statusDie, roll.ok], [[face], true, undefined], 'the roll the screen shows');
});
check('wardDice: the Status Die names the condition, the d4 how many of their turns', { item: "Roll the Status Die and a d4. For as many of your opponent's turns as the d4 shows, your Active yokai can't be affected by the condition the Status Die lands on." }, (t) => {
  const faces = t.b.rules.statusDie;
  t.diceSeq([`d${faces.length}`, faces.indexOf('burned') + 1], ['d4', 2]);
  t.A.conditions = ['burned', 'poisoned'];
  t.play();
  t.eq(t.A.conditions, ['poisoned'], 'it loses Burned at once');
  t.eq(t.b.immunities(t.A), ['burned'], 'immune now');
  const roll = t.b.state.log.findLast((l) => l.rolls).rolls[0];
  t.eq(roll.with, { die: 'd4', faces: [2] }, 'the d4 beside it');
  // Turn 5 is mine: their turns 6 and 8, then no more.
  for (const [turn, want] of [[6, ['burned']], [8, ['burned']], [9, []]]) {
    t.b.state.turn = turn;
    t.eq(t.b.immunities(t.A), want, `turn ${turn}`);
  }
});
check('Gust Fan: a Gear of either player, or the Realm; with one of them there is no question', { item: "Choose 1: discard a Gear from a yokai in play (yours or your opponent's), or discard a Realm in play." }, (t) => {
  t.eq('problem' in t.b.trainerCheck(0), true, 'nothing to discard');
  t.b.state.realm = { card: 'realm', owner: 1, usedTurn: [0, 0] };
  t.play();
  t.eq([t.b.state.realm, t.opp.discard.includes('realm')], [null, true], 'only a Realm');
  const u = t.again();
  u.opp.bench[0].gear = ['hp'];
  u.opp.bench[0].damage = 110;
  u.play();
  u.eq([u.opp.bench.length, u.me.points, u.opp.discard.includes('hp')], [1, 1, true], 'only one Gear: knocked out without its HP');
  const v = t.again();
  v.A.gear = ['hp', 'tool'];
  v.b.state.realm = { card: 'realm', owner: 1, usedTurn: [0, 0] };
  v.play();
  v.pick(0);
  v.pick(1);
  v.eq([v.A.gear, v.b.state.realm?.card], [['hp'], 'realm'], 'my own, one of two');
});
check('a yokai named with a Clear card: only with that card', { supply: "During this turn, attacks used by your Ripple with Halo or Cinder do +30 damage to your opponent's Active yokai." }, (t) => {
  t.A.card = 'water';
  t.A.clears = ['clear1'];
  t.play();
  t.attack();
  const plain = t.D.damage;
  const u = t.again();
  u.A.card = 'water';
  u.A.clears = ['clearFit'];
  u.play();
  u.attack();
  u.eq(u.D.damage - plain, 30, 'the bonus');
});
check('a random yokai or Clear card', { item: 'Put 1 random Fire yokai or Clear card from your deck into your hand.' }, (t) => {
  t.me.deck = ['water', 'clear1', 'item'];
  t.play();
  t.eq(t.me.hand, ['clear1'], 'hand');
});
check('moveKi', { item: 'Move a Fire, Water or Lightning ki from 1 of your Benched yokai to your Active yokai.' }, (t) => {
  t.me.bench[1].ki = ['Wood', 'Water'];
  t.eq(t.b.trainerCheck(0).targets, [t.me.bench[1].uid], 'targets');
  t.play(t.me.bench[1].uid);
  t.eq([t.me.bench[1].ki, t.A.ki.at(-1)], [['Wood'], 'Water'], 'ki');
});
check('trim', { item: 'Shuffle 2 other cards from your hand into your deck, then draw a card.' }, (t) => {
  t.me.hand = ['test', 'fire', 'item', 'supply'];
  const n = t.me.deck.length;
  t.play(undefined, [1, 3]);
  t.eq([t.me.hand[0], t.me.hand.length, t.me.deck.length], ['item', 2, n + 1], 'hand and deck');
});

// ------------------------------------------------------------------ gear

check('hpUp', { gear: 'The yokai this is on gets +20 HP.' }, (t) => {
  t.play(t.A.uid);
  t.eq([t.b.maxHp(t.A), t.A.gear], [120, ['test']], 'HP');
});
check('hpUp with a Clear I only', { gear: 'While the yokai this is on has a Clear I and no Clear II, it gets +30 HP.' }, (t) => {
  t.play(t.A.uid);
  const hp = [[], ['clear1'], ['clear1', 'clear2']].map((clears) => ((t.A.clears = clears), t.b.maxHp(t.A)));
  t.eq(hp, [100, 160, 160], 'HP with 0, 1 and 2 Clear cards');
});
check('a Clear card with its own HP sets it, whatever is under it', { clear: null, more: { hpBonus: 60, wholeHp: 120 } }, (t) => {
  const hp = [['test'], ['clear1', 'test'], ['test', 'clear2']].map((clears) => ((t.A.clears = clears), t.b.maxHp(t.A)));
  t.eq(hp, [120, 120, 150], 'HP');
});
check('immune', { gear: 'The Fire yokai this is on takes -10 damage from attacks, and no condition can affect it.' }, (t) => {
  t.eq(t.b.trainerCheck(0).targets, [t.A.uid, t.me.bench[0].uid], 'only on Fire yokai');
  t.A.conditions = ['asleep'];
  t.play(t.A.uid);
  t.eq(t.A.conditions, [], 'cured');
  t.b.rules.cards.other.attacks[0].effects = [{ k: 'condition', c: 'poisoned' }];
  t.end();
  t.foe.attack();
  t.eq([t.A.conditions, t.A.damage], [[], 20], 'after their attack');
});
check('spoils', { gear: 'When an attack by the yokai this is on knocks out an enemy yokai, draw a card.' }, (t) => {
  t.play(t.A.uid);
  t.D.damage = 70;
  t.attack();
  t.eq(t.me.hand.length, 1, 'hand');
});
check('poisonBack', { gear: 'In the Active spot, when an attack damages the yokai this is on, the attacker is now Poisoned.' }, (t) => {
  t.play(t.A.uid);
  t.end();
  t.foe.attack();
  t.eq(t.D.conditions, ['poisoned'], 'conditions');
});
check('sting', { gear: "At the end of your turn, if the Fire yokai this is on is in the Active spot, do 10 damage to your opponent's Active yokai." }, (t) => {
  t.play(t.A.uid);
  t.end();
  t.eq(t.D.damage, 10, 'after my turn');
  t.end();
  t.eq(t.D.damage, 10, 'after theirs');
});
check('rescue', { gear: 'When an attack knocks out the yokai this is on, put that yokai into your hand. (Its Clear cards are discarded.)' }, (t) => {
  t.play(t.A.uid);
  t.A.clears = ['clear1'];
  t.A.damage = 120;
  t.end();
  t.foe.attack();
  t.eq([t.me.hand, t.opp.points, t.me.discard.includes('clear1')], [['fire'], 1, true], 'hand, points, discard');
});
check('veil: damage gets through, effects do not', { gear: "Your opponent's attacks can't do anything but damage to the yokai this is on." }, (t) => {
  t.play(t.A.uid);
  t.b.rules.cards.other.attacks[0].effects = [{ k: 'condition', c: 'poisoned' }];
  t.end();
  t.foe.attack();
  t.eq([t.A.damage, t.A.conditions], [30, []], 'damage and conditions');
});
check('fleeting', { gear: "The Fire yokai this is on takes -50 damage from attacks. Discard this at the end of your opponent's turn." }, (t) => {
  t.play(t.A.uid);
  t.end();
  t.eq(t.A.gear, ['test'], 'still on in their turn');
  t.foe.attack();
  t.eq([t.A.damage, t.A.gear, t.me.discard], [0, [], ['test']], 'after it');
});
check('cureOnce', { gear: 'At the end of each turn, if the yokai this is on has any conditions, cure them all and discard this.' }, (t) => {
  t.play(t.A.uid);
  t.A.conditions = ['poisoned'];
  t.end();
  t.eq([t.A.conditions, t.A.damage, t.A.gear], [[], 0, []], 'after my turn');
});
check('egg', { gear: 'When an attack knocks out the yokai this is on, draw cards until you have 5 in your hand.' }, (t) => {
  t.play(t.A.uid);
  t.A.damage = 80;
  t.end();
  t.foe.attack();
  t.eq(t.me.hand.length, 5, 'hand');
});
check('passKi', { gear: 'When an attack knocks out the Fire yokai this is on in the Active spot, move 2 of its Fire ki to your Benched yokai, 1 each.' }, (t) => {
  t.play(t.A.uid);
  t.A.damage = 80;
  t.end();
  t.foe.attack();
  t.eq(t.me.bench.map((ip) => ip.ki), [['Fire'], ['Fire']], 'ki');
});

// ------------------------------------------------------------------ the shared shapes

const SELF = { side: 'mine', spot: 'self' };
const THEIR_ACTIVE = { side: 'theirs', spot: 'active' };
const hit = (n) => [{ k: 'abilityHit', n }];

check('yokai filters', { attack: null }, (t) => {
  const bench = t.me.bench[0];
  const is = (f) => t.b.matches(bench, f);
  t.eq([is({}), is({ element: 'Fire' }), is({ element: 'Water' }), is({ names: ['Ember', 'Cinder'] }), is({ names: ['Ember'] })], [true, true, false, true, false], 'element and name');
  const before = [is({ clears: [0, 0] }), is({ hurt: true }), is({ ki: true }), is({ gear: true }), is({ ability: true }), is({ condition: true }), is({ tag: 'Makai' }), is({ worth: 2 })];
  t.eq(before, [true, ...Array(7).fill(false)], 'a fresh yokai');
  Object.assign(bench, { clears: ['clear1'], damage: 10, ki: ['Water'], gear: 'hp', conditions: ['asleep'] });
  t.b.rules.cards.clear1.ability = { name: 'A', text: '', effects: [] };
  t.b.rules.cards.clear1.tags = ['Makai'];
  t.b.rules.cards.fire2.points = 2;
  const after = [is({ clears: [1, 1] }), is({ clear: ['other', 'clear1'] }), is({ hurt: true }), is({ ki: 'Water' }), is({ gear: true }), is({ ability: true }), is({ condition: 'asleep' }), is({ tag: 'Makai' }), is({ worth: 2 })];
  t.eq(after, Array(9).fill(true), 'with everything on it');
  t.eq([is({ clears: [2, 2] }), is({ ki: 'Fire' }), is({ condition: 'burned' }), is({ hurt: false })], Array(4).fill(false), 'the wrong one of each');
});
check('counts', { attack: null }, (t) => {
  t.D.conditions = ['asleep', 'poisoned'];
  t.me.points = 2;
  t.opp.hand = ['item', 'fire', 'supply'];
  t.me.discard = ['fire', 'water', 'clear2'];
  const n = (c) => t.b.count(0, c, t.A.uid);
  t.eq(
    [n({ of: 'yokai', group: { side: 'theirs', spot: 'bench' } }), n({ of: 'yokai', group: SELF }), n({ of: 'ki', group: { side: 'mine' } }), n({ of: 'ki', group: { side: 'mine' }, element: 'Fire' }), n({ of: 'conditions', group: THEIR_ACTIVE }), n({ of: 'points', side: 'mine' })],
    [2, 1, 3, 2, 2, 2],
    'on the mat',
  );
  t.eq(
    [n({ of: 'cards', side: 'theirs', zone: 'hand' }), n({ of: 'cards', side: 'mine', zone: 'discard', is: { kinds: ['yokai'], element: 'Fire' } }), n({ of: 'cards', side: 'mine', zone: 'discard', is: { stage: 2 } })],
    [3, 1, 1],
    'cards',
  );
});
check('if, with an else, after the damage', { attack: [{ k: 'if', test: { count: { of: 'ki', group: SELF }, min: 3 }, then: [{ k: 'healSelf', n: 20 }], else: [{ k: 'selfDamage', n: 10 }] }] }, (t) => {
  t.A.damage = 50;
  t.attack();
  t.eq([t.D.damage, t.A.damage], [30, 30], 'with 3 ki');
  const u = t.again();
  u.A.damage = 50;
  u.A.ki = [];
  u.attack();
  u.eq(u.A.damage, 60, 'with none');
});
check('per, on an Item: 2 cards for each', { item: [{ k: 'per', count: { of: 'yokai', group: { side: 'mine', spot: 'bench' } }, then: [{ k: 'draw', n: 2 }] }] }, (t) => {
  t.play();
  t.eq(t.me.hand.length, 4, 'hand');
});
check('aura: your side, from the Bench', { ability: [{ k: 'aura', on: { side: 'mine', element: 'Fire' }, then: [{ k: 'hpUp', n: 20 }, { k: 'power', n: 10 }] }] }, (t) => {
  t.eq([t.A, ...t.me.bench, t.D].map((ip) => t.b.maxHp(ip)), [120, 120, 100, 100], 'HP');
  t.swap();
  t.attack();
  t.eq(t.D.damage, 40, 'damage by the Active');
});
check('aura: their Active, only while Active itself', { ability: [{ k: 'aura', on: THEIR_ACTIVE, then: [{ k: 'retreatCost', n: 1 }, { k: 'attackCost', n: 1 }] }], activeOnly: true }, (t) => {
  t.end();
  t.eq([t.b.retreatCost(), t.b.attacksOf(t.D)[0].cost, t.b.attacksOf(t.opp.bench[0])[0].cost], [2, ['Any'], []], 'costs');
  t.D.ki = [];
  t.eq(t.b.attackProblem(0), 'Not enough ki.', 'their attack');
  const u = t.again();
  u.swap();
  u.end();
  u.eq(u.b.retreatCost(), 1, 'from the Bench');
});
check('attackCost takes off Any ki only; retreatCost stops at 0', { gear: [{ k: 'attackCost', n: -2 }, { k: 'retreatCost', n: -2 }] }, (t) => {
  t.b.rules.cards.fire.attacks[0].cost = ['Fire', 'Any'];
  t.play(t.A.uid);
  t.eq([t.b.attacksOf(t.A)[0].cost, t.b.retreatCost()], [['Fire'], 0], 'costs');
});
check('noHeal', { ability: [{ k: 'aura', on: THEIR_ACTIVE, then: [{ k: 'noHeal' }] }] }, (t) => {
  t.D.damage = 50;
  t.opp.bench[0].damage = 50;
  t.b.rules.cards.item.effects = [{ k: 'healEach', n: 20 }];
  t.b.rules.cards.other.ability = { name: 'Mend', text: '', effects: [{ k: 'healEach', n: 20 }] };
  t.end();
  t.act({ t: 'useAbility', target: t.D.uid });
  t.eq([t.D.damage, t.opp.bench[0].damage], [50, 30], 'damage left');
});
check('a knock-out takes away the HP it gave: the next one falls too', { attack: null, damage: '100' }, (t) => {
  t.b.rules.cards.other.ability = { name: 'Roots', text: '', passive: true, effects: [{ k: 'aura', on: { side: 'theirs', spot: 'bench' }, then: [] }, { k: 'aura', on: { side: 'mine', spot: 'bench' }, then: [{ k: 'hpUp', n: 30 }] }] };
  t.opp.bench[1].damage = 110;
  t.attack();
  t.eq([t.opp.bench.length, t.me.points], [1, 2], 'Bench and points');
});
check('triggers: played, from the hand only', { ability: [{ k: 'when', on: 'played', then: [{ k: 'draw', n: 2 }] }] }, (t) => {
  t.me.hand = ['test'];
  t.act({ t: 'playYokai', hand: 0 });
  t.eq(t.me.hand.length, 2, 'hand');
});
check('triggers: a Clear card slid on', { clear: null }, (t) => {
  t.b.rules.cards.test.ability = { name: 'Flash', text: '', passive: true, effects: [{ k: 'when', on: 'cleared', then: [{ k: 'hitFoe', n: 100 }] }] };
  t.act({ t: 'playClear', hand: 0, target: t.A.uid });
  t.eq([t.me.points, t.b.state.phase, t.b.state.promote.players], [1, 'promote', [1]], 'knocked out their Active');
  t.act({ t: 'promote', player: 1, to: t.opp.bench[0].uid });
  t.eq([t.b.state.phase, t.b.state.current], ['play', 0], 'still my turn');
});
check('triggers: ki, turnStart and checkup', { ability: [{ k: 'when', on: 'ki', then: [{ k: 'healSelf', n: 10 }] }, { k: 'when', on: 'turnStart', then: [{ k: 'draw', n: 1 }] }, { k: 'when', on: 'checkup', active: true, then: [{ k: 'hitFoe', n: 10 }] }] }, (t) => {
  t.A.damage = 50;
  t.me.ki = 'Fire';
  t.act({ t: 'attachKi', target: t.A.uid });
  t.eq(t.A.damage, 40, 'after the ki');
  t.end();
  t.eq([t.D.damage, t.me.hand.length], [10, 0], 'at the checkup');
  t.end();
  t.eq([t.D.damage, t.me.hand.length], [20, 2], 'my next turn');
});
check('triggers: damaged only in the Active spot, not on the Bench', { ability: [{ k: 'when', on: 'damaged', then: [{ k: 'draw', n: 1 }] }] }, (t) => {
  t.b.rules.cards.other.attacks[0].effects = [{ k: 'benchSpread', n: 10 }];
  t.swap();
  t.end();
  t.foe.attack();
  t.eq([t.A.damage, t.me.hand.length], [10, 1], 'hand: only the turn’s card');
});
check('knocksOut counts once for each', { ability: [{ k: 'when', on: 'knocksOut', then: [{ k: 'draw', n: 1 }] }] }, (t) => {
  t.b.rules.cards.test.attacks[0].effects = [{ k: 'benchSpread', n: 10 }];
  t.D.damage = 70;
  t.opp.bench[0].damage = 90;
  t.attack();
  t.eq([t.me.hand.length, t.me.points], [2, 2], 'hand and points');
});
check('choose a yokai, then another', { item: [{ k: 'choose', pick: { of: 'yokai', group: { side: 'theirs' }, n: 2 }, then: hit(20) }, { k: 'draw', n: 1 }] }, (t) => {
  t.play();
  t.eq([t.b.state.phase, t.b.state.choose.player, t.b.state.choose.uids.length], ['choose', 0, 3], 'asking');
  t.fails(() => t.end(), 'ending the turn first');
  t.fails(() => t.pick(t.A.uid), 'one that isn’t offered');
  t.pick(t.D.uid);
  t.eq([t.b.state.choose.uids.length, t.me.hand.length], [2, 0], 'the second one, before the rest of the card');
  t.pick(t.opp.bench[1].uid);
  t.eq([t.D.damage, t.opp.bench.map((ip) => ip.damage), t.me.hand.length, t.b.state.phase], [20, [0, 20], 1, 'play'], 'done');
});
check('choose knocks one out: they promote before the card goes on', { item: [{ k: 'choose', pick: { of: 'yokai', group: { side: 'theirs' } }, then: hit(20) }, { k: 'draw', n: 1 }] }, (t) => {
  t.D.damage = 80;
  t.play();
  t.pick(t.D.uid);
  t.eq([t.b.state.phase, t.me.hand.length], ['promote', 0], 'waiting');
  t.act({ t: 'promote', player: 1, to: t.opp.bench[0].uid });
  t.eq([t.b.state.phase, t.me.hand.length], ['play', 1], 'the rest');
});
check('choose: nothing to decide, up to, and nothing there', { item: [{ k: 'choose', pick: { of: 'yokai', group: { side: 'mine', element: 'Water' } }, then: [{ k: 'heal', n: 10 }] }] }, (t) => {
  t.me.bench[1].damage = 30;
  t.play();
  t.eq([t.b.state.phase, t.me.bench[1].damage], ['play', 20], 'only one: no question');
  const u = t.again();
  u.me.bench.pop();
  u.eq(u.b.trainerCheck(0).problem, 'Nothing to pick.', 'blocked');
  const v = t.again();
  v.effects.effects[0].pick.upTo = true;
  v.play();
  v.pick();
  v.eq([v.b.state.phase, v.me.bench[1].damage], ['play', 0], 'skipped');
});
check('choose cards from the deck, then shuffle; moveCards', { supply: [{ k: 'choose', pick: { of: 'cards', side: 'mine', zone: 'deck', is: { kinds: ['yokai'] }, n: 2, upTo: true }, then: [{ k: 'moveCards', to: 'hand' }] }] }, (t) => {
  t.me.deck = ['water', 'item', 'fire', 'clear1', 'fire2'];
  t.play();
  t.eq([t.b.state.choose.cards, t.b.state.choose.min, t.b.state.choose.max], [['fire', 'fire2', 'water'], 0, 2], 'offered, sorted');
  t.fails(() => t.pick(0, 1, 2), 'too many');
  t.fails(() => t.pick(0, 0), 'one twice');
  t.pick(2, 0);
  t.eq([t.me.hand, [...t.me.deck].sort()], [['water', 'fire'], ['clear1', 'fire2', 'item']], 'hand and deck');
});
check('moveCards: to the Bench (a card played can’t pick itself), the discard pile and the deck', { item: [{ k: 'choose', pick: { of: 'cards', side: 'mine', zone: 'discard', n: 1 }, then: [{ k: 'moveCards', to: 'bench' }] }] }, (t) => {
  t.me.discard = ['fire2'];
  t.play();
  t.eq([t.me.bench.length, t.me.discard], [3, ['test']], 'on the Bench');
  for (const [to, want] of [['discard', [0, 8, 3]], ['deck', [0, 10, 1]], ['deckBottom', [0, 10, 1]]]) {
    const u = t.again();
    u.effects.effects[0] = { k: 'choose', pick: { of: 'cards', side: 'mine', zone: 'hand', n: 2 }, then: [{ k: 'moveCards', to }] };
    u.me.hand.push('fire', 'supply');
    u.play();
    u.eq([u.me.hand.length, u.me.deck.length, u.me.discard.length], want, to);
    if (to === 'deckBottom') u.eq(u.me.deck.slice(0, 2).sort(), ['fire', 'supply'], 'the bottom two');
  }
});
check('choose an order for the top of the deck', { item: [{ k: 'choose', pick: { of: 'cards', side: 'mine', zone: 'deck', top: 3, n: 3 }, then: [{ k: 'moveCards', to: 'deckTop' }] }] }, (t) => {
  t.me.deck = ['item', 'fire', 'water', 'supply'];
  t.play();
  t.eq(t.b.state.choose.cards, ['supply', 'water', 'fire'], 'the top one first');
  t.pick(1, 2, 0);
  t.eq(t.me.deck, ['item', 'supply', 'fire', 'water'], 'the last one is the top');
});
check('choose: the opponent picks from their hand, and at random', { supply: [{ k: 'choose', who: 'theirs', pick: { of: 'cards', side: 'theirs', zone: 'hand' }, then: [{ k: 'moveCards', to: 'discard' }] }] }, (t) => {
  t.opp.hand = ['fire', 'item'];
  t.play();
  t.eq(t.b.state.choose.player, 1, 'who picks');
  t.fails(() => t.act({ t: 'choose', player: 0, picks: [0] }), 'the wrong player');
  t.npc();
  t.eq([t.opp.hand, t.opp.discard], [['fire'], ['item']], 'the NPC keeps its yokai');
  const u = t.again();
  u.opp.hand = ['fire', 'item'];
  Object.assign(u.effects.effects[0].pick, { random: true });
  u.play();
  u.eq([u.b.state.phase, u.opp.hand.length, u.opp.discard.length], ['play', 1, 1], 'at random: no question');
});
check('chooseOne', { item: [{ k: 'chooseOne', options: [{ label: 'Draw', then: [{ k: 'draw', n: 2 }] }, { label: 'Heal', then: [{ k: 'healEach', n: 20 }] }] }] }, (t) => {
  t.A.damage = 50;
  t.play();
  t.eq(t.b.state.choose.options, ['Draw', 'Heal'], 'options');
  t.pick(1);
  t.eq([t.A.damage, t.me.hand.length], [30, 0], 'healed, no cards');
});
check('choose in an attack: the turn waits for it', { attack: [{ k: 'choose', pick: { of: 'yokai', group: { side: 'mine', spot: 'bench' } }, then: [{ k: 'attachKiTo', element: 'Fire', names: [] }] }] }, (t) => {
  t.b.frames = [];
  t.attack();
  t.eq([t.D.damage, t.b.state.phase, t.b.state.turn, t.b.frames.map((f) => f.beat)], [30, 'choose', 5, ['hit']], 'waiting, with the hit shown');
  t.pick(t.me.bench[1].uid);
  t.eq([t.me.bench[1].ki, t.b.state.turn, t.b.frames.length], [['Fire'], 6, 1], 'then the turn passes');
});
check('a choice at the end of a turn, and one after a copy of the battle', { gear: [{ k: 'when', on: 'turnEnd', then: [{ k: 'choose', pick: { of: 'yokai', group: { side: 'mine', hurt: true } }, then: [{ k: 'heal', n: 10 }] }] }] }, (t) => {
  t.play(t.A.uid);
  t.A.damage = 30;
  t.me.bench[0].damage = 30;
  t.end();
  t.eq([t.b.state.phase, t.b.state.turn], ['choose', 5], 'before the turn passes');
  const copy = t.b.clone();
  copy.act({ t: 'choose', player: 0, picks: [t.A.uid] });
  t.eq([copy.state.turn, copy.state.players[0].active.damage, t.b.state.phase, t.A.damage], [6, 20, 'choose', 30], 'the copy went on alone');
  t.npc();
  t.eq([t.b.state.turn, t.A.damage], [6, 20], 'the NPC heals the Active');
});
check('a Clear card with two attacks adds two rows', { clear: null, more: { attack: undefined, attacks: [attack(null, '50'), attack('Heal 20 damage from this yokai.', '10')] } }, (t) => {
  t.act({ t: 'playClear', hand: 0, target: t.A.uid });
  t.eq(t.b.attacksOf(t.A).map((a) => a.damage), [30, 50, 10], 'rows');
  t.A.damage = 50;
  t.attack(undefined, 2);
  t.eq([t.D.damage, t.A.damage], [10, 30], 'the second one');
});
check('tags: a group a card can name', { attack: null, more: { tags: ['Makai'] } }, (t) => {
  t.eq(t.b.group(0, { side: 'mine', tag: 'Makai' }).map((ip) => ip.uid), [t.A.uid], 'who is in it');
});

// ------------------------------------------------------------------ conditions, in more ways

const FOE = "your opponent's Active yokai";
const Foe = "Your opponent's Active yokai";
/** Their Active's attack gives these effects too. */
const theirAttack = (t, ...effects) => (t.b.rules.cards.other.attacks[0].effects = effects);

check('two conditions at once', { attack: `${Foe} is now Poisoned and Paralyzed.` }, (t) => {
  t.attack();
  t.eq([t.D.conditions, t.D.damage], [['poisoned', 'paralyzed'], 40], 'conditions and damage');
});
check('a condition on yourself, and on both', { attack: 'This yokai is now Confused.' }, (t) => {
  t.D.protectedUntil = 5;
  t.attack();
  t.eq([t.A.conditions, t.D.conditions], [['confused'], []], 'mine only, and their protection doesn’t stop it');
  const u = t.again();
  u.effects.attacks[0].effects = [{ k: 'condition', c: 'poisoned' }, { k: 'condition', c: 'poisoned', to: 'self' }];
  u.attack();
  u.eq([u.A.conditions, u.D.conditions, u.A.damage], [['poisoned'], ['poisoned'], 10], 'both');
});
check('both Active yokai', { attack: 'Both Active yokai are now Confused.' }, (t) => {
  t.attack();
  t.eq([t.A.conditions, t.D.conditions], [['confused'], ['confused']], 'conditions');
});
check('chooseOne: you choose the condition', { attack: `${Foe} is now Poisoned or Confused: you choose.` }, (t) => {
  t.attack();
  t.eq([t.b.state.choose.player, t.b.state.choose.options], [0, ['Poisoned', 'Confused']], 'the question');
  t.pick(1);
  t.eq([t.D.conditions, t.b.state.turn], [['confused'], 6], 'conditions');
  const u = t.again();
  u.D.conditions = ['poisoned'];
  u.attack();
  u.npc();
  u.eq(u.D.conditions, ['poisoned', 'confused'], 'the NPC picks the new one');
  const v = t.again();
  v.D.protectedUntil = 5;
  v.attack();
  v.eq([v.b.state.phase, v.D.conditions], ['play', []], 'protected: no question');
});
check('randomCondition: never one it has', { attack: `${Foe} gets a random condition it doesn't have: Burned, Confused or Poisoned.` }, (t) => {
  t.D.conditions = ['burned', 'poisoned'];
  t.dice(1);
  t.attack();
  t.eq(t.D.conditions.includes('confused'), true, 'the only one left');
  const u = t.again();
  u.D.conditions = ['burned', 'poisoned', 'confused'];
  const before = u.b.state.log.length;
  u.attack();
  u.eq(u.b.state.log.slice(before).some((l) => / is now /.test(l.text)), false, 'none left');
});
check('stronger poison; a weaker one doesn’t replace it, a cure does', { attack: `${Foe} is now Poisoned, and takes 20 damage from it at each checkup.` }, (t) => {
  t.attack();
  t.eq(t.D.damage, 50, 'first checkup');
  theirAttack(t);
  t.foe.attack();
  t.eq(t.D.damage, 70, 'the next one');
  const u = t.again();
  Object.assign(u.D, { conditions: ['poisoned'], poison: 40 });
  u.attack();
  u.eq(u.D.damage, 70, 'the stronger one stays');
  const v = t.again();
  Object.assign(v.D, { conditions: [], poison: 40 });
  v.effects.attacks[0].effects = [{ k: 'condition', c: 'poisoned' }];
  v.attack();
  v.eq(v.D.damage, 40, 'cured since: the usual 10');
});
check('deep sleep: both dice must succeed', { attack: `${Foe} is now Asleep, and only wakes up if 2 d6 are all 4–6.` }, (t) => {
  t.dice(4, 3);
  t.attack();
  t.eq(t.D.conditions, ['asleep'], 'one of them');
  const u = t.again();
  u.dice(4, 6);
  u.attack();
  u.eq(u.D.conditions, [], 'both');
});
check('more damage for any condition, and for each', { attack: `If ${FOE} has any conditions, this attack does 60 more damage.` }, (t) => {
  t.attack();
  t.eq(t.D.damage, 30, 'none');
  const u = t.again();
  u.D.conditions = ['confused'];
  u.attack();
  u.eq(u.D.damage, 90, 'one');
});
check('damage for each condition', { attack: `This attack does 20 more damage for each condition affecting ${FOE}.` }, (t) => {
  t.D.conditions = ['confused', 'poisoned'];
  t.attack();
  t.eq(t.D.damage, 80, 'two, and 10 poison');
});
check('heal if it’s poisoned', { attack: `If ${FOE} is Poisoned, heal 60 damage from this yokai.` }, (t) => {
  t.A.damage = 70;
  t.D.conditions = ['poisoned'];
  t.attack();
  t.eq(t.A.damage, 10, 'healed');
  const u = t.again();
  u.A.damage = 70;
  u.attack();
  u.eq(u.A.damage, 70, 'not poisoned');
});
check('cureSelf in an attack', { attack: 'This yokai recovers from all conditions.' }, (t) => {
  t.A.conditions = ['poisoned', 'burned'];
  t.attack();
  t.eq([t.A.conditions, t.A.damage], [[], 0], 'before the checkup');
});
check('perRoll with a condition for enough successes', { attack: `Roll 4 d6. This attack does 10 damage for each 4–6. If at least 2 of them are 4–6, ${FOE} is now Confused.` }, (t) => {
  t.dice(4, 1, 5, 2);
  t.attack();
  t.eq([t.D.damage, t.D.conditions], [20, ['confused']], 'two');
  const u = t.again();
  u.dice(4, 1, 3, 2);
  u.attack();
  u.eq([u.D.damage, u.D.conditions], [10, []], 'one');
});
check('immune to one condition', { ability: "This yokai can't be Asleep." }, (t) => {
  t.A.conditions = ['asleep'];
  theirAttack(t, { k: 'condition', c: 'asleep' }, { k: 'condition', c: 'poisoned' });
  t.end();
  t.eq(t.A.conditions, [], 'it wakes at once');
  t.eq(t.b.immunitySpans(t.A), { always: ['asleep'], forNow: [] }, 'shown as lasting for good');
  t.D.lasting = [{ effects: [{ k: 'immune', to: ['asleep'] }], from: t.b.state.turn + 1, until: t.b.state.turn + 1, card: t.D.card }];
  const { always, forNow } = t.b.immunitySpans(t.D);
  t.eq([always, forNow.map((x) => [x.to, x.left]), t.b.lastingText(t.D)], [[], [[['asleep'], 1]], []], 'one for a while is an immunity too, before it starts, not just an effect that lasts');
  t.foe.attack();
  t.eq(t.A.conditions, ['poisoned'], 'only poison');
});
check('Gear: immune to two conditions', { gear: "The yokai this is on can't be Frozen or Slowed." }, (t) => {
  t.A.conditions = ['frozen', 'poisoned'];
  t.play(t.A.uid);
  t.eq(t.A.conditions, ['poisoned'], 'it thaws at once');
  t.eq(t.b.immunities(t.A), ['frozen', 'slowed'], 'the chips');
  theirAttack(t, { k: 'condition', c: 'frozen' }, { k: 'condition', c: 'slowed' }, { k: 'condition', c: 'afraid' });
  t.end();
  t.foe.attack();
  t.eq(t.A.conditions, ['poisoned', 'afraid'], 'only Afraid lands');
});
check('passConditions: the attacker\'s conditions move to their Active', { attack: "Move all of this yokai's conditions to your opponent's Active yokai." }, (t) => {
  t.A.conditions = ['poisoned', 'afraid', 'bleeding'];
  t.A.poison = 20;
  t.b.rules.cards.other.ability = { id: 'Ward', name: 'Ward', text: "This yokai can't be Afraid.", effects: [{ k: 'immune', to: ['afraid'] }], passive: true };
  t.attack();
  t.eq([t.A.conditions, t.D.conditions, t.D.poison], [[], ['poisoned', 'bleeding'], 20], 'moved; Afraid is lost, the strong poison stays strong');
});
check('through: nothing can stop this attack\'s conditions', { attack: "Your opponent's Active yokai is now Frozen. Nothing can stop this attack's conditions." }, (t) => {
  t.b.rules.cards.other.ability = { id: 'Ward', name: 'Ward', text: "This yokai can't be Frozen.", effects: [{ k: 'immune', to: ['frozen'] }], passive: true };
  t.dice(1);
  t.attack();
  t.eq([t.D.conditions, t.D.through], [['frozen'], ['frozen']], 'Frozen anyway, and it stays');
  t.D.conditions = [];
  t.b.rules.cards.test.attacks[0].effects = [{ k: 'condition', c: 'frozen' }];
  t.foe.attack();
  t.attack();
  t.eq(t.D.conditions, [], 'a plain freeze is stopped again');
});
check('immune filter: more damage to a yokai that can\'t be affected', { attack: "If your opponent's Active yokai can't be affected by a condition, this attack does 30 more damage." }, (t) => {
  t.attack();
  t.eq(t.D.damage, 30, 'no immunity, no bonus');
  t.foe.attack();
  t.b.rules.cards.other.ability = { id: 'Ward', name: 'Ward', text: "This yokai can't be Asleep.", effects: [{ k: 'immune', to: ['asleep'] }], passive: true };
  t.attack();
  t.eq(t.D.damage, 90, 'bonus');
});
check('immune for the side, from the Bench', { ability: "On the Bench, your Fire yokai can't be Frozen." }, (t) => {
  t.swap();
  const F = t.me.active;
  F.conditions = ['frozen'];
  t.act({ t: 'endTurn' });
  t.eq(F.conditions, [], 'its Fire Active thaws at once');
  t.me.bench[0] = t.me.bench[1];
  t.me.bench[1] = t.A;
  t.eq(t.b.immunities(F), ['frozen'], 'still, from another Bench spot');
});
// Element reactions (battleRules.reactions): the test yokai is Fire.
check('reaction: Fire on a Frozen yokai does 30 more, and thaws it', { attack: null }, (t) => {
  const atk = t.b.attacksOf(t.A)[0];
  const plain = t.b.previewDamage(0, atk);
  t.D.conditions = ['frozen'];
  t.eq(t.b.previewDamage(0, atk), plain + 30, 'the preview counts it');
  t.attack();
  t.eq([t.D.damage, t.D.conditions], [plain + 30, []], 'hit and thawed');
});
check('reaction: Water puts out a burn, Shadow feeds on fear', { attack: null }, (t) => {
  t.b.rules.cards.test.element = 'Water';
  const atk = t.b.attacksOf(t.A)[0];
  const plain = t.b.previewDamage(0, atk);
  t.D.conditions = ['burned'];
  t.eq(t.b.previewDamage(0, atk), plain, 'no more damage');
  t.attack();
  t.eq([t.D.damage, t.D.conditions], [plain, []], 'the burn is out before the checkup');
  t.b.rules.cards.test.element = 'Shadow';
  t.foe.attack();
  const shadow = t.b.previewDamage(0, atk);
  t.D.conditions = ['afraid'];
  t.eq(t.b.previewDamage(0, atk), shadow + 20, 'Shadow on Afraid: 20 more');
});
check('reaction: the second batch, one for every other element', { attack: null }, (t) => {
  const atk = t.b.attacksOf(t.A)[0];
  // [element, condition, stays on after the hit]
  for (const [element, condition, stays] of [['Lightning', 'paralyzed', true], ['Wood', 'slowed', true], ['Earth', 'asleep', false], ['Wind', 'burned', true], ['Toxic', 'bleeding', true], ['Light', 'afflicted', false]]) {
    const u = t.again();
    u.b.rules.cards.test.element = element;
    const plain = u.b.previewDamage(0, atk);
    u.D.conditions = [condition];
    // Afflicted adds its own 10 on top of the reaction's 20.
    const extra = condition === 'afflicted' ? 30 : 20;
    u.eq(u.b.previewDamage(0, atk), plain + extra, `${element} on ${condition}: the preview counts it`);
    // A burn also does 20 at the checkup after the attack; its d6 shows 1, so it stays.
    const burn = condition === 'burned' ? 20 : 0;
    if (burn) u.dice(1);
    u.attack();
    u.eq([u.D.damage, u.D.conditions.includes(condition)], [plain + extra + burn, stays], `${element} on ${condition}: hit${stays ? '' : ', and it ends'}`);
  }
});
check('cureFoe: use up their burn for 50 more', { attack: "Remove Burned from your opponent's Active yokai. If you did, this attack does 50 more damage." }, (t) => {
  t.D.conditions = ['burned', 'poisoned'];
  t.attack();
  t.eq([t.D.conditions, t.D.damage], [['poisoned'], 90], 'used up, and the bonus (then 10 poison)');
  const u = t.again();
  u.attack();
  u.eq(u.D.damage, 30, 'no burn, no bonus');
});
check('spread: knocking out a Poisoned yokai poisons the new Active', { attack: "If this attack knocks out a Poisoned yokai, your opponent's new Active yokai is now Poisoned." }, (t) => {
  t.D.conditions = ['poisoned'];
  t.D.damage = t.b.maxHp(t.D) - 10;
  const next = t.opp.bench[0];
  t.attack();
  t.act({ t: 'promote', player: 1, to: next.uid });
  t.eq(next.conditions, ['poisoned'], 'the new Active is Poisoned');
});
check('doom: a die that counts down, then hits', { attack: "Put a Doom d4 on your opponent's Active yokai: it counts down at each checkup, and after 1, that yokai takes 60 damage." }, (t) => {
  t.diceOf('d4', 2);
  t.attack();
  t.eq([t.D.doom, t.D.damage], [{ left: 1, n: 60, die: 'd4' }, 30], 'rolled 2, down to 1 at the first checkup');
  t.end();
  t.eq([t.D.doom, t.D.damage], [undefined, 90], 'runs out at the next one');
});
check('contest: both roll, the higher one wins', { attack: 'Each player rolls a d6. If yours is higher, this attack does 40 more damage. If theirs is, this yokai is now Confused.' }, (t) => {
  t.diceOf('d6', 5, 2);
  t.attack();
  t.eq([t.D.damage, t.A.conditions], [70, []], 'won');
  t.foe.attack();
  t.diceOf('d6', 1, 6);
  const before = t.D.damage;
  t.attack();
  t.eq([t.D.damage - before, t.A.conditions], [30, ['confused']], 'lost');
});
check('resist: an ability rolls to shake off a condition', { ability: "When a condition would affect this yokai, roll a d6. On 4–6, it doesn't." }, (t) => {
  theirAttack(t, { k: 'condition', c: 'asleep' });
  t.end();
  t.dice(5);
  t.foe.attack();
  t.eq(t.A.conditions, [], 'shaken off');
  t.end();
  t.dice(2, 1);
  t.foe.attack();
  t.eq(t.A.conditions, ['asleep'], 'not this time');
});
check('resist: Gear does it too', { gear: "When a condition would affect the yokai this is on, roll a d6. On 4–6, it doesn't." }, (t) => {
  t.play(t.A.uid);
  theirAttack(t, { k: 'condition', c: 'poisoned' });
  t.end();
  t.dice(6);
  t.foe.attack();
  t.eq(t.A.conditions, [], 'shaken off');
});
check('pick a die: the big one is a long shot for more', { attack: 'Choose a d4, d6 or d20 and roll it. If it lands on its highest number, this attack does 10 times that number more damage.' }, (t) => {
  t.attack();
  t.eq([t.b.state.choose.player, t.b.state.choose.options], [0, ['d4', 'd6', 'd20']], 'the question');
  t.diceOf('d20', 20);
  t.pick(2);
  t.eq(t.D.damage, 230, '30 + 200');
});
check('contest on an Item: draw if you win; the NPC plays it', { item: 'Each player rolls a d6. If yours is higher, draw 2 cards.' }, (t) => {
  const n = t.me.hand.length;
  t.diceOf('d6', 6, 1);
  t.play();
  t.eq(t.me.hand.length, n - 1 + 2, 'played, drew 2');
  const u = t.again();
  u.npc();
  u.eq(u.me.hand.includes('test'), false, 'the NPC played it');
});
check('doom on a Supply; the NPC plays it once', { supply: "Put a Doom d6 on your opponent's Active yokai: it counts down at each checkup, and after 1, that yokai takes 40 damage." }, (t) => {
  t.diceOf('d6', 3);
  t.play();
  t.eq(t.D.doom, { left: 3, n: 40, die: 'd6' }, 'the die');
  const u = t.again();
  u.npc();
  u.eq([u.me.hand.includes('test'), !!u.D.doom], [false, true], 'the NPC played it');
});
check('immune for everyone with ki', { ability: "Each of your yokai that has any Water ki attached recovers from all conditions and can't be affected by any conditions." }, (t) => {
  t.swap();
  const W = t.me.active;
  W.conditions = ['burned'];
  t.me.ki = 'Water';
  t.act({ t: 'attachKi', target: W.uid });
  t.eq(W.conditions, [], 'cured by the ki');
  theirAttack(t, { k: 'condition', c: 'poisoned' });
  t.end();
  t.foe.attack();
  t.eq(W.conditions, [], 'and safe');
});
check('poisonUp', { ability: `${Foe} takes +10 damage from being Poisoned.` }, (t) => {
  t.D.conditions = ['poisoned'];
  t.A.conditions = ['poisoned'];
  t.end();
  t.eq([t.D.damage, t.A.damage], [20, 10], 'theirs only');
});
check('ki makes it fall asleep; the NPC knows', { ability: 'In the Active spot, when you attach ki from your Ki Well to this yokai, it is now Asleep.' }, (t) => {
  t.me.ki = 'Fire';
  t.npc();
  t.eq([t.A.ki.length, t.A.conditions], [3, []], 'the NPC puts it elsewhere');
  const u = t.again();
  u.me.ki = 'Fire';
  u.act({ t: 'attachKi', target: u.A.uid });
  u.eq(u.A.conditions, ['asleep'], 'asleep');
});
check('damaged: a condition back', { ability: 'In the Active spot, when an attack damages this yokai, the attacker is now Confused.' }, (t) => {
  t.end();
  t.foe.attack();
  t.eq(t.D.conditions, ['confused'], 'the attacker');
});
check('damage at the end of each turn while it sleeps', { ability: `At the end of each turn, if ${FOE} is Asleep, do 20 damage to that yokai.` }, (t) => {
  t.D.conditions = ['asleep'];
  t.dice(1);
  t.end();
  t.eq(t.D.damage, 20, 'my turn');
  t.end();
  t.eq(t.D.damage, 40, 'their turn');
});
check('cureRandom', { ability: "Once during your turn, you may cure 1 of your Active yokai's conditions at random." }, (t) => {
  t.fails(() => t.use(), 'with none');
  t.A.conditions = ['poisoned', 'confused'];
  t.npc();
  t.eq(t.A.conditions.length, 1, 'one left');
});
check('a Clear card that gives conditions when slid on', { clear: null, more: { ability: { name: 'Test Ability', text: "When you slide this Clear card on, you may make your opponent's Active yokai Poisoned and Burned." } } }, (t) => {
  t.act({ t: 'playClear', hand: 0, target: t.A.uid });
  t.eq(t.D.conditions, ['poisoned', 'burned'], 'conditions');
});
check('a Clear card that protects when slid on', { clear: null, more: { ability: { name: 'Test Ability', text: "When you slide this Clear card on, you may prevent all damage from—and effects of—attacks done to this yokai until the end of your opponent's next turn." } } }, (t) => {
  t.act({ t: 'playClear', hand: 0, target: t.A.uid });
  t.end();
  t.foe.attack();
  t.eq(t.A.damage, 0, 'protected');
  t.end();
  t.foe.attack();
  t.eq(t.A.damage, 30, 'not the turn after');
});
check('protected after a knock-out', { ability: "When this yokai's attack knocks out an enemy yokai, prevent all damage from—and effects of—attacks done to this yokai during your opponent's next turn." }, (t) => {
  t.D.damage = 90;
  t.attack();
  t.npc();
  t.b.state.players[1].active.ki = ['Wood'];
  t.foe.attack();
  t.eq(t.A.damage, 0, 'protected');
});
check('heal that cures', { supply: 'Heal 30 damage from 1 of your yokai, and it recovers from being Asleep and Poisoned.' }, (t) => {
  t.fails(() => t.play(t.A.uid), 'nothing to heal');
  t.A.conditions = ['poisoned', 'burned'];
  t.npc();
  t.eq(t.A.conditions, ['burned'], 'cured, at full HP');
});
check('a Supply: a condition, and a roll for your own', { supply: `${Foe} is now Confused. Roll a d6. On 1–3, your Active yokai is now also Confused.` }, (t) => {
  t.dice(2);
  t.play();
  t.eq([t.D.conditions, t.A.conditions], [['confused'], ['confused']], 'on a 2');
  const u = t.again();
  u.dice(5);
  u.play();
  u.eq([u.D.conditions, u.A.conditions], [['confused'], []], 'on a 5');
});

// ------------------------------------------------------------------ effects that last a while

check('lasting, power: one attack does more next turn, once', { attack: "During your next turn, this yokai's Test Attack attack does +20 damage." }, (t) => {
  t.D.card = 'ancient';
  t.b.rules.cards.ancient.hp = 300;
  t.attack();
  t.end();
  t.attack();
  t.eq(t.D.damage, 80, '30, then 50');
  const u = t.again();
  u.b.rules.cards.other.hp = 300;
  u.attack();
  u.end();
  u.act({ t: 'attack', index: 0 });
  u.eq(u.b.lastingText(u.A).length, 1, 'renewed by the second one');
  const v = t.again();
  v.attack();
  v.end();
  v.me.ki = null;
  v.act({ t: 'retreat', to: v.me.bench[0].uid });
  v.eq(v.A.lasting ?? null, null, 'gone on the Bench');
});
check('lasting: adds up until it leaves the Active spot', { attack: 'Until this yokai leaves the Active spot, its Test Attack attack does +10 damage, and this adds up.' }, (t) => {
  t.b.rules.cards.other.hp = 300;
  for (let i = 0; i < 3; i++) {
    t.attack();
    t.end();
  }
  t.eq(t.D.damage, 30 + 40 + 50, 'three attacks');
});
check('noAttack: can’t attack, can’t use one attack', { attack: "During your next turn, this yokai can't attack." }, (t) => {
  t.attack();
  t.end();
  t.eq(t.b.attackProblem(0), "It can't attack this turn.", 'next turn');
  t.end();
  t.end();
  t.eq(t.b.attackProblem(0), null, 'the one after');
  const u = t.again();
  u.effects.attacks.push({ ...u.effects.attacks[0], id: 'Other', name: 'Other', effects: [] });
  u.effects.attacks[0].effects[0].then[0].attack = 'Test Attack';
  u.attack();
  u.end();
  u.eq([!!u.b.attackProblem(0), u.b.attackProblem(1)], [true, null], 'only that one');
});
check('hits back next turn', { attack: "During your opponent's next turn, if this yokai is damaged by an attack, do 40 damage to the attacker." }, (t) => {
  t.attack();
  t.foe.attack();
  t.eq(t.D.damage, 70, '30 and 40');
  t.end();
  t.foe.attack();
  t.eq(t.D.damage, 70, 'only that turn');
});
check('takes more damage next turn', { attack: "During your opponent's next turn, this yokai takes +30 damage from attacks." }, (t) => {
  t.attack();
  t.foe.attack();
  t.eq(t.A.damage, 60, 'damage');
});
check('noWeakness', { attack: "During your opponent's next turn, this yokai takes -20 damage from attacks and has no weakness.", more: { weakness: 'Wood' } }, (t) => {
  t.attack();
  t.foe.attack();
  t.eq(t.A.damage, 10, 'no +20, and 20 less');
  t.end();
  t.foe.attack();
  t.eq(t.A.damage, 60, 'weak again');
});
check('armor only from Great Yokai', { attack: "During your opponent's next turn, this yokai takes -20 damage from attacks from your opponent's Great Yokai." }, (t) => {
  t.attack();
  t.foe.attack();
  t.eq(t.A.damage, 30, 'a plain one');
  const u = t.again();
  u.D.card = 'great';
  u.attack();
  u.foe.attack();
  u.eq(u.A.damage, 10, 'a Great one');
});
check('noDamage: effects still land', { attack: "Roll a d6. On 4–6, during your opponent's next turn, prevent all damage done to this yokai by attacks." }, (t) => {
  theirAttack(t, { k: 'condition', c: 'confused' });
  t.dice(4);
  t.attack();
  t.foe.attack();
  t.eq([t.A.damage, t.A.conditions], [0, ['confused']], 'damage and conditions');
});
check('noDamage: only small hits, or only from yokai with no Clear cards', { attack: "During your opponent's next turn, prevent all damage done to this yokai by attacks if that damage is 40 or less." }, (t) => {
  t.attack();
  t.foe.attack();
  t.eq(t.A.damage, 0, '30');
  const u = t.again();
  u.attack();
  u.opp.boostAll = 20;
  u.foe.attack();
  u.eq(u.A.damage, 50, '50');
  for (const [clears, want] of [[[], 0], [['clear1'], 30]]) {
    const v = t.again();
    v.effects.attacks[0].effects[0].then = [{ k: 'noDamage', from: { clears: [0, 0] } }];
    v.D.clears = clears;
    v.attack();
    v.foe.attack();
    v.eq(v.A.damage, want, `${clears.length} Clear cards`);
  }
});
check('foeRetreats: the new Active is hit', { attack: "During your opponent's next turn, if this yokai is in the Active spot when their Active yokai retreats, do 40 damage to their new Active yokai." }, (t) => {
  t.attack();
  const to = t.opp.bench[0];
  t.act({ t: 'retreat', to: to.uid });
  t.eq([to.damage, t.D.damage], [40, 30], 'damage');
});
check('attackCost, retreatCost on the defending yokai', { attack: "During your opponent's next turn, attacks used by the defending yokai cost 1 more ki, and its retreat cost is 1 more." }, (t) => {
  t.D.ki = [];
  t.attack();
  t.eq([t.b.retreatCost(), t.b.attackProblem(0)], [2, 'Not enough ki.'], 'their turn');
  t.end();
  t.end();
  t.eq([t.b.retreatCost(), t.b.attackProblem(0)], [1, null], 'the turn after');
});
check('falter: next turn only, and until it leaves', { attack: "During your opponent's next turn, the defending yokai's attacks fail on a d6 roll of 1–3." }, (t) => {
  t.attack();
  t.dice(3);
  t.foe.attack();
  t.eq([t.A.damage, t.b.state.turn], [0, 7], 'a 3: nothing, and the turn passes');
  t.end();
  t.foe.attack();
  t.eq(t.A.damage, 30, 'over');
  const u = t.again();
  u.attack();
  u.dice(4);
  u.foe.attack();
  u.eq(u.A.damage, 30, 'a 4');
});
check('falter until it leaves the Active spot', { attack: 'Until the defending yokai leaves the Active spot, its attacks fail on a d6 roll of 1–3.' }, (t) => {
  t.attack();
  t.end();
  t.attack();
  const before = t.b.state.log.length;
  t.dice(1);
  t.foe.attack();
  t.eq([t.A.damage, t.b.state.log.slice(before).filter((l) => l.rolls).length], [0, 1], 'two turns later, twice given: one roll');
  t.end();
  t.act({ t: 'retreat', to: t.opp.bench[0].uid });
  t.eq(t.b.lastingText(t.D), [], 'gone on the Bench');
});
check('noAbility', { attack: 'Until the defending yokai leaves the Active spot, it has no ability.' }, (t) => {
  t.b.rules.cards.other.ability = { name: 'Hide', text: '', effects: [{ k: 'armor', n: 20 }], passive: true };
  t.attack();
  t.eq([t.D.damage, t.b.abilityOf(t.D) ?? null], [10, null], 'lost after the hit');
  t.end();
  t.attack();
  t.eq(t.D.damage, 40, 'no armor now');
  t.act({ t: 'retreat', to: t.opp.bench[0].uid });
  t.eq(t.b.abilityOf(t.D).name, 'Hide', 'back on the Bench');
});
check('sealAttack', { attack: "During your opponent's next turn, the defending yokai can't use 1 of its attacks, chosen at random." }, (t) => {
  const [a] = t.b.rules.cards.other.attacks;
  t.b.rules.cards.other.attacks = [a, { ...a, id: 'Second', name: 'Second' }];
  t.attack();
  t.eq([0, 1].filter((i) => t.b.attackProblem(i)).length, 1, 'one of the two');
});
check('ki sends the defending yokai to sleep next turn', { attack: "During your opponent's next turn, if they attach ki from their Ki Well to the defending yokai, it is now Asleep." }, (t) => {
  t.attack();
  t.act({ t: 'attachKi', target: t.D.uid });
  t.eq(t.D.conditions, ['asleep'], 'asleep');
});
check('damage at the end of their next turn', { attack: "At the end of your opponent's next turn, do 70 damage to the defending yokai." }, (t) => {
  t.attack();
  t.eq(t.D.damage, 30, 'not yet');
  t.end();
  t.eq([t.me.points, t.opp.active], [1, null], 'knocked out, and the point is mine');
  const u = t.again();
  u.attack();
  u.act({ t: 'retreat', to: u.opp.bench[0].uid });
  u.end();
  u.eq([u.D.damage, u.opp.active.damage], [30, 0], 'retreating avoids it');
});
check('markSpot: whoever is there', { attack: "Choose 1 of your opponent's yokai: at the end of your opponent's next turn, do 70 damage to the yokai in that spot." }, (t) => {
  t.attack();
  t.pick(t.D.uid);
  const to = t.opp.bench[0];
  t.act({ t: 'retreat', to: to.uid });
  t.eq([t.b.lastingText(to).length, t.b.lastingText(t.D).length], [1, 0], 'the mark stays on the spot');
  t.end();
  t.eq([to.damage, t.D.damage], [70, 30], 'the new Active');
  const u = t.again();
  u.attack();
  const b = u.opp.bench[0];
  u.pick(b.uid);
  u.act({ t: 'retreat', to: b.uid });
  u.end();
  u.eq([b.damage, u.D.damage, u.opp.marks], [0, 100, []], 'a Bench spot: whoever took its place');
});
check('markSpot, faint: knocked out', { attack: "Choose 1 of your opponent's yokai: at the end of your opponent's next turn, knock out the yokai in that spot." }, (t) => {
  t.opp.bench[1].card = 'great';
  t.attack();
  t.npc();
  t.end();
  t.eq([t.me.points, t.opp.bench.length], [2, 1], 'the NPC marked the Great one');
});
check('noKi: the Active spot, whoever is there', { attack: "During your opponent's next turn, they can't attach ki from their Ki Well to their Active yokai." }, (t) => {
  t.attack();
  t.fails(() => t.act({ t: 'attachKi', target: t.D.uid }), 'attaching to the Active');
  const to = t.opp.bench[0];
  t.act({ t: 'retreat', to: to.uid });
  t.fails(() => t.act({ t: 'attachKi', target: to.uid }), 'attaching to the new Active');
  t.act({ t: 'attachKi', target: t.D.uid });
  t.eq(t.opp.ki, null, 'on the Bench');
});
check('lasting for a whole side: my next turn', { attack: 'During your next turn, attacks used by your Fire yokai do +20 damage to your opponent\'s Active yokai.' }, (t) => {
  t.attack();
  t.end();
  t.act({ t: 'retreat', to: t.me.bench[0].uid });
  t.attack();
  t.eq(t.D.damage, 80, 'another Fire yokai: 30 and 50');
});
check('the defending yokai takes more on my next turn', { attack: 'During your next turn, the defending yokai takes +20 damage from attacks.' }, (t) => {
  t.attack();
  t.end();
  t.attack();
  t.eq(t.D.damage, 80, '30 and 50');
});
check('a lasting effect on a shielded yokai', { attack: "During your opponent's next turn, attacks used by the defending yokai cost 1 more ki." }, (t) => {
  t.D.protectedUntil = 5;
  t.attack();
  t.eq(t.b.lastingText(t.D), [], 'protected');
});
check('a Supply for a whole side: less damage next turn', { supply: "During your opponent's next turn, all of your Ember and Ripple take -20 damage from attacks." }, (t) => {
  t.npc();
  t.eq(t.me.lasting.length, 1, 'the NPC plays it');
  t.end();
  t.foe.attack();
  t.eq(t.A.damage, 10, 'Ember');
  t.end();
  t.foe.attack();
  t.eq([t.A.damage, t.me.lasting], [40, []], 'over');
});
check('an Item that makes retreating cost more', { item: "Until the end of your opponent's next turn, the retreat cost of your opponent's Active yokai is 2 more." }, (t) => {
  t.play();
  t.end();
  t.eq(t.b.retreatCost(), 3, 'their turn');
});

// ------------------------------------------------------------------ attacks (step 5)

check('"next turn" effects end when the yokai goes to the Bench', { attack: "During your opponent's next turn, the defending yokai can't attack." }, (t) => {
  t.attack();
  Object.assign(t.D, { weaken: { n: 20, until: 9 }, reduce: { n: 20, until: 9 }, protectedUntil: 9 });
  t.act({ t: 'retreat', to: t.opp.bench[0].uid });
  t.eq([t.D.cantAttackUntil, t.D.weaken, t.D.reduce, t.D.protectedUntil], [0, null, null, 0], 'on the Bench');
});
check('if: the attacker’s Gear, ki, HP, and what happened this turn', { attack: 'If this yokai has a Gear attached, this attack does 20 more damage. If this yokai has any Water ki attached, this attack does 1 more damage. If this yokai\'s remaining HP is 60 or less, this attack does 2 more damage. If this yokai got a Clear card this turn, this attack does 4 more damage. If this yokai moved from your Bench to the Active spot this turn, this attack does 8 more damage. If this yokai has 2 or more different types of ki attached, this attack does 10 more damage.', damage: '10' }, (t) => {
  t.A.ki = ['Fire'];
  t.attack();
  t.eq(t.D.damage, 10, 'none of them');
  const u = t.again();
  u.A.gear = ['hp'];
  u.A.clears = ['clear1'];
  u.A.damage = u.b.hpLeft(u.A) - 50;
  u.A.clearedTurn = 5;
  u.swap();
  u.me.active.ki = ['Fire'];
  u.act({ t: 'retreat', to: u.A.uid });
  u.attack();
  u.eq(u.D.damage, 55, 'all of them');
});
check('if: their Active', { attack: `If ${FOE} has no Clear cards, this attack does 1 more damage. If ${FOE} is a Great Yokai, this attack does 2 more damage. If ${FOE} is a Wood or Ice yokai, this attack does 4 more damage. If ${FOE} has a Gear attached, this attack does 8 more damage. If ${FOE} has more remaining HP than this yokai, this attack does 20 more damage. If ${FOE} is Moss, this attack does 40 more damage.`, damage: '10' }, (t) => {
  t.attack();
  t.eq(t.D.damage, 55, 'plain Moss');
  const u = t.again();
  u.D.clears = ['clear1'];
  u.D.gear = ['hp'];
  u.A.damage = 50;
  u.attack();
  u.eq(u.D.damage, 82, 'with Gear, a Clear card and more HP');
});
check('if: ki on both, compared', { attack: `If this yokai has more ki attached than ${FOE}, this attack does 1 more damage. If this yokai and ${FOE} have the same amount of ki attached, this attack does 2 more damage. If this yokai and ${FOE} have 2 or more of the same type of ki attached, this attack does 4 more damage. If the amount of ki attached to both Active yokai is 6 or more, this attack does 8 more damage.`, damage: '10' }, (t) => {
  t.attack();
  t.eq(t.D.damage, 20, '3 and 3');
  const u = t.again();
  u.D.ki = ['Fire', 'Fire'];
  u.attack();
  u.eq(u.D.damage, 15, '3 and 2, two of them Fire on both');
});
check('if: hands, points, yokai in play and the discard pile', { attack: "If you have exactly 1, 3, or 5 cards in your hand, this attack does 1 more damage. If you have the same number of cards in your hand as your opponent, this attack does 2 more damage. If you haven't gotten any points, this attack does 4 more damage. If your opponent has gotten exactly 1 point, this attack does 8 more damage. If you have fewer yokai in play than your opponent, this attack does 10 more damage. If Tea is in your discard pile, this attack does 20 more damage. If Cinder is on your Bench, this attack does 30 more damage.", damage: '10' }, (t) => {
  t.me.hand = ['item', 'item'];
  t.me.points = 1;
  t.me.bench[0].card = 'water';
  t.attack();
  t.eq(t.D.damage, 10, 'none');
  const u = t.again();
  u.me.hand = ['item', 'item', 'item'];
  u.opp.hand = ['item', 'item', 'item'];
  u.opp.points = 1;
  u.me.bench.pop();
  u.me.discard = ['item'];
  u.attack();
  u.eq(u.D.damage, 85, 'all');
});
check('if: knocked out last turn, by an attack', { attack: "If any of your Water yokai were knocked out by damage from an attack during your opponent's last turn, this attack does 40 more damage.", damage: '10' }, (t) => {
  const back = t.me.bench[0];
  back.card = 'test';
  back.ki = ['Fire', 'Fire', 'Fire'];
  t.end();
  t.A.card = 'water';
  t.A.damage = 90;
  t.foe.attack();
  t.act({ t: 'promote', player: 0, to: back.uid });
  t.attack();
  t.eq(t.D.damage, 50, 'a Water one');
  t.end();
  t.attack();
  t.eq(t.D.damage, 60, 'the turn after');
});
check('if: hit last turn; its first attack', { attack: "If this yokai was damaged by an attack during your opponent's last turn while it was in the Active spot, this attack does 10 more damage. If this is the first time this yokai has used an attack after coming into play, this attack does 20 more damage.", damage: '10' }, (t) => {
  t.attack();
  t.eq(t.D.damage, 30, 'the first');
  t.foe.attack();
  t.attack();
  t.eq(t.D.damage, 50, 'the second, after a hit');
});
check('if: a Supply this turn; an attack used last turn and this battle', { attack: 'If you played a Supply card from your hand during this turn, this attack does 10 more damage. If 1 of your yokai used Test Attack during your last turn, this attack does 20 more damage.', damage: '10' }, (t) => {
  t.me.hand = ['supply'];
  t.act({ t: 'playTrainer', hand: 0 });
  t.attack();
  t.eq(t.D.damage, 20, 'a Supply');
  t.end();
  t.attack();
  t.eq(t.D.damage, 50, 'used last turn');
  t.end();
  t.end();
  t.end();
  t.attack();
  t.eq(t.D.damage, 60, 'after a turn without it');
});
check('for each: points, the discard pile, kinds of ki, retreat cost', { attack: "This attack does 1 more damage for each point your opponent has gotten. This attack does 10 more damage for each type of ki attached to this yokai. This attack does 20 more damage for each ki in your opponent's Active yokai's retreat cost.", damage: '10' }, (t) => {
  t.opp.points = 2;
  t.attack();
  t.eq(t.D.damage, 10 + 2 + 20 + 20 * t.b.rules.cards.other.retreat, 'damage');
});
check('damage equal to the damage on it', { attack: "This attack does damage to your opponent's Active yokai equal to the damage this yokai has on it.", damage: null }, (t) => {
  t.A.damage = 40;
  t.attack();
  t.eq(t.D.damage, 40, 'damage');
  const u = t.again();
  u.attack();
  u.eq(u.D.damage, 0, 'unhurt');
});
check('needs: only with both on the Bench', { attack: 'You can use this attack only if you have Cinder and Ripple on your Bench. Discard all ki from this yokai.' }, (t) => {
  t.me.bench[1].card = 'fire2';
  t.fails(() => t.attack(), 'without Ripple');
  t.me.bench[1].card = 'water';
  t.attack();
  t.eq([t.D.damage, t.A.ki.length], [30, 0], 'with both');
});
check('altCost: cheaper when hurt', { attack: 'If this yokai has damage on it, this attack can be used for 1 Water ki.', cost: ['Fire', 'Fire', 'Fire'] }, (t) => {
  t.fails(() => t.attack(), 'unhurt');
  t.A.damage = 10;
  t.eq(t.b.attacksOf(t.A)[0].cost, ['Water'], 'its cost');
  t.attack();
  t.eq(t.D.damage, 30, 'hurt');
});
check('first: discard Gear from the hand, then count it', { attack: 'Discard up to 2 Gear from your hand. This attack does 50 damage for each card you discarded in this way.', damage: null }, (t) => {
  t.b.rules.cards.other.hp = 300;
  t.me.hand = ['hp', 'item', 'hp'];
  t.attack();
  t.eq([t.b.state.choose.cards, t.b.state.choose.min, t.D.damage], [['hp', 'hp'], 0, 0], 'asks before the damage');
  t.pick(0, 1);
  t.eq([t.D.damage, t.me.hand, t.b.state.current], [100, ['item'], 1], 'both');
  const u = t.again();
  u.me.hand = ['hp', 'hp'];
  u.attack();
  u.pick();
  u.eq([u.D.damage, u.b.state.current], [0, 1], 'none');
});
check('first, discardYokai: a Benched yokai for more damage, no points', { attack: 'You may discard 1 of your Benched Fire yokai with no Clear cards. If you do, this attack does 40 more damage.' }, (t) => {
  const gone = t.me.bench[0];
  t.attack();
  t.eq(t.b.state.choose.uids, [gone.uid], 'only the Fire one');
  t.pick(gone.uid);
  t.eq([t.D.damage, t.me.bench.length, t.me.discard, t.opp.points], [70, 1, ['fire2'], 0], 'discarded');
  const u = t.again();
  u.attack();
  u.pick();
  u.eq([u.D.damage, u.me.bench.length], [30, 2], 'kept');
});
check('first, mill: the top card of the deck decides', { attack: 'Discard the top card of your deck. If that card is a Fire yokai, this attack does 60 more damage.' }, (t) => {
  t.me.deck.push('fire');
  t.attack();
  t.eq([t.D.damage, t.me.discard], [90, ['fire']], 'a Fire yokai');
  const u = t.again();
  u.attack();
  u.eq([u.D.damage, u.me.discard], [30, ['item']], 'an Item');
});
check('mill: both decks, and a short one', { attack: "Discard the top 5 cards of each player's deck." }, (t) => {
  t.me.deck = ['item', 'item'];
  t.attack();
  t.eq([t.me.discard.length, t.opp.discard.length, t.opp.deck.length], [2, 5, 2], 'cards (they drew one)');
});
check('first, reveal: the top of the deck, then shuffled back', { attack: 'Reveal the top 3 cards of your deck. This attack does 20 damage for each yokai with a retreat cost of 3 or more you find there. Shuffle the revealed cards back into your deck.', damage: null }, (t) => {
  t.me.deck.push('heavy', 'fire', 'heavy');
  t.attack();
  t.eq([t.D.damage, t.me.deck.length], [40, 11], 'damage, and the deck is whole');
});
check('discard from the hand, or nothing happens', { attack: "Discard 2 cards from your hand. If you can't discard 2 cards, this attack does nothing." }, (t) => {
  t.me.hand = ['item'];
  t.attack();
  t.eq(t.D.damage, 0, 'only 1 card');
  const u = t.again();
  u.me.hand = ['item', 'supply', 'fire'];
  u.attack();
  u.pick(0, 1);
  u.eq([u.D.damage, u.me.hand], [30, ['fire']], 'two of three');
});
check('pierce: weakness', { attack: "This attack's damage isn't affected by weakness." }, (t) => {
  t.D.card = 'weak';
  t.attack();
  t.eq(t.D.damage, 30, 'no bonus');
});
check('pierce: armor and less damage', { attack: "This attack's damage isn't affected by any effects on your opponent's Active yokai." }, (t) => {
  t.D.reduce = { n: 20, until: 5 };
  t.D.lasting = [{ effects: [{ k: 'armor', n: 10 }], from: 5, until: 5, card: 'other' }];
  t.attack();
  t.eq(t.D.damage, 30, 'all the damage');
});
check('extraKi: hits the Bench too', { attack: "If this yokai has at least 1 extra Fire ki attached, this attack also does 20 damage to 2 of your opponent's Benched yokai.", cost: ['Fire'] }, (t) => {
  t.attack();
  if (t.b.state.choose) t.pick(...t.opp.bench.map((x) => x.uid));
  t.eq([t.D.damage, ...t.opp.bench.map((x) => x.damage)], [30, 20, 20], 'both');
  const u = t.again();
  u.A.ki = ['Fire'];
  u.attack();
  u.eq(u.opp.bench.map((x) => x.damage), [0, 0], 'no extra');
});
check('strike: weakness on the Active only, and only hurt ones', { attack: "This attack does 40 damage to 1 of your opponent's yokai that have damage on them.", damage: null }, (t) => {
  const b = t.opp.bench[0];
  t.D.card = 'weak';
  t.D.damage = 10;
  Object.assign(b, { damage: 10, card: 'weak' });
  t.attack();
  t.eq(t.b.state.choose.uids, [t.D.uid, b.uid], 'the hurt ones');
  t.pick(b.uid);
  t.eq(b.damage, 50, 'no weakness on the Bench');
  const u = t.again();
  Object.assign(u.D, { damage: 10, card: 'weak' });
  u.opp.bench[0].damage = 10;
  u.attack();
  u.pick(u.D.uid);
  u.eq(u.D.damage, 70, 'the Active is weak to it');
  const v = t.again();
  v.D.damage = 10;
  v.opp.bench[0].damage = 60;
  v.attack();
  v.npc();
  v.eq([v.me.points, v.D.damage], [1, 10], 'the NPC takes the knock-out');
});
check('strike, per: for each ki on the one picked', { attack: "This attack does 20 damage to 1 of your opponent's yokai for each ki attached to that yokai.", damage: null }, (t) => {
  const b = t.opp.bench[1];
  b.ki = ['Wood', 'Wood'];
  t.attack();
  t.pick(b.uid);
  t.eq([b.damage, t.D.damage], [40, 0], 'damage');
});
check('repeat, strike: at random, never itself', { attack: "1 other yokai (either yours or your opponent's) is chosen at random 4 times: each time, do 10 damage to it.", damage: null }, (t) => {
  t.attack();
  const all = [...t.b.inPlay(0), ...t.b.inPlay(1)].reduce((n, x) => n + x.damage, 0);
  t.eq([all, t.A.damage], [40, 0], 'all of it, but not on itself');
});
check('strike sets off "when damaged"', { attack: "This attack does 20 damage to 1 of your opponent's yokai, chosen at random.", damage: null }, (t) => {
  t.opp.bench = [];
  t.D.lasting = [{ effects: [{ k: 'when', on: 'damaged', then: [{ k: 'hitFoe', n: 10 }] }], from: 5, until: 5, card: 'other' }];
  t.attack();
  t.eq([t.D.damage, t.A.damage], [20, 10], 'it hits back');
});
check('hitGroup: itself and both Benches', { attack: "This yokai also does 10 damage to itself and 20 damage to all Benched yokai (both yours and your opponent's)." }, (t) => {
  t.attack();
  t.eq([t.A, ...t.me.bench, ...t.opp.bench].map((x) => x.damage), [10, 20, 20, 20, 20], 'damage');
});
check('hitGroup: only the ones with ki', { attack: "This attack also does 20 damage to each of your opponent's Benched yokai that has any ki attached." }, (t) => {
  t.opp.bench[1].ki = ['Wood'];
  t.attack();
  t.eq(t.opp.bench.map((x) => x.damage), [0, 20], 'damage');
});
check('power for all: more on their Bench next turn', { attack: "This attack does 20 damage to each of your opponent's yokai. During your next turn, this yokai's Test Attack attack does +20 damage to each of your opponent's yokai.", damage: null }, (t) => {
  t.attack();
  t.end();
  t.attack();
  t.eq([t.D.damage, t.opp.bench[0].damage], [60, 60], '20 and 40');
});
check('eachRoll until a failure: an effect each time', { attack: "Roll a d6 until you get 1–3. For each 4–6, discard a random ki from your opponent's Active yokai." }, (t) => {
  t.dice(5, 5, 1);
  t.attack();
  t.eq([t.D.ki.length, t.D.damage], [1, 30], 'two ki gone');
});
check('eachRoll by the number of successes', { attack: 'Roll 3 d6. If 1 of them is 4–6, this attack does 10 more damage. If 2 of them are 4–6, this attack does 20 more damage. If all are 4–6, this attack does 60 more damage.' }, (t) => {
  for (const [faces, damage] of [[[1, 1, 1], 30], [[1, 5, 1], 40], [[4, 5, 1], 50], [[4, 5, 6], 90]]) {
    const u = t.again();
    u.dice(...faces);
    u.attack();
    u.eq(u.D.damage, damage, faces.join());
  }
});
check('eachRoll: nothing at all if both fail', { attack: "Roll 2 d6. For each 4–6, discard a random ki from your opponent's Active yokai. If both are 1–3, this attack does nothing." }, (t) => {
  t.dice(1, 2);
  t.attack();
  t.eq([t.D.damage, t.D.ki.length], [0, 3], 'both failed');
  const u = t.again();
  u.dice(4, 2);
  u.attack();
  u.eq([u.D.damage, u.D.ki.length], [30, 2], 'one');
});
check('more dice with a Gear', { attack: 'Roll 2 d6. This attack does 10 damage for each 4–6. If this yokai has Coat attached, roll 4 d6 instead.', damage: null }, (t) => {
  t.A.gear = ['hp'];
  t.dice(4, 4, 4, 4);
  t.attack();
  t.eq(t.D.damage, 40, 'four dice');
});
check('ifKnockedOut', { attack: "If your opponent's yokai is knocked out by damage from this attack, this yokai also does 50 damage to itself." }, (t) => {
  t.D.damage = 70;
  t.attack();
  t.eq([t.A.damage, t.me.points], [50, 1], 'a knock-out');
  const u = t.again();
  u.attack();
  u.eq(u.A.damage, 0, 'no knock-out');
});
check('knockOutFoe', { attack: "Discard all ki from this yokai. Your opponent's Active yokai is knocked out.", damage: null }, (t) => {
  t.attack();
  t.eq([t.me.points, t.opp.active, t.b.state.phase], [1, null, 'promote'], 'knocked out');
  const u = t.again();
  u.D.protectedUntil = 5;
  u.attack();
  u.eq(u.me.points, 0, 'protected');
});
check('setHp: half', { attack: "Halve your opponent's Active yokai's remaining HP, rounded down.", damage: null }, (t) => {
  t.D.damage = 30;
  t.attack();
  t.eq(t.b.hpLeft(t.D), 30, '70 → 30');
  const u = t.again();
  u.D.damage = 90;
  u.attack();
  u.eq(u.me.points, 1, '10 → 0');
});
check('setHp with a number: never up', { attack: "Roll a d6. On 4–6, your opponent's Active yokai's remaining HP is now 40.", damage: null }, (t) => {
  t.dice(4);
  t.attack();
  t.eq(t.b.hpLeft(t.D), 40, '100 → 40');
  const u = t.again();
  u.D.damage = 80;
  u.dice(4);
  u.attack();
  u.eq(u.b.hpLeft(u.D), 20, 'less already');
});
check('shuffleAway to the hand: no points', { attack: "Roll a d6. On 4–6, put your opponent's Active yokai into their hand.", damage: null }, (t) => {
  t.D.clears = ['clear1'];
  t.dice(4);
  t.attack();
  t.eq([[...t.opp.hand].sort(), t.me.points, t.b.state.phase], [['clear1', 'other'], 0, 'promote'], 'the hand');
});
check('shuffleAway to the discard pile: no points', { attack: "Roll a d6. On 4–6, discard your opponent's Active yokai.", damage: null }, (t) => {
  t.dice(4);
  t.attack();
  t.eq([t.opp.discard, t.me.points, t.b.state.phase], [['other'], 0, 'promote'], 'no points');
});
check('pullIn, then damage to the new Active', { attack: "Switch in 1 of your opponent's Benched yokai to the Active spot. If you do, this attack does 50 damage to the new Active yokai.", damage: null }, (t) => {
  const b = t.opp.bench[1];
  b.card = 'weak';
  t.attack();
  t.pick(b.uid);
  t.eq([t.opp.active.uid, b.damage, t.D.damage], [b.uid, 70, 0], 'the weak one takes it');
  const u = t.again();
  u.opp.bench = [];
  u.attack();
  u.eq([u.D.damage, u.b.state.current], [0, 1], 'nobody to switch in');
});
check('shuffleSelf: everything on it goes into the deck', { attack: 'You may shuffle this yokai and all attached cards into your deck.' }, (t) => {
  t.A.gear = ['hp'];
  t.A.clears = ['clear1'];
  t.attack();
  t.pick(0);
  t.eq([t.me.deck.length, t.me.active, t.opp.points, t.b.state.phase], [11, null, 0, 'promote'], 'shuffled in');
  const u = t.again();
  u.attack();
  u.npc();
  u.eq(u.me.active.uid, u.A.uid, 'the NPC keeps an unhurt one');
});
check('shuffleSelf with an empty Bench loses', { attack: 'Shuffle this yokai into your deck.' }, (t) => {
  t.me.bench = [];
  t.attack();
  t.eq([t.b.state.phase, t.b.state.winner], ['over', 1], 'nothing left in play');
});
check('wellKi: one picked yokai, two ki', { attack: 'Take 2 Earth ki from your Ki Well and attach them to 1 of your Benched yokai.' }, (t) => {
  t.attack();
  t.pick(t.me.bench[1].uid);
  t.eq(t.me.bench.map((x) => x.ki), [[], ['Earth', 'Earth']], 'ki');
});
check('wellKi: any way you like', { attack: 'Take a Fire, Water and Ice ki from your Ki Well and attach them to your Benched yokai in any way you like.' }, (t) => {
  const [a, b] = t.me.bench.map((x) => x.uid);
  t.attack();
  t.eq(t.b.state.choose.ki, 'Fire', 'says which');
  t.pick(a);
  t.pick(b);
  t.pick(a);
  t.eq(t.me.bench.map((x) => x.ki), [['Fire', 'Ice'], ['Water']], 'ki');
});
check('wellKi to each of 2', { attack: 'Choose 2 of your Benched yokai: take a Water ki from your Ki Well and attach it to each of them.' }, (t) => {
  t.attack();
  if (t.b.state.choose) t.pick(...t.me.bench.map((x) => x.uid));
  t.eq(t.me.bench.map((x) => x.ki), [['Water'], ['Water']], 'both');
});
check('discardKi: at random, from everyone', { attack: "Discard a random ki from among the ki attached to all yokai (both yours and your opponent's)." }, (t) => {
  t.attack();
  t.eq([t.A.ki.length + t.D.ki.length, t.me.kiPile.length + t.opp.kiPile.length], [5, 1], 'ki');
});
check('discardKi: one element of theirs', { attack: "Discard a Fire ki from your opponent's Active yokai." }, (t) => {
  t.D.ki = ['Wood', 'Fire', 'Wood'];
  t.attack();
  t.eq(t.D.ki, ['Wood', 'Wood'], 'ki');
});
check('giveKi: some of it', { attack: 'Move 2 Fire ki from this yokai to 1 of your Benched yokai.' }, (t) => {
  t.attack();
  t.pick(t.me.bench[0].uid);
  t.eq([t.A.ki, t.me.bench[0].ki], [['Water'], ['Fire', 'Fire']], 'two Fire');
});
check('repeat, giveKi: each ki where you like', { attack: 'Move all ki from this yokai to your Benched yokai in any way you like.' }, (t) => {
  const b = t.me.bench[1];
  t.attack();
  t.eq(typeof t.b.state.choose.ki, 'string', 'says which is next');
  t.pick(b.uid);
  t.pick(t.me.bench[0].uid);
  t.pick(b.uid);
  t.eq([t.A.ki.length, ...t.me.bench.map((x) => x.ki.length)], [0, 1, 2], 'ki');
});
check('shiftKi: until you stop', { attack: 'You may move any amount of ki from your yokai in play to your other yokai in any way you like.' }, (t) => {
  const [a, b] = t.me.bench.map((x) => x.uid);
  t.attack();
  t.pick(t.A.uid);
  t.eq(t.b.state.choose.options, ['Fire', 'Water'], 'which ki');
  t.pick(1);
  t.eq([t.b.state.choose.uids, t.b.state.choose.ki], [[a, b], 'Water'], 'not back to the same one');
  t.pick(a);
  t.pick();
  t.eq([t.A.ki, ...t.me.bench.map((x) => x.ki), t.b.state.current], [['Fire', 'Fire'], ['Water'], [], 1], 'ki');
  const u = t.again();
  u.attack();
  u.npc();
  u.eq(u.b.state.current, 1, 'the NPC stops at once');
});
check('changeKi: one on their Active', { attack: "Change the type of a random ki attached to your opponent's Active yokai to 1 of the following at random: Fire or Water." }, (t) => {
  t.attack();
  t.eq([t.D.ki.filter((k) => k === 'Wood').length, t.D.ki.length], [2, 3], 'ki');
});
check('changeKi: their next one', { attack: 'Change the type of the next ki that will be generated for your opponent to 1 of the following at random: Ice or Water.' }, (t) => {
  t.attack();
  t.eq(['Ice', 'Water'].includes(t.opp.ki), true, 'ki');
});
check('swapKi: this turn\'s ki and the next change places', { item: 'Switch the ki in your Ki Well with your next ki.' }, (t) => {
  Object.assign(t.me, { ki: null, nextKi: 'Water' });
  t.fails(() => t.play(), 'with no ki');
  t.me.ki = 'Water';
  t.fails(() => t.play(), 'with two the same');
  t.me.ki = 'Fire';
  t.play();
  t.eq([t.me.ki, t.me.nextKi], ['Water', 'Fire'], 'ki');
});
check('pickNextKi: a type of the deck, picked', { item: 'Choose a type of ki in your deck. Your next ki will be that type.' }, (t) => {
  Object.assign(t.me, { kiTypes: ['Fire'], nextKi: 'Fire' });
  t.fails(() => t.play(), 'with one type');
  t.me.kiTypes = ['Fire', 'Water', 'Wood'];
  t.play();
  t.eq(t.b.state.choose.options, ['Water', 'Wood'], 'the other types');
  t.pick(1);
  t.eq(t.me.nextKi, 'Wood', 'next ki');
  const u = t.again();
  Object.assign(u.me, { kiTypes: ['Fire', 'Water'], nextKi: 'Fire' });
  u.play();
  u.eq([u.b.state.choose, u.me.nextKi], [null, 'Water'], 'only one other: nothing to ask');
});
check('elementDie: this turn\'s ki becomes what it lands on', { item: 'Roll the Element Die. The ki in your Ki Well becomes the element it lands on.' }, (t) => {
  t.me.ki = null;
  t.fails(() => t.play(), 'with no ki');
  t.me.ki = 'Fire';
  const all = t.b.rules.elements;
  t.diceOf(`d${all.length}`, all.indexOf('Ice') + 1);
  t.play();
  t.eq(t.me.ki, 'Ice', 'ki');
  const roll = t.b.state.log.findLast((l) => l.rolls).rolls[0];
  t.eq([roll.faces, roll.elements, roll.ok], [[all.indexOf('Ice') + 1], all, undefined], 'the roll the screen shows');
});
check('cycleKi on an Item: the next ki takes its place', { item: 'Discard the ki in your Ki Well. Your next ki is produced.' }, (t) => {
  Object.assign(t.me, { ki: null, nextKi: 'Water', kiTypes: ['Wood'] });
  t.fails(() => t.play(), 'with no ki');
  t.me.ki = 'Fire';
  t.play();
  t.eq([t.me.ki, t.me.nextKi], ['Water', 'Wood'], 'ki');
});
check('attachNextKi: onto the Bench, a new one comes, the turn ends', { supply: "Attach your next ki to 1 of your Benched yokai, and a new next ki is produced. Your turn ends. You can't use this during your first turn." }, (t) => {
  Object.assign(t.me, { nextKi: 'Water', kiTypes: ['Wood'] });
  const [one, two] = t.me.bench;
  const n = two.ki.length;
  t.play();
  t.eq(t.b.state.choose.uids, [one.uid, two.uid], 'only the Bench');
  t.eq(t.b.state.choose.ki, 'Water', 'the ki the screen names');
  t.pick(two.uid);
  t.eq([two.ki.length, two.ki.at(-1), t.me.nextKi, t.b.state.current], [n + 1, 'Water', 'Wood', 1], 'attached, a new next ki, their turn');
  const u = t.again();
  u.b.state.turn = u.b.state.first === u.b.state.current ? 1 : 2;
  u.fails(() => u.play(), 'on my first turn');
});
for (const [name, item, helps, not] of [
  ['swapKi', 'Switch the ki in your Ki Well with your next ki.', { ki: 'Fire', nextKi: 'Water' }, { ki: 'Water', nextKi: 'Fire' }],
  ['pickNextKi', 'Choose a type of ki in your deck. Your next ki will be that type.', { ki: null, nextKi: 'Fire' }, { ki: null, nextKi: 'Water' }],
  ['elementDie', 'Roll the Element Die. The ki in your Ki Well becomes the element it lands on.', { ki: 'Fire', nextKi: 'Fire' }, { ki: 'Water', nextKi: 'Fire' }],
  ['cycleKi', 'Discard the ki in your Ki Well. Your next ki is produced.', { ki: 'Fire', nextKi: 'Water' }, { ki: 'Water', nextKi: 'Water' }],
]) check(`${name}: the NPC plays it only for a ki it needs`, { item }, (t) => {
  // Only the Active needs ki, and only Water.
  const set = (x, ki) => {
    Object.assign(x.me, { hand: ['test'], bench: [], kiTypes: ['Fire', 'Wood', 'Water'], ...ki });
    Object.assign(x.A, { clears: ['costly'], ki: [] });
    x.npc();
  };
  set(t, helps);
  t.eq(t.me.hand, [], 'played');
  if (name === 'pickNextKi') {
    t.npc();
    t.eq(t.me.nextKi, 'Water', 'its pick');
  }
  const u = t.again();
  set(u, not);
  u.eq(u.me.hand, ['test'], 'kept');
});
check('attachNextKi: the NPC attaches this turn\'s ki first, and never gives up an attack', { supply: "Attach your next ki to 1 of your Benched yokai, and a new next ki is produced. Your turn ends. You can't use this during your first turn." }, (t) => {
  const set = (x, stuck) => {
    Object.assign(x.me, { hand: ['test'], ki: 'Fire', nextKi: 'Water', kiTypes: ['Water'] });
    if (stuck) x.A.conditions = ['paralyzed'];
    x.me.bench.length = 1;
    Object.assign(x.me.bench[0], { clears: ['costly'], ki: [] });
    x.npc();
    x.eq([x.me.ki, x.me.hand], [null, ['test']], 'ki first');
    x.npc();
  };
  set(t, true);
  t.eq([t.me.hand, t.me.bench[0].ki.includes('Water')], [[], true], 'then the Supply');
  const u = t.again();
  set(u, false);
  u.eq(u.me.hand, ['test'], 'it attacks instead');
});
check('healGroup: each, and one picked', { attack: 'Heal 20 damage from each of your Fire yokai. Heal 30 damage from 1 of your Benched yokai.' }, (t) => {
  t.A.damage = 50;
  for (const x of t.me.bench) x.damage = 50;
  t.attack();
  t.pick(t.me.bench[1].uid);
  t.eq([t.A.damage, ...t.me.bench.map((x) => x.damage)], [30, 30, 20], 'damage');
});
check('stripGear before the damage: the HP it gave is gone', { attack: "Before doing damage, discard all Gear from your opponent's Active yokai." }, (t) => {
  t.D.gear = ['hp'];
  t.D.damage = 70;
  t.attack();
  t.eq([t.me.points, t.opp.discard.includes('hp')], [1, true], 'knocked out');
});
check('clearSelf: the next of its line, from the deck', { attack: 'Put 1 random Clear card that fits it from your deck onto this yokai.' }, (t) => {
  t.me.deck = ['clear2', 'clear1', 'item'];
  t.attack();
  t.eq([t.A.clears, t.me.deck.length], [['clear1'], 2], 'a Clear I, not the Clear II');
});
check('shuffleHand, then a card for each of theirs', { attack: "Shuffle your hand into your deck. Draw a card for each card in your opponent's hand." }, (t) => {
  t.me.hand = ['fire'];
  t.opp.hand = ['item', 'item', 'item'];
  t.attack();
  t.eq([t.me.hand.length, t.me.deck.length], [3, 6], 'cards');
});
check('drawTo: as many as the opponent', { attack: 'Draw cards until you have the same number of cards in your hand as your opponent.' }, (t) => {
  t.me.hand = ['fire'];
  t.opp.hand = ['item', 'item', 'item'];
  t.attack();
  t.eq(t.me.hand.length, 3, 'cards');
});
check('lockCards: Items', { attack: "During your opponent's next turn, they can't play any Items from their hand." }, (t) => {
  t.opp.hand = ['item', 'supply'];
  t.attack();
  t.eq([0, 1].map((i) => 'problem' in t.b.trainerCheck(i)), [true, false], 'the Item only');
  t.end();
  t.end();
  t.eq('problem' in t.b.trainerCheck(0), false, 'a turn later');
});
check('lockCards: Clear cards', { attack: "During your opponent's next turn, they can't play any Clear cards on their yokai." }, (t) => {
  t.opp.hand = ['clear1'];
  t.attack();
  t.eq(t.b.clearTargets(0), [], 'none');
  t.end();
  t.end();
  t.eq(t.b.clearTargets(0).length, 3, 'a turn later');
});
check('copyAttack after a roll, no ki needed', { attack: "Roll a d6. On 4–6, choose 1 of your opponent's Active yokai's attacks and use it as this attack.", damage: null }, (t) => {
  t.fails(() => t.act({ t: 'attack', index: 0, copy: { uid: t.opp.bench[0].uid, index: 0 } }), 'a Benched one');
  t.dice(1);
  t.act({ t: 'attack', index: 0, copy: { uid: t.D.uid, index: 0 } });
  t.eq([t.D.damage, t.b.state.current], [0, 1], 'a failure');
  const u = t.again();
  u.dice(4);
  u.act({ t: 'attack', index: 0, copy: { uid: u.D.uid, index: 0 } });
  u.eq(u.D.damage, 30, 'a success');
});
check('copyAttack: your own Bench, not a Great Yokai', { attack: "Choose 1 of your Benched yokai's attacks, except any Great Yokai, and use it as this attack.", damage: null }, (t) => {
  t.me.bench[0].card = 'great';
  t.eq(t.b.copyable(t.b.attacksOf(t.A)[0]).map((x) => x.uid), [t.me.bench[1].uid], 'the other one');
});

check('for each: the discard pile, knock-outs, times an attack was used', { attack: 'This attack does 1 more damage for each Item in your discard pile. This attack does 4 more damage for each time your yokai have been knocked out during this game.', damage: '10' }, (t) => {
  t.me.discard = ['item', 'item', 'supply'];
  t.me.lost = [{ turn: 2, elements: ['Fire'], byAttack: false }];
  t.attack();
  t.eq(t.D.damage, 16, 'damage');
});
check('for each time an attack was used (this one too)', { attack: 'This attack does 10 damage for each time your yokai used Test Attack during this game.', damage: null }, (t) => {
  t.attack();
  t.eq(t.D.damage, 10, 'once');
  t.end();
  t.attack();
  t.eq(t.D.damage, 30, 'twice');
});
check('for each point they got last turn', { attack: 'This attack does 50 more damage for each point your opponent got during their last turn.', damage: '10' }, (t) => {
  const back = t.me.bench[0];
  Object.assign(back, { card: 'test', ki: ['Fire'] });
  t.opp.points = 1;
  t.end();
  t.A.damage = 90;
  t.foe.attack();
  t.act({ t: 'promote', player: 0, to: back.uid });
  t.attack();
  t.eq([t.opp.points, t.D.damage], [2, 60], '1 of the 2 points');
});
check('sum: in play and in the hand', { attack: 'Reveal all of your yokai in play and in your hand that have the Test Attack attack, and this attack does 10 damage for each yokai you revealed in this way.', damage: null }, (t) => {
  t.me.hand = ['fire', 'clear1', 'item'];
  t.attack();
  t.eq(t.D.damage, 40, '3 in play, 1 in the hand');
});
check('discard all ki of two elements, and count them', { attack: 'Discard all Fire and Water ki from this yokai. This attack does 20 damage for each ki you discarded in this way.', damage: null }, (t) => {
  t.A.ki = ['Fire', 'Ice', 'Water', 'Fire'];
  t.attack();
  t.eq([t.D.damage, t.A.ki], [60, ['Ice']], '3 ki');
});
check('ki discarded by the dice, then counted', { attack: 'Roll 3 d6. For each 4–6, discard a Fire ki from this yokai. This attack does 30 more damage for each Fire ki you discarded in this way.', damage: '10' }, (t) => {
  t.dice(4, 5, 6);
  t.attack();
  t.eq([t.D.damage, t.A.ki], [70, ['Water']], 'three successes, but only two Fire ki');
});
check('named yokai from the deck onto the Bench', { attack: 'Put 3 random cards from among Ember and Ripple from your deck onto your Bench.' }, (t) => {
  t.me.deck = ['fire', 'fire2', 'water'];
  t.attack();
  t.eq([t.me.bench.length, t.me.deck.length, t.me.deck.includes('fire2')], [3, 2, true], 'one fits, and never another yokai');
});
check('a Clear card that fits a named yokai', { attack: 'Put 1 random Clear card that fits Ripple from your deck into your hand.' }, (t) => {
  t.b.rules.cards.clear1.fits = { yokai: ['fire'], elements: null };
  t.b.rules.cards.clear2.fits = { yokai: ['water'], elements: null };
  t.me.deck = ['clear1', 'clear2', 'item'];
  t.attack();
  t.eq(t.me.hand, ['clear2'], 'the hand');
});
check('their hand: only a Supply is discarded', { attack: 'Your opponent reveals their hand. Choose a Supply card you find there and discard it.' }, (t) => {
  t.opp.hand = ['item', 'supply'];
  t.attack();
  if (t.b.state.choose) t.pick(0);
  t.eq(t.opp.discard, ['supply'], 'discarded');
  t.eq(t.opp.hand.includes('supply'), false, 'gone from the hand');
});
check('their hand: only I see the card that goes back', { attack: "Look at a random card from your opponent's hand and shuffle it into their deck." }, (t) => {
  t.opp.hand = ['supply'];
  t.opp.deck = [];
  t.attack();
  t.eq(t.b.state.log.filter((l) => l.reveal).map((l) => l.only ?? null), [0], 'the log');
});
check('switch with a Benched yokai of one element', { attack: 'Switch this yokai with 1 of your Benched Water yokai.' }, (t) => {
  t.attack();
  if (t.b.state.choose) t.pick(t.me.bench[1].uid);
  t.eq([t.me.active.card, t.D.damage], ['water', 30], 'the Water one');
});

// ------------------------------------------------------------------ more abilities

/** Puts a Clear card of mine in hand and slides it on. */
const slide = (t, ip = t.A, id = 'test') => {
  t.me.hand = [id];
  t.act({ t: 'playClear', hand: 0, target: ip.uid });
};
const giveKi = (t, ip = t.A, ki = 'Fire') => {
  t.b.state.players[t.b.state.current].ki = ki;
  t.act({ t: 'attachKi', target: ip.uid });
};

check('freeRetreat: this yokai, in an if', { ability: 'If this yokai has any ki attached, it has no retreat cost.', more: { retreat: 3 } }, (t) => {
  t.eq(t.b.retreatCost(), 0, 'with ki');
  t.A.ki = [];
  t.eq(t.b.retreatCost(), 3, 'without');
});
check('freeRetreat: your Active, from the Bench', { ability: 'Your Active yokai has no retreat cost.' }, (t) => {
  t.swap();
  t.act({ t: 'retreat', to: t.A.uid });
  t.eq([t.me.active.card, t.me.kiPile], ['test', []], 'a retreat for nothing');
});
check('the first turn only', { ability: 'During your first turn, this yokai has no retreat cost.' }, (t) => {
  t.eq(t.b.retreatCost(), 1, 'turn 5');
  t.b.state.turn = 1;
  t.eq(t.b.retreatCost(), 0, 'turn 1');
});
check('ward: a roll to take less', { ability: 'If any damage is done to this yokai by attacks, roll a d6. On 4–6, this yokai takes -20 damage from that attack.' }, (t) => {
  t.end();
  t.dice(4);
  t.foe.attack();
  t.eq(t.A.damage, 10, 'on a 4');
  const u = t.again();
  u.end();
  u.dice(3);
  u.foe.attack();
  u.eq(u.A.damage, 30, 'on a 3');
});
check('ward: a roll to take none', { ability: 'If any damage is done to this yokai by attacks, roll a d6. On 4–6, prevent that damage.' }, (t) => {
  t.end();
  t.dice(6);
  t.foe.attack();
  t.eq(t.A.damage, 0, 'on a 6');
});
check('ward: the first time only', { ability: 'When this yokai is first damaged by an attack after coming into play, prevent that damage.' }, (t) => {
  t.end();
  t.foe.attack();
  t.eq(t.A.damage, 0, 'the first attack');
  t.end();
  t.foe.attack();
  t.eq(t.A.damage, 30, 'the second');
});
check('endure', { ability: 'If this yokai would be knocked out by damage from an attack, roll a d6. On 4–6, this yokai is not knocked out, and its remaining HP becomes 10.' }, (t) => {
  t.A.damage = 80;
  t.end();
  t.dice(4);
  t.foe.attack();
  t.eq([t.A.damage, t.opp.points], [90, 0], 'on a 4');
  const u = t.again();
  u.A.damage = 80;
  u.end();
  u.dice(3);
  u.foe.attack();
  u.eq([u.me.active, u.opp.points], [null, 1], 'on a 3');
  const v = t.again();
  v.A.damage = 90;
  v.A.conditions = ['poisoned'];
  v.end();
  v.eq(v.opp.points, 1, "poison isn't an attack");
});
check('doubleKi pays for attacks, once however many have it', { ability: "Each Fire ki attached to your Fire yokai provides 2 Fire ki. This effect doesn't stack.", more: { attacks: [attack(null, '50', ['Fire', 'Fire', 'Fire'])] } }, (t) => {
  t.A.ki = ['Fire'];
  t.me.bench[0].card = 'test';
  t.eq(t.b.kiOf(t.A), ['Fire', 'Fire'], 'one counts as 2');
  t.fails(() => t.attack(), '3 ki with 1 attached');
  t.A.ki = ['Fire', 'Fire'];
  t.attack();
  t.eq(t.D.damage, 50, 'with 2 attached');
  t.eq(t.b.kiOf(t.me.bench[1], ['Water', 'Fire']).length, 2, 'not for a Water yokai');
});
check('doubleKi pays for a retreat with fewer', { ability: "Each Fire ki attached to your Fire yokai provides 2 Fire ki. This effect doesn't stack.", more: { retreat: 2 } }, (t) => {
  t.A.ki = ['Water', 'Fire', 'Fire'];
  t.act({ t: 'retreat', to: t.me.bench[0].uid });
  t.eq([t.A.ki, t.me.kiPile], [['Water', 'Fire'], ['Fire']], 'one ki for 2');
});
check('alsoElement: two elements', { ability: 'This yokai is both Fire and Water.' }, (t) => {
  t.eq([t.b.is(t.A, 'Fire'), t.b.is(t.A, 'Water'), t.b.is(t.A, 'Wood'), t.b.matches(t.A, { element: 'Water' })], [true, true, false, true], 'its elements');
  t.A.card = 'fire';
  t.eq(t.b.is(t.A, 'Water'), false, 'a plain Fire yokai');
});
check('alsoElement: weakness to the second', { ability: 'This yokai is both Fire and Water.' }, (t) => {
  t.D.card = 'weak';
  t.b.rules.cards.weak.weakness = 'Water';
  t.attack();
  t.eq(t.D.damage, 50, 'damage');
});
check('gearSlots: 2 Gear', { ability: 'This yokai may have up to 2 Gear attached to it.' }, (t) => {
  t.me.hand = ['hp', 'hp', 'hp', 'hp'];
  for (let i = 0; i < 2; i++) t.act({ t: 'playTrainer', hand: 0, target: t.A.uid });
  t.eq([t.A.gear, t.b.maxHp(t.A)], [['hp', 'hp'], 140], 'both work');
  t.fails(() => t.act({ t: 'playTrainer', hand: 0, target: t.A.uid }), 'a third');
  const other = t.me.bench[0];
  t.act({ t: 'playTrainer', hand: 0, target: other.uid });
  t.fails(() => t.act({ t: 'playTrainer', hand: 0, target: other.uid }), 'a second on another yokai');
});
check('fitsAs: a Clear card for another yokai', { ability: 'Any Clear card that fits Ripple also fits this yokai.' }, (t) => {
  t.b.rules.cards.clear1.fits = { yokai: ['water'], elements: null };
  t.me.hand = ['clear1'];
  t.eq(t.b.clearTargets(0).sort(), [t.A.uid, t.me.bench[1].uid].sort(), 'where it fits');
  slide(t, t.A, 'clear1');
  t.eq(t.A.clears, ['clear1'], 'on it');
});
check("noClear: their Active can't take one", { ability: "Your opponent can't play any Clear cards on their Active yokai." }, (t) => {
  t.end();
  t.opp.hand = ['clear1'];
  t.eq(t.b.clearTargets(0).sort(), t.opp.bench.map((x) => x.uid).sort(), 'only their Bench');
});
check('earlyClear: the turn it was played', { ability: 'In the Active spot, it can take a Clear card during your first turn or the turn you play it.' }, (t) => {
  t.A.playedTurn = t.me.bench[0].playedTurn = 5;
  t.me.hand = ['clear1'];
  t.eq(t.b.clearTargets(0).sort(), [t.A.uid, t.me.bench[1].uid].sort(), 'and not one just played');
  t.swap();
  t.eq(t.b.clearTargets(0).includes(t.A.uid), false, 'on the Bench');
  t.swap();
});
check('moreDice: for a named attack', { attack: 'Roll 1 d6. This attack does 20 damage for each 4–6.' }, (t) => {
  t.b.rules.cards.fire2.ability = { id: 'More', name: 'More', text: '', passive: true, effects: [{ k: 'aura', on: { side: 'mine' }, then: [{ k: 'moreDice', attack: t.b.attacksOf(t.A)[0].id, n: 2 }] }] };
  t.dice(4, 5, 6);
  t.attack();
  t.eq(t.D.damage, 60, 'three dice');
});
check('moreDice: its sentence', { ability: 'Roll 3 more d6 for the Test Attack attack used by your yokai.' }, (t) => {
  t.eq(t.b.moreDice(t.me.bench[0], t.b.attacksOf(t.me.bench[0])[0].id), 3, 'on the Bench too');
  t.eq(t.b.moreDice(t.D, t.b.attacksOf(t.D)[0].id), 0, "not the opponent's");
});

const ROLL_ATTACK = "Once during your turn, after you roll any dice for an attack of 1 of your Fire yokai, you may ignore all results of those rolls and begin rolling those dice again. You can't use more than 1 Test Ability ability each turn.";
const rollAttack = (t) => (t.b.rules.cards.test.attacks[0].effects = [{ k: 'onRoll', roll: { die: 'd6', min: 4, max: 6 }, then: [{ k: 'bonus', n: 40 }] }]);
check('reroll: keep it, or roll an attack again once', { ability: ROLL_ATTACK }, (t) => {
  rollAttack(t);
  t.dice(1);
  t.attack();
  t.eq([t.b.state.phase, t.b.state.choose.options.length, t.b.state.players[1].active.damage], ['choose', 2, 0], 'asked before any damage');
  t.dice(4);
  t.pick(1);
  t.eq([t.b.state.players[1].active.damage, t.b.state.current], [70, 1], 'rolled again, and not asked twice');
  const u = t.again();
  rollAttack(u);
  u.dice(5);
  u.attack();
  u.pick(0);
  u.eq([u.b.state.players[1].active.damage, u.b.state.current, u.b.state.players[0].rerolled], [70, 1, []], 'kept');
});
check('reroll: not for another element, and the NPC keeps a success', { ability: ROLL_ATTACK }, (t) => {
  rollAttack(t);
  t.dice(1);
  t.attack();
  t.dice(4);
  t.npc();
  t.eq(t.b.state.players[1].active.damage, 70, 'the NPC rolls a failure again');
  const u = t.again();
  rollAttack(u);
  u.dice(4);
  u.attack();
  u.npc();
  u.eq([u.b.state.players[1].active.damage, u.b.state.players[0].rerolled], [70, []], 'and keeps a success');
  const v = t.again();
  rollAttack(v);
  v.b.rules.cards.test.element = 'Water';
  v.dice(1);
  v.attack();
  v.eq([v.b.state.choose, v.D.damage], [null, 30], 'a Water yokai');
});
check('reroll: for a card', { ability: "Once during your turn, when you roll any dice for an effect of your Item, Supply, Gear or Realm cards, you may ignore all results of those rolls and begin rolling those dice again. You can't use more than 1 Test Ability ability each turn." }, (t) => {
  t.b.rules.cards.item.effects = [{ k: 'onRoll', roll: { die: 'd6', min: 4, max: 6 }, then: [{ k: 'draw', n: 2 }] }];
  t.me.hand = ['item', 'item'];
  t.dice(2);
  t.act({ t: 'playTrainer', hand: 0 });
  t.dice(5);
  t.pick(1);
  t.eq(t.b.state.players[0].hand.length, 3, 'drew 2');
  t.dice(2);
  t.act({ t: 'playTrainer', hand: 0 });
  t.eq([t.b.state.choose, t.b.state.players[0].hand.length], [null, 2], 'once a turn');
});

check('willKi, knockedOut: its ki goes to the Bench', { ability: 'In the Active spot, when an attack knocks out this yokai, move all Fire ki from this yokai to 1 of your Benched yokai.' }, (t) => {
  t.A.damage = 80;
  t.end();
  t.foe.attack();
  t.eq([t.b.state.choose?.player, t.opp.points], [0, 1], 'I pick, in their turn');
  t.pick(t.me.bench[1].uid);
  t.eq([t.me.bench[1].ki, t.me.kiPile, t.b.state.phase], [['Fire', 'Fire'], ['Water'], 'promote'], 'the ki');
});
check('knockedOut: damage to the attacker, in the Active spot', { ability: 'In the Active spot, when an attack knocks out this yokai, do 50 damage to the attacker.' }, (t) => {
  t.A.damage = 80;
  t.D.damage = 50;
  t.end();
  t.foe.attack();
  t.eq([t.opp.active, t.me.points, t.opp.points], [null, 1, 1], 'both go');
});
check('gatherKi: one at a time, as often as you like', { ability: 'As often as you like during your turn, you may move a Fire ki from 1 of your Benched Fire yokai to your Active Fire yokai.' }, (t) => {
  const [B, W] = t.me.bench;
  B.ki = ['Fire', 'Fire', 'Water'];
  W.ki = ['Fire'];
  for (let i = 0; i < 2; i++) {
    t.use();
    if (t.b.state.choose) t.pick(B.uid);
  }
  t.eq([B.ki, t.A.ki.length, W.ki], [['Water'], 5, ['Fire']], 'both Fire ki, none from the Water yokai');
  t.fails(() => t.use(), 'with no Fire ki left');
});
check('gatherKi: all of it, to itself', { ability: 'Once during your turn, you may move all Water ki from each of your yokai to this yokai.' }, (t) => {
  t.me.bench[0].ki = ['Water', 'Fire'];
  t.me.bench[1].ki = ['Water'];
  t.use();
  t.eq([t.A.ki.filter((k) => k === 'Water').length, t.me.bench.map((x) => x.ki)], [3, [['Fire'], []]], 'the ki');
  t.me.bench[1].ki = ['Water'];
  t.fails(() => t.use(), 'twice in a turn');
});
check('cleared: take a ki from their Active', { clear: null, more: { ability: { name: 'Grab', text: "When you slide this Clear card on, you may move a random ki from your opponent's Active yokai to this yokai." } } }, (t) => {
  slide(t);
  t.eq([t.A.ki.length, t.D.ki.length], [4, 2], 'ki');
  const u = t.again();
  slide(u, u.A, 'clear1');
  u.eq(u.D.ki.length, 3, 'another Clear card');
});
check('pileKi, selfDamage', { ability: 'Once during your turn, you may attach a Fire ki from your discard pile to this yokai. If you do, do 20 damage to this yokai.' }, (t) => {
  t.me.kiPile = ['Water'];
  t.fails(() => t.use(), 'with no Fire ki there');
  t.me.kiPile = ['Water', 'Fire'];
  t.use();
  t.eq([t.A.ki.length, t.A.damage, t.me.kiPile], [4, 20, ['Water']], 'ki and damage');
});
check('pileKi from the Bench to the Active', { ability: 'On the Bench, once during your turn, you may attach a ki from your discard pile to your Active Fire yokai.' }, (t) => {
  t.me.kiPile = ['Water'];
  t.fails(() => t.use(), 'in the Active spot');
  t.swap();
  t.use();
  t.eq([t.me.active.ki, t.me.kiPile], [['Water'], []], 'the ki');
  const u = t.again();
  u.me.kiPile = ['Water'];
  u.swap();
  u.me.active.card = 'water';
  u.fails(() => u.use(), 'for a Water yokai');
});
check('moveDamage: as often as you like, and it can knock itself out', { ability: 'As often as you like during your turn, you may choose 1 of your yokai that has damage on it, and move all of its damage to this yokai.' }, (t) => {
  const [B, W] = t.me.bench;
  B.damage = 40;
  W.damage = 60;
  t.use();
  t.pick(B.uid);
  t.eq([t.A.damage, B.damage], [40, 0], 'moved');
  t.use();
  if (t.b.state.choose) t.pick(W.uid);
  t.eq([t.me.active, t.opp.points], [null, 1], '100 damage');
});
check('moveDamage: an amount, from the Active', { ability: 'On the Bench, once during your turn, you may move 30 damage that your Active yokai has on it to this yokai.' }, (t) => {
  t.swap();
  t.me.active.damage = 50;
  t.use();
  t.eq([t.me.active.damage, t.A.damage], [20, 30], 'damage');
});
check('switchIn', { ability: 'On the Bench, once during your turn, you may switch it with your Active yokai.' }, (t) => {
  t.swap();
  t.use();
  t.eq([t.me.active.card, t.me.bench[0].card, t.me.retreated], ['test', 'fire2', false], 'places');
});
const RUSH = 'When you put this yokai on your Bench, you may switch it with your Active yokai. If you do, move all of your ki in play to this yokai.';
check('played: an ask, yes or no', { ability: RUSH }, (t) => {
  t.A.card = 'fire';
  t.me.bench[1].ki = ['Water'];
  t.me.hand = ['test'];
  t.act({ t: 'playYokai', hand: 0 });
  t.eq(t.b.state.choose?.options, ['Yes', 'No'], 'the ask');
  t.pick(0);
  t.eq([t.me.active.card, t.me.active.ki.length, t.me.bench.map((x) => x.ki.length)], ['test', 4, [0, 0, 0]], 'yes');
  const u = t.again();
  u.A.card = 'fire';
  u.me.hand = ['test'];
  u.act({ t: 'playYokai', hand: 0 });
  u.pick(1);
  u.eq([u.me.active.card, u.A.ki.length], ['fire', 3], 'no');
});
check('endTurn', { ability: 'Once during your turn, you may attach a Fire ki from your Ki Well to this yokai. If you use this ability, your turn ends.' }, (t) => {
  t.use();
  t.eq([t.A.ki.length, t.b.state.turn, t.b.state.current], [4, 6, 1], 'ki and turn');
});
check('endTurn: the NPC attacks instead, and uses it when it can’t', { ability: 'Once during your turn, you may attach a Fire ki from your Ki Well to this yokai. If you use this ability, your turn ends.', more: { attacks: [attack(null, '50', ['Fire', 'Fire', 'Fire'])] } }, (t) => {
  t.me.hand = [];
  t.me.ki = null;
  t.me.bench = [];
  t.A.ki = ['Fire', 'Fire'];
  t.npc();
  t.eq([t.A.ki.length, t.b.state.current], [3, 1], 'one ki short');
  const u = t.again();
  u.me.hand = [];
  u.me.ki = null;
  u.me.bench = [];
  u.A.ki = ['Fire', 'Fire', 'Fire'];
  u.npc();
  u.eq([u.A.ki.length, u.D.damage], [3, 50], 'with an attack');
});
check('showCards: only I see it', { ability: "Once during your turn, you may look at a random card from your opponent's hand." }, (t) => {
  t.opp.hand = ['supply'];
  t.use();
  t.eq([t.b.state.log.filter((l) => l.reveal).map((l) => [l.only, l.reveal.cards]), t.opp.hand], [[[0, ['supply']]], ['supply']], 'the log, and it stays');
});
check('shuffleDeck: after looking at the top', { clear: null, more: { ability: { name: 'Dig', text: 'When you slide this Clear card on, you may look at the top 4 cards of your deck and put all Items you find there into your hand. Shuffle the other cards back into your deck.' } } }, (t) => {
  t.me.deck = ['item', 'supply', 'item', 'fire', 'fire', 'item'];
  slide(t);
  t.eq([t.me.hand, t.me.deck.slice().sort()], [['item', 'item'], ['fire', 'fire', 'item', 'supply']], 'hand and deck');
});

check('ki of one element sets it off; the turn’s ki only', { ability: "Whenever you attach a Fire ki from your Ki Well to this yokai, do 30 damage to your opponent's Active yokai." }, (t) => {
  giveKi(t, t.A, 'Water');
  t.eq(t.D.damage, 0, 'a Water ki');
  giveKi(t);
  t.eq(t.D.damage, 30, 'a Fire ki');
});
check('foeKi: their ki hurts them', { ability: 'In the Active spot, whenever your opponent attaches a ki from their Ki Well to 1 of their yokai, do 20 damage to that yokai.' }, (t) => {
  giveKi(t);
  t.eq([t.A.damage, t.D.damage], [0, 0], 'my own ki');
  t.end();
  giveKi(t, t.opp.bench[0], 'Wood');
  t.eq([t.opp.bench[0].damage, t.D.damage], [20, 0], 'the one that got it');
});
check('checkup: from the Active spot, after each turn', { ability: "During the checkup, if this yokai is in the Active spot, do 10 damage to each of your opponent's yokai." }, (t) => {
  t.end();
  t.eq([t.D.damage, t.opp.bench[0].damage], [10, 10], 'after my turn');
  t.end();
  t.eq(t.D.damage, 20, 'after theirs');
  const u = t.again();
  u.swap();
  u.end();
  u.eq(u.D.damage, 0, 'from the Bench');
});
check('turnEnd, for the first turn', { ability: 'At the end of your first turn, take a Fire ki from your Ki Well and attach it to this yokai.' }, (t) => {
  t.end();
  t.eq(t.A.ki.length, 3, 'turn 5');
  const u = t.again();
  u.b.state.turn = 1;
  u.end();
  u.eq(u.A.ki.length, 4, 'turn 1');
});
check('an aura that doesn’t stack', { ability: "All of your Fire yokai take -20 damage from attacks. This effect doesn't stack." }, (t) => {
  t.me.bench[0].card = 'test';
  t.end();
  t.foe.attack();
  t.eq(t.A.damage, 10, 'with 2 in play');
});
check('noAbility: yokai with no Clear card', { ability: "Yokai with no Clear cards in play (both yours and your opponent's) have no abilities." }, (t) => {
  t.b.rules.cards.fire2.ability = { id: 'Draw', name: 'Draw', text: '', passive: false, effects: [{ k: 'draw', n: 1 }] };
  const B = t.me.bench[0];
  t.A.clears = ['clear1'];
  t.eq(t.b.abilityOf(B), undefined, 'switched off');
  t.fails(() => t.act({ t: 'useAbility', target: B.uid }), 'using it');
  B.clears = ['clear1'];
  t.eq(t.b.abilityOf(B)?.name, 'Draw', 'with a Clear card');
});
check('otherAbility: a partner with another ability', { ability: 'This ability works if you have any Cinder in play with an ability other than Test Ability. All of your yokai take -10 damage from attacks.' }, (t) => {
  t.end();
  t.foe.attack();
  t.eq(t.A.damage, 30, 'a partner with none');
  const u = t.again();
  u.b.rules.cards.fire2.ability = { id: 'Draw', name: 'Draw', text: '', passive: false, effects: [{ k: 'draw', n: 1 }] };
  u.end();
  u.foe.attack();
  u.eq(u.A.damage, 20, 'with one');
});
check('HP for each ki: losing the ki knocks it out', { ability: 'This yokai gets +30 HP for each Water ki attached to it.' }, (t) => {
  t.eq(t.b.maxHp(t.A), 130, 'HP');
  t.A.damage = 110;
  t.A.ki = ['Fire', 'Water'];
  t.act({ t: 'retreat', to: t.me.bench[0].uid });
  t.eq([t.opp.points, t.me.bench.length], [1, 1], 'after it paid with the Water ki');
});
check('toWin: their new hand', { clear: null, more: { ability: { name: 'Sweep', text: 'When you slide this Clear card on, you may have your opponent shuffle their hand into their deck. For each remaining point that your opponent needs to win, they draw a card.' } } }, (t) => {
  t.opp.hand = Array(5).fill('supply');
  t.opp.points = 1;
  slide(t);
  t.pick(0);
  t.eq(t.opp.hand.length, 2, 'cards');
});
check('discard a card to draw one', { ability: 'You must discard a card from your hand in order to use this ability. Once during your turn, you may draw a card.' }, (t) => {
  t.fails(() => t.use(), 'with no hand');
  t.me.hand = ['supply'];
  t.use();
  if (t.b.state.choose) t.pick(0);
  t.eq([t.me.hand, t.me.discard], [['item'], ['supply']], 'cards');
});
check('discard itself', { ability: "On the Bench, once during your turn, you may discard all Gear from your opponent's Active yokai. If you do, discard this yokai." }, (t) => {
  t.swap();
  t.fails(() => t.use(), 'with no Gear there');
  t.D.gear = ['hp'];
  t.use();
  if (t.b.state.choose) t.pick(t.A.uid);
  t.eq([t.D.gear, t.me.bench.length, t.opp.points], [[], 1, 0], 'no points for it');
});
check('power for the turn, paid with ki', { ability: "Once during your turn, you may discard 1 Fire ki from this yokai in order to use this ability. During this turn, attacks used by your Fire yokai do +50 damage to your opponent's Active yokai." }, (t) => {
  t.use();
  t.attack();
  t.eq([t.A.ki.length, t.D.damage], [2, 80], 'ki and damage');
});
check('partners missing from the Bench', { ability: "If you don't have Cinder and Ripple on your Bench, this yokai can't attack." }, (t) => {
  t.attack();
  t.eq(t.D.damage, 30, 'with both');
  const u = t.again();
  u.me.bench.pop();
  u.fails(() => u.attack(), 'with one');
});

// ------------------------------------------------------------------ items, supplies and gear (step 7)

check('needs: "Only if" says why', { supply: "Only if you have Cinder, Elder or Primal in play. Switch in 1 of your opponent's Benched yokai to the Active spot." }, (t) => {
  t.eq(t.b.trainerCheck(0), { targets: null }, 'with one in play');
  t.play();
  t.pick(t.opp.bench[1].uid);
  t.eq([t.opp.active.card, t.me.supplyUsed], ['other2', true], 'pulled in');
  const u = t.again();
  u.me.bench.shift();
  u.eq(u.b.trainerCheck(0), { problem: 'Only if you have Cinder, Elder or Primal in play.' }, 'without');
});
check('needs: points, types of ki and of yokai', { supply: 'Only if your opponent has gotten at least 1 point. Choose 1 of your Fire yokai. Attach 2 random ki from your discard pile to that yokai.' }, (t) => {
  t.me.kiPile = ['Water', 'Fire', 'Fire'];
  t.fails(() => t.play(), 'with no points');
  t.opp.points = 1;
  t.play();
  t.pick(t.me.bench[0].uid);
  t.eq([t.me.bench[0].ki.length, t.me.kiPile.length], [2, 1], 'ki');
});
check('elements: different yokai types in play', { supply: 'Only if you have 3 or more different yokai types in play. Switch your Active yokai with 1 of your Benched yokai.' }, (t) => {
  t.fails(() => t.play(), 'with 2');
  t.me.bench.push({ ...t.me.bench[0], uid: 99, card: 'weak' });
  t.play();
  t.pick(99);
  t.eq(t.me.active.uid, 99, 'switched');
});
check('switch only a hurt Active', { supply: 'Switch your Active yokai that has damage on it with 1 of your Benched yokai.' }, (t) => {
  t.fails(() => t.play(), 'unhurt');
  t.A.damage = 10;
  t.play();
  t.pick(t.me.bench[0].uid);
  t.eq(t.me.active.card, 'fire2', 'switched');
});
check('skipClear: a Clear II with no Clear I', { item: "Choose 1 of your yokai with no Clear cards. Put a Clear II card of its line from your hand onto it, with no Clear I. You can't use this during your first turn, or on a yokai played this turn." }, (t) => {
  t.fails(() => t.play(t.A.uid), 'with no Clear II in hand');
  t.me.hand.push('clear1', 'clear2', 'clear2');
  t.me.bench[0].playedTurn = 5;
  t.eq(t.b.trainerCheck(0).targets, [t.A.uid, t.me.bench[1].uid], 'not one played this turn');
  t.play(t.A.uid);
  t.eq([t.A.clears, t.b.maxHp(t.A), t.b.attacksOf(t.A).length, t.me.hand], [['clear2'], 130, 2, ['clear1', 'clear2']], 'on it');
  t.eq([t.b.stageOf(t.A), t.b.matches(t.A, { clears: [2, 2] }), t.b.matches(t.A, { room: true })], [2, true, true], 'it counts as a Clear II, with room for its Clear I');
  t.eq(t.b.clearTargets(t.me.hand.indexOf('clear1')).includes(t.A.uid), false, 'not in the same turn');
  t.end();
  t.end();
  const takes = (id) => t.b.clearTargets(t.me.hand.indexOf(id)).includes(t.A.uid);
  t.eq([takes('clear2'), takes('clear1')], [false, true], 'the next turn: no second Clear II, but its Clear I');
  t.act({ t: 'playClear', hand: t.me.hand.indexOf('clear1'), target: t.A.uid });
  t.eq([t.A.clears, t.b.maxHp(t.A), t.b.attacksOf(t.A).length, t.b.matches(t.A, { room: true })], [['clear1', 'clear2'], 160, 3, false], 'the Clear I goes under it');
  const u = t.again();
  u.me.hand.push('clear2');
  u.b.state.turn = 1;
  u.fails(() => u.play(u.A.uid), 'on the first turn');
});
check('skipClear: picking between two, and the ability it brings', { clear: null, more: { clearStage: 2, ability: { name: 'Dig', text: 'When you slide this Clear card on, you may draw 2 cards.' } } }, (t) => {
  t.b.rules.cards.item.effects = [{ k: 'skipClear' }];
  t.me.hand = ['item', 'test', 'clear2'];
  t.act({ t: 'playTrainer', hand: 0, target: t.A.uid });
  t.eq(t.b.state.choose.cards, ['test', 'clear2'], 'asked');
  t.pick(0);
  t.eq([t.A.clears, t.me.hand], [['test'], ['clear2', 'item', 'item']], 'on it, and its trigger');
});
check('look at the top card: into the hand, or under the deck', { item: 'Look at the top card of your deck. If that card is a Fire yokai, put it into your hand. If it is not a Fire yokai, put it on the bottom of your deck.' }, (t) => {
  t.me.deck = ['item', 'supply', 'fire'];
  t.play();
  t.eq([t.me.hand, t.me.deck], [['fire'], ['item', 'supply']], 'a Fire yokai');
  const u = t.again();
  u.me.deck = ['fire', 'item', 'water'];
  u.play();
  u.eq([u.me.hand, u.me.deck], [[], ['water', 'fire', 'item']], 'another card');
  const v = t.again();
  v.me.deck = [];
  v.fails(() => v.play(), 'with no deck');
});
check('look at the top card, then shuffle or not', { item: 'Look at the top card of your deck. Then, you may shuffle your deck.' }, (t) => {
  t.me.deck = ['item', 'supply', 'fire', 'water'];
  t.play();
  t.eq([t.b.state.log.at(-1).only, t.b.state.choose.options.length], [0, 2], 'asked, after looking');
  t.pick(1);
  t.eq(t.me.deck, ['item', 'supply', 'fire', 'water'], 'left as it was');
});
check('switch a hand yokai for one in the deck', { item: 'Choose a yokai in your hand and switch it with a random yokai in your deck.' }, (t) => {
  t.me.hand.push('supply', 'fire');
  t.me.deck = ['item', 'water', 'item'];
  t.play();
  t.eq([t.me.hand, t.me.deck.slice().sort()], [['supply', 'water'], ['fire', 'item', 'item']], 'switched');
  const u = t.again();
  u.me.hand.push('fire');
  u.play();
  u.eq(u.me.hand, ['fire'], 'none in the deck: it stays');
});
check('a random one from my discard pile', { item: 'Put a random Water yokai from your discard pile into your hand.' }, (t) => {
  t.fails(() => t.play(), 'with none there');
  t.me.discard = ['fire', 'water'];
  t.play();
  t.eq(t.me.hand, ['water'], 'hand');
});
check('moveCards take, and except: an Item of theirs', { item: "Put a random Item, except any Test Card, from your opponent's discard pile into your hand." }, (t) => {
  t.opp.discard = ['test', 'fire'];
  t.fails(() => t.play(), 'with only another of these');
  t.opp.discard.push('item');
  t.play();
  t.eq([t.me.hand, t.opp.discard, t.opp.hand], [['item'], ['test', 'fire'], []], 'in my hand');
});
check('choose 1 of 2 effects', { item: "Choose 1: during this turn, attacks used by your Ember with a Clear card do +10 damage to your opponent's Active yokai, or heal 20 damage from each of your Ember with a Clear card." }, (t) => {
  t.A.clears = ['clear1'];
  t.A.damage = 50;
  t.play();
  t.pick(0);
  t.attack();
  t.eq([t.D.damage, t.A.damage], [40, 50], 'power');
  const u = t.again();
  u.A.clears = ['clear1'];
  u.A.damage = u.me.bench[0].damage = 50;
  u.play();
  u.pick(1);
  u.eq([u.A.damage, u.me.bench[0].damage], [30, 50], 'healing');
});
check('power to any yokai it hits', { attack: "This attack does 30 damage to 1 of your opponent's yokai.", damage: null }, (t) => {
  const give = (all) => t.me.lasting.push({ effects: [{ k: 'power', n: 20, all }], from: 5, until: 5, card: 'supply', on: { side: 'mine' } });
  give(false);
  t.attack(t.opp.bench[0].uid);
  t.eq(t.opp.bench[0].damage, 30, 'only for the Active');
  t.end();
  t.b.state.turn = 5;
  t.me.lasting = [];
  give(true);
  t.attack(t.opp.bench[1].uid);
  t.eq(t.opp.bench[1].damage, 50, 'for any');
});
check('power for the turn, to any of their yokai', { item: "During this turn, attacks used by your Ember or Ripple do +20 damage to your opponent's yokai." }, (t) => {
  t.play();
  t.attack();
  t.eq(t.D.damage, 50, 'the Active');
});
check('power to a Great Yokai only', { supply: "During this turn, attacks used by your Fire yokai do +30 damage to your opponent's Active Great Yokai." }, (t) => {
  t.play();
  t.attack();
  t.eq(t.D.damage, 30, 'a plain one');
  const u = t.again();
  u.D.card = 'ancient';
  u.play();
  u.attack();
  u.eq(u.D.damage, 60, 'an Ancient one');
});
check('attacks cost less this turn', { supply: 'During this turn, attacks used by your Ember and Cinder cost 2 less Any ki.' }, (t) => {
  t.b.rules.cards.fire.attacks[0].cost = ['Fire', 'Any', 'Any', 'Any'];
  t.A.ki = ['Fire', 'Fire'];
  t.fails(() => t.attack(), 'too dear');
  t.me.hand = ['test'];
  t.npc();
  t.eq(t.b.attacksOf(t.A)[0].cost, ['Fire', 'Any'], 'cost');
  t.attack();
  t.eq(t.D.damage, 30, 'damage');
});
check('moreHits: one more random hit', { supply: "During this turn, 1 of your opponent's yokai is chosen 1 more time for the Test Attack attack used by your yokai." }, (t) => {
  t.b.rules.cards.fire.attacks[0] = { id: 'Test Attack', name: 'Test Attack', cost: [], damage: 0, text: null, effects: [{ k: 'randomHits', times: 2, n: 20 }] };
  const total = (x) => [x.D, ...x.opp.bench].reduce((n, ip) => n + ip.damage, 0);
  t.play();
  t.attack();
  t.eq(total(t), 60, '3 hits');
});
check('endure for a turn', { supply: "During your opponent's next turn, if your Ember or Ripple would be knocked out by damage from an attack, it is not knocked out and its remaining HP becomes 10." }, (t) => {
  t.A.damage = 90;
  t.play();
  t.end();
  t.foe.attack();
  t.eq([t.opp.points, t.A.damage], [0, 90], 'it holds on');
});
check('sureRoll: the first dice succeed', { supply: 'The next time you roll any dice for an attack, ability or card this turn, the first roll is sure to succeed.' }, (t) => {
  t.b.rules.cards.fire.attacks[0].effects = [{ k: 'perRoll', dice: 2, roll: { die: 'd6', min: 4, max: 6 }, per: 10 }];
  t.play();
  t.dice(1, 5, 2);
  t.attack();
  const faces = t.b.state.log.flatMap((l) => l.rolls ?? []).filter((r) => r.each)[0].faces;
  t.eq([faces, t.D.damage], [[5, 2], 10], 'only the first one');
  const u = t.again();
  u.A.conditions = ['confused'];
  u.play();
  u.dice(2);
  u.attack();
  u.eq(u.D.damage, 0, "not a condition's roll");
  const v = t.again();
  v.play();
  v.end();
  v.eq([v.me.sureRoll, v.b.state.turn], [undefined, 6], 'gone next turn');
});
check('discard one element of ki', { item: "Discard a Wood ki from your opponent's Active yokai." }, (t) => {
  t.D.ki = ['Fire', 'Wood'];
  t.play();
  t.eq(t.D.ki, ['Fire'], 'ki');
  const u = t.again();
  u.D.ki = ['Fire'];
  u.fails(() => u.play(), 'with none of it');
});
check('discardDown: they pick', { item: 'Your opponent discards cards from their hand until they have 2 cards in their hand.' }, (t) => {
  t.opp.hand = ['supply', 'item'];
  t.fails(() => t.play(), 'with 2 already');
  t.opp.hand = ['supply', 'item', 'fire', 'water'];
  t.play();
  t.eq([t.b.state.choose.player, t.b.state.choose.min, t.b.state.choose.max], [1, 2, 2], 'asked');
  t.pick(0, 2);
  t.eq([t.opp.hand, t.opp.discard.sort()], [['item', 'water'], ['fire', 'supply']], 'cards');
});
check('move all ki of one kind to a named Active', { item: 'Move all Water ki from 1 of your Benched Water yokai to your Ember in the Active spot.' }, (t) => {
  t.fails(() => t.play(), 'with none to move');
  t.me.bench[1].ki = ['Water', 'Fire', 'Water'];
  t.play();
  t.eq([t.A.ki.length, t.me.bench[1].ki], [5, ['Fire']], 'ki');
  const u = t.again();
  u.me.bench[1].ki = ['Water'];
  u.swap();
  u.fails(() => u.play(), 'another Active');
});
check('move one ki: which kind is your pick', { supply: 'Move a ki from 1 of your Benched yokai to your Active yokai.' }, (t) => {
  t.me.bench[0].ki = ['Water', 'Fire', 'Wood'];
  t.play();
  t.eq(t.b.state.choose.options, ['Water', 'Fire', 'Wood'], 'asked');
  t.pick(2);
  t.eq([t.A.ki, t.me.bench[0].ki], [['Fire', 'Fire', 'Water', 'Wood'], ['Water', 'Fire']], 'ki');
});
check('gatherKi to the foe: their ki moves to their Active', { supply: "Only if your Active yokai has the Test Attack attack. Choose 1 of your opponent's Benched yokai and move a random ki from it to your opponent's Active yokai." }, (t) => {
  t.fails(() => t.play(), 'with no ki on their Bench');
  t.opp.bench[0].ki = ['Fire'];
  t.play();
  t.eq([t.D.ki, t.opp.bench[0].ki], [['Wood', 'Wood', 'Wood', 'Fire'], []], 'ki');
});
check('all ki from the Bench, only with 3 kinds', { supply: 'Only if your yokai in play have 3 or more different types of ki attached. Move all ki from each of your Benched yokai to your Active yokai.' }, (t) => {
  t.me.bench[0].ki = ['Fire'];
  t.fails(() => t.play(), 'with 2 kinds');
  t.me.bench[1].ki = ['Wood', 'Fire'];
  t.play();
  t.eq([t.A.ki.length, t.me.bench[0].ki, t.me.bench[1].ki], [6, [], []], 'ki');
});
check('heal while the dice last', { item: 'Choose 1 of your yokai, and roll a d6 until you get 1–3. For each 4–6, heal 20 damage from that yokai.' }, (t) => {
  t.A.damage = 70;
  t.dice(4, 6, 2);
  t.play();
  t.eq(t.A.damage, 30, '2 successes');
  const u = t.again();
  u.A.damage = 70;
  u.dice(1);
  u.play();
  u.eq(u.A.damage, 70, 'none');
  u.again().fails(() => u.again().play(), 'nobody hurt');
});
check('push back only a Clear II', { item: "Switch out your opponent's Active yokai to the Bench if it has a Clear II. (Your opponent chooses the new Active yokai.)" }, (t) => {
  t.D.clears = ['clear1'];
  t.eq(t.b.trainerCheck(0), { problem: 'Their Active yokai has no Clear II.' }, 'a Clear I');
  t.D.clears = ['clear1', 'clear2'];
  t.play();
  t.act({ t: 'promote', player: 1, to: t.opp.bench[0].uid });
  t.eq(t.opp.active === t.D, false, 'pushed back');
});
check('take ki, then the turn ends', { supply: 'Choose 1 of your Cinder or Ripple. Take 2 Fire ki from your Ki Well and attach it to that yokai. Your turn ends.' }, (t) => {
  t.play();
  t.pick(t.me.bench[1].uid);
  t.eq([t.me.bench[1].ki, t.b.state.turn], [['Fire', 'Fire'], 6], 'ki and turn');
});
check('pileKi to the one picked', { supply: 'Choose 1 of your Ember or Ripple. Attach 2 Water ki from your discard pile to that yokai.' }, (t) => {
  t.me.kiPile = ['Fire'];
  t.eq(t.b.trainerCheck(0), { problem: 'No Water ki in your discard pile.' }, 'none there');
  t.me.kiPile = ['Water', 'Fire', 'Water', 'Water'];
  t.play();
  t.eq(t.b.state.choose.ki, 'Water', 'the screen says which ki');
  t.pick(t.me.bench[1].uid);
  t.eq([t.me.bench[1].ki, t.me.kiPile], [['Water', 'Water'], ['Fire', 'Water']], 'ki');
});
check('spreadPile: different kinds, where you like', { supply: 'Attach 2 different types of ki from your discard pile to your Fire yokai in any way you like.' }, (t) => {
  t.fails(() => t.play(), 'with none there');
  t.me.kiPile = ['Water', 'Wood', 'Water', 'Ice'];
  t.play();
  t.eq(t.b.state.choose.options, ['Water', 'Wood', 'Ice'], 'which kind');
  t.pick(1);
  t.pick(t.me.bench[0].uid);
  t.pick(1);
  t.pick(t.A.uid);
  t.eq([t.me.bench[0].ki, t.A.ki.at(-1), t.me.kiPile, t.b.state.phase], [['Wood'], 'Ice', ['Water', 'Water'], 'play'], 'ki');
  const u = t.again();
  u.me.kiPile = ['Water', 'Water'];
  u.play();
  u.pick(u.A.uid);
  u.eq([u.A.ki.length, u.me.kiPile, u.b.state.phase], [4, ['Water'], 'play'], 'only one kind there');
});
check('ki to each of two named yokai', { supply: 'Take a Water ki from your Ki Well and attach it to each of your Ember and Ripple.' }, (t) => {
  t.play();
  t.eq([t.A.ki.length, t.me.bench[0].ki, t.me.bench[1].ki], [4, [], ['Water']], 'ki');
});
check('heal everyone with a kind of ki', { supply: 'Heal 40 damage from each of your yokai that has any Water ki attached.' }, (t) => {
  t.me.bench[0].damage = 50;
  t.fails(() => t.play(), 'nobody hurt has one');
  t.A.damage = 50;
  t.play();
  t.eq([t.A.damage, t.me.bench[0].damage], [10, 50], 'damage');
});
check('heal it all, for all its ki', { supply: 'Heal all damage from 1 of your Ember or Ripple. If you do, discard all ki from that yokai.' }, (t) => {
  t.fails(() => t.play(), 'nobody hurt');
  t.A.damage = 80;
  t.play();
  t.eq([t.A.damage, t.A.ki, t.me.kiPile.length], [0, [], 3], 'damage and ki');
});
check('kiFrom: heal one with enough ki, for some of it', { supply: 'Heal 90 damage from 1 of your Fire yokai that has 2 or more Fire ki attached. If you do, discard 2 Fire ki from that yokai.' }, (t) => {
  t.me.bench[0].damage = 50;
  t.me.bench[0].ki = ['Fire'];
  t.fails(() => t.play(), 'too little ki');
  t.A.damage = 95;
  t.play();
  t.eq([t.A.damage, t.A.ki], [5, ['Water']], 'damage and ki');
});
check('moveDamage to the foe', { supply: "Choose 1 of your Ember or Ripple that has damage on it, and move 40 of its damage to your opponent's Active yokai." }, (t) => {
  t.fails(() => t.play(), 'nobody hurt');
  t.A.damage = 30;
  t.D.damage = 80;
  t.play();
  t.eq([t.A.damage, t.me.points], [0, 1], 'knocked out by it');
});
check('takeBack: to the hand, with its Clear cards', { supply: 'Put 1 of your Fire yokai that has damage on it into your hand.' }, (t) => {
  t.fails(() => t.play(), 'nobody hurt');
  Object.assign(t.A, { damage: 40, clears: ['clear1'], gear: ['hp'] });
  t.play();
  t.eq([t.me.hand, t.me.discard, t.me.kiPile.length, t.b.state.phase], [['fire', 'clear1'], ['test', 'hp'], 3, 'promote'], 'cards, ki, and a new Active');
  t.act({ t: 'promote', player: 0, to: t.me.bench[0].uid });
  t.eq([t.b.state.phase, t.opp.points, t.b.state.turn], ['play', 0, 5], 'my turn goes on');
  const u = t.again();
  u.A.damage = 40;
  u.me.bench = [];
  u.fails(() => u.play(), 'my last yokai');
});
check('takeBack: not a Great Yokai', { supply: 'Put 1 of your Wood yokai in play, except any Great Yokai, into your hand.' }, (t) => {
  t.me.bench[0].card = 'great';
  t.fails(() => t.play(), 'a Great one');
  t.me.bench[1].card = 'other';
  t.play();
  t.eq([t.me.hand, t.me.bench.length], [['other'], 1], 'a plain one');
});
check('takeBack: into the deck, Gear too', { supply: 'Shuffle 1 of your Water yokai in play into your deck.' }, (t) => {
  t.me.bench[1].gear = ['hp'];
  t.play();
  t.eq([t.me.deck.filter((x) => x !== 'item').sort(), t.me.bench.length], [['hp', 'water'], 1], 'deck');
});
check('Gear off all of theirs', { supply: "Discard all Gear from each of your opponent's yokai." }, (t) => {
  t.fails(() => t.play(), 'with none');
  t.D.gear = ['hp'];
  t.opp.bench[0].gear = ['hp'];
  t.A.gear = ['hp'];
  t.play();
  t.eq([t.D.gear, t.opp.bench[0].gear, t.A.gear, t.opp.discard.length], [[], [], ['hp'], 2], 'Gear');
});
check('stripGear to the hand: everyone’s', { supply: "Return all Gear attached to each yokai (both yours and your opponent's) to their owner's hand." }, (t) => {
  t.D.gear = ['hp'];
  t.A.gear = ['hp'];
  t.opp.hand = Array(10).fill('item');
  t.play();
  t.eq([t.me.hand, t.opp.hand.length, t.opp.discard], [['hp'], 10, ['hp']], 'a full hand discards it');
});
check('reveal: the Supply cards in their deck', { supply: 'Your opponent reveals all of the Supply cards in their deck.' }, (t) => {
  t.opp.deck = ['supply', 'item', 'supply', 'fire'];
  t.play();
  const l = t.b.state.log.at(-1);
  t.eq([l.only, l.reveal.cards, t.opp.deck], [0, ['supply', 'supply'], ['supply', 'item', 'supply', 'fire']], 'only I see them, and they stay');
});
check('arrange: the top of my deck, a card for each yokai', { supply: 'For each of your Fire yokai in play, look at that many cards from the top of your deck and put them back in any order.' }, (t) => {
  t.me.deck = ['item', 'fire', 'water'];
  t.play();
  t.eq(t.b.state.choose.cards, ['water', 'fire'], 'the top 2');
  t.pick(1, 0);
  t.eq(t.me.deck, ['item', 'water', 'fire'], 'in my order');
  const u = t.again();
  u.A.card = 'water';
  u.me.deck = ['item', 'fire', 'water'];
  u.play();
  u.eq([u.b.state.phase, u.b.state.log.at(-1).reveal.cards], ['play', ['water']], 'one card: just a look');
});
check('arrange: the top of theirs', { supply: "For each of your Fire yokai in play, look at that many cards from the top of your opponent's deck and put them back in any order." }, (t) => {
  t.opp.deck = ['item', 'fire', 'water'];
  t.play();
  t.pick(1, 0);
  t.eq(t.opp.deck, ['item', 'water', 'fire'], 'their deck');
});
check('take one of the top 3', { supply: 'Look at the top 3 cards of your deck and put 1 of them into your hand. Shuffle the other cards back into your deck.' }, (t) => {
  t.me.deck = ['item', 'supply', 'fire', 'water'];
  t.play();
  t.eq([t.b.state.choose.cards, t.b.state.choose.max], [['water', 'fire', 'supply'], 1], 'shown');
  t.pick(1);
  t.eq([t.me.hand, t.me.deck.slice().sort()], [['fire'], ['item', 'supply', 'water']], 'cards');
});
check('cards from the deck by stage, points, HP and attack', { supply: 'Look at the top 4 cards of your deck and put all Clear I cards you find there into your hand. Shuffle the other cards back into your deck.' }, (t) => {
  t.me.deck = ['clear1', 'clear1', 'clear2', 'item', 'fire'];
  t.play();
  t.eq([t.me.hand, t.me.deck.length], [['clear1'], 4], 'Clear I');
  const deck = ['item', 'fire', 'clear1', 'great', 'ancient', 'heavy'];
  const n = (is) => ((t.me.deck = deck), t.b.count(0, { of: 'cards', side: 'mine', zone: 'deck', is }));
  t.eq([n({ worth: 3 }), n({ worth: 2 }), n({ hp: 90 }), n({ hp: 100 }), n({ ids: ['fire'] }), n({ attack: 'Test Attack' })], [1, 2, 0, 4, 1, 5], 'the filters');
});
check('draw some, put back as many', { supply: 'Put 2 random yokai or Clear cards from your deck into your hand. For each card you put into your hand in this way, choose a yokai or Clear card to shuffle from your hand into your deck.' }, (t) => {
  t.me.hand.push('weak');
  t.me.deck = ['fire', 'water', 'item'];
  t.play();
  t.eq(t.me.hand.length, 3, 'with both');
  t.pick(0);
  t.pick(0);
  t.eq([t.me.hand.length, t.me.deck.length, t.b.state.phase], [1, 3, 'play'], 'after putting 2 back');
});
check('dice, then cards from the discard pile', { supply: 'Roll 3 d6. For each 4–6, put 1 random Water yokai from your discard pile into your hand.' }, (t) => {
  t.me.discard = ['water', 'water', 'water', 'fire'];
  t.dice(4, 1, 5);
  t.play();
  t.eq(t.me.hand, ['water', 'water'], 'hand');
});
check('a roll between two kinds of card', { supply: 'Roll a d6. On 4–6, put a random Item from your deck into your hand. On 1–3, put a random Gear from your deck into your hand.' }, (t) => {
  t.me.deck = ['item', 'hp'];
  t.dice(2);
  t.play();
  t.eq(t.me.hand, ['hp'], 'a failure');
});
check('draw for each Ancient Yokai, both sides', { supply: "Draw a card for each Ancient Yokai in play (both yours and your opponent's)." }, (t) => {
  t.fails(() => t.play(), 'with none');
  t.D.card = t.me.bench[0].card = 'ancient';
  t.play();
  t.eq(t.me.hand.length, 2, 'hand');
});
check('redrawHands', { supply: 'Each player shuffles the cards in their hand into their deck, then draws that many cards.' }, (t) => {
  t.me.hand.push('fire');
  t.opp.hand = ['fire', 'fire', 'fire'];
  t.play();
  t.eq([t.me.hand.length, t.me.deck.length, t.opp.hand.length, t.opp.deck.length], [1, 8, 3, 8], 'as many as before');
});
check('a new hand as big as theirs', { supply: "Shuffle your hand into your deck. Draw a card for each card in your opponent's hand." }, (t) => {
  t.me.hand.push('fire');
  t.opp.hand = ['fire', 'fire', 'fire'];
  t.play();
  t.eq(t.me.hand.length, 3, 'hand');
});
check('yokai from their hand onto their Bench', { supply: "Look at your opponent's hand and put any number of yokai you find there onto your opponent's Bench." }, (t) => {
  t.opp.hand = ['fire', 'item', 'water'];
  t.play();
  t.eq([t.b.state.choose.player, t.b.state.choose.cards, t.b.state.choose.min, t.b.state.choose.max], [0, ['fire', 'water'], 0, 1], 'room for one');
  t.pick(1);
  t.eq([t.opp.bench.map((ip) => ip.card), t.opp.hand], [['other2', 'other2', 'water'], ['fire', 'item']], 'on it');
  t.me.hand = ['test'];
  t.me.supplyUsed = false;
  t.eq(t.b.trainerCheck(0), { problem: 'The Bench is full.' }, 'no room');
});
check('clearSelf on the one picked, by its HP', { supply: 'Choose 1 of your Water yokai with 100 max HP or less. Put a random Clear card that fits it from your deck onto it.' }, (t) => {
  t.me.deck = ['item', 'clear1', 'clear2'];
  t.play();
  t.eq([t.me.bench[1].clears, t.me.deck.length], [['clear1'], 2], 'the next one of its line');
  t.me.hand = ['test'];
  t.me.supplyUsed = false;
  t.fails(() => t.play(), 'now it has 130 HP');
});

check('Gear for a group or a name: who it fits', { gear: 'The Kodai yokai this is on gets +40 HP.' }, (t) => {
  t.fails(() => t.play(t.A.uid), 'not in the group');
  t.b.rules.cards.fire.tags = ['Kodai'];
  t.play(t.A.uid);
  t.eq(t.b.maxHp(t.A), 140, 'HP');
  const u = t.again();
  Object.assign(u.b.rules.cards.test, { needs: { names: ['Ripple'] } });
  u.eq(u.b.trainerCheck(0).targets, [u.me.bench[1].uid], 'by name');
});
check('Gear: power for each point', { gear: "Attacks used by the Ember this is on do +10 damage to your opponent's Active yokai for each point you have gotten." }, (t) => {
  t.play(t.A.uid);
  t.me.points = 2;
  t.attack();
  t.eq(t.D.damage, 50, 'damage');
});
check('Gear: heals at the end of my turn, in the Active spot', { gear: 'At the end of your turn, if the yokai this is on is in the Active spot, heal 10 damage from it.' }, (t) => {
  t.play(t.A.uid);
  t.A.damage = 30;
  t.end();
  t.eq(t.A.damage, 20, 'my turn');
  t.end();
  t.eq(t.A.damage, 20, 'theirs');
});
check('half: heals once, at half HP', { gear: 'At the end of each turn, if the yokai this is on has half its HP or less left, heal 30 damage from it and discard this.' }, (t) => {
  t.play(t.A.uid);
  t.A.damage = 40;
  t.end();
  t.eq([t.A.damage, t.A.gear], [40, ['test']], 'above half');
  t.foe.attack();
  t.eq([t.A.damage, t.A.gear, t.me.discard], [40, [], ['test']], 'below it');
});
check('Gear: their hand loses a card when it is hit', { gear: 'In the Active spot, when an attack damages the Fire yokai this is on, your opponent reveals a random card from their hand and shuffles it into their deck.' }, (t) => {
  t.play(t.A.uid);
  t.end();
  t.opp.hand = ['supply', 'supply'];
  const n = t.opp.hand.length;
  t.foe.attack();
  t.eq([t.opp.hand.length, t.opp.deck.filter((x) => x === 'supply').length], [n - 1, 1], 'hand and deck');
});
check('noDamage on the Bench: attacks and abilities of theirs', { gear: "On the Bench, the yokai this is on takes no damage from your opponent's attacks and abilities." }, (t) => {
  const safe = t.me.bench[0];
  t.play(safe.uid);
  t.b.rules.cards.other.attacks[0].effects = [{ k: 'hitGroup', on: { side: 'theirs', spot: 'bench' }, n: 20 }];
  t.b.rules.cards.other.ability = { id: 'Zap', name: 'Zap', text: '', passive: false, effects: [{ k: 'hitGroup', on: { side: 'theirs' }, n: 10 }] };
  t.end();
  t.act({ t: 'useAbility', target: t.D.uid });
  t.eq([t.A.damage, safe.damage, t.me.bench[1].damage], [10, 0, 10], 'an ability');
  t.foe.attack();
  t.eq([t.A.damage, safe.damage, t.me.bench[1].damage], [40, 0, 30], 'an attack');
  t.b.rules.cards.fire.attacks[0].effects = [{ k: 'hitGroup', on: { side: 'mine', spot: 'bench' }, n: 20 }];
  t.attack();
  t.eq(safe.damage, 20, 'my own attack');
});
check('Gear: cheaper and free retreat, by Clear stage', { gear: 'While the yokai this is on has a Clear II, it has no retreat cost.' }, (t) => {
  t.play(t.A.uid);
  t.eq(t.b.retreatCost(), 1, 'with no Clear II');
  t.A.clears = ['clear2'];
  t.eq(t.b.retreatCost(), 0, 'with one, even with no Clear I');
});
check('Gear: 1 less to retreat', { gear: 'The retreat cost of the Fire yokai this is on is 1 less.' }, (t) => {
  t.play(t.A.uid);
  t.eq(t.b.retreatCost(), 0, 'cost');
});

// ------------------------------------------------------------------ dual types, and the cards of the Man'en set

check('a dual yokai: hits a weakness to either element, and has one weakness of its own', { attack: null, more: { element2: 'Shadow', weakness: 'Water' } }, (t) => {
  t.eq([t.b.elementsOf(t.A), t.b.is(t.A, 'Fire'), t.b.is(t.A, 'Shadow'), t.b.matches(t.A, { element: 'Shadow' }), t.b.is(t.A, 'Water')], [['Fire', 'Shadow'], true, true, true, false], 'its elements');
  t.D.card = 'weak';
  t.b.rules.cards.weak.weakness = 'Shadow';
  t.attack();
  t.eq(t.D.damage, 50, 'weak to the second');
  const u = t.again();
  u.D.card = 'weak';
  u.attack();
  u.eq(u.D.damage, 50, 'weak to the first');
  u.b.rules.cards.weak.element = 'Earth';
  u.foe.attack();
  u.eq(u.A.damage, 30, 'hit by an element it is not weak to');
});
check('a dual Clear card: its yokai is both while it is the newest', { clear: null, more: { element2: 'Shadow' } }, (t) => {
  t.eq(t.b.elementsOf(t.A), ['Fire'], 'before');
  t.A.clears = ['test'];
  t.eq(t.b.elementsOf(t.A), ['Fire', 'Shadow'], 'with it');
  t.A.clears = ['test', 'clear2'];
  t.eq(t.b.elementsOf(t.A), ['Fire'], 'under another');
});
check('a dual yokai: cards that name either element find it', { item: 'Put a random Shadow yokai from your deck into your hand.' }, (t) => {
  t.b.rules.cards.fire.element2 = 'Shadow';
  t.b.def('test').effects = [{ k: 'drawYokai', element: 'Shadow' }];
  t.me.deck = ['item', 'water', 'fire', 'item'];
  t.play();
  t.eq(t.me.hand, ['fire'], 'hand');
});
check('a condition only if it moved up from the Bench this turn', { attack: "If this yokai moved from your Bench to the Active spot this turn, your opponent's Active yokai is now Paralyzed." }, (t) => {
  t.A.movedTurn = 5;
  t.attack();
  t.eq(t.D.conditions, ['paralyzed'], 'it moved');
  const u = t.again();
  u.attack();
  u.eq(u.D.conditions, [], 'it was there already');
});
check('draw, both players', { attack: 'Each player draws a card.', damage: null }, (t) => {
  t.attack();
  // The opponent's turn has started, with its own draw.
  t.eq([t.me.hand.length, t.opp.hand.length, t.D.damage], [1, 2, 0], 'hands');
});
check('damage for each Item, Supply, Gear or Realm card in their hand', { attack: "Look at your opponent's hand, and this attack does 40 damage for each Item, Supply, Gear or Realm card you find there.", damage: '40x' }, (t) => {
  t.opp.hand = ['item', 'supply', 'fire', 'clear1'];
  t.D.card = 'great';
  t.attack();
  t.eq(t.D.damage, 80, 'damage');
  t.eq(t.b.state.log.filter((l) => l.reveal).map((l) => l.only), [0], 'only I see it');
  const u = t.again();
  u.opp.hand = ['fire'];
  u.attack();
  u.eq(u.D.damage, 0, 'none there');
});
check('noPoints for all of mine on their next turn', { attack: "During your opponent's next turn, they can't get any points." }, (t) => {
  t.A.damage = 90;
  t.attack();
  t.foe.attack();
  t.eq([t.opp.points, t.me.active], [0, null], 'knocked out for nothing');
  const u = t.again();
  u.attack();
  u.foe.attack();
  u.end();
  u.A.damage = 90;
  u.foe.attack();
  u.eq(u.opp.points, 1, 'the turn after that');
});
check('the defending yokai is knocked out at the end of their next turn', { attack: "Discard all ki from this yokai. At the end of your opponent's next turn, the defending yokai is knocked out.", damage: null }, (t) => {
  const { D } = t;
  t.attack();
  t.eq([t.A.ki, t.me.points], [[], 0], 'not yet');
  t.end();
  t.eq([t.me.points, t.opp.active === D], [1, false], 'then');
  const u = t.again();
  const away = u.D;
  u.attack();
  u.act({ t: 'retreat', to: u.opp.bench[0].uid });
  u.end();
  u.eq([u.me.points, u.opp.bench.includes(away)], [0, true], 'it got away');
});
check('lockGear: neither player, from anywhere in play', { ability: 'Neither player can attach any Gear from their hand.' }, (t) => {
  t.swap();
  t.me.hand = ['hp'];
  t.opp.hand = ['hp'];
  t.eq('problem' in t.b.trainerCheck(0), true, 'mine');
  t.end();
  t.eq('problem' in t.b.trainerCheck(0), true, 'theirs');
  t.me.bench = [];
  t.eq('problem' in t.b.trainerCheck(0), false, 'once it is gone');
});
check('pileKi: 2 to a named Active', { item: 'Attach 2 Water ki from your discard pile to your Active Ember.' }, (t) => {
  t.me.kiPile = ['Water', 'Wood', 'Water', 'Water'];
  t.A.ki = [];
  t.play();
  t.eq([t.A.ki, t.me.kiPile.length], [['Water', 'Water'], 2], 'ki');
  const u = t.again();
  u.me.kiPile = ['Water'];
  u.me.active.card = 'fire2';
  u.fails(() => u.play(), 'another yokai in the Active spot');
  const v = t.again();
  v.me.kiPile = ['Wood'];
  v.fails(() => v.play(), 'no Water ki there');
});
check('a boost on a roll, for named yokai with a Clear I', { supply: "Roll a d6. On 4–6, during this turn, attacks used by your Ember or Ripple with a Clear I do +100 damage to your opponent's Active yokai." }, (t) => {
  const power = (u) => u.b.attackPower(u.A, { id: 'x' });
  t.A.clears = ['clear1'];
  t.dice(4);
  t.play();
  t.eq(power(t), 100, 'a success');
  t.A.clears = ['clear1', 'clear2'];
  t.eq(power(t), 0, 'with a Clear II');
  t.A.clears = [];
  t.eq(power(t), 0, 'with no Clear card');
  const u = t.again();
  u.A.clears = ['clear1'];
  u.dice(3);
  u.play();
  u.eq(power(u), 0, 'a failure');
});
check('Gear that hits back after a big hit, then goes', { gear: "In the Active spot, when an attack does 120 or more damage to the yokai this is on, do 80 damage to the attacker. Discard this at the end of your opponent's turn." }, (t) => {
  t.b.rules.cards.other.attacks[0].damage = 120;
  t.b.rules.cards.fire.hp = 200;
  t.play(t.A.uid);
  t.end();
  t.foe.attack();
  t.eq([t.D.damage, t.A.gear, t.me.discard.includes('test')], [80, [], true], '120');
  const u = t.again();
  u.b.rules.cards.other.attacks[0].damage = 110;
  u.b.rules.cards.fire.hp = 200;
  u.play(u.A.uid);
  u.end();
  u.foe.attack();
  u.eq([u.D.damage, u.A.gear], [0, []], '110');
});
check('a Realm that keeps both Benches safe', { realm: "Benched yokai in play (both yours and your opponent's) take no damage from the other player's attacks and abilities." }, (t) => {
  t.b.rules.cards.fire.attacks[0].effects = [{ k: 'hitGroup', on: { side: 'theirs', spot: 'bench' }, n: 20 }, { k: 'hitGroup', on: { side: 'mine', spot: 'bench' }, n: 10 }];
  t.play();
  t.attack();
  t.eq([t.D.damage, t.opp.bench.map((x) => x.damage), t.me.bench.map((x) => x.damage)], [30, [0, 0], [10, 10]], 'theirs is safe; my own attack still hurts mine');
});

check('Scouting: 1 of the top 5, once, when it goes on the Bench', { ability: 'When you put this yokai on your Bench, you may look at the top 5 cards of your deck and put 1 of them into your hand. Shuffle the other cards back into your deck.' }, (t) => {
  t.me.hand = ['test'];
  t.me.deck = ['fire', 'item', 'item', 'item', 'water', 'item'];
  t.act({ t: 'playYokai', hand: 0 });
  const { cards } = t.b.state.choose;
  t.eq([cards.length, cards.includes('fire')], [5, false], 'the top 5');
  t.pick(cards.indexOf('water'));
  t.eq([t.me.hand, t.me.deck.length, t.b.state.phase], [['water'], 5, 'play'], 'state');
});
check('Shell: only while behind on points', { ability: 'If you have fewer points than your opponent, this yokai takes -20 damage from attacks.' }, (t) => {
  const armor = (mine, theirs) => {
    Object.assign(t.me, { points: mine });
    Object.assign(t.opp, { points: theirs });
    return t.b.armor(t.A, t.D);
  };
  t.eq([armor(0, 1), armor(1, 1), armor(2, 1), armor(0, 0)], [20, 0, 0, 0], 'behind, level, ahead, at the start');
});
check('Executioner: more damage at 50 HP or less left', { attack: "If your opponent's Active yokai's remaining HP is 50 or less, this attack does 20 more damage." }, (t) => {
  const hit = (left) => {
    const u = t.again();
    u.b.rules.cards.other.hp = 200;
    u.D.damage = 200 - left;
    u.attack();
    return u.D.damage - (200 - left);
  };
  const [full, more] = [hit(60), hit(50)];
  t.eq(more - full, 20, '60 and 50 left');
});
check('Preparation: +40 next turn, and the NPC does it once', { attack: "During your next turn, this yokai's attacks do +40 damage." }, (t) => {
  t.attack();
  t.eq(t.b.attackPower(t.A, { id: 'x' }), 0, "the opponent's turn");
  t.end();
  t.eq(t.b.attackPower(t.A, { id: 'x' }), 40, 'my next turn');
  t.end();
  t.end();
  t.eq(t.b.attackPower(t.A, { id: 'x' }), 0, 'the turn after');
  const u = t.again();
  const { attacks } = u.b.rules.cards.test;
  attacks[0].damage = 0;
  attacks.push({ id: 'Poke', name: 'Poke', cost: ['Fire'], damage: 10, text: '', effects: [] });
  u.b.rules.cards.other.hp = 200;
  u.me.ki = null;
  u.eq(u.npcAction(), { t: 'attack', index: 0 }, 'ready first');
  u.attack();
  u.end();
  Object.assign(u.me, { ki: null, hand: [] });
  u.eq(u.npcAction(), { t: 'attack', index: 1 }, 'then the attack');
});
check("Guardian: from the Bench, for the Active, and two don't add up", { ability: "On the Bench, your Active yokai takes -10 damage from attacks. This effect doesn't stack." }, (t) => {
  t.eq(t.b.armor(t.A, t.D), 0, 'in the Active spot');
  t.swap();
  t.eq([t.b.armor(t.me.active, t.D), t.b.armor(t.A, t.D)], [10, 0], 'on the Bench');
  t.me.bench[1].card = 'test';
  t.eq(t.b.armor(t.me.active, t.D), 10, 'two of them');
});

// ------------------------------------------------------------------ temporary ki

/** Gives a yokai temporary ki, as the rules do. */
const temps = (ip, ...ki) => Object.assign(ip, { ki: [...ip.ki, ...ki], tempKi: ki.length });
const SPARK = "Once during your turn, you may attach a temporary Fire ki to this yokai. It's gone at the end of the turn.";

check('temporary ki: pays for an attack, and is gone after it', { ability: SPARK }, (t) => {
  t.A.ki = [];
  t.use();
  t.eq([t.A.ki, t.A.tempKi], [['Fire'], 1], 'on it');
  t.attack();
  t.eq([t.A.ki, t.A.tempKi, t.me.kiPile], [[], undefined, []], 'after the attack');
});
check('temporary ki: gone when not used, and other ki stays', { ability: SPARK }, (t) => {
  t.A.ki = ['Fire', 'Water'];
  t.use();
  t.me.ki = 'Wood';
  t.act({ t: 'attachKi', target: t.A.uid });
  t.eq([t.A.ki, t.A.tempKi], [['Fire', 'Water', 'Wood', 'Fire'], 1], 'the ki from the Ki Well goes before it');
  t.end();
  t.eq([t.A.ki, t.A.tempKi, t.me.kiPile], [['Fire', 'Water', 'Wood'], undefined, []], 'the end of the turn');
});
check('temporary ki: an Item for the Active yokai, not a ki from the Ki Well', { item: "Attach 2 temporary Water ki to your Active yokai. They're gone at the end of the turn." }, (t) => {
  t.A.ki = [];
  t.play();
  t.eq([t.A.ki, t.A.tempKi, t.me.bench[0].ki], [['Water', 'Water'], 2, []], 'ki');
});
check('temporary ki: a retreat takes it first, and it is not in the discard pile', { ability: 'Once during your turn, you may draw a card.' }, (t) => {
  t.A.ki = ['Fire', 'Water'];
  temps(t.A, 'Wood');
  t.b.rules.cards.test.retreat = 2;
  t.act({ t: 'retreat', to: t.me.bench[0].uid });
  t.eq([t.A.ki, t.A.tempKi, t.me.kiPile], [['Fire'], undefined, ['Water']], 'a cost of 2');
});
check('temporary ki: an attack that discards ki takes it first', { attack: 'Discard a Fire ki from this yokai.' }, (t) => {
  t.A.ki = ['Fire', 'Fire', 'Fire'];
  temps(t.A, 'Fire');
  t.attack();
  t.eq([t.A.ki.length, t.me.kiPile], [3, []], 'only the temporary one');
});
check('temporary ki: an attack that discards all ki', { attack: 'Discard all ki from this yokai.' }, (t) => {
  t.A.ki = ['Fire', 'Fire', 'Fire'];
  temps(t.A, 'Fire');
  t.attack();
  t.eq([t.A.ki, t.A.tempKi, t.me.kiPile], [[], undefined, ['Fire', 'Fire', 'Fire']], 'ki');
});
check('temporary ki: still temporary on the yokai it moves to', { ability: [{ k: 'gatherKi', on: { side: 'mine', spot: 'bench' }, to: 'self' }] }, (t) => {
  const B = t.me.bench[0];
  t.A.ki = ['Water'];
  B.ki = ['Wood'];
  temps(B, 'Fire');
  t.use();
  t.eq([t.A.ki, t.A.tempKi, B.ki, B.tempKi], [['Water', 'Wood', 'Fire'], 1, [], undefined], 'moved');
  t.end();
  t.eq(t.A.ki, ['Water', 'Wood'], 'the end of the turn');
});
check('temporary ki: the NPC takes it only for an attack this turn', { ability: SPARK }, (t) => {
  const { attacks } = t.b.rules.cards.test;
  attacks[0].cost = ['Fire', 'Fire'];
  attacks[0].damage = 40;
  t.me.ki = null;
  t.A.ki = ['Fire'];
  t.eq(t.npcAction().t, 'useAbility', 'one short');
  t.A.ki = [];
  t.eq(t.npcAction().t, 'endTurn', 'two short');
  t.A.ki = ['Fire', 'Fire'];
  t.eq(t.npcAction().t, 'attack', 'none short');
  t.A.ki = ['Fire'];
  t.A.conditions = ['asleep'];
  t.eq(t.npcAction().t === 'useAbility', false, 'asleep');
});

// ------------------------------------------------------------------ what a Clear card does to the ability under it

const MEND = { id: 'Mend', name: 'Mend', text: '', effects: [{ k: 'healEach', n: 20 }] };
const DRAW = { id: 'Draw', name: 'Draw', text: '', effects: [{ k: 'draw', n: 1 }] };
const WARD = { id: 'Ward', name: 'Ward', text: '', passive: true, effects: [{ k: 'armor', n: 10 }] };
const DRAWS = 'Once during your turn, you may draw a card.';
const namesOn = (t, ip = t.A) => t.b.abilitiesOf(ip).map((a) => a.ability.name);
/** Gives a Clear card in play this ability and change. */
const clearIs = (t, id, ability, abilityChange) => Object.assign(t.b.rules.cards[id], { ability, abilityChange });

check('abilityChange: adds, replaces, unchanged, removes, and what it is when left out', { ability: DRAWS }, (t) => {
  t.A.clears = ['clear1'];
  const with1 = (ability, change) => (clearIs(t, 'clear1', ability, change), namesOn(t));
  t.eq(with1(MEND, 'adds'), ['Mend', 'Test Ability'], 'adds: the newest first');
  t.eq(with1(MEND, 'replaces'), ['Mend'], 'replaces');
  t.eq(with1(MEND, undefined), ['Mend'], 'left out, with an ability');
  t.eq(with1(undefined, 'unchanged'), ['Test Ability'], 'unchanged');
  t.eq(with1(undefined, undefined), ['Test Ability'], 'left out, with none');
  t.eq(with1(undefined, 'removes'), [], 'removes');
  t.eq([t.b.abilityOf(t.A) ?? null, t.b.matches(t.A, { ability: true }), 'problem' in t.b.abilityCheck(t.A)], [null, false, true], 'nothing left to use');
});
check('abilityChange: a Clear II goes by what the Clear I left', { ability: DRAWS }, (t) => {
  t.A.clears = ['clear1', 'clear2'];
  const both = (one, two) => (clearIs(t, 'clear1', ...one), clearIs(t, 'clear2', ...two), namesOn(t));
  t.eq(both([MEND, 'adds'], [WARD, 'adds']), ['Ward', 'Mend', 'Test Ability'], 'adds twice');
  t.eq(both([MEND, 'adds'], [WARD, 'replaces']), ['Ward'], 'replaces both');
  t.eq(both([undefined, 'removes'], [WARD, 'adds']), ['Ward'], 'adds to nothing');
  t.eq(both([MEND, 'adds'], [undefined, 'removes']), [], 'removes both');
  t.eq(both([MEND, 'replaces'], [undefined, 'unchanged']), ['Mend'], 'unchanged keeps the Clear I ability');
});
check('abilityChange adds: each ability once a turn, and again next turn', { ability: DRAWS }, (t) => {
  t.A.clears = ['clear1'];
  clearIs(t, 'clear1', MEND, 'adds');
  t.A.damage = 30;
  const can = () => ['clear1', 'test'].map((card) => !('problem' in t.b.abilityCheck(t.A, card)));
  t.eq(can(), [true, true], 'both ready');
  t.act({ t: 'useAbility', target: t.A.uid, card: 'test' });
  t.eq([t.me.hand.length, t.A.damage, can()], [1, 30, [true, false]], 'its own, by its card');
  t.fails(() => t.act({ t: 'useAbility', target: t.A.uid, card: 'test' }), 'the same one twice');
  t.fails(() => t.act({ t: 'useAbility', target: t.A.uid, card: 'clear2' }), 'one it does not have');
  t.act({ t: 'useAbility', target: t.A.uid });
  t.eq([t.me.hand.length, t.A.damage, can()], [1, 10, [false, false]], "the Clear card's: the newest, if none is named");
  t.end();
  t.end();
  t.eq(can(), [true, true], 'next turn');
});
check('abilityChange adds: used before the Clear card went on', { ability: DRAWS }, (t) => {
  t.A.damage = 30;
  t.act({ t: 'useAbility', target: t.A.uid });
  t.A.clears = ['clear1'];
  const used = () => t.b.abilitiesOf(t.A).map((a) => 'problem' in t.b.abilityCheck(t.A, a.card));
  clearIs(t, 'clear1', MEND, 'adds');
  t.eq(used(), [false, true], 'the added one is still to use');
  clearIs(t, 'clear1', MEND, 'replaces');
  t.eq(used(), [true], 'a replaced one gives no second go');
});
check('abilityChange adds: always-on ones add up, and are switched off together', { attack: null }, (t) => {
  t.b.rules.cards.other.ability = WARD;
  t.D.clears = ['clear1'];
  clearIs(t, 'clear1', { ...WARD, id: 'Shell', name: 'Shell', effects: [{ k: 'armor', n: 10 }] }, 'adds');
  t.eq([t.b.matches(t.D, { otherAbility: 'Ward' }), t.b.matches(t.D, { otherAbility: 'Nothing' })], [true, true], 'has one other than Ward');
  t.D.lasting = [{ from: 0, until: null, effects: [{ k: 'noAbility' }], card: 'test' }];
  t.eq(namesOn(t, t.D), [], 'both off');
  delete t.D.lasting;
  t.attack();
  t.eq(t.D.damage, 10, '30, less 10 twice');
});
check('abilityChange adds: the NPC uses both', { ability: DRAWS }, (t) => {
  t.A.clears = ['clear1'];
  clearIs(t, 'clear1', MEND, 'adds');
  t.A.damage = 30;
  t.me.ki = null;
  const used = [];
  for (let i = 0; i < 2; i++) {
    const a = t.npcAction();
    if (a.t !== 'useAbility') throw new Error(`it did ${a.t}`);
    used.push(a.card);
    t.act(a);
  }
  t.eq(used.sort(), ['clear1', 'test'], 'one after the other');
});
check('abilityChange: read from the card, with its words on it', { clear: null, more: { ability: { name: 'Second Draw', text: DRAWS }, abilityChange: 'adds' } }, (t) => {
  t.act({ t: 'playClear', hand: 0, target: t.A.uid });
  const d = t.b.def('test');
  t.eq([d.abilityChange, d.ability.text], ['adds', `${DRAWS} This yokai also keeps the ability it had.`], 'adds');
  t.eq(namesOn(t), ['Second Draw'], 'on a yokai with none');
});
check('abilityChange removes: read from the card, with its words on it', { clear: null, more: { abilityChange: 'removes' } }, (t) => {
  t.b.rules.cards.fire.ability = DRAW;
  t.eq(namesOn(t), ['Draw'], 'before');
  t.act({ t: 'playClear', hand: 0, target: t.A.uid });
  t.eq([namesOn(t), t.b.def('test').attacks[0].text], [[], 'This yokai loses the ability it had.'], 'after');
});

// ------------------------------------------------------------------ dice of our own: Daruma, Kept, Chinchirorin, Kitsune, Tanuki, Candle

const DARUMA = "Roll a d6. On 1–4, paint 1 of the daruma's eyes. On 5–6, or instead of rolling when both eyes are painted, this attack does 50 more damage, and both eyes are blank again.";
check('daruma: a miss paints an eye, and with two the next one cannot miss', { attack: DARUMA, damage: '10+' }, (t) => {
  const eyes = () => Object.values(t.A.eyes ?? {})[0];
  t.dice(5);
  t.attack();
  t.eq([t.D.damage, eyes()], [60, 0], 'a 5');
  const u = t.again();
  const painted = () => Object.values(u.A.eyes)[0];
  const got = [];
  for (const face of [1, 4, null]) {
    u.D.damage = 0;
    if (face) u.dice(face);
    u.attack();
    got.push([u.D.damage, painted()]);
    if (!face) u.eq(u.b.state.log.findLast((l) => l.rolls).rolls[0].sure, true, 'the sure hit is not rolled');
    u.A.damage = 0;
    u.foe.attack();
    u.A.damage = 0;
  }
  u.eq(got, [[10, 1], [10, 2], [60, 0]], 'two misses, then a hit, and blank eyes');
});
check('daruma: the eyes go when its Clear card comes off', { clear: DARUMA, damage: '10+' }, (t) => {
  const [atk] = t.b.rules.cards.test.attacks;
  t.b.rules.cards.other.attacks[0].effects = [{ k: 'returnNewestClear' }];
  t.A.clears = ['test'];
  t.A.eyes = { [atk.id]: 2 };
  t.end();
  t.foe.attack();
  t.eq([t.A.clears, t.A.eyes], [[], {}], 'off');
});

const KEEP = "Roll a d6 and keep it on the mat. Once, after you roll any d6 for an attack or a card, you may use the kept die in place of 1 of them. You can keep only 1 die at a time.";
/** My attack, with a kept die and these effects. */
const keeping = (t, kept, effects) => {
  t.me.kept = kept;
  t.me.keptReady = true;
  t.b.rules.cards.fire.attacks[0].effects = effects;
};
const HIT = { k: 'onRoll', roll: { die: 'd6', min: 4, max: 6 }, then: [{ k: 'bonus', n: 40 }] };
check('keepDie: rolled and kept, one at a time', { item: KEEP }, (t) => {
  t.dice(6);
  t.play();
  t.eq([t.me.kept, t.b.state.phase], [6, 'play'], 'kept');
  t.me.hand = ['test'];
  t.dice(2);
  t.play();
  t.eq([t.me.kept, t.b.state.phase], [2, 'play'], 'a new one takes its place, and is not one it can be swapped for');
});
check('keepDie: used once in place of a d6, or not', { item: KEEP }, (t) => {
  keeping(t, 6, [HIT]);
  t.dice(2);
  t.attack();
  const roll = t.b.state.log.findLast((l) => l.rolls).rolls[0];
  t.eq([t.b.state.players[1].active.damage, t.b.state.players[0].kept, t.b.state.players[0].keptReady, roll.faces, roll.kept, t.b.state.current], [70, undefined, undefined, [6], 0, 1], 'used, without asking');
  t.eq(t.b.state.log.filter((l) => l.rolls).slice(-2).map((l) => l.rolls[0].faces), [[2], [6]], 'the first roll is shown too');
  const u = t.again();
  keeping(u, 6, [HIT]);
  u.act({ t: 'readyKept', on: false });
  u.dice(2);
  u.attack();
  u.eq([u.b.state.players[1].active.damage, u.b.state.players[0].kept, u.b.state.current], [30, 6, 1], 'not ready: kept for later, and not asked');
  const v = t.again();
  keeping(v, 6, [{ ...HIT, roll: { die: 'd8', min: 5, max: 8 } }]);
  v.diceOf('d8', 2);
  v.attack();
  v.eq([v.b.state.current, v.me.kept], [1, 6], 'a d8: still kept');
});
check('keepDie: the other dice stay as they were, and the ones after them are new', { item: KEEP }, (t) => {
  keeping(t, 5, [{ k: 'perRoll', dice: 3, roll: { die: 'd6', min: 4, max: 6 }, per: 20 }]);
  t.dice(1, 4, 2);
  t.attack();
  t.eq([t.b.state.players[1].active.damage, t.b.state.log.findLast((l) => l.rolls).rolls[0].faces], [40, [5, 4, 2]], 'only the first that missed');
  // Two different futures after the same roll: rolling on doesn't follow the old one.
  const ends = new Set();
  for (const rng of [11, 222, 3333, 44444, 555555, 6666666]) {
    const u = t.again();
    keeping(u, 6, [{ k: 'rollUntilFail', roll: { die: 'd6', min: 4, max: 6 }, per: 20 }]);
    u.dice(1);
    u.b.state.rng = rng;
    u.attack();
    ends.add(u.b.state.players[1].active?.damage ?? 'out');
  }
  if (ends.size < 2) throw new Error('the dice after a swap are always the same');
});
check('keepDie: only used when it would help', { item: KEEP }, (t) => {
  const used = (kept, dice, effect) => {
    const u = t.again();
    keeping(u, kept, [effect]);
    u.dice(...dice);
    u.attack();
    return u.b.state.players[0].kept === undefined;
  };
  const both = { k: 'allRoll', roll: { die: 'd6', min: 4, max: 6 }, dice: 2, n: 40 };
  const count = { k: 'eachRoll', roll: { die: 'd6', min: 4, max: 6 }, dice: 3, by: [[], [], [{ k: 'bonus', n: 20 }], [{ k: 'bonus', n: 50 }]] };
  const table = { k: 'rollTable', die: 'd6', bands: [{ roll: { die: 'd6', min: 1, max: 3 }, then: [{ k: 'selfDamage', n: 20 }] }, { roll: { die: 'd6', min: 4, max: 6 }, then: [{ k: 'bonus', n: 20 }] }] };
  const versus = { k: 'contest', die: 'd6', then: [{ k: 'bonus', n: 20 }] };
  const each = { k: 'perRoll', dice: 3, roll: { die: 'd6', min: 4, max: 6 }, per: 20 };
  t.eq([used(6, [4], HIT), used(2, [5], HIT), used(2, [1], HIT), used(6, [3], HIT)], [false, false, false, true], 'one die: a hit, a hit, no use, a miss');
  t.eq([used(6, [1, 2], both), used(6, [1, 5], both), used(6, [4, 5], both)], [false, true, false], 'both dice: only when one is missing');
  t.eq([used(6, [4, 5, 6], each), used(3, [1, 2, 6], each), used(6, [4, 2, 6], each)], [false, false, true], 'each die');
  t.eq([used(6, [1, 2, 3], count), used(6, [1, 2, 5], count), used(6, [2, 5, 6], count)], [false, true, true], 'for 2 or 3 of them: when 1 more counts');
  t.eq([used(6, [2], table), used(3, [2], table), used(1, [5], table)], [true, false, false], 'a table: only for a better band');
  t.eq([used(6, [2, 5], versus), used(3, [2, 5], versus), used(6, [5, 2], versus)], [true, false, false], 'against their die');
});
check('keepDie: the NPC turns a miss into a hit, and saves it otherwise', { item: KEEP }, (t) => {
  for (const [kept, rolled, damage, left] of [[6, 2, 70, undefined], [2, 1, 30, 2], [6, 4, 70, 6]]) {
    const u = t.again();
    keeping(u, kept, [HIT]);
    delete u.me.keptReady;
    u.npc();
    u.eq(u.b.state.players[0].keptReady, true, 'always ready');
    u.dice(rolled);
    u.attack();
    u.eq([u.b.state.players[1].active.damage, u.b.state.players[0].kept], [damage, left], `kept ${kept}, rolled ${rolled}`);
  }
});

const CHINCHIRORIN = "Roll 3 d6, up to 3 times; stop when you like. Only the last roll counts. Pair: 10 damage times the third die. Three of a kind or 4-5-6: 100 damage. 1-2-3: no damage, and this yokai does 30 damage to itself. Anything else: no damage.";
check('chinchirorin, pushedDamage: every hand', { attack: CHINCHIRORIN, damage: '10x' }, (t) => {
  for (const [dice, hand, damage, self] of [[[2, 5, 2], 'pair', 50, 0], [[3, 3, 3], 'triple', 100, 0], [[6, 4, 5], '456', 100, 0], [[3, 1, 2], '123', 0, 30]]) {
    const u = t.again();
    // Room for 100 damage.
    u.D.clears = ['clear1'];
    u.dice(...dice);
    u.attack();
    if (hand === 'pair') {
      u.eq(u.b.state.choose.options, ['Stop: 50 damage', 'Roll again (2 left)'], 'asked');
      u.pick(0);
    }
    const roll = u.b.state.log.findLast((l) => l.rolls).rolls[0];
    u.eq([u.D.damage, u.A.damage, roll.hand, u.b.state.current], [damage, self, hand, 1], dice.join('-'));
  }
});
check('chinchirorin: only the last roll counts, and no hand rolls on by itself', { attack: CHINCHIRORIN, damage: '10x' }, (t) => {
  t.dice(2, 2, 1, 6, 6, 4);
  t.attack();
  t.pick(1);
  t.eq(t.b.state.choose.options, ['Stop: 40 damage', 'Roll again (1 left)'], 'the second roll');
  t.pick(0);
  t.eq(t.D.damage, 40, 'the second roll\'s damage');
  // Three times nothing: no question, no damage.
  for (let seed = 1; ; seed++) {
    if (seed > 500) throw new Error('no seed rolls nothing three times');
    const u = t.again();
    const before = u.b.state.log.length;
    u.b.state.rng = seed;
    u.attack();
    const hands = u.b.state.log.slice(before).flatMap((l) => l.rolls ?? []).map((r) => r.hand);
    if (hands.join() !== 'none,none,none') continue;
    u.eq([u.D.damage, u.A.damage, u.b.state.current], [0, 0, 1], 'three times nothing');
    break;
  }
});
check('chinchirorin: the kept die makes a hand', { attack: CHINCHIRORIN, damage: '10x' }, (t) => {
  t.D.clears = ['clear1'];
  const u = t.again();
  u.me.kept = 4;
  u.dice(1, 5, 6);
  u.attack();
  u.eq([u.me.kept, u.b.state.log.filter((l) => l.rolls).length > 1], [4, true], 'not ready: rolls on by itself');
  Object.assign(t.me, { kept: 4, keptReady: true });
  t.dice(1, 5, 6);
  t.attack();
  t.eq(t.b.state.choose.options, ['Roll again (2 left)', 'Use the kept 4 in place of the 1: 100 damage'], 'asked');
  t.npc();
  t.eq([t.D.damage, t.me.kept, t.b.state.current], [100, undefined, 1], 'the NPC takes 4-5-6');
});

const TWO_FACED = "Roll the Kitsune Die (0, 10, 20, 20, 30, 40). You may turn it upside down. This attack does the top number's damage, and heals the bottom number's damage from this yokai.";
check('twoFaced, bank: either way up, one side hurts and the other heals', { attack: TWO_FACED, damage: '10x' }, (t) => {
  for (const [face, pick, damage, healed] of [[6, 0, 40, 0], [6, 1, 0, 40], [2, 0, 10, 30], [2, 1, 30, 10], [3, null, 20, 20]]) {
    const u = t.again();
    u.A.damage = 50;
    u.dice(face);
    u.attack();
    if (pick !== null) u.pick(pick);
    u.eq([u.D.damage, 50 - u.A.damage, u.b.state.current], [damage, healed, 1], `a ${face}, option ${pick}`);
  }
  for (const [face, damage, turned] of [[6, 40, false], [1, 40, true], [2, 30, true], [5, 30, false]]) {
    const u = t.again();
    u.dice(face);
    u.attack();
    u.eq([u.D.damage, u.b.state.current, u.b.state.log.some((l) => l.rolls?.[0].turned)], [damage, 1, turned], `nothing to heal, a ${face}: not asked`);
  }
});
check('bank: null does nothing', { attack: [{ k: 'first', then: [{ k: 'bank', n: null }] }, { k: 'pushedDamage' }] }, (t) => {
  t.attack();
  t.eq(t.D.damage, 0, 'damage');
});

const TANUKI = "The Tanuki Die turns into the last die your opponent rolled (or a d6). Roll it. If it lands on its highest number, this attack does 10 times that number more damage. Special dice do what they usually do.";
check('tanukiDie: the last die the opponent rolled', { attack: TANUKI, damage: '10+' }, (t) => {
  t.dice(6);
  t.attack();
  t.eq(t.D.damage, 70, 'a d6 when they rolled nothing: 10 + 60');
  for (const [die, face, damage] of [['d4', 4, 50], ['d4', 3, 10], ['d20', 20, 210]]) {
    const u = t.again();
    u.D.card = 'great';
    u.opp.lastDie = { die };
    u.diceOf(die, face);
    u.attack();
    u.eq((u.b.state.log.find((l) => l.text.includes(' takes ')) ?? { text: '' }).text.match(/\d+/)[0], String(damage), `${die}, ${face}`);
  }
  // Remembered when they roll it.
  const v = t.again();
  v.b.rules.cards.other.attacks[0].effects = [{ ...HIT, roll: { die: 'd10', min: 6, max: 10 } }];
  v.end();
  v.foe.attack();
  v.eq(v.opp.lastDie, { die: 'd10' }, 'their d10');
});
check('tanukiDie: special dice do their own thing', { attack: TANUKI, damage: '10+' }, (t) => {
  const seen = (lastDie, face) => {
    const u = t.again();
    u.A.damage = 50;
    u.opp.lastDie = lastDie;
    u.diceOf(lastDie.die, face);
    u.attack();
    return [u.D.damage, u.D.conditions, u.A.ki.length, 50 - u.A.damage];
  };
  t.eq(seen({ die: 'd4', conditions: ['slowed', 'slowed', 'slowed', 'poisoned'] }, 4), [20, ['poisoned'], 3, 0], 'a condition (and poison at the checkup)');
  t.eq(seen({ die: 'd4', elements: ['Fire', 'Fire', 'Fire', 'Water'] }, 4), [10, [], 4, 0], 'a ki');
  t.eq(seen({ die: 'd6', amounts: [10, 10, 10, 10, 10, 30] }, 6), [40, [], 3, 0], 'a Weighted Die');
  t.eq(seen({ die: 'd6', twoFaced: [0, 10, 20, 20, 30, 40] }, 5), [40, [], 3, 10], 'a Kitsune Die');
});

const CANDLE = "If no Candle Die is lit, light one (d12). At the end of each player's turn, starting with your opponent's next, that player rolls it. On a 1, it goes out, and their Active yokai takes 60 damage. Otherwise it becomes the next smaller die, down to a d4.";
check('candle: rolled at the end of each turn after it is lit, one size smaller each time', { attack: CANDLE, damage: '20' }, (t) => {
  const s = t.b.state;
  const before = s.log.length;
  t.attack();
  t.eq([t.D.damage, s.candle, s.log.slice(before).some((l) => l.rolls)], [20, { die: 'd12', n: 60, lit: 5 }, false], 'lit, not rolled yet');
  t.diceOf('d12', 7);
  t.end();
  t.eq([s.candle.die, s.log.findLast((l) => l.rolls).rolls[0].who], ['d10', 1], 'their turn, their roll');
  t.diceOf('d10', 2);
  t.attack();
  t.eq([s.candle.die, s.candle.lit], ['d8', 5], 'mine, and lighting it again does nothing');
  s.candle.die = 'd4';
  t.diceOf('d4', 3);
  t.end();
  t.eq(s.candle.die, 'd4', 'a d4 stays a d4');
});
check('candle, candleProof: a 1 burns the Active of whoever rolled it, but not this yokai', { ability: 'This yokai takes no damage from the Candle Die.' }, (t) => {
  const lit = (u) => {
    u.b.state.candle = { die: 'd4', n: 60, lit: 1 };
    u.diceOf('d4', 1);
  };
  lit(t);
  t.end();
  t.eq([t.A.damage, t.b.state.candle], [0, undefined], 'its own side');
  lit(t);
  t.end();
  t.eq([t.D.damage, t.A.damage], [60, 0], 'the other side');
  const u = t.again();
  u.A.card = 'fire';
  u.A.damage = 50;
  lit(u);
  u.end();
  u.eq([u.opp.points, u.me.active], [1, null], 'it can knock out');
});

// ------------------------------------------------------------------ omikuji (0 Misfortune, 1 Blessing, 2 Great Blessing)

/** Puts these sticks next in the box, in this order, with some more under them. */
const boxOf = (t, ...next) => {
  t.b.state.omikuji = { sticks: [1, 0, 2, 1, 1, ...next.reverse()], out: [0, 0, 0], known: [false, false] };
};
const OMIKUJI = 'Draw an omikuji. Great Blessing: this attack does 40 more damage. Misfortune: this attack does nothing.';
const NEW_YEAR = 'Draw an omikuji. Great Blessing: draw 3 cards. Blessing: draw a card. Misfortune: discard a random card from your hand.';
const PUSH = 'Draw up to 3 omikuji, stopping when you like. This attack does 60 damage for each Blessing and 80 for each Great Blessing. If you draw a Misfortune, this attack does nothing.';
const REDRAW = "Once during your turn, after you draw an omikuji, you may put it back, shake the box and draw again. You can't use more than 1 Test Ability ability each turn.";
check('omikuji: each fortune does its own thing', { attack: OMIKUJI }, (t) => {
  for (const [fortune, damage] of [[0, 0], [1, 30], [2, 70]]) {
    const u = t.again();
    boxOf(u, fortune);
    u.attack();
    u.eq([u.D.damage, u.b.state.omikuji.sticks.length, u.b.state.omikuji.out[fortune]], [damage, 5, 1], `fortune ${fortune}`);
    u.eq(u.b.state.log.find((l) => l.omikuji).omikuji, { who: 0, fortune }, 'what the screen shows');
  }
});
check('omikuji: a hidden box of 6 to 12, always with every fortune in it, filled again when empty', { item: NEW_YEAR }, (t) => {
  const sizes = new Set();
  for (let i = 0; i < 300; i++) {
    const u = t.again();
    u.b.state.rng = i * 7919 + 1;
    if (u.b.state.omikuji) throw new Error('there is a box before anyone draws');
    u.play();
    const { sticks, out } = u.b.state.omikuji;
    const n = [0, 1, 2].map((f) => sticks.filter((x) => x === f).length + out[f]);
    sizes.add(n[0] + n[1] + n[2]);
    if (n[0] < 1 || n[0] > 4 || n[1] < 1 || n[2] < 1 || n[2] > 3) throw new Error(`a box of ${n}`);
  }
  t.eq([...sizes].sort((a, b) => a - b), [6, 7, 8, 9, 10, 11, 12], 'sizes');
  t.b.state.omikuji = { sticks: [1], out: [3, 4, 2], known: [false, false] };
  t.play();
  t.eq(t.b.state.omikuji, undefined, 'the last stick: a new box next time');
});
check('omikuji: draws and discards from the hand', { item: NEW_YEAR }, (t) => {
  for (const [fortune, hand] of [[0, 1], [1, 3], [2, 5]]) {
    const u = t.again();
    u.me.hand.push('fire', 'fire2');
    boxOf(u, fortune);
    u.play();
    u.eq(u.me.hand.length, hand, `fortune ${fortune}`);
  }
});
check('pushLuck, pushedDamage: stop when you like, and a Misfortune loses it all', { attack: PUSH, damage: '50x' }, (t) => {
  boxOf(t, 1, 2, 1);
  t.attack();
  t.pick(1);
  t.pick(0);
  t.eq(t.D.damage, 140, '60 and 80, then stop');
  const u = t.again();
  boxOf(u, 1);
  u.attack();
  u.pick(0);
  u.eq(u.D.damage, 60, 'one stick');
  const v = t.again();
  boxOf(v, 2, 0);
  v.attack();
  v.pick(1);
  v.eq([v.D.damage, v.b.state.current], [0, 1], 'a Misfortune');
  const w = t.again();
  w.b.rules.cards.other.hp = 300;
  boxOf(w, 1, 1, 2);
  w.attack();
  w.pick(1);
  w.pick(1);
  w.eq([w.D.damage, w.b.state.current], [200, 1], 'the third stick ends it');
});
check('peekOmikuji, shakeOmikuji: only the player who looked is told', { ability: 'Once during your turn, you may look at the next stick in the omikuji box. Then you may shake the box.' }, (t) => {
  boxOf(t, 0);
  t.use();
  const said = t.b.state.log.find((l) => l.text.startsWith('The next stick'));
  t.eq([said.text, said.only, t.b.state.omikuji.known], ['The next stick in the box is a Misfortune.', 0, [true, false]], 'told');
  t.pick(0);
  t.eq([t.b.state.omikuji.sticks.at(-1), t.b.state.omikuji.known], [0, [true, false]], 'left');
  const u = t.again();
  boxOf(u, 0);
  u.use();
  u.pick(1);
  u.eq([u.b.state.omikuji.sticks.length, u.b.state.omikuji.known], [6, [false, false]], 'shaken: nobody knows it');
});
check('peekOmikuji: the NPC shakes a Misfortune away, and leaves a Great Blessing', { ability: 'Once during your turn, you may look at the next stick in the omikuji box. Then you may shake the box.' }, (t) => {
  for (const [fortune, known] of [[0, false], [2, true]]) {
    const u = t.again();
    u.b.rules.cards.test.attacks[0].effects = [{ k: 'omikuji', by: [[{ k: 'nothing' }], [], [{ k: 'bonus', n: 40 }]] }];
    boxOf(u, fortune);
    u.use();
    u.npc();
    u.eq(u.b.state.omikuji.known[0], known, `fortune ${fortune}`);
  }
});
check('shakeOmikuji: the same sticks, in an order nobody knows', { item: [{ k: 'shakeOmikuji' }] }, (t) => {
  boxOf(t, 0, 2);
  t.b.state.omikuji.known = [true, true];
  t.play();
  t.eq([[...t.b.state.omikuji.sticks].sort(), t.b.state.omikuji.known], [[0, 0, 1, 1, 1, 2, 2], [false, false]], 'the box');
});
check('redraw: the stick goes back, once a turn', { ability: REDRAW }, (t) => {
  const draws = (u) => (u.b.rules.cards.test.attacks[0].effects = [{ k: 'omikuji', by: [[{ k: 'nothing' }], [], []] }]);
  draws(t);
  boxOf(t, 0);
  t.attack();
  t.eq(t.b.state.choose.options, ['Keep it', 'Draw again'], 'asked');
  t.pick(0);
  // The battle went back to before the draw, so t.D is an old copy.
  const hurt = (u) => u.b.state.players[1].active.damage;
  t.eq([hurt(t), t.b.state.current, t.b.state.omikuji.sticks.length], [0, 1, 5], 'kept');
  for (let i = 0; i < 20; i++) {
    const v = t.again();
    draws(v);
    v.b.state.omikuji = { sticks: [1, 1, 1, 1, 0], out: [0, 0, 0], known: [false, false] };
    v.b.state.rng = i * 7919 + 1;
    v.attack();
    v.pick(1);
    v.eq([v.b.state.current, v.b.state.omikuji.out.reduce((a, b) => a + b), v.b.state.omikuji.sticks.length], [1, 1, 4], 'drawn again, and only one stick is out');
    if (hurt(v) === 30) return;
  }
  throw new Error('never another stick');
});
check('countOmikuji: private, and the draws since are taken off', { item: 'Choose 1: learn how many sticks are left in the omikuji box, or learn how many Misfortunes are left in the omikuji box.' }, (t) => {
  for (const [pick, text] of [[0, 'Sticks left in the omikuji box: 6.'], [1, 'Misfortunes left in the omikuji box: 2.']]) {
    const u = t.again();
    boxOf(u, 0);
    u.play();
    u.pick(pick);
    const said = u.b.state.log.find((l) => l.text.includes('left in the omikuji box:'));
    u.eq([said.text, said.only], [text, 0], 'told');
  }
});
check('tieOmikuji: the first Misfortune this turn is drawn again', { item: "During this turn, the first Misfortune you draw doesn't count: tie it to the pine and draw again." }, (t) => {
  t.b.rules.cards.fire.attacks[0].effects = [{ k: 'omikuji', by: [[{ k: 'nothing' }], [], [{ k: 'bonus', n: 40 }]] }];
  t.play();
  boxOf(t, 0, 2);
  t.attack();
  t.eq([t.D.damage, t.me.tied, t.b.state.omikuji.out], [70, undefined, [1, 0, 1]], 'the next stick counts');
  const u = t.again();
  u.play();
  u.end();
  u.eq(u.me.tied, undefined, 'only this turn');
});
check('luckyCharm: a Misfortune counts as a Blessing, once', { gear: 'The first Misfortune the yokai this is on draws counts as a Blessing. Then discard this card.' }, (t) => {
  t.b.rules.cards.fire.attacks[0].effects = [{ k: 'omikuji', by: [[{ k: 'nothing' }], [], []] }];
  t.play(t.A.uid);
  boxOf(t, 0);
  t.attack();
  t.eq([t.D.damage, t.A.gear, t.me.discard.includes('test')], [30, [], true], 'used up');
});
check('misfortunes: more damage on a turn with a Misfortune', { ability: "If you drew a Misfortune this turn, attacks used by this yokai do +40 damage to your opponent's Active yokai." }, (t) => {
  t.b.rules.cards.test.attacks[0].effects = [{ k: 'omikuji', by: [[], [], []] }];
  boxOf(t, 0);
  t.attack();
  t.eq(t.D.damage, 70, 'its own draw counts');
  const u = t.again();
  u.attack();
  u.eq(u.D.damage, 30, 'none drawn');
});

// ------------------------------------------------------------------ running them

/** Puts a battle on the table: turn 5, player 0 to move, both sides with 3 yokai. */
function table(engine, card, problems) {
  const { battleRules, readCards, Battle, dice, npcStep, ALWAYS_ON } = engine;
  const kind = ['attack', 'ability', 'item', 'supply', 'gear', 'clear', 'realm'].find((k) => k in card);
  const original = card[kind];
  const given = Array.isArray(original) ? structuredClone(original) : null;
  // Effects given as they are: the card gets a sentence that reads, then those effects instead.
  if (given) card = { ...card, [kind]: { attack: null, ability: 'This yokai takes -10 damage from attacks.', gear: 'The yokai this is on gets +10 HP.', item: 'Draw 1 cards.', supply: 'Draw 1 cards.' }[kind] };
  const test =
    kind === 'attack' ? yokai('test', 'Tester', 'Fire', { attacks: [attack(card.attack, card.damage, card.cost)] })
    : kind === 'ability' ? yokai('test', 'Tester', 'Fire', { ability: { name: 'Test Ability', text: card.ability } })
    : kind === 'clear' ? clear('test', 'Test Clear', { attack: attack(card.clear, card.damage, card.cost) })
    : { id: 'test', kind, name: 'Test Card', element: null, effect: card[kind] };
  const read = readCards([...CARDS, { ...test, ...card.more }]);
  problems.push(...read.problems.filter((p) => !problems.includes(p)));
  if (given) {
    const d = read.cards.test;
    if (kind === 'attack') d.attacks[0].effects = given;
    else if (kind === 'ability') Object.assign(d.ability, { effects: given, passive: given.some((e) => ALWAYS_ON.has(e.k)), activeOnly: !!card.activeOnly });
    else d.effects = given;
  }
  const rules = { ...battleRules, cards: read.cards };
  const deck = Array.from({ length: rules.deckSize }, (_, i) => Object.keys(read.cards)[i % 12]);
  const b = new Battle(rules, { seed: 1, players: [{ name: 'Me', deck, kiTypes: ['Fire'] }, { name: 'Foe', deck, kiTypes: ['Wood'] }] });
  const s = b.state;
  const ip = (id, ki = []) => ({ uid: s.nextUid++, card: id, clears: [], damage: 0, ki, conditions: [], gear: [], playedTurn: 1, clearedTurn: -1, cantAttackUntil: 0, cantRetreatUntil: 0, reduce: null, protectedUntil: 0 });
  Object.assign(s, { phase: 'play', turn: 5, current: 0, first: 0 });
  const [me, opp] = s.players;
  const own = kind === 'attack' || kind === 'ability';
  Object.assign(me, { ready: true, hand: own ? [] : ['test'], deck: Array(8).fill('item'), active: ip(own ? 'test' : 'fire', ['Fire', 'Fire', 'Water']), bench: [ip('fire2'), ip('water')] });
  Object.assign(opp, { ready: true, hand: [], deck: Array(8).fill('item'), active: ip('other', ['Wood', 'Wood', 'Wood']), bench: [ip('other2'), ip('other2')] });
  const A = me.active;
  const t = {
    b, me, opp, A, D: opp.active, effects: read.cards.test,
    eq(got, want, what) {
      const [g, w] = [got, want].map((x) => JSON.stringify(x));
      if (g !== w) throw new Error(`${what}: ${g}, should be ${w}`);
    },
    fails(act, what) {
      try {
        act();
      } catch {
        return;
      }
      throw new Error(`${what} should be refused`);
    },
    act: (a) => b.act(a),
    pick: (...picks) => b.act({ t: 'choose', player: s.choose.player, picks }),
    npc: () => b.act(npcStep(b)),
    npcAction: () => npcStep(b),
    attack: (target, index = 0) => b.act({ t: 'attack', index, target }),
    play: (target, cards) => b.act({ t: 'playTrainer', hand: me.hand.indexOf('test'), target, cards }),
    use: (pick) => b.act({ t: 'useAbility', target: A.uid, pick }),
    useRealm: () => b.act({ t: 'useRealm' }),
    end: () => b.act({ t: 'endTurn' }),
    /** A goes to the Bench, and the first Benched yokai to the Active spot. */
    swap() {
      me.active = me.bench[0];
      me.bench[0] = A;
    },
    foe: {
      attack() {
        if (s.current !== 1) throw new Error("it isn't the opponent's turn");
        b.act({ t: 'attack', index: 0 });
      },
    },
    /** Sets the seed so the next d6 show these faces. */
    dice(...faces) {
      t.diceOf('d6', ...faces);
    },
    /** Sets the seed so the next dice, of any kinds, show these faces: diceSeq(['d12', 5], ['d4', 2]). */
    diceSeq(...rolls) {
      for (let seed = 1; seed < 1e7; seed++) {
        const r = { rng: seed };
        if (rolls.every(([die, f]) => dice.rollFaces(r, die)[0] === f)) {
          s.rng = seed;
          return;
        }
      }
      throw new Error(`no seed rolls ${rolls.map((x) => x.join(' ')).join(', ')}`);
    },
    /** The same for another die: diceOf('d12', 12, 3). */
    diceOf(die, ...faces) {
      for (let seed = 1; seed < 1e7; seed++) {
        const r = { rng: seed };
        if (faces.every((f) => dice.rollFaces(r, die)[0] === f)) {
          s.rng = seed;
          return;
        }
      }
      throw new Error(`no seed rolls ${faces} on a ${die}`);
    },
    again: () => table(engine, given ? { ...card, [kind]: original } : card, problems),
  };
  return t;
}

/** Runs every check. `problems` lists the ones that failed, and effects with no check. */
export function runChecks(engine) {
  const problems = [];
  const covered = new Set();
  const collect = (d) => {
    for (const list of [d.effects, d.use, d.ability?.effects, ...(d.attacks ?? []).map((a) => a.effects)]) for (const k of kindsOf(list ?? [])) covered.add(k);
  };
  for (const c of CHECKS) {
    const unread = [];
    try {
      const t = table(engine, c.card, unread);
      if (!unread.length) {
        collect(t.effects);
        c.run(t);
        if (t.b.state.realm) collect(t.b.def(t.b.state.realm.card));
      }
    } catch (e) {
      problems.push(`${c.name}: ${e.message}`);
    }
    for (const p of unread) problems.push(`${c.name}: ${p}`);
  }
  const source = readFileSync(new URL('../src/engine/battle/types.ts', import.meta.url), 'utf8');
  const all = new Set([...source.matchAll(/\| \{ k: '(\w+)'/g)].map((m) => m[1]));
  for (const k of all) if (!covered.has(k)) problems.push(`effect "${k}" has no check: add one in scripts/battle-checks.mjs.`);
  return { problems, count: CHECKS.length, kinds: all.size };
}
