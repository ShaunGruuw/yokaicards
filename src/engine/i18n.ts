/**
 * Text in several languages. A game keeps one JSON file per language (src/games/<game>/i18n/en.json,
 * ja.json…) and its data files hold only ids.
 *
 * - Keys are paths into the file: "run.leave", "cards.moon-ray.name".
 * - "{name}" in a text is filled in from the parameters.
 * - A text that depends on a count is an object, { "one": "{n} fight", "other": "{n} fights" }: the
 *   form is chosen from the parameter `n` by the language's own plural rules.
 * - A text missing from a language falls back to the source language, then to the key itself.
 *
 * The language is fixed while the page is open (names are filled in once, at load), so changing it
 * reloads. No imports here: game definitions use this file, and the engine imports those.
 */
export type TextFile = { [key: string]: string | TextFile };
export type TextParams = Record<string, string | number>;

/** Every key of a language file's type, as paths; plural objects count as one text. */
export type TextKey<T> = {
  [K in keyof T & string]: T[K] extends string | { other: string } ? K : `${K}.${TextKey<T[K]>}`;
}[keyof T & string];

export interface LanguageChoice {
  current: string;
  /** Each language by its own name ("English", "日本語"). */
  options: { id: string; name: string }[];
  /** Saves the choice and reloads the page. */
  set(id: string): void;
}

export interface I18n {
  /** The text for a key, filled in. */
  text(key: string, params?: TextParams): string;
  has(key: string): boolean;
  language: LanguageChoice;
}

/** `files`: language id → its file (which names itself in "language"). `source` is the complete one. */
export function createI18n(opts: { files: Record<string, TextFile>; source: string; storageKey: string; current?: string }): I18n {
  const { files, source, storageKey } = opts;
  // `current`: follow a language already picked elsewhere (the engine follows the game's).
  const current = opts.current && files[opts.current] ? opts.current : pickLanguage(files, source, storageKey);
  const plurals = new Map([current, source].map((id) => [id, new Intl.PluralRules(id)]));

  const find = (key: string): { lang: string; entry: string | TextFile } | null => {
    for (const lang of [current, source]) {
      let entry: string | TextFile | undefined = files[lang];
      for (const part of key.split('.')) entry = typeof entry === 'object' ? entry[part] : undefined;
      // An empty text is one that hasn't been translated yet.
      if (entry) return { lang, entry };
    }
    return null;
  };

  return {
    has: (key) => !!find(key),
    text(key, params = {}) {
      const hit = find(key);
      let s = hit?.entry;
      if (hit && typeof s === 'object') s = s[plurals.get(hit.lang)!.select(Number(params.n ?? 0))] ?? s.other;
      if (typeof s !== 'string') {
        console.warn(`No text for "${key}".`);
        return key;
      }
      return s.replace(/\{(\w+)\}/g, (all, name: string) => (name in params ? String(params[name]) : all));
    },
    language: {
      current,
      options: Object.keys(files).map((id) => ({ id, name: typeof files[id].language === 'string' ? files[id].language : id })),
      set(id) {
        try {
          localStorage.setItem(storageKey, id);
        } catch {
          /* storage unavailable */
        }
        location.reload();
      },
    },
  };
}

/** The player's choice, else the first of the browser's languages we have, else the source language. */
function pickLanguage(files: Record<string, TextFile>, source: string, storageKey: string): string {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(storageKey);
  } catch {
    /* storage unavailable */
  }
  if (saved && files[saved]) return saved;
  for (const l of navigator.languages ?? []) {
    const hit = Object.keys(files).find((id) => id.toLowerCase() === l.toLowerCase()) ?? Object.keys(files).find((id) => id === l.split('-')[0]);
    if (hit) return hit;
  }
  return source;
}
