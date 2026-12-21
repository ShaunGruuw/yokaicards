/**
 * Yokai Cards' text in other languages: i18n/<language>.json. en.json holds the UI words; the cards'
 * English stays in cards.json (the battle rules read it), so ja.json's "cards" section is a
 * translation for display only, and a card or line it lacks shows in English.
 */
import { createI18n, type TextFile, type TextKey, type TextParams } from '../../engine/i18n';
import type en from './i18n/en.json';

const files = Object.fromEntries(
  Object.entries(import.meta.glob<TextFile>('./i18n/*.json', { eager: true, import: 'default' })).map(([path, file]) => [path.replace(/^.*\/|\.json$/g, ''), file]),
);

const i18n = createI18n({ files, source: 'en', storageKey: 'yokai-cards:language' });

export const LANGUAGE = i18n.language;

/** A text from the language file. The key is checked against en.json by the typecheck. */
export const t = (key: TextKey<typeof en>, params?: TextParams) => i18n.text(key, params);

/** The text for a key built from data ("cards.oni.name"), or `fallback` (the data's English) if there is none. */
export const local = (key: string, fallback: string): string => (i18n.has(key) ? i18n.text(key) : fallback);

/** A whole section of the player's language file, e.g. "rules" (English template → translation), or null. */
export function section(name: string): Record<string, string> | null {
  const v = LANGUAGE.current === 'en' ? null : files[LANGUAGE.current]?.[name];
  return v && typeof v === 'object' ? (v as Record<string, string>) : null;
}

/** A text to put inside an HTML template. */
export const html = (key: TextKey<typeof en>, params?: TextParams) => t(key, params).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
