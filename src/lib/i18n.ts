import { useSyncExternalStore } from 'react'
import { DICT } from './i18nDict'

export type Lang = 'en' | 'bn' | 'hi'
export const LANGS: Array<{ code: Lang; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'bn', label: 'বাংলা' },
  { code: 'hi', label: 'हिन्दी' },
]
const KEY = 'icell.lang'
const subs = new Set<() => void>()

export function getLang(): Lang {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'bn' || v === 'hi' ? v : 'en'
  } catch {
    return 'en'
  }
}
let current: Lang = getLang()

export function setLang(l: Lang): void {
  current = l
  try {
    localStorage.setItem(KEY, l)
  } catch {
    /* lasts until the app closes */
  }
  subs.forEach((f) => f())
}

/** The English text is the key. Text without a translation shows in English. */
export function tr(text: string, l: Lang = current): string {
  if (l === 'en') return text
  return DICT[text]?.[l] ?? text
}

export function useI18n(): { lang: Lang; t: (s: string) => string } {
  const lang = useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => current)
  return { lang, t: (s) => tr(s, lang) }
}
