# The second set: Yayoi

Players can only open Jōmon packs. Yayoi is next, and shows blacked out in Change pack.

**Made:** its name, colours, festival icon and points name (Yayoi Rice) in `ages.json`, and 30 element Clear cards, hidden from players.

**Missing:**

1. **Yokai.** None chosen. Clear cards only go on top of a yokai, so the 30 can't carry a set alone.
2. **Their art** (see `art.md`).
3. Clear cards made for those yokai, plus any Items and Supplies. The admin cards for Yayoi show what that set has.
4. **A pack:** an entry in `packs.json` with cover, odds and prices.
5. Collection rewards and the points currency in `economy.json`.
6. Removing `adminOnly` from its cards, then a PlayFab title-data redeploy (`docs/yokai/playfab-todo.md`, section 2).

Its challenges are already built, using Jōmon cards and stand-ins as needed.

**Decided (16 December 2026):** trial the game with Jōmon only, to see if people like it, before making art for any later set. If the audience turns out small, the later sets use AI art.

**To decide after the trial:**

- What counts as a small audience, and how to measure it. Guests play without an account, so PlayFab doesn't count them. The itch.io page's own statistics should give views and browser plays, but not who comes back or finishes a battle.
- If it's AI art: the game is labelled AI-free on the web, and AI art is only allowed on the `AI` branch. Either the label changes, or the AI sets ship as a separate version.
- Which yokai, how many cards, and one pack or several. A smaller set with one pack would be quicker.
