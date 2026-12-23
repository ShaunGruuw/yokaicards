import { game } from '@game';
import { CARDS, packableCards } from '../data/catalog';
import { PITY } from '../data/economy';
import { RARITIES, RARITY_LADDER } from '../data/rarities';
import type { CardDef, PackDef, RarityId } from '../data/types';

/**
 * Pack rolling rules, mirrored by docs/yokai/current code/cloudscript.js (keep the two in step):
 *  - a pack with a card list only drops those cards of its set (and of its moreSets);
 *  - each slot rolls a rarity from its weights, then a random card of that rarity (from the slot's
 *    pool, if it names one);
 *  - a rarity the set has no cards of falls back to the nearest lower one;
 *  - unique cards never drop;
 *  - bad-luck protection: when the pack is "guaranteed", the last card is rolled only from
 *    PITY.minRarity or better;
 *  - cards come back lowest rarity first (reveal order, best card last).
 */

export type Rng = () => number;
type Odds = Partial<Record<RarityId, number>>;

const rank = (r: RarityId) => RARITIES[r].order;
const MIN_RANK = rank(PITY.minRarity);

/** Cards that can drop from packs of a set. */
export function packPool(setId: string): CardDef[] {
  return packableCards(setId);
}

/** Cards one slot of a pack can drop: its sets' pools, narrowed to the pack's cards and the slot's card pool. */
export function slotPool(pack: PackDef, slot: PackDef['slots'][number]): CardDef[] {
  const only = pack.cards && new Set(pack.cards);
  const sets = [pack.setId, ...(pack.moreSets ?? [])].flatMap(packPool);
  const pool = pack.adminOnly && only
    ? CARDS.filter((c) => only.has(c.id) && RARITIES[c.rarity]?.inPacks !== false)
    : only
      ? sets.filter((c) => only.has(c.id))
      : sets;
  return slot.pool ? pool.filter((c) => game.cardPool?.(c) === slot.pool) : pool;
}

/** Every card a pack can drop (all its slots together). */
export function packCards(pack: PackDef): CardDef[] {
  const ids = new Set<string>();
  const out: CardDef[] = [];
  for (const slot of pack.slots) for (const c of slotPool(pack, slot)) if (!ids.has(c.id)) ids.add(c.id) && out.push(c);
  return out;
}

export function rollRarity(odds: Odds, rng: Rng): RarityId {
  const entries = Object.entries(odds) as [RarityId, number][];
  const total = entries.reduce((sum, [, w]) => sum + w, 0);
  let roll = rng() * total;
  for (const [rarity, weight] of entries) {
    roll -= weight;
    if (roll < 0) return rarity;
  }
  return entries[entries.length - 1][0];
}

/** The rarity a roll actually lands on once missing tiers fall back to the next lower one. */
export function resolveRarity(pool: CardDef[], rarity: RarityId): RarityId | null {
  for (let i = RARITY_LADDER.indexOf(rarity); i >= 0; i--) {
    if (pool.some((c) => c.rarity === RARITY_LADDER[i])) return RARITY_LADDER[i];
  }
  return null;
}

function pickCard(pool: CardDef[], rarity: RarityId, rng: Rng): CardDef {
  const tier = resolveRarity(pool, rarity);
  const matches = tier ? pool.filter((c) => c.rarity === tier) : pool;
  return matches[Math.floor(rng() * matches.length)];
}

/**
 * Slot odds limited to the guaranteed rarity or better that the pack really has (a guaranteed
 * pack's last card): never a fall back to a lower tier. If the slot's odds name none of those, the
 * lowest such tier; if the pack has none at all (a pack split by element), its best card's tier.
 */
export function guaranteedOdds(odds: Odds, pool: CardDef[]): Odds {
  const has = (r: RarityId) => pool.some((c) => c.rarity === r);
  const out: Odds = {};
  for (const [r, w] of Object.entries(odds) as [RarityId, number][]) if (rank(r) >= MIN_RANK && has(r)) out[r] = w;
  if (Object.keys(out).length) return out;
  const up = RARITY_LADDER.find((r) => rank(r) >= MIN_RANK && has(r) && RARITIES[r].inPacks !== false);
  const best = [...RARITY_LADDER].reverse().find(has);
  return { [up ?? best ?? PITY.minRarity]: 1 };
}

/** True if the pack's guarantee is due: the previous packs in a row all missed. */
export function guaranteeDue(pity: number): boolean {
  return pity >= PITY.packs - 1;
}

/** True if a pack contains a card that resets the bad-luck counter. */
export function hitsGuarantee(cards: CardDef[]): boolean {
  return cards.some((c) => rank(c.rarity) >= MIN_RANK);
}

export function rollPack(pack: PackDef, guarantee: boolean, rng: Rng): CardDef[] {
  const pulled: CardDef[] = [];
  pack.slots.forEach((slot, s) => {
    const pool = slotPool(pack, slot);
    for (let i = 0; i < slot.count; i++) {
      const last = s === pack.slots.length - 1 && i === slot.count - 1;
      const odds = guarantee && last ? guaranteedOdds(slot.odds, pool) : slot.odds;
      pulled.push(pickCard(pool, rollRarity(odds, rng), rng));
    }
  });
  return pulled.sort((a, b) => rank(a.rarity) - rank(b.rarity));
}

// ------------------------------------------------------------------ published odds

export interface SlotOdds {
  /** Which cards of the pack this slot fills, 1-based: "1–3", "5". */
  cards: string;
  /** Effective chance per rarity after fallback, highest rarity first, in percent. */
  rates: { rarity: RarityId; percent: number }[];
}

/** The real per-slot chances, with missing tiers folded into the tier they fall back to. */
export function effectiveOdds(pack: PackDef): SlotOdds[] {
  let first = 1;
  return pack.slots.map((slot) => {
    const pool = slotPool(pack, slot);
    const total = Object.values(slot.odds).reduce<number>((a, b) => a + (b ?? 0), 0);
    const by = new Map<RarityId, number>();
    for (const [r, w] of Object.entries(slot.odds) as [RarityId, number][]) {
      const to = resolveRarity(pool, r);
      if (to) by.set(to, (by.get(to) ?? 0) + (w / total) * 100);
    }
    const last = first + slot.count - 1;
    const label = slot.count === 1 ? `${first}` : `${first}–${last}`;
    first = last + 1;
    return {
      cards: label,
      rates: [...by.entries()].sort((a, b) => rank(b[0]) - rank(a[0])).map(([rarity, percent]) => ({ rarity, percent })),
    };
  });
}

/** Rarities listed in a pack's odds that the set has no cards of yet (they fall back a tier). */
export function missingRarities(pack: PackDef): RarityId[] {
  const missing = new Set<RarityId>();
  for (const slot of pack.slots) {
    const pool = slotPool(pack, slot);
    for (const r of Object.keys(slot.odds) as RarityId[]) if (!pool.some((c) => c.rarity === r)) missing.add(r);
  }
  return [...missing];
}

/** Chance (0–1) that a pack holds at least one card of the guaranteed rarity or better, before any guarantee. */
export function chanceOfGuaranteedTier(pack: PackDef): number {
  let miss = 1;
  effectiveOdds(pack).forEach((slot, i) => {
    const hit = slot.rates.filter((r) => rank(r.rarity) >= MIN_RANK).reduce((a, r) => a + r.percent, 0) / 100;
    miss *= Math.pow(1 - hit, pack.slots[i].count);
  });
  return 1 - miss;
}
