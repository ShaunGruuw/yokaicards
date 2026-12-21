/**
 * Which NPC plays better: two levels (src/engine/battle/think.ts) against each other with challenge and
 * rental decks. Every pair of decks is played four times, so both get each deck and each side:
 *   npm run battle:arena -- a=best b=smart pairs=50
 * Also: playouts= and turns= (how far `best` thinks), seed=, jobs= (processes; half the cores by default).
 * 50% means they're as good as each other; the ± is the 95% margin, counted by pair of decks.
 */
import { fork } from 'node:child_process';
import { cpus } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const args = Object.fromEntries(process.argv.slice(2).map((x) => x.replace(/^--/, '').split('=')));
const { a = 'best', b = 'smart' } = args;
const PAIRS = Number(args.pairs ?? 50);
const SEED = Number(args.seed ?? 1);
const JOBS = Math.max(1, Math.min(PAIRS, Number(args.jobs ?? Math.floor(cpus().length / 2))));

if (args.job !== undefined) await play(Number(args.job));
else {
  const started = Date.now();
  const results = [];
  const rest = process.argv.slice(2).filter((x) => !/^(--)?jobs=/.test(x));
  await Promise.all(
    Array.from({ length: JOBS }, (_, job) => new Promise((done, fail) => {
      const child = fork(fileURLToPath(import.meta.url), [...rest, `jobs=${JOBS}`, `job=${job}`]);
      child.on('message', (m) => results.push(m));
      child.on('exit', (code) => (code ? fail(new Error(`job ${job} stopped (${code})`)) : done()));
    })),
  );
  const n = results.length;
  const rate = results.reduce((x, r) => x + r.score, 0) / n;
  const sd = Math.sqrt(results.reduce((x, r) => x + (r.score - rate) ** 2, 0) / Math.max(1, n - 1));
  const time = (who) => {
    const all = results.flatMap((r) => r.ms[who]).sort((x, y) => x - y);
    return `${(all.reduce((x, y) => x + y, 0) / all.length).toFixed(1)} ms a move (slowest ${all.at(-1).toFixed(0)})`;
  };
  console.log(`${a} beats ${b} in ${(rate * 100).toFixed(1)}% ± ${((196 * sd) / Math.sqrt(n)).toFixed(1)} of ${n * 4} games (draws count half).`);
  console.log(`${a}: ${time(0)}; ${b}: ${time(1)}. ${((Date.now() - started) / 1000).toFixed(0)} s.`);
}

async function play(job) {
  const server = await createServer({ mode: 'yokai', server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', logLevel: 'error' });
  try {
    const { battleRules } = await server.ssrLoadModule('/src/games/yokai/battle/cards.ts');
    const { Battle } = await server.ssrLoadModule('/src/engine/battle/rules.ts');
    const { whoActs } = await server.ssrLoadModule('/src/engine/battle/ai.ts');
    const { think } = await server.ssrLoadModule('/src/engine/battle/think.ts');
    const { randInt } = await server.ssrLoadModule('/src/engine/battle/dice.ts');
    const { RENTAL_DECKS, CHALLENGES } = await server.ssrLoadModule('/src/games/yokai/battle/setup.ts');
    const decks = [...RENTAL_DECKS, ...CHALLENGES].map((d) => ({ deck: Object.entries(d.cards).flatMap(([id, n]) => Array(n).fill(id)), kiTypes: d.ki }));
    const how = { ...(args.playouts && { playouts: Number(args.playouts) }), ...(args.turns && { turns: Number(args.turns) }) };
    for (let pair = job; pair < PAIRS; pair += JOBS) {
      const seed = SEED * 100000 + pair;
      const rng = { rng: seed * 7919 };
      const two = [decks[randInt(rng, decks.length)], decks[randInt(rng, decks.length)]];
      const ms = [[], []];
      let score = 0;
      // Which side `a` sits on, and which deck side 0 gets.
      for (const seat of [0, 1]) for (const swap of [0, 1]) {
        const battle = new Battle(battleRules, { seed, players: [{ name: 'North', ...two[swap] }, { name: 'South', ...two[1 - swap] }] });
        for (let i = 0; battle.state.phase !== 'over'; i++) {
          if (i > 5000) throw new Error(`no winner: seed ${seed}`);
          const isA = whoActs(battle) === seat;
          const t = performance.now();
          const action = think(battle, isA ? a : b, how);
          ms[isA ? 0 : 1].push(performance.now() - t);
          battle.act(action);
        }
        score += battle.state.winner === null ? 0.5 : battle.state.winner === seat ? 1 : 0;
      }
      process.send?.({ score: score / 4, ms });
    }
  } finally {
    await server.close();
  }
  process.disconnect?.();
}
