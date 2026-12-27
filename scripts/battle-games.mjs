/**
 * Plays NPC-vs-NPC games for battle-test.mjs and battle-arena.mjs, and
 * checks after every action that no card or ki went missing. Seeded, so a failure can be replayed.
 */
/** Every effect in a list, and the ones inside them. */
export const everyEffect = (effects) => effects.flatMap((e) => [e, ...everyEffect(e.then ?? []), ...everyEffect(e.else ?? []), ...(e.options ?? []).flatMap((o) => everyEffect(o.then)), ...(e.by ?? []).flatMap(everyEffect)]);

/** Every effect kind in a list, the ones inside other effects too. */
export const kindsOf = (effects) => new Set(everyEffect(effects).map((e) => e.k));

/** The effects an action is about to use. */
function effectsOf(b, action) {
  const s = b.state;
  const me = s.players[s.current];
  switch (action.t) {
    case 'attack':
      return b.attacksOf(me.active)[action.index].effects;
    case 'playTrainer':
      return b.def(me.hand[action.hand]).effects;
    case 'useRealm':
      return b.state.realm ? (b.def(b.state.realm.card).use ?? []) : [];
    case 'useAbility': {
      const all = b.abilitiesOf(b.find(s.current, action.target));
      return (all.find((a) => a.card === action.card) ?? all[0]).ability.effects;
    }
    case 'playYokai':
    case 'playClear': {
      // An always-on ability counts as used when its card comes into play.
      const a = b.def(me.hand[action.hand]).ability;
      return a?.passive ? a.effects : [];
    }
  }
  return [];
}

/**
 * Plays `games` games. `decks(rng, game)` gives the two decks ({ deck, kiTypes } each).
 * `reload`: the state goes through JSON before every action, as when a player leaves and comes back.
 * Returns what happened; `error` is set (and the rest stops there) when a game breaks.
 */
export function playGames({ rules, Battle, npcStep, decks, games, seed: first = 1, verbose = false, reload = false }) {
  // Every card stays somewhere: deck + hand + discard + in play (with Clear cards and Gear) never changes.
  const tally = (b, side) => {
    const p = b.state.players[side];
    const m = {};
    for (const x of [...p.deck, ...p.hand, ...p.discard, ...b.inPlay(side).flatMap((ip) => [ip.card, ...ip.clears, ...ip.gear]), ...(b.state.realm?.owner === side ? [b.state.realm.card] : [])]) m[x] = (m[x] ?? 0) + 1;
    return JSON.stringify(Object.entries(m).sort());
  };
  const total = (b) => [0, 1].reduce((n, side) => n + Object.values(Object.fromEntries(JSON.parse(tally(b, side)))).reduce((x, y) => x + y, 0), 0);
  const copies = (deck) => Math.max(...Object.values(deck.reduce((m, x) => ((m[x] = (m[x] ?? 0) + 1), m), {})));
  const out = { names: new Set(), effects: new Map(), wins: [0, 0], draws: 0, turns: 0, longest: 0, fingerprint: 0, error: null };
  for (let g = 0; g < games; g++) {
    const seed = first + g;
    let b;
    try {
      const [a, c] = decks({ rng: seed * 7919 }, g);
      for (const d of [a, c]) if (copies(d.deck) > 2) throw new Error(`random deck has ${copies(d.deck)} copies of a card`);
      b = new Battle(rules, { seed, players: [{ name: 'North', ...a }, { name: 'South', ...c }] });
      const start = [tally(b, 0), tally(b, 1)];
      const all = total(b);
      let steps = 0;
      while (b.state.phase !== 'over') {
        if (++steps > 5000) throw new Error('no winner after 5000 steps');
        if (reload) b = Battle.restore(rules, JSON.parse(JSON.stringify(b.state)));
        const action = npcStep(b);
        for (const k of kindsOf(effectsOf(b, action))) out.effects.set(k, (out.effects.get(k) ?? 0) + 1);
        // Ki on a yokai only goes down when the log says why (discarded, lost, retreat, moved).
        const kiBefore = new Map([0, 1].flatMap((side) => b.inPlay(side).map((ip) => [ip.uid, ip.ki.length])));
        const logAt = b.state.log.length;
        b.act(action);
        const said = b.state.log.slice(logAt).map((l) => l.text).join(' ');
        for (const side of [0, 1]) for (const ip of b.inPlay(side)) {
          const was = kiBefore.get(ip.uid);
          if (was !== undefined && ip.ki.length < was && !/discards|loses a|retreats|ki move to|temporary \w+ ki fades|knocked out/.test(said))
            throw new Error(`ki on ${ip.card} went ${was} -> ${ip.ki.length} after ${JSON.stringify(action)} with no reason in the log: ${said}`);
        }
        if (/ takes .+ from .+'s cards\./.test(said)) {
          if (total(b) !== all) throw new Error(`a card went missing after ${JSON.stringify(action)}`);
          start.splice(0, 2, tally(b, 0), tally(b, 1));
        }
        // A card made from nothing (makeCard).
        if (/ gets a new /.test(said)) start.splice(0, 2, tally(b, 0), tally(b, 1));
        for (const side of [0, 1]) if (tally(b, side) !== start[side]) throw new Error(`side ${side}'s cards changed after ${JSON.stringify(action)}`);
      }
      for (const l of b.state.log) {
        for (let i = 0; i < l.text.length; i++) out.fingerprint = (Math.imul(out.fingerprint, 31) + l.text.charCodeAt(i)) | 0;
        const m = l.text.match(/ plays (.+)\.$/) ?? l.text.match(/ uses (.+?)(?:, copying (.+))?\.$/) ?? l.text.match(/ slides Clear I+ "(.+)"/);
        if (m) for (const x of m.slice(1)) if (x) out.names.add(x);
      }
      if (b.state.winner === null) out.draws++;
      else out.wins[b.state.winner]++;
      out.turns += b.state.turn;
      out.longest = Math.max(out.longest, b.state.turn);
      if (verbose && g === 0) for (const l of b.state.log) console.log('   ' + l.text);
    } catch (e) {
      out.error = e;
      console.log(`\nGame seed=${seed} failed: ${e.stack ?? e}`);
      if (b) for (const l of b.state.log.slice(-25)) console.log('   ' + l.text);
      break;
    }
  }
  out.summary = `${games} NPC games: North ${out.wins[0]}, South ${out.wins[1]}, draws ${out.draws}; ${(out.turns / games).toFixed(1)} turns on average, longest ${out.longest}.`;
  out.fingerprint = (out.fingerprint >>> 0).toString(16).padStart(8, '0');
  return out;
}
