# Status Die: ideas for more cards

Not built yet. What's built (23 December 2026): the **Status Die**, a d12 with one condition on each face, and two Jōmon Items, **Status Dice** (both Actives get the condition) and **Ward Dice** (the Status Die and a d4: your Active can't get that condition for that many of the opponent's turns). Rules: `docs/yokai/current code/yokai-battles.md`, "The Status Die".

## What a roll is worth

From the prices in `yokai-battles.md` (Burned and Poisoned 15, Confused 20, Asleep 25, Paralyzed 35, Bleeding 10, Afraid, Drowsy, Afflicted and Frostburned 15, Slowed and Frozen 20, Envenomed 25), one Status Die roll on the opponent's Active is worth about **19 damage** (225 ÷ 12). Price a Status Die attack as **+20 damage**. It's a little weaker than a sure condition of the same average, because a face can be wasted (Drowsy on an Asleep yokai, Poisoned on an Envenomed one).

## The Status Die on attacks

| Idea | Text | Notes |
| --- | --- | --- |
| A plain roll | Roll the Status Die. Your opponent's Active yokai is now affected by the condition it lands on. | The simplest use. Fits element Clear cards of every element, so no element owns the die |
| Roll twice | Roll the Status Die twice. Your opponent's Active yokai is now affected by both conditions. | About +35. Asleep, Paralyzed and Frozen replace each other, so two of those wastes one |
| Doubles | Roll 2 Status Dice. If they match, this attack does 60 more damage, and your opponent's Active yokai is affected by that condition. | 1 in 12. A rare big moment, worth about +10 |
| Already has it | Roll the Status Die. If your opponent's Active yokai already has that condition, this attack does 50 more damage. Otherwise it's now affected by it. | Rewards decks that stack conditions first |
| Backfire | Roll the Status Die and a d6. On 3–6, your opponent's Active yokai is affected by the condition. On 1–2, this yokai is. | A cheap, strong attack with a risk, like Status Dice but on an attack |

## Rolling different dice together

The rules can already show a second die beside the Status Die (`RollShown.with`), and the 3D dice can roll any mix in one throw.

| Idea | Dice | What each one decides |
| --- | --- | --- |
| Lingering Curse | Status Die + d4 | The condition, and how many checkups it comes back at, even if cured (the mirror of Ward Dice) |
| Curse and Blade | Status Die + d20 | The condition, and the damage (10 × the d20, rounded to tens). Two separate gambles on one attack |
| Fate Dice | Status Die + d6 | The condition, and who gets it: 1–2 you, 3–6 the opponent (see "Backfire") |
| Spirit Die | Element Die (below) + d4 | Which element of ki, and how many, from the Ki Well, onto a yokai of that element |
| Three Lanterns | d4 + d6 + d8 | Damage from the highest die only (×20). Bigger dice, bigger odds, all on the table at once |
| Ladder | d4, then d6, then d8… | Push your luck: each success rolls the next bigger die for more damage; one miss ends it and keeps what you had |
| Pair Dice | Status Die + Status Die, keep one | Roll two, you pick. Ward Dice and attacks get much more reliable with this |

## Other dice with pictures

The 3D dice take a picture per face (`DieFace` in `src/engine/scene/dice.ts`), so any die shape can carry icons.

- **The Element Die:** a d10 with the ten element icons (`assets/icons/elements/`). Ideas: "If it lands on your opponent's Active yokai's weakness, this attack does double weakness damage." "Take a ki of the element it lands on from your Ki Well." "Your opponent's Active yokai's weakness is that element until it leaves the Active spot."
- **An element's own die:** a d6 with that element's conditions only. Ice: Frozen, Frostburned, Asleep, Slowed, plus two blanks. Toxic: Poisoned, Envenomed, Afflicted, Bleeding. Each element gets its own feel, and cards can name "the Ice Die".
- **A Ki Die:** a d6 with ki on four faces and two blanks. "Roll the Ki Die for each of your Benched yokai."
- **A Fortune Die:** a d6 with a good face and a bad face for each of three outcomes (draw, heal, ki). An Item for decks that like a gamble.

- **The Weighted Die:** built (27 December 2026) as a Clear card, `clear-weighted-die`. A d6 with 10 on each face; the face it lands on goes up, the opposite one down.
- **Six more** (Daruma, Kept, Chinchirorin, Kitsune, Tanuki and Candle): built (27 December 2026). Their design is in [new-dice-cards.md](new-dice-cards.md).

## Cards that change dice

- **Loaded Die (Gear):** when the yokai this is on rolls the Status Die, roll it twice and choose.
- **Festival of Fate (Realm):** whenever a player rolls the Status Die, both Active yokai get the condition, as with Status Dice.
- **Dice Spirit (yokai ability):** once during your turn, after you roll the Status Die, you may roll it again. The rules already have "rolling again" (effect `reroll`); it needs to cover the Status Die.
- **Mirror Dice (Item):** roll the Status Die. If your Active yokai has that condition, it moves to your opponent's Active yokai.
- **Purge Dice (Item):** roll the Status Die. Every yokai in play loses that condition. Cheap and fair, since it helps both sides.
- **Condition counters:** "This attack does 30 more damage for each condition your opponent's Active yokai has." It pairs with Status Dice and the "roll twice" attack.

## What doesn't work

- **Conditions on the Bench:** a Benched yokai loses every condition, so no die can put one there.
- **Confused on the die:** it has an icon now (two green question marks, `icon_statusfx_17confused.svg`, drawn in code, so not AI art), but it stays off: the Status Die stays a d12 with its twelve faces (decided 23 December 2026).
- **Pure upside on an Item:** Ward Dice is safe because it only protects. A Status Die on an Item that only hurts the opponent would be stronger than any other Item: make it a Supply, or give it a cost.

## Before building one

- Pick its numbers with the price above.
- A new effect needs a check in `scripts/battle-checks.mjs` (`npm run battle:test` fails without one) and a line in `trainerTarget` (`src/engine/battle/ai.ts`) so the NPC knows when to play it.
- New sentences in `rules.ts` need Japanese in `src/games/yokai/i18n/ja.json` ("rules").
