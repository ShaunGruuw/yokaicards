import { DUPLICATE_CURRENCY, DUPLICATE_PAYOUT, DUPLICATES_PAY_POINTS, EXCHANGE, getCurrency, packPoints, PAY_ORDER, PITY, TIMER_ITEM } from '../data/economy';
import { RARITIES } from '../data/rarities';
import type { PackDef } from '../data/types';
import { chanceOfGuaranteedTier, effectiveOdds, missingRarities } from '../services/roll';
import { openModal } from './modal';
import { currencyIcon, pointsText } from './wallet';
import { html, lang, t } from '../text';

const pct = (n: number) => (n >= 10 ? n.toFixed(0) : n >= 1 ? n.toFixed(1) : n.toFixed(2)).replace(/\.0+$/, '') + '%';

/**
 * Published drop rates for a pack (app stores require these for anything bought with real
 * money). Shows the real chances after missing tiers fall back, the bad-luck protection rule,
 * and the prices.
 */
export function openOdds(pack: PackDef, pity: number | null) {
  const { body } = openModal(t('odds.title', { pack: pack.name }), { className: 'odds-modal' });
  const minLabel = RARITIES[PITY.minRarity].label;

  const intro = document.createElement('p');
  intro.className = 'modal-note';
  const cards = pack.slots.reduce((n, s) => n + s.count, 0);
  intro.textContent = t('odds.intro', { n: cards });
  body.append(intro);

  const table = document.createElement('table');
  table.className = 'odds-table';
  table.innerHTML = `<thead><tr><th>${html('odds.card')}</th><th>${html('odds.chances')}</th></tr></thead>`;
  const tbody = document.createElement('tbody');
  for (const slot of effectiveOdds(pack)) {
    const tr = document.createElement('tr');
    const th = document.createElement('th');
    th.textContent = slot.cards;
    const td = document.createElement('td');
    for (const r of slot.rates) {
      const chip = document.createElement('span');
      chip.className = 'odds-chip';
      chip.style.setProperty('--tier', RARITIES[r.rarity].color);
      chip.textContent = `${RARITIES[r.rarity].label} ${pct(r.percent)}`;
      td.append(chip);
    }
    tr.append(th, td);
    tbody.append(tr);
  }
  table.append(tbody);
  body.append(table);

  const missing = missingRarities(pack);
  const notes = document.createElement('ul');
  notes.className = 'modal-list';
  const add = (text: string) => {
    const li = document.createElement('li');
    li.textContent = text;
    notes.append(li);
  };
  add(t('odds.atLeastOne', { rarity: minLabel, pct: pct(chanceOfGuaranteedTier(pack) * 100) }));
  if (!pack.shopOnly) add(
    t('odds.guarantee', { n: PITY.packs - 1, rarity: minLabel }) + (pity !== null ? t('odds.nextGuarantee', { n: PITY.packs - pity }) : ''),
  );
  if (missing.length) {
    add(t('odds.missing', { rarities: missing.map((r) => RARITIES[r].label).join(' / ') }));
  }
  if (pack.shopOnly) add(t('odds.noPoints'));
  else if (DUPLICATES_PAY_POINTS) {
    // How many of the pack's points, for each rarity in it: "Common 1 · Rare 1 · Epic 3".
    const inPack = new Set(effectiveOdds(pack).flatMap((s) => s.rates.map((r) => r.rarity)));
    const paying = Object.values(RARITIES).sort((a, b) => a.order - b.order).filter((r) => inPack.has(r.id) && DUPLICATE_PAYOUT[r.id] > 0);
    add(t('odds.duplicatesPoints', { points: packPoints(pack)?.name ?? t('odds.pts'), list: paying.map((r) => `${r.label} ${DUPLICATE_PAYOUT[r.id]}`).join(' · ') }));
  } else add(t('odds.duplicates', { currency: getCurrency(DUPLICATE_CURRENCY).name }));
  if (!pack.shopOnly) add(t('odds.points', { amount: pointsText(pack, EXCHANGE.tokensPerPack) }));
  body.append(notes);

  // Opened with the timer: no price to list.
  if (TIMER_ITEM && !pack.shopOnly) return;
  const prices = document.createElement('div');
  prices.className = 'odds-prices';
  const label = document.createElement('span');
  label.textContent = t('odds.price');
  prices.append(label);
  for (const code of PAY_ORDER) {
    const n = pack.prices[code];
    if (!n) continue;
    const pill = document.createElement('span');
    pill.className = 'pill';
    pill.append(currencyIcon(code), ` ${n.toLocaleString(lang())} ${getCurrency(code).name}`);
    prices.append(pill);
  }
  body.append(prices);
}
