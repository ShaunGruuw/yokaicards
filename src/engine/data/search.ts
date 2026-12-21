import { game } from '@game';
import type { CardDef } from './types';

/** Lower case, full-width letters as plain ones, and no accents ("umibozu" finds Umibōzu). Kana keep their marks. */
const plain = (text: string) => text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').toLowerCase();

/** A card matches when the text is in its name or one of the game's extra names for it. Empty text: every card. */
export function cardSearch(query: string): (card: CardDef) => boolean {
  const q = plain(query.trim());
  if (!q) return () => true;
  return (card) => [card.name, ...(game.searchNames?.(card) ?? [])].some((name) => plain(name).includes(q));
}
