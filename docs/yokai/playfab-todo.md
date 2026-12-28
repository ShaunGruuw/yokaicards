# PlayFab: what needs redoing

Snapshot of 15 December 2026, updated 23 December 2026. This lists everything on the PlayFab side (`docs/yokai/current code/cloudscript.js`, title `139BC9`) that is wrong, missing or risky.

Items marked done are in the repo. **CloudScript and title data were last deployed on 27 December 2026 (revision 11), from `main` at `1318b82`.** Signing in against them hasn't been played through yet.

## Done and deployed 17 December 2026

- **Battle reports** (`addStats`, was `addStat`): one call a battle. The server checks the gap since the last battle and the number a day (`battleReports` in `economy.json`: 45 seconds, 30 a day), counts challenges in order and once each, and drops stats that don't fit together. A cheat can still claim 30 wins a day; only running battles on the server would stop that.
- **Title data** holds only open sets (a set opens when it has a pack in `packs.json`): 194 KB became 26 KB, the biggest key 11 KB. `playfab:build` prints the sizes and `playfab:test` fails above 20 KB a key.
- **Guest progress** moves into a new account once (`importGuest`, `guestMove.ts`): cards, packs opened, battle record, decks, marks and picture. Never currencies, items, points or unclaimed rewards. No save wipe needed.
- **Admins** are players with read-only player data `admin` = `true`. The old check read the legacy inventory, which is disabled for this title. `devGrantCurrency` is for admins only.
- **`npm run playfab:lock`** denies PlayFab's anonymous logins. Guests never call PlayFab, but the title ID is public and every account made that way counts towards the title's 1,000 players. **Live since 17 December 2026** with `--google-only`, which also stops email sign-up (a script can invent emails). Existing email accounts can still sign in. A new platform (Steam, Apple, Google Play) needs its login taken out of the script's list and its deny rule removed from the title.
- `playfab:test` lists every failure.

## Done and deployed 23 December 2026

- **Status Dice and Ward Dice** (`status-dice`, `ward-dice`): two new Jōmon commons in all three packs. Only title data (`cardPool`, `packs`) changes; battles are local.
- **Challenge tasks:** `addStats` counts `chTask-<challenge>-<task>` once each, only in a win, only once the challenge is beaten, one challenge a battle. Each task pays 3 Zeni once (`claimGift` with `ach:cht-<challenge>-<task>`). Title data doesn't list these missions: the CloudScript makes them from `battles.challenges` and `battles.taskReward` (`taskMissions`), so `achievements` stays at 5 KB however many sets open. Not worth guarding harder: the most a cheat gets is 3 Zeni a task. `importGuest` brings task stats over (once each), never their Zeni.

## Must be solved when we move players to PlayFab

Updated 17 December 2026. There's no hurry: guests' saves don't have to last until we start selling things.

1. ~~Lock the title~~: done, live.
2. ~~Deploy CloudScript and title data~~: done, live (revision 11). The new build reaches the live site once it's committed and pushed.
3. **Google add-on** on title `139BC9`: the client ID from `.env` and that client's secret, everything else blank. Not confirmed installed. `.env` hasn't been committed since 21 December 2026, so Netlify needs `VITE_GOOGLE_CLIENT_ID` in its own environment variables (and each PC in its own `.env`): without it the sign-in window has no Google button.
4. **Play it through signed in**, on localhost (see "Order of work").
5. **Mark the admin account:** read-only player data `admin` = `true`.
6. **Decide on other ways to sign up.** New accounts are Google only (`EMAIL_SIGN_UP` in `signin.ts` is off, and the title refuses email sign-up), and since 24 December 2026 only on localhost: on the websites a Google account with no PlayFab account is turned away (`GOOGLE_SIGN_UP` in `auth.ts`), so only accounts that exist (the admins) can sign in. Only the client holds that back; PlayFab can't refuse it without refusing every Google sign-in. Make it `true` when sign-up opens. Some players have no Google account. Email can come back with a bigger player limit, or with a "not a robot" check in front of it. Steam, Apple and Google Play each need their PlayFab add-on, a button, and their login unblocked, when we launch in those stores; no server of our own. CrazyGames stays guests only: Settings never offers sign-in there, not even by the seven taps.
7. **Show the Sign in button to everyone** (`signInOffered` in `src/engine/services/mode.ts`). It shows on localhost and for admins only. Until then every live player is a guest whose save lives only in their browser. Don't raise `saveVersion` before guests have had a chance to move: it wipes guest saves too.

## Where things stand

| | When the server was designed | Now |
| --- | --- | --- |
| Cards in `cards.json` | 281 | 1,051 (322 playable, 729 `adminOnly`) |
| Set 1 (Jōmon) | 226 cards, 104 a pack | 276 cards, 154 a pack |
| Other card sources | none | `adminCards.json`: 2,306 test cards and 32 admin packs, client only |
| Challenges | 5 | 525, each with a hidden mission and a stat |
| Missions (`achievements`) | a handful | 526 |
| Level rewards | a pack a level | a pack a level, plus a card at 92 levels |
| Title data | small | 26 KB; `packs` 11 KB, `cardPool` 7 KB, `achievements` 5 KB (open sets only) |

## 1. Fix first: broken or exploitable

### ~~`npm run playfab:test` fails~~ (fixed 16 December 2026)

Zeni became Toki Lanterns, so `set1-100` pays 48 lanterns, and the shared Koban tests use a Koban reward of their own. All tests run and pass.

- The lantern, Zeni and shop changes are live since 17 December 2026.

### ~~A level costs one call, and a level gives a pack~~ (limited 17 December 2026, see the top)

### ~~Size checks no longer mean anything~~ (done 17 December 2026)

The title's real limits are still unconfirmed (Game Manager → Settings → Limits), but the live title accepted every key on 17 December 2026. The tests allow 20 KB for a title data key and 12 KB for a player data value.

**To check: 20 saved decks** (the limit went from 10 to 20 on 27 December 2026). A signed-in player's decks are all one player data value (`decks`, written by `src/engine/services/decks.ts`). By estimate, 20 full decks are about 10 to 14 KB, and 19 KB at worst, so they can pass the 12 KB the tests allow. Confirm the title's real limit. If it's too small, split the decks over two keys, and delete both where `cloudscript.js` removes `decks`. Guests aren't affected: their decks are saved on the device.

## 2. Out of date: the data the server gets

- ~~Ten new Jōmon cards are not on the server~~: live since 17 December 2026. Set 1 is 276 cards there too, so a player who had 100% drops below it; rewards already claimed stay claimed.
- ~~`cardPool` carries all 1,051 cards~~: done, open sets only.
- **Later sets have no server side at all.** Yayoi to Muromachi each have 30 Clear cards in `cards.json` but no entry in `packs.json`, no milestones and no points currency (`points` lists only `set1`). Opening a set means all four, then a title-data redeploy.
- **Admin packs exist only on the client.** The 32 packs and 2,306 cards in `adminCards.json` are never sent to PlayFab, so a signed-in admin cannot open them on the server. Decide: keep them Dev mode only (and say so), or add an admin-only pack path to the CloudScript.
- ~~The random battle levels are not on the server~~: live since 17 December 2026.
- **31 challenges have a mission but no XP**: they're all of Jōmon's (`a1-…`). Check that it's meant.
- ~~`addStat` reads 100 KB of title data~~: done, about 8 KB and one call a battle.
- **`duplicateShells`** is still the title-data name for the duplicate payout (now the pack's points), and `shells` the field in a pack result. Harmless; rename only with a save or API change that is happening anyway.

## 3. Missing: things the client does that the server doesn't

| Client | Server today | Needed |
| --- | --- | --- |
| Decks: 20 cards, 1 to 3 elements, saved to player data `decks` by the client | Not checked: the client writes it directly | Fine while battles are local. Any server battle or ranking needs the deck checked against owned cards |
| Favourites and wishlist: saved to player data `favourites` and `wishlist` by the client | Not checked: only the player sees them. `wipeSave` deletes them | Nothing else |
| Battle results | Checked and limited counters (`addStats`) | The statistics plan (README) |
| Daily missions (guests and Dev mode only since 16 December 2026) | None, so signed-in players don't see them | See "Daily missions" below |
| Kitsune's Trick, the daily pick (guests and Dev mode only since 16 December 2026) | None, so signed-in players don't see its button | See "Kitsune's Trick" below |
| `upgradeCard`, `setFlag`, `earn` | Not offered (`PlayFabBackend` has none of them) | Not needed: no Yokai screen uses them |
| Japanese | Server error messages, `gifts.json` and News are English only | Return error codes and let the client translate; add `ja` text to gifts |
| Koban for real money | Not built | Economy v2 or receipt checks in CloudScript |

### Daily missions

Three missions a day (`dailyMissions` in `economy.json`), worked out in `src/engine/services/daily.ts` and `LocalBackend.ts`. `PlayFabBackend` sets `state.daily` to null, which hides them. To turn them on for signed-in players:

1. **Title data:** send `dailyMissions` from `scripts/playfab-build.mjs`, next to `achievements`.
2. **Player data:** a new read-only key `daily`, `{ day, counts, claimed }`. Add it to `PLAYER_KEYS`, to the loaded player and to the notes at the top of `cloudscript.js`. It stays small: it starts empty each day.
3. **Reset rule:** the day is the UTC date on the **server's** clock (`"2026-12-16"`, like `monthOf` for the shop). When the saved `day` is another day, start from `{ day, counts: {}, claimed: [] }`. Same as `dailyNow` in the client.
4. **Counting:** `openPacks` adds `count` to `counts.packsOpened`; `addStats` adds what it counted to `counts`, and must also accept stats that only a daily mission uses. Both handlers return `daily`.
5. **Claiming:** `claimGift` takes `day:<id>`: check the target and that it isn't in `daily.claimed`, pay it, and record it there, not in `giftsClaimed` (that would grow every day and block tomorrow's claim). Return `daily`.
6. **`getCollection`** returns `daily`, already reset if the day has changed.
7. **Client:** add `daily` to the results in `playfab/api.ts` and fill `state.daily` in `PlayFabBackend`. While the window is open the client starts the day over on the device's clock; refresh from the server then, and use the server's time for the countdown.
8. **Tests** in `scripts/playfab-test.mjs`: counts, claimed once, claimable again the next day, yesterday's progress gone, unknown ids refused.

The server takes the client's word for the two battle missions, but each pays once a day (1 Toki Lantern and 2 Zeni in all), so the loss is capped. Guests can still move their device clock to get more; that matters when deciding what guest progress to accept at sign-in. Needs CloudScript, title data and the new build together.

### Kitsune's Trick

Every 24 hours: a pack's 5 cards, and the player keeps one (`src/engine/services/pick.ts`, `dealPick` and `takePick` in `LocalBackend.ts`). `PlayFabBackend` has neither method and sets `state.pick` to null, which hides the button. To turn it on for signed-in players:

1. **Player data:** a new read-only key `pick`, `{ packId, cards, taken, nextAt }`. `nextAt` is on the server's clock: 24 hours after choosing.
2. **`dealPick` handler:** returns the cards already dealt while they're unchosen or the wait isn't over; otherwise picks a random pack from title data, rolls it with no guarantee, saves and returns it. No charge, no points, no change to the bad-luck counter.
3. **`takePick` handler:** refuses if nothing is dealt or `taken` is set. Rolls `taken` on the server and ignores anything the client says about which card was tapped. Adds the card and saves `taken` and `nextAt` in the same write, and returns the pick and `isNew`.
4. **`getCollection`** returns `pick`, empty once the wait is over, and the seconds to go (like the free packs), so a wrong device clock doesn't matter.
5. **Client:** both calls in `playfab/api.ts`, `dealPick` and `takePick` in `PlayFabBackend`, and fill `state.pick`.
6. **Tests:** the same cards on a second deal, one card per wait, a new deal after it, treats shorten it and can't be wasted.

7. **Kitsune Treats:** `useItem` must handle `pickHours` (send it in `items` and `everyHours` from `scripts/playfab-build.mjs`): no more than the wait needs. `takePick` counts `picksMade` for the daily mission. Until then the shop hides the `treat-1` offer from signed-in players; the live server would sell it (title data was deployed on 17 December 2026), but nothing can use it.

Needs the CloudScript, title data and the new build.

## 4. Saves when this ships

- Changing card ids, removing cards or changing what a pack holds leaves old saves with cards that no longer exist and with collection rewards already claimed against the old set size (25% of 226 is 57 cards; of 276 it is 69).
- The mechanism is there: raise `saveVersion` in `src/games/yokai/meta.json` and `SAVE_VERSION` in the CloudScript together, and every older save is wiped on the player's next call (the test checks the two match). It's 2 now.
- No wipe was needed on 17 December 2026: old wallets are converted when they load, and guests move over.
- **Shared Koban:** the live title has a saved Yokai Idle key (`sharedKoban` in title internal data), not tested. Few players are expected to play both games. To turn it off and save a call each load, delete `sharedKoban` in Game Manager.
- **Yokai Idle's secrets:** its `.env` is committed to its repo. If that repo is or was public, replace its keys, including the Google client secret used in both PlayFab add-ons.
- `devToolsEnabled` is still on. It only works for admins now; turn it off before launch (`npm run playfab:deploy -- --dev-tools=off`).

## 5. Docs that are out of date

`docs/yokai/current code/yokai-battles.md` should say what a battle reports to the server once that's decided. The `README.md` needs these:

| Where | Says | Now |
| --- | --- | --- |
| Data → Card data | 281 cards (107 yokai, 108 Clear, …), 226 in Set 1 | 1,051 cards: 107 yokai, 878 Clear, 32 Items, 9 Supplies, 16 Gear, 9 Realms; 276 in Set 1 |
| Data → Pack | "Each pack holds 104 cards" | 154 |
| Data → Collection rewards, and Currencies | `set1-100` pays 500 Koban | Done: 48 Toki Lanterns |
| Battles | "Challenges: five set NPC decks" | 525 challenges across all the sets |
| Missions | Yokai counts `battlesPlayed`, `battlesWon`, `tutorialDone` | Also `battlesDrawn`, `challengesReplayed` and 525 `challenge-<id>`, `randomWins-<level>` and `randomPoints-<level>` (four levels) |
| Gifts and News → Player levels | "Level 2 costs 20 XP … each level after 10" | Still true; the server limits how many wins count |
| Backend table → Title data | Lists the keys | `items` is missing |
| Backend → what `playfab:test` covers | The original list | Add lanterns, items in rewards, shared Koban, gifts, missions, levels, gift packs |
| Testing against PlayFab | "0 Zeni, 0 Koban", seven steps | No step for battles, challenges, missions, levels, gifts or lanterns |
| Player data table | Complete after the statistics entry | Add player data `decks`, `profile` (the profile picture), `favourites` and `wishlist`, all written by the client, and `inbox` |
| PlayFab and monetisation, first line | "not yet tested end to end against the real title" | Still to do, and now covers far more |

`CLAUDE.md` is right about PlayFab.

## Order of work

1. Install the Google add-on on the PlayFab website.
2. Restart `npm start`, sign in from Settings on localhost, open a pack, finish a battle, reload. Then mark the admin account.
3. Commit and push, so the live site gets the new build.
4. Daily missions, Kitsune's Trick (section 3) and the statistics plan (README).
5. Fix the rest of the README (section 5).
6. Before selling anything: other ways to sign up, then show Sign in to everyone.
