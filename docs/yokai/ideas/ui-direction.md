# UI direction: a look of its own

Team feedback, December 2026: the UI's positions and colours were placeholders taken from the genre while we tried things out. Time to give Yokai Cards a look of its own. **Only the look changes**: cards, rules and numbers stay as they are, and nothing moves on screen for now.

## The feedback

- **Kazuya**: a more colourful, playful, Japanese-style UI (his mock-up: a framed pack showcase, chunky rounded buttons, a shrine-maiden guide in a speech bubble). A guide character could explain the cards. Red reads as danger, so main actions could be softer colours like green. A style reference, not a layout to copy.
- **Kevin**: look at other mobile card games for reference (Yu-Gi-Oh! Master Duel, MTG Arena, Shadowverse: Worlds Beyond), and add flair on top of the current base.

## Decision: split by screen

- **Menus** (Home, packs, gallery, shop, inventory, battle menu): Kazuya's style. Bright and playful, chunky pill buttons with a rim and a pressed-down edge, **green for the main action**, warm cream and gold panels in day mode.
- **The battle mat**: Kevin's references. Darker and framed in both themes: gold-edged lacquer frames round the mats, the versus bar and the menu button. **Jade for you, crimson for the opponent**.
- **Red** is kept for warnings, badges and the opponent.

## Done (21 December 2026; mostly `src/games/yokai/theme.css`)

- Green main actions: `.btn.primary`, `.btn.buy`, Home's round Shop / Missions / Kitsune's Trick buttons, the battle's End turn / Ready button (lacquer when it's not your move), the open bottom-nav tab, and the big Tutorial card on the battle menu.
- Chunky buttons, pills and panels: 2px rims, a darker edge underneath, and a press-down on tap. On the green buttons the rim is the edge's dark green, so the edge sits flush, and it stays on hover.
- Day palette moved from cool blue-grey and cyan to warm cream, brown text and gold.
- Battle: dark mat wash in day mode too, gold mat frames, a gold-rimmed versus bar.
- Green also for Settings' switches and sliders, the level ring, the battle's OK / Open pack, Auto and challenge numbers.
- "…: cleared!" on the results panel uses the readable highlight colour; the point balls' numbers are centred.
- Attack buttons show the damage the attack would really do now (boosts, weakness, armor; `Battle.previewDamage`): orange with ▲ when more than printed, blue with ▼ when less.
- Pack wrappers: the title band is the pack's own colour instead of near-black, and the edge shading is lighter.
- Every dialog's close button is Yokai Idle's lantern (`GameDef.theme.closeButton`), as on the battle menu.
- Music keeps playing on a computer when you switch to another window; on a phone or tablet it still pauses in the background.

## Later (not started)

- **A guide character**: Kappa already voices the tutorial. Kappa could sit on Home with a speech bubble about the selected pack, and explain a card when you inspect it. **No new voice lines until the UI is final** (see `tutorial-voices.md`).
- A framed pack showcase on Home (rope, bell, lanterns), like Kazuya's mock-up, once there's art for it.
- Icons above every label on the round buttons; matching frames for the gallery and the deck builder.
- The battle menu's ☰ settings: add the game language and the voice language.
