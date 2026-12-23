# Immunities, condition interactions and dice: ideas that need no new art

Ideas for giving conditions, immunities and dice more to do, using only art that is already on `dev`. All of them were built on 23 December 2026: what's in is in `docs/yokai/current code/yokai-battles.md` ("Conditions", "Dice", "Element Clear cards", "Items, Supplies and Gear"), and why in `docs/yokai/patch-notes/2026-12-23.md`. "Still to do" below lists the last two, both done.

## Art we already have

- **Element Clear cards cost no art.** Their element icon is their final picture (`"fits": "any"`), so any number of new ones can be made. A Clear card can also have no element and use another icon (Curse Reversal uses the curse icon).
- **Unused icons on `dev`:**
  - Four immunity icons in `public/yokai/assets/icons/STATUSFX/`: immune to stun (Paralyzed), sleep, freeze and fear (`IMMUNE_ART` in `src/games/yokai/battle/conditionArt.ts`). They show as chips during a battle.
  - The equipment icons in `icons/EQUIPS/`: seven are now the Gear against conditions. Still free: weapon, greaves, offhand, quiver, and the empty food and yokai slots.
  - The 8 stat icons in `icons/stats/` (vitality, strength, endurance, magic, willpower, dexterity, sense, charm).
  - The blood and physical element icons in `icons/elements/` (the curse one is Curse Reversal's).

## What was decided

| # | Idea | Decision | Where it is now |
| --- | --- | --- | --- |
| 1 | Gear with an immunity | Built, with cards | Seven Jōmon Gear (1054–1060), each with an equipment icon, covering all thirteen conditions once |
| 2 | Resistance after recovering | Built: only for Asleep, Paralyzed and Frozen (the ones that lock a yokai), and only for one of the opponent's turns | A rule; the immunity shows as a chip |
| 3 | Element immunities to our own conditions | **Turned down** (23 December 2026). Don't build it | — |
| 4 | Bouncing a condition back | Built as a Clear card that throws all your conditions onto the opponent, with no element so any deck can use it | Curse Reversal (1061) |
| 5 | Answers to immunities | Rules built, no cards yet | "Nothing can stop this attack's conditions." and "If your opponent's Active yokai can't be affected by a condition, this attack does 40 more damage." |
| 6 | Immunity for the whole side | Rules built, no cards yet. Put it as a Bench ability on a weak card | "On the Bench, your Ice yokai can't be Frozen." |
| 7 | Element reactions | Built, one for every element | A rule: Fire on Frozen, Water on Burned, Ice on Burned, Shadow on Afraid, then Lightning on Paralyzed, Wood on Slowed, Earth on Asleep, Wind on Burned, Toxic on Bleeding and Light on Afflicted (`reactions` in `src/games/yokai/battle/cards.ts`) |
| 8 | Using up a condition | Rules built, no cards yet | "Remove Burned from your opponent's Active yokai. If you did, this attack does 50 more damage." |
| 9 | Spreading | Rules built, no cards yet | "If this attack knocks out a Poisoned yokai, your opponent's new Active yokai is now Poisoned." |
| 10 | A die that stays on the mat | Built: a 3D die on the card's left edge that tumbles onto each new number (Ward Dice's d4 too) | "Put a Doom d6 on your opponent's Active yokai: it counts down at each checkup, and after 1, that yokai takes 60 damage." |
| 11 | Both players roll | Rules built, no cards yet | "Each player rolls a d6. If yours is higher, X. If theirs is, Y." |
| 12 | The defender rolls to resist | Rules built, no cards yet | "When a condition would affect this yokai, roll a d6. On 4–6, it doesn't." (and the same on Gear) |
| 13 | You pick the die | Rules built, no cards yet | "Choose a d4, d6 or d20 and roll it. If it lands on its highest number, this attack does 10 times that number more damage." |

## Still to do

- ~~Cards for 5, 6 and 8–13~~: done on 23 December 2026, in every set (108 cards: element Clear cards, coin Wagers, resist and immunity Gear, Doom Supplies; `docs/yokai/patch-notes/2026-12-23.md`).
- ~~New yokai printings~~: done on 23 December 2026. There are 58 of them, 10 in Jōmon and 2 in each later set. Each has the same name and art as a Jōmon yokai and one new attack or ability, and never more Clear rows than the original (patch notes, "New printings of old yokai").
- ~~The Doom die on the mat~~ (10): done on 23 December 2026. A small 3D die on the card's left edge, tumbling onto each new number; Ward Dice's d4 shows the same way, on the turns left (`src/engine/scene/matDice.ts`; `yokai-battles.md`, "The Status Die").
- ~~More reactions~~ (7): done on 23 December 2026. Six more, each 20 more damage, so every element has one: Lightning on Paralyzed, Wood on Slowed, Earth on Asleep (it wakes), Wind on Burned, Toxic on Bleeding, Light on Afflicted (the curse lifts) (patch notes, "More element reactions").

Nothing from this list is left to build. New ideas for conditions and dice go in `docs/yokai/ideas/status-dice.md`, or a new file listed in `docs/yokai/README.md`.

## Before building one

- No AI art is involved, so build on `dev` and merge into `AI`.
- A new effect needs a check in `scripts/battle-checks.mjs` (`npm run battle:test` fails without one), and the NPC must know how to use it (`trainerTarget` in `src/engine/battle/ai.ts` for Items and Gear).
- New sentences in `rules.ts` need Japanese in `src/games/yokai/i18n/ja.json` ("rules").
