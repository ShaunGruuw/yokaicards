# Music

**Built:** the tracks play from the first tap, in order and each once, then the game is quiet. All are 128 kbps MP3s in `public/yokai/music/`.

| File | Source and terms |
| --- | --- |
| `night-parade.mp3` | Made with ElevenLabs (AI music) |
| `taiko-drums.mp3` | "Taiko drums (seamless loop)" by jobro, OpenGameArt, CC-BY 3.0: credit needed |
| `dogu-dance`, `kome-kome-rock`, `shika-senbei-panic`, `onmyoji-rock`, `kamikaze`, `oni-taiji`, `raijin-to-fujin`, `dungeon-tanken`, `kitsune-no-yomeiri` | Instrumentals made with ElevenLabs Music (AI music) |
| `shinnen-da-yo.mp3` | "新年だよ！" by puyopuyomegafan1234, Pixabay 458444. Pixabay licence: free in games, credit optional, no selling or sharing the file on its own |
| `akarui-2026.mp3` | "Akarui (2026 ver)" by puyopuyomegafan1234, Pixabay 540378 (title from the file name). Pixabay licence |
| `traditional-japanese-1.mp3` | "Traditional Japanese 1" by Bounce Bay Records, Pixabay 437929 (title from the file name). Pixabay licence |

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

- Check the licence allows use in a game that may later sell things, and write down the source and terms, as `yokai-sounds.md` does.

## What it needs

- Done: a player that starts after the first tap and pauses in the background, and its own on/off and volume in Settings. Still missing: fading between screens, and music per place (the table above).
- Small files, loaded after the game has started.

## Sounds still missing

Pack opening and moving cards use placeholder sounds made in code. The gallery and home have no sound files.
