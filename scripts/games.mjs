// The games in src/games (a folder with an index.ts), shared by typecheck.mjs and build-all.mjs.
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const games = readdirSync(path.join(root, 'src/games')).filter((g) => existsSync(path.join(root, 'src/games', g, 'index.ts')));
