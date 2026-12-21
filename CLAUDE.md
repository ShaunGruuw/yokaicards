# CLAUDE.md

## Start here

**Yokai Cards**: collect the Yokai Idle yokai as cards, open booster packs in 3D, and battle an NPC. A card-collecting **engine** (`src/engine/`: Three.js booster-pack opening, collection, wallet, backend) with the game plugged in (`src/games/yokai/`).

Read `docs/yokai/README.md` first. It lists the other documents by task; open only the ones the task needs.

`README.md` is long. Search it for the section you need; never read it whole.

Phone portrait is the main target; desktop must also work. Stack: Vite + TypeScript (strict, `noUnusedLocals`/`Params`) + Three.js + GSAP. No UI framework: plain DOM and CSS variables. Node 22+, npm, Windows dev machine.

This repo was copied from the `AI` branch of `../card-game` on 21 December 2026, so it holds AI-made art, voices and music.

## Commands

- `npm run dev`: dev server at http://localhost:3000 (the port is fixed because Google sign-in allows that origin). Everyone is an admin here. `npm start` is the same server as a player sees it: no admin tools unless a signed-in admin (`VITE_LOCAL_ADMIN`, set in `vite.config.ts`).
- `npm run typecheck`: the game, plus the engine/game boundary check. Run after every change. There's no unit test suite for `src/`.
- `npm run build`: → `dist/yokai/`
- `npm run battle:test`: every card's battle text parses, every effect does what its card says, then NPC-vs-NPC games. Run after touching card text or `src/engine/battle/`.
- `npm run shots -- flow`: headless screenshots (needs the admin dev server, `npm run dev`; `URL=http://localhost:3001/` for another port; heavy on CPU)
- `docs/yokai/` has `current code/` (how things work now) and `ideas/` (not built yet). Put new docs in one of those, and list them in `docs/yokai/README.md`. `docs/videos.md` and `docs/yokai/playfab-todo.md` sit outside them.
- `docs/videos.md`: where trailers and other videos are recorded and kept (in `Downloads\yokai cards\`, never in this repo), the rules for them, and how the first trailer was made. Read it before making a video.

### Local LLM (Ollama)

The user's PC runs Ollama (RTX 5060, 8 GB). Optional, for small drafts only: flavour text, name ideas, rough Japanese. Check everything it writes. Don't use it for code or rules.

- List the installed models: `curl -s http://localhost:11434/api/tags`. `qwen3:8b` is downloaded. Ask before downloading another (several GB each).
- Ask it something: `curl -s http://localhost:11434/api/generate -d '{"model":"qwen3:8b","prompt":"…","stream":false,"think":false}'` (the answer is in `response`). Don't run plain `ollama`: it opens an interactive menu.
- No reply on that port: ask the user to start the Ollama app. If a shell can't find the command, it's `%LOCALAPPDATA%\Programs\Ollama\ollama.exe`.

### Local art AI (ComfyUI)

The same PC has ComfyUI at `C:\Users\sdarr\ComfyUI` (outside this repo), with the Animagine XL 4.0 model. It makes new AI characters and repairs weak ones.

- Start it from that folder, in the background: `.venv/Scripts/python.exe main.py --listen 127.0.0.1 --port 8188`. Stop it when done: it holds most of the 8 GB of graphics memory, which Ollama also needs.
- Scripts are in `yokai-test/`; run them from there with `../.venv/Scripts/python.exe`. An image takes about 20–30 s. Pictures land in `output/`.
- New character: `gen.py PREFIX COUNT --weight 0.3 --subject "tags"`.
- Repair a character, keeping its design:
  1. `prep.py IN.webp NAME [pink]` puts it on a flat key colour. Use `pink` for pale or grey characters and ones with leaves; green otherwise. Damage peculiar to one picture gets its own `if name ==` block.
  2. `redraw.py NAME "tags" --denoise 0.45 --key pink` (or `green`, the default). 0.35 stays closest to the original; 0.5 gives the cleanest lines. Past tags are in `tags.sh`.
  3. If the face is off: `face.py crop`, `redraw.py NAME-face … --shot "close-up, portrait"`, `face.py paste`.
  4. `cut.py IN.png OUT.webp ORIGINAL.webp` removes the background and keeps the original framing, so `artFit` still fits.
- Chibi of a drawing: `chibi.py NAME "tags" --denoise 0.62 --head 1.7 --count 3` (`--art DIR` for the artist's folder). For revealing outfits add `--modest --denoise 0.72 --ip 0.4 --seed 21`. Pick in `chibi-picks.json`, then `chibi-cut.py`.
- Style: clean black lines, flat colours, few colours, clearly adult, and readable as yokai (horns, ears, tails). Look at every result on a light and a dark background, and check hands and eyes close up.

## Architecture

- `src/engine/` never imports from `src/games/`. It reaches the game only through the `@game` alias (Vite `resolve.alias`, plus tsconfig `paths`, plus the config that `scripts/typecheck.mjs` generates).
- `src/engine/data/game.ts` holds the `GameDef` contract: cards, packs, rarities (with `foil`, `reveal`, `inPacks`), economy, card-face hooks, card back, gallery filter, theme, PlayFab title (or null = offline), `storagePrefix`.
- `src/games/yokai/`: `index.ts` (exports `game`), `meta.json` (title, theme colour, read by `vite.config.ts`), data JSON, `theme.css`. Art lives in `public/yokai/` (the build's `publicDir`).
- `art/yokai/` holds the source drawings. Nothing in it is bundled. Final drawings get exported into `public/yokai/`.
- The game turns engine screens on or off (`GameDef.features`, e.g. decks) and can add its own (`GameDef.screens`: a route, an optional bottom-nav tab, and a lazy `load()`). Screens that move 3D cards around use `src/engine/cards/cardTable.ts`.
- Theme colours: use CSS variables, never the gold or vermilion values directly. `theme.css` overrides the engine's; check day mode too.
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
