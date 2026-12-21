/**
 * The rules write their log and their "why not" messages in English, with `en`:
 *
 *   this.log(en`${me.name} puts ${card.name} on the Bench.`)
 *
 * That gives the English sentence (what the tests, the log and the screen's checks read) and
 * remembers it was the template "{0} puts {1} on the Bench." with those values. A screen can then
 * look the sentence up with `messageOf` and show it in another language: a game's language file maps
 * each template to its translation ("{0}は{1}をベンチに出した。"). A value can itself be a sentence
 * made with `en`.
 */
export interface Message {
  /** The English with {0}, {1}… where the values go. */
  template: string;
  values: string[];
}

const made = new Map<string, Message>();
let quiet = false;

/** Runs `fn` without remembering its sentences: for an NPC trying moves out, which nobody reads. */
export function quietly<T>(fn: () => T): T {
  const was = quiet;
  quiet = true;
  try {
    return fn();
  } finally {
    quiet = was;
  }
}

export function en(strings: TemplateStringsArray, ...values: unknown[]): string {
  let text = strings[0];
  if (quiet) {
    for (let i = 0; i < values.length; i++) text += String(values[i]) + strings[i + 1];
    return text;
  }
  let template = strings[0];
  values.forEach((v, i) => {
    text += String(v) + strings[i + 1];
    template += `{${i}}` + strings[i + 1];
  });
  // Sentences repeat (names × templates), so this stays small; the cap is only a safety net.
  if (made.size > 20000) made.clear();
  made.set(text, { template, values: values.map(String) });
  return text;
}

/** How a sentence from the rules was made, or null if it wasn't made with `en`. */
export const messageOf = (text: string): Message | null => made.get(text) ?? null;

/**
 * How these texts were made, and the sentences inside their values: to save with a battle, since
 * `made` starts empty when the game is opened again. `rememberMessages` puts them back.
 */
export function messagesIn(texts: string[]): Record<string, Message> {
  const out: Record<string, Message> = {};
  const add = (text: string) => {
    if (Object.hasOwn(out, text)) return;
    const m = messageOf(text);
    if (m) {
      out[text] = m;
      m.values.forEach(add);
      return;
    }
    // Several sentences in one value, or one with its full stop added after.
    const parts = text.split(/, | \/ |\.$/).filter(Boolean);
    if (parts.length > 1 || parts[0] !== text) parts.forEach(add);
  };
  texts.forEach(add);
  return out;
}

export function rememberMessages(messages: Record<string, Message>) {
  for (const [text, m] of Object.entries(messages)) made.set(text, m);
}

/** Every template in a source file's `en` sentences (for checking a language file has them all). */
export function templatesIn(source: string): string[] {
  const out = new Set<string>();
  for (const m of source.matchAll(/\ben`((?:[^`\\]|\\.)*)`/g)) {
    let i = 0;
    let depth = 0;
    let t = '';
    const s = m[1];
    for (let j = 0; j < s.length; j++) {
      if (depth === 0 && s.startsWith('${', j)) {
        depth = 1;
        j++;
        continue;
      }
      if (depth > 0) {
        if (s[j] === '{') depth++;
        else if (s[j] === '}' && --depth === 0) t += `{${i++}}`;
        continue;
      }
      t += s[j];
    }
    out.add(t);
  }
  return [...out];
}
