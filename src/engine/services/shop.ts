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

/** How many more times it can be bought this way this month (Infinity: no limit). A new month starts afresh. */
export function shopLeft(shop: ShopState, offer: ShopOffer, price: ShopPrice, now: number): number {
  if (!price.perMonth) return Infinity;
  const bought = shop.month === monthOf(now) ? (shop.bought[shopKey(offer, price)] ?? 0) : 0;
  return Math.max(0, price.perMonth - bought);
}
