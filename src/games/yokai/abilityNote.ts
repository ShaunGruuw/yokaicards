import type { AbilityChange } from '../../engine/battle/types';
import { t } from './text';

interface Noted {
  ability?: { text: string };
  abilityChange?: AbilityChange;
  attack?: { text: string | null };
  attacks?: { text: string | null }[];
}

/**
 * A Clear card with what it does to the ability under it written on it, in the player's language:
 * after its own ability when it adds one, after its last attack when it takes the yokai's away.
 * The other two need no words: they're what every Clear card does.
 */
export function withAbilityNote<C extends Noted>(c: C): C {
  if (c.abilityChange === 'adds' && c.ability) return { ...c, ability: { ...c.ability, text: `${c.ability.text} ${t('face.abilityKept')}` } };
  if (c.abilityChange !== 'removes') return c;
  const note = <A extends { text: string | null }>(a: A): A => ({ ...a, text: [a.text, t('face.abilityLost')].filter(Boolean).join(' ') });
  if (c.attacks?.length) return { ...c, attacks: c.attacks.map((a, i, all) => (i === all.length - 1 ? note(a) : a)) };
  return c.attack ? { ...c, attack: note(c.attack) } : c;
}
