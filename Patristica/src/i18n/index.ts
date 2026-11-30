import { en, type TKey } from './en'
import { ja } from './ja'
import { BOOK_NAMES_JA, BOOK_SHORT_JA } from './books.ja'
import { setBookNameOverrides } from '../data/books'

export type { TKey }
export type Lang = 'en' | 'ja'
export type LanguageSetting = 'system' | Lang

const DICTS: Record<Lang, Partial<Record<string, string>>> = { en, ja }

let lang: Lang = 'en'

export function getLang(): Lang { return lang }

export function setLang(next: Lang) {
  lang = next
  setBookNameOverrides(next === 'ja' ? { full: BOOK_NAMES_JA, short: BOOK_SHORT_JA } : null)
}

/** Phone language via Hermes Intl: no native module, so this ships by OTA. */
export function deviceLang(): Lang {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase().startsWith('ja') ? 'ja' : 'en'
  } catch {
    return 'en'
  }
}

export function resolveLang(setting: LanguageSetting): Lang {
  return setting === 'system' ? deviceLang() : setting
}

function fill(s: string, vars?: Record<string, string | number>): string {
  return vars ? s.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s
}

// ponytail: no plural engine. English plurals use separate keys; Japanese has none.
// Add one only if zh/ko turn out to need more than that.
export function t(key: TKey, vars?: Record<string, string | number>): string {
  return fill(DICTS[lang][key] ?? en[key], vars)
}

/**
 * Localise an option list owned by a context file (labels stay English there, as the fallback).
 * Looks up `opt.<list>.<key>` and `opt.<list>.<key>.desc`.
 */
export function tOpts<T extends { key: string; label: string; description: string }>(list: string, options: T[]): T[] {
  if (lang === 'en') return options
  const d = DICTS[lang]
  return options.map(o => ({
    ...o,
    label: d[`opt.${list}.${o.key}`] ?? o.label,
    description: d[`opt.${list}.${o.key}.desc`] ?? o.description,
  }))
}

/** Locale tag for toLocaleDateString. */
export function dateLocale(): string {
  return lang === 'ja' ? 'ja-JP' : 'en-AU'
}

// Apply the phone language before the first render, so a Japanese phone never flashes English.
setLang(deviceLang())
