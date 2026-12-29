# Yokai Cards: battles

How battles work in **Yokai Cards**, as built: the rules, the cards, the battle screen and the code. In short:

1. **Dice** decide every chance.
2. **Ki** pays for attacks: each yokai's element is its ki type.
3. **A weakness chart**: every element has exactly two possible weaknesses, and each card has one of them.
4. **Clear cards**: see-through cards that fill a yokai's blank rows, adding HP and an attack.

Battles are **only against an NPC**: no PvP, no matchmaking and no timer.

Contents: [The rules](#the-rules) · [The cards](#the-cards) · [Battle tab and rewards](#battle-tab-and-rewards) · [The battle screen](#the-battle-screen) · [The code](#the-code) · [Not built yet](#not-built-yet)

---

## The rules

The numbers are in `battleRules`, at the end of `src/games/yokai/battle/cards.ts`.

### Deck and setup

- **Deck:** exactly 20 cards, at most 2 cards with the same name (every Raiko Oni counts together; Great Raiko Oni and an Ancient yokai have names of their own, so 2 more each), with at least one yokai.
- **Ki:** each deck picks 1 to 3 elements. Ki isn't in the deck; it comes from the **Ki Well**, one a turn.
- **Opening hand:** 5 cards, always with at least one yokai.
- **Who goes first:** both roll 2d6 and the higher total goes first. Ties roll again; after three ties in a row the player picks.
- **Setup**, once you know who goes first: each player puts one yokai in the **Active** spot and up to 3 on the **Bench**.

### A turn

1. **Draw** 1 card. The hand limit is 10. An empty deck doesn't lose the game: you just stop drawing.
2. **Ki:** you get 1 ki, picked at random from your deck's elements, to attach to any of your yokai. You can see next turn's ki. Unused ki fades. The player who goes first gets **no ki on turn 1**.
3. In any order, as often as you like unless it says otherwise:
   - Put yokai on the Bench.
   - Slide **Clear cards** onto yokai.
   - Play **Items** and **Gear** (any number) and one **Supply**.
   - Use **abilities**, once a turn each unless the text says "as often as you like".
   - Play at most **one Realm** from your hand. Realms use one shared field for both players.
   - **Retreat** once: discard ki equal to the Active's retreat cost and swap it with a Benched yokai.
4. **Attack** with the Active if its ki pays the cost. Attacking ends the turn. You can also end the turn without attacking.
5. **Checkup** between turns: conditions take effect (below).

### Realms

- A Realm occupies one shared field. Playing a different Realm replaces the old one and sends it to its owner's discard pile. You can't play the Realm that's already active.
- Each player can play one Realm during their own turn. The active Realm's passive effects can apply to both players, and its end-of-turn effect runs at the end of either player's turn.
- If the active Realm has a button, each player may use it once during their own turn when its conditions are met. The battle screen shows the Realm card and a **Use Realm** button.
- A Realm can prevent the opponent from playing Realms or be discarded by an attack. It counts as a card in its owner's deck tally while it is on the field.
- The Realm that doubles weakness doubles the attacker's weakness bonus. The default is +20; `weaknessBonus` on a yokai or its latest Clear card overrides it.

### Attacks and damage

- A cost names elements, plus **Any** (the grey dot), which any ki pays. Attacking doesn't use the ki up unless the card says so.
- **Weakness:** +20 damage when the attacker's element is the defender's weakness. A dual yokai hits a weakness to either of its elements, and still has only one weakness of its own. A yokai or its latest Clear card can set a different bonus, and the Realm that doubles weakness doubles that value. There's no resistance.
- Damage that isn't aimed at the Active (Bench hits) ignores weakness and boosts.

The rules also know these, though no card of ours uses them yet:

- **"You can use this attack only if …"**, and attacks that cost less when something is true.
- **Something to do first:** when the damage depends on what you discard or reveal, you pick before the damage is worked out.
- **Hitting any yokai:** the one you pick, a random one, or all of them. If it's the Active, weakness counts.
- **Ignoring** weakness, or every effect on the defending yokai.
- **HP:** halving it (the HP left is rounded down to a ten), setting it to a number (never higher than it was), or knocking out at once.
- **Leaving play without a knock-out:** a yokai put into the hand, the deck or the discard pile by an attack gives no points. If nobody is left in play, its owner loses.
- **Ki:** taken from the Ki Well for the Bench, moved between yokai, discarded by element, or changed to another element.
- **Cards:** discarded from a hand or the top of a deck, shuffled back, or put from the deck onto the Bench.
- **Limits:** "During your opponent's next turn, they can't play any Items" (or Supplies, Gear or Clear cards).
- **Copying an attack** from the opponent's Active or your own Bench.
- **Copying a random attack** from a yokai in the opponent's hand or deck, including its target choice and effects.
- An attack that copies can't be copied itself, by either kind. With nothing else to copy, a random copy can't be used, and the other kind does nothing.
- **Using an attack twice**, with the second hit after any knock-out and promotion from the first.
- **Returning the newest Clear card** from the defending yokai to its owner's hand.
- **What happened before:** a yokai knocked out last turn, a Supply played this turn, how often an attack was used in this battle.

### Dice

A 50% chance is **the upper half of a die** (4–6 on a d6, 5–8 on a d8, 11–20 on a d20…). Since 17 December 2026 those cards are spread over d4, d6, d8, d10, d12 and d20, for variety. The table shows them on a d6.

| Card text | What it does |
|---|---|
| Roll a d6. On 4–6, +30 | 50%: 30 more damage |
| Roll 2 d6: 20 for each 4–6 | 20 for each success |
| Roll a d6 until you get 1–3: damage for each 4–6 | Keeps going while it succeeds |

Attack text can also use d4, d8, d10, d12, d20 and 2d6, with any range ("On 2–4", "On 20"), so a new card can have odds other than 50%. One roll can also have several ranges, each with its own effect ("Roll a d20. On 11–15, X. On 16–20, Y."); the faces no range names do nothing. Two ranges that share the whole die between them are a plain success or not. The element Clear cards (below) use all six dice.

The rules also know these dice, though no card of ours uses them yet (23 December 2026):

- **Both players roll:** "Each player rolls a d6. If yours is higher, X. If theirs is, Y." A tie does nothing; the second sentence can be left out. Both dice show on the dice screen.
- **You pick the die:** "Choose a d4, d6 or d20 and roll it. If it lands on its highest number, this attack does 10 times that number more damage." The pick comes before the damage. Every die is worth the same on average (a d4 hits 1 in 4 for 40, a d20 1 in 20 for 200), so it's a choice between safe and a long shot.

### Conditions

| Condition | What it does |
|---|---|
| Poisoned | 10 damage at every checkup |
| Burned | 20 damage at every checkup (shown first), then a d6: 4–6 cures it. No roll if the damage knocked it out |
| Asleep | Can't attack or retreat. At every checkup, a d6: 4–6 wakes it |
| Paralyzed | Can't attack or retreat. Wears off at the end of its owner's turn |
| Confused | When it attacks, a d6: on 1–3 the attack fails |

Asleep, Paralyzed and Confused replace each other. Poisoned and Burned can be there with any of them. Moving to the Bench or getting a Clear card removes every condition.

**No roll for a condition it has already:** "Roll a d6. On 4–6, your opponent's Active yokai is now Asleep." doesn't roll against a yokai that is Asleep; the log says so. It still rolls whenever a result could change something: another condition, a stronger poison, a deeper sleep, a longer slow, or a condition the attack itself may end first (its hit breaks ice, Earth wakes a sleeper). Code: `pointless` in `src/engine/battle/rules.ts`.

The rules also know these, though no card of ours uses them yet:

- **Stronger poison** (20 a checkup, say). A weaker poison doesn't replace it. An ability can add to poison damage.
- **Deep sleep:** several d6, and all of them must be 4–6 to wake up.
- A condition on yourself or on both Actives, a random one it doesn't have, or your choice of two.
- A yokai that can't be affected, by any condition or by one of them. It loses the ones it has at once.
- **The whole side:** "On the Bench, your Ice yokai can't be Frozen." (or "can't be affected by any conditions"), for every yokai of yours of that element (or all of them) while this one is on the Bench.
- **Answers to immunities:** "Nothing can stop this attack's conditions." after a condition: it lands on a yokai that can't be affected by it, and stays until it ends the usual ways (`through`). "If your opponent's Active yokai can't be affected by a condition, this attack does 40 more damage." (the filter `immune`).
- **Rolling to resist:** "When a condition would affect this yokai, roll a d6. On 4–6, it doesn't." On Gear: "When a condition would affect the yokai this is on, roll a d6. On 4–6, it doesn't." Not for a condition it already has, nor one from "Nothing can stop…".
- **Using up a condition:** "Remove Burned from your opponent's Active yokai. If you did, this attack does 50 more damage." (any condition; the second sentence can be left out).
- **Spreading:** "If this attack knocks out a Poisoned yokai, your opponent's new Active yokai is now Poisoned." It lands once the new Active is in.
- **Moving them:** "Move all of this yokai's conditions to your opponent's Active yokai." The ones it can't have are lost; a strong poison stays strong.

#### More conditions (since 15 December 2026)

Card text names them like the others ("is now Frozen", "This yokai can't be Afraid."). The numbers are first guesses, kept as constants at the top of `rules.ts`.

What they cost on a card, in damage, times the odds of the roll: Bleeding 10, Afraid, Drowsy, Afflicted and Frostburned 15, Slowed and Frozen 20, Envenomed 25, healing later a third of its amount.

Where they are in Jōmon:

- **Ten element Clear cards** (numbers 1012 to 1021), scored like the other 40: Ice Grip (Frozen), Frost Scald (Frostburned), Creeping Venom (Envenomed), Dread Whisper (Afraid), Curse Mark (Afflicted), Bramble Lash (Bleeding), Slow Sap and Spring Rain (healing later), Bog Step (Slowed), Lullaby Glow (Drowsy).
- **21 lookalikes:** yokai and Clear cards that had the same plain attack as another card of their element and HP. Cost and damage are unchanged; each got a roll worth 5 damage or less (a condition at low odds, a little healing later, or a rare big hit). One card of each group stays plain.
- Six attacks on the later sets' admin cards.

| Condition | What it does | How it ends |
|---|---|---|
| Bleeding | 20 damage to itself each time it attacks | Any healing |
| Envenomed | 10 damage at the first checkup, then 10 more each checkup (10, 20, 30…). Replaces Poisoned, and Poisoned can't be added on top | Only the usual ways |
| Frozen | Can't attack or retreat | An attack that damages it, or a d6 at checkup: 4–6 |
| Afraid | Its attacks do 20 less to the Active | A d6 at checkup: 4–6 |
| Slowed | Its attacks and its retreat cost 1 more ki | The end of its owner's next turn |
| Drowsy | Nothing yet: it falls Asleep at the end of its owner's next turn | Becoming Asleep |
| Afflicted | Can't be healed, and takes 10 more damage from attacks | Only the usual ways |
| Frostburned | At checkup, 10 damage for every 40 HP it has left (at least 10), then a d6: 4–6 cures it | The roll |

Frozen joins Asleep, Paralyzed and Confused: one of the four at a time. The others stack with anything. "The usual ways" are the ones every condition has: moving to the Bench, a Clear card, or a card that cures conditions.

#### Resistance after recovering (since 23 December 2026)

When Asleep, Paralyzed or Frozen ends on its own (it wakes, the paralysis wears off, it thaws at the checkup or an attack breaks the ice), the yokai can't get that condition again for one of the opponent's turns: their next turn, or the current one if their attack broke the ice. It's an immunity that lasts (a chip with the immunity icon). A card that cures it gives none, and the other conditions give none. Why: no yokai stays locked for the whole battle (`shakeOff` in `rules.ts`; `docs/yokai/patch-notes/2026-12-23.md`).

#### Element reactions (since 23 December 2026)

An attack whose attacker is of an element can react with a condition on the Active it hits. The bonus counts like weakness, and the attack button's preview shows it. Only attacks that do damage to the Active react.

| Attacker | Defender | What happens |
|---|---|---|
| Fire | Frozen | 30 more damage, and it thaws |
| Water | Burned | The burn is put out (which helps the defender) |
| Ice | Burned | 20 more damage, and the burn is put out |
| Shadow | Afraid | 20 more damage |
| Lightning | Paralyzed | 20 more damage |
| Wood | Slowed | 20 more damage |
| Earth | Asleep | 20 more damage, and it wakes up |
| Wind | Burned | 20 more damage (the burn stays) |
| Toxic | Bleeding | 20 more damage |
| Light | Afflicted | 20 more damage, and the curse lifts |

Every element has one; Burned has three (Water and Ice put it out, Wind fans it). The bonus comes after weakness and before armor, and a reaction that ends the condition does it after the damage, so Light still gets Afflicted's 10. Waking up or a lifted curse from a reaction gives no resistance ("Resistance after recovering"). A dual yokai reacts as both of its elements. The list is Yokai's (`reactions` in `battleRules`, `src/games/yokai/battle/cards.ts`); the engine reads it as `BattleRules.reactions`.

#### The Status Die (since 23 December 2026)

A d12 with a condition on each face instead of numbers: Poisoned, Burned, Asleep, Paralyzed, Frozen, Bleeding, Envenomed, Afraid, Slowed, Drowsy, Afflicted and Frostburned (`STATUS_DIE` in `src/games/yokai/battle/cards.ts`, given to the engine as `battleRules.statusDie`). Each face is the condition's status icon on its badge colour. Confused has no icon, so it isn't on the die. The die has no success or miss, so a sure roll doesn't change it.

| Card | Text |
|---|---|
| Status Dice (Item, 1052) | Roll the Status Die. Both Active yokai are now affected by the condition it lands on. |
| Ward Dice (Item, 1053) | Roll the Status Die and a d4. For as many of your opponent's turns as the d4 shows, your Active yokai can't be affected by the condition the Status Die lands on. |

- Status Dice goes through the usual rules: a yokai that can't be affected isn't, Envenomed keeps out Poisoned, and so on.
- Ward Dice is an immunity that lasts (an `immune` effect on the yokai, like "during your opponent's next turn" ones): it starts at once, so the yokai loses that condition if it has it, and it ends after the opponent's last turn it covers, or when the yokai leaves the Active spot. The chip under the card says how many of their turns are left, and the d4 stays on the mat on the card's left edge showing them (the lasting effect keeps its `die`; see the Doom die below).
- The NPC plays Status Dice only when its Active can't attack this turn anyway (or can't be affected by conditions), and Ward Dice whenever it can.
- The dice screen shows the Status Die (and the d4 beside it) and names the result: "Frozen", or "Frozen · 3 turns".
- Code: the effects `statusDice` and `wardDice` (`src/engine/battle/types.ts`); the roll is `RollShown.conditions` (the face → condition list) and `RollShown.with` (a second die rolled at the same time). The 3D dice take a picture per face (`DieFace` in `src/engine/scene/dice.ts`).

#### The Weighted Die (since 27 December 2026)

"Roll the Weighted Die (10 on each face). This attack does that much damage. Then that face gets +10, and the opposite face gets -10." One card has it: Weighted Die (Clear I, no element, 1240).

- A d6. Opposite faces are 1 and 6, 2 and 5, 3 and 4, as on the 3D die. A face never goes below 0, and landing on a 0 does no damage, but still gives that face +10.
- Each yokai has its own die, and keeps it on the Bench. It's gone when the yokai is, or when the Clear card goes back to the hand.
- It has no success or miss, so a sure roll doesn't change it. Weakness and boosts count, except on a 0.
- **On screen** the die shows its numbers: gold faces are above its average, grey ones are 0. Once it's been rolled, a chip under the big card lists the faces.
- Code: the effect `weightedDie`; the faces are `InPlay.weighted`, and the roll is `RollShown.amounts`.

#### Our own dice (since 27 December 2026)

Six cards, each matched by its whole text (`OWN_DICE` in `src/games/yokai/battle/cards.ts`). Their design is in `docs/yokai/ideas/new-dice-cards.md`.

- **Daruma Die** (effect `daruma`): the painted eyes are `InPlay.eyes`. They stay with the yokai on the Bench and go when the Clear card does.
- **Kept Die** (`keepDie`): the number is `PlayerState.kept`; a second one replaces it. **It never asks after a roll.** On your turn it glows blue on the mat when it could help something you can do (`keptCouldHelp`); tap it and it's ready (action `readyKept`, `keptReady`) and glows gold; tap again to save it. When it's ready, it takes the place of your next d6 for an attack or a card that it would help: one that missed, or landed in a lower band of a table (`keptSwaps` in `dice.ts`; the first one, if there are several). It stays ready until it's used. Attacking without it, when it could help, puts it on the usual "Attack and end your turn?" list. In the rules, `run()` plays the effect again from the same dice with that one changed (`BattleState.again.picks`, `Rng.replay`), so any card that rolls a d6 works with it. Not for dice with their own faces, checkups or the opponent's rolls.
- **Chinchirorin** (`chinchirorin`, then `bank`): `handOf` in `dice.ts` reads the hand. You choose after each roll, and a kept die is one of the choices when it makes a better hand (if there's nothing else to choose, only when it's ready); with no hand and rolls left, there's nothing to stop on.
- **Kitsune Die** (`twoFaced`): opposite faces add up to 40. It asks only if the two sides differ and the yokai has damage to heal; with none, the bigger number goes on top by itself.
- **Tanuki Die** (`tanukiDie`): copies `PlayerState.lastDie`, which every shown roll sets. A copied Status, Element, Weighted or Kitsune Die does its own thing; an omikuji isn't a die.
- **Candle Die** (`candle`): one for the battle, `BattleState.candle`, and it keeps burning when Bakecyochin leaves. `endTurn` queues the roll before the checkup. `candleProof` is the ability that shrugs it off.
- **The NPC** works out the odds of each (`ai.ts`), and always has its kept die ready.
- **On screen:** the looks are drawn in code in `src/games/yokai/battle/diceLooks.ts`: no picture files. A daruma die sits on the Active yokai, a kept die on a cushion by its owner's deck, and the lit candle at the left of the middle row; the mat darkens as it burns down. In `src/engine/scene/dice.ts` a die can have a `skin` (rounder, or like amber), a `prop` that goes with it (a flame, a tail) and a `cup` to land in. Every die lands with its number the right way up.

#### The omikuji box (since 27 December 2026)

"Draw an omikuji. Great Blessing: … Blessing: … Misfortune: …" (a fortune that isn't named does nothing extra). There's one box for the battle, `BattleState.omikuji`; nobody owns it and it isn't on the table.

- **Filling it** (`fillBox` in `dice.ts`): the first time a card needs it, in secret, with 6 to 12 sticks: 1 to 3 Great Blessings, 1 to 4 Misfortunes, and Blessings for the rest, always at least one of each. Drawn sticks stay out. When the last one is drawn the box is gone, and the next draw fills a new one.
- **What players know:** the sticks that came out (they're in the log). `known` says who has looked at the next stick, until it's drawn or the box is shaken. Lines only one player may see have `only` in the log.
- **One More Stick** (`pushLuck`): each stick is a choice, Stop or Draw another. The running damage is `done.luck` (`null` after a Misfortune), and `pushedDamage` turns it into the attack's damage.
- **A Misfortune that doesn't count** (`drawOmikuji`): Tie It to the Pine first (another stick is drawn), then the yokai's Omamori (it counts as a Blessing). Neither counts for Oni's Born Unlucky.
- **Sleight of Paw** (`redraw`) works like the abilities that roll dice again: the battle goes back to before the draw, stick included, and the box is shaken.
- **The NPC** never looks inside: `think.ts` swaps the box for one that fits the sticks that came out (`guessBox`), keeping the next stick only if it has looked. It doesn't play Listen to the Box, because it wouldn't use the answer.
- **On screen:** `src/games/yokai/battle/omikuji.ts` draws the box, stick and slip in 3D, all in code. The six card pictures are drawn from the same shapes (`src/games/yokai/cardObjects.ts`).
- **Adding a card:** write its text like the others and `cards.ts` reads it.

#### Your own Ki Well (since 27 December 2026)

Five cards change your own ki. "The ki in your Ki Well" is this turn's, not attached yet: once it's attached, or on turn 1 for whoever goes first, there is none, and the first three can't be played.

| Card | Text | Effect |
|---|---|---|
| Tuning Fork (Item, 1229) | Switch the ki in your Ki Well with your next ki. | `swapKi` (not when both are the same type) |
| Element Die (Item, 1231) | Roll the Element Die. The ki in your Ki Well becomes the element it lands on. | `elementDie` |
| Cloudy Flask (Item, 1232) | Discard the ki in your Ki Well. Your next ki is produced. | `cycleKi`, as the Muromachi Festival |
| Prayer Slip (Item, 1230) | Choose a type of ki in your deck. Your next ki will be that type. | `pickNextKi`: asks for one of the deck's other types; with only one other, it's that one |
| Overflowing Well (Supply, 1233) | Attach your next ki to 1 of your Benched yokai, and a new next ki is produced. Your turn ends. You can't use this during your first turn. | `attachNextKi`, then `endTurn` |

- The Element Die is a d10 with the ten elements' icons (`RollShown.elements`). It has no success or miss, so a sure roll doesn't change it.
- The NPC plays the Items only to get a ki one of its yokai needs in place of one none can use. It plays Overflowing Well only after attaching this turn's ki, when its Active can't attack. Its random decks leave the Items out when they have one type of ki.

#### Temporary ki (since 27 December 2026)

"Attach a temporary Fire ki to this yokai. It's gone at the end of the turn." (or "2 temporary …", "to your Active yokai", "They're gone …"). One card has it: Flash Kindling (Clear I, 1239), once, when it slides on.

- It counts and pays like any other ki, for attacks, retreating and anything that counts ki.
- At the end of the turn it fades, used or not, before anything else that happens then.
- When ki is discarded or moved, a temporary one of that type goes first (a random pick can take any). Discarded, it's just gone: it never goes to the discard pile. Moved, it's still temporary. It isn't passed on when its yokai is knocked out.
- It isn't from the Ki Well, so "when you attach ki from your Ki Well" doesn't see it, and nothing that blocks the Ki Well stops it.
- **On screen** it has a dashed ring and fades in and out, and a chip under the big card explains it.
- The NPC uses a button or Item that gives it only when it means a better attack this turn.
- Whoever goes first could attack on turn 1 with one. Flash Kindling can't do that (no Clear cards that early), but give an Item or a yokai's ability "You can't use this during your first turn."
- Code: the effect `tempKi`. The last `InPlay.tempKi` entries of `InPlay.ki` are the temporary ones: in `rules.ts`, put ki on and take it off only with `addKi`, `takeOff`, `discardOff` and `dropTempKi`, which keep that true.

**A Doom die** (Tide Doom, Hex Scroll and the later sets' Doom cards): "Put a Doom d6 on your opponent's Active yokai: it counts down at each checkup, and after 1, that yokai takes 60 damage." The die is rolled at once; it goes down by 1 at each checkup, and the checkup after it shows 1 does the damage. It's gone if the yokai leaves the Active spot.

- **On the mat** it's a small 3D die in dark purple, on the card's left edge a little below the middle, showing the number it's on now. At each checkup it hops and tumbles onto the next number; it drops in when it's put there and shrinks away when it runs out or the yokai leaves. Ward Dice's d4 (shrine green) sits the same way, above it if both are there. Its chip under the big card explains it; the card's side on the mat has no Doom token, since the die is there.
- Code: `MatDice` (`src/engine/scene/matDice.ts`) puts dice on the shared 3D stage in front of a card and follows it each frame through `CardTable.rectOf`; the battle screen's `syncMatDice()` sets them after every sync. The state keeps which die it was (`InPlay.doom.die`, a d6 in saves from before 23 December 2026) and Ward Dice's (`Lasting.die`).

**Healing later:** "At the end of your next turn, heal 30 damage from this yokai." and "In 3 turns, heal 50 damage from this yokai." (your own turns). It arrives wherever the yokai is by then, Bench included, and is lost if the yokai is knocked out or Afflicted when it lands.

### Effects that last a while

Some attacks leave something behind: on the attacker, on the defending yokai, on a spot, or on a whole side. No card of ours does this yet, apart from the older "next turn" ones (can't attack, can't retreat, less damage, protected).

- "During your opponent's next turn" and "during your next turn" end with that turn. "Until it leaves the Active spot" has no limit, and the same one twice adds up (except a roll to attack, which is still one roll).
- On a yokai, they're all gone once it leaves the Active spot, like conditions. That includes the "next turn" ones our cards use. A Clear card doesn't remove them.
- On a whole side, they count for yokai played later too.
- A marked spot stays marked: whoever is there at the end of the turn is hit. A yokai that swaps with the Active from a marked Bench spot leaves the mark to the one that takes its place.
- A yokai that's protected, or whose Gear shields it, doesn't get them.

### Abilities

An ability is either always on, set off by something, or a button. "In the Active spot," and "On the Bench," say where it works. The rules also know these, though no card of ours uses them yet:

- **Set off by:** the yokai going to the Bench, its Clear card sliding on, ki from the Ki Well (yours or theirs), being damaged or knocked out, the start or end of a turn, or the checkup. If "you may" could hurt you, the game asks Yes or No.
- **For others:** a whole side, one element, named yokai or the opponent's Active. "This effect doesn't stack" counts once, however many have it.
- **With a cost:** a card, ki, damage to itself, or the rest of the turn.
- **Avoiding damage from attacks:** a roll to take less or none, none the first time, or a roll to hold on with 10 HP. Poison, burns and abilities still hurt it.
- **Rolling again:** you see the dice before anything happens, then keep them or roll all of them again. Once a turn for each ability name.
- **Borrowing a Supply:** an ability can use the effect of a random Supply from the opponent's hand.
- **Ki that counts double** pays for attacks and retreating, but is still one ki when moved or discarded.
- **Two elements:** it counts as both, for weakness and for other cards.
- **HP from an ability can be lost.** A yokai with more damage than HP is knocked out at once.
- **Switching abilities off**, for both sides.

### Knock-outs and winning

- A knock-out gives the other player **1 point**, **2 for a Great Yokai** or **3 for an Ancient Yokai**. A Great or Ancient Clear card makes its yokai worth that too; the highest counts. No card of ours is Ancient yet.
- The knocked-out yokai goes to the discard pile with its Clear cards, Gear and ki. Its owner picks a new Active from the Bench.
- **You win** at **3 points**, or when the other player has no yokai left in play. A player with nobody left in play loses whatever the points. It's a draw if both run out at once, or both reach 3 points with yokai still in play.
- After **turn 50** (both players' turns count) it's a draw. Without this, two yokai that can't hurt each other would never finish.
- You can **give up** from the ☰ menu. It counts as a loss.

### Weakness chart

Each element has 2 possible weaknesses and each card has exactly 1 of them. No element is weak to itself, and every element is a weakness of exactly 2 others.

| Element | Weak to (one per card) | Reason | Strong against |
|---|---|---|---|
| Fire | Water / Earth | doused / smothered | Wood, Ice |
| Water | Wood / Toxic | soaked up by roots / poisoned well | Fire, Earth |
| Wood | Fire / Toxic | burned / blight | Water, Lightning |
| Lightning | Earth / Wood | grounded / wood doesn't carry the bolt | Ice, Shadow |
| Ice | Lightning / Fire | shattered / melted | Earth, Wind |
| Earth | Ice / Water | frost cracks stone / erosion | Lightning, Fire |
| Wind | Ice / Shadow | frozen still air / nothing to push against | Toxic, Light |
| Shadow | Light / Lightning | lit up / the flash | Light, Wind |
| Light | Shadow / Wind | swallowed / the lantern blown out | Shadow, Toxic |
| Toxic | Wind / Light | blown away / purified | Wood, Water |

Shadow and Light are weak to each other on purpose. The chart is in `src/games/yokai/elements.json` (`weakAgainst`), and each card's own `weakness` is in `cards.json`. Keep the split near half and half within each element, as it is now.

**The admin cards of the later sets do not use the chart yet.** Each has its own weakness and retreat cost, in our elements. Wind yokai there have no weakness and their attacks cost other elements' ki, so nothing costs Wind ki in those sets. Give a card our chart's weakness when it becomes a real card.

---

## The cards

All 1,051 are in `src/games/yokai/cards.json`, which is hand-edited: 107 yokai, 878 Clear, 32 Items, 9 Supplies, 16 Gear and 9 Realms. 276 are Set 1, 7 are Promo-A, 39 are other level rewards, 9 are Realms and 720 are the element Clear cards of the later sets (admin-only until those sets open). Players' packs only drop Set 1.

**Dual cards:** `"element2"` on a yokai or a Clear card gives it a second element (`element` stays its main one). It counts as both, for weakness, for other cards and for the gallery's and deck builder's element filter. A Clear card's counts while it's the yokai's newest. The face shows both icons and both colours. None of the Jōmon cards is dual yet; the admin cards of Ansei and Man'en have some.

**Admin cards:** `adminCards.json` (edited by hand) has the later sets' cards, 2,315 of them. A card repeated in a later set with nothing new is not a card of its own: there is one card for each card. Each has all its texts in our words and can battle (`adminCards.ts`); every card, attack and ability has a name of ours; only some art is still to be made.

- **One yokai, one name, in every set,** reprinted Items, Supplies, Gear and Realms too: every Raiko Oni is Raiko Oni, and its stronger version Great Raiko Oni, so a card that names a yokai works with all its printings. A Great version is "Great" and an Ancient one "Ancient" plus the ordinary card's name; a Clear card follows the same rule, unless Jōmon has that card already (Crimson Hellfire is the same everywhere). Other forms put a word of ours first, and stay names of their own: "Island" (Island Heaven's Drum), "Highland", "Snowfield", "Western", "Kurokage" (`formName` in i18n). Some ids still have the older names (`shadow-raijin` is Raiko Oni, `raiko-oni` is Great Raiko Oni): never change an id, because saves use it.
- **Cards with a name of their own** (not one of ours; `baseJa` holds its Japanese) have the same name on every printing, so texts and the deck limit count them together. Its other versions join that name: "Great Long Rains". The same attack or ability has the same name on every card. A new name must not be any other card's name.
- **New printings of our own yokai** (`{old id}-{mechanic}`, e.g. `kappa-resolve`; 23 December 2026) share the old yokai's name, art and flavour, but have one new attack (or an ability and a weaker copy of the old attack). They have no `sameAs`, so the old yokai's own Clear cards don't go on them: only element Clear cards (`"fits": "any"`) fill their 0–2 Clear rows, never more rows than the old yokai has. The name counts for the deck limit, so a deck holds at most two of either printing together.
- **Clear cards** go on every printing of their yokai, in every set (`fits`, `after`). Jōmon's Clear cards also go on the admin cards for the same yokai (`sameAs`).
- **Masks:** the later masks of ours (Farming Mask and so on) take the Clear cards made for them and no others (`ownClears`). Nothing else about them changes.
- **New cards:** one ability puts a new copy of a card into your hand (`makeCard`).

**Realms** are the festivals from Yokai Idle: each age's festival float is one Realm. They are `adminOnly` and sit in the Edo sets (Kyōhō, Tenmei, Bunka, Bunsei, Tenpō), so players see them when those sets open. Hakuhō's festival reuses Asuka's picture, so it has no Realm yet. Five more Realms have no festival picture and are still admin cards.

**The card's text is its rule.** `battle/cards.ts` reads each sentence into an effect, so changing a number in the text changes the battle. It only knows the sentences listed there (`PHRASES`, `TRAINERS`, `GEAR`, `ABILITIES`). Text it can't read makes `npm run battle:test` fail and shows a warning on the deck picker. Card text also needs its Japanese in `i18n/ja.json`.

### Yokai

- Each has HP, 1 printed attack (four have 2), a retreat cost, a weakness, 0 to 2 blank rows for Clear cards (`clearSlots`), and sometimes an ability.
- **Great Yokai** (`great: true`) are the Epic ones, worth 2 points. **Ancient Yokai** (`points: 3`) are worth 3, so knocking one out wins at once.
- 45 show a finished drawing (5 share it with their Great or ordinary version). 62 are **Shadow** and **Spirit** silhouettes standing in until they have their own art.

| Rarity | Yokai | HP |
|---|---|---|
| common | 85 | 30–80 |
| normal | 9 | 50–120 |
| rare | 8 | 70–130 |
| epic (Great) | 5 | 120–150 |

### Clear cards

- **Clear I** fills the first blank row and **Clear II** the second, always in that order. Each adds max HP (+10 to +120) and an attack; the yokai keeps the attacks it had. A Clear card of the yokai's own line brings it to its line's full HP exactly, whichever printing is under it (`ClearDef.hp`, worked out by `wholeHp` in `adminCards.ts`); the bonus it prints is for its own printing's line. It also keeps its weakness and retreat cost, unless a Clear card on it states its own (`weakness`, `retreat`): the newest one that does counts. **Retreat costs:** a Jōmon Clear card has its own retreat cost wherever that differs from the yokai's or from the Clear I under it (64 cards, 16 December 2026), and every admin card has its own. Jōmon yokai keep the weakness from our chart. The Clear card prints only what it changes, over the same item on the yokai (`CardStats.overlay.foot`).
- A Clear card can have two attacks (`attacks` in `cards.json` instead of `attack`). Great Blood Tree does: Crimson Branch is its first attack. Crimson Hellfire and Great Deluge leave theirs out, because the Clear I under them already has it.
- **Not** on the turn the yokai was played, **not** on your first turn, and only **one per yokai per turn**.
- Damage stays. Conditions are removed. Weakness and retreat stay the yokai's own unless a Clear card changes them.
- 12 also give an ability, written under the attack. What happens to the ability under a Clear card is up to that card: `"abilityChange"` in `cards.json` (or `adminCards.json`). Guardian Lantern has `"adds"`; every other card follows the defaults.

| `"abilityChange"` | The ability under it | The Clear card's own ability |
|---|---|---|
| `"adds"` | Stays | Needs one: the yokai has both |
| `"replaces"` (left out, with an ability) | Is gone | Needs one |
| `"unchanged"` (left out, with none) | Stays | Has none |
| `"removes"` | Is gone | Has none |

  - A Clear II goes by what the Clear I left, so a yokai can have up to three abilities. Each can be used once a turn, and each has its own button on the big card.
  - "Adds" and "removes" write their sentence on the card by themselves, in the player's language (`abilityNote.ts`): "This yokai also keeps the ability it had." and "This yokai loses the ability it had." Don't put it in the card's text.
  - The wrong pairing (`"adds"` with no ability, say) fails `npm run battle:test`.
  - Code: `Battle.abilitiesOf` lists them, newest first, each with the card it's on; the `useAbility` action names that card.
- **Evolutions from later sets:** a yokai of ours takes every Clear card made for it in any set. Where that needs more rows than it has in Jōmon (14 yokai, Kamaitachi among them), the extra row (`ownSlots`, worked out in `battle/cards.ts`) only takes those cards, never the ones for any yokai. It isn't printed on the card.
- **Great Clear cards** (`great: true`) make the yokai they're on worth 2 points (`points: 3`: Ancient, worth 3).

Which yokai one fits is set in `cards.json`. A yokai's own Clear cards name it, and each of those Clear II names the Clear I it goes after. The element Clear cards (below) are `"any"`:

| On the Clear card | It goes on |
|---|---|
| `"fits": { "yokai": ["rokurokubi"] }` | only Rokurokubi |
| `"fits": { "yokai": ["rokurokubi", "nue"] }` | any of those yokai |
| `"fits": { "elements": ["Shadow", "Toxic"] }` | yokai of those elements |
| `"fits": { "yokai": ["nue"], "elements": ["Toxic"] }` | Nue, or any Toxic yokai |
| `"fits": "any"` | any yokai |
| *(no `fits`)* | yokai of the Clear card's own element |
| `"after": ["clear-fire-rising-flame"]` (Clear II only) | only where the Clear I is Rising Flame. Combines with `fits` |

A wrong id or element fails `npm run battle:test`.

### Element Clear cards

Every set has a Clear I and a Clear II for each of the ten elements, plus a second batch built on ranged rolls and handfuls of dice: 40 in Jōmon and 30 in each later set, 760 in all, plus ten more in Jōmon for our own conditions (see "Our own conditions"), and, since 23 December 2026, ten more in Jōmon and three in each later set for the new mechanics (below). An element can have two of the same stage in a set. They show off Clear cards and dice, and they belong to no yokai.

- **They go on any yokai** with the matching blank row (`"fits": "any"`). The Clear II has no `after`, so it goes over any Clear I.
- **Their picture is their element's icon**, for good. It is not a stand-in. No yokai is faded behind it on the face.
- **Every attack rolls dice**, and each set uses all six: d4, d6, d8, d10, d12 and d20. The first ki of the cost is the card's element, so it still wants that element's ki.
- **Clear I is common, Clear II is normal.** Not in Jōmon since 23 December 2026: its Clear II are Mythic, and its condition and new-mechanic Clear I are Legendary. Jōmon's 50 drop from its three boosters. The other 720 are `adminOnly` and name their set's packs (`packs`); remove `adminOnly` when the set opens.
- **Random NPC decks** take at most two of them, after the yokai's own Clear cards (`randomDeck` in `src/engine/battle/ai.ts`), and only cards the player can see.
- **The new mechanics, in every set** (23 December 2026): nine more in Jōmon and three in each later set show the rules below (conditions that get past immunity, more damage against an immune Active, using up a condition, spreading, the Doom die, duels, choosing a die, throwing conditions back, rolling to resist, a Bench immunity for the side). Named after their element and mechanic: Ember Breakthrough, Frost Reaping, Shade Doom, Dawn Ward… Each copies the cost, stage and HP of a plain-damage element Clear card of its set, with its damage lowered by what the effect is worth. With them come an Item (a coin Wager: both roll a d6, the winner draws 2), a Gear (rolling to resist, or one condition kept off) or a Supply (a Doom die) in each set, three in Jōmon.
- **One has no element** (23 December 2026): **Curse Reversal** (1061, Clear I, +30 HP), `[Any]` 20: "Move all of this yokai's conditions to your opponent's Active yokai." Its picture is the curse icon (呪). A Clear card with `"element": null` must fit any yokai; it costs only Any ki, and the yokai keeps its own element (a decoy it brings to life has none). It suits every deck, so random NPC decks can take it whatever their elements.

The first batch (20 a set) has eight kinds of attack, 60 cards of each, spread so that an element meets every die and every kind:

| Kind | Example (Jōmon) |
|---|---|
| Bonus on a roll | Glimmer `20+` Roll a d8. On 3–8, this attack does 20 more damage. |
| Jackpot on the top face | Sting `40+` Roll a d10. On 10, this attack does 50 more damage. |
| Fumble | Blazing Pillar `100` Roll a d10. On 1, this attack does nothing. |
| Damage for each success | Blizzard `60x` Roll 3 d20. This attack does 60 damage for each 11–20. |
| Roll until it fails | Great Cedar `30x` Roll a d4 until you get 1. This attack does 30 damage for each 2–4. |
| Both dice | Typhoon `50+` Roll 2 d10. If both are 4–10, this attack does 80 more damage. |
| Bonus or backfire | Pebble Toss `40+` Roll a d20. On 11–20, 30 more damage. On 1–10, 20 damage to itself. |
| The element's own effect | Midnight March `90` Roll a d12. On 7–12, your opponent's Active yokai is now Confused. |

The element's own effect, on a roll: Fire Burned, Toxic Poisoned, Lightning Paralyzed, Ice Asleep, Shadow Confused, Wind discards a ki, Water heals itself, Earth takes less damage next turn, Wood stops a retreat. Light is the odd one: the defending yokai's attacks fail on its own roll next turn.

The second batch (20 in Jōmon, 10 in each later set: 250) is half ranged rolls and half several dice. 57 of them have no damage number at all:

| Kind | Example (Jōmon) |
|---|---|
| Ranged roll: the element's two effects | Ember Gamble `40` Roll a d20. On 11–15, Burned. On 16–20, Burned and Poisoned. |
| Ranged roll: more damage, then much more | Clay Dice `50+` Roll a d20. On 11–15, 20 more damage. On 16–20, 60 more. |
| Ranged roll: a fumble and a big hit | Hailstones `50+` Roll a d12. On 1–2, nothing. On 11–12, 30 more damage. |
| Ranged roll: ki for itself | Seed Dice `50` Roll a d4. On 3, a Wood ki from the Ki Well. On 4, 2 Wood ki. |
| Many dice, damage for each | Three Torches `30x` Roll 6 d4. 30 damage for each 3–4. |
| Many dice, more damage for each | Snow Dice `50+` Roll 4 d6. 20 more damage for each 4–6. |
| Three dice, by how many succeed | Lucky Spark `50+` Roll 3 d6. 10 more for one 4–6, 20 for two, 50 for all three. |
| Dice for ki on the Bench | Star Dice (no damage) Roll 4 d4. For each 3–4, a Light ki to a Benched Light yokai. |
| Dice for healing | Bitter Drops (no damage) Roll 3 d12. For each 7–12, heal 30 damage from this yokai. |

The ranged-roll effects by element: Fire Burned then Burned and Poisoned, Toxic Poisoned then Paralyzed too, Lightning Burned then Paralyzed too, Ice Asleep then Burned too, Shadow Confused then Poisoned too, Light Confused then Burned too, Wood Poisoned then Asleep too, Water heals 20 then 50 or 60, Earth takes 20 less then no damage, Wind stops a retreat then discards a ki.

**Their numbers sit slightly below the curve.** Each card was scored on HP, damage and damage per ki against the Stage 1 or Stage 2 cards of its set, and tuned to about 0.3 standard deviations under the average. 474 of the first 480 land between 0.15 and 0.5 under, and six are a little lower, down to 0.69. In the second batch all 195 scored cards land between 0.18 and 0.45 under. Its other 55 are effects only, with nothing to score: they cost 1 ki and get the set's usual HP bonus less 10. How they were scored:

- **Damage is the average roll**, not the printed number. Scored on the printed numbers (`50+` as 50, `40x` as 40), these cards come out about 0.7 under.
- **HP** is the bonus on a 60-HP yokai (the average yokai with a blank row), plus the set's usual Clear I bonus for a Clear II.
- **Text is paid for.** An effect costs 10 damage (5 for Wood's). In the second batch each effect has its own price, times its odds: Burned or Poisoned 15, Confused 20, Asleep 25, Paralyzed 35, a ki 25 (20 on the Bench), a discarded ki 25, healing half its amount. A backfire earns 5. An attack with no ceiling (roll until it fails) counts as a tenth stronger than its average.

No attack averages more than 5 above the usual for its ki: 35 / 50 / 70 for a Clear I's 1 / 2 / 3 ki, 75 / 90 / 110 for a Clear II's 2 / 3 / 4.

The bonus is +20 to +40 HP on a Clear I and +30 to +50 on a Clear II. The cards were made once by a script that is not in the repo; they are hand-edited like the rest.

### Items, Supplies and Gear

- **Item** (blue): any number a turn.
- **Supply** (orange): one a turn.
- **Gear** (green): any number a turn, one on each yokai (an ability can allow 2). It stays until the yokai leaves play or the card says it's discarded.
- **"Only if …"** on an Item or Supply must be true to play it, and the game says why when it isn't. A card that would do nothing can't be played either.
- **Decoys** are Items played to the Bench as a yokai with HP but no element and no attacks. They can't retreat, and you can discard them during your turn. Straw Decoy, Fishing Mask and Mining Mask take Clear cards, which turn them into a normal yokai with the Clear card's element, weakness and retreat cost. The eight level-reward masks only take the Clear cards made for them (`ownClears`), which are all admin stand-ins so far.
- Discarded ki is kept too (`kiPile`), so a card such as Hot Tongs can take it back.
- **Gear against conditions** (Jōmon, Mythic, 1054–1060, since 23 December 2026). Each one's picture is a Yokai Idle equipment icon, for good, as an element Clear card's is its icon. Between them they cover all thirteen conditions once:

| Gear | The yokai this is on can't be |
|---|---|
| Kabuto (helmet) | Paralyzed |
| Dō Armour | Bleeding or Afflicted |
| Tekkō Gloves | Burned or Frostburned |
| Straw Boots | Frozen or Slowed |
| Mino Cape | Afraid or Confused |
| Charm Ring | Asleep or Drowsy |
| Remedy Flask | Poisoned or Envenomed |

The rules also know these, though no card of ours uses them yet:

- **Clear II first:** an Item can put a Clear II on a yokai with no Clear cards. It counts as having a Clear II, but gets only that card's own HP bonus and attack. Its Clear I can still go on in a later turn, under the Clear II: that adds its HP and attack, and brings the yokai to its full HP. The Clear II stays the newest card, so its ability, weakness and retreat count.
- **Taking a yokai back:** it goes to the hand or deck with its Clear cards. Its Gear and ki are discarded (into the deck, the Gear goes too). You can't take back your last yokai.
- **A sure roll:** the next roll this turn for an attack, ability or card starts with a success. Rolls for conditions don't count.
- **The opponent's cards:** they discard down to a number (they pick which), you look at their hand or deck, or you put yokai from their hand onto their Bench.
- **Arranging the top of a deck**, yours or theirs.
- **Gear for some yokai only:** one element, group, name or Clear stage.

---

## Battle tab and rewards

`#/battle`, the middle tab of the bottom bar:

- **Tutorial battle:** a big button until it's finished, then a small one.
- **Random battle:** pick a level and the NPC brings a random deck of it, or pick the NPC's deck too (below).
- **Challenges:** set NPC decks, a list per card set: 31 in Jōmon, and 494 in the later sets (the ages and the admin sets; below).

### Rules page

A dialog to look the rules up in: winning, setup, your turn, ki, cards, Clear cards, the weakness chart and every condition, with buttons that jump to each. It opens from **Rules** on the Battle tab and in the ☰ menu during a battle. The words are in i18n `rulesPage` (conditions reuse `conditionInfo`), so change them when a rule changes; most numbers come from `battleRules` and the chart from `elements.json`. Realms and Ancient Yokai are only mentioned to players who can see such a card.

### Choosing decks

- **Your deck:** a saved deck, or a **rental deck** (one for each of the ten elements, built from Jōmon cards only and using the element Clear cards; `battle/rentalDecks.json`). Anyone can borrow a rental, owned cards or not, and nobody can edit it. Saved decks must pass the deck builder's rules and use cards you own.
- **The NPC's deck**, under "Pick the opponent's deck": random, random of one element, or a rental.
- The NPC's deck box is on top and yours below, the same sides as on the mat. Tapping one opens the deck list, with tabs along the bottom. Decks that can't battle are dimmed and say why when tapped. Your picks are remembered on the device.
- The deck builder's "Deck box" sets a deck's ki and up to 3 cover cards.

### Random battle levels

Beginner, Intermediate, Advanced and Expert, all open from the start (`battle/randomBattle.ts`). The NPC brings a random challenge deck of that difficulty from the sets whose challenges the player can open, without saying which; Jōmon's Meta decks count as Expert. Decks still waiting for cards are left out.

Each level has a reward for the first win and more for points scored there, won or lost. They are claimed as soon as they're reached. The result panel adds up what one battle earned, a line for each kind of thing: a first Beginner win with 3 points shows 13 Toki Lanterns (12 for the win, 1 for the points):

| Level | First win | Every later win | Points → Toki Lanterns |
|---|---:|---:|---|
| Beginner | 12 | 1 Zeni | 3 → 1 |
| Intermediate | 12 | 2 Zeni | 3 → 1, 5 → 2 |
| Advanced | 12 | 3 Zeni | 3 → 2, 5 → 3, 10 → 4, 15 → 4 |
| Expert | 12 | 4 Zeni | 10 → 3, 20 → 5, 30 → 5, 40 → 6, 50 → 6 |

The lanterns are the hidden missions `rb-…` in `economy.json`, counted by the stats `randomWins-<level>` and `randomPoints-<level>`. The Zeni for later wins is `repeatRewards` there: `addStat` pays it as it counts the win, and it has no limit (the shop's monthly limits are what cap it). Each level also keeps a win streak and the best one, on the device only. Losing or giving up a battle ends it, and so does starting another while one is unfinished; a draw doesn't.

### Leaving and coming back

The battle is saved on the device after every move (`battle/saved.ts`), one per account (guests and Dev mode have their own). If the player closes the game or goes to another screen, "Continue your battle?" shows at the next launch and on the Battle tab (`battle/resume.ts`): Continue, Give up, or close it and find the battle at the top of the Battle tab later. Starting another battle asks first, and gives the unfinished one up.

- The move is saved before its dice are shown, and the dice to come are part of the save, so leaving can't take back a bad roll.
- Yokai placed but not yet confirmed with Ready have to be placed again, and Auto is off.
- Giving up from the prompt counts as nothing (no battle played, no points), unlike Give up in the battle's menu.
- A save with a card that has left the game is thrown away. Bump `VERSION` in `saved.ts` when `BattleState` changes in a way old saves can't go on with.

### Challenges

In `battle/challenges.json`, Jōmon's 27 element battles come first, followed by four Meta decks. Beat each challenge to unlock the next. You pick only your own deck.

| Order | Difficulty | Decks | First-win reward |
|---|---|---:|---|
| 1–7 | Beginner | 7 | 1 pack and 1 Zeni each |
| 8–14 | Intermediate | 7 | 1 pack and 1 Zeni each |
| 15–21 | Advanced | 7 | 1 pack and 1 Zeni each |
| 22–27 | Expert | 6 | 1 pack and 1 Zeni each |
| 28–30 | Meta | 3 | 1 pack and 1 Zeni each |
| 31 | Meta | 1 | 2 packs, 6 Toki Lanterns and 1 Zeni |

A first win counts the stat `challenge-<id>` and claims the hidden mission `ch-<id>` in `economy.json`, with Open pack on the result panel. If the claim fails, Claim shows on the Challenges list.

#### Mari

There is also a character challenge, **Mari** (Hienma, Yokai Idle's partner who plays you from its inn), with a deck for each set. Her decks are in `battle/opponents.json` (the fields of `challenges.json` plus `opponent` and `unlockSet`; set `opponents`; ids `mari` for Jōmon, then `mari_<set id>`, e.g. `mari_yayoi`; the sets from Sengoku on keep their old ids, `mari_admin_set_1` to `16`, because saves hold them), and her art and voice in `battle/opponents.ts`, so no script rebuilds them. A deck opens when the player can play its set's challenges (Jōmon's from the start), in any order, never admin-only. On the Challenges screen she is one row under the sets, with her picture: with one deck open the row is that challenge and goes straight to the deck pick; with more it says how many are cleared and opens her list (each deck with its set's festival art, star cards and reward; the deck pick says "Mari · Yayoi"). `setup.ts` adds her decks to `CHALLENGES` but not to `CHALLENGE_SETS`, and random battles leave them out. The decks were picked by the user and turned into our card ids by hand-run setup work, with a removed reprint replaced by the card it repeats (the game data holds only our card ids); ki is what their attacks cost, as `build-challenges.mjs` does. Jōmon's: Great Oonamazu, Blue Kokuko, Dragon God, Yokai Bait, Warm Broth, Light Yukata, Fishing Net, Travel Sack and Harpoon ×2 each; Purifying Salt and Kusanagi Sword ×1. Her `tenmei` deck differs from the list it came from, which had four Yama-warashi (2 of each printing), more than the 2 of one name a deck may hold. It keeps the Small Giant Slayer pair and has 2 Chibi Nurikabe and 2 Mountain Child instead of 1 each (23 December 2026). Each deck's first win pays its mission `ch-<id>` in `economy.json`: Jōmon's 1 Zeni, 2 packs and 6 Toki Lanterns (as Counterblow Crew), each later one the reward and XP of its set's last challenge; later wins give the usual `challengesReplayed` XP. `playfab-build.mjs` adds the decks of open sets to title data `battles.challenges` after every set's; their ids have no set prefix, so the CloudScript doesn't make them wait for anyone. Signed-in players' wins against her count once that is deployed. During her battle her name is on the VS bar and the who-goes-first roll, and she stands across the table on her mat, right of her cards. Where there's no room there (phone portrait) she stands behind her mat with only her head above it, in the corner under her name, and her face-down hand fans tighter to the left to make room. She says a line when the battle starts and when it ends (Yokai Idle's clips, `public/yokai/voice/mari_cards_*.<en|ja>.mp3`, in the voice language from Settings; nothing on a draw). When you lose she changes to her taunt, which also shows on the Defeat banner (in portrait the title and card move left and the card shrinks, so she stands beside it) (`public/yokai/assets/opponents/`, from `art/yokai/ai/idle/Hienma.png` and `art/yokai/ai/new/hienma-taunt.png`).

#### Later sets

Challenges opens Jōmon's list straight away. Once the player owns a card from another set (an admin: once they can see its packs), it opens a list of sets instead, each with its festival picture (Jōmon's shrine; the game icon for the admin sets) and how many are cleared. Each set's challenges unlock in order.

`battle/challenges.json` is edited by hand. Each later set's decks have ids like `a1a-01`, and their admin cards battle like any card.

- **Name:** the two cards the deck is built around. Placeholders until we name them; blurbs are empty.
- **Ki:** the ki its attacks ask for, most used first (up to 3).
- **First-win reward:** Zeni (usually 1), Toki Lanterns (1 to 4 by difficulty, or more) and XP, through `playerLevels.xp` for the stat `challenge-<id>`. A challenge's stat now counts only its first win (Jōmon's too), so its XP is once; beating any challenge again gives a flat 15 XP (`challengesReplayed`), on top of the usual win XP.

### Challenge tasks

Each challenge has extra tasks, shown under your deck when you pick it (done, "this deck can" or "not with this deck") and as "Tasks n / of" on the list. Any win of a challenge can do them, the first one too. Each counts once, as the stat `chTask-<challenge id>-<task>`, and pays 3 Zeni through the hidden mission `cht-<challenge id>-<task>`, claimed straight after the battle (`battle/taskStats.ts`; `index.ts` adds the missions, and `scripts/playfab-build.mjs` does the same for the server, open challenges only). A claim that fails shows Claim on the Challenges list. The rules are `challengeTasks` in `battle/setup.ts`.

| Task | Win with | Which challenges |
|---|---|---|
| `weak` | only yokai (and Clear cards) of the elements the NPC deck's main element (its first ki) is strong against: against Fire, Wood or Ice | All with a ki |
| `noRealm` | no Realm in your deck | Once a set at or before the challenge's has a Realm card the player can see (only admin sets today) |
| `setCards` | at least 8 cards of the challenge's set in your deck (12 from Advanced up) | Every set but Jōmon, where nearly every card is Jōmon's |
| `clean` | the NPC on 0 points | All |

The deck is kept with the saved battle, so a battle carried on later still counts its tasks. The server takes a task only in a win, from a challenge beaten before or in that battle, all from one challenge, once each (`addStats`, `chTask` in `cloudscript.js`).
### Tutorial

`battle/tutorial.ts`: a whole battle against an easy Wood NPC.

- Both decks are stacked (drawn in order, no shuffle) and the NPC goes first, so every step lines up.
- A coach bubble leads the start: Active, Bench, Ready, attaching ki, an attack into a weakness, a Clear card, and the first knock-out. Only the move it asks for works, with a ring round the spot it means.
- After that anything goes, and the coach keeps giving tips until the end. The NPC plays no Item or Supply except Warm Broth.
- Finishing it counts the `tutorialDone` mission. Replays give no XP.

### Rewards

- **XP:** 10 for a win, 5 for a draw, nothing for a loss or giving up. Each player level gives a pack, and levels 2 to 93 also give a card, Promo-A first (README, "Gifts and News").
- **Missions** count battles played and won (README, "Missions").
- Battles don't pay Toki Lanterns themselves; they come from missions and the last challenge.
- **Auto** battles give the same rewards.
- Signed in, the server takes the client's word for a win (`addStat`, at most 1 per call), so keep battle rewards small.

---

## The battle screen

`battle/tableScreen.ts` and `battle.css`, built on the engine's `CardTable`. It fills the screen in any shape.

### Layout

- From the top: the versus bar with both players' points, the NPC's hand, the NPC's mat, your mat, your hand.
- The two Actives face each other in the middle, each with its Bench behind it. Your deck and discard pile are on the right. On a phone your ki pool is on the right, between your Active and your deck: easy for a right thumb, and away from the screen's edges, where Android takes a swipe as Back; on a wide screen it's right beside your discard pile. The NPC's side is the same turned round.
- End turn (Ready during setup) is on the right, between the two mats. The ☰ menu at the top left has Rules, Give up, sound, Day/Night, "Ask before ending a turn" and the log.
- **Auto**, a small pill on the NPC's side, plays your turns until you turn it off, a level below the NPC ("How the NPC thinks", below). It's hidden in the tutorial.
- The mats use two Yokai Idle backgrounds. The mat of the player whose turn it is lights up.

### Playing

- **Drag** yokai to the Active spot or Bench, Clear cards and Gear onto a yokai, and Items and Supplies onto the mat or their target. Valid spots light up; a refused card flies back and says why.
- **Ki:** drag it from your pool onto a yokai, or tap it and then the yokai.
- **What you can do glows:** playable hand cards are outlined in blue, and Clear cards that fit in gold; the rest are dimmed. Your Active glows while it can attack or retreat, and a Benched yokai while its ability can be used.
- **Tap a card** to see it big. On your Active in your turn, the attacks, ability and Retreat are buttons on the card. One that can't be used says why when tapped. A Benched yokai's ability is a button too.
- **No double-tap attacks:** the big card moves (down, up or aside, smaller if it must) so its buttons aren't where you tapped, there's room between the buttons, and taps in the first 350 ms are ignored (`placeFocus`). On a very small phone, a yokai with four buttons can still have one partly over that spot.
- **Piles show no numbers:** tap a deck for its count, or a discard pile for its cards.
- **Mouse:** resting on a card in a list, or on a yokai you're choosing, shows it big.
- **"End your turn?"** asks first when you could still do something, and lists what. The same check runs before an attack. A card that only helps this turn's attacks or retreat isn't listed when it would change nothing (`turnCardWasted`): a boost when nobody it boosts can attack, cheaper attacks when they make no new attack possible, a cheaper retreat when you still couldn't retreat or it's already free. "Don't show again" turns it off on the device.

### What you see

- **Card faces:** top to bottom, the rows are Clear II, Clear I, then the yokai's own ability and attacks (`faceRows.ts`). A Clear card's face is see-through, with its attack where it will land and the yokai it fits faded behind it. In play, the live HP, ki, conditions and filled Clear rows are drawn over the card.
- **Two attacks on a Clear card** take two rows, and a Clear II above it moves up one.
- **Choices:** when a card asks for a yokai, you tap it on the mat; cards and options open a panel. The End turn button turns into Skip or Pick while the card waits. When ki goes to the yokai you tap, it says which ki. No card of ours asks this yet.
- **One thing at a time:** the attacker rises and its attack is called, the dice roll, it lunges and the hit lands, the HP drains, knocked-out yokai leave, points go up, and then the next turn starts. The rules record each step (`Battle.frames`) and the screen plays them in order. The NPC waits about a second before each move.
- **Dice** roll big in 3D over the dimmed battle, tinted by who is rolling, with what the roll is for. "On 1–3, this attack does nothing" shows as needing 4–6, so a success always looks like good news.
- **Hits** burst in the attacker's element, and knock-outs go up in smoke (`battle/fx.ts`; pictures from Kenney's CC0 packs). Skipped when the device asks for reduced motion.
- **Conditions** loop on the card while they last: bubbles, embers, Zs, sparks, circling stars. Each one is also a round badge down the card's side, with Yokai Idle's status icons (`public/yokai/assets/icons/STATUSFX/`; Confused has none and keeps its emoji). A condition the yokai can't get is the same badge struck through, and healing on its way is a heart with the turns left.
- **Effects that last a while** show as ⏳ on the card, except immunities: those show their own icon, like a lasting one's, and the chip says until when (`immunitySpans` in `rules.ts`).
- **Turns left:** a small white number with a black outline on the icon's bottom right, as in Yokai Idle (`.bt3-turns`). It's on passing immunities, healing on its way, ⏳, Paralyzed, Slowed and Drowsy. No number: it has no set end (a roll or a card ends it).
- **Bench spots:** a yokai stays in the spot you drop it on, even with free spots to its left.
- **Tap the card, then a chip:** under the big card, its Gear, conditions, immunities, healing on its way and lasting effects are chips. Tapping one shows what it does, with the live numbers (`factsOf` in `tableScreen.ts`, texts in `conditionInfo`). A single chip is open already.
- **The end:** Victory, Defeat or Draw with the card that did the most damage, then a panel with turns, points, damage and XP.

---

## The code

- **`src/engine/battle/`**: the rules, with no DOM and no Yokai names, elements or wording.
  - `rules.ts`: `Battle`, a state machine. `act(action)` changes `state`; the check functions say why something isn't allowed.
  - `types.ts`: every effect, action and state. `dice.ts`: seeded dice and shuffles, so the same seed and actions replay the same battle (the ☰ menu shows the seed).
  - `ai.ts`: the NPC's checklist, simple or smart. `think.ts`: the NPC's levels, and looking ahead.
  - `words.ts`: the rules' sentences are written in English with the `en` tag and translated in `i18n/ja.json` under "rules".
- **`src/games/yokai/battle/`**:
  - `cards.ts`: `cards.json` → battle cards.
  - `tableScreen.ts`, `battle.css`, `fx.ts`: the screen.
  - `setup.ts`, `deckPicker.ts`: the deck choices and the deck list.
  - `tutorial.ts`, `challenges.json`, `rentalDecks.json`.
  - `words.ts`: shows the rules' sentences in the player's language.
  - `rulesPage.ts`, `rulesPage.css`: the rules page. `conditionArt.ts`: the conditions' badges.

**Shared shapes:** `if`, `per` (N for each), `choose`, `chooseOne`, `aura` (always on for a group) and `when` (a trigger) hold other effects, so most new texts need no new rule. Their types are in `src/engine/battle/types.ts`.

**Groups:** a yokai or Clear card can have `tags` (Makai, Kikai, Kodai, Kurokage), so other cards can help only that group.

**Adding a new effect:** add it to `Effect` in `types.ts`, the sentence in `cards.ts`, what it does in `rules.ts`, and when the NPC should use it in `ai.ts`. Then add the Japanese and a check in `scripts/battle-checks.mjs`, and run `npm run battle:test`.

**How the NPC thinks** (`think.ts`):

- **`best`**, every opponent whatever its deck's difficulty: tries each move it could make on copies of the battle, plays each one on for three turns with the smart checklist on both sides, and takes the one that ends up best. It thinks for 1.2 seconds a move at most. Thinking longer (60 tries a move or 600) or further ahead (6 turns, or to the end) won no more games, so to make it stronger, improve the `smart` checklist or how `standing` scores a battle.
- **`smart`**, Auto: the checklist in `ai.ts`, minding what the opponent's Active can do next turn and the odds of a knock-out. It's also what `best` plays on with, so making it better helps both.
- **`simple`**, the tutorial (and the rules tests, whose fingerprint depends on it): the plain checklist.
- **No cheating:** it decides on a guess of the battle (`guessed`), with made-up cards in your hand and deck, its own deck shuffled and different dice. `battle:test` checks that hidden cards and coming dice never change its move.

**Testing:**

- `npm run battle:arena -- a=best b=smart pairs=50` plays two levels against each other with the challenge and rental decks, both getting each deck and side, and says how often `a` wins. Run it after changing how the NPC plays.

- `npm run battle:test` (`-- games=1000` for more) checks card text, every kind of effect, rental and challenge decks, the tutorial and translations, then plays NPC-vs-NPC games. It also lists cards the NPC never used, and ends with a fingerprint: the same one before and after a change means the games played out the same.
- `npm run shots -- battle` (Auto plays) and `npm run shots -- battle-play` (plays with the mouse) save screenshots. Both need a dev server.

---

## Not built yet

- **Japanese for the newer rules sentences.** The user asked to keep that mechanics pass English-only; `npm run battle:test` lists the sentences that still show in English.
- **Music:** `docs/yokai/ideas/music.md`. Battle sounds are in (`docs/yokai/current code/yokai-sounds.md`).
- **Art** for the 62 silhouette yokai, and mats of their own: `docs/yokai/ideas/art.md`.
- **Wins checked by the server.** It could replay a battle from its seed and moves with the same `rules.ts`.
- **Search in the deck builder and more:** `docs/yokai/ideas/player-features.md`.
