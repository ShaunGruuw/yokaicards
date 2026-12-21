# Videos

Where trailers and other videos for Yokai Cards are recorded and kept, and how the first one was made. Nothing here is bundled into a build, and no video file or video script goes in this repo: they live in `Downloads`.

Yokai Idle has its own notes in the sibling repo, `../idle/docs/videos/`. Its rules for trailers (real gameplay at real speed, captions for muted viewing, fades between shots, no sign-in or shop buttons in frame) apply here too: read `steam-gameplay-trailer.md` there before planning a new video.

## Folders

| Game | Folder | What goes in it |
| --- | --- | --- |
| Yokai Cards | `C:\Users\sdarr\Downloads\yokai cards\` | Anything for Yokai Cards that isn't in this repo |
| | `…\yokai cards\videos\` | Finished videos, named `yokai_cards_<what>_<lang>.webm` |
| | `…\yokai cards\videos\clips\` | Raw takes, one folder per video |
| | `…\yokai cards\videos\_claude pipeline\` | Recording and editing scripts, one folder per video |
| Yokai Idle | `C:\Users\sdarr\Downloads\yokai idle videos\` | See `../idle/docs/videos/` |

Frame dumps and other temp files go in the session scratch folder, never next to the output. Videos are delivered as WebM; converting to MP4 is done by hand.

Art that is going into a game belongs in `art/<game>/` in this repo, not in `Downloads`.

## Rules

- **Record Yokai Cards from `dev` or `main`, never from the `AI` branch.** The game is labelled AI-free, so no AI-made art, sound or music may be in a video. Check `git branch --show-current` first.
- **Show the two things only this game has.** Clear cards: show a yokai's blank rows, the cards sliding in, and the HP and attacks after. Dice: more than one d6, so show other shapes (d4 to d20) and several dice in one roll. (Review of the first vertical cut, 15 December 2026.)
- **Sound:** the game's own sound effects up front, music quiet under them at one steady level. Never raise the music where there are no effects: it reads as the volume coming back up. The first trailer has music only; the vertical one has both.
- **Music:** only `C:\Users\sdarr\Downloads\yokai idle music\taiko-drums.ogg` ("Taiko drums (seamless loop)" by jobro, CC-BY 3.0), credited on the end card. No generated music or sound effects.
- **Never touch PlayFab while recording.** The scripts block every PlayFab request and play as a guest, so no account is made on the live title.
- **Show a player's view.** No admin tools, Dev mode or Sign in button in frame. A pack opened on camera must be a pull that pack's real odds allow.

## Videos made so far

| Video | File | Made |
| --- | --- | --- |
| Yokai Cards trailer, English, 1920×1080, 60 fps | `Downloads\yokai cards\videos\yokai_cards_trailer_en.webm` | 11 December 2026 |
| Yokai Cards vertical trailer (TikTok), English, 1080×1920, 60 fps, 28.9 s, with sound effects | `Downloads\yokai cards\videos\yokai_cards_tiktok_en.webm` (the first cut, before the review below, is `…_en_v1.webm`) | 15 December 2026 |
| CrazyGames preview videos, 18.7 s, 60 fps, no sound: portrait 1080×1620 and landscape 1920×1080 | `Downloads\yokai cards\videos\yokai_cards_crazygames_portrait_1080x1620.mp4`, `…_landscape_1920x1080.mp4` | 16 December 2026 |

Its scripts are in `Downloads\yokai cards\videos\_claude pipeline\trailer\`. Both were moved out of the Yokai Idle folder on 15 December 2026.

Shots, in order: tear open a pack ("Tear open booster packs"), the reveal ("Find rare yokai"), the gallery ("Collect over 270 cards"), a dice attack ("Let the dice decide"), the winning turn ("Power up with Clear cards"), then the end card (kitsune mask over the shrine background, music credit).

## How the trailer was made

There is no screen recorder and no system ffmpeg. The scripts drive the real game in headless Chrome or Edge with `puppeteer-core` (borrowed from this repo's `node_modules`), as `scripts/shots.mjs` does.

1. **Serve the game** on a spare port so the normal dev server stays free: the scripts expect `http://localhost:3002/`.
2. **Record** (`rec-pack.mjs`, `rec-gal.mjs`, `rec-battle.mjs`, sharing `lib.mjs`). `lib.mjs` replaces the page's clock (timers, `requestAnimationFrame`, CSS animations), then steps it one frame at a time and saves a screenshot per frame. This gives a true 60 fps however slow the machine is. It also draws a mouse cursor and sets the save (`yokai-cards:` keys: tutorial done, theme).
3. **Compose** (`comp.mjs` with `comp.html`). The shot list at the top of `comp.mjs` picks frame ranges, captions and fades. Each frame is drawn in a 1920×1080 page with the caption box and end card, and piped to Playwright's ffmpeg (`%LOCALAPPDATA%\ms-playwright\ffmpeg-1010\`) as VP8. The taiko loop is recorded to Opus in the browser and muxed in. The game is recorded muted, so the trailer has no sound effects: only the music.
4. **Check** with `sheet.mjs` (a contact sheet) or `node comp.mjs still` (one still per second) before the full render.

## How the vertical trailer was made

Scripts: `Downloads\yokai cards\videos\_claude pipeline\tiktok\`. Same method as above, with these differences:

- **Recorded from a separate checkout of `dev`** (`git worktree add --detach <scratch>\yc-dev dev`, with `node_modules` joined in by a junction), served as a player sees it: `VITE_LOCAL_ADMIN=false npx vite --mode yokai --port 3002`. Vite refuses to serve packages through the junction unless `server.fs.strict` is off, so the checkout gets a small wrapper config. Remove the junction before removing the worktree.
- **Phone layout, shown 1:1.** The game is recorded at 420×746 CSS px at 2× (840×1492) and sits unscaled in a gold frame on the 1080×1920 canvas, over the blurred shrine background. The caption is above the game, clear of TikTok's bottom and right overlays. A touch dot stands in for the mouse arrow. Day theme.
- **Sound effects.** The game is still recorded muted. `hookSfx()` in `lib.mjs` logs every call to the game's sound object (`src/engine/audio/sfx.ts`) with its frame number, into `sfx.json` beside the frames. `comp.mjs` then opens the running game in a second page and has the same sound object replay those calls in real time, with the taiko loop under them, into a recorder. A sound in a part of a take that was cut out is dropped.
- **Levels** (top of `comp.mjs`): music at one level (0.26) from start to end, kept out of the limiter so loud effects don't make it dip; the pack sounds (the engine's quiet placeholder ones) doubled; the game sounds raised 1.6× into a limiter. `node comp.mjs audio` renders only the sound and prints loudness per second.
- **Shots** (28.9 s): pack tear and cards up to the legendary (6.6 s); gallery scroll (2.2 s); Clear cards on a Kappa (7.9 s): its card with 60 HP and two blank rows, Tidal Slap (Clear I) slid on, Tsunami (Clear II) slid on in a later turn, its card with 150 HP and three attacks; Oni Miner's Blizzard rolling 3 d20 for a knock-out (4.3 s); Bakeneko's Three Torches rolling 6 d4 for the win and the Victory screen (5.5 s); end card (2.6 s). Captions: "Tear open booster packs", "Find rare yokai", "Collect over 300 cards", "Every yokai has blank rows", "Clear cards slide in to fill them", "More HP and new attacks", "Roll d20s, d10s, d4s...", "...by the handful". The battle positions and the dice results are set up by `rec-battle2.mjs` (it searches for a seed that gives the wanted faces); the pull is one the pack's odds allow. `rec-battle.mjs` holds the first cut's two battle takes, no longer used.
- Frame dumps went to the session scratch folder and were not kept; the `rec-*.mjs` scripts make them again (`OUT=<folder>`, `REPO=<the dev checkout>`).

## CrazyGames covers and preview videos

CrazyGames' rules (https://docs.crazygames.com/requirements/game-covers/): covers at 1920×1080, 800×1200 and 800×800 with the game title as the only text and no border. Videos in 16:9 and 2:3, at most 20 s (longer ones are cut) and 50 MB, no sound, no black bars, no default mouse cursor, no "play now" text, with the cover as the opening frame. Its label sits over the top-left corner, so keep faces and the title out of there.

- **Covers:** `Downloads\yokai cards\covers\crazygames\`, laid out like the user's own itch images: the shrine background, the artist's characters, the mask icon and a flat red title with a white outline. Only place and size the art: no filters, shadows, glows, effects or card backs, because those are not the artists' work. Script: `…\covers\_claude pipeline\cover.mjs` (positions are at the top; `ZONE=1` draws the label zone). The rejected first try is in `…\covers\old first try\`.
- **Videos:** scripts in `…\videos\_claude pipeline\crazygames\`, the vertical trailer's takes recorded again at each shape (`SHAPE=portrait` or `landscape`) so the game fills the frame. `comp.mjs` writes H.264 MP4 and needs a full ffmpeg (`FFMPEG=`; the npm package `ffmpeg-static` has one).
- From Chrome 158, screenshots taken through a second CDP session come out at 1×. This `lib.mjs` uses the page's own session; the older two pipelines need the same fix before they are used again. The battle takes also go through "Pick the opponent's deck" now.

For a quick look at the game without making a video, `npm run shots -- flow` and `-- battle-play` save screenshots to `shots/`.
