import { useEffect, useState } from 'react'
import { useI18n } from '@/lib/i18n'

function fmt(n: number): string {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`
}

/** What iCell keeps on this phone, and a button that clears only cached files. */
export function StorageData() {
  const { t } = useI18n()
  const [used, setUsed] = useState<number | null | 'na'>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)

  async function measure() {
    try {
      const e = await navigator.storage?.estimate?.()
      setUsed(e && typeof e.usage === 'number' ? e.usage : 'na')
    } catch {
      setUsed('na')
    }
  }
  useEffect(() => { void measure() }, [])

  async function clear() {
    setBusy(true)
    setDone(false)
    try {
      const keys = (await globalThis.caches?.keys?.()) ?? []
      await Promise.all(keys.map((k) => caches.delete(k)))
      setDone(true)
    } catch {
      /* nothing to clear */
    }
    setBusy(false)
    await measure()
  }

  return (
    <div className="card">
      <p className="card__label">{t('Storage used by iCell on this phone')}</p>
      <p className="card__value">{used === null ? t('Calculating…') : used === 'na' ? t('Not available on this phone.') : fmt(used)}</p>
      <button type="button" className="btn btn--small" disabled={busy} onClick={() => void clear()}>{busy ? t('Clearing…') : t('Clear cache')}</button>
      {done ? <p role="status" className="muted">{t('Cache cleared.')}</p> : null}
      <p className="card__small">{t('Clearing the cache does not delete your chats, photos, login or settings. Data saver is coming soon.')}</p>
    </div>
  )
}
