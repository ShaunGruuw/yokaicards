# Smaller features for players

None of these is built unless it says so.

## A better battle log

A log **exists**: the ☰ menu in a battle lists the last 80 lines. Ideas: a button of its own on the mat, tapping a card's name to see the card, and reading it after the battle ends.

## Sharing a great pull

**Built** (`src/engine/ui/shareCard.ts`). A Share button on the reveal and in the card viewer that makes a picture of the card and opens the phone's share sheet, or saves the picture where there isn't one.

## Favourites and a wishlist

**Built** (`src/engine/services/marks.ts`, `src/engine/ui/markButton.ts`).

- **Favourites:** a heart in the card viewer, for cards you own. It shows on the card in the gallery, which has a Favourites filter.
- **Wishlist:** a bookmark on cards you're missing. Tap a silhouette in the gallery (it has a Wishlist filter), or open the card in the Point Exchange. The mark shows in the Point Exchange, and on the reveal and recap when a pack drops the card.

Saved where the decks are: on the device for guests and Dev mode, in PlayFab player data (`favourites`, `wishlist`) when signed in.
