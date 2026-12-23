import type { ShopOffer, ShopPrice } from '../data/economy';

/** What the player bought in the shop in `month`, for offers with a monthly limit: { "offer:currency": times }. */
export interface ShopState {
  month: string;
  bought: Record<string, number>;
}

/** The calendar month of a time, in UTC: "2026-12". Same as monthOf in docs/yokai/current code/cloudscript.js. */
export function monthOf(now: number): string {
  return new Date(now).toISOString().slice(0, 7);
}

export const shopKey = (offer: ShopOffer, price: ShopPrice) => `${offer.id}:${price.currency}`;

/** A once-only offer the player already has (they own one of its items). */
export function ownedOnce(offer: ShopOffer, items: Record<string, number>): boolean {
  return !!offer.once && Object.keys(offer.reward.items ?? {}).some((id) => (items[id] ?? 0) > 0);
}

/**
 * How many more times it can be bought this way this month (Infinity: no limit). A new month starts afresh. A
 * once-only offer: 1, or 0 once owned (`items`, the player's inventory).
 */
export function shopLeft(shop: ShopState, offer: ShopOffer, price: ShopPrice, now: number, items: Record<string, number> = {}): number {
  if (offer.once) return ownedOnce(offer, items) ? 0 : 1;
  if (!price.perMonth) return Infinity;
  const bought = shop.month === monthOf(now) ? (shop.bought[shopKey(offer, price)] ?? 0) : 0;
  return Math.max(0, price.perMonth - bought);
}
