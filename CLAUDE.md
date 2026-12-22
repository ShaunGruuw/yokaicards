# CLAUDE.md

## Start here

**Yokai Cards**: collect the Yokai Idle yokai as cards, open booster packs in 3D, and battle an NPC. A card-collecting **engine** (`src/engine/`: Three.js booster-pack opening, collection, wallet, backend) with the game plugged in (`src/games/yokai/`).

Read `docs/yokai/README.md` first. It lists the other documents by task; open only the ones the task needs.

`README.md` is long. Search it for the section you need; never read it whole.

Phone portrait is the main target; desktop must also work. Stack: Vite + TypeScript (strict, `noUnusedLocals`/`Params`) + Three.js + GSAP. No UI framework: plain DOM and CSS variables. Node 22+, npm, Windows dev machine.


## Commands

- `npm run dev`: dev server at http://localhost:3000 (the port is fixed because Google sign-in allows that origin). Everyone is an admin here. `npm start` is the same server as a player sees it: no admin tools unless a signed-in admin (`VITE_LOCAL_ADMIN`, set in `vite.config.ts`).
- `npm run typecheck`: the game, plus the engine/game boundary check. Run after every change. There's no unit test suite for `src/`.
- `npm run build`: → `dist/yokai/`
- `npm run battle:test`: every card's battle text parses, every effect does what its card says, then NPC-vs-NPC games. Run after touching card text or `src/engine/battle/`.
- `npm run shots -- flow`: headless screenshots (needs the admin dev server, `npm run dev`; `URL=http://localhost:3001/` for another port; heavy on CPU)
- `docs/yokai/` has `current code/` (how things work now) and `ideas/` (not built yet). Put new docs in one of those, and list them in `docs/yokai/README.md`. `docs/yokai/playfab-todo.md` sits outside them.

## Architecture

- `src/engine/` never imports from `src/games/`. It reaches the game only through the `@game` alias (Vite `resolve.alias`, plus tsconfig `paths`, plus the config that `scripts/typecheck.mjs` generates).
- `src/engine/data/game.ts` holds the `GameDef` contract: cards, packs, rarities (with `foil`, `reveal`, `inPacks`), economy, card-face hooks, card back, gallery filter, theme, PlayFab title (or null = offline), `storagePrefix`.
- `src/games/yokai/`: `index.ts` (exports `game`), `meta.json` (title, theme colour, read by `vite.config.ts`), data JSON, `theme.css`. The engine loads `theme.css` after its own CSS through the `@game-styles` alias: never import it from `index.ts`, or a build can load it before the engine's and lose (the buttons went red that way). Art lives in `public/yokai/` (the build's `publicDir`).
- `art/yokai/` holds the source drawings. Nothing in it is bundled. Final drawings get exported into `public/yokai/`.
- The game turns engine screens on or off (`GameDef.features`, e.g. decks) and can add its own (`GameDef.screens`: a route, an optional bottom-nav tab, and a lazy `load()`). Screens that move 3D cards around use `src/engine/cards/cardTable.ts`.
- Theme colours: use CSS variables, never the gold or vermilion values directly. `theme.css` overrides the engine's; check day mode too.
- Never use the browser's `alert()`, `confirm()` or `prompt()`: a game shows its own windows. Ask yes/no with `askYesNo` (`src/engine/ui/modal.ts`); show a message in the screen's own toast or a modal.
- Never hard-code the game's rarity ids, currency codes, set ids or text in the engine. Add a `GameDef` field instead.
- Screens only talk to `ctx.backend` (the `Backend` interface). The modes are Dev (`LocalBackend`, dev builds only), Guest (local) and Signed in (`PlayFabBackend`, the server rolls packs).
- Dev tools (Dev mode, free packs, Reveal all, Testing) show only for admins: a signed-in player whose read-only PlayFab data has `admin` = `true`, or anyone on the admin dev server (`npm run dev`, not `npm start`; `src/engine/services/mode.ts`). Play testers never see them, nor the Sign in button (admins only; a signed-out admin taps the Settings title seven times).
- `src/engine/screens/opening.ts` is the big pack-opening state machine.

## Rules

- `cards.json`, `adminCards.json` and `battle/challenges.json` are edited by hand: never write a script that regenerates them. Never change a card id: saves use it.
- Never commit secrets. `.env.local` holds `PLAYFAB_SECRET_KEY` and `IDLE_PLAYFAB_SECRET_KEY`. Title IDs are public.
- Don't create throwaway accounts on the live PlayFab title: every sign-up is a real player.
- Don't change the game's `storagePrefix`, because players' local saves would be lost.
- **`npm run playfab:deploy` and `npm run playfab:lock -- --apply` change the live Yokai title. Ask before running.** Guests must never call PlayFab.
- Pack rolls, free packs and other rules in `src/engine/services/` also exist on the server (`docs/yokai/current code/cloudscript.js`): keep the two in step.
