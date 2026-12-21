# Yokai Cards: sound effects

Free sound effects for battles and menus, all from **効果音ラボ (Sound Effect Lab)**, https://soundeffect-lab.info/. **Status:** every file below is in `public/yokai/sfx/` and plays at its moment in battles and the battle menus. The map from moment to file is `src/games/yokai/battle/sounds.ts` (with each sound's level); `sfx.play()` in `src/engine/audio/sfx.ts` plays a file through the Settings volume and mute. Pack opening and cards moving still use the engine's synthesised placeholders.

## Where they go

- Every file goes in **`public/yokai/sfx/`**, with the **Japanese name the site gives it** (e.g. `打撃2.mp3`). Don't rename them, so this list stays the map. The names below are the file names.
- To add one, list it in `sounds.ts` and download it from its page (the download button next to the sound). Don't link to the site's files from the game: the site forbids direct links, so they must be copied into the project.
- `art/` isn't for sounds: `public/yokai/` is what gets bundled.

## The site's terms (summary, checked December 2026)

- Free, including commercial use. Credit is optional, not required (we can still thank them in the credits).
- Using sounds inside a game is fine. You may not redistribute the raw files on their own, e.g. as a sound pack or a sound-board app.
- No AI training use. Edited versions may not be redistributed either.
- Full terms: https://soundeffect-lab.info/agreement/

## Battle sounds

Page: **戦闘**, https://soundeffect-lab.info/sound/battle/

| Moment in the game | File |
| --- | --- |
| A normal hit lands | `打撃2.mp3`, `軽いパンチ1.mp3`, `軽いパンチ2.mp3` |
| A big hit (100 damage or more) | `重いパンチ1.mp3`, `重いパンチ2.mp3` |
| A yokai is knocked out | `重いパンチ3.mp3` |
| The attacker lunges at its target | `高速移動.mp3` |
| Fire attacks, and burn damage at the checkup | `火炎魔法1.mp3` |
| Water and Ice attacks | `氷魔法1.mp3` |
| Lightning attacks | `雷魔法2.mp3` |
| Wind and Wood attacks | `風魔法1.mp3` |
| Shadow attacks | `暗黒魔法.mp3` |
| Light attacks | `聖魔法.mp3` |
| Earth attacks | `地震魔法1.mp3` |
| Toxic attacks, and poison damage at the checkup | `毒魔法1.mp3` |
| Healing (Warm Broth and the like) | `回復魔法1.mp3` |
| A condition is cured | `ステータス治療1.mp3` |
| A Clear card goes on a yokai | `ステータス上昇魔法2.mp3` |
| Ki attached to a yokai | `パワーチャージ.mp3` |

## Battle moments

Page: **演出・アニメ**, https://soundeffect-lab.info/sound/anime/ (the taiko drums are under **和風**)

| Moment in the game | File |
| --- | --- |
| The VS intro | `対戦カード表示1.mp3` |
| The battle starts (the first turn's ribbon) | `ほら貝を吹き鳴らす.mp3` |
| "Your turn" ribbon (not the NPC's) | `和太鼓でドン.mp3` |
| A point is scored | `和太鼓でドドン.mp3` |
| The dice land | `和太鼓でカカッ.mp3` |
| You win | `拍子木2.mp3` (hyōshigi clappers) |
| You lose | `呪いの旋律.mp3` |

## Menus and buttons

Page: **ボタン・システム音**, https://soundeffect-lab.info/sound/button/

| Moment in the game | File |
| --- | --- |
| Tap / confirm (OK, Battle!, picking a deck) | `決定ボタンを押す22.mp3` |
| Cancel / close | `キャンセル3.mp3` |
| Can't do that (any refusal message, a locked challenge, a deck that can't battle) | `ビープ音1.mp3` |
| Opening the deck menu or the battle menu | `メニューを開く4.mp3` |

## Still to do

- Listen through a battle and tune the levels in `sounds.ts` (they were set without hearing them).
- Sounds for the rest of the app, and background music: `docs/yokai/ideas/music.md`.
