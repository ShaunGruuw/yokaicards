# Finished art

What still uses stand-in art in Yokai Cards, as of 16 December 2026.

| What | Now | Needed |
| --- | --- | --- |
| Yokai | 45 of 107 show a finished drawing; 5 of those share it with their Great or ordinary version | 60 drawings (list below) |
| Clear cards for named yokai | 108 in Jōmon, showing their element's icon | Decide: keep the icon, or draw them |
| Element Clear cards | 50 in Jōmon, showing their element's icon | Nothing: the icon is their final art |
| Pack wrappers | Drawn in code, each pack in its own colours | A design per age, built around its festival float (README, "Sets and packs") |
| Battle mats | Shared look | Mats of their own |
| Big pulls | A foil pattern and a reveal per rarity, made in code | Foil masks per card, so the shine leaves the character alone |

Objects can be made in code instead of drawn: this is the normal way for them. Add the 3D shapes to `src/games/yokai/cardObjects.ts` and set the card's `art` to `code:<name>`; the game draws it when it's needed, with no picture file. These are fine on `dev` and `main`. Yokai and people still need an artist.

## The 60 silhouettes

Shadow Kitsune's is on three cards, so 62 cards show a silhouette.

Each is a drawing we already have, painted black for Shadow or white for Spirit by the game (`"look"` in `cards.json`; no separate pictures). Replace one by pointing its `art` at its own drawing and removing `look`. Originals go in `art/yokai/characters/`, the `.webp` the game loads in `public/yokai/assets/characters/`.

| Element | Shadow | Spirit |
| --- | --- | --- |
| Wood | Jubokko, Tanuki, Kamaitachi, Tofu Kozo | Tofu Kozo, Tanuki, Jorogumo, Jubokko |
| Wind | Ryu | – |
| Toxic | Jorogumo, Akaname, Tesso | Akaname |
| Fire | Oni Festival Spirit, Gashadokuro | – |
| Water | Kappa, Umibōzu, Ame onna, Oogoi, Oonamazu | Umibōzu, Oonamazu, Oogoi, Ryu, Ame onna, Kappa, Yuki Onna |
| Ice | Makuragaeshi | Ubume |
| Lightning | Raiko Oni | Tengu, Raijin, Raiko Oni, Hakutaku |
| Light | Karasu Tengu, Zashiki Warashi, Bakeneko, Ittan Momen, Hakutaku, Kitsune, Gozu, Bakecyochin | Karasu Tengu, Tesso, Makuragaeshi |
| Shadow | Noppera Bo, Rokurokubi, Futakuchi onna, Ubume, Yosuzume, Uwan | – |
| Earth | Oni, Oni Miner, Dorotabo, Nurikabe | Dorotabo, Ittan Momen, Oni Miner, Kamaitachi, Nurikabe |
