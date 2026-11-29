/**
 * Self-check for the translation tables. Nothing imports this, so it never ships.
 *
 *   node --experimental-strip-types --no-warnings src/i18n/i18n.selfcheck.ts
 *
 * tsc already rejects unknown TKeys in ja.ts. This catches what it can't:
 * a {{placeholder}} dropped or misspelt in a translation, a book name keyed
 * to a book that doesn't exist, and an opt.* list name nobody reads.
 */
import assert from 'node:assert/strict'
import { en } from './en.ts'
import { ja } from './ja.ts'
import { BOOK_NAMES_JA, BOOK_SHORT_JA } from './books.ja.ts'
import { BOOKS, APOCRYPHA_BOOKS, EARLY_TEXTS } from '../data/books.ts'

const vars = (s: string) => [...s.matchAll(/\{\{(\w+)\}\}/g)].map(m => m[1]).sort()

// Lists localised via tOpts() in SettingsScreen.
const OPT_LISTS = new Set(['lineSpacing', 'font', 'fontScope', 'navDepth', 'canon', 'deutero', 'startup'])

for (const [key, value] of Object.entries(ja)) {
  assert.ok(value && value.trim(), `ja: empty value for ${key}`)
  if (key.startsWith('opt.')) {
    const list = key.split('.')[1]
    assert.ok(OPT_LISTS.has(list), `ja: ${key} names unknown option list "${list}"`)
    continue
  }
  assert.ok(key in en, `ja: ${key} is not an English key`)
  assert.deepEqual(vars(value!), vars(en[key as keyof typeof en]), `ja: placeholders differ for ${key}`)
}

// Every group shown in the book picker needs a title and description key.
for (const b of [...APOCRYPHA_BOOKS, ...EARLY_TEXTS]) {
  if (b.group) {
    assert.ok(`group.${b.group}` in en, `en: missing group.${b.group}`)
    assert.ok(`group.${b.group}.desc` in en, `en: missing group.${b.group}.desc`)
  }
}

const known = new Set([...BOOKS, ...APOCRYPHA_BOOKS].map(b => b.name))
for (const n of Object.keys(BOOK_NAMES_JA)) assert.ok(known.has(n), `BOOK_NAMES_JA: unknown book "${n}"`)
for (const n of Object.keys(BOOK_SHORT_JA)) assert.ok(n in BOOK_NAMES_JA, `BOOK_SHORT_JA: "${n}" has no full name`)
for (const b of BOOKS) assert.ok(b.name in BOOK_NAMES_JA, `BOOK_NAMES_JA: missing canonical book "${b.name}"`)

const jaCount = Object.keys(ja).filter(k => !k.startsWith('opt.')).length
console.log(`i18n selfcheck OK — ja covers ${jaCount}/${Object.keys(en).length} keys`)
