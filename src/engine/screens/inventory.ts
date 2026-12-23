import { assetUrl } from '../cards/faceRenderer';
import type { AppContext } from '../context';
import { FREE_PACKS, getCurrency, isCosmetic, ITEMS, PAY_ORDER, type ItemDef } from '../data/economy';
import { navigate, type Screen } from '../router';
import { formatCountdown } from '../services/Backend';
import { skipFreePackTime, timerOf, usefulItems, type FreePackState } from '../services/freePacks';
import { lang, t } from '../text';
import { currencyIcon } from '../ui/wallet';
import { backButton, muteButton, themeToggle } from '../ui/widgets';

const HOUR_MS = 60 * 60 * 1000;

/**
 * The player's inventory (#/inventory, ?from=<route> for the back button): their currencies, and the
 * items they hold (economy "items", not cards). An item that shortens the free-pack timer (Toki
 * Lantern) can be used here, several at once, with a preview of the timer after.
 */
export class InventoryScreen implements Screen {
  private el: HTMLElement | null = null;
  private cleanups: (() => void)[] = [];

  constructor(private ctx: AppContext) {}

  mount(params: URLSearchParams) {
    const { backend } = this.ctx;
    const from = params.get('from');
    const back = from && from.startsWith('/') && from !== '/inventory' ? from : '/';
    const el = document.createElement('div');
    el.className = 'screen inventory-screen';
    el.innerHTML = `
      <header class="topbar"><span class="topbar-spacer"></span></header>
      <h2 class="screen-title"></h2>
      <section class="player-panel">
        <h3 class="inv-currencies-title"></h3>
        <ul class="inv-list inv-currencies"></ul>
      </section>
      <section class="player-panel">
        <h3 class="inv-items-title"></h3>
        <ul class="inv-list inv-items"></ul>
        <p class="inv-empty"></p>
      </section>
    `;
    const topbar = el.querySelector('.topbar')!;
    topbar.prepend(backButton(t('nav.home'), () => navigate(back)));
    topbar.append(themeToggle(), muteButton());
    el.querySelector('.screen-title')!.textContent = t('inventory.title');
    el.querySelector('.inv-currencies-title')!.textContent = t('inventory.currencies');
    el.querySelector('.inv-items-title')!.textContent = t('inventory.items');
    el.querySelector('.inv-empty')!.textContent = t('inventory.empty');

    const num = (n: number) => n.toLocaleString(lang());
    const setText = (node: Element, text: string) => {
      if (node.textContent !== text) node.textContent = text;
    };

    // Currencies, in the wallet's order.
    const currencyAmounts = PAY_ORDER.map((code) => {
      const li = document.createElement('li');
      li.className = 'inv-row';
      const name = document.createElement('span');
      name.className = 'inv-name';
      name.textContent = getCurrency(code).name;
      const amount = document.createElement('strong');
      amount.className = 'inv-count';
      li.append(currencyIcon(code, 'coin inv-icon'), name, amount);
      el.querySelector('.inv-currencies')!.append(li);
      return { code, amount };
    });

    // Items: one row each, hidden while the player has none.
    // Not sleeves and dice looks: they're picked in the deck builder.
    const rows = ITEMS.filter((i) => !isCosmetic(i)).map((item) => itemRow(item));
    el.querySelector('.inv-items')!.append(...rows.map((r) => r.li));

    function itemRow(item: ItemDef) {
      const li = document.createElement('li');
      li.className = 'inv-row inv-item';
      const icon = document.createElement('img');
      icon.className = 'inv-icon';
      icon.src = assetUrl(item.icon);
      icon.alt = '';
      const text = document.createElement('div');
      text.className = 'inv-text';
      const name = document.createElement('span');
      name.className = 'inv-name';
      name.textContent = item.name;
      const desc = document.createElement('p');
      desc.className = 'inv-desc';
      desc.textContent = item.description;
      text.append(name, desc);
      const count = document.createElement('strong');
      count.className = 'inv-count';
      li.append(icon, text, count);

      // Using it: only items that do something to the free-pack timer, for now.
      const use = document.createElement('div');
      use.className = 'inv-use';
      const timer = document.createElement('p');
      timer.className = 'inv-timer';
      const stepper = document.createElement('div');
      stepper.className = 'inv-stepper';
      const less = stepButton('−', t('inventory.less'));
      const n = document.createElement('strong');
      n.className = 'inv-n';
      const more = stepButton('+', t('inventory.more'));
      const go = document.createElement('button');
      go.type = 'button';
      go.className = 'btn primary inv-go';
      go.textContent = t('inventory.use');
      stepper.append(less, n, more, go);
      const after = document.createElement('p');
      after.className = 'inv-after';
      const result = document.createElement('p');
      result.className = 'inv-result';
      use.append(timer, stepper, after, result);
      if (item.freePackHours) li.append(use);

      let chosen = 1;
      let busy = false;
      less.addEventListener('click', () => {
        chosen -= 1;
        render();
      });
      more.addEventListener('click', () => {
        chosen += 1;
        render();
      });
      go.addEventListener('click', async () => {
        busy = true;
        render();
        const used = Math.min(chosen, maxUse(item));
        try {
          await backend.useItem(item.id, used);
          result.textContent = t('inventory.used', { n: num(used), item: item.name });
          chosen = 1;
        } catch (e) {
          result.textContent = e instanceof Error ? e.message : String(e);
        }
        busy = false;
        render();
      });

      /** Updates the row from the backend (every second, for the countdown). */
      function update() {
        const have = backend.state.items[item.id] ?? 0;
        li.hidden = have < 1;
        setText(count, `×${num(have)}`);
        if (!item.freePackHours) return;
        const fp = freeState();
        const max = maxUse(item);
        chosen = Math.max(1, Math.min(chosen, max));
        const ready = backend.status === 'ready';
        setText(timer, backend.unlimitedPacks ? t('inventory.devMode') : !ready ? '…' : fp.freeAt === undefined ? t('inventory.full') : t('inventory.next', { time: formatCountdown(nextIn(fp)) }));
        stepper.hidden = max < 1;
        after.hidden = max < 1;
        setText(n, num(chosen));
        less.disabled = busy || chosen <= 1;
        more.disabled = busy || chosen >= max;
        go.disabled = busy || max < 1;
        if (max >= 1) {
          const now = Date.now();
          const res = skipFreePackTime(fp, chosen * item.freePackHours * HOUR_MS, now);
          setText(
            after,
            res.freeAt === undefined ? t('inventory.afterFull') : res.free > fp.free ? t('inventory.afterReady') : t('inventory.after', { time: formatCountdown(nextIn(res)) }),
          );
        }
      }
      return { li, update };
    }

    /** The free-pack timer as freePacks.ts keeps it (when the countdown started), from the backend's state. */
    function freeState(): FreePackState {
      return timerOf(backend.state);
    }

    /** How long until the next free pack (0 while full). */
    function nextIn(fp: FreePackState): number {
      return fp.freeAt === undefined ? 0 : fp.freeAt + FREE_PACKS.everyHours * HOUR_MS - Date.now();
    }

    /** How many of an item can be used right now: what's held, and no more than it takes to fill up. */
    function maxUse(item: ItemDef): number {
      if (backend.unlimitedPacks || backend.status !== 'ready' || !item.freePackHours) return 0;
      return Math.min(backend.state.items[item.id] ?? 0, usefulItems(freeState(), item.freePackHours, Date.now()));
    }

    const render = () => {
      const known = backend.status === 'ready';
      for (const { code, amount } of currencyAmounts) setText(amount, known ? num(backend.state.balances[code] ?? 0) : '…');
      for (const r of rows) r.update();
      (el.querySelector('.inv-empty') as HTMLElement).hidden = !known || ITEMS.some((i) => !isCosmetic(i) && (backend.state.items[i.id] ?? 0) > 0);
    };

    this.ctx.root.append(el);
    this.el = el;
    this.cleanups.push(backend.onChange(render));
    const tick = window.setInterval(render, 1000);
    this.cleanups.push(() => window.clearInterval(tick));
    render();
  }

  unmount() {
    for (const c of this.cleanups) c();
    this.cleanups = [];
    this.el?.remove();
    this.el = null;
  }
}

function stepButton(text: string, label: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'btn inv-step';
  b.textContent = text;
  b.setAttribute('aria-label', label);
  return b;
}
