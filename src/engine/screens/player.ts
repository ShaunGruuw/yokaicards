import { game } from '@game';
import type { AppContext } from '../context';
import { packableCards, PACKS } from '../data/catalog';
import { levelReward, playerLevel } from '../data/economy';
import { navigate, type Screen } from '../router';
import { giftRewardText, giftsToClaim } from '../services/gifts';
import { html, lang, t } from '../text';
import { openGifts } from '../ui/giftsModal';
import { ICONS } from '../ui/icons';
import { levelRing } from '../ui/levelRing';
import { openPortraits } from '../ui/portraitModal';
import { EMBLEMS, emblemProgress } from '../services/emblems';
import { assetUrl } from '../cards/faceRenderer';
import { backButton, muteButton, themeToggle } from '../ui/widgets';

/** The player page (#/player): their picture, level and XP, battle record and collection. */
export class PlayerScreen implements Screen {
  private el: HTMLElement | null = null;
  private cleanups: (() => void)[] = [];

  constructor(private ctx: AppContext) {}

  mount() {
    const { backend, profile } = this.ctx;
    const el = document.createElement('div');
    el.className = 'screen player-screen';
    el.innerHTML = `
      <header class="topbar"><span class="topbar-spacer"></span></header>
      <div class="player-top">
        <h2 class="screen-title player-level"></h2>
        <p class="player-name"></p>
        <div class="player-xp"><span class="mission-bar"></span></div>
        <p class="player-next"></p>
        <button type="button" class="btn primary player-gift" hidden>${html('player.giftWaiting')}</button>
      </div>
      <section class="player-panel">
        <h3>${html('player.record')}</h3>
        <dl class="player-stats"></dl>
      </section>
      <section class="player-panel player-emblems" ${EMBLEMS.length ? '' : 'hidden'}>
        <h3>${html('player.emblems')} <small class="player-emblems-n"></small></h3>
        <ul class="emblem-grid"></ul>
        <p class="emblem-about" aria-live="polite"></p>
      </section>
    `;
    const topbar = el.querySelector('.topbar')!;
    topbar.prepend(backButton(t('nav.home'), () => navigate('/')));
    topbar.append(themeToggle(), muteButton());
    const ring = levelRing(profile);
    // Games with portraits: tap the picture to change it, once the cards are loaded.
    const picture = document.createElement('button');
    if (game.portraits) {
      picture.type = 'button';
      picture.className = 'player-picture';
      picture.setAttribute('aria-label', t('player.changePicture'));
      picture.innerHTML = `<span class="player-edit">${ICONS.edit}</span>`;
      picture.prepend(ring.el);
      picture.addEventListener('click', () => openPortraits(profile));
    }
    el.querySelector('.player-top')!.prepend(game.portraits ? picture : ring.el);
    el.querySelector('.player-name')!.textContent = backend.account?.name ?? t('player.guest');
    const gift = el.querySelector<HTMLButtonElement>('.player-gift')!;
    gift.addEventListener('click', () => openGifts(backend));

    const total = new Set([...new Set(PACKS.map((p) => p.setId))].flatMap((s) => packableCards(s).map((c) => c.id)));
    const render = () => {
      const ready = backend.status === 'ready';
      const { state } = backend;
      const l = ready ? playerLevel(state.stats) : null;
      ring.set(l);
      picture.disabled = !ready;
      el.querySelector('.player-level')!.textContent = t('player.lv', { n: l ? l.level : '…' });
      el.querySelector('.player-next')!.textContent = l ? t('player.next', { n: l.level + 1, reward: giftRewardText(levelReward(l.level + 1)) }) : '';
      const bar = el.querySelector<HTMLElement>('.mission-bar')!;
      bar.style.setProperty('--p', String(l ? l.into / l.need : 0));
      bar.dataset.n = l ? t('player.xp', { have: l.into, need: l.need, n: l.level + 1 }) : '…';
      gift.hidden = !ready || !giftsToClaim(state).some((g) => g.kind === 'lvl');
      const n = (stat: string) => state.stats[stat] ?? 0;
      const won = n('battlesWon');
      const drawn = n('battlesDrawn');
      const played = Math.max(n('battlesPlayed'), won + drawn);
      const have = [...total].filter((id) => (state.owned[id] ?? 0) > 0).length;
      const num = (x: number) => x.toLocaleString(lang());
      const rows: [string, string][] = [
        [t('player.battles'), num(played)],
        [t('player.wins'), num(won)],
        [t('player.losses'), num(played - won - drawn)],
        [t('player.draws'), num(drawn)],
        [t('player.cards'), `${num(have)} / ${num(total.size)}`],
        [t('player.packs'), num(state.packsOpened)],
      ];
      el.querySelector('.player-stats')!.replaceChildren(
        ...rows.map(([label, value]) => {
          const row = document.createElement('div');
          const dt = document.createElement('dt');
          dt.textContent = label;
          const dd = document.createElement('dd');
          dd.textContent = ready ? value : '…';
          row.append(dt, dd);
          return row;
        }),
      );
    };
    // Emblems: earned ones in colour, the rest dim with their progress; tap one to read how it's earned.
    const about = el.querySelector<HTMLElement>('.emblem-about')!;
    const grid = el.querySelector('.emblem-grid')!;
    const emblemButtons = EMBLEMS.map((def) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `emblem${def.tier ? ` tier-${def.tier}` : ''}`;
      const img = document.createElement('img');
      img.src = assetUrl(def.icon);
      img.alt = '';
      const bar = document.createElement('span');
      bar.className = 'emblem-bar';
      b.append(img, bar);
      b.addEventListener('click', () => {
        const p = emblemProgress(def, backend.state);
        const got = p.have >= p.need;
        about.textContent = `${def.title}: ${def.description}${got ? '' : ` (${t('player.emblemLocked')}${p.need > 1 ? ` · ${p.have} / ${p.need}` : ''})`}`;
        for (const x of grid.children) x.classList.toggle('picked', x === b);
      });
      grid.append(b);
      return { def, b, bar };
    });
    const renderEmblems = () => {
      if (backend.status !== 'ready') return;
      let have = 0;
      for (const { def, b, bar } of emblemButtons) {
        const p = emblemProgress(def, backend.state);
        const got = p.need > 0 && p.have >= p.need;
        if (got) have++;
        b.classList.toggle('earned', got);
        b.title = def.title;
        b.setAttribute('aria-label', `${def.title}${got ? '' : `, ${t('player.emblemLocked')}`}`);
        bar.style.setProperty('--p', String(p.need ? p.have / p.need : 0));
        bar.hidden = got || p.have === 0;
      }
      el.querySelector('.player-emblems-n')!.textContent = t('player.emblemsCount', { have, total: EMBLEMS.length });
    };

    this.ctx.root.append(el);
    this.el = el;
    this.cleanups.push(backend.onChange(render), profile.onChange(render), backend.onChange(renderEmblems));
    renderEmblems();
    render();
  }

  unmount() {
    for (const c of this.cleanups) c();
    this.cleanups = [];
    this.el?.remove();
    this.el = null;
  }
}
