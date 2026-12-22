import { defineConfig } from 'vite';
import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** "0.1.0 a6631a4": the package's version and the commit (Netlify's COMMIT_REF, else git's), sent with feedback. */
function buildName(): string {
  const { version } = JSON.parse(readFileSync(resolve('package.json'), 'utf8')) as { version: string };
  let commit = process.env.COMMIT_REF ?? '';
  try {
    commit ||= execSync('git rev-parse HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    /* no git here: the version alone */
  }
  return `${version} ${commit.slice(0, 7)}`.trim();
}

/**
 * The game's stylesheet, for the `@game-styles` alias: `styles.css` when a game has several sheets (it
 * imports them in order), else `theme.css`, else nothing. src/engine/main.ts imports it straight after
 * the engine's style.css, so in a build too it loads last and its rules win. Never import a game's CSS
 * from its index.ts: Vite may move the game into a shared chunk whose CSS loads before the engine's
 * (that turned Yokai's green buttons red on 22 December 2026).
 */
function gameStyles(game: string): string {
  for (const name of ['styles.css', 'theme.css']) {
    const path = resolve('src/games', game, name);
    if (existsSync(path)) return path;
  }
  return resolve('src/engine/no-game-styles.css');
}

/**
 * One engine, one app per game. The game is the Vite mode: `vite --mode yokai` (npm run dev)
 * builds src/games/yokai with public/yokai as its public folder, into dist/yokai.
 * The engine reaches the game only through the `@game` alias.
 */
export default defineConfig(({ mode }) => {
  // `npm start` shows the game as a player sees it; `npm run dev` (and dev:<game>) also gives the admin tools.
  const localAdmin = process.env.VITE_LOCAL_ADMIN ?? String(process.env.npm_lifecycle_event !== 'start');
  const game = existsSync(resolve('src/games', mode, 'index.ts')) ? mode : 'yokai';
  const meta = JSON.parse(readFileSync(resolve('src/games', game, 'meta.json'), 'utf8')) as { title: string; themeColor: string };
  return {
    base: './',
    define: { 'import.meta.env.VITE_LOCAL_ADMIN': JSON.stringify(localAdmin), 'import.meta.env.VITE_BUILD': JSON.stringify(buildName()) },
    publicDir: `public/${game}`,
    resolve: { alias: { '@game': resolve('src/games', game, 'index.ts'), '@game-styles': gameStyles(game) } },
    build: { outDir: `dist/${game}`, emptyOutDir: true },
    // 3000 matches the Google sign-in origin already allowed for Yokai Idle.
    server: { port: 3000 },
    plugins: [
      {
        name: 'game-meta',
        transformIndexHtml: (html: string) => html.replaceAll('%GAME_TITLE%', meta.title).replaceAll('%GAME_THEME_COLOR%', meta.themeColor),
      },
    ],
  };
});
