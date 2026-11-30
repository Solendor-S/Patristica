import React, { useEffect, useState, useMemo, useCallback, useRef } from 'react'
import {
  View, Text, FlatList, TouchableOpacity, ScrollView,
  StyleSheet, ActivityIndicator, StatusBar, TextInput,
} from 'react-native'
import { useSQLiteContext } from 'expo-sqlite'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation } from '@react-navigation/native'
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs'
import { useSelectedVerse } from '../context/SelectedVerseContext'
import { useWordFocus } from '../context/WordFocusContext'
import { useCommentary } from '../context/PackContext'
import { useTranslation } from '../context/TranslationContext'
import { getCrossRefs, getJosephusForVerse, getVariantsForVerse, getVerseText, getMaxVerse, getAllCommentaryByFather, getBibleVerseCitedByEarlyTexts, getEarlyTextRefs, searchCommentary } from '../db/queries'
import type { JosephusEntry, CommentaryEntryWithRef, EarlyTextCitation, EarlyTextRef } from '../db/queries'
import type { TextualVariant } from '../types'
import { getFatherInfo, FATHER_DATES } from '../data/fatherDates'
import { getFatherInfluences } from '../data/fatherInfluences'
import { TRADITION_COLORS } from '../data/traditionColors'
import DoctrinePanel from './DoctrinePanel'
import AquinasPanel from './AquinasPanel'
import ParallelsPanel from './ParallelsPanel'
import { parallelsForVerse } from '../data/eusebianCanons'
import EntryCard from '../components/EntryCard'
import { BOOKS, EARLY_TEXT_MAP, kjvVerse, bookLabel } from '../data/books'
import { t } from '../i18n'
import type { TKey } from '../i18n'
import { useCrossRefOrder } from '../context/CrossRefOrderContext'
import { stripUsfm } from '../data/redLetter'
import { getHistoricalForVerse, HISTORICAL_SOURCES } from '../data/historicalData'
import type { HistoricalSource } from '../data/historicalData'
import CouncilsPanel from './CouncilsPanel'
import HeresiesPanel from './HeresiesPanel'
import SchismsPanel from './SchismsPanel'
import CreedPanel from './CreedPanel'
import PersecutionPanel from './PersecutionPanel'
import CanonPanel from './CanonPanel'
import TimelinePanel from './TimelinePanel'
import WordStudyPanel from './WordStudyPanel'
import OverviewPanel from './OverviewPanel'
import MapPanel from './MapPanel'
import GuidePanel from './GuidePanel'
import PeoplePanel, { type MapPin } from './PeoplePanel'
import SyntaxPanel from './SyntaxPanel'
import { useTheme } from '../context/ThemeContext'
import type { ThemeColors } from '../theme/themes'
import type { CommentaryEntry, CrossRef, Note, RootTabParamList } from '../types'

export type StudyTab = 'guide' | 'people' | 'syntax' | 'fathers' | 'crossrefs' | 'parallels' | 'historical' | 'councils' | 'heresies' | 'schisms' | 'creeds' | 'persecution' | 'canon' | 'timeline' | 'words' | 'overview' | 'map' | 'doctrine' | 'aquinas'
type HistMode = 'verse' | 'browse'
type FatherMode = 'verse' | 'browse'
type NavProp = BottomTabNavigationProp<RootTabParamList, 'Study'>

const TRADITIONS = ['All', 'Eastern', 'Western', 'Alexandrian', 'Syrian', 'North African'] as const

// Display labels for tradition ids; the id itself is never translated
const TRADITION_KEYS: Record<string, TKey> = {
  'All': 'study.trad.All', 'Eastern': 'study.trad.Eastern', 'Western': 'study.trad.Western',
  'Alexandrian': 'study.trad.Alexandrian', 'Syrian': 'study.trad.Syrian',
  'North African': 'study.trad.North African', 'Other': 'study.trad.Other',
}
function tradLabel(name: string): string {
  const k = TRADITION_KEYS[name]
  return k ? t(k) : name
}

// Deduped + sorted base father list — computed once at module load, never changes
const FATHER_BASE_LIST = (() => {
  const seen = new Set<string>()
  return Object.entries(FATHER_DATES)
    .filter(([, info]) => info.sort >= 30 && info.sort <= 800)
    .filter(([name, info]) => {
      const key = `${info.sort}-${name.split(' ')[0]}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .sort(([, a], [, b]) => a.sort - b.sort)
})()

// ── Cross-ref card ────────────────────────────────────────

function CrossRefCard({ item, onPress }: { item: CrossRef; onPress: () => void }) {
  const { colors } = useTheme()
  const styles = useMemo(() => makeStyles(colors), [colors])
  return (
    <TouchableOpacity style={styles.card} onPress={onPress} activeOpacity={0.75}>
      <Text style={styles.crossRefLabel}>
        {t('ref.verse', { book: bookLabel(item.ref_book), chapter: item.ref_chapter, verse: item.ref_verse })}
      </Text>
      {!!item.text && <Text style={styles.crossRefText}>{stripUsfm(item.text).replace(/¶\s*/g, '').replace(/[{}]/g, '')}</Text>}
      <View style={styles.crossRefArrow}>
        <Ionicons name="arrow-forward" size={13} color={colors.accent} />
        <Text style={styles.crossRefGo}>{t('study.goToVerse')}</Text>
      </View>
    </TouchableOpacity>
  )
}

// ── Historical panel ──────────────────────────────────────

function getCategoryColor(accent: string): Record<string, string> {
  return {
    ancient_author: accent,
    archaeology:    '#6dbf6d',
    manuscript:     '#7ab8e8',
    inscription:    '#b07ee8',
  }
}

function HistoricalCard({ entry }: { entry: HistoricalSource }) {
  const { colors } = useTheme()
  const styles = useMemo(() => makeStyles(colors), [colors])
  const hist = useMemo(() => makeHist(colors), [colors])
  const CATEGORY_COLOR = useMemo(() => getCategoryColor(colors.accent), [colors.accent])
  const [expanded, setExpanded] = useState(false)
  const PREVIEW = 280
  const hasMore = entry.description.length > PREVIEW
  const body = expanded ? entry.description : entry.description.slice(0, PREVIEW) + (hasMore ? '…' : '')

  return (
    <View style={hist.card}>
      <View style={hist.cardTop}>
        <Text style={hist.cardTitle}>{entry.title}</Text>
        {!!entry.author && <Text style={hist.cardAuthor}>{entry.author}</Text>}
      </View>
      <View style={hist.meta}>
        <View style={[hist.badge, { backgroundColor: CATEGORY_COLOR[entry.category] + '22' }]}>
          <Text style={[hist.badgeText, { color: CATEGORY_COLOR[entry.category] }]}>
            {t(`study.cat.${entry.category}` as TKey)}
          </Text>
        </View>
        <Text style={hist.metaText}>{entry.date_desc}</Text>
        {!!entry.location && <Text style={hist.metaText}>· {entry.location}</Text>}
      </View>
      <Text style={hist.body}>{body}</Text>
      {hasMore && (
        <TouchableOpacity onPress={() => setExpanded(e => !e)} style={styles.expandBtn} activeOpacity={0.7}>
          <Text style={styles.expandLabel}>{expanded ? t('study.showLess') : t('study.showMore')}</Text>
          <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={14} color={colors.accent} />
        </TouchableOpacity>
      )}
      <View style={hist.significance}>
        <Text style={hist.significanceLabel}>{t('study.significance')}</Text>
        <Text style={hist.significanceText}>{entry.significance}</Text>
      </View>
      <Text style={hist.citation}>{entry.citation}</Text>
    </View>
  )
}

function JosephusCard({ entry }: { entry: JosephusEntry }) {
  const { colors } = useTheme()
  const styles = useMemo(() => makeStyles(colors), [colors])
  const hist = useMemo(() => makeHist(colors), [colors])
  const CATEGORY_COLOR = useMemo(() => getCategoryColor(colors.accent), [colors.accent])
  const [expanded, setExpanded] = useState(false)
  const PREVIEW = 280
  const hasMore = entry.text.length > PREVIEW
  const body = expanded ? entry.text : entry.text.slice(0, PREVIEW) + (hasMore ? '…' : '')

  return (
    <View style={hist.card}>
      <View style={hist.cardTop}>
        <Text style={hist.cardTitle}>{entry.ref}</Text>
        <Text style={hist.cardAuthor}>{entry.work}</Text>
      </View>
      <View style={hist.meta}>
        <View style={[hist.badge, { backgroundColor: CATEGORY_COLOR.ancient_author + '22' }]}>
          <Text style={[hist.badgeText, { color: CATEGORY_COLOR.ancient_author }]}>{t('study.cat.ancient_author')}</Text>
        </View>
        <Text style={hist.metaText}>{t('study.josephus.dates')}</Text>
        <Text style={hist.metaText}>{t('study.josephus.place')}</Text>
      </View>
      {!!entry.note && (
        <View style={hist.significance}>
          <Text style={hist.significanceLabel}>{t('study.context')}</Text>
          <Text style={hist.significanceText}>{entry.note}</Text>
        </View>
      )}
      <Text style={hist.body}>{body}</Text>
      {hasMore && (
        <TouchableOpacity onPress={() => setExpanded(e => !e)} style={styles.expandBtn} activeOpacity={0.7}>
          <Text style={styles.expandLabel}>{expanded ? t('study.showLess') : t('study.showMore')}</Text>
          <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={14} color={colors.accent} />
        </TouchableOpacity>
      )}
    </View>
  )
}

const VARIANT_BADGE_COLOR: Record<string, string> = {
  // OT — manuscript / scribal
  K: '#b07ee8', D: '#6dbf6d', A: '#7ab8e8', B: '#7ab8e8',
  C: '#7ab8e8', H: '#b07ee8', S: '#b07ee8', L: '#7ab8e8',
  X: '#e8c47a', E: '#e89a7a', R: '#e89a7a',
  // NT — critical texts
  WH: '#6dbf6d', Treg: '#7ab8e8', RP: '#b07ee8', NIV: '#e8c47a',
}

function VariantCard({ variant }: { variant: TextualVariant }) {
  const { colors } = useTheme()
  const vari = useMemo(() => makeVari(colors), [colors])
  const isOT = variant.testament === 'ot'
  const badgeColor = VARIANT_BADGE_COLOR[variant.variant_source] ?? colors.accent
  const hasReadings = !!(variant.main_english || variant.variant_english ||
                         variant.main_hebrew || variant.variant_hebrew)

  return (
    <View style={vari.card}>
      <View style={vari.header}>
        <View style={[vari.badge, { backgroundColor: badgeColor + '28' }]}>
          <Text style={[vari.badgeText, { color: badgeColor }]}>{variant.variant_source}</Text>
        </View>
        <Text style={vari.sourceLabel} numberOfLines={1}>{variant.variant_source_label}</Text>
        {!!variant.word_ref && <Text style={vari.wordRef}>{variant.word_ref}</Text>}
      </View>

      {!!variant.description && (
        <Text style={vari.description}>{variant.description}</Text>
      )}

      {hasReadings && (
        <View style={vari.readings}>
          {!!(variant.main_english || variant.main_hebrew) && (
            <View style={vari.readingRow}>
              <Text style={vari.readingLabel}>{t('study.standard')}</Text>
              <View style={vari.readingTexts}>
                {isOT && !!variant.main_hebrew && (
                  <Text style={vari.hebrew}>{variant.main_hebrew}</Text>
                )}
                {!!variant.main_english && (
                  <Text style={vari.readingText}>{variant.main_english}</Text>
                )}
              </View>
            </View>
          )}
          {!!(variant.variant_english || variant.variant_hebrew) && (
            <View style={[vari.readingRow, vari.readingRowAlt]}>
              <Text style={[vari.readingLabel, vari.readingLabelAlt]}>{t('study.variant')}</Text>
              <View style={vari.readingTexts}>
                {isOT && !!variant.variant_hebrew && (
                  <Text style={vari.hebrew}>{variant.variant_hebrew}</Text>
                )}
                {!!variant.variant_english && (
                  <Text style={vari.readingText}>{variant.variant_english}</Text>
                )}
              </View>
            </View>
          )}
        </View>
      )}
    </View>
  )
}

function VariantsSection({ variants }: { variants: TextualVariant[] }) {
  const { colors } = useTheme()
  const vari = useMemo(() => makeVari(colors), [colors])
  const [open, setOpen] = useState(true)
  if (variants.length === 0) return null

  return (
    <View style={vari.section}>
      <TouchableOpacity
        style={vari.sectionHeader}
        onPress={() => setOpen(o => !o)}
        activeOpacity={0.7}
      >
        <Ionicons name={open ? 'chevron-down' : 'chevron-forward'} size={14} color={colors.textMuted} />
        <Text style={vari.sectionTitle}>{t('study.variants')}</Text>
        <View style={vari.sectionBadge}>
          <Text style={vari.sectionBadgeText}>{variants.length}</Text>
        </View>
      </TouchableOpacity>
      {open && variants.map(v => <VariantCard key={v.id} variant={v} />)}
    </View>
  )
}

function HistoricalPanel({
  selected, mode, onModeChange,
}: {
  selected: { book: string; chapter: number; verse: number } | null
  mode: HistMode
  onModeChange: (m: HistMode) => void
}) {
  const { colors } = useTheme()
  const styles = useMemo(() => makeStyles(colors), [colors])
  const hist = useMemo(() => makeHist(colors), [colors])
  const db = useSQLiteContext()
  const [josephus, setJosephus] = useState<JosephusEntry[]>([])
  const [historical, setHistorical] = useState<HistoricalSource[]>([])
  const [variants, setVariants] = useState<TextualVariant[]>([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (mode !== 'verse' || !selected) {
      setJosephus([]); setHistorical([]); setVariants([]); return
    }
    setLoading(true)
    Promise.all([
      getJosephusForVerse(db, selected.book, selected.chapter, selected.verse),
      getVariantsForVerse(db, selected.book, selected.chapter, selected.verse),
    ]).then(([jos, vars]) => {
      setJosephus(jos)
      setHistorical(getHistoricalForVerse(selected.book, selected.chapter, selected.verse))
      setVariants(vars)
      setLoading(false)
    }).catch(() => setLoading(false))
  }, [mode, selected?.book, selected?.chapter, selected?.verse])

  const browseOT = useMemo(
    () => HISTORICAL_SOURCES.filter(s => s.testament === 'ot').sort((a, b) => a.sort_year - b.sort_year),
    [],
  )
  const browseNT = useMemo(
    () => HISTORICAL_SOURCES.filter(s => s.testament === 'nt').sort((a, b) => a.sort_year - b.sort_year),
    [],
  )
  const [otOpen, setOtOpen] = useState(true)
  const [ntOpen, setNtOpen] = useState(true)

  return (
    <View style={{ flex: 1 }}>
      {/* Verse / Browse All toggle */}
      <View style={hist.toggle}>
        <TouchableOpacity
          style={[hist.toggleBtn, mode === 'verse' && hist.toggleBtnActive]}
          onPress={() => onModeChange('verse')} activeOpacity={0.7}
        >
          <Text style={[hist.toggleLabel, mode === 'verse' && hist.toggleLabelActive]}>{t('study.verse')}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[hist.toggleBtn, mode === 'browse' && hist.toggleBtnActive]}
          onPress={() => onModeChange('browse')} activeOpacity={0.7}
        >
          <Text style={[hist.toggleLabel, mode === 'browse' && hist.toggleLabelActive]}>{t('study.browseAll')}</Text>
        </TouchableOpacity>
      </View>

      {mode === 'verse' ? (
        !selected ? (
          <View style={styles.center}>
            <Ionicons name="earth-outline" size={52} color={colors.border} />
            <Text style={styles.emptyTitle}>{t('study.noVerse')}</Text>
            <Text style={styles.emptyText}>{t('study.hist.select')}</Text>
          </View>
        ) : loading ? (
          <View style={styles.center}><ActivityIndicator color={colors.accent} size="large" /></View>
        ) : josephus.length === 0 && historical.length === 0 && variants.length === 0 ? (
          <View style={styles.center}>
            <Ionicons name="earth-outline" size={52} color={colors.border} />
            <Text style={styles.emptyTitle}>{t('study.hist.noneTitle')}</Text>
            <Text style={styles.emptyText}>{t('study.hist.noneText')}</Text>
          </View>
        ) : (
          <ScrollView contentContainerStyle={[styles.list, { gap: 10 }]}>
            {josephus.map((e, i) => <JosephusCard key={`jos-${i}`} entry={e} />)}
            {historical.map(e => <HistoricalCard key={e.source_key} entry={e} />)}
            <VariantsSection variants={variants} />
          </ScrollView>
        )
      ) : (
        <ScrollView contentContainerStyle={[styles.list, { gap: 0 }]}>
          <TouchableOpacity style={hist.sectionToggle} onPress={() => setOtOpen(o => !o)} activeOpacity={0.7}>
            <Ionicons name={otOpen ? 'chevron-down' : 'chevron-forward'} size={14} color={colors.textMuted} />
            <Text style={hist.sectionHeader}>{t('study.ot')}</Text>
            <Text style={hist.sectionCount}>{t('study.sources', { count: browseOT.length })}</Text>
          </TouchableOpacity>
          {otOpen && browseOT.map(e => <HistoricalCard key={e.source_key} entry={e} />)}

          <TouchableOpacity style={[hist.sectionToggle, { marginTop: 12 }]} onPress={() => setNtOpen(o => !o)} activeOpacity={0.7}>
            <Ionicons name={ntOpen ? 'chevron-down' : 'chevron-forward'} size={14} color={colors.textMuted} />
            <Text style={hist.sectionHeader}>{t('study.nt')}</Text>
            <Text style={hist.sectionCount}>{t('study.sourcesJosephus', { count: browseNT.length })}</Text>
          </TouchableOpacity>
          {ntOpen && browseNT.map(e => <HistoricalCard key={e.source_key} entry={e} />)}
          {ntOpen && (
            <View style={hist.josephusNote}>
              <Text style={hist.josephusNoteText}>
                {t('study.josephus.noteA')}<Text style={{ fontStyle: 'italic' }}>Antiquities of the Jews</Text>{t('study.josephus.noteB')}<Text style={{ fontStyle: 'italic' }}>The Jewish War</Text>{t('study.josephus.noteC')}
              </Text>
            </View>
          )}
        </ScrollView>
      )}
    </View>
  )
}

// ── Book order for cross-ref sorting ─────────────────────
const BOOK_ORDER = new Map(BOOKS.map((b, i) => [b.name, i]))

// ── Main screen ───────────────────────────────────────────

export default function StudyScreen() {
  const { colors } = useTheme()
  const styles = useMemo(() => makeStyles(colors), [colors])
  const hist   = useMemo(() => makeHist(colors), [colors])
  const db = useSQLiteContext()
  // commentary lives in packs when installed, otherwise it streams from the
  // online JSON — same pack-or-online arrangement as translations
  const commentaryLoader = useCommentary()
  const { selected, setSelected } = useSelectedVerse()
  const { translation } = useTranslation()
  // Commentary and cross-refs are keyed on KJV numbering; 0 matches nothing, which is
  // right for a verse with no KJV equivalent.
  const studyVerse = selected ? kjvVerse(translation, selected.book, selected.chapter, selected.verse) ?? 0 : 0
  // The selected verse in KJV numbering, for panels keyed on it (stable identity between renders)
  const studySelected = useMemo(() => selected && { ...selected, verse: studyVerse }, [selected, studyVerse])
  const navigation = useNavigation<NavProp>()

  const [activeTab, setActiveTab] = useState<StudyTab>('guide')
  const [mapPins, setMapPins] = useState<MapPin[] | null>(null)
  const [personId, setPersonId] = useState<number | null>(null)
  const [creedJumpTo, setCreedJumpTo] = useState<string | undefined>()
  const [heresyJumpTo, setHeresyJumpTo] = useState<string | undefined>()
  const [councilJumpTo, setCouncilJumpTo] = useState<string | undefined>()
  const { wordFocus } = useWordFocus()
  const { crossRefBiblicalOrder } = useCrossRefOrder()

  useEffect(() => {
    if (wordFocus && activeTab !== 'words') setActiveTab('words')
  }, [wordFocus, activeTab])
  const [entries, setEntries] = useState<CommentaryEntry[]>([])
  const [crossRefs, setCrossRefs] = useState<CrossRef[]>([])
  const [earlyCitations, setEarlyCitations] = useState<EarlyTextCitation[]>([])
  const [earlyTextRefs, setEarlyTextRefs] = useState<EarlyTextRef[]>([])
  const [crossRefPanel, setCrossRefPanel] = useState<'bible' | 'early'>('bible')
  const [histMode, setHistMode] = useState<HistMode>('verse')
  const [fatherMode, setFatherMode] = useState<FatherMode>('verse')
  // The two corpora are separate packs and mutually exclusive in the UI:
  // 'fathers' = hand-picked New Advent citations, 'legacy' = the HCF/e-Catena archive
  const [verseSource, setVerseSource] = useState<'fathers' | 'legacy'>('fathers')
  const [browseFather, setBrowseFather] = useState<string | null>(null)
  const [browseEntries, setBrowseEntries] = useState<CommentaryEntryWithRef[]>([])
  const [loadingBrowse, setLoadingBrowse] = useState(false)
  const [returnTab, setReturnTab] = useState<StudyTab | null>(null)
  const [fatherQuery, setFatherQuery] = useState('')
  const [activeTradition, setActiveTradition] = useState<string | null>(null)
  const [commentaryInput, setCommentaryInput] = useState('')
  const [commentaryResults, setCommentaryResults] = useState<CommentaryEntryWithRef[]>([])
  const [commentarySearching, setCommentarySearching] = useState(false)
  const commentaryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    clearTimeout(commentaryTimer.current)
    if (commentaryInput.length < 2) { setCommentaryResults([]); setCommentarySearching(false); return }
    commentaryTimer.current = setTimeout(() => {
      setCommentarySearching(true)
      searchCommentary(commentaryLoader.fathers, commentaryInput)
        .then(rows => { setCommentaryResults(rows); setCommentarySearching(false) })
        .catch(() => setCommentarySearching(false))
    }, 700)
    return () => clearTimeout(commentaryTimer.current)
  }, [commentaryInput, commentaryLoader.fathers])

  const filteredEntries = useMemo(
    () => activeTradition ? entries.filter(e => getFatherInfo(e.father_name)?.tradition === activeTradition) : entries,
    [entries, activeTradition]
  )

  const consensusByTradition = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const e of entries) {
      const t = getFatherInfo(e.father_name)?.tradition ?? 'Other'
      counts[t] = (counts[t] ?? 0) + 1
    }
    return counts
  }, [entries])

  const fatherList = useMemo(() => {
    const q = fatherQuery.trim().toLowerCase()
    return FATHER_BASE_LIST.filter(([name, info]) =>
      (!q ||
        name.toLowerCase().includes(q) ||
        (info.role?.toLowerCase().includes(q) ?? false) ||
        (info.location?.toLowerCase().includes(q) ?? false) ||
        (info.tradition?.toLowerCase().includes(q) ?? false)
      ) && (!activeTradition || info.tradition === activeTradition)
    )
  }, [fatherQuery, activeTradition])

  const openFather = useCallback((name: string) => {
    setBrowseFather(name)
    setFatherMode('browse')
    setLoadingBrowse(true)
    getAllCommentaryByFather(commentaryLoader.fathers, name)
      .then(rows => { setBrowseEntries(rows); setLoadingBrowse(false) })
      .catch(() => setLoadingBrowse(false))
  }, [commentaryLoader.fathers])

  const [loadingFathers, setLoadingFathers] = useState(false)
  // true when commentary had to come from the network and the network didn't answer
  const [commentaryOffline, setCommentaryOffline] = useState(false)
  const [loadingRefs, setLoadingRefs] = useState(false)
  const [verseText, setVerseText] = useState<string | null>(null)
  const [maxVerse, setMaxVerse] = useState(1)

  useEffect(() => {
    if (!selected) { setVerseText(null); return }
    Promise.all([
      getVerseText(db, selected.book, selected.chapter, studyVerse),
      getMaxVerse(db, selected.book, selected.chapter),
    ]).then(([text, max]) => {
      setVerseText(text ? stripUsfm(text).replace(/¶\s*/g, '') : text)
      setMaxVerse(max ?? 1)
    }).catch(() => {})
  }, [selected?.book, selected?.chapter, studyVerse])

  const stepVerse = useCallback((delta: number) => {
    if (!selected) return
    const next = selected.verse + delta
    if (next < 1 || next > maxVerse) return
    setSelected({ book: selected.book, chapter: selected.chapter, verse: next })
  }, [selected, maxVerse, setSelected])

  // Commentary loads on its own — its source (pack handle vs online) resolves
  // asynchronously, and that must not re-run the cross-ref/early-text queries below.
  useEffect(() => {
    if (!selected) { setEntries([]); return }
    let cancelled = false
    setLoadingFathers(true)
    commentaryLoader.load(selected.book, selected.chapter, studyVerse, verseSource)
      .then(({ entries: rows, offline }) => {
        if (cancelled) return
        setCommentaryOffline(offline)
        setEntries([...rows].sort((a, b) =>
          (getFatherInfo(a.father_name)?.sort ?? 9999) - (getFatherInfo(b.father_name)?.sort ?? 9999)))
        setLoadingFathers(false)
      })
      .catch(() => { if (!cancelled) setLoadingFathers(false) })
    return () => { cancelled = true }
  }, [selected?.book, selected?.chapter, studyVerse, verseSource, commentaryLoader.load])

  useEffect(() => {
    if (!selected) {
      setCrossRefs([]); setEarlyCitations([]); setEarlyTextRefs([])
      return
    }

    const isEarlyBook = !!EARLY_TEXT_MAP[selected.book]
    setLoadingRefs(true)
    Promise.all([
      getCrossRefs(db, selected.book, selected.chapter, studyVerse),
      isEarlyBook
        ? getEarlyTextRefs(db, selected.book, selected.chapter)
        : getBibleVerseCitedByEarlyTexts(db, selected.book, selected.chapter, studyVerse),
    ])
      .then(([refs, earlyData]) => {
        setCrossRefs(refs)
        const byType = (a: { ref_type: string }, b: { ref_type: string }) =>
          (a.ref_type === 'quote' ? 0 : 1) - (b.ref_type === 'quote' ? 0 : 1)
        if (isEarlyBook) {
          setEarlyTextRefs([...(earlyData as EarlyTextRef[])].sort(byType))
          setEarlyCitations([])
        } else {
          setEarlyCitations([...(earlyData as EarlyTextCitation[])].sort(byType))
          setEarlyTextRefs([])
        }
        setLoadingRefs(false)
      })
      .catch(() => setLoadingRefs(false))

  }, [selected?.book, selected?.chapter, studyVerse])

  const verseRef = selected
    ? t('ref.verse', { book: bookLabel(selected.book), chapter: selected.chapter, verse: selected.verse })
    : null

  const goToVerse = useCallback((ref: CrossRef) => {
    setSelected({ book: ref.ref_book, chapter: ref.ref_chapter, verse: ref.ref_verse })
    try {
      // In split-pane mode this screen runs in an independent NavigationContainer
      // and can't reach the Bible tab — setSelected above handles the Reader update.
      navigation.navigate('Bible' as any, {
        screen: 'Reader',
        params: { book: ref.ref_book, chapter: ref.ref_chapter, verse: ref.ref_verse },
      })
    } catch {}
  }, [navigation, setSelected])

  const parallelCount = useMemo(() => selected
    ? parallelsForVerse(selected.book, selected.chapter, selected.verse).reduce((n, b) => n + b.parallels.length, 0)
    : 0, [selected?.book, selected?.chapter, selected?.verse])

  const sortedCrossRefs = useMemo(() => {
    if (!crossRefBiblicalOrder) return crossRefs
    return [...crossRefs].sort((a, b) => {
      const oa = BOOK_ORDER.get(a.ref_book) ?? 999
      const ob = BOOK_ORDER.get(b.ref_book) ?? 999
      if (oa !== ob) return oa - ob
      if (a.ref_chapter !== b.ref_chapter) return a.ref_chapter - b.ref_chapter
      return a.ref_verse - b.ref_verse
    })
  }, [crossRefs, crossRefBiblicalOrder])

  const loading = activeTab === 'fathers' ? loadingFathers : activeTab === 'crossrefs' ? loadingRefs : false
  const count   = activeTab === 'fathers' ? entries.length : crossRefs.length

  const renderTraditionChips = () => (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.traditionChipsRow} contentContainerStyle={styles.chipRowContent}>
      {TRADITIONS.map(t => {
        const isActive = t === 'All' ? activeTradition === null : activeTradition === t
        return (
          <TouchableOpacity key={t} style={[styles.traditionChip, isActive && styles.traditionChipActive]} onPress={() => setActiveTradition(t === 'All' ? null : t)} activeOpacity={0.7}>
            <Text style={[styles.traditionChipText, isActive && styles.traditionChipTextActive]}>{tradLabel(t)}</Text>
          </TouchableOpacity>
        )
      })}
    </ScrollView>
  )

  // Exclusive: Hand-picked (New Advent citations, default) OR Legacy (HCF/e-Catena)
  const renderSourceChips = () => (
    <View style={[styles.chipRowContent, { flexDirection: 'row' }]}>
      {([['fathers', t('study.src.fathers')], ['legacy', t('study.src.legacy')]] as const).map(([key, label]) => (
        <TouchableOpacity
          key={key}
          style={[styles.traditionChip, verseSource === key && styles.traditionChipActive]}
          onPress={() => setVerseSource(key)}
          activeOpacity={0.7}
        >
          <Text style={[styles.traditionChipText, verseSource === key && styles.traditionChipTextActive]}>
            {label}
          </Text>
        </TouchableOpacity>
      ))}
    </View>
  )

  const renderInfluenceNetwork = () => {
    if (!browseFather) return null
    const { influencedBy, influenced } = getFatherInfluences(browseFather)
    if (influencedBy.length === 0 && influenced.length === 0) return null
    return (
      <View style={styles.browseKeyWorks}>
        <Text style={styles.browseKeyWorksLabel}>{t('study.influence')}</Text>
        {influencedBy.length > 0 && (
          <View style={styles.influenceRow}>
            <Text style={styles.influenceDir}>{t('study.shapedBy')}</Text>
            <View style={styles.influenceChips}>
              {influencedBy.map(link => (
                <TouchableOpacity key={link.to} style={styles.influenceChip} onPress={() => openFather(link.to)} activeOpacity={0.7}>
                  <Text style={styles.influenceChipText}>{link.to}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}
        {influenced.length > 0 && (
          <View style={[styles.influenceRow, { marginTop: influencedBy.length > 0 ? 6 : 0 }]}>
            <Text style={styles.influenceDir}>{t('study.shaped')}</Text>
            <View style={styles.influenceChips}>
              {influenced.map(link => (
                <TouchableOpacity key={link.from} style={styles.influenceChip} onPress={() => openFather(link.from)} activeOpacity={0.7}>
                  <Text style={styles.influenceChipText}>{link.from}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}
      </View>
    )
  }

  const renderConsensusBar = () => {
    const keys = Object.keys(consensusByTradition).filter(k => k !== 'Other')
    const otherCount = consensusByTradition['Other'] ?? 0
    if (keys.length === 0 && otherCount === 0) return null
    return (
      <View style={styles.consensusBar}>
        {keys.map(t => (
          <View key={t} style={styles.consensusItem}>
            <View style={[styles.consensusDot, { backgroundColor: TRADITION_COLORS[t] ?? '#94a3b8' }]} />
            <Text style={styles.consensusLabel}>{tradLabel(t)} <Text style={styles.consensusCount}>{consensusByTradition[t]}</Text></Text>
          </View>
        ))}
        {otherCount > 0 && (
          <View style={styles.consensusItem}>
            <View style={[styles.consensusDot, { backgroundColor: '#94a3b8' }]} />
            <Text style={styles.consensusLabel}>{tradLabel('Other')} <Text style={styles.consensusCount}>{otherCount}</Text></Text>
          </View>
        )}
      </View>
    )
  }

  const renderCommentarySearchBar = (placeholder: string, autoFocus?: boolean) => (
    <View style={[styles.fatherSearchRow, autoFocus && { marginTop: 10 }]}>
      <Ionicons name="search" size={15} color={autoFocus ? colors.accent : colors.textMuted} style={{ marginRight: 6 }} />
      <TextInput
        style={styles.fatherSearchInput}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        value={commentaryInput}
        onChangeText={setCommentaryInput}
        returnKeyType="search"
        autoCorrect={false}
        autoFocus={!!autoFocus}
      />
      {!!commentaryInput && (
        <TouchableOpacity onPress={() => setCommentaryInput('')} hitSlop={8}>
          <Ionicons name="close-circle" size={15} color={colors.textMuted} />
        </TouchableOpacity>
      )}
    </View>
  )

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Text style={styles.title}>{t('study.title')}</Text>
          {verseRef && (
            <View style={styles.verseRefRow}>
              <TouchableOpacity
                onPress={() => stepVerse(-1)}
                disabled={!selected || selected.verse <= 1}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons
                  name="chevron-back"
                  size={14}
                  color={selected && selected.verse > 1 ? colors.accent : colors.border}
                />
              </TouchableOpacity>
              <Text style={styles.verseRef}>{verseRef}</Text>
              <TouchableOpacity
                onPress={() => stepVerse(1)}
                disabled={!selected || selected.verse >= maxVerse}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons
                  name="chevron-forward"
                  size={14}
                  color={selected && selected.verse < maxVerse ? colors.accent : colors.border}
                />
              </TouchableOpacity>
            </View>
          )}
          {verseText && (
            <Text style={styles.versePreview} numberOfLines={2}>{verseText}</Text>
          )}
        </View>
        {!loading && count > 0 && (
          <Text style={styles.entryCount}>{t(count === 1 ? 'study.entries.one' : 'study.entries.other', { count })}</Text>
        )}
      </View>

      {/* Tab bar — always visible */}
      <View style={styles.tabBar}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ flex: 1 }}
          contentContainerStyle={styles.tabBarContent}
        >
          {([
            { key: 'guide',      label: t('study.tab.guide') },
            { key: 'words',      label: t('study.tab.words') },
            { key: 'syntax',     label: t('study.tab.syntax') },
            { key: 'people',     label: t('study.tab.people') },
            { key: 'overview',   label: t('study.tab.overview') },
            { key: 'fathers',    label: t('study.tab.fathers'), badge: filteredEntries.length || undefined },
            { key: 'crossrefs',  label: t('study.tab.crossrefs'),    badge: crossRefs.length || undefined },
            { key: 'parallels',  label: t('study.tab.parallels'),     badge: parallelCount || undefined },
            { key: 'aquinas',    label: t('study.tab.aquinas') },
            { key: 'doctrine',   label: t('study.tab.doctrine') },
            { key: 'historical', label: t('study.tab.historical') },
            { key: 'councils',   label: t('study.tab.councils') },
            { key: 'heresies',   label: t('study.tab.heresies') },
            { key: 'schisms',    label: t('study.tab.schisms') },
            { key: 'creeds',       label: t('study.tab.creeds') },
            { key: 'persecution',  label: t('study.tab.persecution') },
            { key: 'canon',        label: t('study.tab.canon') },
            { key: 'timeline',     label: t('study.tab.timeline') },
            { key: 'map',          label: t('study.tab.map') },
          ] as Array<{ key: StudyTab; label: string; badge?: number }>).map(tab => {
            const active = activeTab === tab.key
            return (
              <TouchableOpacity key={tab.key} style={styles.tab} onPress={() => setActiveTab(tab.key)} activeOpacity={0.7}>
                <View style={styles.tabInner}>
                  <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>{tab.label}</Text>
                  {!!tab.badge && (
                    <View style={[styles.tabBadge, active && styles.tabBadgeActive]}>
                      <Text style={[styles.tabBadgeText, active && styles.tabBadgeTextActive]}>{tab.badge}</Text>
                    </View>
                  )}
                </View>
                <View style={[styles.tabIndicator, { backgroundColor: active ? colors.accent : 'transparent' }]} />
              </TouchableOpacity>
            )
          })}
        </ScrollView>
      </View>

      <View style={{ flex: 1 }}>
        {/* Loading */}
        {loading && (
          <View style={styles.center}>
            <ActivityIndicator color={colors.accent} size="large" />
          </View>
        )}

        {/* Fathers list */}
        {!loading && activeTab === 'fathers' && (() => {
          // ── Commentary search mode ──
          if (commentaryInput.length >= 2) {
            const filteredSearchResults = activeTradition
              ? commentaryResults.filter(e => getFatherInfo(e.father_name)?.tradition === activeTradition)
              : commentaryResults
            const searchHeader = (
              <>
                {renderCommentarySearchBar(t('study.search.all'), true)}
                {renderTraditionChips()}
              </>
            )
            return (
              <View style={{ flex: 1 }}>
                {commentarySearching ? (
                  <>
                    {searchHeader}
                    <View style={styles.center}><ActivityIndicator color={colors.accent} /></View>
                  </>
                ) : (
                  <FlatList
                    data={filteredSearchResults}
                    keyExtractor={e => `${e.id}-${e.book}-${e.chapter}-${e.verse}`}
                    ListHeaderComponent={searchHeader}
                    ListEmptyComponent={
                      <View style={styles.center}>
                        <Ionicons name="search-outline" size={52} color={colors.border} />
                        {/* Searching spans the whole corpus, so unlike per-verse
                            commentary it cannot be served by the per-chapter online
                            JSON — it needs the pack. Say so rather than "no results". */}
                        {!commentaryLoader.hasFathers ? (
                          <>
                            <Text style={styles.emptyTitle}>{t('study.search.needsPackTitle')}</Text>
                            <Text style={styles.emptyText}>{t('study.search.needsPackText')}</Text>
                          </>
                        ) : (
                          <>
                            <Text style={styles.emptyTitle}>{t('study.noResults')}</Text>
                            <Text style={styles.emptyText}>
                              {activeTradition
                                ? t('study.noMatch.tradition', { tradition: tradLabel(activeTradition), query: commentaryInput })
                                : t('study.noMatch.all', { query: commentaryInput })}
                            </Text>
                          </>
                        )}
                      </View>
                    }
                    contentContainerStyle={styles.list}
                    renderItem={({ item }) => (
                      <EntryCard
                        entry={item}
                        book={item.book}
                        chapter={item.chapter}
                        verse={item.verse}
                        verseRef={t('ref.verse', { book: bookLabel(item.book), chapter: item.chapter, verse: item.verse })}
                      />
                    )}
                  />
                )}
              </View>
            )
          }

          // ── Browse mode: father list ──
          if (fatherMode === 'browse' && !browseFather) {
            return (
              <View style={{ flex: 1 }}>
                <View style={styles.modeToggle}>
                  <TouchableOpacity style={[styles.modeBtn]} onPress={() => { setFatherMode('verse'); setActiveTradition(null) }} activeOpacity={0.7}>
                    <Text style={[styles.modeBtnText]}>{t('study.thisVerse')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.modeBtn, styles.modeBtnActive]} onPress={() => { setFatherMode('browse'); setActiveTradition(null) }} activeOpacity={0.7}>
                    <Text style={[styles.modeBtnText, styles.modeBtnTextActive]}>{t('study.browseFathers')}</Text>
                  </TouchableOpacity>
                </View>
                <FlatList
                  data={fatherList}
                  keyExtractor={([name]) => name}
                  ListHeaderComponent={
                    <>
                      <View style={styles.fatherSearchRow}>
                        <Ionicons name="search" size={15} color={colors.textMuted} style={{ marginRight: 6 }} />
                        <TextInput
                          style={styles.fatherSearchInput}
                          placeholder={t('study.search.fathers')}
                          placeholderTextColor={colors.textMuted}
                          value={fatherQuery}
                          onChangeText={setFatherQuery}
                          returnKeyType="search"
                          autoCorrect={false}
                        />
                        {!!fatherQuery && (
                          <TouchableOpacity onPress={() => setFatherQuery('')} hitSlop={8}>
                            <Ionicons name="close-circle" size={15} color={colors.textMuted} />
                          </TouchableOpacity>
                        )}
                      </View>
                      {renderTraditionChips()}
                    </>
                  }
                  ListEmptyComponent={
                    <View style={styles.center}>
                      <Text style={styles.emptyText}>{t('study.noFathers', { query: fatherQuery })}</Text>
                    </View>
                  }
                  contentContainerStyle={styles.list}
                  renderItem={({ item: [name, info] }) => (
                    <TouchableOpacity
                      style={styles.fatherBrowseRow}
                      activeOpacity={0.7}
                      onPress={() => openFather(name)}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={styles.fatherBrowseName}>{name}</Text>
                        {!!info.role && <Text style={styles.fatherBrowseRole}>{info.role}</Text>}
                        {!!info.location && <Text style={styles.fatherBrowseMeta}>{info.location} · {info.dates}</Text>}
                        {!info.location && <Text style={styles.fatherBrowseMeta}>{info.dates}</Text>}
                      </View>
                      {!!info.tradition && (
                        <View style={styles.traditionBadge}>
                          <Text style={styles.traditionText}>{tradLabel(info.tradition)}</Text>
                        </View>
                      )}
                      <Ionicons name="chevron-forward" size={14} color={colors.textMuted} />
                    </TouchableOpacity>
                  )}
                />
              </View>
            )
          }

          // ── Browse mode: father detail ──
          if (fatherMode === 'browse' && browseFather) {
            const info = FATHER_DATES[browseFather]
            return (
              <View style={{ flex: 1 }}>
                <View style={styles.browseHeader}>
                  <TouchableOpacity
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                    onPress={() => {
                      setBrowseFather(null)
                      setBrowseEntries([])
                      if (returnTab) { setActiveTab(returnTab); setReturnTab(null) }
                    }}
                    hitSlop={8}
                    activeOpacity={0.7}
                  >
                    <Ionicons name="arrow-back" size={18} color={colors.accent} />
                    {!!returnTab && <Text style={{ color: colors.accent, fontSize: 13, fontWeight: '500' }}>{t(`study.tab.${returnTab}` as TKey)}</Text>}
                  </TouchableOpacity>
                  <View style={{ flex: 1, marginLeft: 10 }}>
                    <Text style={styles.browseHeaderName}>{browseFather}</Text>
                    {!!info?.role && <Text style={styles.browseHeaderRole}>{info.role}{info.location ? ` · ${info.location}` : ''}</Text>}
                  </View>
                </View>
                {!!info?.keyWorks && (
                  <View style={styles.browseKeyWorks}>
                    <Text style={styles.browseKeyWorksLabel}>{t('study.keyWorks')}</Text>
                    <Text style={styles.browseKeyWorksText}>{info.keyWorks}</Text>
                  </View>
                )}
                {renderInfluenceNetwork()}
                {loadingBrowse ? (
                  <View style={styles.center}><ActivityIndicator color={colors.accent} /></View>
                ) : browseEntries.length === 0 ? (
                  <View style={styles.center}>
                    <Text style={styles.emptyText}>
                      {commentaryLoader.hasFathers
                        ? t('study.browse.none', { father: browseFather })
                        : t('study.browse.needsPack')}
                    </Text>
                  </View>
                ) : (
                  <FlatList
                    data={browseEntries}
                    keyExtractor={e => e.id.toString()}
                    contentContainerStyle={styles.list}
                    renderItem={({ item }) => (
                      <EntryCard
                        entry={item}
                        book={item.book}
                        chapter={item.chapter}
                        verse={item.verse}
                        verseRef={t('ref.verse', { book: bookLabel(item.book), chapter: item.chapter, verse: item.verse })}
                      />
                    )}
                  />
                )}
              </View>
            )
          }

          // ── Verse mode (existing) ──
          return (
            <View style={{ flex: 1 }}>
              <View style={styles.modeToggle}>
                <TouchableOpacity style={[styles.modeBtn, styles.modeBtnActive]} onPress={() => { setFatherMode('verse'); setActiveTradition(null) }} activeOpacity={0.7}>
                  <Text style={[styles.modeBtnText, styles.modeBtnTextActive]}>{t('study.thisVerse')}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.modeBtn]} onPress={() => { setFatherMode('browse'); setActiveTradition(null) }} activeOpacity={0.7}>
                  <Text style={[styles.modeBtnText]}>{t('study.browseFathers')}</Text>
                </TouchableOpacity>
              </View>
              {!selected ? (
                <View style={styles.center}>
                  <Ionicons name="book-outline" size={52} color={colors.border} />
                  <Text style={styles.emptyTitle}>{t('study.noVerse')}</Text>
                  <Text style={styles.emptyText}>{t('study.fathers.tap')}</Text>
                </View>
              ) : entries.length === 0 ? (
                <>
                  {renderSourceChips()}
                  <View style={styles.center}>
                    <Ionicons name="chatbubble-ellipses-outline" size={52} color={colors.border} />
                    {/* Commentary reads online unless a pack is installed, so an
                        empty list means either "no connection" or genuinely none —
                        never "you haven't downloaded it". */}
                    {commentaryOffline ? (
                      <>
                        <Text style={styles.emptyTitle}>{t('study.offline.title')}</Text>
                        <Text style={styles.emptyText}>{t('study.offline.text', { ref: verseRef ?? '' })}</Text>
                      </>
                    ) : (
                      <>
                        <Text style={styles.emptyTitle}>{t('study.noCommentary.title')}</Text>
                        <Text style={styles.emptyText}>
                          {t(verseSource === 'fathers' ? 'study.noCommentary.fathers' : 'study.noCommentary.legacy', { ref: verseRef ?? '' })}
                        </Text>
                      </>
                    )}
                  </View>
                </>
              ) : (() => {
                const verseHeader = (
                  <>
                    {renderSourceChips()}
                    {verseSource === 'legacy' && (
                      <Text style={styles.sourceNote}>
                        {t('study.sourceNote')}
                      </Text>
                    )}
                    {renderConsensusBar()}
                    {renderCommentarySearchBar(t('study.search.all'))}
                    {renderTraditionChips()}
                  </>
                )
                return filteredEntries.length === 0 ? (
                  <>
                    {verseHeader}
                    <View style={styles.center}>
                      <Ionicons name="filter-outline" size={52} color={colors.border} />
                      <Text style={styles.emptyTitle}>{t('study.noTradFathers', { tradition: tradLabel(activeTradition ?? '') })}</Text>
                      <Text style={styles.emptyText}>{t('study.noTradCommentary', { tradition: tradLabel(activeTradition ?? ''), ref: verseRef ?? '' })}</Text>
                    </View>
                  </>
                ) : (
                  <FlatList
                    data={filteredEntries}
                    keyExtractor={e => e.id.toString()}
                    ListHeaderComponent={verseHeader}
                    contentContainerStyle={styles.list}
                    renderItem={({ item }) => (
                      <EntryCard entry={item} book={selected.book}
                        chapter={selected.chapter} verse={selected.verse} />
                    )}
                  />
                )
              })()}
            </View>
          )
        })()}

        {/* Cross-refs: segmented panel */}
        {!loading && activeTab === 'crossrefs' && (
          !selected ? (
            <View style={styles.center}>
              <Ionicons name="book-outline" size={52} color={colors.border} />
              <Text style={styles.emptyTitle}>{t('study.noVerse')}</Text>
              <Text style={styles.emptyText}>{t('study.crossrefs.tap')}</Text>
            </View>
          ) : (() => {
            const isEarlyBook = !!EARLY_TEXT_MAP[selected.book]
            const earlyCount  = isEarlyBook ? earlyTextRefs.length : earlyCitations.length
            const earlyLabel  = isEarlyBook ? t('study.scriptureRefs') : t('study.earlyChurch')
            return (
              <View style={{ flex: 1 }}>
                {/* Segmented toggle */}
                <View style={hist.toggle}>
                  <TouchableOpacity
                    style={[hist.toggleBtn, crossRefPanel === 'bible' && hist.toggleBtnActive]}
                    onPress={() => setCrossRefPanel('bible')} activeOpacity={0.7}
                  >
                    <Text style={[hist.toggleLabel, crossRefPanel === 'bible' && hist.toggleLabelActive]}>
                      {t('study.tab.crossrefs')}{crossRefs.length > 0 ? ` (${crossRefs.length})` : ''}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[hist.toggleBtn, crossRefPanel === 'early' && hist.toggleBtnActive]}
                    onPress={() => setCrossRefPanel('early')} activeOpacity={0.7}
                  >
                    <Text style={[hist.toggleLabel, crossRefPanel === 'early' && hist.toggleLabelActive]}>
                      {earlyLabel}{earlyCount > 0 ? ` (${earlyCount})` : ''}
                    </Text>
                  </TouchableOpacity>
                </View>

                {/* Panel: Bible cross-refs */}
                {crossRefPanel === 'bible' && (
                  crossRefs.length === 0 ? (
                    <View style={styles.center}>
                      <Ionicons name="git-branch-outline" size={52} color={colors.border} />
                      <Text style={styles.emptyTitle}>{t('study.noCrossrefs')}</Text>
                      <Text style={styles.emptyText}>{t('study.noCrossrefsFor', { ref: verseRef ?? '' })}</Text>
                    </View>
                  ) : (
                    <FlatList
                      data={sortedCrossRefs}
                      keyExtractor={r => `${r.ref_book}-${r.ref_chapter}-${r.ref_verse}`}
                      contentContainerStyle={styles.list}
                      renderItem={({ item }) => (
                        <CrossRefCard item={item} onPress={() => goToVerse(item)} />
                      )}
                    />
                  )
                )}

                {/* Panel: Early text refs or citations */}
                {crossRefPanel === 'early' && (
                  earlyCount === 0 ? (
                    <View style={styles.center}>
                      <Ionicons name="time-outline" size={52} color={colors.border} />
                      <Text style={styles.emptyTitle}>
                        {isEarlyBook ? t('study.early.noScriptureTitle') : t('study.early.notCitedTitle')}
                      </Text>
                      <Text style={styles.emptyText}>
                        {isEarlyBook
                          ? t('study.early.noScriptureText')
                          : t('study.early.notCitedText')}
                      </Text>
                    </View>
                  ) : isEarlyBook ? (
                    <FlatList
                      data={earlyTextRefs}
                      keyExtractor={(r, i) => `${r.ref_book}-${r.ref_chapter}-${r.ref_verse}-${i}`}
                      contentContainerStyle={styles.list}
                      renderItem={({ item: r }) => (
                        <TouchableOpacity
                          style={styles.earlyCitationRow}
                          onPress={() => goToVerse({ ref_book: r.ref_book, ref_chapter: r.ref_chapter, ref_verse: r.ref_verse } as CrossRef)}
                          activeOpacity={0.7}
                        >
                          <View style={styles.earlyCitationMain}>
                            <Text style={styles.earlyCitationBook}>{bookLabel(r.ref_book)}</Text>
                            <Text style={styles.earlyCitationRef}> {r.ref_chapter}:{r.ref_verse}</Text>
                          </View>
                          <View style={[styles.earlyCitationBadge, r.ref_type === 'quote' && styles.earlyCitationBadgeQuote]}>
                            <Text style={styles.earlyCitationBadgeText}>{r.ref_type}</Text>
                          </View>
                          <Ionicons name="chevron-forward" size={14} color={colors.textMuted} />
                        </TouchableOpacity>
                      )}
                    />
                  ) : (
                    <FlatList
                      data={earlyCitations}
                      keyExtractor={(c, i) => `${c.book}-${c.chapter}-${i}`}
                      contentContainerStyle={styles.list}
                      renderItem={({ item: c }) => (
                        <TouchableOpacity
                          style={styles.earlyCitationRow}
                          onPress={() => {
                            try {
                              navigation.navigate('Bible' as any, {
                                screen: 'Reader',
                                params: { book: c.book, chapter: c.chapter, verse: c.verse, earlyText: true },
                              })
                            } catch {}
                          }}
                          activeOpacity={0.7}
                        >
                          <View style={styles.earlyCitationMain}>
                            <Text style={styles.earlyCitationBook}>{bookLabel(c.book)}</Text>
                            <Text style={styles.earlyCitationRef}>{t('study.chShort', { chapter: c.chapter })}</Text>
                          </View>
                          <View style={[styles.earlyCitationBadge, c.ref_type === 'quote' && styles.earlyCitationBadgeQuote]}>
                            <Text style={styles.earlyCitationBadgeText}>{c.ref_type}</Text>
                          </View>
                          <Ionicons name="chevron-forward" size={14} color={colors.textMuted} />
                        </TouchableOpacity>
                      )}
                    />
                  )
                )}
              </View>
            )
          })()
        )}

        {/* Words / Strong's */}
        {activeTab === 'words' && (
          !selected ? (
            <View style={styles.center}>
              <Ionicons name="book-outline" size={52} color={colors.border} />
              <Text style={styles.emptyTitle}>{t('study.noVerse')}</Text>
              <Text style={styles.emptyText}>{t('study.words.tap')}</Text>
            </View>
          ) : (
            <WordStudyPanel selected={selected} />
          )
        )}

        {/* Historical */}
        {activeTab === 'historical' && (
          <HistoricalPanel
            selected={studySelected}
            mode={histMode}
            onModeChange={setHistMode}
          />
        )}

        {/* Overview */}
        {activeTab === 'overview' && <OverviewPanel selected={selected} />}

        {/* Passage guide: one card per source */}
        {activeTab === 'guide' && (
          <GuidePanel
            selected={selected}
            studyVerse={studyVerse}
            entries={entries}
            consensus={consensusByTradition}
            crossRefs={crossRefs}
            earlyCitations={earlyCitations}
            onOpenTab={setActiveTab}
            onOpenPerson={id => { setPersonId(id); setActiveTab('people') }}
            onGoToRef={goToVerse}
          />
        )}

        {/* Clause view (MACULA syntax trees + disputed constructions) */}
        {activeTab === 'syntax' && <SyntaxPanel selected={studySelected} />}

        {/* People & Places */}
        {activeTab === 'people' && (
          <PeoplePanel
            selected={studySelected}
            openId={personId}
            onShowOnMap={pins => { setMapPins(pins); setActiveTab('map') }}
          />
        )}

        {/* Councils */}
        {activeTab === 'councils' && (
          <CouncilsPanel
            onCreedPress={name => { setCreedJumpTo(name); setActiveTab('creeds') }}
            onHeresyPress={name => { setHeresyJumpTo(name); setActiveTab('heresies') }}
            jumpTo={councilJumpTo}
          />
        )}

        {/* Heresies */}
        {activeTab === 'heresies' && (
          <HeresiesPanel
            onCouncilPress={name => { setCouncilJumpTo(name); setActiveTab('councils') }}
            jumpTo={heresyJumpTo}
          />
        )}

        {/* Schisms */}
        {activeTab === 'schisms' && (
          <SchismsPanel
            onCreedPress={name => { setCreedJumpTo(name); setActiveTab('creeds') }}
            onHeresyPress={name => { setHeresyJumpTo(name); setActiveTab('heresies') }}
            onCouncilPress={name => { setCouncilJumpTo(name); setActiveTab('councils') }}
          />
        )}

        {/* Creeds */}
        {activeTab === 'creeds' && (
          <CreedPanel
            jumpTo={creedJumpTo}
            onHeresyPress={name => { setHeresyJumpTo(name); setActiveTab('heresies') }}
            onCouncilPress={name => { setCouncilJumpTo(name); setActiveTab('councils') }}
          />
        )}

        {/* Persecution */}
        {activeTab === 'persecution' && <PersecutionPanel />}

        {/* Canon */}
        {activeTab === 'canon' && <CanonPanel />}

        {/* Timeline */}
        {activeTab === 'timeline' && (
          <TimelinePanel onNavigate={tab => setActiveTab(tab)} />
        )}

        {/* Doctrine tracer */}
        {activeTab === 'doctrine' && <DoctrinePanel />}

        {activeTab === 'aquinas' && <AquinasPanel selected={selected} />}
        {activeTab === 'parallels' && (
          <ParallelsPanel
            selected={selected}
            translation={translation}
            onGoTo={(book, chapter, verse) => goToVerse({ ref_book: book, ref_chapter: chapter, ref_verse: verse } as CrossRef)}
          />
        )}

        {/* Map */}
        {activeTab === 'map' && (
          <MapPanel
            selected={selected}
            places={mapPins}
            onNavigateToFather={(name) => {
              openFather(name)
              setReturnTab('map')
              setActiveTab('fathers')
            }}
          />
        )}
      </View>
    </View>
  )
}

const makeStyles = (c: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: c.bgPrimary },
  center: {
    flex: 1, alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 40, gap: 12,
  },

  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    backgroundColor: c.bgSecondary,
    paddingHorizontal: 16,
    paddingTop: (StatusBar.currentHeight ?? 0) + 10,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: c.border,
  },
  title:        { fontSize: 18, fontWeight: '700', color: c.textPrimary },
  verseRefRow:  { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  verseRef:     { fontSize: 13, color: c.accent, fontWeight: '600' },
  versePreview: { fontSize: 13, color: c.textMuted, fontStyle: 'italic', lineHeight: 19, marginTop: 5 },
  headerLeft:   { flex: 1, marginRight: 12 },
  entryCount: {
    fontSize: 12, color: c.textMuted, fontWeight: '600',
    textTransform: 'uppercase', letterSpacing: 0.4, marginTop: 4,
  },

  tabBar: {
    height: 48,
    backgroundColor: c.bgSecondary,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: c.border,
    overflow: 'hidden',
  },
  tabBarContent: {
    flexDirection: 'row',
    paddingHorizontal: 4,
    height: 48,
    alignItems: 'stretch',
  },
  tab: {
    flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end',
    paddingHorizontal: 14,
    height: 48,
  },
  tabInner: {
    flexDirection: 'row', alignItems: 'center',
    gap: 6, paddingBottom: 8, flex: 1,
  },
  tabIndicator: {
    height: 2, borderRadius: 1, alignSelf: 'stretch',
  },
  tabLabel:      { fontSize: 13, fontWeight: '600', color: c.textMuted },
  tabLabelActive:{ color: c.accent },
  tabBadge: {
    backgroundColor: c.bgTertiary, borderRadius: 8,
    paddingHorizontal: 5, paddingVertical: 1,
  },
  tabBadgeActive:    { backgroundColor: c.accentDim },
  tabBadgeText:      { fontSize: 11, fontWeight: '700', color: c.textMuted },
  tabBadgeTextActive:{ color: c.accent },

  list: { padding: 12, paddingBottom: 40, gap: 10 },

  card: {
    backgroundColor: c.bgCard,
    borderRadius: 12,
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: c.border,
  },
  cardHeader: {
    flexDirection: 'row', justifyContent: 'space-between',
    alignItems: 'flex-start', marginBottom: 10,
  },
  fatherInfo: { flex: 1, marginRight: 8 },
  fatherName: { fontSize: 15, fontWeight: '700', color: c.textAccent },
  fatherEra:  { fontSize: 12, color: c.textMuted, marginTop: 2 },

  readFullBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    borderWidth: StyleSheet.hairlineWidth, borderColor: c.accent,
    borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4,
    flexShrink: 0,
  },
  readFullLabel: { fontSize: 11, fontWeight: '600', color: c.accent },

  cardText: { fontSize: 15, lineHeight: 24, color: c.textPrimary },
  refHighlight: { textDecorationLine: 'underline', color: c.accent, fontWeight: '600' },
  sourceNote: { fontSize: 11, color: c.textMuted, paddingHorizontal: 12, paddingBottom: 4, fontStyle: 'italic' },
  source:   { fontSize: 12, color: c.textMuted, marginTop: 8, fontStyle: 'italic' },

  expandBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    marginTop: 10, alignSelf: 'flex-start',
  },
  expandLabel: { fontSize: 13, color: c.accent, fontWeight: '600' },

  crossRefLabel: { fontSize: 15, fontWeight: '700', color: c.textAccent, marginBottom: 6 },
  crossRefText:  { fontSize: 14, lineHeight: 22, color: c.textPrimary },
  crossRefArrow: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    marginTop: 10, alignSelf: 'flex-end',
  },
  crossRefGo: { fontSize: 12, color: c.accent, fontWeight: '600' },

  earlyCitationRow: {
    flexDirection: 'row', alignItems: 'center',
    paddingVertical: 7, gap: 8,
    borderTopWidth: 1, borderTopColor: c.border,
  },
  earlyCitationMain: { flex: 1, flexDirection: 'row', alignItems: 'baseline' },
  earlyCitationBook: { fontSize: 14, fontWeight: '600', color: c.textPrimary },
  earlyCitationRef:  { fontSize: 13, color: c.textSecondary },
  earlyCitationBadge: {
    paddingHorizontal: 6, paddingVertical: 2,
    borderRadius: 8, backgroundColor: c.bgCard,
  },
  earlyCitationBadgeQuote: { backgroundColor: c.accent + '28' },
  earlyCitationBadgeText: { fontSize: 10, fontWeight: '700', color: c.textMuted },

  emptyTitle: { fontSize: 17, fontWeight: '600', color: c.textSecondary, textAlign: 'center' },
  emptyText:  { fontSize: 14, color: c.textMuted, textAlign: 'center', lineHeight: 22 },

  // Father browse mode
  modeToggle: {
    flexDirection: 'row', gap: 6,
    paddingHorizontal: 12, paddingTop: 10, paddingBottom: 6,
  },
  modeBtn: {
    paddingHorizontal: 12, paddingVertical: 5,
    borderRadius: 14, borderWidth: 1.5, borderColor: c.border,
  },
  modeBtnActive: { backgroundColor: c.accent, borderColor: c.accent },
  modeBtnText: { fontSize: 13, fontWeight: '600', color: c.textMuted },
  modeBtnTextActive: { color: '#fff' },

  fatherSearchRow: {
    flexDirection: 'row', alignItems: 'center',
    marginHorizontal: 12, marginBottom: 6,
    backgroundColor: c.bgCard,
    borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border,
    paddingHorizontal: 10, height: 36,
  },
  fatherSearchInput: { flex: 1, fontSize: 14, color: c.textPrimary },

  consensusBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: c.border,
  },
  consensusItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  consensusDot: { width: 8, height: 8, borderRadius: 4 },
  consensusLabel: { fontSize: 12, color: c.textSecondary },
  consensusCount: { fontWeight: '700', color: c.textPrimary },

  influenceRow: { flexDirection: 'row', alignItems: 'flex-start', flexWrap: 'wrap' },
  influenceDir: { fontSize: 12, color: c.textMuted, marginTop: 4, flexShrink: 0 },
  influenceChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, flex: 1 },
  influenceChip: {
    paddingHorizontal: 10, paddingVertical: 4,
    borderRadius: 12, borderWidth: 1, borderColor: c.accent + '60',
    backgroundColor: c.accent + '15',
  },
  influenceChipText: { fontSize: 12, color: c.accent, fontWeight: '500' },

  traditionChipsRow: { marginBottom: 4 },
  chipRowContent: { paddingHorizontal: 12, paddingVertical: 6, gap: 6, alignItems: 'center' as const },
  traditionChip: {
    paddingHorizontal: 12, paddingVertical: 6,
    borderRadius: 16, borderWidth: 1.5, borderColor: c.border,
    backgroundColor: c.bgCard,
  },
  traditionChipActive: { backgroundColor: c.accent, borderColor: c.accent },
  traditionChipText: { fontSize: 12, fontWeight: '600', color: c.textMuted },
  traditionChipTextActive: { color: '#fff' },

  fatherBrowseRow: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: c.bgCard, borderRadius: 12, padding: 14,
    marginBottom: 8,
    borderWidth: StyleSheet.hairlineWidth, borderColor: c.border, gap: 8,
  },
  fatherBrowseName: { fontSize: 15, fontWeight: '700', color: c.textAccent },
  fatherBrowseRole: { fontSize: 13, color: c.textSecondary, marginTop: 1 },
  fatherBrowseMeta: { fontSize: 12, color: c.textMuted, marginTop: 1 },
  traditionBadge: {
    backgroundColor: c.bgTertiary, borderRadius: 6,
    paddingHorizontal: 7, paddingVertical: 3,
  },
  traditionText: { fontSize: 11, fontWeight: '600', color: c.textMuted },

  browseHeader: {
    flexDirection: 'row', alignItems: 'flex-start',
    paddingHorizontal: 14, paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border,
  },
  browseHeaderName: { fontSize: 16, fontWeight: '700', color: c.textAccent },
  browseHeaderRole: { fontSize: 13, color: c.textSecondary, marginTop: 2 },

  browseKeyWorks: {
    marginHorizontal: 14, marginTop: 8, marginBottom: 2,
    backgroundColor: c.bgTertiary, borderRadius: 8, padding: 10, gap: 2,
  },
  browseKeyWorksLabel: {
    fontSize: 10, fontWeight: '700', color: c.textMuted,
    textTransform: 'uppercase', letterSpacing: 0.5,
  },
  browseKeyWorksText: { fontSize: 13, lineHeight: 19, color: c.textSecondary },

  browseVerseRef: {
    fontSize: 11, fontWeight: '700', color: c.accent,
    marginBottom: 2,
  },
})

const makeHist = (c: ThemeColors) => StyleSheet.create({
  toggle: {
    flexDirection: 'row',
    margin: 12,
    backgroundColor: c.bgTertiary,
    borderRadius: 10,
    padding: 3,
  },
  toggleBtn: {
    flex: 1, paddingVertical: 7, borderRadius: 8, alignItems: 'center',
  },
  toggleBtnActive:   { backgroundColor: c.bgCard },
  toggleLabel:       { fontSize: 13, fontWeight: '600', color: c.textMuted },
  toggleLabelActive: { color: c.textPrimary },

  card: {
    backgroundColor: c.bgCard,
    borderRadius: 12, padding: 14,
    borderWidth: StyleSheet.hairlineWidth, borderColor: c.border,
    marginBottom: 10, gap: 8,
  },
  cardTop:   { gap: 2 },
  cardTitle: { fontSize: 15, fontWeight: '700', color: c.textAccent },
  cardAuthor:{ fontSize: 12, color: c.textMuted },

  meta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  badge: { borderRadius: 6, paddingHorizontal: 7, paddingVertical: 3 },
  badgeText: { fontSize: 11, fontWeight: '700' },
  metaText:  { fontSize: 11, color: c.textMuted },

  body: { fontSize: 14, lineHeight: 22, color: c.textPrimary },

  significance: { backgroundColor: c.bgTertiary, borderRadius: 8, padding: 10, gap: 4 },
  significanceLabel: { fontSize: 11, fontWeight: '700', color: c.textMuted, textTransform: 'uppercase', letterSpacing: 0.5 },
  significanceText:  { fontSize: 13, lineHeight: 20, color: c.textSecondary },

  citation: { fontSize: 11, color: c.textMuted, fontStyle: 'italic' },

  sectionToggle: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingVertical: 8, marginBottom: 8,
  },
  sectionHeader: {
    fontSize: 12, fontWeight: '700', color: c.textMuted,
    textTransform: 'uppercase', letterSpacing: 0.6,
  },
  sectionCount: {
    fontSize: 12, color: c.textMuted, marginLeft: 'auto',
  },
  josephusNote: {
    backgroundColor: c.bgTertiary, borderRadius: 10,
    padding: 12, marginTop: 10,
  },
  josephusNoteText: { fontSize: 13, lineHeight: 20, color: c.textMuted },
})

const makeVari = (c: ThemeColors) => StyleSheet.create({
  section: { marginTop: 4 },
  sectionHeader: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingVertical: 8, marginBottom: 6,
  },
  sectionTitle: {
    fontSize: 12, fontWeight: '700', color: c.textMuted,
    textTransform: 'uppercase', letterSpacing: 0.6,
  },
  sectionBadge: {
    backgroundColor: c.bgTertiary, borderRadius: 8,
    paddingHorizontal: 6, paddingVertical: 2, marginLeft: 'auto',
  },
  sectionBadgeText: { fontSize: 11, fontWeight: '700', color: c.textMuted },

  card: {
    backgroundColor: c.bgCard,
    borderRadius: 12, padding: 12,
    borderWidth: StyleSheet.hairlineWidth, borderColor: c.border,
    marginBottom: 8, gap: 8,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  badge: { borderRadius: 6, paddingHorizontal: 7, paddingVertical: 3 },
  badgeText: { fontSize: 11, fontWeight: '800', letterSpacing: 0.3 },
  sourceLabel: { fontSize: 13, color: c.textSecondary, fontWeight: '600', flex: 1 },
  wordRef: { fontSize: 11, color: c.textMuted, fontStyle: 'italic' },

  description: { fontSize: 13, lineHeight: 20, color: c.textSecondary },

  readings: {
    borderRadius: 8, overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth, borderColor: c.border,
  },
  readingRow: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 8,
    padding: 10, backgroundColor: c.bgTertiary,
  },
  readingRowAlt: {
    backgroundColor: c.bgCard,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border,
  },
  readingLabel: {
    fontSize: 10, fontWeight: '800', color: c.accent,
    textTransform: 'uppercase', letterSpacing: 0.5, marginTop: 2, width: 64,
  },
  readingLabelAlt: { color: c.textMuted },
  readingTexts: { flex: 1, gap: 2 },
  hebrew: { fontSize: 15, color: c.textPrimary, textAlign: 'right' },
  readingText: { fontSize: 13, lineHeight: 20, color: c.textPrimary },
})

