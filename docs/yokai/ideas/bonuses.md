# Daily missions and login bonus

Decided 16 December 2026: daily missions yes, login bonus no.

## Daily missions: built

- Open a pack (1 Toki Lantern), play a battle (1 Toki Lantern), win a battle (2 Zeni). They are at the top of the Missions window and start over at midnight UTC for everyone.
- The list is `dailyMissions` in `src/games/yokai/economy.json`. How it works: README, "Missions".
- Guests and Dev mode have them. Signed-in players don't until the server side is built: `docs/yokai/playfab-todo.md`, section 3, "Daily missions".

## Login bonus: not doing

The free-pack countdown already gives a daily reason to open the game.
