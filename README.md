# Yokai Idle: Card Game — Plan

# TODO

**Shared Koban:** the live title already has a saved key for Yokai Idle, not tested yet. Keep it or turn it off: `docs/yokai/playfab-todo.md`, section 4.

**Next PlayFab pass — player statistics.** Record more of what players do, for a statistics page and achievements. PlayFab side only; nothing is built yet. Plan: [Player statistics (planned)](#player-statistics-planned).

**Needs a PlayFab deploy (once merged to `main`):** collection goals, emblem stats (element wins, streaks), spaced level packs, the once-only cosmetics and the Level-up Pack (23 December 2026). Until then signed-in players get the old level rewards, their group goals fail quietly (`celebrate.ts` tries again next session), and element wins and streaks aren't counted for them.

**Next PlayFab pass — everything else.** The server was brought up to date on 17 December 2026. Next: install the Google add-on and play through signed in on localhost, then daily missions and Kitsune's Trick for signed-in players. The full list, in order: `docs/yokai/playfab-todo.md`.

## Art still to draw: 334 pictures

| What | Pictures | Cards they cover |
| --- | --- | --- |
| Yokai, later sets | **327** | 1,042 |
| Items, supporters, tools and stadiums, later sets | **7** | 11 |
| Jōmon | 0 | – |
| **Total** | **334** | 1,053 |

| Wood | Shadow | Water | Light | Earth | Toxic | Lightning | Fire | Ice | Wind |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 54 | 46 | 46 | 45 | 42 | 34 | 24 | 15 | 14 | 7 |

- The 7 are later-set Items, Supplies, Gear and Realms that still show "Admin …" and an icon.
- Clear cards need none: they show their element's icon and the yokai underneath.
- Cards without a name are called "Admin …" in `adminCards.json`. Looks given out so far: `src/games/yokai/adminLooks.json`. Every yokai now has a picture: those without a drawing of their own show a chibi or another yokai's drawing as a Shadow or Spirit (`"look"`).

## Reviews and coverage

| Date | What | By | Notes |
| --- | --- | --- | --- |
| 16 December 2026 | [Yokai Cards｜鳥居が透ける、妖怪のカード【Owly Spotlight】](https://youtu.be/RaWsOLVW8xY) | [Studio Wis](https://www.youtube.com/@StudioWisGames) | YouTube, 5 minutes, Japanese with subtitles. Plays the browser version: opens a Water and a Wood pack, then the gallery, the see-through card and the deck builder. No battles. The narration is an AI voice (AivisSpeech). Links to the [itch.io page](https://ottotsuma.itch.io/yokai-cards). |

## Running it

```bash
npm install
npm start            # Yokai Cards at http://localhost:3000 as a player sees it (no admin tools)
npm run dev          # the same with the admin tools
npm run dev:lan      # Yokai, also reachable from a phone on the same Wi-Fi
npm run typecheck    # the game, plus the engine/game boundary check
npm run build        # → dist/yokai/
npm run battle:test  # Yokai's battles: every card's text parses, then NPC-vs-NPC games
npm run playfab:test # Yokai's server rules against a fake PlayFab
```

| URL / command                              | What it does                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `#/` | Home: player level, News, Gifts, Missions, wallet, the pack carousel and Open |
| `#/packs` | Pack screen: Open 1 / Open 10, pay with, History, Odds, points, Change pack |
| `#/open?count=1&pack=set1-fire&pay=JS` | Pack opening. `count` is 1 or 10; `pay` is `free`, `timer`, `gift` or a currency the pack takes (ignored in Dev mode)                                                                                                                                                                                                                                                           |
| `#/gallery`                                | Your collection and collection rewards. `#/gallery?all` reveals every card (dev button on the page too)                                                                                                                                                                                                                                       |
| `#/battle` | Battle: tutorial, random battle, challenges |
| `#/decks`, `#/deck?id=…` | Saved decks, and the deck builder |
| `#/exchange?pack=…` | Point Exchange: buy cards with points |
| `#/player` | Player page: level, XP, battle record, collection |
| `?reset` | Clears the Dev mode (local) collection on load, e.g. `/?reset#/`. Doesn't touch PlayFab |
| `npm run shots -- flow`                    | With the dev server running, plays home → open → reveal → new cards → home → gallery → card viewer in headless Edge/Chrome and saves screenshots to `shots/`. `COUNT=10` for Open 10, `W=1280 H=760` for desktop size. **Heavy:** headless browsers draw the 3D on the CPU, so Open 10 runs at ~1–2 fps and can max out an older laptop's CPU |
| `npm run shots -- battle` / `-- battle-play` | The battle mat: Auto plays, or the mouse does (drag, ki, attack). Saves to `shots/` |
| `npm run shots -- gallery [all]`           | Full-page screenshot of the gallery                                                                                                                                                                                                                                                                                                           |

### Players, sign-in and Dev mode

Three ways the game runs, picked at start-up:

|                             | Dev mode (dev builds only)                   | Guest (not signed in)                            | Signed in (Google / email)                                    |
| --------------------------- | -------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------- |
| Where it runs               | Entirely in this browser                     | Entirely in this browser, **no PlayFab account** | PlayFab title `139BC9`                                        |
| Packs                       | Free and unlimited (or real prices, with Free packs off in Settings) | A free pack (timer), or Toki Lanterns | A free pack (timer), or Toki Lanterns; the server rolls them |
| Collection, wallet, history | `localStorage` (`yokai-cards:collection:v1`) | `localStorage` (`yokai-cards:guest:v1`)          | The player's PlayFab read-only player data                    |
| Free-pack timer             | Not used                                     | One every 12 hours (device clock), up to 2       | One every 12 hours (server clock), up to 2                    |
| Testing tools (Settings)    | Add currency, reset                          | Add currency / free pack, reset                  | Add currency / free pack (needs `--dev-tools=on`)             |

**Sign-in is the same as Yokai Idle on the web: Google, or email + password** (create account, forgot password). Steam and Apple come later, not on the web. There is **no anonymous PlayFab login**: a PlayFab account only exists once a player signs in or registers, so Game Manager only ever lists real players. New accounts are closed on the websites for now: a Google sign-in makes one only on localhost (`GOOGLE_SIGN_UP` in `auth.ts`), and email sign-up is blocked (see `docs/yokai/playfab-todo.md`). Sign-in never shows on CrazyGames. The Sign in button (Settings → Account) shows only on localhost and for admins (`signInOffered` in `src/engine/services/mode.ts`); everyone else plays as a guest. An admin on a device that hasn't signed in yet taps the Settings title seven times to open sign-in. A guest is saved on the device. An account has its own cloud collection. A guest's cards, battle record, decks and marks move into a new account once, at its first sign-in (`guestMove.ts`, `importGuest`); currencies, items, points and unclaimed rewards don't, since local saves can be edited. The session is kept in `localStorage` (`yokai-cards:session`); when PlayFab's ticket expires (about a day) the player is asked to sign in again. Signing in or out reloads the game.

Google needs `VITE_GOOGLE_CLIENT_ID` in `.env` (gitignored; on Netlify, in the site's environment variables) (the same public OAuth client ID as Yokai Idle; the button is hidden without it), `http://localhost:3000` (and the hosting address) in that client's Authorized JavaScript origins, and the Google add-on configured on title `139BC9` in Game Manager (add-ons are per title).

The rules are the same in every mode (odds, guarantee, NEW badges, points for packs and duplicates, the shop's monthly limits, rewards, history), so the UI behaves the same; `src/engine/services/roll.ts` / `src/engine/services/freePacks.ts` and `docs/yokai/current code/cloudscript.js` hold the two copies of the rules and must be kept in step.

The Dev mode toggle is available to verified admins on any build. The admin dev server (`npm run dev`, `dev:<game>`) makes everyone an admin; `npm start` doesn't. Offline games can also expose it on the dev server or with `VITE_DEV_TOGGLE=true`.

#### Admins and the dev tools

- The dev tools are Dev mode, Free packs, **Reveal all** in the gallery, and Settings → Testing. In dev builds (`import.meta.env.DEV`), Yokai's admin test packs are available locally without signing in. Release builds show the tools and packs only to a signed-in player whose read-only player data has `admin` = `true`. Set it in Game Manager on the player's page (Player Data, read-only); players can't write it.
- Admin test packs open against the local test collection. Hiding them in the client is not server-side authorization; they are not part of the PlayFab pack catalog. PlayFab's `devToolsEnabled` flag still controls server test grants.
- **Where saves go:** Dev mode and Guest keep separate saves on the device (`yokai-cards:collection:v1` and `yokai-cards:guest:v1`, with decks in `decks:dev` / `decks:guest`, and favourites and the wishlist in `marks:dev` / `marks:guest`). If Dev mode disappears, nothing is deleted: the game just opens the Guest save until Dev mode is back.

**Wiping play-test saves:** raise `saveVersion` in `src/games/yokai/meta.json` and `SAVE_VERSION` in `docs/yokai/current code/cloudscript.js` together. Every older save, on devices and on PlayFab, is deleted the next time it loads. Never change `storagePrefix` for this.

Controls:

- **Home:** swipe the packs or use ‹ › to browse, then tap the front pack or **Open** to go to its pack screen. The wallet's first pill counts down to the next free pack, then shows a mini pack (×2 when two are saved).
- **Pack screen:** drag the pack to spin it and see the back. Open 1 uses a waiting free pack; with none, and for Open 10, a sheet from the bottom shows how many Toki Lanterns it takes and how many you have. Too few: you can't open. **Change pack** lists every pack, **Odds** shows the drop rates, **History** your last 50 pulls, and the round points button opens the Point Exchange.
- **Battle:** see [Battles](#battles).
- **Opening:** drag the pack body to turn it around (←/→ before tearing). Swipe across the top seal to tear (Enter/Space) — from the front _or_ the back. Opened from the front, the cards come out face up; opened from the back, they come out face down and each one is tapped to flip it (drag a face-down card sideways a little to peek; it springs back). Drag on the empty space beside the cards to turn the whole stack. Then swipe or tap to send it away (Space/arrows do both). In Open 10, every set comes out the same way up as the first pack. Tap during an animation to fast-forward. Skip / Esc jumps to the end.
- **Gallery:** the progress bar at the top shows how much of the set you own, with a marker per reward; reached rewards get a **Claim** button (and a number badge on the home screen's Gallery button).
- **Card viewer (gallery):** drag to turn the card (it settles on its front or back), mouse wheel or pinch to zoom, tap outside / Esc / Close to dismiss.
- **Share** (on the reveal and in the card viewer): makes a picture of the card with the game's name under it and opens the share sheet, or saves the picture where the browser has none.

## Concept

A Three.js card-collecting game built around a tactile booster-pack opening experience. Phase 1 was only the feel of opening a pack. Yokai Cards now also has a collection, a deck builder and battles against an NPC.

## Decisions so far

| Area                 | Decision                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scope | Pack opening, the collection and its economy, decks, and battles against an NPC. Foil and rarity effects are a first pass. |
| Platforms            | Phone (portrait) is the primary target; desktop must also work well.                                                                                                                                                                                                                                                                                                                                             |
| Stack                | Vite + TypeScript + Three.js. GSAP for animation timelines.                                                                                                                                                                                                                                                                                                                                                      |
| Card faces           | Drawn onto an offscreen `<canvas>` at load time from card data + art, used as a texture.                                                                                                                                                                                                                                                                                                                         |
| Cards | Hand-edited battle cards: yokai, Clear, Item, Supply and Gear. The yokai started from Yokai Idle. See [Card data](#card-data). |
| Card layout | Full-art: the character over the whole card on an element-coloured background, with HP, attacks, weakness and retreat for battles. The border shows the element (Items blue, Supplies orange, Gear green); stars show the rarity. |
| Face-down cards | Every Yokai card has the same back and the same plain sides, so a face-down card doesn't give away its rarity. |
| Art credits          | Every yokai shows "Illus. <artist>" (`artist` in `cards.json`). Only art by the Yokai Idle artist, Erdjie Bund, is used on `main` and `dev`. The `AI` branch also uses AI-made art from Yokai Idle, credited "OttoTsuma (AI)" (see [Card data](#card-data)).                                                                                                                                                                                                                                                                                |
| Look and feel        | Yokai Idle's "shrine" style so both games feel like one maker's: navy/parchment panels, warm gold borders, vermilion hover and main actions, cut-corner "buy" button, shrine background art. Fonts M PLUS Rounded 1c (UI/text) and Yusei Magic (titles), also used on card faces. Day and night themes (night default) with Yokai Idle's sun/moon switch. Plain CSS variables in `src/engine/style.css`; no UI library. |
| Pack art             | Placeholder wrapper drawn in code. Plan: one pack design per age, built around that age's festival (see [Sets and packs](#sets-and-packs-plan)).                                                                                                                                                                                                                                                                 |
| Testing              | Desktop browser during development; Android once it's ready.                                                                                                                                                                                                                                                                                                                                                     |
| Tooling              | Node 22, npm.                                                                                                                                                                                                                                                                                                                                                                                                    |
| Players | Single player only. Battles are against an NPC; no PvP. |
| Backend              | PlayFab (classic CloudScript + player data): Google / email sign-in, collection and wallet kept server-side, server-side pack rolls; guests play locally with no account. Connected; Dev mode runs the same rules locally for testing.                                                                                                                                                                           |
| Business model       | Free-to-play: a free pack every 12 hours (up to 2 saved), Toki Lanterns (missions, challenges, the shop) shorten the timer to open more, every pack and duplicate gives points that buy single cards, Zeni (missions, challenges) and premium Koban (real-money store not built yet) buy lanterns in the shop.                                                                                                                                                                                                                                                                             |
| Deck builder | Written fresh in the engine: 20 cards, at most 2 with the same name (`copiesByName`), 1 to 3 ki, up to 20 decks (`deckRules` in `src/games/yokai/index.ts`). |
| Packs | No bulk discount on Open 10. The guarantee stays as it is: Epic or better within 10 packs. |

## Phase 1: pack-opening prototype

### Reference

Reference video of a mobile TCG pack opening. Use it for **feel and timing only** — card frames, pack art, layout, and branding are our own. Step through it frame by frame to fill in the timing sheet below.

### Sequence (state machine)

```
Home ──Open 1 / Open 10──▶ PackFocused → Tearing → AutoRip → WrapperExit → StackSettle → Revealing
                                                                                ▲             │
                                                       next set (Open 10) ──────┘◀────────────┤
                                                                                              │
Home ◀── Continue ◀── Gallery: new cards fly into their slots (only if anything was new) ◀────┘
```

- **Open 10:** the packs stand one behind the other. The player tears the front one; the seals of the other nine pop off one by one (AutoRip). Only the front wrapper drops on screen (the others fall away with it). After each pack's cards, the next set slides in already out of its pack.
- **Contents are paid for and rolled when the first tear completes**, not when the opening screen loads, so backing out before tearing doesn't spend anything. With PlayFab that's a server round trip; the rip animation plays while it's in flight. If it fails (no connection, not enough currency), a "Couldn't open the pack" panel explains why and offers Home; the server saves the charge and the cards in one write, so a failure charges nothing.
- **Recap:** after the last card, "Your pulls" lists every card from every pack (one row per pack, NEW tags on first-time cards, a Jomon Shell badge with the payout on each duplicate, and the totals earned); tap one to enlarge it. Its button reads "Add N new to gallery" or "Continue".
- **End:** if anything was new, the app goes to the Gallery and each new card flies from the centre of the screen into its slot (silhouette → card, counter ticks up, NEW frame). Tap or Skip finishes instantly; Continue goes home. Duplicates are added to the counts silently. If nothing was new, it goes straight home.

| State             | What happens                                                                                                                                                                                                                                                                                                                                                                | Input                                | Draft timing              |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ | ------------------------- |
| Home → pack screen | Home's carousel picks a pack; the pack screen shows it in 3D with pay with, Open 1 / Open 10 and their prices (disabled with a reason when you can't afford it), History and Odds. | Drag, tap | — |
| PackFocused       | Pack sways and follows the pointer; drag its body to turn it and see the back (settles front or back). Hint light along the top edge.                                                                                                                                                                                                                                       | Swipe across top edge / drag to spin | —                         |
| Tearing           | Tear line follows the finger along the crimp. Glow along the torn edge. Releasing before ~60% snaps back; past it, the tear completes on its own and the strip flies off.                                                                                                                                                                                                   | Drag                                 | ~0.3s auto-complete       |
| WrapperExit       | Light burst from the opening. Wrapper slides down and out of frame while cards stay in place. Sparkle particles rise. If the pack holds an Epic or better, the burst takes that tier's colour, is bigger the rarer it is, and the screen flashes faintly: a tell before the reveal.                                                                                         | None (tap = skip ahead)              | ~0.8s                     |
| StackSettle       | Card stack (visible thickness) eases to centre with a slight 3D tilt.                                                                                                                                                                                                                                                                                                       | None                                 | ~0.4s                     |
| Revealing         | Face up (opened from the front): drag/flick or tap sends the top card away. Face down (opened from the back): tap flips the top card first (lift, turn, settle; rarity sting + NEW badge after). Epic and up: a flare of the tier colour behind the card, a sparkle rush and vibration; Legendary and up also flash the screen. Legendary and up have a rainbow foil sheen. | Tap / drag / flick                   | ~0.42s flip, ~0.25s flick |
| AutoRip           | Open 10 only: the seals of the packs behind pop off one by one.                                                                                                                                                                                                                                                                                                             | Tap = fast-forward                   | ~1.2s for 9               |
| NextPack          | Open 10 only: the next pack's cards slide up into place, already unpacked, then Revealing.                                                                                                                                                                                                                                                                                     | Tap = fast-forward                   | ~0.55s                    |
| Gallery placement | New cards one at a time: pops in at the centre, glides into its slot, then a pause to see it land (1s for ≤10 cards, shorter for big hauls, min 0.4s).                                                                                                                                                                                                                      | Tap / Skip, then Continue → Home     | ~1.3–2s per card          |

Timings are placeholders — tune them from the reference video.

Rules for the sequence:

- The pack's contents are rolled **before** the animation starts. The animation only presents a result.
- Reveal order: lowest rarity first, best card last.
- Every animated state can be fast-forwarded with a tap. A Skip button (and Esc) jumps to the end once the pack is torn. There's no Home button while opening: you finish or Skip first.
- Respect `prefers-reduced-motion`: shorter, simpler transitions.

### Card rendering

- Card size ratio 63:88. Face texture rendered at 1024 × 1430.
- Card mesh: rounded box with real thickness (needed for the stack), front face texture, shared back texture, edge colour.
- Face drawn on a canvas from a **template**, layered back to front: border (the element's colour for Yokai), background, character art, name bar with element icon and HP, the battle rows (Clear slots, ability, attacks), weakness and retreat, "Illus." credit, star row, set number. Clear cards are see-through, with the yokai they fit faded behind them.
- Source art is full-body with transparency and varies wildly in size (500px to 6000px tall). The game's copy is resized to max 1536px tall WebP. Each card stores `artFit` (zoom + position) so the character can be framed per card.
- Text is drawn with the canvas 2D API, so fonts must be loaded (`document.fonts.load`) before rendering faces.
- Faces for a pack are rendered while the player is tearing, so they are ready before the reveal.
- **Foil** (`cardMesh.ts`; a rarity can add a pattern of rays, stars or waves with `foilPattern`): Epic cards and up get an extra layer over the face: a soft rainbow band that sweeps across on its own and slides further as the card tilts (shader driven by the face's angle to the camera), drawn additively so it only brightens the art. Strength per tier is `foil` in the game's `rarities` (`src/games/yokai/index.ts`). Also on the gallery's 3D card viewer.

### Pack wrapper

- Placeholder: flat box with crimped top and bottom edges, canvas-generated art, and a simple shiny material with an environment map.
- Top strip is a separate mesh (or masked region) so it can be torn away.
- Real wrapper art slots in later at the same texture size.

### Layout and input

- Design around a portrait 9:16 stage. On landscape/desktop, keep the stage centred and fit to height; the background fills the rest.
- Pointer Events for touch and mouse with one code path. Keyboard: arrows/Space to flick, Enter to confirm, Esc to skip.
- Cap device pixel ratio at 2 for performance on phones.

### Performance

- **Adaptive quality** (`scene/stage.ts`): the stage measures its own frame rate. If it stays under ~48 fps for two 1.5s samples in a row, it renders at the next lower resolution (2 → 1.5 → 1.25 → 1 → 0.75) and adds `body.low-power`, which turns off the background blurs (`backdrop-filter`) on the recap and gallery header. It never steps back up during a session (no flicker); a reload starts at full quality again. The console logs `[stage] frames running slow, render scale lowered to …` when it happens.
- No layout reads in the frame loop: the home carousel measures its box only when it resizes, and the NEW badge moves with `translate` rather than `top`.
- Laptops with two graphics chips: Chrome may run on the weaker built-in one. Check `chrome://gpu` (`*ACTIVE*` line); set Chrome to "High performance" in Windows Settings → System → Display → Graphics (and the NVIDIA Control Panel if needed), then restart Chrome.

### Audio and haptics

- Sounds: tear, whoosh (wrapper out), card flick, new-cards chime. Sound toggle on every screen; volume slider in Settings.
- Yokai's battles and battle menus play real sound files: `docs/yokai/current code/yokai-sounds.md`.
- Haptics via `navigator.vibrate` where supported (Android); silently skipped elsewhere.

### Phase 1 is done when

- [x] In a desktop browser you can tear a pack, flick through 5 cards using Yokai Idle art, with NEW badges.
- [x] Card set with element icons and artist credits (now 281 battle cards).
- [x] Collection (owned counts and seen cards) persists locally between sessions.
- [ ] Checked on an Android phone (touch feel, haptics, performance).
- [ ] Timings tuned against the reference video.
- [x] Home screen with pack select, Open 1 / Open 10, gallery with collection counts and 3D card viewer.
- [x] Pack select carousel with more than one pack (Fire, Water and Wood).
- [ ] Real wrapper art (`docs/yokai/ideas/art.md`) and pack-opening sounds (`docs/yokai/ideas/music.md`).
- [x] Wallet, prices, Toki Lanterns, free-pack countdown and mini pack.
- [x] Opening against PlayFab (Dev mode off), with Dev mode for free local testing.
- [ ] Tested end to end against the deployed PlayFab title (deploy, then the [test list](#testing-against-playfab)).
- [x] First pass of rarity effects: coloured burst tell, reveal flare and flash, foil on Epic+.
- [x] Published odds, bad-luck guarantee, collection rewards, pull history.

## Data

### Card data

Yokai Cards is a battle card game now (see [Battles](#battles)). It has 281 cards: 107 yokai, 108 Clear, 32 Items, 9 Supplies, 16 Gear and 9 Realms. 226 are in Set 1 (Jōmon), 7 are Promo-A, 39 are other level rewards and the 9 Realms wait, admin-only, in later sets. `src/games/yokai/cards.json` and `elements.json` are **hand-edited**; the old `import-yokai` script is gone, so nothing overwrites them and no deleted art comes back.

- **Shadow and Spirit yokai**: 62 **Shadow …** (black) and **Spirit …** (white) yokai started as silhouettes of the drawings we have (`"look"` in `cards.json`: the game paints the drawing black or white, so there are no separate pictures). Every Jōmon yokai now has the name and drawing Yokai Idle gives it (its `scripts/yokai-cards-art.json`), so the two games match. Nearly all of that art is AI-made (`node scripts/import-idle-art.mjs` → `public/yokai/assets/characters/ai/`, sources in `art/yokai/ai/`). The cards have a new name and lore (Jinmenju, Kunoichi, Amabie…) but the same `shadow-…`/`spirit-…` id and battle numbers; Hiderigami is on three cards. Only Spirit Umibōzu, Shadow Zashiki Warashi and Shadow Bakecyochin keep their Shadow/Spirit name, with another look of that yokai. The later sets' cards (`adminCards.json`) get looks the same way: a later printing of a card we already made looks like our card, `src/games/yokai/adminLooks.json` gives 211 more a leftover Idle drawing or chibi (a Great one is "Great …", an Ancient one "Ancient …"), and the trainer cards an Idle item or place icon. On 21 December 2026 the other 327 yokai there got a look too: 108 new chibi (made in ComfyUI from our drawings, two of them from the artist's Karasu Tengu and Kitsune; sources in `art/yokai/ai/new/`) and 219 Shadow/Spirit versions of our full drawings (`"look"`), until each has a drawing of its own. All 2,234 yokai have a picture; 349 of the 359 trainer cards do, the others still show "Admin …" and an icon. Their Clear cards show the yokai they go on.
- **Yokai** (`kind: "yokai"`): one per character in `art/yokai/characters/`, all by Erdjie Bund. Name, rarity, framing and lore came from Yokai Idle (`Onigashima.json`). Each has `hp`, `weakness` (one of its element's two in `elements.json`), `retreat`, `attacks`, `clearSlots` (0 to 2 blank rows for Clear cards) and optionally `ability`; Legendary and Unique are `great` (2 points).
- **Clear cards** (`kind: "clear"`, `clearStage` 1 or 2): add `hpBonus` and one `attack` (sometimes an `ability` too) to a yokai they fit. `fits` lists the yokai or elements.
- **Items**, **Supplies** and **Gear** (`kind: "item"` / `"supply"` / `"gear"`): `effect` text, art from `assets/icons/_ITEMS/`. Gear attaches to a yokai, one each. `packs: []` keeps a card out of every pack (promo cards and the other level rewards).
- Art: originals live in `art/yokai/characters/` (not bundled). The game loads `public/yokai/assets/characters/<card id>.webp`, resized to 1536 px tall with `sharp` (quality 88).

### Rarity

Adapted from Yokai Idle; defined in `rarities` in `src/games/yokai/index.ts`. Stars give a colour-blind-safe cue alongside the colour. Every Great yokai is Epic. Jōmon has 24 Legendary and 36 Mythic cards: its element Clear II and Gear against conditions are Mythic, and its condition and new-mechanic Clear I, the new printings of old yokai and Hex Scroll are Legendary. No card is Unique now.

| Tier      | Stars                        | Colour    | Notes                                                                                                                                                           |
| --------- | ---------------------------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| common    | ★                            | `#B4B4B4` | Takes junk's grey; gold reads as high rarity, so it moves off common.                                                                                           |
| normal    | ★★                           | `#4169E1` |                                                                                                                                                                 |
| rare      | ★★★                          | `#BA55D3` |                                                                                                                                                                 |
| epic      | ★★★★                         | `#FF0000` |                                                                                                                                                                 |
| legendary | ★★★★★                        | `#FFA500` |                                                                                                                                                                 |
| mythic    | ★★★★★★                       | `#7000FF` | Top of the normal pull ladder.                                                                                                                                  |
| unique    | ◆ (single diamond, no stars) | `#FF00FF` | One-of-a-kind / event cards. Its own symbol instead of stars, so it reads as a different category rather than "one more star". One large filled gem, not a row. |

Dropped: `junk` (no place in packs), `intermediate` and `advanced` (too close to their neighbours). `growth`, `quest` and `story` aren't rarities; they can become card tags later if needed.

Each tier has a sort order (reveal order). Reveal treatment so far: Rare and up get a reveal sting (more notes per tier); Epic and up a coloured flare, sparkles, vibration, a screen flash and rainbow foil, plus the rarity's own `moment` (`scene/revealFx.ts`; Yokai: Epic embers, Legendary rays, Mythic and Unique an eclipse).

### Sets and packs (plan)

One set per Yokai Idle **age**, with that age's festival as the pack theme. Jōmon (`set1`) is made; Yayoi, Kofun, Asuka, Hakuhō, Heian, Kamakura and Muromachi (`src/games/yokai/ages.json`) show blacked out in Change pack until they are. Festival icons are already imported (`public/yokai/assets/icons/festivals/`). Each wrapper uses the festival float as its centrepiece, with the age's yokai around it and an age colour palette. Which yokai belong to the later ages still needs deciding.

### Pack

Packs live in `src/games/yokai/packs.json`. Each has its own odds, prices and an `art` block that drives the placeholder wrapper: which characters are on the cover, background/title/back colours, title and subtitle. Adding a pack there adds it to the home carousel (and to PlayFab title data on the next deploy).

Set 1 is split between three packs, **Fire**, **Water** and **Wood**: each card's `packs` in `cards.json` says which it drops from. A card with no `packs` drops from all three (`localPack` in `src/games/yokai/index.ts`; `scripts/playfab-build.mjs` writes the same list into title data as the pack's `cards`, and the server only drops those). Each pack holds 154 cards. The three share one points currency, so Jomon Shells buy any of the set's cards.

```json
{
  "id": "set1-fire",
  "setId": "set1",
  "name": "Fire Booster",
  "prices": {},
  "art": {
    "cover": ["kasha", "kyuubi-no-kiune", "yatagarasu"],
    "title": "YOKAI",
    "…": "colours"
  },
  "slots": [
    { "count": 3, "odds": { "common": 100 } },
    { "count": 1, "odds": { "normal": 90, "rare": 5, "epic": 1.666, "legendary": 2.572, "mythic": 0.762 } },
    {
      "count": 1,
      "odds": { "normal": 60, "rare": 20, "epic": 6.664, "legendary": 10.288, "mythic": 3.048 }
    }
  ]
}
```

**Cards per pack** is the sum of the slots' `count`, so each pack can have its own size (one with 6 cards, another with 1). The wrapper's "N cards" text follows it. Odds are weights; they don't need to add up to 100. `prices` is per pack; a currency missing from it can't buy that pack. Open 10 costs 10×.

### How a pack is rolled

Each slot rolls a tier using its weights, then picks one of the pack's cards of that tier uniformly at random (unique cards are never in packs). If a tier has no cards, it falls back to the nearest lower tier. About 8% of packs hold an Epic (a Great), 1 in 8 a Legendary and 1 in 26 a Mythic. The admin packs have the same weights (`FULL_SLOTS` in `src/games/yokai/index.ts`). The results are then sorted lowest tier first, so the best card is revealed last.

**Bad-luck protection** (`pity` in `src/games/yokai/economy.json`): the player's counter counts packs in a row with nothing Epic or better. When 9 have missed, the 10th pack's last card is rolled only from that slot's Epic-or-better odds (renormalised), among the tiers the pack really has (never falling back below Epic); a pack with nothing Epic or better gives its best tier. Any Epic+ resets the counter.

The **Odds** window on the pack screen publishes all of this: per-card chances after fallback, the chance of at least one Epic+, the guarantee (and how many packs until yours), missing tiers, and prices. App stores require published odds for paid random items.

### Pack result

```json
{
  "packId": "set1-fire",
  "cards": [{ "cardId": "kasha", "isNew": false, "shells": 25 }]
}
```

`shells` is the pack's points a duplicate paid (0 for new cards).

### Player data

The same fields in both modes; Dev mode keeps them in `localStorage` (`yokai-cards:collection:v1`), PlayFab in the player's read-only data (only CloudScript can write it).

| Field                                      | Dev mode      | PlayFab                                                                                 |
| ------------------------------------------ | ------------- | --------------------------------------------------------------------------------------- |
| Owned count per card                       | `owned`       | Read-only data `cards`: `{ cardId: copies }`                                            |
| Wallet (KB, ZN), points, free and gift packs | `balances`, `tokens`, `free`, `freeAt`, `giftPacks`, `giftPacksOf` | Read-only data `wallet` (its layout is at the top of `docs/yokai/current code/cloudscript.js`) |
| Packs opened                               | `packsOpened` | Read-only data `packsOpened`                                                            |
| Bad-luck counter                           | `pity`        | Read-only data `pity`                                                                   |
| Claimed rewards                            | `claimed`     | Read-only data `milestones`                                                             |
| Pull history (last 50 cards, newest first) | `history`     | Read-only data `history`: `[{ t, p, c, n }]` = time, pack, card, new                    |
| Claimed gifts, levels and missions | `giftsClaimed` | Read-only data, written by `claimGift` |
| Battle and mission counters | `stats` | Read-only data `stats`, written by `addStat` |
| Today's daily missions | `daily`: `{ day, counts, claimed }` | Not built yet |
| Seen cards (NEW badge)                     | `seen`        | Not stored: NEW = not owned before this opening                                         |

Read-only data can only be written by CloudScript, so players can't edit their own counters.

### Collection rewards

Defined in `milestones` in `src/games/yokai/economy.json`. Progress counts **distinct** pullable cards of the set (unique cards don't count); percentages round up.

| Reward     | Set 1 owned | Pays                        |
| ---------- | ----------- | --------------------------- |
| `set1-25`  | 25%         | 6 Toki Lanterns |
| `set1-50`  | 50%         | 12 Toki Lanterns |
| `set1-75`  | 75%         | 24 Toki Lanterns |
| `set1-100` | 100%        | 48 Toki Lanterns |

**Collection goals** (23 December 2026): a milestone with a `group` counts only that group's cards (`GameDef.collectionGroups`; Yokai's are each card's kind and elements). Jōmon has one for each element (`set1-fire` … `set1-toxic`: 1 pack and 6 Toki Lanterns, 2 packs for the big elements of 30+ cards) and for every Supply, Item and Gear card (`set1-supply`, `set1-item`, `set1-gear`: 1 pack and 10 Zeni). They're listed under the set's bar in the gallery ("Collection goals"). The server never learns the groups: `scripts/playfab-build.mjs` writes each goal's card ids into its title data (`groupCards`, which must match `collectionGroups` in `src/games/yokai/index.ts`). Admin-only test cards never count, also for admins.

**They claim themselves** (`src/engine/ui/celebrate.ts`): once the cards are in the collection, the reward is claimed and a window says what it gave and why ("Every Fire card · You own all 26 of them"), with Open your pack when it gave one. The window waits while a pack is being opened, while another window is open, and during a battle (`holdCelebrations`). The gallery's Claim buttons stay for a claim that failed. The server checks the collection and saves the claim and the reward together (so a retry can't pay twice).

### Emblems

Badges on the player page (`GameDef.emblems`, `src/engine/services/emblems.ts`; Yokai's in `src/games/yokai/emblems.ts`). Nothing is saved for them: each is worked out from stats, the player level or a claimed collection reward, so signed-in players keep them on every device. A new one is announced once per device in the same window as the collection rewards. Yokai's 23: all of a set's challenges, the full collection, Expert wins (1 and 10), win streaks (3, 5, 10 in a row), battles won (25, 100, 250), levels 10 and 25, 10 wins with each element in the deck's ki, and all ten elements. The pictures are icons the game already had (`docs/yokai/ideas/missing-from-pocket.md`, "Emblems").

An emblem's stats must be counted by the server (a mission, XP or a repeat reward), so element wins and streaks are missions:

- **Element wins:** `wonWith-<element>`, counted on a win for each element the deck makes ki from (at most 3). Visible missions "Fire adept" etc.: 10 wins, 5 Zeni and 3 Toki Lanterns.
- **Win streaks** in random battles: `streak<3|5|10>-<level>`, counted when a win brings the level's streak to 3, 5 or 10, and every 10 after. Hidden missions `rbs-<level>-<n>` pay the first time (Expert: 4 Zeni, 1 pack, 2 packs + 20 Zeni), shown on the battle's result; `repeatRewards` pays Zeni each time after for 5 and 10. The streak itself is still kept on the device, so the server only checks that the stat comes with a win at that level.

## Battles

You against an NPC with 20-card decks, with dice, ki and Clear cards. `docs/yokai/current code/yokai-battles.md` has the full rules, the design and how the mat behaves.

- **Dice** (d4, d6, d8, d10, d12, d20, 2d6) instead of coins, and **ki** instead of Energy: each deck picks 1 to 3 elements.
- **Clear cards** instead of evolution: they fill a yokai's blank rows, adding HP and an attack.
- **3 points win.** A knocked-out yokai is worth 1, a Great one 2. You also win if the opponent has no yokai left in play.
- **Battle tab** (`#/battle`):
  - **Tutorial:** a scripted first battle with a coach.
  - **Random battle:** four levels, where the NPC brings a random challenge deck, with rewards and win streaks; or pick both decks, from your own or the ten rental decks (one per element, Jōmon cards only) (`battle/rentalDecks.json`).
  - **Challenges:** five set NPC decks of rising difficulty (`battle/challenges.json`), each with a first-win reward.
- **On the mat:** drag cards to play them. Tap a yokai to see it big; on your Active, the attacks, ability and Retreat are the buttons. The big card moves so that no button is under your finger, and a double tap can't attack. **Auto** plays your turns for you.
- **Rewards:** XP for player levels, and missions (see [Gifts and News](#gifts-and-news) and [Missions](#missions)).

The card text in `cards.json` **is** the rules: `src/games/yokai/battle/cards.ts` reads each sentence into an effect, so changing a number in the text changes the battle. Run `npm run battle:test` after editing it; it fails on text it can't read.

Not built yet: music (`docs/yokai/ideas/music.md`) and server-checked wins (the server takes the client's word).

## Code structure

The code is split into a game-agnostic **engine** (`src/engine/`) and one folder per game (`src/games/<game>/`); see [Engine and games](#engine-and-games). The screens only talk to `ctx.backend` (the `Backend` interface), so local and PlayFab are interchangeable without touching the animation code.

```
src/engine/                the shared engine (never imports from src/games; reaches the game via '@game')
  main.ts, app.ts          entry; picks the backend, creates the shared stage, lists the routes
  router.ts, context.ts    hash router; the AppContext passed to every screen
  i18n.ts, text.ts, lang/  translation helper; the engine screens' English and Japanese
  battle/                  battle rules with no DOM: rules.ts (state machine), ai.ts (the NPC's checklist), think.ts (its levels and looking ahead), dice.ts, types.ts, words.ts
  screens/
    hub.ts                 home: player level, news, gifts, missions, wallet, pack carousel
    packs.ts, packList.ts  pack screen (Open 1 / Open 10, pay with, History / Odds, points); Change pack
    exchange.ts            Point Exchange
    opening.ts             pack opening state machine (1 or 10 packs), GSAP timelines, input, rarity effects
    gallery.ts, inspect.ts collection, rewards, new-card placement; 3D card viewer
    decks.ts, deckBuilder.ts   saved decks; the 3D deck builder
    player.ts              player page: level, XP, battle record
  scene/                   renderer + adaptive quality (stage.ts), 3D dice, sparkles, textures
  pack/                    placeholder wrapper art (packArt.ts), the pack with its peeling seal (packMesh.ts)
  cards/                   face renderer (faceRenderer.ts), 3D card + foil (cardMesh.ts), cards you drag between zones (cardTable.ts)
  data/                    game.ts (the GameDef contract), types, catalog, economy, rarities, decks, card levels
  services/
    Backend.ts             the Backend interface, PlayerState, price checks, milestone progress
    LocalBackend.ts        Dev mode and guests: everything in localStorage (via CollectionStore.ts)
    roll.ts, freePacks.ts, gifts.ts   the game rules (same as cloudscript.js)
    marks.ts               favourites and the wishlist
    decks.ts, mode.ts, storage.ts     saved decks; Dev mode and admins; storage keys and save wipes
    playfab/               client, sign-in, typed CloudScript calls, PlayFabBackend
  ui/                      modals, bottom nav, wallet, gifts, missions, news, odds, history, settings, recap, HUD…
  audio/sfx.ts             synthesised placeholder sounds (with volume) + vibration
src/games/yokai/
  index.ts, meta.json      the GameDef; title, theme colour, saveVersion
  cards.json, elements.json    hand-edited cards and elements
  packs.json, economy.json, gifts.json, ages.json    packs, currencies and rewards, dev gifts, the later ages
  battle/                  the mat (tableScreen.ts, battle.css, fx.ts), card text → effects (cards.ts), deck picker, tutorial, challenges, rental decks
  i18n/, text.ts           English and Japanese
  adminCards.json, adminLooks.json    the later sets' cards (admin-only) and their looks
public/yokai/assets/       characters/ (card art, WebP), icons/, backgrounds/, brand/, fx/ (battle particles)
art/<game>/                source drawings; never bundled
scripts/                   typecheck, build-all, battle-test, shots, make-*, playfab-build/deploy/test/gift
docs/yokai/                how the game works now (current code/) and plans (ideas/)
docs/yokai/current code/cloudscript.js     server functions (Yokai's PlayFab title)
netlify.toml               builds Yokai for Netlify (guest play)
```

## PlayFab and monetisation

Connected (Dev mode off) but not yet tested end to end against the real title. Nothing is in production.

### Title setup

**Decided:** the card game has its own PlayFab title in the same studio as Yokai Idle, sharing Yokai Idle's player namespace.

| Game                    | Title ID | Mode                               |
| ----------------------- | -------- | ---------------------------------- |
| Yokai Cards (this game) | `139BC9` | Development (1K unique player cap) |
| Onigashima / Yokai Idle | `1DDE45` | Development                        |

Title IDs are public (they ship in the client). The title **secret key** never goes in this repo or the client; it only lives in cloud function settings. Switch to Live before launch (needs a billing plan).

### Currencies

Defined in `src/games/yokai/economy.json` and kept in the player's `wallet` data on PlayFab (not PlayFab virtual currencies: the legacy economy is disabled for this title). Packs are opened with the free-pack timer and Toki Lanterns, so the Open buttons show no price. In a game with no timer item, any pack whose `prices` lists a currency can be opened with it, and the pack screen has "pay with" buttons.

**Zeni has two codes.** The first Zeni (`ZN`) paid for packs and is gone (16 December 2026): old balances and old unclaimed gifts turn into 1 Toki Lantern for every 50, rounded down, when a save loads (`retiredCurrencies` in `economy.json`, `moveOldWallet`, and `RETIRED` in the CloudScript). Today's Zeni is `ZE`, a shop token everyone starts with 0 of. Never use `ZN` again: it would be turned into lanterns.

| Code | Name             | Icon        | How you get it                                                                                                                                                                                                                            | What it buys                                           |
| ---- | ---------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `KB` | **Koban**        | koban bag   | **Shared with Yokai Idle** for players of both: one balance, kept in Yokai Idle's PlayFab currency (title `1DDE45`), spendable in both games. Card-game-only players keep it here until they play Yokai Idle. Sold in this game (store not built yet); Yokai Idle's daily login gives 1. | Anything in the shop, with no monthly limit. Never normal boosters. |
| `ZE` | **Zeni** | yen coin (borrowed until it has its own art) | Missions and challenges, on top of their lanterns. One for a challenge's first win, about two a pack for the pack-opening missions. Every random battle won after a level's first pays 1 to 4 by level (our own numbers). | Toki Lanterns in the shop, a limited number a month. |

**Points** are separate: every pack opened gives 1, and every duplicate pays more by rarity (`duplicatePayout`: Common, Normal and Rare 1, Epic 3, Legendary 6, Mythic 12, Unique 20, about a fifth of what that rarity costs). They're spent in the Point Exchange on the card the player wants. Packs in the same set share one points currency and one shop holding the whole set's cards (`points` in `economy.json`): the Jōmon packs (Fire, Water, Wood) use **Jomon Shells** (`JS`), kept under `tokens` rather than `balances`. Shells used to be the general currency; old balances become Toki Lanterns (as the first Zeni does) and old per-pack points become Jomon Shells when a save loads (client `moveOldWallet`, server `walletNow`). The other ages (`src/games/yokai/ages.json`, with the points currency each will use) show as blacked-out packs in Change pack until they're made.

**Shared Koban:** for players who also have a Yokai Idle account, the CloudScript reads, spends and pays Koban on Yokai Idle's title through its Server API (`GetUserInventory`, `Add`/`SubtractUserVirtualCurrency`) for the same PlayFab ID (titles in the studio share the master player account). Players without a Yokai Idle account keep Koban in this game's own wallet; once they have one, that Koban moves into the Yokai Idle balance automatically (once, the next time the game loads or they pay with Koban). It needs a secret key for Yokai Idle's title: put `IDLE_PLAYFAB_SECRET_KEY` in `.env.local` and run `npm run playfab:deploy -- --only=koban`, which stores it in this title's internal data (`sharedKoban`), never sent to players. Limit that key to those three APIs in Game Manager. Without it, Koban is kept in this game's own wallet. Opening with Koban takes it on Yokai Idle first and gives it back if saving the cards fails; if Yokai Idle can't be reached, nothing is charged. Dev tools never create shared Koban. Guests have no shared Koban.

Yokai Idle's other age coins (Wadōkaichin, Kofun bronze…) are imported art only, kept for later.

### Free packs

Not a currency: a timer. New players start with 2. Each one opened starts a 12-hour countdown (shown ticking in the wallet); at zero a mini pack appears, and another countdown starts until 2 are waiting. A free pack opens **any** pack, one at a time; Open 1 uses one automatically while any are waiting. The countdown runs on the server's clock, so changing the device clock does nothing.

The rule is `freePacks` in `src/games/yokai/economy.json` (`everyHours`, `max`, `initial`); after changing it, redeploy title data (`npm run playfab:deploy -- --only=titledata`). The timer is worked out in CloudScript (`walletNow`), so a fixed daily reset instead would be a change there.

### Inventory and Toki Lanterns

**Toki Lanterns** (刻の灯籠) are Yokai's pack hourglass: each one takes 1 hour off the free-pack countdown, as if the time had passed. The wallet shows how many the player has (a count, not a button). Tap the countdown, Open 1 or Open 10 for a sheet (`src/engine/ui/timerSheet.ts`) with how many it takes and how many you have:

- **Open 1 / Open 10** (`openPacks` with payment `timer`): waiting free packs and the time already counted down go toward it, and lanterns cover the rest: at most 12 for one pack and 120 for ten. Part of an hour left over stays on the countdown. Without enough, it can't be opened.
- **The countdown:** lanterns up to the next free pack, or as many as you have.

They are also listed in the **Inventory** (`#/inventory`, from Settings or a currency in the wallet), where any number can be used, never more than it takes to fill the free packs.

Where they come from: missions, challenges, collection rewards (the first Zeni's amounts at 50 a lantern) and the shop.

Items are `items` in a game's `economy.json` (`ItemDef`: `id`, `name`, `description`, `icon`, `freePackHours`). They aren't cards, and aren't the "item" card kind. The player's counts are `items` in their save; on PlayFab they're `wallet.i`, and they're used with the `useItem` handler. The rule exists twice: `skipFreePackTime` / `usefulItems` / `timerItemsNeeded` / `payWithTimer` in `src/engine/services/freePacks.ts`, and `useItem` / `timerItemsNeeded` / `payWithTimer` in `docs/yokai/current code/cloudscript.js`. Any reward can give items: `"items": { "toki-lantern": 3 }`. Challenges give 1 to 4 lanterns by difficulty, or more. Settings → Testing has a "+50 Toki Lantern" button.

### Shop

`#/shop` (`src/engine/screens/shop.ts`): the Shop button on Home, a currency in the wallet, or the link in the lantern sheet when there are too few. A button opens a sheet to pick how many and buy:

| Offer | Zeni | Koban |
| --- | --- | --- |
| 1 Toki Lantern | 3, up to 10 times a month | 1, no limit |
| 30 Toki Lanterns | 90, up to 10 times a month | 25, no limit |
| 1 Kitsune Treat | 2, up to 12 times a month | 1, no limit |
| Level-up Pack (5 promo and level cards: 3 Common, then 2 that are Normal 60% of the time) | 30, no limit | 10, no limit |
| A card sleeve (6) | 40, once | 13, once |
| A dice pattern (4) | 25, once | 8, once |

**Cosmetics** (23 December 2026): sleeves and dice patterns are inventory items with `sleeve` (changes to the game's `cardBack`, drawn in code, so no art) or `dice` (`DiceLook`: colour, accent, pattern), sold by offers with `once: true` (one at a time, never while owned; the server checks the same). They're kept, not used, and left out of the Inventory screen. Each deck picks one of each it owns in the deck builder (`DeckDef.sleeve`, `diceLook`); in battle the player's side wears the sleeve (the NPC keeps the normal back, so the sides look different) and the player's dice roll in the pattern. Packs always show the normal back.

**Koban buys anything in the shop** (27 December 2026), as another way to pay besides Zeni, at about 3 Zeni to 1 Koban; give every new offer both prices. It never opens a normal booster: only `shopOnly` packs have a `KB` price.

The offers are `shop` in `economy.json` (`ShopOffer`: a `reward`, and `prices` with an optional `perMonth` limit for each currency); a game without `shop` has no shop. Months are calendar months in UTC, so the limits start over on the 1st at 00:00 UTC (09:00 in Japan). The month's purchases are saved with the wallet (`wallet.s` on PlayFab, `shop` in a guest's save), and only for offers with a limit. The rule exists twice: `LocalBackend.buyOffer` with `src/engine/services/shop.ts`, and `buyOffer` in `docs/yokai/current code/cloudscript.js`.

### Screens

- **Home:** the player's level (tap for the player page), **News**, **Gifts** (with a count), **Missions** (round button beside the packs), the wallet with the free-pack countdown, and the pack carousel with how many of the front pack's cards you own. Tap the front pack or **Open** for its pack screen.
- **Pack screen** (`#/packs`): Open 1 / Open 10, pay with, History / Odds, the points badge, and **Change pack** (`#/pack-list`).
- **Point Exchange** (`#/exchange?pack=…`): the cards that pack's points buy, with their cost and "Can exchange" tags; tap a card for a larger view, how many you own, and Exchange (or Wishlist, if you're missing it).
- **Favourites and wishlist:** a heart in the card viewer for cards you own, a bookmark on missing cards (tap a silhouette in the gallery, or use the Point Exchange). The gallery filters by both; the reveal and recap point out a wished-for card. Saved like the decks (`services/marks.ts`).
- **Player page** (`#/player`): picture, level and XP, battle record, collection. Tap the picture to change it to the face of any yokai you own (`GameDef.portraits`, `src/engine/services/profile.ts`). The faces are cut from the card art by `node scripts/build-portraits.mjs`; `src/games/yokai/portraits.json` says where each face is. The choice is saved like the decks: on the device, or in the PlayFab player data `profile`, written by the client.
- **Bottom bar** on every screen except the pack opening and the deck builder: Home, Gallery, Battle (in the middle), Decks, Settings. Signing in is in Settings, and so is a switch that moves the bar to the top of the screen.

### Gifts and News

**Gifts** is one inbox for everything claimable, each claimed once (checked by the server):

- **From the dev, for everyone:** `src/games/yokai/gifts.json` (`id`, `title`, `message`, `reward`, optional `from` / `until` dates). Redeploy title data after editing.
- **Player levels:** Home's round button opens the player page (`#/player`). XP comes from battles (`playerLevels` in `economy.json`: 10 a win, 5 a draw, 0 for a loss or giving up), worked out from the counted stats. Level 2 costs 20 XP (`first`: 2 wins) and each level after 10 (`next`, 1 win; `step` makes each cost more than the last), with no top level; each level up puts a pack in Gifts (claim id `lvl:<n>`) up to level 10, then only every 3rd level (13, 16, 19…; `packEvery`, 23 December 2026, so packs keep their worth in long sessions) and 2 Zeni and 2 Toki Lanterns on the others, and `cardsAt` adds one card a level, up to level 93. **Promo cards are given away** (levels, gifts, rewards), and no normal pack drops them; the shop's **Level-up Pack** (`level-up` in `packs.json`, 30 Zeni or 100 Koban, 23 December 2026) sells every card levels give (Promo-A and the level set, through `moreSets`), so players can have more than the 2 copies levels hand out. It's a shop pack: no pack points, no bad-luck count, never a free pack. Levels go one promo set at a time, until the player has 2 of each card, then the next set: **Promo-A** (set `promo-a`, 7 cards) is levels 2–15, and the next 39 (set `level`) are levels 16–93. Those 39 come from later packs that aren't made yet, so they break the rule for now. If a level's card changes, players already past that level get the new card in Gifts by themselves (`lvlc:<n>:<card>`). Replaying the tutorial counts for nothing.
- **From the dev, to one player:** `npm run playfab:gift -- --player <PlayFabId> --title "…" [--message "…"] [--packs N] [--lanterns N] [--zeni N] [--shells N] [--koban N] [--pts packId=N]` (add `--dry-run` to preview).
- **Collection rewards** (25 / 50 / 75 / 100% of a set) show up here too.

### Kitsune's Trick (the daily pick)

The fox mask button on Home, above Missions, with a dot while one is waiting. A kitsune lays out the 5 cards of a pack, shuffles them face down, and the player turns one over and keeps it; then the other four are shown.

- The pack is a random one players can open, rolled with its normal odds. It doesn't count as a pack opened: no points, no bad-luck progress, no mission. A duplicate is just another copy.
- Every card has the same 1 in 5 chance: the one the player gets is rolled when they choose (`takePick`), whichever card they tap.
- The cards are saved when dealt, so closing the window or reloading brings back the same five, for as long as it takes to choose.
- The next trick comes 24 hours after choosing (`everyHours`). **Kitsune Treats** (item `kitsune-treat`, `pickHours: 2`) take 2 hours off each, given in the trick's window; they do nothing for free packs, and Toki Lanterns do nothing here. They come from the daily mission "Play Kitsune's Trick" (1) and the shop (2 Zeni, up to 12 a month, or 1 Koban, no limit).
- Dev mode with unlimited packs can play again and again.
- A game turns it on with `dailyPick` in its `GameDef` (name, opening line, picture). The engine's part is `src/engine/services/pick.ts` and `src/engine/ui/pickModal.ts`. Guests and Dev mode only until the server deals it (`docs/yokai/playfab-todo.md`, section 3).

### Missions

The round trophy button on Home opens **Missions**: `achievements` in `src/games/<game>/economy.json`, each with a progress bar, Claim once done, and a Go button (`go`, a route) while it isn't. `beginner: true` missions are listed first; once they're all claimed they move below the rest.

- `kind` is `packsOpened` (counted by the server), or a **stat** the game counts with `backend.addStat(name)`: Yokai counts `battlesPlayed`, `battlesWon` (battle results) and `tutorialDone` (the tutorial battle finished); the engine counts `decksReady` (the first deck saved ready to play). Only stats some mission uses are kept.
- On PlayFab the stats are player data `stats`, written by the `addStats` handler, one battle a call. Battles against the NPC run on the client, so the server can't see who won; it limits how often and how much a battle counts (`battleReports` in `economy.json`). Keep stat rewards small.
- Yokai's beginner missions (about 7 packs in all, on top of the 2 free packs a new player starts with): finish the tutorial battle, open a pack, play a battle, build a deck, win a battle, open 5 packs, win 3 battles.
- `hidden: true` missions stay out of the list: the game shows and claims them itself. Yokai's **challenge** rewards are these (`ch-<id>`, stat `challenge-<id>`).
- **Daily missions** (`dailyMissions` in `economy.json`, same fields) are listed first and start over at midnight UTC, with a countdown in their heading (`src/engine/services/daily.ts`). Yokai has four: open a pack (1 Toki Lantern), play a battle (1 Toki Lantern), win a battle (2 Zeni), play Kitsune's Trick (1 Kitsune Treat). Progress counts only what was done that day, and a reward not claimed by the reset is lost. Claim ids are `day:<id>`, kept in the save's `daily` and not in `giftsClaimed`. Guests and Dev mode only: signed-in players don't see them until the server counts them (`docs/yokai/playfab-todo.md`, section 3). There is no login bonus on purpose: the free-pack countdown does that job.
- A claimed gift pack waits until it's opened: Home goes straight to the pack list, and every other screen shows a "A gift pack is waiting for you · Open" bar (`giftWaitingBar`), so leaving the pack list never looks like a lost pack.
- Editing missions needs a title-data redeploy; a new stat also needs the CloudScript (both are in `npm run playfab:deploy`).

A reward can be Toki Lanterns (`items`), Zeni (`ZE`), Koban, **gift packs** (open any pack; no cap, used after the 12-hour free packs so the timer keeps running) and pack pts.

**News** is PlayFab Title News: write posts in Game Manager → Content → Title News. Signed-in players fetch them; they're cached on the device, so guests see the posts from their last sign-in (or a built-in welcome post). A dot on the News icon marks posts not seen yet.

### Player statistics (planned)

Not built. To do with the next round of PlayFab work. Every new statistic starts at zero on the day it ships, so the sooner the better.

**Decided:** the new statistics are recorded on the PlayFab side only (`docs/yokai/current code/cloudscript.js`, read-only data `stats`). Guests and Dev mode don't record them; `LocalBackend` keeps only the counters it has now.

**Today** the only tracking is `packsOpened`, the last 50 pulls (`history`) and the `stats` counters: `battlesPlayed`, `battlesWon`, `battlesDrawn`, `challengesReplayed`, one `challenge-<id>` per challenge, `tutorialDone`, `decksReady`. Three things limit it:

- `addStat` drops any stat that no mission or XP rule names (`countedStats()` in `economy.ts`, and the same check in the handler).
- `addStat` adds exactly 1 per call, one call at a time, so a number like "damage dealt: 340" can't be sent.
- The battle result panel (`showStats` in `tableScreen.ts`) already works out damage done, turns played, who went first, both sides' points and the card of the game, then throws them away.

**To add:**

| Where it's counted | Statistics |
| --- | --- |
| In `openPacks` and `buyCard` (the server's own numbers: safe to reward) | Packs opened per pack and per payment (free, gift, currency); cards pulled per rarity; new cards against duplicates; best pull; longest pity streak; currency spent and earned per code; cards bought with points; first-play date, days played, login streak |
| Sent once at battle end (the client's word: keep rewards small) | Total damage, biggest hit, knockouts, turns played, fastest win; wins going first and second; current and best win streak; flawless wins (opponent on 0 points) and comeback wins; wins per deck element and per opponent or challenge set; card-of-the-game tallies; dice rolled and maximum rolls |
| Worked out from data already saved (no new tracking) | Set completion by rarity or element, full playsets, total copies owned, challenges cleared per set |

**What it takes:**

1. A batch handler `addStats({ stat: n })`: a whitelist of stat names, a cap per stat per call, and two kinds of stat, sums (damage) and records (biggest hit: keeps the highest).
2. The pack and economy counters added inside `openPacks` and `buyCard`, in the save they already make (no extra calls).
3. The client sends the battle numbers in one `addStats` call from `showResult`, signed in only.
4. A statistics section on the player page (`src/engine/screens/player.ts`), hidden or empty for guests, and new mission `kind`s in `economy.json` with their `en.json` and `ja.json` text.
5. A check in `npm run playfab:test`, then a CloudScript and title-data redeploy. No save wipe: old saves read the new counters as 0.

Watch the size of `stats`: it's one JSON value that already holds up to 525 challenge keys, so per-card tallies need a cap (a top few) or their own data key.

### Pack points and the Point Exchange

Every pack opened, however it was paid for (free included), gives 1 point (Open 10 gives 10). Packs of the same set share a points currency: the Fire, Water and Wood packs all give **Jomon Shells**, which buy any card of the set. A pack whose set has no points currency keeps its own pts. Both are stored as `tokens` in code and data. The pack screen's points badge glows when a card you're missing is affordable; tap it for the Point Exchange.

| Rarity | Common | Normal | Rare | Epic | Legendary | Mythic |
| ------ | ------ | ------ | ---- | ---- | --------- | ------ |
| Points | 2      | 3      | 5    | 15   | 30        | 60     |

Tune `exchange` in `src/games/yokai/economy.json` (`tokensPerPack`, `costs`) and redeploy title data. This sits alongside the automatic bad-luck guarantee, which is unchanged.

### Backend

Classic CloudScript + player read-only data. PlayFab's legacy economy (Economy v1: catalog, inventory, virtual currencies) is disabled for this title (`ProductDisabledForTitle`), so the CloudScript keeps cards and wallet in player data itself. Real-money Koban purchases will need Economy v2 (or store receipt validation in CloudScript) when they're added.

| Piece       | Where                    | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ----------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CloudScript | `docs/yokai/current code/cloudscript.js` | `openPacks({ packId, count: 1\|10, currency })` charges (or uses a free pack: `currency: "free"`, count 1, any pack), rolls (lowest rarity first, bad-luck guarantee), adds the cards, marks NEW, pays the pack's points for duplicates, appends to the pull history, all saved in one write. `getCollection()` returns owned counts, balances, free packs and the countdown, packs opened, guarantee counter, claimed rewards, history. `claimMilestone({ id })` checks the collection and pays a reward once. `buyCard({ packId, cardId })` spends that pack's points on one of the cards they buy (saved together). `buyOffer({ id, currency, count })` buys from the shop and keeps the monthly limits. `claimGift({ id })` claims a gift, level or mission reward once. `addStats({ stats })` counts one battle (or a one-off like the tutorial), within the limits in `battleReports`. `importGuest(…)` moves a guest's progress into a new account, once. `useItem({ id, count })` uses inventory items. `devGrantCurrency({ currency, amount })` (currency or `"free"`) for testing, refused unless title internal data `devToolsEnabled` = `true`. |
| Currencies  | `src/games/yokai/economy.json`  | See [Currencies](#currencies).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Title data  | generated                | `packs` (odds + prices per pack, from `src/games/yokai/packs.json`), `cardPool` (every card's id, rarity, set), `currencies` (starting amounts), `freePacks` (timer rule), `exchange` (points per pack, card costs by rarity), `points` (which packs share points), `gifts`, `achievements` (missions), `playerLevels`, `shop` (offers, prices and monthly limits), `duplicateShells` (the duplicate payout table, in the pack's points), `rules` (guarantee + history length), `milestones` (collection rewards).                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Client      | `src/engine/services/playfab/`  | `client.ts`: plain-fetch client, the signed-in session (kept in `localStorage`), `cloudScript()` (signs out when the ticket expires). `auth.ts`: `LoginWithGoogleAccount`, `LoginWithEmailAddress`, `RegisterPlayFabUser`, `SendAccountRecoveryEmail`. `api.ts`: typed calls. `PlayFabBackend.ts`: what the screens use; keeps a local copy of the player state, updated from each response (including the free-pack countdown) and refreshed in the background after spending.                                                                                                                                                                                                                                                                           |

Signed-in players load their collection at start-up; the home screen shows "Connecting…" until then. Guests never contact PlayFab.

Commands:

```bash
npm run playfab:test      # runs the CloudScript locally against a fake PlayFab (no key needed)
npm run playfab:build     # writes playfab/generated/title-data.json
npm run playfab:deploy -- --dry-run          # shows what would be sent
npm run playfab:deploy                       # pushes title data and CloudScript (live)
npm run playfab:deploy -- --only=cloudscript # just one part
npm run playfab:lock                         # shows the rules that stop anonymous accounts (--apply adds them, live)
npm run playfab:deploy -- --dev-tools=on     # enable devGrantCurrency (=off before launch)
```

First deploy: copy `.env.example` to `.env.local`, paste the title secret key, run `npm run playfab:deploy -- --dev-tools=on`.

**Redeploy after changing** `packs.json`, `economy.json`, card data or `cloudscript.js`. Run a full `npm run playfab:deploy` when both the data and the CloudScript changed.

`npm run playfab:test` covers: pack points and buying cards with them (priced by rarity, nothing granted when short), new players' 2 free packs, free packs on any pack and one at a time, the 12-hour countdown and its cap of 2 (on a fake clock), Koban and lantern openings, NEW only on first copies, collection stacking, points for duplicates, Zeni for random battles won again, the shop (limits, the 1st of the month, shared Koban), not enough currency (nothing charged), bad requests, a failed save charging nothing, player data size, `getCollection`, the dev-tools switch, the guarantee (forced bad luck: 9 misses then an Epic+), history order and cap, and claiming rewards (too early, once, not twice).

### Testing against PlayFab

1. Deploy (above), then `npm run dev`, open **Settings** and turn **Dev mode** off. You're a guest (local). Tap **Sign in** and sign in with Google or create an email account; the game reloads signed in and shows your wallet: a mini pack ×2, 0 lanterns, 0 Zeni, 0 Koban.
2. Open 1 twice. The wallet's first pill turns into a "11:59:…" countdown; Open 1 now shows how many Toki Lanterns it takes.
3. Settings → Testing: add 150 Toki Lanterns. Open 10. Duplicates show shell badges on the recap and the Jomon Shells go up by the total.
4. Pick a currency you can't afford: the button is disabled with "Not enough …".
5. Gallery: the progress bar fills; claim a reward when it's reached. The home screen's Gallery button shows a badge while one is waiting.
6. History lists the last 50 pulls; Odds shows "Your next guarantee is within N packs".
7. Reload: everything comes back from the server. Sign in to the same account in another browser and the same collection is there.
8. Before launch: `npm run playfab:deploy -- --dev-tools=off`.

Don't test with throwaway accounts on the live title: every sign-up is a real player in Game Manager. Use your own account.

### Player expectations: status

What players of card and gacha games expect around the pack opening, and where each stands.

| Expectation                                         | Status                                                                                                                                                                                            |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Wallet always visible                               | Done: free-pack countdown / mini pack, Toki Lanterns, Zeni, Koban on the home screen.                                                                                                                          |
| Prices on the Open buttons, choose what to pay with | Done. Disabled with a reason when you can't afford it.                                                                                                                                            |
| Free packs on a timer                               | Done: one every 12 hours, up to 2, any pack, server clock.                                                                                                                                        |
| Duplicates feel worth something                     | Done: every duplicate pays Jomon Shells, which buy the card you want.                                                                                                                              |
| Big pulls feel big                                  | First pass: coloured burst tell before the reveal, flare + flash on reveal, foil on Epic+. Each top rarity has its own reveal and foil pattern. Still to come: per-card foil masks, tilt from gyro, real sounds. |
| Published odds                                      | Done: Odds window (rates after fallback, guarantee, prices). Decide regions / loot-box rules before launch.                                                                                       |
| Bad-luck protection                                 | Done: Epic or better within 10 packs, counter shown in Odds.                                                                                                                                      |
| Collection goals                                    | Done: rewards at 25/50/75/100% of Set 1, and for every card of each element, Supply, Item and Gear; they claim themselves with a window. Emblems on the player page.                                                                                                                                                          |
| Pull history                                        | Done: last 50 cards.                                                                                                                                                                              |
| Volume control                                      | Done: Settings slider (plus the on/off button on every screen).                                                                                                                                   |
| Collection kept safe                                | Done for signed-in players (Google / email, on PlayFab). Guests are local to the device.                                                                                                          |
| Buy Koban with real money                           | Not built: store items + receipt validation (Google Play / App Store) granting `KB`.                                                                                                              |
| Missions | Done: beginner and longer-term missions, player levels and challenges. Daily missions: done for guests and Dev mode, not on PlayFab yet. No login bonus (decided against). |
| Get a specific missing card | Done: the Point Exchange. |
| Share a great pull                                  | Not built (screenshot / Web Share of the card).                                                                                                                                                   |
| Music                                               | Not built (no music assets yet).                                                                                                                                                                  |

Later: real-money purchases will grant `KB` (store items / receipt validation); Apple and Steam sign-in (not on the web).

Same login across both games still works: titles in the same studio share a _master player account_. A player who signs in to both with the same Google/Apple account is recognised as the same person (same master ID), with a separate title account per game. Each title needs its own sign-in configuration (Google/Apple client IDs, store package names).

Why separate:

- **Economy is per title.** The card game's catalog (cards, packs, bundles), virtual currencies and stores would otherwise sit next to Yokai Idle's "owns the game" items. A separate title keeps both clean and lets the card game use PlayFab the way it's designed: inventory = the player's cards, currencies and stores in PlayFab, pulls rolled in a cloud function.
- **Cloud functions are per title.** Card-game functions (open pack, grant rewards, free-pack timer) deploy without any risk to Yokai Idle's live functions.
- **Real-money compliance.** Purchases, receipt validation and pack odds stay in their own audit trail, separate from Yokai Idle.
- **Analytics, segments and limits** stay per game, so Yokai Idle's numbers aren't muddied and each game's usage is measured on its own.
- **Safe to experiment.** Wipes, rebalances and test data in the card game can't touch Yokai Idle players.

Linking the two games:

- **Shared identity:** the master player account (above).
- **Shared flags:** user _publisher_ data is readable by every title in the studio. For example, Yokai Idle writes `ownsYokaiIdle: true` and the card game's cloud function grants a bonus pack.
- **Direct calls when needed:** a card-game cloud function can call Yokai Idle's title through the server API, with that title's secret key kept in the function's settings and never in the client.

Still to confirm: the master-account behaviour with the sign-in methods we use.

Settled so far:

- **Packs are rolled on the server** (CloudScript), never on the client, outside Dev mode. Dev mode's local rolls exist only for testing and are only offered in dev builds.
- Cards and wallet are player read-only data written only by CloudScript; packs are bought with currency through `openPacks`.
- The free-pack timer runs on the server's clock in CloudScript, so the device clock can't speed it up.
- **Odds disclosure:** the Odds window covers Apple's and Google's requirement. Some countries (e.g. Belgium) restrict paid loot boxes; decide regions before launch.
- Duplicates pay their set's points (Jomon Shells for Set 1), which buy specific cards.

## Engine and games

**Decided (2026-11-27):** pack opening, the collection, the wallet and decks are one reusable **engine**; each card game plugs into it with **its own cards and rules**. The engine must not know about yokai, so the same code can power other card games.

- **Engine** (game-agnostic): 3D card and pack, pack opening, collection, wallet and economy, pack rolls, decks and deck builder, backend, shared UI.
- **Game** (one per card game): card set and art, card data fields (Yokai: element, category), card face design, rarities, currencies, theme and branding, pack art, deck rules, battle rules.

**One shared engine, a separate app per game.** This repo holds one game, Yokai Cards, but the split stays: the engine never imports from a specific game; it loads "the current game" through a `@game` alias.

- Build and run: `npm run dev`, `npm run build` → `dist/yokai/`.
- Code: `src/engine/` and `src/games/yokai/`. Art: `public/yokai/`. Settings: `.env` (PlayFab title ID, Google client ID).

How the game plugs in (`src/engine/data/game.ts`, the `GameDef` that `src/games/yokai/index.ts` exports): its hand-edited battle cards and packs; rarities (Common … Mythic, Unique); economy (Koban (paid), Zeni (shop), Toki Lanterns; Jomon Shells as points and for duplicates); card face hooks (element colours and icon, "Fire · Yokai", waves, battle stats); card back 妖, the Element filter and the shrine theme; PlayFab title `139BC9`; and `storagePrefix` `yokai-cards` for saves (never change it, or players' local saves are lost).

Still to do: **card groups with completion rewards** (Yokai's set-progress milestones are the same idea; the cards already carry `group`).

### Text and languages

The game keeps its text in `src/games/yokai/i18n/<language>.json`. The shared helper is `src/engine/i18n.ts`.

- **Engine screens** (Home, packs, Gallery, decks, Settings, sign-in) have their own text in `src/engine/lang/en.json` and `ja.json` (`t()` from `src/engine/text.ts`). They follow the game's language; a game only gets the languages it offers itself. The admin-only dev tools stay English.

**Yokai Cards' languages** (English and Japanese): `src/games/yokai/i18n/` and `src/games/yokai/text.ts`.

- The cards' English stays in `cards.json`, because the battle rules read that text. `ja.json` "cards" translates it for display only (name, attacks, ability, effect, flavour), and a missing line shows in English. Yokai names come from Yokai Idle's `ja.json` (`Onigashima:<Name>`).
- Element, rarity, set, pack, currency and achievement names, plus the battle screen's words, are under their own sections of the same files.
- The battle log and "why not" messages are written in English by `src/engine/battle/rules.ts` with the `en` tag (`src/engine/battle/words.ts`), which remembers each sentence's template. `ja.json` "rules" maps every English template to its translation, and `src/games/yokai/battle/words.ts` fills them in. When you add or change a sentence in rules.ts, add its translation: `npm run battle:test` lists the missing ones (and any card without a Japanese name).
- Still English: server (CloudScript) messages, `gifts.json`, news, and the pack wrapper art.
- Screenshots in a language: `LANG_ID=ja npm run shots -- battle-play`.

## Later phases

5. **Accounts and store:** Apple/Steam sign-in (Google and email are done), real-money Koban purchases. (Server-side collection and currencies are done, in player data.)

## Open questions

- Cards per pack (5 assumed). - in the json write the amount, so we can adjust per pack some might be 6 others 1. 
- Guarantee: Epic or better within 10 packs. Keep it, make it per pack type, or add a second one for Legendary? - no
- Should Open 10 cost less than 10 packs (a bulk discount)? - no discount

# data

Promo cards - given away as a gifts / level ups / rewards.
non promo cards - in packs

- Yokai
- Great Yokai
- Ancient Yokai
- Mythical Yokai
- Divine Yokai


Name	Impression
Yokai Domain	A yokai's territory or influence
Yokai Aspect	Changes the world's characteristics
Yokai Realm	Transforms the surrounding world
Yokai Manifestation	A yokai's power made physical
Yokai Aura	Passive environmental influence
Yokai Presence	A yokai influencing the area
Yokai Territory	Claims an area and changes its properties
Yokai Blessing	Grants environmental bonuses


Sets are named after Japanese history: the ages up to Sengoku and Momoyama, then the Edo period's era names (nengō). Edo alone has about 36 era names, so there is room for many more sets. Elements are not tied to sets: a set can bring a new element or none.

| Set | Packs |
|---|---|
| Jōmon | Wood, Water, Fire |
| Yayoi | Rice Paddy |
| Kofun | Haniwa, Bronze Mirror |
| Asuka | Temple Bell |
| Hakuhō | Pagoda |
| Nara, Heian | Deer Park (Nara), Night Parade (Heian) |
| Kamakura | Divine Wind |
| Muromachi | Noh Mask |
| Sengoku | War Banner, Castle Siege |
| Momoyama | Tea Ceremony |
| Keichō | Golden Screen |
| Kan'ei | Sun Shrine, Daimyō Road, Dejima |
| Genroku | Kabuki |
| Kyōhō | Fireworks |
| Hōreki | Hundred Tales |
| An'ei | Picture Scroll |
| Tenmei | Asama Ash |
| Kansei | Sumo |
| Bunka | Woodblock |
| Bunsei | Ghost Play |
| Tenpō | Great Wave |
| Kaei | Fox Wedding |
| Ansei | Great Catfish, Paper Lantern |
| Man'en | Kanrin Maru |

Next era names after Man'en: Bunkyū, Genji, Keiō, then Meiji.

