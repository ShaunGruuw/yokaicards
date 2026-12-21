# Tutorial voices (ElevenLabs)

Not built yet: the coach's tips in the tutorial battle (`src/games/yokai/battle/tutorial.ts`, text under `tutorial.*` in `src/games/yokai/i18n/en.json` / `ja.json`) are text only. The plan is to have **Kappa** read them, in Japanese and English.

Kappa is the same character, and the same ElevenLabs voices, as the one who opens Yokai Idle's tutorial. The voice descriptions and how they were made are kept in Yokai Idle's `docs/yokai-personalities.md` → *Voices (ElevenLabs)*. Make each voice once there and use it in both games. Don't design a second Kappa voice.

| Voice | Status |
| --- | --- |
| Kappa, Japanese | made: `kappa ja` (voice ID `qSZ6f2qluC8bT37kY9Xl`) |
| Kappa, English | made: `kappa` (voice ID `ycgQhJqU4bjgehOhu5tq`) |

## Kappa's voice

An eager, sporty kappa girl in her late teens, the friendly guide. She talks fast and directly, gets excited at a knock-out, and is never sarcastic. If the voice is still missing in ElevenLabs, use Voice Design v4 with guidance at about 75%:

```
Japanese anime voice actress (seiyuu) performing an energetic, friendly kappa girl in her late teens, the helpful guide character at the start of an RPG. Bright, clear, slightly high pitch with a springy, sporty tone. Fast, eager and direct delivery with simple punchy sentences, like she's always in a hurry. Big anime reactions: sudden excitement, quick gasps, then trailing off small and shy when she's unsure. Warm and open, never sarcastic. Clean studio voice-over recording, native Tokyo Japanese.
```

For English:

```
English anime dub voice actress performing an energetic, friendly kappa girl in her late teens, the helpful guide character at the start of an RPG. Bright, clear, slightly high pitch with a springy, sporty tone. Fast, eager and direct delivery with simple punchy sentences, like she's always in a hurry. Big anime reactions: sudden excitement, quick gasps, then trailing off small and shy when she's unsure. Warm and open, never sarcastic. Clean studio voice-over recording, neutral British accent.
```

To try the voice on this game's lines, use this **Script** (the tutorial's own text):

```
ようこそ！がしゃどくろを前衛にドラッグしよう。前衛の妖怪が戦うよ。次に、化け猫を控えにドラッグ。控えの妖怪は、出番が来るまで待ってるんだ。「準備完了」を押してバトル開始！あなたのターン！毎ターン気が1つもらえるよ。狸は火が弱点だから、火のワザは+20ダメージ。狸はあと少しで倒せるよ。がしゃどくろをタップして、ワザでとどめを刺そう！倒した！1ポイント獲得。先に3ポイント取った方の勝ちだよ。
```

```
Welcome! Drag Gashadokuro onto your Active spot. Your Active is the yokai that fights. Now drag Bakeneko onto your Bench. Press Ready to start the battle. Your turn! You get one ki each turn. Tanuki is weak to Fire, so Fire attacks do +20 damage. Tanuki is nearly out. Tap Gashadokuro and attack to knock it out! Knock-out! That's a point. First to 3 points wins. Keep going: I'll give you tips.
```

## Lines to record

Make one clip per line and language, named by the i18n key (`tutorial.active.ja.mp3`, `tutorial.active.en.mp3`), so the screen can play the clip for the step it shows. Generate them in Text to Speech with the newest model (Eleven v4) with the Stability slider in the middle (towards Creative for more acting, towards Robust if takes come out odd). The audio tags below go in the text you generate from, not in the game's text.

**Rule: Japanese names in English clips are written in kana.** In every English clip, for every voice, write each yokai name (and any other Japanese word) in kana in the text sent to ElevenLabs, not in romaji: `Drag がしゃどくろ onto your Active spot.`, `ばけねこ`, `たぬき`. Leave out `language_code`, so the kana is read in Japanese, at normal speed. Only the text sent to ElevenLabs changes; the game shows its usual text. Don't slow names down or split them into syllables (`Ga... sha... do...`): we tried that and it was far too much. Decided 2026-12-21.

**Scripted steps** (one fixed line each):

| Key | Tag | English |
| --- | --- | --- |
| `tutorial.active` | `[excited]` | Welcome! Drag Gashadokuro onto your Active spot. Your Active is the yokai that fights. |
| `tutorial.bench` | | Now drag Bakeneko onto your Bench. Yokai on the Bench wait, ready to take over. |
| `tutorial.ready` | `[excited]` | Press Ready to start the battle. |
| `tutorial.npcFirst` | | The NPC goes first. Whoever goes first gets no ki on their first turn. |
| `tutorial.ki` | `[excited]` | Your turn! You get one ki each turn. Drag it from the glowing ki pool onto Gashadokuro. |
| `tutorial.attack` | | Tanuki is weak to Fire, so Fire attacks do +20 damage. Tap Gashadokuro, then Bone Crunch. |
| `tutorial.npcTurn` | | Attacking ends your turn. Now it's the NPC's turn. |
| `tutorial.clear` | | Clear cards make a yokai stronger: more HP and a new attack. Drag the glowing Rising Flame onto Bakeneko. |
| `tutorial.ko` | `[excited]` | Tanuki is nearly out. Tap Gashadokuro and attack to knock it out! |
| `tutorial.kiBench` | | Ki stays on a yokai, even on the Bench. Give this turn's ki to Bakeneko, so it's ready to fight later. |
| `tutorial.guide` | `[cheering]` | Knock-out! That's a point. First to 3 points wins. Keep going: I'll give you tips. |

**Tips** (repeat until the battle is won):

| Key | English |
| --- | --- |
| `tutorial.gKi` | Drag this turn's ki onto a yokai. Ki stays on it, so you can save up for bigger attacks. |
| `tutorial.gClear` | A Clear card glows gold: drag it onto its yokai for more HP and a new attack. |
| `tutorial.gEnd` | Nothing more to do this turn. Press End turn. |
| `tutorial.gPromote` | Your Active was knocked out. Tap a yokai on your Bench to send it in. |
| `tutorial.gNpc` | The NPC's turn. Watch what it does. |

Japanese: the same keys in `ja.json`.

**Lines with a yokai's name** (`tutorial.gBench`, `tutorial.gRetreat`, `tutorial.gAttack`) contain `{name}`, so one clip can't cover them. Either record a version without the name ("Play a yokai onto your Bench…", 「控えに妖怪を出そう…」) and leave the name on screen only, or record one clip per yokai that can appear in the tutorial deck (Gashadokuro, Bakeneko, Oni Festival Spirit, Bakecyochin, Kitsune, Oni, Gozu). The first is less work and doesn't need redoing when the deck changes.

## Clips

Made 2026-12-21 (AI branch only) with Eleven v4, Stability 0.5, into `public/yokai/voice/tutorial.<key>.en.mp3` and `.ja.mp3`: every key in the tables above, plus `gBench`, `gRetreat` and `gAttack` recorded without the name ("Play a yokai onto your Bench…" / 「控えに妖怪を出そう…」, "Your Active is badly hurt…" / 「前衛の妖怪が大ダメージを受けてる！…」, "Attack! Tap your Active…" / 「前衛の妖怪をタップして…」). The game plays them (AI branch only): when the coach's bubble changes, `coachVoice()` in `src/games/yokai/battle/sounds.ts` plays that line's clip in the voice language chosen in Settings through `sfx.voice()`, which uses the Voice volume and mute and cuts off the line before. `COACH_LINES` in `tutorial.ts` lists every line; they are fetched when the tutorial starts. She stays quiet (and the board locked) during the VS intro, and the tutorial NPC waits for her to finish each line, then 0.4 s more, before it moves (`coachDone()`, never more than 15 s).

## Before recording

- The text should be final first. Any change to a `tutorial.*` line means making its clip again.
- Kappa talks casually (〜よ, 〜だよ, 〜しよう), never です/ます. Keep new `tutorial.*` lines in `ja.json` that way.
- Settings has a Voice row: on/off, volume, and the voice's language (日本語 / English), apart from the text's language. Until a player picks, it follows the text's language. With the voice off, the NPC doesn't wait.
