# Yokai Cards: guide

Yokai Cards is a companion to Yokai Idle, live-ish on PlayFab, with battles against an NPC on the mat at `#/battle`. Code: `src/games/yokai/` and `src/engine/battle/`. Shared commands and rules are in `CLAUDE.md`.

## What to read

Open only what the task needs.

| Task | Document |
| --- | --- |
| Battles: rules, the mat, the NPC, Clear cards | `docs/yokai/current code/yokai-battles.md` |
| The Status Die (a d12 of conditions): more cards, dice rolled together, other dice with pictures | `docs/yokai/ideas/status-dice.md` |
| The design of six dice cards, all built since: Chinchirorin, Kept Die, Daruma, Candle Die, Tanuki, Kitsune | `docs/yokai/ideas/new-dice-cards.md` |
| More for immunities, conditions working together, and dice, with no new art | `docs/yokai/ideas/immunities-and-interactions.md` |
| Clear card attacks check (a snapshot) | `docs/yokai/current code/yokai-clear-attack-audit.md` |
| Battle sounds; music ideas | `docs/yokai/current code/yokai-sounds.md`; `docs/yokai/ideas/music.md` |
| Voicing the tutorial (Kappa, ElevenLabs) | `docs/yokai/ideas/tutorial-voices.md` |
| Anything PlayFab | `docs/yokai/playfab-todo.md`, then `docs/yokai/current code/cloudscript.js` |
| The UI's look (menus playful, battle framed) | `docs/yokai/ideas/ui-direction.md` |
| Art still missing | `docs/yokai/ideas/art.md` |
| The next set (Yayoi) | `docs/yokai/ideas/second-set.md` |
| Player features, missions, what players expect | `player-features.md`, `bonuses.md`, `player-expectations.md` in `docs/yokai/ideas/` |
| Packs, economy, missions, gifts, accounts | `README.md`, the section by that name |

The current TODO and open questions are at the top and bottom of the main `README.md`.


## How it fits together

- Yokai's `cards.json` and `elements.json` are hand-edited (battle cards: yokai, Clear, Item, Supply, Gear, Realm; the nine Realms are admin-only festivals waiting for their Edo sets; see `docs/yokai/current code/yokai-battles.md`). Every set also has element Clear cards (`"fits": "any"`; 60 in Jōmon, 33 in each later set): they go on any yokai, their element icon is their final art, their attacks roll d4 to d20 (single rolls, ranged rolls with several outcomes, handfuls of dice) and sit slightly below the power curve; the ones outside Jōmon are `adminOnly` until their set opens. Source art is in `art/yokai/`, phone-sized `.webp` copies in `public/yokai/`. Every Jōmon yokai has the name and drawing Yokai Idle gives it (Idle's `scripts/yokai-cards-art.json`): keep the two the same. That includes 36 of the artist's yokai (Oni, Kappa, Yuki Onna…), which show Idle's retouched versions (`characters/ai/oni.webp`). Most of the Shadow/Spirit yokai have AI-made art (`art` under `assets/characters/ai/`, `artist` "OttoTsuma (AI)") and kept their old `shadow-…`/`spirit-…` ids, so saves still work. Changing Yokai's packs, economy, gifts or card data needs a title-data redeploy.
- **The game rules exist twice**: client (`src/engine/services/roll.ts`, `freePacks.ts`, `LocalBackend.ts`) and server (`docs/yokai/current code/cloudscript.js`). Keep them in step.
- Yokai's look: Yokai Idle's "shrine" style (the engine's default palette in `style.css`), restyled in `src/games/yokai/theme.css`: playful menus with green main actions, darker framed battles (`docs/yokai/ideas/ui-direction.md`).

## Commands

Battles:

- `npm run battle:test`: parses every Yokai card's battle text, checks every kind of effect (`scripts/battle-checks.mjs`; a new effect needs a check there), and runs NPC-vs-NPC games (Vite ssrLoadModule, no browser). Run after touching `cards.json` or `adminCards.json` text or `src/engine/battle/`. The same fingerprint before and after means the cards play the same.
- `npm run battle:arena -- a=best b=smart pairs=50`: which NPC level plays better (`src/engine/battle/think.ts`: `best` = opponents, `smart` = Auto, `simple` = the tutorial). Run it after changing how the NPC plays; heavy on CPU. The NPC must never use hidden cards or coming dice (`battle:test` checks).
- `npm run shots -- battle-play`: plays Yokai's battle mat with the mouse (drag, ki, attack) and saves `shots/play-*.png`; `-- battle` lets Auto play instead

Cards:

- `adminCards.json` (the later sets' cards, admin-only until each set opens) is **edited by hand**: never write a script that regenerates it. Each card has its own `setId`, `number` and `rarity`. Run `battle:test` after changing it. The later sets' solo battles are in `src/games/yokai/battle/challenges.json` (also by hand), their first-win missions in `economy.json`.
- A card that isn't named after a card of ours is called "Admin <set>-<number>" until it gets a name. It can take a name and picture from Yokai Idle: `src/games/yokai/adminLooks.json` lists the ones given so far. All printings and forms of one yokai share one drawing. Until a yokai has a drawing of its own, it can show another's painted black or white (`"look"`: Shadow or Spirit). To give one a look: add it to `adminLooks.json`, run the import script below, then set `name`, `baseJa`, `art`, `artFit` and `artist` on every printing of it, and change the name in `named.base` and in the texts that mention it.

Art:

- `src/games/yokai/cardObjects.ts`: the card pictures of objects (dice, omikuji, charms), built from 3D shapes and drawn by the game when a card needs one (`"art": "code:<name>"`; no picture files). Add an object there when an Item or Gear has no picture. If it can't be drawn, the card shows its element's icon.
- `node scripts/build-portraits.mjs`: cuts Yokai's profile pictures (faces) out of the card art into `public/yokai/assets/portraits/`. Run it after adding a yokai to `src/games/yokai/portraits.json` or changing its art.
- `node scripts/import-idle-art.mjs`: copies Yokai Idle's other character art (not by the artist; Idle credits it to OttoTsuma) into `art/yokai/ai/` and makes the card-sized copies listed in its `CARD_ART` and in `adminLooks.json` (`public/yokai/assets/characters/ai/`; item and place icons need no copy, the cards use Idle's own PNGs in `assets/icons/_ITEMS/` and `assets/icons/_ICONS/SKILLS/`). It never edits `cards.json`. It needs the Yokai Idle repo (`../idle`, or `IDLE_DIR`).

PlayFab:

- `docs/yokai/playfab-todo.md`: what on the PlayFab side is broken, out of date or missing (updated 17 December 2026). Read it before any PlayFab work.
- `npm run playfab:test`: runs `docs/yokai/current code/cloudscript.js` (Yokai's server) locally against a fake PlayFab. Run it after touching game rules or CloudScript.
- `npm run playfab:lock`: previews the rules that stop anonymous PlayFab accounts. **`-- --apply` changes the live title. Ask before running.** Guests must never call PlayFab: every account counts towards the 1,000-player limit.
- `npm run playfab:deploy`: **pushes live to PlayFab title 139BC9. Ask before running.** `-- --dry-run` is safe.
