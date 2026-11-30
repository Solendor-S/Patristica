import React, { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { useUserDb } from '../db/UserDbProvider'
import { getUiLanguage, setUiLanguage } from '../db/queries'
import { getLang, resolveLang, setLang, type Lang, type LanguageSetting } from '../i18n'

interface LanguageContextValue {
  /** What the user picked ('system' follows the phone). */
  language: LanguageSetting
  /** The language actually in use. */
  lang: Lang
  setLanguage: (next: LanguageSetting) => void
}

const LanguageContext = createContext<LanguageContextValue | null>(null)

const SETTINGS: LanguageSetting[] = ['system', 'en', 'ja']

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const db = useUserDb()
  const [language, setSetting] = useState<LanguageSetting>('system')
  const [lang, setActive] = useState<Lang>(getLang())

  const apply = useCallback((next: LanguageSetting) => {
    const resolved = resolveLang(next)
    setLang(resolved)
    setSetting(next)
    setActive(resolved)
  }, [])

  useEffect(() => {
    getUiLanguage(db)
      .then(v => { if (v && SETTINGS.includes(v as LanguageSetting)) apply(v as LanguageSetting) })
      .catch(() => {})
  }, [])

  const setLanguage = useCallback((next: LanguageSetting) => {
    apply(next)
    setUiLanguage(db, next).catch(() => {})
  }, [db, apply])

  return (
    <LanguageContext.Provider value={{ language, lang, setLanguage }}>
      {children}
    </LanguageContext.Provider>
  )
}

export function useLanguage() {
  const ctx = useContext(LanguageContext)
  if (!ctx) throw new Error('useLanguage requires LanguageProvider')
  return ctx
}
