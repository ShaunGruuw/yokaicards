# New dice cards: six designs

**All six are built** (27 December 2026, cards 1251–1256). How they work is in [yokai-battles.md](../current%20code/yokai-battles.md) ("Our own dice"). Below is the design as it was before building. Two cards changed after NPC battles: Chinchirorin has +40 HP, and Bakecyochin has 80 HP and does 30 damage.

The numbers are worked out from exact odds and set against similar cards we have. 

| Card | Kind | The idea |
| --- | --- | --- |
| Chinchirorin | Clear I | Three dice in a bowl, read as a hand |
| Kept Die | Item | Roll now, use it later |
| Daruma Die | Clear I | Two misses make the next one a sure hit |
| Bakecyochin | Yokai | A shared die that shrinks until somebody rolls a 1 |
| Tanuki | Yokai | Turns into the last die the opponent rolled |
| Kitsune | Yokai | A two-faced die: one side hurts, the other heals |

**Set and rarity:** Set 3 (`keicho`), beside the Weighted Die, admin only until it opens. It's short of Legendary and Mythic cards. Take the next free numbers when building.

## Chinchirorin

> **Clear I, no element, fits any yokai, +20 HP. Mythic.**
> **Chinchirorin** [Any + Any] 10x
> Roll 3 d6 up to 3 times, stopping when you like. Only the last roll counts. A pair: this attack does 10 damage times the third die. Three of a kind, or 4-5-6: this attack does 100 damage. 1-2-3: stop at once. This attack does nothing, and this yokai does 30 damage to itself. Anything else: this attack does nothing.

- **One roll:** a pair 42%, three of a kind or 4-5-6 6%, 1-2-3 3%, nothing 50%.
- **Average:** about 38 damage for a player who always makes the best choice. Signal Fire (same cost, stage and HP) averages about 37.
- **The choice:** a pair with a 3 is worth 30 now, or you roll again and risk losing it. In the street game a pair ends your turn; letting you roll again is our change, so there's something to decide.
- **Look:** a dark blue and white china bowl. The dice are white with pips, not numbers, and the 1 is a single large red pip, as on Japanese dice. The hand's name comes up over the bowl.
- **To build:** a hand reader, a "roll again or stop" choice (One More Stick already asks one like it), and the bowl.

## Kept Die

> **Item. Legendary.**
> Roll a d6 and keep it on the mat. Once, after you roll any d6 for an attack or a card, you may use the kept die in place of one of them. Then it's gone. You can keep only 1 die at a time.

- **Works with:** the 224 cards that roll a d6, 31 of them in Jōmon, plus Chinchirorin (hold a 4 for 4-5-6) and the Daruma Die.
- **Doesn't work with:** dice with their own faces (Weighted, Kitsune), checkup rolls, or the opponent's rolls.
- **Fair because** both players see it, half the time it's a low number, and it costs a card. A kept 6 is close to one sure success. If it's too strong, make the player decide before rolling.
- **Playing a second one** replaces the first, so a bad one can be swapped.
- **Look:** clear amber with the number glowing inside. It sits on a small cushion beside the deck. When it's used, it hops over and knocks the other die away.
- **To build:** the kept number is saved with the battle, and there's a new choice after a d6 roll, like "roll again". The NPC uses it when it turns a miss into a success.

## Daruma Die

> **Clear I, no element, fits any yokai, +30 HP. Legendary.**
> **Daruma Die** [Any] 10+
> Roll a d6. On 5–6, this attack does 50 more damage. On 1–4, paint one of the daruma's eyes. If both eyes are painted, don't roll: this attack does 50 more damage, and both eyes are blank again.

- **Average:** 27 on the first two attacks, about 34 in a long battle. The third attack in a row can never miss.
- **A hit wipes the eyes too**, so you can't save up a sure hit and roll as well.
- **The eyes stay with the yokai**, on the Bench too, like the Weighted Die's faces. The opponent can see a sure hit coming and has time to answer.
- **Look:** a round red die with a gold-browed daruma face and two blank eyes. A miss paints an eye in with a brush stroke. With both painted, it rocks upright by itself and glows.
- **To build:** an eye count on the yokai, and a chip under the big card.

## Bakecyochin: the Hundred Candles Die

From *hyakumonogatari*, the game of telling ghost stories and putting out a light after each one. When the last goes out, something comes. Bakecyochin is a lantern ghost, and its art is already by our artist (`assets/characters/bakecyochin.webp`).

> **Yokai, Fire, 70 HP, weak to Water, retreat 1, no Clear rows. Mythic.**
> **Ability: Teller of Tales.** This yokai takes no damage from the Candle Die.
> **One More Tale** [Fire + Any] 20
> If no Candle Die is lit, light one. At the end of each player's turn, starting with your opponent's next turn, that player rolls it. On a 1, it goes out, and that player's Active yokai takes 60 damage. On anything else, it burns down to the next smaller die (d12, d10, d8, d6, d4). A d4 stays a d4.

- **Odds of it going out:** 8% on the first roll, 28% within three, 55% within five. It takes about 6 rolls on average, three for each player.
- **Who it hits:** the opponent 53% of the time, because they roll first. The real advantage is the ability: keep Bakecyochin Active and only the opponent is in danger, but it has 70 HP and a weak attack.
- **One for both players.** It keeps burning when Bakecyochin leaves or is knocked out, so it can turn on whoever lit it.
- **Look:** wax dice with a wick and a flame, each size shorter and more melted. The flame turns from orange to blue as it shrinks, and the mat gets a little darker each time. On a 1 it goes black, then the hit lands.
- **To build:** one die in the battle's state that belongs to neither player, a roll at the end of the turn, and the flame. It's the biggest job here.

## Tanuki: the Tanuki Die

> **Yokai, Wood, 70 HP, weak to Fire, retreat 1, 1 Clear row. Legendary.**
> **Leaf Trick** [Any] 10+
> The Tanuki Die turns into the last die your opponent rolled (a d6 if they haven't rolled one). Roll it. If it lands on its highest number, this attack does 10 times that number more damage.

- **Average:** 20, whichever number die it copies, the same as Tanuki's Leaf Disguise in Jōmon. A d4 is safer (1 in 4 for 40 more), a d20 is a long shot (1 in 20 for 200 more). The Long Shot Clear cards use the same rule.
- **Special dice do their own thing instead** of the "highest number" part:

| It copies | What happens |
| --- | --- |
| Status Die | The opponent's Active yokai gets the condition |
| Element Die | Take a ki of that element from your Ki Well and attach it to this yokai |
| Weighted Die | More damage, by the face it lands on, with the faces as they are on the opponent's die |
| Kitsune Die | More damage by the top face, and this yokai heals the bottom one |
| Candle Die, Daruma Die, Chinchirorin | A plain die of that size |

- An omikuji isn't a die, so it's never copied.
- **Look:** a round brown die with a leaf on top and a striped tail. It vanishes in a puff of smoke and comes out as the copied die, but the leaf and tail are still there.
- **To build:** the battle remembers each player's last die. A small icon shows what it would copy.

## Kitsune: the two-faced die

The first version (20 damage for each point on top, healing the opponent for the bottom) was far too strong: up to 120 damage. This one stops at 40, and the healing is your own.

> **Yokai, Fire, 60 HP, weak to Water, retreat 1, no Clear rows. Legendary.**
> **Two-Faced Trick** [Fire] 10x
> Roll the Kitsune Die (0, 10, 20, 20, 30, 40). You may turn it upside down. This attack does the top face's damage, and heals that much damage from this yokai as the bottom face shows.

- **Opposite faces always add up to 40:** 40 and 0, 30 and 10, or 20 and 20, each 1 in 3. There's no bad roll, only a choice between hurting and healing.
- **Average:** if you always take the damage, 30 damage and 10 healing. Jōmon's Gashadokuro does a plain 30 for one Fire ki with 80 HP; Kitsune has 20 less HP for the choice.
- **Look:** a white fox-mask die with red markings: numbers in red ink on the damage side, foxfire blue on the healing side. The bottom face shows as a reflection under it. Turning it over is a flip in the air with a puff of foxfire.
- **To build:** a die with its own faces (the Weighted Die has these), the "turn it over" choice, and the look.

## Order to build them

1. **Daruma Die:** the smallest, close to the Weighted Die.
2. **Kept Die:** a new choice after a roll.
3. **Chinchirorin:** the bowl and the hands. After the Kept Die, so the two work together from the start.
4. **Kitsune.**
5. **Tanuki:** after the others, so it can copy them all.
6. **Bakecyochin:** the biggest: a shared die, and the most new 3D.

Each one also needs what "Before building one" in `status-dice.md` lists: a check in `scripts/battle-checks.mjs`, the NPC's part, and Japanese text.
