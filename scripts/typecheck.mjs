// Type-checks the engine against every game (or just the ones named: `node scripts/typecheck.mjs yokai`),
// and checks the engine/game boundary (nothing in src/engine may import from src/games).
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { games, root } from './games.mjs';

const wanted = process.argv.slice(2);
const targets = wanted.length ? wanted : games;
for (const g of wanted) if (!games.includes(g)) throw new Error(`Unknown game "${g}". Games: ${games.join(', ')}`);

// 1. Boundary.
const bad = [];
const walk = (dir) => {
  for (const f of readdirSync(dir)) {
    const p = path.join(dir, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(ts|js|mjs)$/.test(f) && /from\s+['"][^'"]*games\//.test(readFileSync(p, 'utf8'))) bad.push(path.relative(root, p));
  }
};
walk(path.join(root, 'src/engine'));
if (bad.length) {
  console.error(`The engine must not import from a game (use '@game'):\n  ${bad.join('\n  ')}`);
  process.exit(1);
}

// 2. Types, once per game with '@game' pointing at it.
const cacheDir = path.join(root, 'node_modules/.cache/typecheck');
mkdirSync(cacheDir, { recursive: true });
const tsc = path.join(root, 'node_modules/typescript/bin/tsc');
let failed = false;
for (const g of targets) {
  const config = path.join(cacheDir, `tsconfig.${g}.json`);
  writeFileSync(
    config,
    JSON.stringify({
      extends: path.join(root, 'tsconfig.json'),
      compilerOptions: { paths: { '@game': [path.join(root, 'src/games', g, 'index.ts')] } },
      include: [path.join(root, 'src/engine'), path.join(root, 'src/games', g)],
    }),
  );
  process.stdout.write(`typecheck ${g}… `);
  try {
    execFileSync(process.execPath, [tsc, '--noEmit', '-p', config], { stdio: ['ignore', 'pipe', 'pipe'] });
    console.log('ok');
  } catch (e) {
    failed = true;
    console.log('FAILED');
    console.log(String(e.stdout || '') + String(e.stderr || ''));
  }
}
process.exit(failed ? 1 : 0);
