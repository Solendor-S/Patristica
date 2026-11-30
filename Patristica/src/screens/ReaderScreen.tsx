import React, { useEffect, useLayoutEffect, useState, useCallback, useRef, useMemo, memo } from 'react'
import * as Clipboard from 'expo-clipboard'
import {
  View, Text, FlatList, TouchableOpacity, Share, Modal, ScrollView,
  StyleSheet, ActivityIndicator, StatusBar, Animated, TextInput,
  KeyboardAvoidingView, Platform, Alert, Linking,
} from 'react-native'
import type { TextStyle } from 'react-native'
import { useSQLiteContext } from 'expo-sqlite'
import { useUserDb } from '../db/UserDbProvider'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import type { RouteProp } from '@react-navigation/native'
import { Ionicons } from '@expo/vector-icons'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import {
  getChapter, getEarlyTextFootnotes, isBookmarked, addBookmark, removeBookmark, recordHistory,
  getChapterHighlights, setHighlight, removeHighlight,
  getNote, saveNote, deleteNote, getConcordance, getChapterFootnotes, getStrongsEntry, getEarlyTextRefs, getChapterCrossRefMarkers,
  getBsbChapterFootnotes,
  getElxxChapterNotes,
  getOtQuoteSpans,
} from '../db/queries'
import type { ConcordanceResult, StrongsEntry, StrongsConcordanceResult, EarlyTextRef, OtQuoteSpan } from '../db/queries'
import { getStrongsConcordance, getPsalmHeading } from '../db/queries'
import { maybeRequestReview } from '../lib/review'
import { StrongsConcordanceModal, TranslationVariantsModal } from './WordStudyPanel'
import { useSelectedVerse } from '../context/SelectedVerseContext'
import { useTranslation, TRANSLATIONS, GREEK_TRANSLATIONS, OT_ORIGINAL_TRANSLATIONS, OT_ONLY_TRANSLATIONS, OT_TRANSLATIONS, ANNOTATED_TRANSLATIONS, API_TRANSLATIONS, RTL_TRANSLATIONS } from '../context/TranslationContext'
import { useWordFocus } from '../context/WordFocusContext'
import { useParallelTranslation } from '../context/ParallelTranslationContext'
import type { Translation } from '../context/TranslationContext'
import { useOnboarding } from '../context/OnboardingContext'
import { useOtQuoteCaps } from '../context/OtQuoteCapsContext'
import { usePacks, useChapterText } from '../context/PackContext'
import { TRANSLATION_PACK_SLUG } from '../db/queries'
import { fetchEsvChapter, EsvError, ESV_COPYRIGHT } from '../lib/esv'
import { fetchApiBibleChapter, ApiBibleError, apiBibleCopyright, APIBIBLE_TRANSLATIONS, APIBIBLE_URL } from '../lib/apibible'

// Chapter arrays that are KJV text standing in for an unavailable online translation. Keyed on the
// array itself so the label can never drift from the text actually on screen.
const esvFallbacks = new WeakSet<object>()
import { useEsvKey } from '../context/EsvKeyContext'
import EsvSetupModal from '../components/EsvSetupModal'
import { useRedLetter } from '../context/RedLetterContext'
import { useFocusMode } from '../context/FocusModeContext'
import { useReadingMode } from '../context/ReadingModeContext'
import { useSpaceSaver } from '../context/SpaceSaverContext'
import { isRedLetter, splitRedLetterVerse, splitByWMarkers, splitByWj, stripUsfm } from '../data/redLetter'
import type { Segment } from '../data/redLetter'
import { useTheme } from '../context/ThemeContext'
import { useLineSpacing } from '../context/LineSpacingContext'
import { useFontSize, FONT_SIZE_MIN, FONT_SIZE_MAX } from '../context/FontSizeContext'
import { useReaderFont } from '../context/FontFamilyContext'
import type { FontScopeKey } from '../context/FontFamilyContext'
import type { ThemeColors } from '../theme/themes'
import { BOOKS, BOOK_MAP, APOCRYPHA_BOOK_MAP, APOCRYPHA_BOOK_NAMES, EARLY_TEXT_MAP, shortBookName, bookLabel, localBookName, DANIEL_GREEK_CHAPTERS, WEBC_DEUTERO, chapterCount, inCanon, kjvVerse, textSource } from '../data/books'
import { t } from '../i18n'
import { useCanon } from '../context/CanonContext'
import { getRawBookPreface } from '../data/bookPrefaces'
import type { BookPreface } from '../data/bookPrefaces'
import { CanonicalPrefaceView, EarlyTextPrefaceView } from './PrefaceView'
import { ScripturePreviewModal } from './ScripturePreviewModal'
import { pendingNav } from '../navigation/pendingNav'
import type { BibleVerse, BibleStackParamList, Footnote, BsbFootnote, ElxxNote, CrossRef } from '../types'

type Props = {
  navigation: NativeStackNavigationProp<BibleStackParamList, 'Reader'>
  route: RouteProp<BibleStackParamList, 'Reader'>
}

import { HIGHLIGHT_COLORS, type ColorKey, getHighlightBg } from '../theme/highlightColors'

type TaggedWord = { w: string; red: boolean; italic?: boolean; caps?: boolean; hp?: boolean }

const SUPERSCRIPT: Record<string, string> = {
  a:'ᵃ', b:'ᵇ', c:'ᶜ', d:'ᵈ', e:'ᵉ', f:'ᶠ', g:'ᵍ', h:'ʰ', i:'ⁱ', j:'ʲ',
  k:'ᵏ', l:'ˡ', m:'ᵐ', n:'ⁿ', o:'ᵒ', p:'ᵖ', r:'ʳ', s:'ˢ', t:'ᵗ', u:'ᵘ',
  v:'ᵛ', w:'ʷ', x:'ˣ', y:'ʸ', z:'ᶻ',
  '0':'⁰','1':'¹','2':'²','3':'³','4':'⁴','5':'⁵','6':'⁶','7':'⁷','8':'⁸','9':'⁹',
}
function toSuperscript(s: string): string {
  return s.split('').map(c => SUPERSCRIPT[c] ?? c).join('')
}

const BOOK_ABBREVS: Record<string, string> = {
  // OT
  'Genesis': 'Gen', 'Exodus': 'Exod', 'Leviticus': 'Lev', 'Numbers': 'Num',
  'Deuteronomy': 'Deut', 'Joshua': 'Josh', 'Judges': 'Judg',
  '1 Samuel': '1 Sam', '2 Samuel': '2 Sam', '1 Kings': '1 Kgs', '2 Kings': '2 Kgs',
  '1 Chronicles': '1 Chr', '2 Chronicles': '2 Chr', 'Nehemiah': 'Neh',
  'Psalms': 'Ps', 'Proverbs': 'Prov', 'Ecclesiastes': 'Eccl', 'Song of Solomon': 'Song',
  'Isaiah': 'Isa', 'Jeremiah': 'Jer', 'Lamentations': 'Lam', 'Ezekiel': 'Ezek',
  'Daniel': 'Dan', 'Hosea': 'Hos', 'Obadiah': 'Obad', 'Habakkuk': 'Hab',
  'Zephaniah': 'Zeph', 'Haggai': 'Hag', 'Zechariah': 'Zech', 'Malachi': 'Mal',
  // NT
  'Matthew': 'Matt', 'Mark': 'Mark', 'Luke': 'Luke', 'John': 'John', 'Acts': 'Acts',
  'Romans': 'Rom', '1 Corinthians': '1 Cor', '2 Corinthians': '2 Cor',
  'Galatians': 'Gal', 'Ephesians': 'Eph', 'Philippians': 'Phil', 'Colossians': 'Col',
  '1 Thessalonians': '1 Thess', '2 Thessalonians': '2 Thess',
  '1 Timothy': '1 Tim', '2 Timothy': '2 Tim', 'Titus': 'Tit', 'Philemon': 'Phlm',
  'Hebrews': 'Heb', 'James': 'Jas', '1 Peter': '1 Pet', '2 Peter': '2 Pet',
  '1 John': '1 Jn', '2 John': '2 Jn', '3 John': '3 Jn', 'Jude': 'Jude',
  'Revelation': 'Rev',
  // Apocrypha
  'Wisdom of Solomon': 'Wis', 'Sirach': 'Sir', 'Tobit': 'Tob', 'Judith': 'Jdt',
  'Baruch': 'Bar', '1 Maccabees': '1 Macc', '2 Maccabees': '2 Macc',
  '3 Maccabees': '3 Macc', '4 Maccabees': '4 Macc',
  '1 Esdras': '1 Esd', '2 Esdras': '2 Esd',
  'Prayer of Manasseh': 'Pr. Man', 'Prayer of Azariah': 'Pr. Azar',
  'Bel and the Dragon': 'Bel & Drag', 'Psalm 151': 'Ps 151',
  '1 Enoch': '1 En', 'Jubilees': 'Jub',
  '1 Meqabyan': '1 Meq', '2 Meqabyan': '2 Meq', '3 Meqabyan': '3 Meq',
  // Early texts
  'Ignatius to the Ephesians':      'Ign. Eph',
  'Ignatius to the Magnesians':     'Ign. Mag',
  'Ignatius to the Trallians':      'Ign. Tra',
  'Ignatius to the Romans':         'Ign. Rom',
  'Ignatius to the Philadelphians': 'Ign. Phil',
  'Ignatius to the Smyrnaeans':     'Ign. Smyr',
  'Ignatius to Polycarp':           'Ign. Poly',
  'Epistle to Diognetus':           'Ep. Diog',
  'Epistle of Barnabas':            'Ep. Bar',
  'Epistle of Polycarp':            'Ep. Poly',
  'Martyrdom of Polycarp':          'Mart. Poly',
  'Justin Martyr — First Apology':        'Justin 1 Apol',
  'Justin Martyr — Dialogue with Trypho': 'Justin Dial',
  'Tertullian — Apologeticus':            'Tert. Apol',
  'Against Heresies Book 1': 'Ag. Her. 1',
  'Against Heresies Book 2': 'Ag. Her. 2',
  'Against Heresies Book 3': 'Ag. Her. 3',
  'Against Heresies Book 4': 'Ag. Her. 4',
  'Against Heresies Book 5': 'Ag. Her. 5',
}
// Prefer the localised name when the UI language has one (via shortBookName's compact form).
const abbrevBook = (b: string) => (localBookName(b) ? shortBookName(b) : BOOK_ABBREVS[b] ?? b)

function buildFnByWord(text: string, footnotes: Footnote[]): Map<number, Footnote> {
  const rawWords = text.split(/\s+/).filter(w => w)
  const normWords = rawWords.map(w => w.toLowerCase().replace(/[^a-z'-]/g, ''))
  const map = new Map<number, Footnote>()
  for (const fn of footnotes) {
    const colonIdx = fn.content.indexOf(':')
    let insertAt = -1
    if (colonIdx > 0) {
      const anchor = fn.content.slice(0, colonIdx).replace(/[……â\xa6]+/g, '').trim()
      const anchorWords = anchor.split(/\s+/).map(w => w.toLowerCase().replace(/[^a-z'-]/g, '')).filter(w => w)
      if (anchorWords.length) {
        const last = anchorWords[anchorWords.length - 1]
        for (let i = normWords.length - 1; i >= 0; i--) {
          if (normWords[i] !== last) continue
          if (anchorWords.length === 1) { insertAt = i + 1; break }
          let match = true
          for (let j = 0; j < anchorWords.length; j++) {
            const vi = i - (anchorWords.length - 1 - j)
            if (vi < 0 || normWords[vi] !== anchorWords[j]) { match = false; break }
          }
          if (match) { insertAt = i + 1; break }
        }
      }
    }
    if (insertAt < 0 && fn.word_index <= normWords.length) insertAt = fn.word_index
    if (insertAt > 0 && !map.has(insertAt)) map.set(insertAt, fn)
  }
  return map
}

function buildVerseMap<T extends { verse: number }>(items: T[]): Map<number, T[]> {
  const map = new Map<number, T[]>()
  items.forEach(item => {
    const arr = map.get(item.verse) ?? []
    arr.push(item)
    map.set(item.verse, arr)
  })
  return map
}

// ── KJV+ parser ──────────────────────────────────────────

type KJVToken = { word: string; strongs?: string[]; italic?: boolean }

// lazyPush=true (KJV+ English order): accumulate ALL consecutive strongs for
// the pending word and flush only when the next word arrives.
// lazyPush=false (I_KJV+ interlinear): push immediately on first strongs;
// subsequent strongs with no preceding word defer to the next word.
function dedupeStrongs(arr: string[]): string[] {
  return [...new Set(arr)]
}

function parseKJVPlus(text: string, lazyPush = false): KJVToken[] {
  const tokens: KJVToken[] = []
  const parts = text.split(' ')
  let pending: string | null = null
  let pendingItalic = false
  let pendingStrongs: string[] = [] // lazyPush: all strongs for pending word
  let deferred: string[] = []       // !lazyPush: strongs with no preceding word

  for (const p of parts) {
    if (p && /^[GH]\d+$/.test(p)) {
      if (lazyPush) {
        if (pending !== null) {
          pendingStrongs.push(p)
        } else if (tokens.length > 0) {
          // Trailing strongs before any new word — attach to last token
          tokens[tokens.length - 1].strongs = [...(tokens[tokens.length - 1].strongs ?? []), p]
        }
      } else {
        if (pending !== null) {
          tokens.push({ word: pending, strongs: [...deferred, p], italic: pendingItalic || undefined })
          pending = null; pendingItalic = false; deferred = []
        } else {
          deferred.push(p)
        }
      }
    } else {
      if (lazyPush) {
        if (pending !== null) {
          tokens.push({ word: pending, strongs: pendingStrongs.length > 0 ? dedupeStrongs(pendingStrongs) : undefined, italic: pendingItalic || undefined })
          pendingStrongs = []
        }
      } else {
        if (pending !== null) {
          if (deferred.length > 0) {
            tokens.push({ word: pending, strongs: dedupeStrongs(deferred), italic: pendingItalic || undefined })
            deferred = []
          } else {
            tokens.push({ word: pending, italic: pendingItalic || undefined })
          }
        }
      }
      const italic = p.includes('{')
      pending = italic ? p.replace(/[{}]/g, '') : (p || null)
      pendingItalic = italic
    }
  }

  // Flush remaining pending word
  if (lazyPush) {
    if (pending !== null) {
      tokens.push({ word: pending, strongs: pendingStrongs.length > 0 ? dedupeStrongs(pendingStrongs) : undefined, italic: pendingItalic || undefined })
    } else if (pendingStrongs.length > 0 && tokens.length > 0) {
      const last = tokens[tokens.length - 1]
      last.strongs = dedupeStrongs([...(last.strongs ?? []), ...pendingStrongs])
    }
  } else {
    if (pending !== null) {
      tokens.push({ word: pending, strongs: deferred.length > 0 ? dedupeStrongs(deferred) : undefined, italic: pendingItalic || undefined })
    } else if (deferred.length > 0 && tokens.length > 0) {
      // Trailing Strongs with no following word (e.g. Heb 7:3 "continually G1519 G1336")
      const last = tokens[tokens.length - 1]
      last.strongs = dedupeStrongs([...(last.strongs ?? []), ...deferred])
    }
  }
  return tokens
}

// NASB convention: "*" before a verb = Greek historical present translated as an English past tense.
// Split each marker into its own segment so it can be drawn faint and explained on tap.
function splitHistoricalPresent(seg: Segment): Segment[] {
  if (!seg.t.includes('*')) return [seg]
  return seg.t.split(/(\*)/).filter(Boolean).map(t => t === '*' ? { ...seg, t, hp: true } : { ...seg, t })
}


function applyItalics(seg: Segment): Segment[] {
  if (!seg.t.includes('{')) return [seg]
  const result: Segment[] = []
  const re = /\{([^}]*)\}/g
  let last = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(seg.t)) !== null) {
    if (m.index > last) result.push({ t: seg.t.slice(last, m.index), red: seg.red })
    if (m[1]) result.push({ t: m[1], red: seg.red, italic: true })
    // empty {} (artifact of stripping \+w inside italic markers) → consume but push nothing
    last = m.index + m[0].length
  }
  if (last < seg.t.length) result.push({ t: seg.t.slice(last), red: seg.red })
  return result
}

function applyOtQuoteCaps(segments: Segment[], wordStart: number, wordEnd: number): Segment[] {
  const result: Segment[] = []
  let wordIdx = 0
  for (const seg of segments) {
    const tokens = seg.t.split(/(\s+)/)
    let buf = ''
    let bufCaps = seg.caps ?? false
    for (const tok of tokens) {
      if (/^\s+$/.test(tok) || tok === '') { buf += tok; continue }
      const inQuote = wordIdx >= wordStart && wordIdx < wordEnd
      if (inQuote !== bufCaps && buf) { result.push({ ...seg, t: buf, caps: bufCaps }); buf = '' }
      bufCaps = inQuote
      buf += tok
      wordIdx++
    }
    if (buf) result.push({ ...seg, t: buf, caps: bufCaps })
  }
  return result
}

type DssSeg = { t: string; lacuna: boolean; uncertain: boolean; supralinear: boolean }

function parseDssMarkers(text: string): DssSeg[] {
  const segs: DssSeg[] = []
  let cur = ''
  let lacuna = false, uncertain = false, supralinear = false

  const flush = (l: boolean, u: boolean, s: boolean) => {
    if (cur) segs.push({ t: cur, lacuna, uncertain, supralinear })
    cur = ''; lacuna = l; uncertain = u; supralinear = s
  }

  let i = 0
  while (i < text.length) {
    const ch = text[i]
    const next = text[i + 1]

    if (ch === '#' || ch === '?') { i++; continue }           // strip noise chars

    if (ch === '(' && next === '^') {                          // (^ opens supralinear+uncertain
      flush(lacuna, true, true)
      i += 2
      if (text[i] === ' ') i++                                 // skip notation space
    } else if (ch === '^' && next === ')') {                   // ^) closes supralinear+uncertain
      if (cur.endsWith(' ')) cur = cur.slice(0, -1)            // trim trailing notation space
      flush(lacuna, false, false)
      i += 2
    } else if (ch === '[') { flush(true,  uncertain, supralinear); i++ }
      else if (ch === ']') { flush(false, uncertain, supralinear); i++ }
      else if (ch === '(') { flush(lacuna, true,  supralinear); i++ }  // bare ( = uncertain
      else if (ch === ')') { flush(lacuna, false, supralinear); i++ }  // bare ) = close uncertain
      else { cur += ch; i++ }
  }
  if (cur) segs.push({ t: cur, lacuna, uncertain, supralinear })
  return segs.filter(s => s.t)
}

function renderKJVPlusTokens(
  tokens: KJVToken[],
  containerStyle: any,
  strongsStyle: any,
  italicStyle: any,
  onStrongsPress: (s: string) => void,
): React.ReactElement {
  return (
    <Text style={containerStyle}>
      {tokens.map((tok, i) => (
        <React.Fragment key={i}>
          <Text style={tok.italic ? italicStyle : undefined}>{tok.word}</Text>
          {tok.strongs?.map((s, si) => (
            <Text key={si} style={strongsStyle} onPress={() => onStrongsPress(s)}> {s}</Text>
          ))}
          <Text> </Text>
        </React.Fragment>
      ))}
    </Text>
  )
}

// ── Inline scripture ref splitter (for early texts) ───────────────────────────
// Splits prose on patterns like "Philippians 1:5", "1 Peter 1:8", "Ephesians 2:8-9"
const INLINE_SCRIPTURE_RE = /(\[\d+\]|[1-3]?\s*[A-Z][a-z]+(?:\s+[A-Za-z]+)?\s+\d+:\d+(?:-\d+)?)/
const INLINE_BOOK_RE = /^([1-3]?\s*[A-Z][a-z]+(?:\s+[A-Za-z]+)?)\s+(\d+):(\d+)/

const BSB_BOOK_ALIASES: Record<string, string> = { Psalm: 'Psalms' }

const INCOMPLETE_DATASET_NOTE: Record<string, string> = {
  LXX:   'Incomplete dataset — Psalms 10–147 and a few other chapters unavailable',
  'LXX+': 'Incomplete dataset — Psalms 10–147 and a few other chapters unavailable',
  A_LXX: 'Incomplete dataset — Psalms unavailable',
}


// ── E_LXX / Brenton reference parser (format: "Mat. 3. 3" or "John 1. 23") ──
// Matches optional number prefix + book abbrev + chapter.verse with dots
const ELXX_REF_RE = /([1-4]\s+)?([A-Z][A-Za-z]+)\.?\s+(\d+)\.\s*(\d+)/g

// Brenton book abbreviation → canonical app book name
// Numbered prefixes (1, 2, 3) are handled separately and prepended
const BRENTON_BASE_BOOK: Record<string, string> = {
  Mat: 'Matthew', Mark: 'Mark', Luke: 'Luke', John: 'John', Acts: 'Acts',
  Rom: 'Romans', Cor: 'Corinthians', Gal: 'Galatians', Eph: 'Ephesians',
  Phil: 'Philippians', Col: 'Colossians', Thes: 'Thessalonians',
  Tim: 'Timothy', Tit: 'Titus', Phlm: 'Philemon', Heb: 'Hebrews',
  Jas: 'James', Pet: 'Peter', Pe: 'Peter',
  Jude: 'Jude', Rev: 'Revelation',
  Gen: 'Genesis', Ex: 'Exodus', Lev: 'Leviticus', Num: 'Numbers',
  Deu: 'Deuteronomy', Dt: 'Deuteronomy', Josh: 'Joshua', Jos: 'Joshua',
  Judg: 'Judges', Ruth: 'Ruth', Sam: 'Samuel', Kings: 'Kings', Chr: 'Chronicles',
  Ezr: 'Ezra', Neh: 'Nehemiah', Est: 'Esther', Job: 'Job',
  Ps: 'Psalms', Psa: 'Psalms', Prov: 'Proverbs', Ecc: 'Ecclesiastes',
  Song: 'Song of Solomon', Is: 'Isaiah', ISAIAH: 'Isaiah', Isa: 'Isaiah',
  Jer: 'Jeremiah', Lam: 'Lamentations', Ezek: 'Ezekiel', Dan: 'Daniel',
  Hos: 'Hosea', Joel: 'Joel', Amos: 'Amos', Obad: 'Obadiah',
  Jon: 'Jonah', Mic: 'Micah', Nah: 'Nahum', Hab: 'Habakkuk',
  Zeph: 'Zephaniah', Hag: 'Haggai', Zech: 'Zechariah', Mal: 'Malachi',
}

// LXX kingdom numbering → Hebrew canonical name
const LXX_KINGDOM_MAP: Record<string, string> = {
  '1 Kingdoms': '1 Samuel', '2 Kingdoms': '2 Samuel',
  '3 Kingdoms': '1 Kings',  '4 Kingdoms': '2 Kings',
}

function parseElxxRef(numPrefix: string | undefined, abbrev: string, ch: string, v: string)
  : { book: string; chapter: number; verse: number } | null {
  const base = BRENTON_BASE_BOOK[abbrev]
  if (!base) return null
  const num = numPrefix?.trim()
  const full = num ? `${num} ${base}` : base
  const canonical = LXX_KINGDOM_MAP[full] ?? full
  if (!BOOK_MAP[canonical]) return null
  return { book: canonical, chapter: parseInt(ch, 10), verse: parseInt(v, 10) }
}

function renderElxxNoteText(
  note: string,
  linkStyle: any,
  onPress: (ref: { book: string; chapter: number; verse: number }) => void,
): React.ReactNode[] {
  const parts: React.ReactNode[] = []
  let last = 0
  const re = new RegExp(ELXX_REF_RE.source, 'g')
  let m: RegExpExecArray | null
  while ((m = re.exec(note)) !== null) {
    if (m.index > last) parts.push(<React.Fragment key={last}>{note.slice(last, m.index)}</React.Fragment>)
    const ref = parseElxxRef(m[1], m[2], m[3], m[4])
    if (ref) {
      parts.push(
        <Text key={m.index} style={linkStyle} onPress={() => onPress(ref)} suppressHighlighting>
          {m[0]}
        </Text>
      )
    } else {
      parts.push(<React.Fragment key={m.index}>{m[0]}</React.Fragment>)
    }
    last = m.index + m[0].length
  }
  if (last < note.length) parts.push(<React.Fragment key={last}>{note.slice(last)}</React.Fragment>)
  return parts
}

function parseBsbRef(raw: string): { book: string; chapter: number; verse: number } | null {
  const s = raw.trim().replace(/^[Ss]ee\s+/, '')
  const m = s.match(INLINE_BOOK_RE)
  if (!m) return null
  const book = BSB_BOOK_ALIASES[m[1].trim()] ?? m[1].trim()
  if (!BOOK_MAP[book]) return null
  return { book, chapter: parseInt(m[2], 10), verse: parseInt(m[3], 10) }
}

// ── VerseRow ──────────────────────────────────────────────

// BSB source text carries scrape artifacts. These are hidden at render only — the DB keeps
// the raw text. In Psalms, a |reftext| span marks where verse 1 begins; everything before it
// is the superscription, which the reader already shows as a separate heading, so we drop the
// prefix along with the marker. Elsewhere a few stray <p>/<b> tags survive; strip those too.
const BSB_VERSE1_MARKER = /^[\s\S]*?<span class=\|reftext\|>[\s\S]*?<\/span>/
function stripBsbMarkup(s: string): string {
  return s.replace(BSB_VERSE1_MARKER, '').replace(/<[^>]*>/g, '')
}

// BSB text carries ". . ." runs marking Greek words folded into the English phrase.
// foldedOn collapses each run to a single ". . ." marker; off removes it (and tidies spacing).
function cleanBsbText(stripped: string, foldedOn: boolean): string {
  let out = stripBsbMarkup(stripped).replace(/(\.[ ]?){3,}/g, foldedOn ? '. . . ' : ' ')
  if (!foldedOn) out = out.replace(/\s+([,;:.!?])/g, '$1')
  return out.replace(/  +/g, ' ').trim()
}

// Reader display variant: clean the source, then convert [x] → {x} italic markers.
function formatBsbText(stripped: string, foldedOn: boolean): string {
  return cleanBsbText(stripped, foldedOn).replace(/\[([^\]0-9][^\]]*)\]/g, '{$1}')
}

const VerseRow = memo(function VerseRow({
  verse, text, isSelected, isMirrorSelected, hlColor, onPress, onWordPress, onFnPress, onBsbFnPress, onElxxNotePress, redLetterOn, book, chapter, footnotes, bsbFootnotes, elxxNotes, compareText, compareLabel, isAnnotated, lazyAnnotation, compareIsAnnotated, lazyCompareAnnotation, onStrongsPress, isDss, dssAllReadings, isHebrew, useHeuristicRedLetter, isEarlyText, onEarlyFnPress, onInlineRefPress, focusMode, crossRefs, onCrossRefPress, onHpPress, isBsb, compareIsBsb, compareBsbFootnotes, bsbFoldedOn = true, otQuoteSpans,
}: {
  verse: number
  text: string
  isSelected: boolean
  isMirrorSelected?: boolean
  hlColor: string | undefined
  onPress: (v: number) => void
  onWordPress: (word: string) => void
  onFnPress: (fn: Footnote) => void
  onBsbFnPress: (fn: BsbFootnote) => void
  onElxxNotePress: (n: ElxxNote) => void
  redLetterOn: boolean
  book: string
  chapter: number
  footnotes?: Footnote[]
  bsbFootnotes?: BsbFootnote[]
  elxxNotes?: ElxxNote[]
  compareText?: string
  compareLabel?: string
  isAnnotated?: boolean
  lazyAnnotation?: boolean
  compareIsAnnotated?: boolean
  lazyCompareAnnotation?: boolean
  onStrongsPress?: (verse: number, strongs: string) => void
  isDss?: boolean
  dssAllReadings?: boolean
  isHebrew?: boolean
  useHeuristicRedLetter?: boolean
  isEarlyText?: boolean
  onEarlyFnPress?: (marker: number) => void
  onInlineRefPress?: (book: string, chapter: number, verse: number) => void
  focusMode?: boolean
  crossRefs?: CrossRef[]
  onCrossRefPress?: (ref: CrossRef) => void
  /** NASB historical-present asterisk tapped */
  onHpPress?: () => void
  isBsb?: boolean
  compareIsBsb?: boolean
  compareBsbFootnotes?: BsbFootnote[]
  bsbFoldedOn?: boolean
  otQuoteSpans?: OtQuoteSpan[]
}) {
  const { colors } = useTheme()
  const { lineHeight } = useLineSpacing()
  const { fontSize } = useFontSize()
  const { fontFamily, fontScope } = useReaderFont()
  const styles = useMemo(() => makeStyles(colors, lineHeight, fontSize, fontFamily, fontScope), [colors, lineHeight, fontSize, fontFamily, fontScope])

  const cleanText = useMemo(() => {
    const stripped = stripUsfm(text)
    if (!isBsb) return stripped
    return formatBsbText(stripped, bsbFoldedOn)
  }, [text, isBsb, bsbFoldedOn])
  const cleanCompareText = useMemo(() => {
    if (!compareText) return null
    const stripped = stripUsfm(compareText)
    if (!compareIsBsb) return stripped
    return formatBsbText(stripped, bsbFoldedOn)
  }, [compareText, compareIsBsb, bsbFoldedOn])
  const hebrewTextStyle = isHebrew ? styles.hebrewText : undefined

  const kjvPlusTokens = useMemo(
    () => isAnnotated ? parseKJVPlus(cleanText, lazyAnnotation) : null,
    [isAnnotated, lazyAnnotation, cleanText],
  )
  const compareKjvTokens = useMemo(
    () => compareIsAnnotated && cleanCompareText ? parseKJVPlus(cleanCompareText, lazyCompareAnnotation) : null,
    [compareIsAnnotated, lazyCompareAnnotation, cleanCompareText],
  )

  // segments and fnByWord are only used in the non-annotated, non-DSS, non-earlyText paths
  const segments = useMemo<Segment[]>(() => {
    if (isAnnotated || isDss || isEarlyText) return []
    const markerSegs = redLetterOn ? (splitByWj(text) ?? splitByWMarkers(text)) : null
    const isRL = redLetterOn && isRedLetter(book, chapter, verse)
    const base = markerSegs
      ?? (isRL && useHeuristicRedLetter ? splitRedLetterVerse(cleanText) : [{ t: cleanText, red: false }])
    let segs = cleanText.includes('{') ? base.flatMap(applyItalics) : base
    if (cleanText.includes('*')) segs = segs.flatMap(splitHistoricalPresent)
    if (otQuoteSpans?.length) {
      for (const span of otQuoteSpans) {
        segs = applyOtQuoteCaps(segs, span.word_start, span.word_end)
      }
    }
    return segs
  }, [isAnnotated, isDss, isEarlyText, text, cleanText, redLetterOn, book, chapter, verse, useHeuristicRedLetter, otQuoteSpans])

  const fnByWord = useMemo(
    () => (!isAnnotated && !isDss && !isEarlyText && footnotes?.length) ? buildFnByWord(cleanText, footnotes) : null,
    [isAnnotated, isDss, isEarlyText, cleanText, footnotes],
  )

  const bsbFnByWord = useMemo(() => {
    if (!bsbFootnotes?.length) return null
    const map = new Map<number, BsbFootnote>()
    for (const fn of bsbFootnotes) {
      if (!map.has(fn.word_index)) map.set(fn.word_index, fn)
    }
    return map
  }, [bsbFootnotes])

  const elxxNoteByWord = useMemo(() => {
    if (!elxxNotes?.length) return null
    const map = new Map<number, ElxxNote>()
    for (const n of elxxNotes) {
      if (!map.has(n.word_index)) map.set(n.word_index, n)
    }
    return map
  }, [elxxNotes])

  // Must be before any early returns to satisfy Rules of Hooks
  const earlyParagraphs = useMemo(
    () => isEarlyText ? text.split(/\n{2,}/).map(para => para.split(INLINE_SCRIPTURE_RE)) : null,
    [isEarlyText, text]
  )

  const compareBsbFnByWord = useMemo(() => {
    if (!compareBsbFootnotes?.length) return null
    const map = new Map<number, BsbFootnote>()
    for (const fn of compareBsbFootnotes) {
      if (!map.has(fn.word_index)) map.set(fn.word_index, fn)
    }
    return map
  }, [compareBsbFootnotes])

  const compareEl = useMemo(() => {
    if (!cleanCompareText) return null
    if (compareKjvTokens) {
      return renderKJVPlusTokens(compareKjvTokens, styles.compareText, styles.strongsNum, styles.italicText, s => onStrongsPress?.(verse, s))
    }
    if (compareBsbFnByWord) {
      // BSB parallel: render word-by-word so [fn] markers can be inserted
      const elems: React.ReactNode[] = []
      let wordIdx = 0
      cleanCompareText.split(/(\s+)/).forEach((tok, i) => {
        if (/^\s+$/.test(tok) || !tok) { elems.push(<React.Fragment key={i}>{tok}</React.Fragment>); return }
        const isItalic = tok.startsWith('{') && tok.endsWith('}')
        const word = isItalic ? tok.slice(1, -1) : tok
        elems.push(<Text key={i} style={isItalic ? styles.italicText : undefined}>{word}</Text>)
        const fn = compareBsbFnByWord.get(wordIdx)
        if (fn) elems.push(
          <Text key={`fn${i}`} style={styles.bsbFnMarker} onPress={() => onBsbFnPress(fn)} suppressHighlighting>[fn]</Text>
        )
        wordIdx++
      })
      return <Text style={styles.compareText}>{elems}</Text>
    }
    return <Text style={styles.compareText}>{cleanCompareText}</Text>
  }, [cleanCompareText, compareKjvTokens, compareBsbFnByWord, styles, verse, onStrongsPress, onBsbFnPress])

  if (isDss) {
    const allReadings = text.split(/\s*׃\s*/).map(s => s.trim()).filter(Boolean)
    const readings = dssAllReadings ? allReadings : allReadings.slice(0, 1)
    return (
      <TouchableOpacity
        activeOpacity={0.7}
        onPress={() => onPress(verse)}
        style={[styles.verseRow, isSelected && styles.verseRowSelected, isMirrorSelected && styles.verseRowMirror, hlColor ? { backgroundColor: getHighlightBg(hlColor) } : undefined]}
      >
        <Text style={styles.verseNum}>{verse}</Text>
        <View style={styles.verseBody}>
          {readings.map((reading, i) => (
            <React.Fragment key={i}>
              {i > 0 && <View style={styles.dssReadingDivider} />}
              <Text style={[styles.verseText, styles.hebrewText, isSelected && styles.verseTextSelected]}>
                {parseDssMarkers(reading).map((seg, j) => {
                  if (seg.lacuna)
                    return <Text key={j} style={styles.dssLacunaText}>{seg.t}</Text>
                  if (seg.supralinear && seg.uncertain)
                    return <Text key={j} style={styles.dssUncertainSupraText}>{seg.t}</Text>
                  if (seg.supralinear)
                    return <Text key={j} style={styles.dssSupralinearText}>{seg.t}</Text>
                  if (seg.uncertain)
                    return <Text key={j} style={styles.dssUncertainText}>{seg.t}</Text>
                  return <Text key={j}>{seg.t}</Text>
                })}
              </Text>
            </React.Fragment>
          ))}
        </View>
      </TouchableOpacity>
    )
  }

  if (isEarlyText && earlyParagraphs) {
    return (
      <TouchableOpacity
        activeOpacity={0.7}
        onPress={() => onPress(verse)}
        style={[styles.verseRow, isSelected && styles.verseRowSelected, isMirrorSelected && styles.verseRowMirror, hlColor ? { backgroundColor: getHighlightBg(hlColor) } : null]}
      >
        <Text style={styles.verseNum}>{verse}</Text>
        <View style={styles.verseBody}>
          {earlyParagraphs.map((parts, pi) => (
            <Text key={pi} style={[styles.verseText, isSelected && styles.verseTextSelected, pi > 0 && styles.earlyTextParagraph]}>
              {parts.map((part, i) => {
                const fnMatch = part.match(/^\[(\d+)\]$/)
                if (fnMatch) {
                  return <Text key={i} style={styles.fnMarker} onPress={() => onEarlyFnPress?.(parseInt(fnMatch[1], 10))} suppressHighlighting>{part}</Text>
                }
                const refMatch = part.match(INLINE_BOOK_RE)
                if (refMatch) {
                  const refBook = refMatch[1].replace(/\s+/g, ' ').trim()
                  const refCh   = parseInt(refMatch[2], 10)
                  const refV    = parseInt(refMatch[3], 10)
                  return (
                    <Text key={i} style={styles.inlineScriptureRef}
                      onPress={() => onInlineRefPress?.(refBook, refCh, refV)}
                      suppressHighlighting>
                      {part}
                    </Text>
                  )
                }
                return <Text key={i}>{part}</Text>
              })}
            </Text>
          ))}
        </View>
      </TouchableOpacity>
    )
  }

  if (isAnnotated) {
    const annotatedText = renderKJVPlusTokens(
      kjvPlusTokens!,
      [styles.verseText, isSelected && styles.verseTextSelected],
      [styles.strongsNum, isSelected && styles.strongsNumSelected],
      styles.italicText,
      s => onStrongsPress?.(verse, s),
    )
    return (
      <TouchableOpacity
        style={[styles.verseRow, isSelected && styles.verseRowSelected, isMirrorSelected && styles.verseRowMirror, hlColor ? { backgroundColor: getHighlightBg(hlColor) } : undefined]}
        activeOpacity={0.7}
        onPress={() => onPress(verse)}
      >
        <Text style={styles.verseNum}>{verse}</Text>
        <View style={styles.verseBody}>
          {compareText ? (
            <View style={styles.verseBodyRow}>
              <View style={styles.comparePrimary}>{annotatedText}</View>
              <View style={styles.compareDivider} />
              <View style={styles.compareSecondary}>
                {!!compareLabel && <Text style={styles.compareLabel}>{compareLabel}</Text>}
                {compareEl}
              </View>
            </View>
          ) : annotatedText}
        </View>
      </TouchableOpacity>
    )
  }

  if (isSelected) {
    const tagged: TaggedWord[] = segments.flatMap(seg =>
      seg.t.trim().split(/\s+/).filter(Boolean).map(w => ({ w, red: seg.red, italic: seg.italic, caps: seg.caps, hp: seg.hp }))
    )
    const elems: React.ReactNode[] = []
    tagged.forEach((tw, i) => {
      const wordIdx = i + 1
      const hasSpace = i < tagged.length - 1
      if (tw.hp) {
        elems.push(
          <Text key={`w${i}`} onPress={onHpPress} suppressHighlighting style={[styles.verseText, styles.verseTextSelected, styles.hpMarker]}>*</Text>
        )
        return
      }
      elems.push(
        <Text key={`w${i}`} onPress={() => onWordPress(tw.w)} suppressHighlighting
          style={[styles.verseText, hebrewTextStyle, styles.verseTextSelected, tw.red ? styles.redLetterSelected : undefined, tw.italic ? styles.italicText : undefined, tw.caps ? styles.capsText : undefined]}>
          {tw.w}{hasSpace ? ' ' : ''}
        </Text>
      )
      const fn = fnByWord?.get(wordIdx)
      if (fn) elems.push(
        <Text key={`fn${i}`} onPress={() => onFnPress(fn)} suppressHighlighting style={[styles.fnMarker, styles.fnMarkerSelected]}>
          {`[${fn.marker}]`}{' '}
        </Text>
      )
      const bsbFn = bsbFnByWord?.get(i)
      if (bsbFn) elems.push(
        <Text key={`bfn${i}`} onPress={() => onBsbFnPress(bsbFn)} suppressHighlighting style={[styles.bsbFnMarker, styles.fnMarkerSelected]}>[fn]</Text>
      )
      const elxxN = elxxNoteByWord?.get(i)
      if (elxxN) elems.push(
        <Text key={`efn${i}`} onPress={() => onElxxNotePress(elxxN)} suppressHighlighting style={[styles.bsbFnMarker, styles.fnMarkerSelected]}>[fn]</Text>
      )
    })
    // Use View+flexWrap instead of Text parent so each word is a bounded flex item.
    // Text onPress inside a Text parent uses line-metric hit areas on Android, causing
    // taps below the last line to fire the last word's handler instead of deselecting.
    const wordWrapStyle = [styles.verseWordWrap, isHebrew && { direction: 'rtl' as const }]
    return (
      <TouchableOpacity
        activeOpacity={0.7}
        onPress={() => onPress(verse)}
        style={[styles.verseRow, styles.verseRowSelected, hlColor ? { backgroundColor: getHighlightBg(hlColor) } : null]}
      >
        <Text style={styles.verseNum}>
          {verse}
          {crossRefs?.length ? <Text onPress={() => onCrossRefPress?.(crossRefs![0])} suppressHighlighting style={styles.crossRefMarker}> †</Text> : null}
        </Text>
        <View style={styles.verseBody}>
          {compareText ? (
            <View style={styles.verseBodyRow}>
              <View style={styles.comparePrimary}>
                <View style={wordWrapStyle}>{elems}</View>
              </View>
              <View style={styles.compareDivider} />
              <View style={styles.compareSecondary}>
                {!!compareLabel && <Text style={styles.compareLabel}>{compareLabel}</Text>}
                {compareEl}
              </View>
            </View>
          ) : (
            <View style={wordWrapStyle}>{elems}</View>
          )}
        </View>
      </TouchableOpacity>
    )
  }

  // Non-selected: fast path if no footnotes
  const useFocus = focusMode && !isHebrew && !isAnnotated
  if (!fnByWord && !bsbFnByWord?.size && !elxxNoteByWord?.size) {
    return (
      <TouchableOpacity
        activeOpacity={0.7}
        onPress={() => onPress(verse)}
        style={[styles.verseRow, isSelected && styles.verseRowSelected, isMirrorSelected && styles.verseRowMirror, hlColor ? { backgroundColor: getHighlightBg(hlColor) } : null]}
      >
        <Text style={styles.verseNum}>
          {verse}
          {crossRefs?.length ? <Text onPress={() => onCrossRefPress?.(crossRefs![0])} suppressHighlighting style={styles.crossRefMarker}> †</Text> : null}
        </Text>
        <View style={styles.verseBody}>
          {compareText ? (
            <View style={styles.verseBodyRow}>
              <View style={styles.comparePrimary}>
                {useFocus ? (
                  <Text style={styles.verseText}>{renderFocusSegments(segments, styles)}</Text>
                ) : segments.length === 1 && !segments[0].red && !segments[0].italic ? (
                  <Text style={[styles.verseText, hebrewTextStyle]}>{segments[0].t}</Text>
                ) : (
                  <Text style={[styles.verseText, hebrewTextStyle]}>
                    {segments.map((seg, i) => (
                      <Text key={i} onPress={seg.hp ? onHpPress : undefined} suppressHighlighting={seg.hp} style={[seg.red ? styles.redLetterText : undefined, seg.italic ? styles.italicText : undefined, seg.caps ? styles.capsText : undefined, seg.hp ? styles.hpMarker : undefined]}>{seg.t}</Text>
                    ))}
                  </Text>
                )}
              </View>
              <View style={styles.compareDivider} />
              <View style={styles.compareSecondary}>
                {!!compareLabel && <Text style={styles.compareLabel}>{compareLabel}</Text>}
                {compareEl}
              </View>
            </View>
          ) : useFocus ? (
            <Text style={styles.verseText}>{renderFocusSegments(segments, styles)}</Text>
          ) : segments.length === 1 && !segments[0].red && !segments[0].italic ? (
            <Text style={[styles.verseText, hebrewTextStyle]}>{segments[0].t}</Text>
          ) : (
            <Text style={[styles.verseText, hebrewTextStyle]}>
              {segments.map((seg, i) => (
                <Text key={i} onPress={seg.hp ? onHpPress : undefined} suppressHighlighting={seg.hp} style={[seg.red ? styles.redLetterText : undefined, seg.italic ? styles.italicText : undefined, seg.caps ? styles.capsText : undefined, seg.hp ? styles.hpMarker : undefined]}>{seg.t}</Text>
              ))}
            </Text>
          )}
        </View>
      </TouchableOpacity>
    )
  }

  // Non-selected with footnote markers
  let wordIdx = 0
  const elems: React.ReactNode[] = []
  segments.forEach((seg, si) => {
    seg.t.split(/(\s+)/).forEach((token, ti) => {
      const key = `${si}-${ti}`
      if (/^\s+$/.test(token) || token === '') {
        elems.push(<Text key={key}>{token}</Text>)
        return
      }
      if (seg.hp) {  // NASB "*" marker: not a word, so footnote positions stay aligned
        elems.push(<Text key={key} onPress={onHpPress} suppressHighlighting style={styles.hpMarker}>{token}</Text>)
        return
      }
      wordIdx++
      const segStyle = [seg.red ? styles.redLetterText : undefined, seg.italic ? styles.italicText : undefined, seg.caps ? styles.capsText : undefined]
      if (useFocus) {
        const [bold, rest] = focusSplit(token)
        elems.push(
          rest
            ? <Text key={key}><Text style={[...segStyle, styles.focusBold]}>{bold}</Text><Text style={segStyle}>{rest}</Text></Text>
            : <Text key={key} style={segStyle}>{bold}</Text>
        )
      } else {
        elems.push(<Text key={key} style={segStyle}>{token}</Text>)
      }
      const fn = fnByWord?.get(wordIdx)
      if (fn) elems.push(
        <Text key={`fn-${key}`} onPress={() => onFnPress(fn)} suppressHighlighting style={styles.fnMarker}>
          {`[${fn.marker}]`}
        </Text>
      )
      const bsbFn = bsbFnByWord?.get(wordIdx - 1)
      if (bsbFn) elems.push(
        <Text key={`bfn-${key}`} onPress={() => onBsbFnPress(bsbFn)} suppressHighlighting style={styles.bsbFnMarker}>[fn]</Text>
      )
      const elxxN = elxxNoteByWord?.get(wordIdx - 1)
      if (elxxN) elems.push(
        <Text key={`efn-${key}`} onPress={() => onElxxNotePress(elxxN)} suppressHighlighting style={styles.bsbFnMarker}>[fn]</Text>
      )
    })
  })
  return (
    <TouchableOpacity
      activeOpacity={0.7}
      onPress={() => onPress(verse)}
      style={[styles.verseRow, isSelected && styles.verseRowSelected, isMirrorSelected && styles.verseRowMirror, hlColor ? { backgroundColor: getHighlightBg(hlColor) } : null]}
    >
      <Text style={styles.verseNum}>
        {verse}
        {crossRefs?.length ? <Text onPress={() => onCrossRefPress?.(crossRefs![0])} suppressHighlighting style={styles.crossRefMarker}> †</Text> : null}
      </Text>
      <View style={styles.verseBody}>
        {compareText ? (
          <View style={styles.verseBodyRow}>
            <View style={styles.comparePrimary}>
              <Text style={[styles.verseText, hebrewTextStyle]}>{elems}</Text>
            </View>
            <View style={styles.compareDivider} />
            <View style={styles.compareSecondary}>
              <Text style={styles.compareLabel}>{compareLabel}</Text>
              {compareEl}
            </View>
          </View>
        ) : (
          <Text style={[styles.verseText, hebrewTextStyle]}>{elems}</Text>
        )}
      </View>
    </TouchableOpacity>
  )
})

// ── Verse stepper ─────────────────────────────────────────

function VerseStepper({ value, min, max, onChange, label, colors }: {
  value: number; min: number; max: number
  onChange: (v: number) => void; label: string; colors: ThemeColors
}) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 8, gap: 12 }}>
      <Text style={{ fontSize: 12, fontWeight: '600', color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.6, flex: 1 }}>{label}</Text>
      <TouchableOpacity
        onPress={() => onChange(Math.max(min, value - 1))}
        activeOpacity={0.7}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        style={{ width: 32, height: 32, borderRadius: 8, backgroundColor: colors.bgTertiary, alignItems: 'center', justifyContent: 'center' }}
      >
        <Text style={{ fontSize: 20, lineHeight: 24, color: value <= min ? colors.textMuted : colors.textPrimary, fontWeight: '300' }}>−</Text>
      </TouchableOpacity>
      <Text style={{ fontSize: 18, fontWeight: '700', color: colors.textPrimary, minWidth: 28, textAlign: 'center' }}>{value}</Text>
      <TouchableOpacity
        onPress={() => onChange(Math.min(max, value + 1))}
        activeOpacity={0.7}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        style={{ width: 32, height: 32, borderRadius: 8, backgroundColor: colors.bgTertiary, alignItems: 'center', justifyContent: 'center' }}
      >
        <Text style={{ fontSize: 20, lineHeight: 24, color: value >= max ? colors.textMuted : colors.textPrimary, fontWeight: '300' }}>+</Text>
      </TouchableOpacity>
    </View>
  )
}

const stripMarkers = (t: string) => t.replace(/[{}]/g, '')

const ALPHA_RE = /[a-zA-Z]/

// Bionic Reading-style: bold the first ~60% of each word's letters
function focusSplit(word: string): [string, string] {
  let letterCount = 0
  for (let i = 0; i < word.length; i++)
    if (ALPHA_RE.test(word[i])) letterCount++
  if (letterCount < 3) return [word, '']
  const boldCount = Math.ceil(letterCount * 0.6)
  let seen = 0
  for (let i = 0; i < word.length; i++) {
    if (ALPHA_RE.test(word[i])) seen++
    if (seen === boldCount) return [word.slice(0, i + 1), word.slice(i + 1)]
  }
  return [word, '']
}

function renderFocusSegments(segments: Segment[], styles: ReturnType<typeof makeStyles>): React.ReactNode[] {
  return segments.flatMap((seg, si) => {
    const segStyle = [seg.red ? styles.redLetterText : undefined, seg.italic ? styles.italicText : undefined, seg.caps ? styles.capsText : undefined, seg.hp ? styles.hpMarker : undefined]
    return seg.t.split(/(\s+)/).map((token, ti) => {
      const key = `f${si}-${ti}`
      if (/^\s+$/.test(token) || !token) return <React.Fragment key={key}>{token}</React.Fragment>
      const [bold, rest] = focusSplit(token)
      return rest
        ? <Text key={key}><Text style={[segStyle, styles.focusBold]}>{bold}</Text><Text style={segStyle}>{rest}</Text></Text>
        : <Text key={key} style={segStyle}>{bold}</Text>
    })
  })
}

// ── Share range modal ─────────────────────────────────────

function ShareModal({
  visible, onClose, book, chapter, verses, anchorVerse, translation, bsbFoldedOn = true,
}: {
  visible: boolean; onClose: () => void; book: string; chapter: number
  verses: BibleVerse[]; anchorVerse: number; translation: string; bsbFoldedOn?: boolean
}) {
  const { colors } = useTheme()
  const { bottom } = useSafeAreaInsets()
  const modal = useMemo(() => makeModal(colors), [colors])
  const [fromVerse, setFromVerse] = useState(anchorVerse)
  const [toVerse, setToVerse]     = useState(anchorVerse)

  useEffect(() => {
    if (visible) { setFromVerse(anchorVerse); setToVerse(anchorVerse) }
  }, [visible, anchorVerse])

  const maxVerse = verses.length > 0 ? verses[verses.length - 1].verse : 1

  const setFrom = useCallback((v: number) => { setFromVerse(v); if (v > toVerse) setToVerse(v) }, [toVerse])
  const setTo   = useCallback((v: number) => { setToVerse(v);   if (v < fromVerse) setFromVerse(v) }, [fromVerse])

  const rangeVerses = verses.filter(v => v.verse >= fromVerse && v.verse <= toVerse)
  const refLabel = fromVerse === toVerse
    ? t('ref.verse', { book: bookLabel(book), chapter, verse: fromVerse })
    : t('ref.range', { book: bookLabel(book), chapter, from: fromVerse, to: toVerse })

  const body = useMemo(
    () => rangeVerses
      .map(v => {
        let t = stripMarkers(stripUsfm(v.text)).replace(/¶\s*/g, '')
        // Copy text isn't rendered through the italic-brace renderer, so fold the ". . ."
        // markers (matching the reader's toggle) but keep the [x] brackets as-is.
        if (translation === 'BSB') t = cleanBsbText(t, bsbFoldedOn)
        return fromVerse === toVerse ? t : `[${v.verse}] ${t}`
      })
      .join(' '),
    [rangeVerses, fromVerse, toVerse, translation, bsbFoldedOn],
  )

  // Crossway only needs the short "(ESV)" at the end of a quotation in non-salable
  // media (messages, notes, bulletins) — the full notice is for publications, and
  // stays under the chapter in the reader. Share drops the translation label, so
  // without this an ESV quote would leave the app with no attribution at all.
  // Same short-form attribution for the API.Bible translations (NASB, NKJV).
  const isApi = API_TRANSLATIONS.has(translation as Translation)
  const esvNotice = isApi ? ` (${translation})` : ''
  const doShare = async () => { onClose(); await Share.share({ message: `${refLabel} — ${body}${esvNotice}` }) }
  const doCopy  = async () => {
    // "(ESV)" already names the translation, so skip the usual label rather than repeat it.
    await Clipboard.setStringAsync(`${refLabel}${isApi ? '' : ` ${translation}`} — ${body}${esvNotice}`)
    onClose()
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={modal.overlay}>
        <View style={[modal.shareSheet, { paddingBottom: Math.max(24, 12 + bottom) }]}>
          <Text style={modal.title}>{t('reader.share.title')}</Text>
          <VerseStepper min={1} max={maxVerse} value={fromVerse} onChange={setFrom} label={t('reader.share.from')} colors={colors} />
          <VerseStepper min={1} max={maxVerse} value={toVerse}   onChange={setTo}   label={t('reader.share.to')}   colors={colors} />
          <ScrollView style={modal.sharePreview} contentContainerStyle={{ padding: 12 }}>
            <Text style={modal.previewRef}>{refLabel}</Text>
            {rangeVerses.map(v => (
              <Text key={v.verse} style={modal.previewText}>
                {fromVerse !== toVerse && <Text style={modal.previewNum}>[{v.verse}] </Text>}
                {stripMarkers(stripUsfm(v.text)).replace(/¶\s*/g, '')}{' '}
              </Text>
            ))}
          </ScrollView>
          <View style={modal.shareBtnRow}>
            <TouchableOpacity style={modal.cancelBtn} onPress={onClose} activeOpacity={0.7}>
              <Text style={modal.cancelLabel}>{t('common.cancel')}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={modal.copyBtn} onPress={doCopy} activeOpacity={0.7}>
              <Ionicons name="copy-outline" size={15} color={colors.accent} />
              <Text style={modal.copyLabel}>{t('common.copy')}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={modal.shareBtn} onPress={doShare} activeOpacity={0.7}>
              <Ionicons name="share-outline" size={15} color={colors.bgPrimary} />
              <Text style={modal.shareLabel}>{t('common.share')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  )
}

// ── Concordance modal ─────────────────────────────────────

function ConcordanceModal({
  visible, word, results, loading, onClose, onNavigate,
}: {
  visible: boolean
  word: string
  results: ConcordanceResult[]
  loading: boolean
  onClose: () => void
  onNavigate: (book: string, chapter: number, verse: number) => void
}) {
  const { colors } = useTheme()
  const conc = useMemo(() => makeConc(colors), [colors])
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={conc.overlay}>
        <View style={conc.sheet}>
          <View style={conc.header}>
            <View>
              <Text style={conc.word}>"{word}"</Text>
              {!loading && (
                <Text style={conc.count}>
                  {results.length === 300
                    ? 'Showing first 300 matches'
                    : `${results.length} verse${results.length !== 1 ? 's' : ''}`}
                </Text>
              )}
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Ionicons name="close" size={22} color={colors.textMuted} />
            </TouchableOpacity>
          </View>

          {loading ? (
            <ActivityIndicator color={colors.accent} style={{ marginVertical: 40 }} />
          ) : results.length === 0 ? (
            <Text style={conc.empty}>No results found</Text>
          ) : (
            <FlatList
              data={results}
              keyExtractor={item => `${item.book}-${item.chapter}-${item.verse}`}
              contentContainerStyle={{ paddingBottom: 24 }}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={conc.row}
                  onPress={() => { onClose(); onNavigate(item.book, item.chapter, item.verse) }}
                  activeOpacity={0.7}
                >
                  <Text style={conc.ref}>{item.book} {item.chapter}:{item.verse}</Text>
                  <Text style={conc.text} numberOfLines={2}>{stripUsfm(item.text)}</Text>
                </TouchableOpacity>
              )}
              ItemSeparatorComponent={() => <View style={conc.separator} />}
            />
          )}
        </View>
      </View>
    </Modal>
  )
}

// ── Strongs modal ─────────────────────────────────────────

function StrongsModal({
  visible, entry, loading, concordanceCount, concordanceLoading, wordTranslit, onClose, onGoToWords, onSeeOccurrences, onSeeTranslations,
}: {
  visible: boolean
  entry: StrongsEntry | null
  loading: boolean
  concordanceCount: number
  concordanceLoading: boolean
  wordTranslit: string
  onClose: () => void
  onGoToWords: () => void
  onSeeOccurrences: () => void
  onSeeTranslations: () => void
}) {
  const { colors } = useTheme()
  const { bottom } = useSafeAreaInsets()
  const conc = useMemo(() => makeConc(colors), [colors])
  const occLabel = concordanceLoading
    ? '…'
    : `${concordanceCount} occurrence${concordanceCount !== 1 ? 's' : ''}`
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={conc.overlay}>
        <View style={[conc.sheet, { paddingBottom: Math.max(12, 6 + bottom) }]}>
          <View style={conc.header}>
            {entry
              ? <View style={{ flex: 1 }}>
                  <Text style={conc.word}>{entry.lemma}  {entry.number}</Text>
                  {(entry.translit || entry.pronunciation || wordTranslit) && (
                    <Text style={conc.pronun}>
                      {[entry.translit || wordTranslit, entry.pronunciation].filter(Boolean).join('  ·  ')}
                    </Text>
                  )}
                  <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4 }}>
                    <TouchableOpacity
                      onPress={onSeeOccurrences}
                      activeOpacity={0.7}
                      style={conc.occBtn}
                    >
                      <Text style={conc.occBtnLabel}>{occLabel} →</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              : <Text style={conc.word}>{loading ? 'Loading…' : 'Not found'}</Text>
            }
            <TouchableOpacity onPress={onClose} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Ionicons name="close" size={22} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
          {loading
            ? <ActivityIndicator color={colors.accent} style={{ marginVertical: 32 }} />
            : entry
              ? <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 16 }}>
                  <Text style={conc.text}>{entry.definition}</Text>
                  {!!entry.kjv_usage && (
                    <Text style={[conc.count, { marginTop: 12 }]}>KJV: {entry.kjv_usage}</Text>
                  )}
                </ScrollView>
              : null
          }
          {!loading && entry && (
            <View style={{ gap: 8, paddingBottom: 8 }}>
              <TouchableOpacity style={conc.transBtn} onPress={onSeeTranslations} activeOpacity={0.7}>
                <Ionicons name="git-branch-outline" size={15} color={colors.accent} />
                <Text style={conc.transBtnLabel}>See uses / translations</Text>
              </TouchableOpacity>
              <TouchableOpacity style={conc.goToWordsBtn} onPress={onGoToWords} activeOpacity={0.7}>
                <Ionicons name="language-outline" size={15} color={colors.bgPrimary} />
                <Text style={conc.goToWordsBtnLabel}>Open in Word Study</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </View>
    </Modal>
  )
}

// ── DSS Key modal ─────────────────────────────────────────

const BSB_KEY_ENTRIES: KeyEntry[] = [
  { id: 'fold', label: '. . .', desc: 'One or more Greek words folded into the surrounding English phrase — shown for transparency' },
  { label: 'italic text', desc: 'Supplied word not present in the original — added for English readability' },
  { label: '[fn]', desc: 'Tap to view a translator footnote for that word' },
]

type KeyEntry = { id?: string; label: string; desc: string; color?: string; small?: boolean; toggle?: boolean; onToggle?: () => void }

function KeyModal({ visible, onClose, title, entries, footer }: {
  visible: boolean
  onClose: () => void
  title: string
  entries: KeyEntry[]
  footer: string
}) {
  const { colors } = useTheme()
  const { bottom } = useSafeAreaInsets()
  const conc = useMemo(() => makeConc(colors), [colors])
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={conc.overlay}>
        <View style={[conc.sheet, { paddingBottom: Math.max(24, 12 + bottom) }]}>
          <View style={conc.header}>
            <Text style={conc.word}>{title}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Ionicons name="close" size={22} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
          <View style={{ paddingHorizontal: 20, paddingTop: 8, gap: 16 }}>
            {entries.map(entry => (
              <View key={entry.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: entry.color ?? colors.textPrimary, opacity: entry.color ? 1 : 0.9 }} />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: entry.small ? 11 : 14, fontWeight: '700', color: entry.color ?? colors.textPrimary }}>
                    {entry.label}
                  </Text>
                  <Text style={{ fontSize: 13, color: colors.textMuted, marginTop: 2 }}>{entry.desc}</Text>
                </View>
                {entry.onToggle && (
                  <TouchableOpacity
                    onPress={entry.onToggle}
                    activeOpacity={0.8}
                    style={{
                      width: 44, height: 26, borderRadius: 13, justifyContent: 'center', paddingHorizontal: 3,
                      borderWidth: 1,
                      backgroundColor: entry.toggle ? colors.accent : colors.bgTertiary,
                      borderColor: entry.toggle ? colors.accent : colors.border,
                    }}
                  >
                    <View style={{
                      width: 18, height: 18, borderRadius: 9,
                      backgroundColor: entry.toggle ? '#fff' : colors.textMuted,
                      alignSelf: entry.toggle ? 'flex-end' : 'flex-start',
                    }} />
                  </TouchableOpacity>
                )}
              </View>
            ))}
            <Text style={{ fontSize: 12, color: colors.textMuted, fontStyle: 'italic', marginTop: 4 }}>{footer}</Text>
          </View>
        </View>
      </View>
    </Modal>
  )
}

const DSS_KEY_ENTRIES: KeyEntry[] = [
  { label: 'Normal text',              desc: 'Clearly preserved consonants' },
  { label: 'Reconstructed',           desc: 'Lacuna — letters restored by scholars from context', color: '#808080', small: true },
  { label: 'Uncertain',               desc: 'Letter is readable but not fully certain in the manuscript', color: '#5B9BD5' },
  { label: 'Supralinear',             desc: 'Added above the main line — scribal correction or insertion (shown smaller)', small: true },
  { label: 'Uncertain + supralinear', desc: 'Both unclear and written above the line (shown smaller, in blue)', color: '#5B9BD5', small: true },
]

// ── Early text scripture refs section ────────────────────────────────────────

function shortEarlyRef(r: EarlyTextRef) {
  return `${abbrevBook(r.ref_book)} ${r.ref_chapter}:${r.ref_verse}`
}

const RefChips = memo(function RefChips({
  list, accent, onPress,
}: {
  list: EarlyTextRef[]
  accent: string
  onPress: (book: string, chapter: number, verse: number) => void
}) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
      {list.map((r, i) => (
        <TouchableOpacity
          key={i}
          onPress={() => onPress(r.ref_book, r.ref_chapter, r.ref_verse)}
          style={{
            paddingHorizontal: 8, paddingVertical: 3,
            borderRadius: 10, borderWidth: 1, borderColor: accent,
          }}
        >
          <Text style={{ fontSize: 12, color: accent, fontWeight: '600' }}>{shortEarlyRef(r)}</Text>
        </TouchableOpacity>
      ))}
    </View>
  )
})

const EarlyRefsSection = memo(function EarlyRefsSection({
  refs, colors, onPress,
}: {
  refs: EarlyTextRef[]
  colors: ThemeColors
  onPress: (book: string, chapter: number, verse: number) => void
}) {
  const quotes    = refs.filter(r => r.ref_type === 'quote')
  const allusions = refs.filter(r => r.ref_type === 'allusion')

  return (
    <View style={{
      marginHorizontal: 16, marginTop: 20, marginBottom: 8,
      paddingTop: 14, borderTopWidth: 1, borderTopColor: colors.border,
    }}>
      <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textMuted, letterSpacing: 0.8, marginBottom: 6 }}>
        SCRIPTURE REFERENCES
      </Text>
      {quotes.length > 0 && (
        <View style={{ marginBottom: 10 }}>
          <Text style={{ fontSize: 11, color: colors.textMuted, marginBottom: 2 }}>Quotes</Text>
          <RefChips list={quotes} accent={colors.accent} onPress={onPress} />
        </View>
      )}
      {allusions.length > 0 && (
        <View>
          <Text style={{ fontSize: 11, color: colors.textMuted, marginBottom: 2 }}>Allusions</Text>
          <RefChips list={allusions} accent={colors.textSecondary} onPress={onPress} />
        </View>
      )}
    </View>
  )
})

// ── Prose chapter (reading mode) ──────────────────────────

// Splits "{word}" KJV italic markers into segments for inline italic rendering
function parseItalicSegments(text: string): { t: string; italic: boolean }[] {
  const segs: { t: string; italic: boolean }[] = []
  let i = 0
  while (i < text.length) {
    const open = text.indexOf('{', i)
    if (open === -1) { segs.push({ t: text.slice(i), italic: false }); break }
    if (open > i) segs.push({ t: text.slice(i, open), italic: false })
    const close = text.indexOf('}', open + 1)
    if (close === -1) { segs.push({ t: text.slice(open), italic: false }); break }
    segs.push({ t: text.slice(open + 1, close), italic: true })
    i = close + 1
  }
  return segs.filter(s => s.t.length > 0)
}

function ProseChapter({
  verses,
  fontSize,
  lineHeight,
  fontFamily,
  colors,
  bottomInset,
  footer,
}: {
  verses: BibleVerse[]
  fontSize: number
  lineHeight: number
  fontFamily?: string
  colors: ThemeColors
  bottomInset: number
  footer?: React.ReactNode
}) {
  // Build paragraph groups and pre-clean text once per verses change
  type ProseVerse = { verse: number; segs: { t: string; italic: boolean }[] }
  const paragraphs = useMemo(() => {
    const groups: ProseVerse[][] = []
    let current: ProseVerse[] = []
    for (const v of verses) {
      const isParagraphBreak = v.text.startsWith('¶')
      if (isParagraphBreak && current.length > 0) { groups.push(current); current = [] }
      const cleaned = stripUsfm(v.text.replace(/^¶\s*/, ''))
      current.push({ verse: v.verse, segs: parseItalicSegments(cleaned) })
    }
    if (current.length > 0) groups.push(current)
    return groups
  }, [verses])

  const proseStyle: TextStyle = { fontSize, lineHeight, color: colors.textPrimary, fontFamily }
  const italicStyle: TextStyle = { fontStyle: 'italic' }

  return (
    <ScrollView
      contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 20, paddingBottom: Math.max(40, 20 + bottomInset) }}
      showsVerticalScrollIndicator={false}
    >
      {paragraphs.map((group, gi) => (
        <Text key={gi} style={[proseStyle, gi > 0 && { marginTop: lineHeight * 0.9 }]}>
          {group.map((v, vi) => (
            <Text key={v.verse}>
              {v.segs.map((seg, si) => (
                <Text key={si} style={seg.italic ? italicStyle : undefined}>{seg.t}</Text>
              ))}
              {vi < group.length - 1 && <Text> </Text>}
            </Text>
          ))}
        </Text>
      ))}
      {footer}
    </ScrollView>
  )
}

// ── Reader screen ─────────────────────────────────────────

export default function ReaderScreen({ navigation, route }: Props) {
  const { colors } = useTheme()
  const { bottom: bottomInset } = useSafeAreaInsets()
  const { lineHeight } = useLineSpacing()
  const { fontSize, setFontSize } = useFontSize()
  const { fontFamily, fontScope } = useReaderFont()
  const styles = useMemo(() => makeStyles(colors, lineHeight, fontSize, fontFamily, fontScope), [colors, lineHeight, fontSize, fontFamily, fontScope])
  const modal = useMemo(() => makeModal(colors), [colors])
  const noteModal = useMemo(() => makeNoteModal(colors), [colors])

  const fontSizeRef = useRef(fontSize)
  fontSizeRef.current = fontSize
  const pinchBaseSizeRef = useRef(fontSize)
  const pinchGesture = useMemo(() =>
    Gesture.Pinch()
      .runOnJS(true)
      .onBegin(() => { pinchBaseSizeRef.current = fontSizeRef.current })
      .onUpdate(e => {
        const next = Math.round(
          Math.max(FONT_SIZE_MIN, Math.min(FONT_SIZE_MAX, pinchBaseSizeRef.current * e.scale))
        )
        if (next !== fontSizeRef.current) setFontSize(next)
      }),
    [setFontSize]
  )

  const db = useSQLiteContext()
  const userDb = useUserDb()
  const { setSelected } = useSelectedVerse()
  const { translation, setTranslation } = useTranslation()
  const { canon, deuteroText } = useCanon()
  const { showFab, openTutorial } = useOnboarding()
  const { redLetterOn, toggleRedLetter } = useRedLetter()
  const { focusMode } = useFocusMode()
  const { readingMode } = useReadingMode()
  const { otQuoteCapsOn } = useOtQuoteCaps()
  const { isInstalled, installedReady, getPackDb, packForContent } = usePacks()
  const loadChapter = useChapterText()
  const { esvKey, esvKeyReady } = useEsvKey()
  // The key only affects the ESV, but esvKeyReady flips shortly after mount for everyone.
  // Depending on it directly would re-run the chapter load — and re-query SQLite — once
  // on every cold start for every reader. Collapsing to a constant off-ESV avoids that.
  const esvDep = translation === 'ESV' ? `${esvKeyReady}:${esvKey}` : ''
  const packDbRef = useRef<import('expo-sqlite').SQLiteDatabase | null>(null)
  const [isOnlineMode, setIsOnlineMode] = useState(false)
  // Increments each time packDbRef is set — triggers chapter reload when pack DB becomes ready
  const [packDbVersion, setPackDbVersion] = useState(0)
  const { spaceSaverOn, chromeHidden, setChromeHidden } = useSpaceSaver()
  const footerSlideAnim = useRef(new Animated.Value(0)).current
  const [footerHeight, setFooterHeight] = useState(60)
  const lastScrollY = useRef(0)
  const chromeHiddenRef = useRef(chromeHidden)
  const spaceSaverOnRef = useRef(spaceSaverOn)
  chromeHiddenRef.current = chromeHidden
  spaceSaverOnRef.current = spaceSaverOn
  const [verses, setVerses] = useState<BibleVerse[]>([])
  const [prefaceData, setPrefaceData] = useState<BookPreface | null>(null)
  const [loading, setLoading] = useState(true)
  const [listKey, setListKey] = useState('verses')
  const [loadError, setLoadError] = useState<string | null>(null)
  // A missing/rejected ESV key isn't really an error — it's an unfinished setup,
  // so it gets a "set this up" panel rather than red error text.
  const [esvNeedsSetup, setEsvNeedsSetup] = useState(false)
  const [esvSetupOpen, setEsvSetupOpen] = useState(false)
  const handleLoadError = useCallback((e: any) => {
    if (e instanceof EsvError && e.needsKey) {
      setEsvNeedsSetup(true)
      setLoadError(null)
    } else {
      setLoadError(String(e?.message ?? e))
    }
  }, [])
  const [selectedVerse, setSelectedVerse] = useState<number | null>(null)
  const [bookmarked, setBookmarked] = useState(false)
  const [shareModalOpen, setShareModalOpen] = useState(false)
  const [translationPickerOpen, setTranslationPickerOpen] = useState(false)
  const [transPickerTab, setTransPickerTab] = useState<'primary' | 'parallel' | 'split'>('primary')
  const [notesOpen, setNotesOpen] = useState(false)
  const [noteText, setNoteText] = useState('')
  const [noteSaved, setNoteSaved] = useState('')
  const noteSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Highlights: verse number → color key
  const [highlights, setHighlights] = useState<Record<number, string>>({})
  const [showColorPicker, setShowColorPicker] = useState(false)

  const [footnotesByVerse, setFootnotesByVerse] = useState<Map<number, Footnote[]>>(new Map())
  const [bsbFnsByVerse, setBsbFnsByVerse] = useState<Map<number, BsbFootnote[]>>(new Map())
  const [elxxNotesByVerse, setElxxNotesByVerse] = useState<Map<number, ElxxNote[]>>(new Map())
  const [compareBsbFnsByVerse, setCompareBsbFnsByVerse] = useState<Map<number, BsbFootnote[]>>(new Map())
  const [otQuoteSpansByVerse, setOtQuoteSpansByVerse] = useState<Map<number, OtQuoteSpan[]>>(new Map())
  const [crossRefsByVerse, setCrossRefsByVerse] = useState<Map<number, CrossRef[]>>(new Map())
  const [splitCrossRefsByVerse, setSplitCrossRefsByVerse] = useState<Map<number, CrossRef[]>>(new Map())
  const [activeFn, setActiveFn] = useState<Footnote | null>(null)
  const [hpNoteOpen, setHpNoteOpen] = useState(false)
  const openHpNote = useCallback(() => setHpNoteOpen(true), [])
  const [activeBsbFn, setActiveBsbFn] = useState<BsbFootnote | null>(null)
  const [activeElxxNote, setActiveElxxNote] = useState<ElxxNote | null>(null)
  const [activeCrossRef, setActiveCrossRef] = useState<CrossRef | null>(null)
  const [scripturePreview, setScripturePreview] = useState<{ book: string; chapter: number; verse: number; preloadedText?: string; chapterVerses?: { verse: number; text: string }[] } | null>(null)
  const earlyFnMapRef = useRef(new Map<number, string>())
  const [earlyRefs, setEarlyRefs] = useState<EarlyTextRef[]>([])
  const [psalmHeading, setPsalmHeading] = useState<string | null>(null)
  const { compareTrans, setCompareTrans, parallelOn, setParallelOn } = useParallelTranslation()
  const [compareMap, setCompareMap] = useState<Map<number, string>>(new Map())

  // Split passage state
  const [splitOn, setSplitOn]                 = useState(false)
  const [splitBook, setSplitBook]             = useState('Psalms')
  const [splitChapter, setSplitChapter]       = useState(1)
  const [splitVerses, setSplitVerses]         = useState<BibleVerse[]>([])
  const [splitTranslation, setSplitTranslation] = useState<Translation>('KJV')
  const [activeSplitPane, setActiveSplitPane] = useState<'left' | 'right'>('left')
  const splitOnRef              = useRef(false)
  const activeSplitPaneRef      = useRef<'left' | 'right'>('left')
  const splitFlatListRef        = useRef<FlatList>(null)
  const parallelOnBeforeSplitRef = useRef(false)
  const parallelOnRef           = useRef(false)
  // Right-pane verse to scroll to once its chapter has loaded (Gospel parallels "Side by side")
  const splitScrollVerseRef     = useRef<{ book: string; chapter: number; verse: number } | null>(null)
  splitOnRef.current = splitOn
  activeSplitPaneRef.current = activeSplitPane
  parallelOnRef.current = parallelOn

  const [concordanceWord, setConcordanceWord]       = useState('')
  const [concordanceResults, setConcordanceResults] = useState<ConcordanceResult[]>([])
  const [concordanceLoading, setConcordanceLoading] = useState(false)
  const [concordanceOpen, setConcordanceOpen]       = useState(false)

  const [dssAllReadings, setDssAllReadings] = useState(true)
  const [dssKeyOpen, setDssKeyOpen] = useState(false)
  const [bsbKeyOpen, setBsbKeyOpen] = useState(false)
  const [bsbFoldedOn, setBsbFoldedOn] = useState(true)  // show ". . ." folded-Greek markers in BSB

  // ── Browser-style reading history ─────────────────────────
  type NavEntry = { book: string; chapter: number; earlyText: boolean; apocrypha: boolean }
  const navHistoryRef = useRef<NavEntry[]>([])
  const navIndexRef   = useRef(-1)
  const isNavJumpRef  = useRef(false)   // true when back/fwd button triggered the params change
  const prevLocationRef = useRef<{ book: string; chapter: number } | null>(null)
  const [canGoBack,    setCanGoBack]    = useState(false)
  const [canGoForward, setCanGoForward] = useState(false)
  // When BookPicker / ChapterPicker / VersePicker pop back to Reader they write
  // their selection to pendingNav and dispatch popToTop() instead of calling
  // navigate('Reader', params) — which doesn't reliably re-render a suspended
  // screen.  We consume the inbox here and call setParams() ourselves, which
  // is the same path that cross-ref navigation uses and correctly fires the
  // reading-history logic.
  useEffect(() => {
    const unsub = navigation.addListener('focus', () => {
      const pending = pendingNav.current
      if (!pending) return
      pendingNav.current = null
      if (pending.split) {
        // Gospel parallels "Side by side": left pane stays on the study verse, the
        // parallel opens on the right. Same state changes as the split toggle.
        if (!splitOnRef.current) {
          parallelOnBeforeSplitRef.current = parallelOnRef.current
          setParallelOn(false)
        }
        setSplitOn(true); splitOnRef.current = true
        setActiveSplitPane('left'); activeSplitPaneRef.current = 'left'
        setSplitBook(pending.split.book)
        setSplitChapter(pending.split.chapter)
        splitScrollVerseRef.current = pending.split
        saveSplitSetting('split_on', '1')
        saveSplitSetting('split_book', pending.split.book)
        saveSplitSetting('split_chapter', String(pending.split.chapter))
        navigation.setParams({
          book: pending.book, chapter: pending.chapter, verse: pending.verse,
          apocrypha: false, earlyText: false,
        })
      } else if (splitOnRef.current && activeSplitPaneRef.current === 'right') {
        setSplitBook(pending.book)
        setSplitChapter(pending.chapter)
        saveSplitSetting('split_book', pending.book)
        saveSplitSetting('split_chapter', String(pending.chapter))
      } else {
        navigation.setParams({
          book:      pending.book,
          chapter:   pending.chapter,
          verse:     pending.verse,
          apocrypha: pending.apocrypha,
          earlyText: pending.earlyText,
        })
      }
    })
    return unsub
  }, [navigation])

  const [strongsOpen, setStrongsOpen]       = useState(false)
  const [strongsEntry, setStrongsEntry]     = useState<StrongsEntry | null>(null)
  const [strongsLoading, setStrongsLoading] = useState(false)
  const currentStrongsRef = useRef<string>('')
  const currentStrongsVerseRef = useRef<number>(0)
  const { setWordFocus } = useWordFocus()

  const [strongsConcOpen, setStrongsConcOpen]           = useState(false)
  const [strongsTransVariantsOpen, setStrongsTransVariantsOpen] = useState(false)
  const [strongsConcResults, setStrongsConcResults]     = useState<StrongsConcordanceResult[]>([])
  const [strongsConcLoading, setStrongsConcLoading]     = useState(false)
  const [strongsWordTranslit, setStrongsWordTranslit]   = useState('')
  const strongsConcLangRef   = useRef<'greek' | 'hebrew'>('greek')
  const strongsConcLemmaRef  = useRef('')
  const strongsConcTranslitRef = useRef('')

  const openStrongs = useCallback((verse: number, strongs: string) => {
    currentStrongsRef.current = strongs
    currentStrongsVerseRef.current = verse
    setStrongsEntry(null)
    setStrongsOpen(true)
    setStrongsLoading(true)
    setStrongsConcResults([])
    setStrongsConcLoading(true)
    setStrongsWordTranslit('')
    const type = strongs.startsWith('G') ? 'greek' : 'hebrew'
    strongsConcLangRef.current = type
    getStrongsEntry(db, type, strongs)
      .then(entry => {
        setStrongsEntry(entry)
        setStrongsLoading(false)
        strongsConcLemmaRef.current  = entry?.lemma ?? strongs
        strongsConcTranslitRef.current = entry?.translit ?? ''
      })
      .catch(() => setStrongsLoading(false))
    getStrongsConcordance(db, type, strongs)
      .then(rows => {
        setStrongsConcResults(rows)
        setStrongsConcLoading(false)
        const fallback = rows.find(r => r.translit)?.translit ?? ''
        setStrongsWordTranslit(fallback)
      })
      .catch(() => setStrongsConcLoading(false))
  }, [db])

  const openConcordance = useCallback((rawWord: string) => {
    const word = rawWord.replace(/^[^a-zA-Z']+|[^a-zA-Z']+$/g, '')
    if (!word) return
    setConcordanceWord(word)
    setConcordanceOpen(true)
    setConcordanceLoading(true)
    getConcordance(db, word)
      .then(rows => { setConcordanceResults(rows); setConcordanceLoading(false) })
      .catch(() => setConcordanceLoading(false))
  }, [db])

  const actionBarAnim   = useRef(new Animated.Value(0)).current
  const colorPickerAnim = useRef(new Animated.Value(0)).current

  const book        = route.params?.book      ?? 'Genesis'
  const chapter     = route.params?.chapter   ?? 1
  // Derived from the name, not the route param: plans, notifications and cross-refs
  // navigate without the flag, and would otherwise look for Tobit in bible_verses.
  const isApocrypha = APOCRYPHA_BOOK_NAMES.has(book)
  // What this chapter's text is really in: the deuterocanon follows the Settings choice
  const source = textSource(translation, book, chapter, deuteroText)
  const webcDeutero = source === 'WEBC' ? WEBC_DEUTERO[book] : undefined
  // Daniel 13-14 in a translation without them: the reader stays in Daniel, the text is Susanna/Bel
  const isGreekDaniel = book === 'Daniel' && chapter > 12
  const greekDaniel = isGreekDaniel && source !== 'WEBC'
  const isEarlyText = route.params?.earlyText ?? false
  const listRef = useRef<FlatList>(null)
  const pendingScrollIdxRef = useRef<number | null>(null)
  const topVisibleVerseRef = useRef<number | null>(null)
  const prevBookChapterRef = useRef<{ book: string; chapter: number } | null>(null)
  // Tracks the last _ts we scrolled to — prevents repeated snap when verses reload
  const handledVerseScrollTsRef = useRef<number | null>(null)
  const mountedRef = useRef(true)
  const selectedVerseRef = useRef<number | null>(null)
  selectedVerseRef.current = selectedVerse

  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 1 }).current
  const onViewableItemsChanged = useRef(({ viewableItems }: { viewableItems: Array<{ item: BibleVerse }> }) => {
    if (viewableItems.length > 0) topVisibleVerseRef.current = viewableItems[0].item.verse
  }).current

  const totalBarHeight = useMemo(
    () => Animated.add(
      actionBarAnim.interpolate({ inputRange: [0, 1], outputRange: [0, 56] }),
      colorPickerAnim.interpolate({ inputRange: [0, 1], outputRange: [0, 56] }),
    ),
    [], // actionBarAnim and colorPickerAnim are stable refs
  )

  useEffect(() => {
    const prev = prevBookChapterRef.current
    const isTranslationOnly = prev !== null && prev.book === book && prev.chapter === chapter
    prevBookChapterRef.current = { book, chapter }

    setSelectedVerse(null)
    setShowColorPicker(false)
    pendingScrollIdxRef.current = null
    handledVerseScrollTsRef.current = null
    Animated.spring(actionBarAnim, { toValue: 0, useNativeDriver: false, bounciness: 0 }).start()
    Animated.spring(colorPickerAnim, { toValue: 0, useNativeDriver: false, bounciness: 0 }).start()
    setLoadError(null)
    setEsvNeedsSetup(false)
    setActiveFn(null)
    setActiveBsbFn(null)
    setActiveElxxNote(null)
    setActiveCrossRef(null)
    setHpNoteOpen(false)
    setScripturePreview(null)

    if (!isTranslationOnly) {
      // A book change re-runs this effect once the pack resolves, and that second run looks
      // like a translation swap. Forget the old place so it can't scroll the new chapter there.
      topVisibleVerseRef.current = null
      setLoading(true)
      setFootnotesByVerse(new Map())
      setBsbFnsByVerse(new Map())
      setElxxNotesByVerse(new Map())
      setOtQuoteSpansByVerse(new Map())
      setEarlyRefs([])
    }

    // Chapter 0 = preface
    if (chapter === 0) {
      setPrefaceData(!isEarlyText && !isApocrypha ? (getRawBookPreface(book) ?? null) : null)
      setVerses([])
      setHighlights({})
      setFootnotesByVerse(new Map())
      setBsbFnsByVerse(new Map())
      setElxxNotesByVerse(new Map())
      setOtQuoteSpansByVerse(new Map())
      earlyFnMapRef.current = new Map()
      setEarlyRefs([])
      setLoading(false)
      return
    }
    setPrefaceData(null)

    // Compute pack routing once — used in both the isTranslationOnly and main paths
    const packDb = packDbRef.current ?? undefined
    const packCType = isApocrypha && !webcDeutero ? 'apocrypha' as const : isEarlyText ? 'early_text' as const : null
    const packSlug  = packCType ? packForContent(packCType, book)?.slug : TRANSLATION_PACK_SLUG[translation]
    // Pack install state hydrates asynchronously on cold start. Deciding online-vs-pack before
    // it lands treats an installed pack as missing, briefly showing "No verses found" until the
    // effect re-runs. Wait for hydration whenever the routing depends on it (`loading` stays true).
    if ((packSlug || greekDaniel) && !installedReady) return
    const useOnline = !!packSlug && !isInstalled(packSlug)
    // The ESV is licensed and can't be bundled or packed — it comes live from Crossway's API
    // with the reader's own key. It never routes through the pack/CDN path above.
    const useEsv = !packCType && source === 'ESV'   // not on books the ESV lacks: those use their own text
    if (useEsv && !esvKeyReady) return   // don't flash "no key" before the stored key loads
    // NASB/NKJV: licensed like the ESV, served by our API.Bible proxy. Same rules: never packed.
    const useApiBible = !packCType && APIBIBLE_TRANSLATIONS.has(source)
    setIsOnlineMode(useOnline || useEsv || useApiBible)

    const kjvIfUnavailable = async (e: unknown) => {
      if (!((e instanceof EsvError || e instanceof ApiBibleError) && e.unavailable)) throw e
      const rows = await loadChapter(book, chapter, 'KJV')
      esvFallbacks.add(rows)
      return rows
    }
    // Both the translation-only fast path and the full load below need the same verse source.
    const fetchFn: Promise<BibleVerse[]> = useApiBible
      ? fetchApiBibleChapter(source, book, chapter).catch(kjvIfUnavailable)
      : useEsv
        ? fetchEsvChapter(book, chapter, esvKey).catch(kjvIfUnavailable)
        : loadChapter(book, chapter, source)

    if (isTranslationOnly) {
      // Only the translation changed — fetch new verse text and swap in place.
      // FlatList stays mounted. We resolve the restore index while rows are in scope,
      // then defer the scroll 100ms so native layout finishes before scrollToIndex fires.
      const topVerse = topVisibleVerseRef.current
      const fetchBsbFns = (!isApocrypha && !isEarlyText && translation === 'BSB')
        ? getBsbChapterFootnotes(db, book, chapter, packDb).catch(() => [] as Awaited<ReturnType<typeof getBsbChapterFootnotes>>)
        : Promise.resolve([] as Awaited<ReturnType<typeof getBsbChapterFootnotes>>)
      const fetchElxxNotes = (!isApocrypha && !isEarlyText && translation === 'E_LXX')
        ? getElxxChapterNotes(db, book, chapter).catch(() => [] as Awaited<ReturnType<typeof getElxxChapterNotes>>)
        : Promise.resolve([] as Awaited<ReturnType<typeof getElxxChapterNotes>>)
      const fetchOtSpans = (!isApocrypha && !isEarlyText && otQuoteCapsOn && BOOK_MAP[book]?.testament === 'NT')
        ? getOtQuoteSpans(db, book, chapter).catch(() => [] as OtQuoteSpan[])
        : Promise.resolve([] as OtQuoteSpan[])
      Promise.all([fetchFn, fetchBsbFns, fetchElxxNotes, fetchOtSpans])
        .then(([rows, bsbFns, elxxNotes, otSpans]) => {
          if (topVerse !== null) {
            const idx = rows.findIndex(v => v.verse === topVerse)
            if (idx > 0) pendingScrollIdxRef.current = idx
          }
          setBsbFnsByVerse(buildVerseMap(bsbFns as BsbFootnote[]))
          setElxxNotesByVerse(buildVerseMap(elxxNotes as ElxxNote[]))
          setOtQuoteSpansByVerse(buildVerseMap(otSpans as OtQuoteSpan[]))
          // Changing the key forces FlatList to remount with fresh measurements.
          // This avoids stale item heights from the previous translation causing
          // scrollToIndex to land in the wrong place.
          setListKey(`verses-${translation}`)
          setVerses(rows)
        })
        .catch(handleLoadError)
      return
    }

    const shouldFetchFootnotes  = !isApocrypha && !isEarlyText && translation === 'KJV'
    const shouldFetchBsbFns     = !isApocrypha && !isEarlyText && translation === 'BSB'
    const shouldFetchElxxNotes  = !isApocrypha && !isEarlyText && translation === 'E_LXX'
    const shouldFetchOtSpans    = !isApocrypha && !isEarlyText && otQuoteCapsOn && BOOK_MAP[book]?.testament === 'NT'
    const highlightsWithTimeout = new Promise<Awaited<ReturnType<typeof getChapterHighlights>>>(resolve => {
      const tid = setTimeout(() => resolve([]), 3000)
      getChapterHighlights(userDb, book, chapter)
        .then(r => { clearTimeout(tid); resolve(r) })
        .catch(() => { clearTimeout(tid); resolve([]) })
    })
    Promise.all([
      fetchFn,
      highlightsWithTimeout,
      shouldFetchFootnotes
        ? getChapterFootnotes(db, book, chapter).catch(() => [] as Awaited<ReturnType<typeof getChapterFootnotes>>)
        : Promise.resolve([]),
      isEarlyText && !useOnline
        ? getEarlyTextFootnotes(db, book, chapter, packDb).catch(() => null)
        : Promise.resolve(null),
      isEarlyText && !useOnline
        ? getEarlyTextRefs(db, book, chapter, packDb).catch(() => [])
        : Promise.resolve([]),
      (!isEarlyText && !isApocrypha && BOOK_MAP[book]?.testament === 'NT')
        ? getChapterCrossRefMarkers(db, book, chapter).catch(() => new Map<number, CrossRef[]>())
        : Promise.resolve(new Map<number, CrossRef[]>()),
      shouldFetchBsbFns
        ? getBsbChapterFootnotes(db, book, chapter, packDb).catch(() => [] as Awaited<ReturnType<typeof getBsbChapterFootnotes>>)
        : Promise.resolve([]),
      shouldFetchElxxNotes
        ? getElxxChapterNotes(db, book, chapter).catch(() => [] as Awaited<ReturnType<typeof getElxxChapterNotes>>)
        : Promise.resolve([]),
      shouldFetchOtSpans
        ? getOtQuoteSpans(db, book, chapter).catch(() => [] as OtQuoteSpan[])
        : Promise.resolve([] as OtQuoteSpan[]),
    ]).then(([rows, hl, fns, efns, erefs, crMap, bsbFns, elxxNotes, otSpans]) => {
      earlyFnMapRef.current = (efns as Map<number, string> | null) ?? new Map()
      setEarlyRefs(erefs as EarlyTextRef[])
      setVerses(rows)
      const hlMap: Record<number, string> = {}
      hl.forEach(h => { hlMap[h.verse] = h.color })
      setHighlights(hlMap)
      setFootnotesByVerse(buildVerseMap(fns as Footnote[]))
      setBsbFnsByVerse(buildVerseMap(bsbFns as BsbFootnote[]))
      setElxxNotesByVerse(buildVerseMap(elxxNotes as ElxxNote[]))
      setOtQuoteSpansByVerse(buildVerseMap(otSpans as OtQuoteSpan[]))
      setCrossRefsByVerse(crMap as Map<number, CrossRef[]>)
      setLoading(false)
    }).catch((e: any) => {
      handleLoadError(e)
      setLoading(false)
    })
  }, [book, chapter, translation, source, isApocrypha, isEarlyText, packDbVersion, isInstalled, installedReady, esvDep])

  useEffect(() => {
    recordHistory(userDb, book, chapter)
      .then(() => maybeRequestReview(userDb))
      .catch(() => {})
  }, [book, chapter])

  // Psalm heading only depends on book+chapter, not translation or pack state
  useEffect(() => {
    if (book === 'Psalms' && chapter > 0) {
      getPsalmHeading(db, chapter).then(setPsalmHeading).catch(() => setPsalmHeading(null))
    } else {
      setPsalmHeading(null)
    }
  }, [book, chapter])

  // Resolve pack DB (or online mode) whenever book/translation changes
  useEffect(() => {
    // Apocrypha and early texts use per-book packs
    const contentType = isApocrypha && !webcDeutero ? 'apocrypha' : isEarlyText ? 'early_text' : null
    const slug = contentType
      ? packForContent(contentType, book)?.slug
      : TRANSLATION_PACK_SLUG[translation]

    if (!slug) {
      packDbRef.current = null
      setPackDbVersion(v => v + 1)
      return
    }
    if (isInstalled(slug)) {
      getPackDb(slug).then(db => {
        packDbRef.current = db
        // Bump version so the chapter-load effect re-fires with the now-ready pack DB
        setPackDbVersion(v => v + 1)
      })
    } else {
      packDbRef.current = null
      setPackDbVersion(v => v + 1)
    }
  }, [translation, book, isApocrypha, isEarlyText, isInstalled, getPackDb, packForContent])

  // Re-fetch OT quote spans when the setting is toggled while on an NT chapter.
  // The main chapter effect only runs on book/chapter/translation change, so
  // toggling otQuoteCapsOn mid-chapter requires this separate effect.
  // Handles toggling caps ON/OFF mid-chapter. Book/chapter navigation is handled
  // by the main chapter-load effect — excluding them here prevents a double fetch.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!otQuoteCapsOn || isApocrypha || isEarlyText || BOOK_MAP[book]?.testament !== 'NT') {
      if (!otQuoteCapsOn) setOtQuoteSpansByVerse(new Map())
      return
    }
    getOtQuoteSpans(db, book, chapter).then(spans => {
      setOtQuoteSpansByVerse(buildVerseMap(spans))
    }).catch(() => {})
  }, [otQuoteCapsOn])

  // Track reading history for back/forward nav
  useEffect(() => {
    if (isNavJumpRef.current) {
      // This change was triggered by our own back/fwd — don't push a new entry
      isNavJumpRef.current = false
      prevLocationRef.current = { book, chapter }
      return
    }
    const prev = prevLocationRef.current
    const entry: NavEntry = { book, chapter, earlyText: isEarlyText, apocrypha: isApocrypha }
    if (prev === null) {
      // First mount — seed history
      navHistoryRef.current = [entry]
      navIndexRef.current   = 0
    } else if (prev.book !== book || prev.chapter !== chapter) {
      // New location — truncate forward entries and push
      const newHist = navHistoryRef.current.slice(0, navIndexRef.current + 1)
      newHist.push(entry)
      navHistoryRef.current = newHist
      navIndexRef.current   = newHist.length - 1
    } else {
      // Same book/chapter (verse or translation changed) — update in place, no new entry
      if (navIndexRef.current >= 0)
        navHistoryRef.current[navIndexRef.current] = entry
    }
    prevLocationRef.current = { book, chapter }
    setCanGoBack(navIndexRef.current > 0)
    setCanGoForward(navIndexRef.current < navHistoryRef.current.length - 1)
  }, [book, chapter, isEarlyText, isApocrypha])

  // Outside the 66 books a column only makes sense if the two sides are different texts:
  // every translation but the WEBC shares the one apocrypha text. The Prayer of Azariah
  // is out because its two sources number their verses differently.
  const compareSource = compareTrans ? textSource(compareTrans, book, chapter, deuteroText) : null
  const differentApocText = (!!WEBC_DEUTERO[book] || isGreekDaniel) && source !== compareSource
  const skipCompare = isEarlyText || book === 'Prayer of Azariah' || ((isApocrypha || isGreekDaniel) && !differentApocText)

  useEffect(() => {
    if (!compareTrans || skipCompare) {
      setCompareMap(prev => prev.size > 0 ? new Map() : prev)
      setCompareBsbFnsByVerse(new Map())
      return
    }
    if (!installedReady) return
    let cancelled = false
    loadChapter(book, chapter, compareSource!).then(rows => {
      if (cancelled) return
      const m = new Map<number, string>()
      rows.forEach(v => {
        const key = kjvVerse(compareTrans, book, chapter, v.verse)
        if (key !== null) m.set(key, v.text)
      })
      setCompareMap(m)
    }).catch(() => { if (!cancelled) setCompareMap(prev => prev.size > 0 ? new Map() : prev) })
    if (compareTrans === 'BSB') {
      getPackDb('bsb').then(bsbDb =>
        getBsbChapterFootnotes(db, book, chapter, bsbDb)
          .then(fns => setCompareBsbFnsByVerse(buildVerseMap(fns)))
          .catch(() => setCompareBsbFnsByVerse(new Map()))
      )
    } else {
      setCompareBsbFnsByVerse(new Map())
    }
    return () => { cancelled = true }
  }, [compareTrans, compareSource, book, chapter, skipCompare, loadChapter, installedReady])

  // Load persisted split state
  useEffect(() => {
    let cancelled = false
    Promise.all([
      userDb.getFirstAsync<{ value: string }>("SELECT value FROM settings WHERE key = 'split_on'"),
      userDb.getFirstAsync<{ value: string }>("SELECT value FROM settings WHERE key = 'split_book'"),
      userDb.getFirstAsync<{ value: string }>("SELECT value FROM settings WHERE key = 'split_chapter'"),
      userDb.getFirstAsync<{ value: string }>("SELECT value FROM settings WHERE key = 'split_translation'"),
    ]).then(([onRow, bookRow, chRow, transRow]) => {
      if (cancelled) return
      if (onRow?.value === '1') { setSplitOn(true); splitOnRef.current = true }
      if (bookRow?.value) setSplitBook(bookRow.value)
      if (chRow?.value) setSplitChapter(parseInt(chRow.value, 10) || 1)
      if (transRow?.value) setSplitTranslation(transRow.value as Translation)
    }).catch(() => {})
    return () => { cancelled = true }
  }, [userDb])

  const splitIsEarlyText = splitBook in EARLY_TEXT_MAP
  const splitIsApocrypha = splitBook in APOCRYPHA_BOOK_MAP

  // Fetch right pane verses when split is on
  useEffect(() => {
    if (!splitOn) { setSplitVerses(prev => prev.length > 0 ? [] : prev); return }
    if (!installedReady) return
    let cancelled = false
    loadChapter(splitBook, splitChapter, textSource(splitTranslation, splitBook, splitChapter, deuteroText))
      .then(rows => { if (!cancelled) setSplitVerses(rows) })
      .catch(() => { if (!cancelled) setSplitVerses([]) })
    return () => { cancelled = true }
  }, [splitOn, splitBook, splitChapter, splitTranslation, deuteroText, loadChapter, installedReady])

  // Fetch cross-ref markers for split pane (NT only)
  useEffect(() => {
    if (!splitOn || splitIsEarlyText || splitIsApocrypha || BOOK_MAP[splitBook]?.testament !== 'NT') {
      setSplitCrossRefsByVerse(new Map())
      return
    }
    getChapterCrossRefMarkers(db, splitBook, splitChapter).then(crMap => {
      setSplitCrossRefsByVerse(crMap)
    }).catch(() => setSplitCrossRefsByVerse(new Map()))
  }, [splitOn, splitBook, splitChapter, splitIsEarlyText, splitIsApocrypha, db])

  useEffect(() => {
    if (route.params?.verse && verses.length > 0) {
      // Only scroll once per navigation event (_ts). Without this guard, every
      // verses reload (e.g. packDbVersion bump) re-fires and snaps back to the
      // param verse even though the user has already scrolled away.
      const ts = route.params._ts ?? 0
      if (handledVerseScrollTsRef.current === ts) return
      handledVerseScrollTsRef.current = ts
      const v = route.params.verse
      const idx = verses.findIndex(vv => vv.verse === v)
      if (idx >= 0) {
        pendingScrollIdxRef.current = idx
        setSelectedVerse(v)
        setSelected({ book, chapter, verse: v })
      }
    }
  }, [verses, route.params?.verse, route.params?._ts, book, chapter, setSelected])

  useEffect(() => {
    const open = selectedVerse !== null
    Animated.spring(actionBarAnim, { toValue: open ? 1 : 0, useNativeDriver: false, bounciness: 0 }).start()
    if (!open) {
      setShowColorPicker(false)
      Animated.spring(colorPickerAnim, { toValue: 0, useNativeDriver: false, bounciness: 0 }).start()
    }
    if (open) {
      isBookmarked(userDb, book, chapter, selectedVerse!).then(setBookmarked)
      getNote(userDb, book, chapter, selectedVerse!).then(n => {
        const t = n?.text ?? ''
        setNoteText(t)
        setNoteSaved(t)
      })
    }
  }, [selectedVerse, book, chapter])

  useEffect(() => {
    Animated.spring(colorPickerAnim, {
      toValue: showColorPicker ? 1 : 0,
      useNativeDriver: false,
      bounciness: 0,
    }).start()
  }, [showColorPicker])

  useEffect(() => {
    let cancelled = false
    userDb.getFirstAsync<{ value: string }>(
      "SELECT value FROM settings WHERE key = 'dss_all_readings'"
    ).then(row => {
      if (!cancelled && row) setDssAllReadings(row.value !== '0')
    }).catch(() => {})
    return () => { cancelled = true }
  }, [userDb])

  const toggleDssAllReadings = useCallback(() => {
    setDssAllReadings(prev => {
      const next = !prev
      userDb.runAsync(
        "INSERT OR REPLACE INTO settings (key, value) VALUES ('dss_all_readings', ?)",
        [next ? '1' : '0']
      ).catch(() => {})
      return next
    })
  }, [userDb])

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])
  useEffect(() => () => { if (noteSaveTimer.current) clearTimeout(noteSaveTimer.current) }, [])

  const selectVerseInPane = useCallback((pane: 'left' | 'right', verse: number) => {
    const wasThisPaneActive = !splitOnRef.current || activeSplitPaneRef.current === pane
    if (splitOnRef.current) { setActiveSplitPane(pane); activeSplitPaneRef.current = pane }
    const next = (wasThisPaneActive && selectedVerseRef.current === verse) ? null : verse
    const targetBook    = pane === 'right' ? splitBook    : book
    const targetChapter = pane === 'right' ? splitChapter : chapter
    setSelectedVerse(next)
    setSelected(next !== null ? { book: targetBook, chapter: targetChapter, verse: next } : null)
    setShowColorPicker(false)
    setActiveFn(null)
    setActiveCrossRef(null)
    setScripturePreview(null)
  }, [book, chapter, splitBook, splitChapter, setSelected])

  const selectVerse      = useCallback((v: number) => selectVerseInPane('left',  v), [selectVerseInPane])
  const selectSplitVerse = useCallback((v: number) => selectVerseInPane('right', v), [selectVerseInPane])

  const toggleBookmark = async () => {
    if (selectedVerse === null) return
    if (bookmarked) {
      await removeBookmark(userDb, book, chapter, selectedVerse)
      setBookmarked(false)
    } else {
      await addBookmark(userDb, book, chapter, selectedVerse)
      setBookmarked(true)
    }
  }

  const pickColor = async (colorKey: ColorKey) => {
    if (selectedVerse === null) return
    const current = highlights[selectedVerse]
    if (current === colorKey) {
      // Tapping same color removes it
      await removeHighlight(userDb, book, chapter, selectedVerse)
      setHighlights(prev => { const next = { ...prev }; delete next[selectedVerse]; return next })
    } else {
      await setHighlight(userDb, book, chapter, selectedVerse, colorKey)
      setHighlights(prev => ({ ...prev, [selectedVerse]: colorKey }))
    }
    setShowColorPicker(false)
  }

  const handleNoteChange = (val: string) => {
    setNoteText(val)
    if (noteSaveTimer.current) clearTimeout(noteSaveTimer.current)
    noteSaveTimer.current = setTimeout(async () => {
      if (selectedVerse === null) return
      if (val.trim()) {
        await saveNote(userDb, book, chapter, selectedVerse, val)
      } else {
        await deleteNote(userDb, book, chapter, selectedVerse)
      }
      setNoteSaved(val)
    }, 800)
  }

  const handleNoteDelete = () => {
    if (!noteSaved.trim()) return
    Alert.alert(t('reader.note.deleteTitle'), t('reader.note.deleteBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'), style: 'destructive',
        onPress: async () => {
          if (selectedVerse === null) return
          await deleteNote(userDb, book, chapter, selectedVerse)
          setNoteText('')
          setNoteSaved('')
        },
      },
    ])
  }

  const isOutsideCanon = isApocrypha || isEarlyText
  const isDeuterocanon = isApocrypha && inCanon(canon, book)
  // Whatever translation is selected, the apocrypha text is the KJV Apocrypha, so say so.
  const esvFallback = API_TRANSLATIONS.has(source as Translation) && esvFallbacks.has(verses)
  const shownTranslation = esvFallback ? 'KJV' : source
  // Crossway requires this notice wherever the ESV text is displayed, and API.Bible requires its
  // copyright line plus a visible api.bible link under the NASB/NKJV. Do not remove either.
  const esvNotice = esvFallback ? null
    : source === 'ESV' ? <Text style={styles.esvCopyright}>{ESV_COPYRIGHT}</Text>
    : APIBIBLE_TRANSLATIONS.has(source) ? (
      <Text style={styles.esvCopyright}>
        {apiBibleCopyright(source)}{'\n'}
        <Text style={{ textDecorationLine: 'underline' }} onPress={() => Linking.openURL(APIBIBLE_URL)}>
          Provided by API.Bible
        </Text>
      </Text>
    ) : null
  const bookIndex    = useMemo(() => isOutsideCanon ? -1 : BOOKS.findIndex(b => b.name === book), [book, isOutsideCanon])
  const isNT         = useMemo(() => !isOutsideCanon && BOOK_MAP[book]?.testament === 'NT', [book, isOutsideCanon])
  const isGreekTrans    = useMemo(() => GREEK_TRANSLATIONS.has(translation as any), [translation])
  const isOTTrans       = useMemo(() => OT_TRANSLATIONS.has(translation as any), [translation])
  const isAnnotatedTrans = useMemo(() => ANNOTATED_TRANSLATIONS.has(translation as any), [translation])
  const isDss           = translation === 'DSS'
  const isHebrew        = RTL_TRANSLATIONS.has(translation)  // right-to-left (Hebrew, Persian)

  const goChapter = useCallback((delta: number) => {
    if (isApocrypha) {
      const total = chapterCount(book, translation, canon)
      const next  = chapter + delta
      if (next < 1 || next > total) return
      navigation.setParams({ book, chapter: next, verse: undefined, apocrypha: true })
      return
    }
    if (isEarlyText) {
      const total = chapterCount(book, translation, canon)
      const next  = chapter + delta
      if (next < 0 || next > total) return   // 0 = preface, allowed
      navigation.setParams({ book, chapter: next, verse: undefined, earlyText: true })
      return
    }
    const totalChapters = chapterCount(book, translation, canon)

    if (delta > 0 && chapter >= totalChapters) {
      const nextBook = BOOKS[bookIndex + 1]
      if (nextBook) navigation.setParams({ book: nextBook.name, chapter: 1, verse: undefined, apocrypha: false })
    } else if (delta < 0 && chapter <= 0) {
      const prevBook = BOOKS[bookIndex - 1]
      if (prevBook) navigation.setParams({ book: prevBook.name, chapter: chapterCount(prevBook.name, translation, canon), verse: undefined, apocrypha: false })
    } else {
      navigation.setParams({ book, chapter: chapter + delta, verse: undefined, apocrypha: isApocrypha })
    }
  }, [book, chapter, translation, canon, isApocrypha, isEarlyText, bookIndex])

  // Keep Daniel's Greek portions wherever this canon and translation put them. Old bookmarks,
  // plans and book searches can still arrive at the separate books, and vice versa.
  useEffect(() => {
    const danielHasThem = chapterCount('Daniel', translation, canon) > 12
    if (isGreekDaniel && !danielHasThem) {
      navigation.setParams({ book: DANIEL_GREEK_CHAPTERS[chapter], chapter: 1, verse: undefined })
    } else if (danielHasThem && (book === 'Susanna' || book === 'Bel and the Dragon')) {
      navigation.setParams({ book: 'Daniel', chapter: book === 'Susanna' ? 13 : 14, verse: undefined })
    } else if (book === 'Prayer of Azariah' && translation === 'WEBC' && canon === 'catholic') {
      navigation.setParams({ book: 'Daniel', chapter: 3, verse: 24 })
    }
  }, [book, chapter, translation, canon, isGreekDaniel])

  const totalChaptersForBook = chapterCount(book, translation, canon)
  const canGoPrev = chapter > (isApocrypha ? 1 : 0) || (!isOutsideCanon && bookIndex > 0)
  const canGoNext = chapter < totalChaptersForBook || (!isOutsideCanon && bookIndex < BOOKS.length - 1)

  const splitBookIndex     = useMemo(() => BOOKS.findIndex(b => b.name === splitBook), [splitBook])
  const splitTotalChapters = chapterCount(splitBook, splitTranslation, canon)
  const canSplitGoPrev = splitChapter > 1 || (!splitIsEarlyText && !splitIsApocrypha && splitBookIndex > 0)
  const canSplitGoNext = splitChapter < splitTotalChapters || (!splitIsEarlyText && !splitIsApocrypha && splitBookIndex < BOOKS.length - 1)

  const saveSplitSetting = useCallback((key: string, value: string) => {
    userDb.runAsync(
      "INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", [key, value]
    ).catch(() => {})
  }, [userDb])

  const goSplitChapter = useCallback((delta: number) => {
    if (delta > 0 && splitChapter >= splitTotalChapters) {
      const next = BOOKS[splitBookIndex + 1]
      if (next) {
        setSplitBook(next.name); setSplitChapter(1)
        saveSplitSetting('split_book', next.name); saveSplitSetting('split_chapter', '1')
      }
    } else if (delta < 0 && splitChapter <= 1) {
      const prev = BOOKS[splitBookIndex - 1]
      if (prev) {
        const last = chapterCount(prev.name, splitTranslation, canon)
        setSplitBook(prev.name); setSplitChapter(last)
        saveSplitSetting('split_book', prev.name); saveSplitSetting('split_chapter', String(last))
      }
    } else {
      const next = splitChapter + delta
      setSplitChapter(next)
      saveSplitSetting('split_chapter', String(next))
    }
  }, [splitBook, splitChapter, splitTranslation, splitBookIndex, splitTotalChapters, saveSplitSetting])

  const toggleSplit = useCallback(() => {
    const next = !splitOn
    // Preserve scroll position — the layout change triggers onContentSizeChange
    // which will scroll back to this verse once the new layout is measured.
    const topVerse = topVisibleVerseRef.current
    if (topVerse !== null) {
      const idx = verses.findIndex(v => v.verse === topVerse)
      if (idx > 0) pendingScrollIdxRef.current = idx
    }
    setSplitOn(next); splitOnRef.current = next
    if (next) {
      parallelOnBeforeSplitRef.current = parallelOn
      setParallelOn(false)
      setActiveSplitPane('left'); activeSplitPaneRef.current = 'left'
    } else {
      if (parallelOnBeforeSplitRef.current) setParallelOn(true)
    }
    saveSplitSetting('split_on', next ? '1' : '0')
  }, [splitOn, parallelOn, setParallelOn, saveSplitSetting, verses])
  const currentHighlightColor = selectedVerse !== null ? highlights[selectedVerse] : undefined

  const openEarlyFn = useCallback((marker: number) => {
    const note = earlyFnMapRef.current.get(marker)
    if (note) setActiveFn({ verse: 0, marker: `[${marker}]`, word_index: 0, content: note })
  }, [])

  const navigateToRef = useCallback((b: string, ch: number, v: number) => {
    navigation.setParams({
      book: b, chapter: ch, verse: v,
      earlyText: !!EARLY_TEXT_MAP[b],
      apocrypha: !EARLY_TEXT_MAP[b] && !!APOCRYPHA_BOOK_MAP[b],
    } as any)
  }, [navigation])

  const onEarlyRefPress = useCallback((b: string, ch: number, v: number) => {
    setScripturePreview({ book: b, chapter: ch, verse: v })
  }, [])

  const openCrossRefPreview = useCallback((ref: CrossRef) => {
    setActiveCrossRef(ref)
  }, [])

  // Auto-fetch chapter verses whenever a scripture preview opens (or book/chapter changes)
  useEffect(() => {
    if (!scripturePreview) return
    if (scripturePreview.chapterVerses !== undefined) return // already loaded
    let cancelled = false
    ;(async () => {
      try {
        const fetched = await getChapter(db, scripturePreview.book, scripturePreview.chapter, 'KJV')
        const rows = fetched.map(v => ({ verse: v.verse, text: v.text }))
        if (!cancelled) setScripturePreview(prev => prev ? { ...prev, chapterVerses: rows } : prev)
      } catch {
        if (!cancelled) setScripturePreview(prev => prev ? { ...prev, chapterVerses: [] } : prev)
      }
    })()
    return () => { cancelled = true }
  }, [scripturePreview?.book, scripturePreview?.chapter, db])

  const navBack = useCallback(() => {
    const idx = navIndexRef.current - 1
    if (idx < 0) return
    const entry = navHistoryRef.current[idx]
    navIndexRef.current = idx
    isNavJumpRef.current = true
    setCanGoBack(idx > 0)
    setCanGoForward(true)
    navigation.setParams({
      book: entry.book, chapter: entry.chapter,
      earlyText: entry.earlyText, apocrypha: entry.apocrypha,
      verse: undefined,
    } as any)
  }, [navigation])

  const navForward = useCallback(() => {
    const idx = navIndexRef.current + 1
    if (idx >= navHistoryRef.current.length) return
    const entry = navHistoryRef.current[idx]
    navIndexRef.current = idx
    isNavJumpRef.current = true
    setCanGoBack(true)
    setCanGoForward(idx < navHistoryRef.current.length - 1)
    navigation.setParams({
      book: entry.book, chapter: entry.chapter,
      earlyText: entry.earlyText, apocrypha: entry.apocrypha,
      verse: undefined,
    } as any)
  }, [navigation])

  // Space saver — animate footer on chromeHidden change; reveal on chapter nav
  useEffect(() => {
    Animated.timing(footerSlideAnim, {
      toValue: chromeHidden ? 1 : 0,
      duration: 180,
      useNativeDriver: false,
    }).start()
  }, [chromeHidden, footerSlideAnim])
  useEffect(() => {
    if (chromeHiddenRef.current) setChromeHidden(false)
  }, [book, chapter])

  const handleScroll = useCallback((event: {
    nativeEvent: {
      contentOffset: { y: number }
      contentSize: { height: number }
      layoutMeasurement: { height: number }
    }
  }) => {
    if (!spaceSaverOnRef.current) return
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent
    const y = contentOffset.y
    const diff = y - lastScrollY.current
    lastScrollY.current = y
    const distanceFromBottom = contentSize.height - layoutMeasurement.height - y
    const nearBottom = distanceFromBottom < 80

    if (y < 80) {
      if (chromeHiddenRef.current) setChromeHidden(false)
      return
    }
    if (diff < -10 && chromeHiddenRef.current) {
      setChromeHidden(false)
    } else if (diff > 10 && !chromeHiddenRef.current && !nearBottom) {
      setChromeHidden(true)
    }
  }, [setChromeHidden])

  const renderVerseRow = useCallback(({ item }: { item: BibleVerse }) => (
    <VerseRow
      verse={item.verse}
      text={item.text}
      isSelected={(!splitOn || activeSplitPane === 'left') && selectedVerse === item.verse}
      isMirrorSelected={splitOn && activeSplitPane === 'right' && selectedVerse === item.verse}
      hlColor={highlights[item.verse]}
      onPress={selectVerse}
      onHpPress={openHpNote}
      onWordPress={openConcordance}
      onFnPress={setActiveFn}
      onBsbFnPress={setActiveBsbFn}
      onElxxNotePress={setActiveElxxNote}
      redLetterOn={redLetterOn}
      book={book}
      chapter={chapter}
      footnotes={footnotesByVerse.get(item.verse)}
      bsbFootnotes={bsbFnsByVerse.get(item.verse)}
      elxxNotes={elxxNotesByVerse.get(item.verse)}
      compareText={parallelOn && compareTrans ? compareMap.get(kjvVerse(translation, book, chapter, item.verse) ?? -1) : undefined}
      compareLabel={undefined}
      isAnnotated={isAnnotatedTrans}
      lazyAnnotation={translation === 'KJV+'}
      compareIsAnnotated={parallelOn && compareTrans ? ANNOTATED_TRANSLATIONS.has(compareTrans as Translation) : false}
      lazyCompareAnnotation={compareTrans === 'KJV+'}
      onStrongsPress={openStrongs}
      isDss={isDss}
      dssAllReadings={dssAllReadings}
      isHebrew={isHebrew}
      useHeuristicRedLetter={!esvFallback && translation !== 'KJV' && translation !== 'WEB'}
      isEarlyText={isEarlyText}
      onEarlyFnPress={openEarlyFn}
      onInlineRefPress={onEarlyRefPress}
      focusMode={focusMode}
      crossRefs={crossRefsByVerse.get(item.verse)}
      onCrossRefPress={openCrossRefPreview}
      isBsb={translation === 'BSB'}
      compareIsBsb={compareTrans === 'BSB'}
      compareBsbFootnotes={parallelOn && compareTrans === 'BSB' ? compareBsbFnsByVerse.get(item.verse) : undefined}
      bsbFoldedOn={bsbFoldedOn}
      otQuoteSpans={otQuoteCapsOn ? otQuoteSpansByVerse.get(item.verse) : undefined}
    />
  ), [selectedVerse, highlights, selectVerse, splitOn, activeSplitPane, openConcordance, redLetterOn, book, chapter, footnotesByVerse, bsbFnsByVerse, elxxNotesByVerse, otQuoteSpansByVerse, compareTrans, parallelOn, compareMap, compareBsbFnsByVerse, isAnnotatedTrans, openStrongs, isDss, dssAllReadings, isHebrew, translation, isEarlyText, openEarlyFn, onEarlyRefPress, focusMode, crossRefsByVerse, otQuoteCapsOn, bsbFoldedOn, esvFallback])
  // The Prayer of Azariah belongs after Daniel 3:23. The WEBC has it inline; any other
  // translation has no such verses, so point to it from the place it would be.
  const azariahLink = canon === 'catholic' && book === 'Daniel' && chapter === 3 && translation !== 'WEBC'
  const renderReaderRow = useCallback((row: { item: BibleVerse }) => azariahLink && row.item.verse === 23 ? (
    <>
      {renderVerseRow(row)}
      <TouchableOpacity
        style={styles.psalmHeadingRow}
        onPress={() => navigation.setParams({ book: 'Prayer of Azariah', chapter: 1, verse: undefined })}
        activeOpacity={0.7}
      >
        <Text style={styles.psalmHeadingText}>Prayer of Azariah and Song of the Three ›</Text>
      </TouchableOpacity>
    </>
  ) : renderVerseRow(row), [azariahLink, renderVerseRow, styles])

  const renderSplitVerseRow = useCallback(({ item }: { item: BibleVerse }) => (
    <VerseRow
      verse={item.verse}
      text={item.text}
      isSelected={activeSplitPane === 'right' && selectedVerse === item.verse}
      isMirrorSelected={activeSplitPane === 'left' && selectedVerse === item.verse}
      hlColor={undefined}
      onPress={selectSplitVerse}
      onHpPress={openHpNote}
      onWordPress={openConcordance}
      onFnPress={setActiveFn}
      onBsbFnPress={setActiveBsbFn}
      onElxxNotePress={setActiveElxxNote}
      redLetterOn={redLetterOn}
      book={splitBook}
      chapter={splitChapter}
      footnotes={undefined}
      compareText={undefined}
      compareLabel={undefined}
      isAnnotated={ANNOTATED_TRANSLATIONS.has(splitTranslation as Translation)}
      lazyAnnotation={splitTranslation === 'KJV+'}
      compareIsAnnotated={false}
      lazyCompareAnnotation={false}
      onStrongsPress={openStrongs}
      isDss={splitTranslation === 'DSS'}
      dssAllReadings={dssAllReadings}
      isHebrew={RTL_TRANSLATIONS.has(splitTranslation)}
      useHeuristicRedLetter={false}
      isEarlyText={splitIsEarlyText}
      onEarlyFnPress={openEarlyFn}
      onInlineRefPress={onEarlyRefPress}
      focusMode={focusMode}
      crossRefs={splitCrossRefsByVerse.get(item.verse)}
      onCrossRefPress={openCrossRefPreview}
    />
  ), [activeSplitPane, selectedVerse, selectSplitVerse, splitBook, splitChapter, openConcordance, openStrongs, splitTranslation, dssAllReadings, redLetterOn, openEarlyFn, onEarlyRefPress, focusMode, splitIsEarlyText, splitCrossRefsByVerse])

  const flatListExtraData = useMemo(
    () => ({ selectedVerse, highlights, dssAllReadings, redLetterOn, focusMode, activeSplitPane, otQuoteCapsOn, otQuoteSpansByVerse, bsbFoldedOn }),
    [selectedVerse, highlights, dssAllReadings, redLetterOn, focusMode, activeSplitPane, otQuoteCapsOn, otQuoteSpansByVerse, bsbFoldedOn]
  )
  const currentSwatch = currentHighlightColor
    ? HIGHLIGHT_COLORS.find(c => c.key === currentHighlightColor)?.swatch
    : undefined

  const { isInstalled: packInstalled, isDownloading: packDownloading, download: downloadPack, downloading: packDownloadProgress } = usePacks()

  const renderTransRow = useCallback((tr: typeof TRANSLATIONS[number], active: boolean, onPress: () => void) => {
    const slug = TRANSLATION_PACK_SLUG[tr.key]
    const needsPack = !!slug
    const installed = !slug || packInstalled(slug)
    const isLoading = slug ? packDownloading(slug) : false
    const progress = slug ? (packDownloadProgress.get(slug) ?? 0) : 0

    return (
      <TouchableOpacity key={tr.key} style={modal.translationRow} activeOpacity={0.7}
        onPress={onPress}>
        <View style={modal.translationInfo}>
          <Text style={[modal.translationKey, active && modal.translationKeyActive]}>{tr.label}</Text>
          <Text style={modal.translationFull}>{tr.full}</Text>
          {INCOMPLETE_DATASET_NOTE[tr.key] && (
            <Text style={{ fontSize: 10, color: colors.textMuted, marginTop: 1, fontStyle: 'italic' }}>{INCOMPLETE_DATASET_NOTE[tr.key]}</Text>
          )}
          {needsPack && !installed && !isLoading && (
            <Text style={{ fontSize: 10, color: colors.textMuted, marginTop: 1 }}>{t('reader.trans.online')}</Text>
          )}
          {isLoading && (
            <Text style={{ fontSize: 10, color: colors.accent, marginTop: 1 }}>{t('reader.trans.downloading', { pct: Math.round(progress * 100) })}</Text>
          )}
        </View>
        {active && installed && <Ionicons name="checkmark" size={18} color={colors.accent} />}
        {needsPack && !installed && !isLoading && (
          <TouchableOpacity
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            onPress={e => { e.stopPropagation?.(); downloadPack(slug) }}
            activeOpacity={0.7}
          >
            <Ionicons name="cloud-download-outline" size={22} color={colors.accent} />
          </TouchableOpacity>
        )}
        {needsPack && !installed && isLoading && (
          <ActivityIndicator size="small" color={colors.accent} />
        )}
        {needsPack && installed && !active && (
          <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: colors.bgTertiary, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="checkmark-circle" size={16} color={colors.textMuted} />
          </View>
        )}
        {!needsPack && active && <Ionicons name="checkmark" size={18} color={colors.accent} />}
      </TouchableOpacity>
    )
  }, [modal, colors, packInstalled, packDownloading, packDownloadProgress, downloadPack])

  return (
    <GestureDetector gesture={pinchGesture}>
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.headerTitle}
          onPress={() => {
            if (splitOn) { setActiveSplitPane('left'); activeSplitPaneRef.current = 'left' }
            navigation.navigate('BookPicker', {
              initialTab: isEarlyText ? 'EARLY' : isDeuterocanon ? 'OT' : isApocrypha ? 'APOC' : (BOOK_MAP[book]?.testament ?? 'OT') as 'OT' | 'NT',
            })
          }}
          activeOpacity={0.7}
        >
          {/* One line, always: the controls beside it can leave little room, and a wrapping
              title breaks mid-word down the side of the header. */}
          <Text style={[styles.bookName, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
            {shortBookName(book)}
          </Text>
          <Ionicons name="chevron-down" size={14} color={colors.textMuted} style={{ marginLeft: 4, marginTop: 2 }} />
        </TouchableOpacity>
        {isOutsideCanon && !webcDeutero ? (
          <TouchableOpacity
            style={[styles.apocBadge, { flexDirection: 'row', alignItems: 'center', gap: 3 }]}
            disabled={!WEBC_DEUTERO[book]}
            onPress={() => { setTransPickerTab(splitOn ? 'split' : 'primary'); setTranslationPickerOpen(true) }}
            activeOpacity={0.7}
          >
            <Text style={styles.apocBadgeText}>{isEarlyText ? t('reader.badge.early') : source === 'KJVA' ? 'KJVA' : t('reader.badge.apocrypha')}</Text>
            {!!WEBC_DEUTERO[book] && <Ionicons name="chevron-down" size={11} color={colors.textMuted} />}
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            style={styles.translationBtn}
            onPress={() => { setTransPickerTab(splitOn ? 'split' : 'primary'); setTranslationPickerOpen(true) }}
            activeOpacity={0.7}
          >
            <Text style={styles.translationLabel} numberOfLines={1}>
              {splitOn
                ? `${shownTranslation} ∥ ${splitTranslation}`
                : parallelOn && compareTrans ? `${shownTranslation} ∥ ${compareTrans}` : shownTranslation}
            </Text>
            <Ionicons name="chevron-down" size={11} color={colors.textMuted} />
          </TouchableOpacity>
        )}
        {(!isOutsideCanon || isDeuterocanon) && (
          <TouchableOpacity
            style={[styles.splitBtn, splitOn && styles.splitBtnActive]}
            onPress={toggleSplit}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
          >
            <Ionicons name="albums-outline" size={17} color={splitOn ? colors.accent : colors.textMuted} />
          </TouchableOpacity>
        )}
        {isDss && (
          <TouchableOpacity
            style={styles.dssKeyBtn}
            onPress={() => setDssKeyOpen(true)}
            activeOpacity={0.7}
          >
            <Text style={styles.dssKeyLabel}>{t('common.key')}</Text>
          </TouchableOpacity>
        )}
        {(translation === 'BSB' || (parallelOn && compareTrans === 'BSB')) && (
          <TouchableOpacity
            style={styles.dssKeyBtn}
            onPress={() => setBsbKeyOpen(true)}
            activeOpacity={0.7}
          >
            <Text style={styles.dssKeyLabel}>{t('common.key')}</Text>
          </TouchableOpacity>
        )}
        {isOnlineMode && (
          <View style={{ paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, borderWidth: 1, borderColor: colors.textMuted, marginRight: 4 }}>
            <Text style={{ fontSize: 10, color: colors.textMuted, fontWeight: '600' }}>{isOutsideCanon ? '🌐' : `🌐 ${t('common.online')}`}</Text>
          </View>
        )}
        {/* Back / chapter number / forward */}
        <View style={{ flexDirection: 'row', alignItems: 'center', marginLeft: 8 }}>
          <TouchableOpacity
            onPress={navBack}
            disabled={!canGoBack}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 4 }}
            style={{ padding: 4 }}
          >
            <Ionicons name="chevron-back" size={16}
              color={canGoBack ? colors.textSecondary : colors.border} />
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.chapterBtn, { marginLeft: 0 }]}
            onPress={() => navigation.navigate('ChapterPicker', { book, apocrypha: isApocrypha, earlyText: isEarlyText })}
            activeOpacity={0.7}
          >
            <Text style={styles.chapterNum}>{chapter === 0 ? t('reader.prefaceShort') : chapter}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={navForward}
            disabled={!canGoForward}
            hitSlop={{ top: 8, bottom: 8, left: 4, right: 8 }}
            style={{ padding: 4 }}
          >
            <Ionicons name="chevron-forward" size={16}
              color={canGoForward ? colors.textSecondary : colors.border} />
          </TouchableOpacity>
        </View>
      </View>

      {/* Translation picker modal */}
      <Modal visible={translationPickerOpen} transparent animationType="fade" onRequestClose={() => setTranslationPickerOpen(false)}>
        <View style={{ flex: 1 }}>
          <TouchableOpacity style={modal.overlay} activeOpacity={1} onPress={() => setTranslationPickerOpen(false)} />
          <View style={[modal.sheet, { paddingBottom: Math.max(32, 16 + bottomInset) }]}>
            <View style={modal.tabs}>
              <TouchableOpacity
                style={[modal.tab, transPickerTab === 'primary' && modal.tabActive]}
                onPress={() => setTransPickerTab('primary')}
                activeOpacity={0.7}
              >
                <Text style={[modal.tabLabel, transPickerTab === 'primary' && modal.tabLabelActive]}>{t('reader.trans.primary')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[modal.tab, transPickerTab === 'parallel' && modal.tabActive]}
                onPress={() => setTransPickerTab('parallel')}
                activeOpacity={0.7}
              >
                <Text style={[modal.tabLabel, transPickerTab === 'parallel' && modal.tabLabelActive]}>{t('reader.trans.parallel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[modal.tab, transPickerTab === 'split' && modal.tabActive]}
                onPress={() => setTransPickerTab('split')}
                activeOpacity={0.7}
              >
                <Text style={[modal.tabLabel, transPickerTab === 'split' && modal.tabLabelActive]}>{t('reader.trans.split')}</Text>
              </TouchableOpacity>
            </View>

            <ScrollView bounces={false} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 16, gap: 4 }}>
              {transPickerTab === 'primary' ? (
                <>
                  <Text style={modal.sectionTitle}>{t('reader.trans.english')}</Text>
                  {TRANSLATIONS.filter(t => !t.greekOnly && !t.otOriginal && !t.otOnly && !t.otherLang).map(t =>
                    renderTransRow(t, translation === t.key, () => {
                      setTranslation(t.key)
                      if (compareTrans === t.key) setCompareTrans(null)
                      setTranslationPickerOpen(false)
                    })
                  )}
                  <View style={modal.sectionDivider} />
                  <Text style={modal.sectionTitle}>{t('reader.trans.otherLang')}</Text>
                  {TRANSLATIONS.filter(t => t.otherLang).map(t =>
                    renderTransRow(t, translation === t.key, () => {
                      setTranslation(t.key)
                      if (compareTrans === t.key) setCompareTrans(null)
                      setTranslationPickerOpen(false)
                    })
                  )}
                  <View style={modal.sectionDivider} />
                  <Text style={modal.sectionTitle}>{t('reader.trans.greekNt')}</Text>
                  {TRANSLATIONS.filter(t => t.greekOnly).map(t =>
                    renderTransRow(t, translation === t.key, () => {
                      setTranslation(t.key)
                      if (compareTrans === t.key) setCompareTrans(null)
                      setTranslationPickerOpen(false)
                    })
                  )}
                  <View style={modal.sectionDivider} />
                  <Text style={modal.sectionTitle}>{t('reader.trans.otOriginals')}</Text>
                  {TRANSLATIONS.filter(t => t.otOriginal).map(t =>
                    renderTransRow(t, translation === t.key, () => {
                      setTranslation(t.key)
                      if (compareTrans === t.key) setCompareTrans(null)
                      setTranslationPickerOpen(false)
                    })
                  )}
                  <View style={modal.sectionDivider} />
                  <Text style={modal.sectionTitle}>{t('reader.trans.englishOt')}</Text>
                  {TRANSLATIONS.filter(t => t.otOnly).map(t =>
                    renderTransRow(t, translation === t.key, () => {
                      setTranslation(t.key)
                      if (compareTrans === t.key) setCompareTrans(null)
                      setTranslationPickerOpen(false)
                    })
                  )}
                  <View style={modal.sectionDivider} />
                  <TouchableOpacity style={modal.rlRow} onPress={toggleRedLetter} activeOpacity={0.7}>
                    <View style={modal.translationInfo}>
                      <Text style={modal.translationKey}>{t('reader.redLetter')}</Text>
                      <Text style={modal.translationFull}>{t('reader.redLetter.desc')}</Text>
                    </View>
                    <View style={[modal.rlToggle, redLetterOn && modal.rlToggleOn]}>
                      <View style={[modal.rlThumb, redLetterOn && modal.rlThumbOn]} />
                    </View>
                  </TouchableOpacity>
                  {isDss && (
                    <TouchableOpacity style={modal.rlRow} onPress={toggleDssAllReadings} activeOpacity={0.7}>
                      <View style={modal.translationInfo}>
                        <Text style={modal.translationKey}>{t('reader.dssAll')}</Text>
                        <Text style={modal.translationFull}>{t('reader.dssAll.desc')}</Text>
                      </View>
                      <View style={[modal.rlToggle, dssAllReadings && modal.rlToggleOn]}>
                        <View style={[modal.rlThumb, dssAllReadings && modal.rlThumbOn]} />
                      </View>
                    </TouchableOpacity>
                  )}
                </>
              ) : transPickerTab === 'split' ? (
                <>
                  <TouchableOpacity
                    style={modal.rlRow}
                    activeOpacity={0.7}
                    onPress={() => {
                      const next = !splitOn
                      setSplitOn(next); splitOnRef.current = next
                      if (next) { setParallelOn(false); setActiveSplitPane('left'); activeSplitPaneRef.current = 'left' }
                      saveSplitSetting('split_on', next ? '1' : '0')
                    }}
                  >
                    <View style={modal.translationInfo}>
                      <Text style={modal.translationKey}>{t('reader.split.show')}</Text>
                      <Text style={modal.translationFull}>
                        {splitOn ? t('ref.chapter', { book: shortBookName(splitBook), chapter: splitChapter }) : t('reader.split.desc')}
                      </Text>
                    </View>
                    <View style={[modal.rlToggle, splitOn && { backgroundColor: colors.accent, borderColor: colors.accent }]}>
                      <View style={[modal.rlThumb, splitOn && modal.rlThumbOn]} />
                    </View>
                  </TouchableOpacity>
                  <View style={modal.sectionDivider} />
                  <Text style={modal.sectionTitle}>{t('reader.trans.rightPane')}</Text>
                  {/* apiOnly excluded: split reads straight from SQLite, and the ESV has no local text. */}
                  {TRANSLATIONS.filter(t => !t.greekOnly && !t.otOriginal && !t.otOnly && !t.apiOnly && !t.otherLang).map(t =>
                    renderTransRow(t, splitTranslation === t.key, () => {
                      setSplitTranslation(t.key as Translation)
                      saveSplitSetting('split_translation', t.key)
                      setSplitOn(true); splitOnRef.current = true
                      setParallelOn(false); setActiveSplitPane('left'); activeSplitPaneRef.current = 'left'
                      saveSplitSetting('split_on', '1')
                      setTranslationPickerOpen(false)
                    })
                  )}
                  <View style={modal.sectionDivider} />
                  <Text style={modal.sectionTitle}>{t('reader.trans.otherLang')}</Text>
                  {TRANSLATIONS.filter(t => t.otherLang).map(t =>
                    renderTransRow(t, splitTranslation === t.key, () => {
                      setSplitTranslation(t.key as Translation)
                      saveSplitSetting('split_translation', t.key)
                      setSplitOn(true); splitOnRef.current = true
                      setParallelOn(false); setActiveSplitPane('left'); activeSplitPaneRef.current = 'left'
                      saveSplitSetting('split_on', '1')
                      setTranslationPickerOpen(false)
                    })
                  )}
                  <View style={modal.sectionDivider} />
                  <Text style={modal.sectionTitle}>{t('reader.trans.greekNt')}</Text>
                  {TRANSLATIONS.filter(t => t.greekOnly).map(t =>
                    renderTransRow(t, splitTranslation === t.key, () => {
                      setSplitTranslation(t.key as Translation)
                      saveSplitSetting('split_translation', t.key)
                      setSplitOn(true); splitOnRef.current = true
                      setParallelOn(false); setActiveSplitPane('left'); activeSplitPaneRef.current = 'left'
                      saveSplitSetting('split_on', '1')
                      setTranslationPickerOpen(false)
                    })
                  )}
                  <View style={modal.sectionDivider} />
                  <Text style={modal.sectionTitle}>{t('reader.trans.otOriginals')}</Text>
                  {TRANSLATIONS.filter(t => t.otOriginal).map(t =>
                    renderTransRow(t, splitTranslation === t.key, () => {
                      setSplitTranslation(t.key as Translation)
                      saveSplitSetting('split_translation', t.key)
                      setSplitOn(true); splitOnRef.current = true
                      setParallelOn(false); setActiveSplitPane('left'); activeSplitPaneRef.current = 'left'
                      saveSplitSetting('split_on', '1')
                      setTranslationPickerOpen(false)
                    })
                  )}
                  <View style={modal.sectionDivider} />
                  <Text style={modal.sectionTitle}>{t('reader.trans.englishOt')}</Text>
                  {TRANSLATIONS.filter(t => t.otOnly).map(t =>
                    renderTransRow(t, splitTranslation === t.key, () => {
                      setSplitTranslation(t.key as Translation)
                      saveSplitSetting('split_translation', t.key)
                      setSplitOn(true); splitOnRef.current = true
                      setParallelOn(false); setActiveSplitPane('left'); activeSplitPaneRef.current = 'left'
                      saveSplitSetting('split_on', '1')
                      setTranslationPickerOpen(false)
                    })
                  )}
                </>
              ) : (
                <>
                  <TouchableOpacity
                    style={modal.rlRow}
                    activeOpacity={0.7}
                    onPress={() => {
                      setParallelOn(v => !v)
                      if (!parallelOn) { setSplitOn(false); splitOnRef.current = false; saveSplitSetting('split_on', '0') }
                    }}
                    disabled={!compareTrans}
                  >
                    <View style={modal.translationInfo}>
                      <Text style={[modal.translationKey, !compareTrans && modal.disabledText]}>{t('reader.parallel.show')}</Text>
                      <Text style={modal.translationFull}>
                        {compareTrans ? t('reader.parallel.current', { trans: compareTrans }) : t('reader.parallel.select')}
                      </Text>
                    </View>
                    <View style={[modal.rlToggle, parallelOn && compareTrans && modal.rlToggleOn]}>
                      <View style={[modal.rlThumb, parallelOn && compareTrans && modal.rlThumbOn]} />
                    </View>
                  </TouchableOpacity>
                  <View style={modal.sectionDivider} />
                  <Text style={modal.sectionTitle}>{t('reader.trans.english')}</Text>
                  {/* apiOnly excluded: the ESV can't be loaded without the reader's key and a live request. */}
                  {TRANSLATIONS.filter(t => !t.greekOnly && !t.otOriginal && !t.otOnly && !t.apiOnly && !t.otherLang && t.key !== translation).map(t =>
                    renderTransRow(t, compareTrans === t.key, () => {
                      setCompareTrans(t.key); setParallelOn(true); setSplitOn(false); splitOnRef.current = false; saveSplitSetting('split_on', '0'); setTranslationPickerOpen(false)
                    })
                  )}
                  <View style={modal.sectionDivider} />
                  <Text style={modal.sectionTitle}>{t('reader.trans.otherLang')}</Text>
                  {TRANSLATIONS.filter(t => t.otherLang && t.key !== translation).map(t =>
                    renderTransRow(t, compareTrans === t.key, () => {
                      setCompareTrans(t.key); setParallelOn(true); setSplitOn(false); splitOnRef.current = false; saveSplitSetting('split_on', '0'); setTranslationPickerOpen(false)
                    })
                  )}
                  <View style={modal.sectionDivider} />
                  <Text style={modal.sectionTitle}>{t('reader.trans.greekNt')}</Text>
                  {TRANSLATIONS.filter(t => t.greekOnly && t.key !== translation).map(t =>
                    renderTransRow(t, compareTrans === t.key, () => {
                      setCompareTrans(t.key); setParallelOn(true); setSplitOn(false); splitOnRef.current = false; saveSplitSetting('split_on', '0'); setTranslationPickerOpen(false)
                    })
                  )}
                  <View style={modal.sectionDivider} />
                  <Text style={modal.sectionTitle}>{t('reader.trans.otOriginals')}</Text>
                  {TRANSLATIONS.filter(t => t.otOriginal && t.key !== translation).map(t =>
                    renderTransRow(t, compareTrans === t.key, () => {
                      setCompareTrans(t.key); setParallelOn(true); setSplitOn(false); splitOnRef.current = false; saveSplitSetting('split_on', '0'); setTranslationPickerOpen(false)
                    })
                  )}
                  <View style={modal.sectionDivider} />
                  <Text style={modal.sectionTitle}>{t('reader.trans.englishOt')}</Text>
                  {TRANSLATIONS.filter(t => t.otOnly && t.key !== translation).map(t =>
                    renderTransRow(t, compareTrans === t.key, () => {
                      setCompareTrans(t.key); setParallelOn(true); setSplitOn(false); splitOnRef.current = false; saveSplitSetting('split_on', '0'); setTranslationPickerOpen(false)
                    })
                  )}
                </>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Verses */}
      {esvFallback && !loading && (
        <Text style={styles.esvFallbackNote}>{t('reader.apiBusy', { trans: source })}</Text>
      )}
      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.accent} size="large" />
        </View>
      ) : esvNeedsSetup ? (
        <View style={styles.center}>
          <Ionicons name="key-outline" size={42} color={colors.accent} style={{ marginBottom: 14 }} />
          <Text style={styles.errorText}>The ESV needs a free key</Text>
          <Text style={styles.errorSubText}>
            The ESV is copyrighted, so Crossway serves it from their own system rather than letting
            apps bundle it. A free personal key unlocks it — we'll walk you through it.
          </Text>
          <TouchableOpacity
            style={styles.esvSetupBtn}
            activeOpacity={0.8}
            onPress={() => setEsvSetupOpen(true)}
          >
            <Text style={styles.esvSetupBtnText}>Show me how</Text>
          </TouchableOpacity>
        </View>
      ) : loadError ? (
        <View style={styles.center}>
          <Text style={styles.errorText}>{loadError}</Text>
        </View>
      ) : isGreekTrans && !isNT ? (
        <View style={styles.center}>
          <Text style={styles.errorText}>{t('reader.greekOnly', { trans: translation })}</Text>
          <Text style={styles.errorSubText}>{t('reader.greekOnly.sub')}</Text>
        </View>
      ) : isOTTrans && isNT ? (
        <View style={styles.center}>
          <Text style={styles.errorText}>{t('reader.otOnly', { trans: translation })}</Text>
          <Text style={styles.errorSubText}>{t('reader.otOnly.sub')}</Text>
        </View>
      ) : chapter === 0 && !isApocrypha && prefaceData ? (
        <CanonicalPrefaceView
          book={book}
          preface={prefaceData}
          fontSize={fontSize}
          onNavigate={(b, ch, v, et) =>
            navigation.setParams({ book: b, chapter: ch, verse: v, earlyText: et, apocrypha: false })
          }
        />
      ) : chapter === 0 && isEarlyText ? (
        <EarlyTextPrefaceView
          book={book}
          fontSize={fontSize}
          onNavigate={(b, ch, v, et) =>
            navigation.setParams({ book: b, chapter: ch, verse: v, earlyText: et, apocrypha: false })
          }
        />
      ) : verses.length === 0 ? (
        <View style={styles.center}>
          <Text style={styles.errorText}>{t('reader.noVerses', { ref: t('ref.chapter', { book: bookLabel(book), chapter }) })}</Text>
        </View>
      ) : splitOn ? (
        <View style={styles.splitContainer}>
          {/* Left pane */}
          <View style={styles.splitPane}>
            <FlatList
              key={listKey}
              ref={listRef}
              data={verses}
              keyExtractor={v => `${v.verse}`}
              contentContainerStyle={styles.splitList}
              onScroll={handleScroll}
              scrollEventThrottle={80}
              onContentSizeChange={() => {
                const idx = pendingScrollIdxRef.current
                if (idx !== null) {
                  pendingScrollIdxRef.current = null
                  listRef.current?.scrollToIndex({ index: idx, animated: true, viewPosition: 0.2 })
                }
              }}
              onScrollToIndexFailed={({ averageItemLength, index }) => {
                listRef.current?.scrollToOffset({ offset: averageItemLength * index, animated: false })
                setTimeout(() => {
                  if (mountedRef.current)
                    listRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.2 })
                }, 100)
              }}
              renderItem={renderReaderRow}
              ListFooterComponent={esvNotice}
              extraData={flatListExtraData}
              windowSize={isAnnotatedTrans ? 3 : 5}
              maxToRenderPerBatch={isAnnotatedTrans ? 4 : 8}
              initialNumToRender={isAnnotatedTrans ? 8 : 15}
              removeClippedSubviews={!isDss}
            />
          </View>
          {/* Divider */}
          <View style={styles.splitDivider} />
          {/* Right pane */}
          <View style={[styles.splitPane, activeSplitPane === 'right' && styles.splitPaneActive]}>
            {/* Right pane mini-header */}
            <View style={styles.splitPaneHeader}>
              <TouchableOpacity
                style={styles.splitPaneBookBtn}
                onPress={() => {
                  setActiveSplitPane('right'); activeSplitPaneRef.current = 'right'
                  navigation.navigate('BookPicker', {
                    initialTab: (BOOK_MAP[splitBook]?.testament ?? 'OT') as 'OT' | 'NT',
                  })
                }}
                activeOpacity={0.7}
              >
                <Text style={styles.splitPaneBookLabel} numberOfLines={1}>{shortBookName(splitBook)}</Text>
                <Ionicons name="chevron-down" size={10} color={colors.textMuted} />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.splitTransBtn}
                onPress={() => { setTransPickerTab('split'); setTranslationPickerOpen(true) }}
                activeOpacity={0.7}
              >
                <Text style={styles.splitTransLabel}>{splitTranslation}</Text>
                <Ionicons name="chevron-down" size={9} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            {splitVerses.length > 0 ? (
              <FlatList
                ref={splitFlatListRef}
                data={splitVerses}
                onContentSizeChange={() => {
                  const target = splitScrollVerseRef.current
                  // Ignore the previous chapter's list still on screen while the new one loads.
                  if (!target || splitVerses[0]?.book !== target.book || splitVerses[0]?.chapter !== target.chapter) return
                  const idx = splitVerses.findIndex(v => v.verse === target.verse)
                  if (idx < 0) return
                  splitScrollVerseRef.current = null
                  if (idx > 0) splitFlatListRef.current?.scrollToIndex({ index: idx, animated: true, viewPosition: 0.1 })
                }}
                onScrollToIndexFailed={({ index, averageItemLength }) => {
                  // Row not rendered yet (windowed list): jump near it, then retry.
                  splitFlatListRef.current?.scrollToOffset({ offset: index * averageItemLength, animated: false })
                  setTimeout(() => splitFlatListRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.1 }), 120)
                }}
                keyExtractor={v => `sp_${v.verse}`}
                contentContainerStyle={styles.splitList}
                renderItem={renderSplitVerseRow}
                extraData={flatListExtraData}
                windowSize={3}
                maxToRenderPerBatch={4}
                initialNumToRender={15}
                removeClippedSubviews
              />
            ) : (
              <View style={styles.center}>
                <ActivityIndicator color={colors.accent} />
              </View>
            )}
          </View>
        </View>
      ) : readingMode && !isAnnotatedTrans && !isHebrew && !isDss ? (
        <ProseChapter
          verses={verses}
          fontSize={fontSize}
          lineHeight={lineHeight}
          fontFamily={fontFamily}
          colors={colors}
          bottomInset={bottomInset}
          footer={esvNotice}
        />
      ) : (
        <FlatList
          key={listKey}
          ref={listRef}
          data={verses}
          keyExtractor={v => `${v.verse}`}
          contentContainerStyle={styles.list}
          onScroll={handleScroll}
          scrollEventThrottle={80}
          onContentSizeChange={() => {
            const idx = pendingScrollIdxRef.current
            if (idx !== null) {
              pendingScrollIdxRef.current = null
              listRef.current?.scrollToIndex({ index: idx, animated: true, viewPosition: 0.2 })
            }
          }}
          onScrollToIndexFailed={({ averageItemLength, index }) => {
            listRef.current?.scrollToOffset({ offset: averageItemLength * index, animated: false })
            setTimeout(() => {
              if (mountedRef.current)
                listRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.2 })
            }, 100)
          }}
          renderItem={renderReaderRow}
          extraData={flatListExtraData}
          onViewableItemsChanged={onViewableItemsChanged}
          viewabilityConfig={viewabilityConfig}
          windowSize={isAnnotatedTrans ? 3 : 5}
          maxToRenderPerBatch={isAnnotatedTrans ? 4 : 8}
          initialNumToRender={isAnnotatedTrans ? 10 : 20}
          removeClippedSubviews={!isDss}
          ListHeaderComponent={psalmHeading ? (
            <TouchableOpacity
              style={styles.psalmHeadingRow}
              onPress={() => { setSelected({ book, chapter, verse: 0 }); setSelectedVerse(0) }}
              activeOpacity={0.7}
            >
              <Text style={styles.psalmHeadingText}>{psalmHeading}</Text>
            </TouchableOpacity>
          ) : null}
          ListFooterComponent={isEarlyText && earlyRefs.length > 0 ? (
            <EarlyRefsSection
              refs={earlyRefs}
              colors={colors}
              onPress={onEarlyRefPress}
            />
          ) : esvNotice}
        />
      )}

      {/* Footnote popup */}
      {activeFn && (
        <View style={styles.fnPopup}>
          <Text style={styles.fnPopupMarker}>{activeFn.marker}</Text>
          <View style={styles.fnPopupDivider} />
          <Text style={styles.fnPopupContent}>{activeFn.content}</Text>
          <TouchableOpacity onPress={() => setActiveFn(null)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Ionicons name="close" size={16} color={colors.textMuted} />
          </TouchableOpacity>
        </View>
      )}

      {/* NASB historical-present note (same look as footnotes) */}
      {hpNoteOpen && (
        <View style={styles.fnPopup}>
          <Text style={styles.fnPopupMarker}>*</Text>
          <View style={styles.fnPopupDivider} />
          <Text style={styles.fnPopupContent}>
            <Text style={{ fontWeight: '700', color: colors.textPrimary }}>Historical present{'\n'}</Text>
            In the Greek this verb is in the present tense ("he comes", "he says"), a vivid storytelling
            style Mark uses often. The NASB puts it in the English past tense and marks it with an asterisk.
          </Text>
          <TouchableOpacity onPress={() => setHpNoteOpen(false)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Ionicons name="close" size={16} color={colors.textMuted} />
          </TouchableOpacity>
        </View>
      )}

      {/* E_LXX note popup */}
      {activeElxxNote && (
        <View style={styles.fnPopup}>
          <Text style={styles.fnPopupMarker}>[fn]</Text>
          <View style={styles.fnPopupDivider} />
          <Text style={styles.fnPopupContent}>
            {renderElxxNoteText(activeElxxNote.note, styles.crossRefLink, setScripturePreview)}
          </Text>
          <TouchableOpacity onPress={() => setActiveElxxNote(null)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Ionicons name="close" size={16} color={colors.textMuted} />
          </TouchableOpacity>
        </View>
      )}

      {/* BSB footnote popup */}
      {activeBsbFn && (
        <View style={styles.fnPopup}>
          <Text style={styles.fnPopupMarker}>[fn]</Text>
          <View style={styles.fnPopupDivider} />
          <Text style={styles.fnPopupContent}>
            {activeBsbFn.footnote.split(INLINE_SCRIPTURE_RE).map((part, i) => {
              const ref = parseBsbRef(part)
              if (ref) {
                return (
                  <Text key={i} style={styles.crossRefLink}
                    onPress={() => setScripturePreview(ref)}
                    suppressHighlighting>
                    {part}
                  </Text>
                )
              }
              return <Text key={i}>{part}</Text>
            })}
          </Text>
          <TouchableOpacity onPress={() => setActiveBsbFn(null)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Ionicons name="close" size={16} color={colors.textMuted} />
          </TouchableOpacity>
        </View>
      )}

      {/* Cross-reference bottom bar — tap ref label to open full modal */}
      {activeCrossRef && (
        <View style={styles.fnPopup}>
          <Text style={styles.fnPopupMarker}>†</Text>
          <View style={styles.fnPopupDivider} />
          <Text style={styles.fnPopupContent} numberOfLines={2}>
            <Text
              style={styles.crossRefLink}
              onPress={() => setScripturePreview({ book: activeCrossRef.ref_book, chapter: activeCrossRef.ref_chapter, verse: activeCrossRef.ref_verse, preloadedText: activeCrossRef.text || undefined })}
              suppressHighlighting
            >
              {shortBookName(activeCrossRef.ref_book)} {activeCrossRef.ref_chapter}:{activeCrossRef.ref_verse}
            </Text>
            {activeCrossRef.text ? ` — "${stripUsfm(activeCrossRef.text)}"` : ''}
          </Text>
          <TouchableOpacity onPress={() => setActiveCrossRef(null)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Ionicons name="close" size={16} color={colors.textMuted} />
          </TouchableOpacity>
        </View>
      )}

      {scripturePreview && (
        <ScripturePreviewModal
          db={db}
          book={scripturePreview.book}
          chapter={scripturePreview.chapter}
          verse={scripturePreview.verse}
          translation={translation}
          preloadedText={scripturePreview.preloadedText}
          chapterVerses={scripturePreview.chapterVerses}
          colors={colors}
          onClose={() => setScripturePreview(null)}
          onNavigate={navigateToRef}
        />
      )}

      {/* Action bar */}
      <Animated.View style={[styles.actionBar, { height: totalBarHeight, overflow: 'hidden' }]}>
        {/* Main button row */}
        <View style={styles.actionRow}>
          <TouchableOpacity style={styles.actionBtn} onPress={toggleBookmark} activeOpacity={0.7}>
            <Ionicons
              name={bookmarked ? 'bookmark' : 'bookmark-outline'}
              size={22}
              color={bookmarked ? colors.accent : colors.textSecondary}
            />
            <Text style={[styles.actionLabel, bookmarked && styles.actionLabelActive]}>
              {bookmarked ? t('reader.bookmarked') : t('reader.bookmark')}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.actionBtn}
            onPress={() => setShowColorPicker(p => !p)}
            activeOpacity={0.7}
          >
            <View style={styles.highlightIconWrap}>
              <Ionicons name="color-fill-outline" size={22} color={currentSwatch ?? colors.textSecondary} />
              {currentSwatch && (
                <View style={[styles.highlightDot, { backgroundColor: currentSwatch }]} />
              )}
            </View>
            <Text style={[styles.actionLabel, !!currentHighlightColor && styles.actionLabelActive]}>
              {t('reader.highlight')}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.actionBtn} onPress={() => setShareModalOpen(true)} activeOpacity={0.7}>
            <Ionicons name="share-outline" size={22} color={colors.textSecondary} />
            <Text style={styles.actionLabel}>{t('reader.copyShare')}</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.actionBtn} onPress={() => setNotesOpen(true)} activeOpacity={0.7}>
            <Ionicons
              name={noteSaved.trim() ? 'pencil' : 'pencil-outline'}
              size={22}
              color={noteSaved.trim() ? colors.accent : colors.textSecondary}
            />
            <Text style={[styles.actionLabel, noteSaved.trim() && styles.actionLabelActive]}>{t('reader.notes')}</Text>
          </TouchableOpacity>
        </View>

        {/* Color picker row */}
        <View style={styles.colorRow}>
          {HIGHLIGHT_COLORS.map(c => (
            <TouchableOpacity
              key={c.key}
              style={[
                styles.colorSwatch,
                { backgroundColor: c.swatch },
                currentHighlightColor === c.key && styles.colorSwatchActive,
              ]}
              onPress={() => pickColor(c.key)}
              activeOpacity={0.75}
            />
          ))}
          {currentHighlightColor && (
            <TouchableOpacity
              style={styles.colorRemove}
              onPress={async () => {
                if (selectedVerse === null) return
                await removeHighlight(userDb, book, chapter, selectedVerse)
                setHighlights(prev => { const next = { ...prev }; delete next[selectedVerse]; return next })
                setShowColorPicker(false)
              }}
              activeOpacity={0.7}
            >
              <Ionicons name="close-circle-outline" size={20} color={colors.textMuted} />
              <Text style={styles.colorRemoveLabel}>{t('common.remove')}</Text>
            </TouchableOpacity>
          )}
        </View>
      </Animated.View>

      {/* Footer */}
      <Animated.View style={{
        transform: [{ translateY: footerSlideAnim.interpolate({ inputRange: [0, 1], outputRange: [0, footerHeight] }) }],
        marginBottom: footerSlideAnim.interpolate({ inputRange: [0, 1], outputRange: [0, -footerHeight] }),
      }}
        onLayout={e => setFooterHeight(e.nativeEvent.layout.height)}
      >
      <View style={[styles.footer, splitOn && styles.footerSplit]}>
        {splitOn ? (
          <>
            {/* Left pane half */}
            <View style={styles.splitFooterHalf}>
              <TouchableOpacity
                style={[styles.splitFooterBtn, !canGoPrev && styles.footerBtnDisabled]}
                onPress={() => canGoPrev && goChapter(-1)}
                activeOpacity={0.7}
              >
                <Ionicons name="chevron-back" size={18} color={canGoPrev ? colors.textSecondary : colors.textMuted} />
                <Text style={[styles.splitFooterLabel, !canGoPrev && styles.footerLabelDisabled]} numberOfLines={1}>
                  {abbrevBook(book)} {chapter}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.splitFooterBtn, !canGoNext && styles.footerBtnDisabled]}
                onPress={() => canGoNext && goChapter(1)}
                activeOpacity={0.7}
              >
                <Text style={[styles.splitFooterLabel, !canGoNext && styles.footerLabelDisabled]} numberOfLines={1}>
                  {abbrevBook(book)} {chapter}
                </Text>
                <Ionicons name="chevron-forward" size={18} color={canGoNext ? colors.textSecondary : colors.textMuted} />
              </TouchableOpacity>
            </View>
            {/* Divider — lines up with the content pane divider */}
            <View style={styles.splitFooterDivider} />
            {/* Right pane half */}
            <View style={styles.splitFooterHalf}>
              <TouchableOpacity
                style={[styles.splitFooterBtn, !canSplitGoPrev && styles.footerBtnDisabled]}
                onPress={() => canSplitGoPrev && goSplitChapter(-1)}
                activeOpacity={0.7}
              >
                <Ionicons name="chevron-back" size={18} color={canSplitGoPrev ? colors.accent : colors.textMuted} />
                <Text style={[styles.splitFooterLabel, { color: colors.accent }, !canSplitGoPrev && styles.footerLabelDisabled]} numberOfLines={1}>
                  {abbrevBook(splitBook)} {splitChapter}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.splitFooterBtn, !canSplitGoNext && styles.footerBtnDisabled]}
                onPress={() => canSplitGoNext && goSplitChapter(1)}
                activeOpacity={0.7}
              >
                <Text style={[styles.splitFooterLabel, { color: colors.accent }, !canSplitGoNext && styles.footerLabelDisabled]} numberOfLines={1}>
                  {abbrevBook(splitBook)} {splitChapter}
                </Text>
                <Ionicons name="chevron-forward" size={18} color={canSplitGoNext ? colors.accent : colors.textMuted} />
              </TouchableOpacity>
            </View>
          </>
        ) : (
          <>
            <TouchableOpacity
              style={[styles.footerBtn, !canGoPrev && styles.footerBtnDisabled]}
              onPress={() => canGoPrev && goChapter(-1)}
              activeOpacity={0.7}
            >
              <Ionicons name="chevron-back" size={20} color={canGoPrev ? colors.textSecondary : colors.textMuted} />
              <Text style={[styles.footerLabel, !canGoPrev && styles.footerLabelDisabled]}>{t('reader.prev')}</Text>
            </TouchableOpacity>

            {selectedVerse !== null && (
              <TouchableOpacity
                style={styles.studyBtn}
                onPress={() => navigation.getParent()?.navigate('Study' as never)}
                activeOpacity={0.8}
              >
                <Ionicons name="school-outline" size={15} color={colors.bgPrimary} />
                <Text style={styles.studyBtnLabel}>{t('reader.study')}</Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[styles.footerBtn, !canGoNext && styles.footerBtnDisabled]}
              onPress={() => canGoNext && goChapter(1)}
              activeOpacity={0.7}
            >
              <Text style={[styles.footerLabel, !canGoNext && styles.footerLabelDisabled]}>{t('reader.next')}</Text>
              <Ionicons name="chevron-forward" size={20} color={canGoNext ? colors.textSecondary : colors.textMuted} />
            </TouchableOpacity>
          </>
        )}
      </View>
      </Animated.View>

      {showFab && selectedVerse === null && (
        <TouchableOpacity style={styles.tourFab} onPress={openTutorial} activeOpacity={0.85}>
          <Text style={styles.tourFabText}>?</Text>
        </TouchableOpacity>
      )}

      {selectedVerse !== null && (
        <ShareModal
          visible={shareModalOpen}
          onClose={() => setShareModalOpen(false)}
          book={book}
          chapter={chapter}
          verses={verses}
          anchorVerse={selectedVerse}
          translation={shownTranslation}
          bsbFoldedOn={bsbFoldedOn}
        />
      )}

      <KeyModal visible={dssKeyOpen} onClose={() => setDssKeyOpen(false)}
        title="DSS Text Key" entries={DSS_KEY_ENTRIES}
        footer="Multiple readings per verse reflect different scroll manuscripts attesting the same passage." />
      <KeyModal visible={bsbKeyOpen} onClose={() => setBsbKeyOpen(false)}
        title="BSB Text Key"
        entries={BSB_KEY_ENTRIES.map(e => e.id === 'fold'
          ? { ...e, toggle: bsbFoldedOn, onToggle: () => setBsbFoldedOn(v => !v) }
          : e)}
        footer="The Berean Standard Bible uses these markers to show where the translation departs from a strict word-for-word rendering." />

      <ConcordanceModal
        visible={concordanceOpen}
        word={concordanceWord}
        results={concordanceResults}
        loading={concordanceLoading}
        onClose={() => setConcordanceOpen(false)}
        onNavigate={(b, ch, v) => navigation.setParams({ book: b, chapter: ch, verse: v, apocrypha: false })}
      />

      <StrongsModal
        visible={strongsOpen}
        entry={strongsEntry}
        loading={strongsLoading}
        concordanceCount={strongsConcResults.reduce((sum, r) => sum + r.word_count, 0)}
        concordanceLoading={strongsConcLoading}
        wordTranslit={strongsWordTranslit}
        onClose={() => setStrongsOpen(false)}
        onSeeOccurrences={() => { setStrongsOpen(false); setStrongsConcOpen(true) }}
        onSeeTranslations={() => { setStrongsOpen(false); setStrongsTransVariantsOpen(true) }}
        onGoToWords={() => {
          setStrongsOpen(false)
          const v = currentStrongsVerseRef.current
          setSelectedVerse(v)
          setSelected({ book, chapter, verse: v })
          setWordFocus(currentStrongsRef.current)
          navigation.getParent()?.navigate('Study' as never)
        }}
      />

      <StrongsConcordanceModal
        visible={strongsConcOpen}
        lemma={strongsConcLemmaRef.current}
        translit={strongsConcTranslitRef.current}
        lang={strongsConcLangRef.current}
        results={strongsConcResults}
        loading={strongsConcLoading}
        onClose={() => setStrongsConcOpen(false)}
        onNavigate={(b, ch, v) => {
          setStrongsConcOpen(false)
          navigation.setParams({ book: b, chapter: ch, verse: v, apocrypha: false } as any)
        }}
      />
      <TranslationVariantsModal
        visible={strongsTransVariantsOpen}
        onClose={() => setStrongsTransVariantsOpen(false)}
        results={strongsConcResults}
        entry={strongsEntry}
        strongs={currentStrongsRef.current}
        onNavigate={(b, ch, v) => {
          setStrongsTransVariantsOpen(false)
          navigation.setParams({ book: b, chapter: ch, verse: v, apocrypha: false } as any)
        }}
      />

      {/* Notes modal */}
      <Modal visible={notesOpen} transparent animationType="slide" onRequestClose={() => setNotesOpen(false)}>
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <TouchableOpacity style={modal.overlay} activeOpacity={1} onPress={() => setNotesOpen(false)} />
          <View style={noteModal.sheet}>
            <View style={noteModal.header}>
              <Text style={noteModal.title}>
                {t('reader.note.title', { ref: t('ref.verse', { book: bookLabel(book), chapter, verse: selectedVerse ?? '' }) })}
              </Text>
              <View style={noteModal.headerRight}>
                {!!noteSaved.trim() && (
                  <TouchableOpacity onPress={handleNoteDelete} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                    <Ionicons name="trash-outline" size={20} color={colors.textMuted} />
                  </TouchableOpacity>
                )}
                <TouchableOpacity onPress={() => setNotesOpen(false)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                  <Ionicons name="close" size={22} color={colors.textMuted} />
                </TouchableOpacity>
              </View>
            </View>
            <Text style={noteModal.hint}>
              {noteText !== noteSaved ? t('reader.note.saving') : noteSaved.trim() ? t('reader.note.saved') : t('reader.note.empty')}
            </Text>
            <TextInput
              style={noteModal.input}
              value={noteText}
              onChangeText={handleNoteChange}
              multiline
              placeholder={t('reader.note.placeholder')}
              placeholderTextColor={colors.textMuted}
              textAlignVertical="top"
              autoCorrect
              autoFocus
            />
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <EsvSetupModal visible={esvSetupOpen} onClose={() => setEsvSetupOpen(false)} />
    </View>
    </GestureDetector>
  )
}

const _styleCache = new WeakMap<object, Map<string, any>>()

const makeStyles = (c: ThemeColors, verseLineHeight = 28, verseFontSize = 17, fontFamily?: string, fontScope: FontScopeKey = 'verses') => {
  let m = _styleCache.get(c)
  if (!m) _styleCache.set(c, m = new Map())
  const k = `${verseLineHeight}|${verseFontSize}|${fontFamily ?? ''}|${fontScope}`
  if (m.has(k)) return m.get(k)!
  const globalFont = fontScope === 'all' ? fontFamily : undefined
  const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: c.bgPrimary },
  center:      { flex: 1, alignItems: 'center', justifyContent: 'center' },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: c.bgSecondary,
    paddingHorizontal: 16,
    paddingTop: (StatusBar.currentHeight ?? 0) + 10,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: c.border,
  },
  headerTitle: { flexDirection: 'row', alignItems: 'center', flex: 1 },
  bookName: { fontSize: 18, fontWeight: '700', color: c.textPrimary, letterSpacing: 0.2, fontFamily: globalFont },
  translationBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 3,
    paddingHorizontal: 10, paddingVertical: 6,
    backgroundColor: c.bgTertiary, borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth, borderColor: c.border,
    marginLeft: 10,
  },
  translationLabel: { fontSize: 12, fontWeight: '700', color: c.textSecondary, letterSpacing: 0.5, fontFamily: globalFont },

  chapterBtn: {
    paddingHorizontal: 14, paddingVertical: 6,
    backgroundColor: c.accentDim, borderRadius: 8, marginLeft: 8,
  },
  chapterNum: { fontSize: 16, fontWeight: '700', color: c.accent, fontFamily: globalFont },

  errorText:    { color: c.textMuted, fontSize: 13, textAlign: 'center', paddingHorizontal: 24 },
  errorSubText: { color: c.textMuted, fontSize: 13, textAlign: 'center', paddingHorizontal: 24, marginTop: 8, opacity: 0.6 },

  esvSetupBtn: {
    marginTop: 20, paddingHorizontal: 24, paddingVertical: 12,
    borderRadius: 12, backgroundColor: c.accent,
  },
  esvSetupBtnText: { fontSize: 15, fontWeight: '700', color: c.bgPrimary },
  esvFallbackNote: {
    fontSize: 12, color: c.textMuted, fontStyle: 'italic', textAlign: 'center',
    paddingHorizontal: 16, paddingVertical: 6,
  },
  esvCopyright: {
    fontSize: 10, lineHeight: 15, color: c.textMuted,
    textAlign: 'center', paddingHorizontal: 24, paddingTop: 20, paddingBottom: 8,
    opacity: 0.7,
  },

  tourFab: {
    position: 'absolute', bottom: 72, right: 16,
    width: 42, height: 42, borderRadius: 21,
    backgroundColor: c.accent,
    alignItems: 'center', justifyContent: 'center',
    elevation: 6,
    shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.3, shadowRadius: 4,
  },
  tourFabText: { fontSize: 20, fontWeight: '700', color: c.bgPrimary, lineHeight: 24 },

  apocBadge: {
    paddingHorizontal: 10, paddingVertical: 6,
    backgroundColor: c.bgTertiary, borderRadius: 8, marginLeft: 10,
    borderWidth: StyleSheet.hairlineWidth, borderColor: c.border,
  },
  apocBadgeText: { fontSize: 11, fontWeight: '700', color: c.textMuted, letterSpacing: 0.4 },

  list: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 80 },
  splitList: { paddingHorizontal: 10, paddingTop: 8, paddingBottom: 80 },

  splitBtn: { padding: 4, marginLeft: 4 },
  splitBtnActive: {},

  splitContainer: { flex: 1, flexDirection: 'row' },
  splitDivider: { width: StyleSheet.hairlineWidth, backgroundColor: c.border },
  splitPane: { flex: 1, flexDirection: 'column' },
  splitPaneActive: { borderTopWidth: 2, borderTopColor: c.accent },
  splitPaneHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 10, paddingVertical: 7,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border,
    backgroundColor: c.bgSecondary,
  },
  splitPaneBookBtn: { flexDirection: 'row', alignItems: 'center', gap: 3, flex: 1, minWidth: 0 },
  splitPaneBookLabel: { fontSize: 12, fontWeight: '700', color: c.textPrimary, flexShrink: 1 },
  splitTransBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, marginLeft: 6 },
  splitTransLabel: { fontSize: 11, fontWeight: '700', color: c.textMuted },

  splitFooterBtn: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingVertical: 4, flex: 1, justifyContent: 'center' },
  splitFooterLabel: { fontSize: 12, fontWeight: '600', color: c.textSecondary, fontFamily: globalFont },
  splitFooterDivider: { width: StyleSheet.hairlineWidth, backgroundColor: c.border, alignSelf: 'stretch', marginVertical: 2 },
  verseRow: {
    flexDirection: 'row', paddingVertical: 8,
    paddingHorizontal: 10, borderRadius: 6, marginVertical: 1,
  },
  verseRowSelected: { backgroundColor: c.accentDim },
  verseRowMirror: { borderLeftWidth: 2, borderLeftColor: c.accent, paddingLeft: 8 },
  verseNum: {
    fontSize: 11, fontWeight: '700', color: c.textMuted,
    minWidth: 24, marginTop: 3, marginRight: 8,
  },
  verseBody: { flex: 1 },
  earlyTextParagraph: { marginTop: 10 },
  verseText: { fontSize: verseFontSize, lineHeight: verseLineHeight, color: c.textPrimary, fontFamily },
  focusBold: { fontWeight: '800' as const },
  verseWordWrap: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, flex: 1, alignContent: 'flex-start' },
  verseBodyRow:      { flexDirection: 'row', alignItems: 'flex-start' },
  comparePrimary:    { flex: 1 },
  compareDivider:    { width: StyleSheet.hairlineWidth, backgroundColor: c.border, alignSelf: 'stretch', marginHorizontal: 8 },
  compareSecondary:  { flex: 1 },
  compareLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8,
    color: c.textMuted,
    textTransform: 'uppercase',
    marginBottom: 3,
  },
  compareText: { fontSize: verseFontSize - 2, lineHeight: verseLineHeight - 2, color: c.textPrimary, fontStyle: 'italic', fontFamily },
  psalmHeadingRow: {
    paddingHorizontal: 10, paddingVertical: 10,
    marginBottom: 4,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border,
  },
  psalmHeadingText: {
    fontSize: verseFontSize - 2, lineHeight: verseLineHeight - 2,
    color: c.textMuted, fontStyle: 'italic', fontFamily,
  },
  verseTextSelected: { color: c.textAccent },
  redLetterText: { color: '#D03030' },
  redLetterSelected: { color: '#FF6B6B' },
  italicText: { fontStyle: 'italic' },
  capsText: { textTransform: 'uppercase' as const },
  fnMarker: { color: c.accent, fontSize: 14, fontWeight: '700' },
  bsbFnMarker: { color: c.accent, fontSize: 13, fontWeight: '700' },
  fnMarkerSelected: { color: '#7ab8e8' },
  crossRefMarker: { color: c.accent, fontSize: 18, fontWeight: '600', paddingHorizontal: 4 },
  hpMarker: { color: c.textMuted, fontSize: 12 },
  crossRefLink: { color: c.accent, fontWeight: '600', textDecorationLine: 'underline' },
  inlineScriptureRef: { color: c.accent, textDecorationLine: 'underline' },
  fnPopup: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: c.bgCard,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: c.border,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  fnPopupMarker: { color: c.accent, fontSize: 14, fontWeight: '700', minWidth: 16 },
  fnPopupDivider: { width: StyleSheet.hairlineWidth, backgroundColor: c.border, alignSelf: 'stretch' },
  fnPopupContent: { flex: 1, color: c.textSecondary, fontSize: 13, lineHeight: 19, fontFamily: globalFont },

  actionBar: {
    backgroundColor: c.bgTertiary,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: c.borderLight,
  },
  actionRow: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
  },
  actionBtn: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 6, gap: 2 },
  actionLabel: { fontSize: 10, color: c.textMuted, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.4 },
  actionLabelActive: { color: c.accent },

  highlightIconWrap: { position: 'relative' },
  highlightDot: {
    position: 'absolute', bottom: -2, right: -2,
    width: 8, height: 8, borderRadius: 4,
    borderWidth: 1, borderColor: c.bgTertiary,
  },

  colorRow: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    paddingHorizontal: 20,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: c.border,
  },
  colorSwatch: {
    width: 30, height: 30, borderRadius: 15,
    borderWidth: 2, borderColor: 'transparent',
  },
  colorSwatchActive: {
    borderColor: c.textPrimary,
    transform: [{ scale: 1.15 }],
  },
  colorRemove: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    marginLeft: 8, paddingLeft: 12,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: c.border,
  },
  colorRemoveLabel: { fontSize: 12, color: c.textMuted, fontWeight: '600' },

  footer: {
    flexDirection: 'row', justifyContent: 'space-between',
    backgroundColor: c.bgSecondary,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border,
    paddingHorizontal: 24, paddingVertical: 10,
  },
  footerSplit: { paddingHorizontal: 0 },
  splitFooterHalf: { flex: 1, flexDirection: 'row' },
  footerBtn:           { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4 },
  footerBtnDisabled:   { opacity: 0.3 },
  footerLabel:         { fontSize: 14, fontWeight: '600', color: c.textSecondary, fontFamily: globalFont },
  footerLabelDisabled: { color: c.textMuted },
  studyBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    backgroundColor: c.accent, borderRadius: 20,
    paddingHorizontal: 16, paddingVertical: 8,
  },
  studyBtnLabel: { fontSize: 14, fontWeight: '700', color: c.bgPrimary },
  strongsNum:         { fontSize: 10, color: c.accent, fontWeight: '700' },
  strongsNumSelected: { color: '#7ab8e8' },
  dssReadingDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: c.border,
    marginVertical: 6,
  },
  hebrewText: {
    textAlign: 'right' as const,
    writingDirection: 'rtl' as const,
  },
  dssLacunaText:        { color: c.textMuted, fontSize: verseFontSize * 0.85 },
  dssUncertainText:     { color: '#5B9BD5' },
  dssSupralinearText:   { fontSize: verseFontSize * 0.85 },
  dssUncertainSupraText:{ color: '#5B9BD5', fontSize: verseFontSize * 0.85 },
  dssKeyBtn: {
    paddingHorizontal: 10, paddingVertical: 6,
    borderRadius: 8, marginLeft: 8,
    borderWidth: 1.5, borderColor: '#D4A843',
  },
  dssKeyLabel: { fontSize: 12, fontWeight: '700', color: '#D4A843', letterSpacing: 0.5 },
  })
  m.set(k, s)
  return s
}

const makeModal = (c: ThemeColors) => StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: c.bgSecondary,
    borderTopLeftRadius: 20, borderTopRightRadius: 20,
    paddingTop: 20, paddingBottom: 32, maxHeight: '85%',
  },
  title: { fontSize: 17, fontWeight: '700', color: c.textPrimary, textAlign: 'center', paddingHorizontal: 20, marginBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  rowLabel: { fontSize: 15, color: c.textSecondary, fontWeight: '600' },
  stepper: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: c.bgTertiary, borderRadius: 10, overflow: 'hidden',
  },
  stepBtn: { paddingHorizontal: 16, paddingVertical: 10 },
  stepValue: { fontSize: 17, fontWeight: '700', color: c.textPrimary, minWidth: 36, textAlign: 'center' },
  preview: {
    backgroundColor: c.bgCard, borderRadius: 10, maxHeight: 180,
    borderWidth: StyleSheet.hairlineWidth, borderColor: c.border,
  },
  previewRef:  { fontSize: 13, fontWeight: '700', color: c.accent, marginBottom: 6 },
  previewText: { fontSize: 14, lineHeight: 22, color: c.textPrimary },
  previewNum:  { fontWeight: '700', color: c.textMuted },
  btnRow: { flexDirection: 'row', gap: 12 },
  cancelBtn: {
    flex: 1, paddingVertical: 14, borderRadius: 12,
    backgroundColor: c.bgTertiary, alignItems: 'center',
  },
  cancelLabel: { fontSize: 15, fontWeight: '600', color: c.textSecondary },
  shareBtn: {
    flex: 1, paddingVertical: 14, borderRadius: 12,
    backgroundColor: c.accent, alignItems: 'center',
    flexDirection: 'row', justifyContent: 'center', gap: 6,
  },
  shareLabel: { fontSize: 14, fontWeight: '700', color: c.bgPrimary },
  copyBtn: {
    flex: 1, paddingVertical: 14, borderRadius: 12,
    backgroundColor: c.bgTertiary, alignItems: 'center',
    flexDirection: 'row', justifyContent: 'center', gap: 6,
    borderWidth: StyleSheet.hairlineWidth, borderColor: c.accent,
  },
  copyLabel: { fontSize: 14, fontWeight: '700', color: c.accent },
  shareSheet: {
    backgroundColor: c.bgSecondary,
    borderTopLeftRadius: 20, borderTopRightRadius: 20,
    paddingTop: 20, height: '62%',
  },
  sharePreview: {
    flex: 1, marginHorizontal: 20, marginBottom: 16,
    backgroundColor: c.bgCard, borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth, borderColor: c.border,
  },
  shareBtnRow: { flexDirection: 'row', gap: 10, paddingHorizontal: 20 },

  tabs: {
    flexDirection: 'row',
    marginHorizontal: 20, marginBottom: 8,
    backgroundColor: c.bgTertiary,
    borderRadius: 10, padding: 3,
  },
  tab: {
    flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: 'center',
  },
  tabActive: { backgroundColor: c.bgSecondary },
  tabLabel: { fontSize: 13, fontWeight: '600', color: c.textMuted },
  tabLabelActive: { color: c.textPrimary },

  translationRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingVertical: 14, paddingHorizontal: 4,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border,
  },

  sectionDivider: { height: StyleSheet.hairlineWidth, backgroundColor: c.border, marginVertical: 4 },
  sectionTitle: { fontSize: 11, fontWeight: '600', color: c.textMuted, letterSpacing: 0.8, textTransform: 'uppercase', paddingVertical: 8, paddingHorizontal: 4 },

  translationInfo: { gap: 2 },
  translationKey: { fontSize: 16, fontWeight: '700', color: c.textPrimary },
  translationKeyActive: { color: c.accent },
  translationFull: { fontSize: 12, color: c.textMuted },

  rlRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingVertical: 14, paddingHorizontal: 4,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border,
  },
  rlToggle: {
    width: 44, height: 26, borderRadius: 13,
    backgroundColor: c.bgTertiary,
    borderWidth: 1, borderColor: c.border,
    justifyContent: 'center', paddingHorizontal: 3,
  },
  rlToggleOn: {
    backgroundColor: '#D03030',
    borderColor: '#D03030',
  },
  rlThumb: {
    width: 18, height: 18, borderRadius: 9,
    backgroundColor: c.textMuted,
  },
  rlThumbOn: {
    backgroundColor: '#fff',
    alignSelf: 'flex-end',
  },
  disabledText: { color: c.textMuted },
})

const makeConc = (c: ThemeColors) => StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: c.bgSecondary,
    borderTopLeftRadius: 20, borderTopRightRadius: 20,
    paddingTop: 20, maxHeight: '75%',
  },
  header: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start',
    paddingHorizontal: 20, paddingBottom: 16,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border,
  },
  word:  { fontSize: 18, fontWeight: '700', color: c.textPrimary, fontFamily: 'serif' },
  pronun: { fontSize: 13, color: c.textSecondary, fontStyle: 'italic', marginTop: 2 },
  count: { fontSize: 13, color: c.textMuted, marginTop: 3 },
  empty: { textAlign: 'center', color: c.textMuted, padding: 40 },
  row:   { paddingHorizontal: 20, paddingVertical: 12 },
  ref:   { fontSize: 13, fontWeight: '700', color: c.accent, marginBottom: 3 },
  text:  { fontSize: 14, lineHeight: 20, color: c.textSecondary },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: c.border, marginLeft: 20 },
  transBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    marginHorizontal: 16, marginTop: 4,
    paddingVertical: 12, borderRadius: 12,
    borderWidth: 1, borderColor: c.accent, backgroundColor: c.accentDim,
  },
  transBtnLabel: { fontSize: 14, fontWeight: '700', color: c.accent },
  goToWordsBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    marginHorizontal: 16, marginBottom: 20, marginTop: 4,
    paddingVertical: 12, borderRadius: 12,
    backgroundColor: c.accent,
  },
  goToWordsBtnLabel: { fontSize: 14, fontWeight: '700', color: c.bgPrimary },
  occBtn: {
    paddingHorizontal: 8, paddingVertical: 3,
    borderRadius: 12, borderWidth: 1,
    borderColor: c.accent,
    backgroundColor: c.accentDim,
  },
  occBtnLabel: { fontSize: 12, fontWeight: '600', color: c.accent },
})

const makeNoteModal = (c: ThemeColors) => StyleSheet.create({
  sheet: {
    backgroundColor: c.bgSecondary,
    borderTopLeftRadius: 20, borderTopRightRadius: 20,
    paddingTop: 16, paddingHorizontal: 16, paddingBottom: 32,
    gap: 10, minHeight: 320,
  },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
  },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  title: { fontSize: 15, fontWeight: '700', color: c.textPrimary },
  hint:  { fontSize: 12, color: c.textMuted, fontStyle: 'italic' },
  input: {
    flex: 1,
    backgroundColor: c.bgCard,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: c.border,
    padding: 14,
    fontSize: 16,
    lineHeight: 26,
    color: c.textPrimary,
    minHeight: 200,
  },
})

