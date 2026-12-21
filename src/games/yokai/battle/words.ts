/**
 * The rules' sentences (log lines, "why not" messages, dice) as the player reads them. In English:
 * the rules name the player "Player", so "Player attaches…" becomes "You attach…". In another
 * language: the sentence's template is looked up in i18n/<language>.json "rules" and its values
 * (players, elements, conditions, sentences inside sentences) are translated too.
 */
import { messageOf } from '../../../engine/battle/words';
import { getElement } from '../elements';
import { local, section } from '../text';

const RULES = section('rules');

/** A rules sentence for the screen. */
export function says(text: string): string {
  return RULES ? translate(text) : you(text);
}

function translate(text: string): string {
  const m = messageOf(text);
  // A plain sentence (an option, a card's "why not") is its own key.
  if (!m) {
    // "Only on Kappa" + ".": a sentence with the full stop added after.
    if (text.endsWith('.') && messageOf(text.slice(0, -1))) return `${translate(text.slice(0, -1))}。`;
    return RULES![text] ?? text;
  }
  const tr = RULES![m.template];
  if (!tr) return text;
  return tr.replace(/\{(\d+)\}/g, (_, i: string) => value(m.values[Number(i)] ?? ''));
}

function value(v: string): string {
  if (messageOf(v)) return translate(v);
  // Several sentences or names in one value: "attacks do +20 damage, can't be healed", "Kappa / Fire yokai".
  for (const [sep, joined] of [[', ', '、'], [' / ', ' / ']]) {
    const parts = v.split(sep);
    if (parts.length > 1 && parts.some(messageOf)) return parts.map(value).join(joined);
  }
  // A plain word the rules put in a sentence: "hand", "deck".
  if (RULES![v]) return RULES![v];
  if (v === 'Player' || v === 'NPC') return local(`players.${v}`, v);
  const el = getElement(v);
  if (el) return el.name;
  const lower = v.toLowerCase();
  return local(`conditions.${lower}`, v);
}

/** "Player attaches…" → "You attach…", "Player's ki" → "Your ki", "Top of Player's deck" → "Top of your deck". */
function you(text: string): string {
  return text
    .replace(/^Player's\b/, 'Your')
    .replace(/\bPlayer's\b/g, 'your')
    .replace(/\bPlayer is\b/g, 'You are')
    .replace(/\bPlayer (\w+)\b/g, (_, verb: string) => `You ${/(ch|sh|ss|x|o)es$/.test(verb) ? verb.slice(0, -2) : verb.endsWith('s') ? verb.slice(0, -1) : verb}`)
    .replace(/\bPlayer\b/g, 'You');
}

/** A condition's name ("asleep" → "Asleep" / "ねむり"). */
export const conditionName = (c: string) => local(`conditions.${c}`, c);
