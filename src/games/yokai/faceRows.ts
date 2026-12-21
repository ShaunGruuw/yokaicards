/**
 * Where each row sits in a yokai's stats panel, top to bottom: the Clear rows (Clear II above
 * Clear I), then the yokai's own ability and attacks at the bottom. A Clear card is laid over the
 * card like a layer, so each stage's row sits above the one below it. One with two attacks takes the
 * row above its own as well, and pushes a Clear II up by one; past the top of the panel, rows go on
 * over the picture.
 *
 * The card face (index.ts cardStats), a Clear card's overlay row, and everything drawn over a card in
 * play (tableScreen) all use this, so they line up.
 */
export function faceRows(y: { ability?: unknown; attacks: number; clearSlots: number; /** How many attacks each Clear card on it has. */ clears?: number[] }) {
  const slots = y.clearSlots;
  const ab = y.ability ? 1 : 0;
  return {
    /** Rows in the panel. */
    n: slots + ab + y.attacks,
    /** Attack i of Clear card k (0 = Clear I, 1 = Clear II). Can be below 0: above the panel. */
    clear: (k: number, i = 0) => slots - (y.clears ?? []).slice(0, k).reduce((n, x) => n + x, 0) - Math.max(0, k - (y.clears?.length ?? 0)) - (y.clears?.[k] ?? 1) + i,
    /** The ability's row. */
    ability: slots,
    /** Printed attack i. */
    attack: (i: number) => slots + ab + i,
  };
}

/**
 * A Clear card's attacks with the ability it gives written under one of them (it has no row of its
 * own): the last one with no text, or after the last one's text.
 */
export function underAttack<A extends { text: string | null }>(attacks: A[], ability?: { name: string; text: string }): A[] {
  if (!ability || !attacks.length) return attacks;
  const free = attacks.map((a) => !a.text).lastIndexOf(true);
  const at = free < 0 ? attacks.length - 1 : free;
  return attacks.map((a, i) => (i === at ? { ...a, text: [a.text, `${ability.name}: ${ability.text}`].filter(Boolean).join(' ') } : a));
}
