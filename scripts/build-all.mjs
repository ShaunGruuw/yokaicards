// Type-checks and builds every game in src/games into dist/<game>.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { games, root } from './games.mjs';

const run = (args) => execFileSync(process.execPath, args, { stdio: 'inherit', cwd: root });
run([path.join(root, 'scripts/typecheck.mjs')]);
for (const g of games) run([path.join(root, 'node_modules/vite/bin/vite.js'), 'build', '--mode', g]);
console.log(`Built: ${games.map((g) => `dist/${g}`).join(', ')}`);
