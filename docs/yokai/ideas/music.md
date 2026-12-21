# Music

**On the AI branch only, for now:** two tracks play from the first tap, in order and each once, then the game is quiet: `public/yokai/music/night-parade.mp3` (from "Hyakki Yagyo Night Parade.mp3") and `public/yokai/music/taiko-drums.mp3` (from "taiko-drums.ogg", made MP3 because iPhones may not play OGG), both 128 kbps, from `Downloads\idle\yokai idle music\`. Sources: **Night Parade was made with ElevenLabs** (AI music: it may never leave the AI branch). **The taiko drums are from a free-to-use music site**; which one wasn't noted (the user has it open in a browser tab). Write the site and its terms here before the drums go beyond the AI branch.

The list is `music` in `src/games/yokai/index.ts`; `src/engine/audio/music.ts` plays it through the music channel. Settings has separate rows for Sound effects, Music and Voice, each with on/off and volume (`Channel` in `src/engine/audio/sfx.ts`), and Voice has its own language, apart from the text's (`src/engine/audio/voice.ts`). The speaker button in the top bars turns all three off or on together. The battle menu has the same three rows, labelled.

Battles and their menus have real sound effects (`docs/yokai/current code/yokai-sounds.md`).

## Where it could play

| Place | Idea |
| --- | --- |
| Home, gallery, shop | One calm loop |
| Pack opening | Quiet, so the tear and reveal sounds stand out |
| Battle | One loop; a second, tenser one when either side is a point from winning |
| Win and lose | The short sounds already there may be enough |

## Rules

- No AI-made music on `main` or `dev`, only on the `AI` branch.
- Check the licence allows use in a game that may later sell things, and write down the source and terms, as `yokai-sounds.md` does.

## What it needs

- Done: a player that starts after the first tap and pauses in the background, and its own on/off and volume in Settings. Still missing: fading between screens, and music per place (the table above).
- Small files, loaded after the game has started.

## Sounds still missing

Pack opening and moving cards use placeholder sounds made in code. The gallery and home have no sound files.
