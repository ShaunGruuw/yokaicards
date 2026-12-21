/**
 * The engine's own text (Home, packs, opening, Gallery, Decks, Settings, sign-in…), in
 * src/engine/lang/<language>.json. It follows the game's language (GameDef.language): a game that
 * offers only English shows the engine in English too. Built on first use, so the game's definition
 * is loaded by then.
 */
import { game } from '@game';
import { createI18n, type I18n, type TextFile, type TextKey, type TextParams } from './i18n';
import type en from './lang/en.json';

const ALL = Object.fromEntries(
  Object.entries(import.meta.glob<TextFile>('./lang/*.json', { eager: true, import: 'default' })).map(([path, file]) => [path.replace(/^.*\/|\.json$/g, ''), file]),
);

let i18n: I18n | null = null;
function get(): I18n {
  if (!i18n) {
    const offered = new Set(['en', ...(game.language?.options.map((o) => o.id) ?? [])]);
    const files = Object.fromEntries(Object.entries(ALL).filter(([id]) => offered.has(id)));
    i18n = createI18n({ files, source: 'en', storageKey: `${game.storagePrefix}:language`, current: game.language?.current ?? 'en' });
  }
  return i18n;
}

/** An engine text. The key is checked against lang/en.json by the typecheck. */
export const t = (key: TextKey<typeof en>, params?: TextParams) => get().text(key, params);

/** The same, escaped for an HTML template. */
export const html = (key: TextKey<typeof en>, params?: TextParams) => t(key, params).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** The current language id ("en", "ja"), e.g. for number and date formats. */
export const lang = () => game.language?.current ?? 'en';
