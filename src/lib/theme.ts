export type ThemeChoice = 'system' | 'light' | 'dark'
const KEY = 'icell.theme'

export function getTheme(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'light' || v === 'dark' ? v : 'system'
  } catch {
    return 'system'
  }
}

/** Apply the saved choice to the page: 'system' follows the phone, the others force it. */
export function applyTheme(c: ThemeChoice = getTheme()): void {
  const r = document.documentElement
  if (c === 'system') r.removeAttribute('data-theme')
  else r.setAttribute('data-theme', c)
}

export function setTheme(c: ThemeChoice): void {
  try {
    if (c === 'system') localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, c)
  } catch {
    /* the choice then lasts until the app closes */
  }
  applyTheme(c)
}
