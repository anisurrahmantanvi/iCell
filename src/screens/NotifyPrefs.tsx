import { useEffect, useState } from 'react'
import { errorMessage } from '@/lib/supabase'
import { tr } from '@/lib/i18n'
import { DEFAULT_NOTIFY, loadNotifyPrefs, saveNotifyPrefs, type NotifyPrefs } from '@/services/notifyPrefs'

function Switch({ title, hint, on, onChange }: { title: string; hint: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} className="ws__row pv__switch" onClick={() => onChange(!on)}>
      <span><strong>{title}</strong><small>{hint}</small></span>
      <span className={on ? 'sw sw--on' : 'sw'} aria-hidden><i /></span>
    </button>
  )
}

/** Turns phone alerts for new messages and missed calls on or off. The server checks these before it sends a push. */
export function NotifyPrefsCard({ userId }: { userId: string }) {
  const [p, setP] = useState<NotifyPrefs>(DEFAULT_NOTIFY)
  const [err, setErr] = useState('')

  useEffect(() => {
    loadNotifyPrefs(userId).then(setP).catch((e) => setErr(errorMessage(e)))
  }, [userId])

  function change(next: NotifyPrefs) {
    const before = p
    setP(next)
    setErr('')
    saveNotifyPrefs(userId, next).catch((e) => {
      setP(before)
      setErr(errorMessage(e))
    })
  }

  return (
    <>
      <div className="pi">
        <Switch title={tr('Message notifications')} hint={tr('Show an alert on this phone when you get a new message and iCell is closed.')} on={p.notify_messages} onChange={(v) => change({ ...p, notify_messages: v })} />
        <Switch title={tr('Missed call alerts')} hint={tr('Show an alert when someone called you and you did not answer.')} on={p.notify_missed} onChange={(v) => change({ ...p, notify_missed: v })} />
      </div>
      {err ? <p className="error" role="alert">{err}</p> : null}
    </>
  )
}
