/**
 * npm run battle:test — checks Yokai's battle rules without a browser: every card's text must parse,
 * every effect must do what its card says (battle-checks.mjs), then many NPC-vs-NPC games run with
 * random decks (seeded, so a failure can be replayed).
 * The fingerprint at the end sums up every line of every game's log: if it's the same before and
 * after a change (same games= and seed=), the cards play exactly as they did.
 * Usage: npm run battle:test [-- games=500] [-- seed=1] [-- verbose]   (games=0: only the checks)
 *   part=checks | npc | games | saved runs only that part, so the four can run side by side: the cards, checks and
 *   translations; that the NPC doesn't cheat; the NPC games and the fingerprint; saving and loading, and the stand-ins.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'vite';
import { runChecks } from './battle-checks.mjs';
import { playGames } from './battle-games.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')).map(([k, v]) => [k, v ?? true]));
const GAMES = Number(args.games ?? 300);
const SEED = Number(args.seed ?? 1);
const PARTS = ['checks', 'npc', 'games', 'saved'];
if (args.part && !PARTS.includes(args.part)) throw new Error(`part= is one of ${PARTS.join(', ')}`);
const on = (part) => !args.part || args.part === part;

const server = await createServer({ mode: 'yokai', server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' });
let failed = false;
try {
  const { battleRules, parseProblems, readCards } = await server.ssrLoadModule('/src/games/yokai/battle/cards.ts');
  const { Battle } = await server.ssrLoadModule('/src/engine/battle/rules.ts');
  const { npcStep, randomDeck, whoActs } = await server.ssrLoadModule('/src/engine/battle/ai.ts');
  const { think } = await server.ssrLoadModule('/src/engine/battle/think.ts');

  // Ours, and apart from them the admin stand-ins (adminCards.json).
  const standIn = (c) => c.id.startsWith('admin-');
  const cards = Object.values(battleRules.cards).filter((c) => !standIn(c));
  const extra = Object.values(battleRules.cards).filter(standIn);
  console.log(`${cards.length} cards: ${['yokai', 'clear', 'item', 'supply', 'gear', 'realm'].map((k) => `${cards.filter((c) => c.kind === k).length} ${k}`).join(', ')}, and ${extra.length} admin stand-ins`);
  if (parseProblems.length) {
    failed = true;
    console.log(`\n${parseProblems.length} card text problem(s):`);
    for (const p of parseProblems) console.log('  ' + p);
  } else console.log('Every card text parses.');

  const dice = await server.ssrLoadModule('/src/engine/battle/dice.ts');
  const { ALWAYS_ON } = await server.ssrLoadModule('/src/engine/battle/types.ts');
  const checks = on('checks') ? runChecks({ battleRules, readCards, Battle, dice, npcStep, ALWAYS_ON }) : null;
  if (checks?.problems.length) {
    failed = true;
    console.log(`\n${checks.problems.length} of the effect checks failed:`);
    for (const p of checks.problems) console.log('  ' + p);
  } else if (checks) console.log(`${checks.count} effect checks pass, covering all ${checks.kinds} kinds of effect.`);

  // Rental decks: the right size, real cards, copy limits, at least one yokai, ki of a real element.
  const { RENTAL_DECKS, CHALLENGES, challengeMission } = await server.ssrLoadModule('/src/games/yokai/battle/setup.ts');
  for (const d of [...RENTAL_DECKS, ...CHALLENGES]) {
    const list = Object.entries(d.cards).flatMap(([id, n]) => Array(n).fill(id));
    const bad = [
      list.length !== battleRules.deckSize && `${list.length}/${battleRules.deckSize} cards`,
      ...list.filter((id) => !battleRules.cards[id]).map((id) => `unknown card ${id}`),
      ...[...Map.groupBy(list, (id) => battleRules.cards[id]?.name ?? id)].filter(([, ids]) => ids.length > battleRules.maxCopies).map(([name, ids]) => `${ids.length} copies of ${name}`),
      !list.some((id) => battleRules.cards[id]?.kind === 'yokai') && 'no yokai',
      ...d.ki.filter((k) => !battleRules.elements.includes(k)).map((k) => `unknown ki ${k}`),
    ].filter(Boolean);
    if (bad.length) {
      failed = true;
      console.log(`${d.setId ? 'Challenge' : 'Rental deck'} ${d.id}: ${bad.join('; ')}`);
    }
  }
  console.log(`${RENTAL_DECKS.length} rental decks and ${CHALLENGES.length} challenge decks checked.`);

  // Each challenge has its first-win reward (a hidden mission in economy.json).
  const economy = JSON.parse(readFileSync('src/games/yokai/economy.json', 'utf8'));
  for (const c of CHALLENGES) {
    const m = challengeMission(c.id);
    const a = economy.achievements.find((x) => x.id === m.ach);
    if (!a || a.kind !== m.stat || !a.hidden) {
      failed = true;
      console.log(`Challenge ${c.id}: needs mission ${m.ach} (kind ${m.stat}, hidden) in economy.json`);
    }
  }

  // The tutorial's stacked decks: legal, and the opening hands the coach expects.
  const { tutorialPlayers, TUTORIAL_SEED, TUTORIAL_NPC } = await server.ssrLoadModule('/src/games/yokai/battle/tutorial.ts');
  try {
    const t = new Battle(battleRules, { seed: TUTORIAL_SEED, players: tutorialPlayers(['Player', 'NPC']), stacked: { first: 1 } });
    const hand = t.state.players[0].hand;
    for (const id of ['gashadokuro', 'bakeneko', 'clear-fire-rising-flame']) if (!hand.includes(id)) throw new Error(`opening hand lacks ${id}`);
    if (t.state.players[1].hand.filter((id) => battleRules.cards[id].kind === 'yokai').join() !== 'tanuki') throw new Error('the NPC should open with Tanuki alone');
    // Played out by the NPC on both sides, it ends.
    for (let i = 0; i < 2000 && t.state.phase !== 'over'; i++) t.act(npcStep(t, TUTORIAL_NPC));
    if (t.state.phase !== 'over') throw new Error('the tutorial battle never ended');
    console.log('Tutorial decks checked.');
  } catch (e) {
    failed = true;
    console.log(`Tutorial: ${e.message}`);
  }

  // The NPC never cheats: with other cards in the opponent's hand and deck, its own deck in another
  // order, other dice to come and other sticks in the omikuji box, it does the same thing.
  if (on('npc')) try {
    const { shuffle } = dice;
    // One game each level with the omikuji cards on both sides.
    const omikuji = { ki: ['Fire'], cards: { 'kitsune-peek': 2, 'tanuki-redraw': 2, 'oni-unlucky': 2, 'clear-omikuji-box': 2, 'clear-one-more-stick': 2, 'new-years-draw': 2, 'tie-to-the-pine': 2, 'listen-to-the-box': 2, omamori: 2, 'clear-shadow-misfortune': 2 } };
    // And one with our own dice: Daruma, Kept, Chinchirorin, Kitsune, Tanuki and Candle.
    const ownDice = { ki: ['Fire'], cards: { 'kitsune-two-faced': 2, 'tanuki-shifting-die': 2, 'bakecyochin-candles': 2, 'clear-daruma-die': 2, 'clear-chinchirorin': 2, 'clear-weighted-die': 2, 'kept-die': 2, 'status-dice': 2, 'ward-dice': 2, 'clear-omikuji-box': 2 } };
    let moves = 0;
    let same = 0;
    for (const level of ['smart', 'best']) for (let g = 0; g < 6; g++) {
      const rng = { rng: 1000 + g };
      const pick = () => CHALLENGES[Math.floor(dice.random(rng) * CHALLENGES.length)];
      const setup = (name, d) => ({ name, deck: Object.entries(d.cards).flatMap(([id, n]) => Array(n).fill(id)), kiTypes: d.ki });
      const real = new Battle(battleRules, { seed: 50 + g, players: g === 5 ? [setup('North', omikuji), setup('South', omikuji)] : g === 4 ? [setup('North', ownDice), setup('South', ownDice)] : [setup('North', pick()), setup('South', pick())] });
      for (let i = 0; i < 400 && real.state.phase !== 'over'; i++) {
        const side = whoActs(real);
        const action = think(real, level, { playouts: 24 });
        // A choice can be about hidden cards it's being shown, so those aren't swapped.
        if (real.state.phase !== 'choose') {
          const twin = real.clone();
          const [me, foe] = [twin.state.players[side], twin.state.players[1 - side]];
          const others = randomDeck(battleRules, rng).deck;
          foe.hand = foe.hand.map((_, j) => others[j % others.length]);
          foe.deck = foe.deck.map((_, j) => others[(j + 7) % others.length]);
          shuffle(rng, me.deck);
          const box = twin.state.omikuji;
          if (box) {
            const next = box.sticks.at(-1);
            box.sticks = dice.guessBox(rng, box.out);
            // What it has looked at stays.
            if (box.known[side]) box.sticks.push(next);
          }
          twin.state.rng = rng.rng;
          const again = think(twin, level, { playouts: 24 });
          moves++;
          if (JSON.stringify(again) === JSON.stringify(action)) same++;
          else console.log(`  ${level}, game ${g}, turn ${real.state.turn}: ${JSON.stringify(action)}, but ${JSON.stringify(again)} with other hidden cards`);
        }
        real.act(action);
      }
      if (real.state.phase !== 'over') throw new Error(`${level} NPCs never finished game ${g}`);
    }
    if (same !== moves) throw new Error(`${moves - same} of ${moves} moves changed with the hidden cards`);
    console.log(`The NPC doesn't cheat: ${moves} moves stay the same with other hidden cards and dice.`);
  } catch (e) {
    failed = true;
    console.log(`NPC: ${e.message}`);
  }

  // Every sentence the rules write (en`…` in rules.ts) has a translation in each of Yokai's other
  // language files ("rules"), and every card a name there. A missing sentence shows in English, so it's only listed.
  const { templatesIn } = await server.ssrLoadModule('/src/engine/battle/words.ts');
  const templates = templatesIn(readFileSync('src/engine/battle/rules.ts', 'utf8'));
  for (const file of readdirSync('src/games/yokai/i18n').filter((f) => f.endsWith('.json') && f !== 'en.json')) {
    const lang = JSON.parse(readFileSync(`src/games/yokai/i18n/${file}`, 'utf8'));
    const english = templates.filter((t) => !lang.rules?.[t]);
    if (english.length) console.log(`${file}: ${english.length} rules sentence(s) still in English:\n  ${english.join('\n  ')}`);
    const missing = cards.filter((c) => !lang.cards?.[c.id]?.name).map((c) => `card ${c.id}`);
    // The deck limit counts by name: two cards with different English names need different names here too.
    const clash = [...Map.groupBy(cards.filter((c) => lang.cards?.[c.id]?.name), (c) => lang.cards[c.id].name)].filter(([, same]) => new Set(same.map((c) => c.name)).size > 1);
    if (clash.length) {
      failed = true;
      console.log(`${file}: one name for different cards:\n  ${clash.map(([name, same]) => `${name}: ${same.map((c) => c.id).join(', ')}`).join('\n  ')}`);
    }
    if (missing.length) {
      failed = true;
      console.log(`${file} is missing ${missing.length} text(s):\n  ${missing.join('\n  ')}`);
    }
  }
  console.log(`${templates.length} rules sentences checked for translations.`);

  if (GAMES > 0 && (on('games') || on('saved'))) {
    // Only our cards, so the fingerprint doesn't move when stand-ins are added.
    const gamesWith = (list, games, reload = false) => {
      const pool = { ...battleRules, cards: Object.fromEntries(list.map((c) => [c.id, c])) };
      const played = playGames({ rules: battleRules, Battle, npcStep, games, reload, seed: SEED, verbose: args.verbose && !reload, decks: (rng) => [randomDeck(pool, rng), randomDeck(pool, rng)] });
      if (played.error) failed = true;
      return played;
    };
    const played = on('games') ? gamesWith(cards, GAMES) : null;
    if (on('saved')) {
      // Saved and loaded before every move (all the cards, stand-ins too), games play out the same.
      const n = Math.min(GAMES, 100);
      const all = [...cards, ...extra];
      const [straight, reloaded] = [gamesWith(all, n), gamesWith(all, n, true)];
      if (straight.fingerprint !== reloaded.fingerprint) {
        failed = true;
        console.log('\nA battle saved and loaded again plays differently.');
      } else console.log(`\n${n} games saved and loaded before every move play out the same.`);
    }
    if (played) {
      const seen = played.names;
      const unused = cards.flatMap((c) =>
        c.kind === 'yokai' ? [...c.attacks.map((a) => a.name), ...(c.ability ? [c.ability.name] : [])].filter((n) => !seen.has(n)).map((n) => `${c.name} · ${n}`)
        : c.kind === 'clear' ? (seen.has(c.name) ? [] : [`${c.name} (Clear)`])
        : seen.has(c.name) ? [] : [c.name]);
      if (unused.length) console.log(`\nNever used by the NPC (${unused.length}): ${unused.join('; ')}`);
      console.log(`\n${played.summary}\nFingerprint: ${played.fingerprint}`);
    }
    if (on('saved') && extra.length) console.log(`\nWith only the admin stand-ins: ${gamesWith(extra, Math.ceil(GAMES / 3)).summary}`);
  }
} finally {
  await server.close();
}
process.exit(failed ? 1 : 0);
