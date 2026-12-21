# What players expect from a game like this

Written 16 December 2026 from articles, reviews and itch.io comments, compared with our code. Pack-opening expectations are in the README ("Player expectations: status").

| Players want | Us today | To do |
| --- | --- | --- |
| **Progress that doesn't vanish.** The main complaint in the itch.io comments we found, worst on phones | Saved in the browser only. If the browser refuses to save, the game says nothing | Save export and import (a code or a file). A warning when saving fails. Ask the browser to keep the data (`navigator.storage.persist()`) |
| **Skipping animations.** The most common complaint about card games on phones: chance animations and pack opening | Packs: done (tap to hurry, Skip). Battles: no speed setting | Battle speed in the ☰ menu: normal or fast, for dice, attacks and the NPC's turn |
| **Knowing what's left in your deck** | Discard piles open; the deck shows only a count | Tap your deck to list the cards left, never in order |
| **Looking back at battles** | A log during the battle; totals on the player page | A short list of past battles: deck, opponent, result. Win rate per deck |
| **A deck builder that shows the cards** | Done: cards are shown, not just names, with search and filters | – |
| **Dark mode** | Done: Day and Night | – |
| **Colour is never the only clue** | Done: element icons, stars for rarity | – |
| **Readable text** | No text size setting; the card can be opened large | A larger text setting, or plain text beside the big card |
| **Less movement**, for people who get motion sick | Follows the device's setting in packs, gallery and battle effects | Check the rest of the battle; add a switch in Settings |
| **Screen reader support** | Little; the cards are drawn on a canvas | Large job. Start with card text as real text in the card viewer |
| **No pressure to pay, and clear odds** | Done: odds shown, nothing sold for real money | Keep it. Say "no real-money purchases" on the itch.io page while that's true |

## Suggested order for the Jōmon trial

1. Save export and import, with the warning. A lost save loses the player, and spoils what the trial can tell us.
2. Battle speed.
3. Cards left in your deck.
4. ~~A way to send feedback~~ (done, below).

## Feedback from inside the game

**Built 16 December 2026:** a Google Form shared by Yokai Idle and Yokai Cards, opened from Settings and the battle result. The link is `FEEDBACK` in `src/games/yokai/links.ts`, and picks "Yokai Cards" in the form's "Game details" list.

- Players need no account, as long as the form doesn't ask them to sign in or collect email addresses.
- Answers can go into a Google Sheet, and Google can email when one arrives.
- The game fills in the form's "Version" question: version and commit, website, device, screen size, language and, after a battle, its seed (`src/engine/services/feedback.ts`). The player sees it before sending.
- Short: bug, idea or other; the message; an email only if they want a reply. The form is in English only; add Japanese to its questions.
- It opens in a new tab, so it works the same on Netlify and itch.io, and Yokai Idle can use it too (`entry.973857903=Yokai+Idle`).

**Not Netlify Forms.** Our Netlify account is on the legacy Free plan: 100 messages a month per site, and reaching the limit pauses **every site on the account** until it's upgraded to a paid plan. A spammer could do that on purpose. Switching to the newer Free plan makes forms unlimited, but it can't be undone and its 300 credits a month cover far less: 15 for each production deploy and 20 for each GB, against 100 GB a month now.

**Not PlayFab again.** Yokai Idle sent feedback from the game to PlayFab to Google Apps Script to a Google Sheet (`../idle/docs/playfab-feedback.md`), and its button was removed because of errors. It also needs a signed-in player, and here nearly everyone is a guest.

## Netlify's limits during the trial

The same rule covers traffic: past 100 GB in a month, every site on the account is paused. Netlify emails at 50%, 75%, 90% and 100%. At 300 build minutes new builds stop, but the sites stay up.

## Sources

- Netlify: [free tier limits](https://docs.netlify.com/manage/billing/billing-for-legacy-plans/billing-faq-for-legacy-plans/#free-tier-limits), [legacy plans](https://docs.netlify.com/manage/billing/billing-for-legacy-plans/legacy-pricing-plans/), [credit-based plans](https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/credit-based-pricing-plans/)
- [Out of Games: Mythgard's quality of life features](https://outof.games/news/1906-mythgard-is-ahead-of-the-curve-with-these-quality-of-life-features/) (deck tracker, match history)
- [AFB: Dawncaster review](https://afb.org/aw/spring2026/dawncaster-review) (a card game that works with a screen reader)
- [Unity: accessibility basics](https://unity.com/blog/video-game-accessibility-basics)
- itch.io comments on lost saves: [1](https://itch.io/post/16345954), [2](https://itch.io/post/15595541), [3](https://itch.io/post/14594397)
