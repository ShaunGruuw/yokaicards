import { game } from '@game';
import { assetUrl, loadImage } from '../cards/faceRenderer';
import { pointsKey } from '../data/economy';
import { drawPackFront } from '../pack/packArt';
import { pointsIcon, pointsText } from '../ui/wallet';
import { choosablePacks, PACKS } from '../data/catalog';
import type { AppContext } from '../context';
import { sfx } from '../audio/sfx';
import { navigate, type Screen } from '../router';
import { backButton, muteButton, themeToggle } from '../ui/widgets';
import { html, lang, t } from '../text';
import type { ComingPack } from '../data/game';
import { packOwned, setProgress } from '../services/Backend';

/** Sets in the order their first pack is listed. */
const setOrder = (setId: string) => PACKS.findIndex((p) => p.setId === setId);

/** Small pictures of each pack's front, made once from the wrapper art. */
const thumbs = new Map<string, string>();

export function shrink(src: HTMLCanvasElement): string {
  const c = document.createElement('canvas');
  c.width = 240;
  c.height = Math.round((240 * src.height) / src.width);
  c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL('image/webp', 0.85);
}

/** The front of a pack that isn't out yet. */
async function soonThumb(def: ComingPack): Promise<string> {
  let url = thumbs.get(def.id);
  if (!url) {
    const picture = await loadImage(assetUrl(def.picture)).catch(() => null);
    thumbs.set(def.id, (url = shrink(drawPackFront([null, picture, null], def.art, 0))));
  }
  return url;
}

/** How many of a set's points the player has: the coin and the number. */
function pointsPill(icon: HTMLElement, n: number, label: string): HTMLElement {
  const el = document.createElement('span');
  el.className = 'pill wallet-pill';
  el.title = label;
  const amount = document.createElement('strong');
  amount.textContent = n.toLocaleString(lang());
  el.append(icon, amount);
  return el;
}

/**
 * All packs in a grid (#/pack-list): tap one to show it on the pack screen. With ?gift=1 the player
 * has a gift pack of their choice to open now: no way back, and tapping a pack opens it.
 */
export class PackListScreen implements Screen {
  private el: HTMLElement | null = null;

  constructor(private ctx: AppContext) {}

  mount(params: URLSearchParams) {
    const current = params.get('pack');
    const gift = params.get('gift') === '1';
    const el = document.createElement('div');
    el.className = 'screen pack-list';
    el.innerHTML = `
      <header class="topbar"><span class="topbar-spacer"></span></header>
      <h2 class="screen-title pack-list-title" hidden>${html('hub.pickPack')}</h2>
      <div class="pack-grid"></div>
    `;
    const topbar = el.querySelector('.topbar')!;
    if (gift) el.querySelector<HTMLElement>('.pack-list-title')!.hidden = false;
    else topbar.prepend(backButton(t('common.back'), () => navigate(current ? `/packs?pack=${current}` : '/')));
    topbar.append(themeToggle(), muteButton());

    // Grouped by set: its name and how much of it the player has, then its packs.
    const grid = el.querySelector('.pack-grid')!;
    const { state } = this.ctx.backend;
    for (const def of choosablePacks().sort((a, b) => setOrder(a.setId) - setOrder(b.setId))) {
      if (!grid.querySelector(`[data-set="${def.setId}"]`)) {
        const head = document.createElement('h3');
        head.className = 'pack-set';
        head.dataset.set = def.setId;
        const count = document.createElement('span');
        count.className = 'pill';
        const p = setProgress(state, def.setId);
        count.textContent = t('hub.owned', { have: p.have, total: p.total });
        const points = state.tokens[pointsKey(def)] ?? 0;
        head.append(game.setNames[def.setId] ?? def.setId, count, pointsPill(pointsIcon(def, 'small'), points, pointsText(def, points)));
        grid.append(head);
      }
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `pack-tile${def.id === current ? ' current' : ''}`;
      const img = document.createElement('img');
      img.alt = '';
      img.src = this.thumb(def.id);
      const name = document.createElement('span');
      name.textContent = def.name;
      // How much of it the player already has: before picking, not after.
      const owned = document.createElement('small');
      owned.className = 'pack-tile-owned';
      const { have, total } = packOwned(def, state.owned);
      owned.textContent = t('hub.owned', { have, total });
      b.append(img, name, owned);
      b.addEventListener('click', () => {
        sfx.unlock();
        navigate(gift ? `/open?count=1&pack=${def.id}&pay=gift` : `/packs?pack=${def.id}`);
      });
      grid.append(b);
    }
    // Sets that aren't out yet: their name and points (always 0), and their pack, dimmed.
    const availableSets = new Set(PACKS.map((pack) => pack.setId));
    for (const def of game.comingPacks ?? []) {
      if (availableSets.has(def.id)) continue;
      const cell = document.createElement('div');
      cell.className = 'pack-soon';
      const head = document.createElement('h3');
      head.className = 'pack-set';
      head.append(def.name);
      if (def.points) {
        const icon = document.createElement('img');
        icon.className = 'coin points-coin small';
        icon.src = assetUrl(def.points.icon);
        icon.alt = '';
        head.append(pointsPill(icon, 0, `0 ${def.points.name}`));
      }
      const tile = document.createElement('div');
      tile.className = 'pack-tile locked';
      const img = document.createElement('img');
      img.alt = '';
      void soonThumb(def).then((url) => (img.src = url));
      const note = document.createElement('small');
      note.className = 'pack-tile-owned';
      note.textContent = t('packs.notAvailable');
      tile.append(img, note);
      cell.append(head, tile);
      grid.append(cell);
    }
    this.ctx.root.append(el);
    this.el = el;
    grid.querySelector<HTMLButtonElement>('.current, .pack-tile')?.focus({ preventScroll: true });
  }

  private thumb(id: string): string {
    let url = thumbs.get(id);
    if (!url) thumbs.set(id, (url = shrink(this.ctx.packAssetsFor(id).frontCanvas)));
    return url;
  }

  unmount() {
    this.el?.remove();
    this.el = null;
  }
}
