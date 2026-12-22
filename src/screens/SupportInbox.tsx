import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { errorMessage } from '@/lib/supabase'
import { supportInbox, supportReply, supportThread, type DeskMessage, type InboxRow } from '@/services/helpdesk'

/** For the people who answer iCell Support: who wrote, and a box to reply as "iCell Support". */
export function SupportInbox() {
  const [rows, setRows] = useState<InboxRow[] | null>(null)
  const [open, setOpen] = useState<InboxRow | null>(null)
  const [msgs, setMsgs] = useState<DeskMessage[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    try {
      setRows(await supportInbox())
      if (open) setMsgs(await supportThread(open.user_id))
    } catch (e) {
      setError(errorMessage(e))
    }
  }, [open])

  useEffect(() => {
    void refresh()
    const t = setInterval(() => void refresh(), 6000)
    return () => clearInterval(t)
  }, [refresh])

  async function send(e: FormEvent) {
    e.preventDefault()
    if (!open || busy || !text.trim()) return
    setBusy(true)
    setError(null)
    try {
      await supportReply(open.user_id, text.trim())
      setText('')
      setMsgs(await supportThread(open.user_id))
    } catch (err) {
      setError(errorMessage(err))
    }
    setBusy(false)
  }

  if (open) {
    return (
      <div className="settings">
        <button type="button" className="btn btn--small" onClick={() => { setOpen(null); setMsgs([]) }}>← Everyone</button>
        <p className="card__label">{open.display_name || open.username} · @{open.username}</p>
        <div className="desk">
          {msgs.map((m) => <p key={m.id} className={m.from_support ? 'desk__m desk__m--me' : 'desk__m'}>{m.body}</p>)}
        </div>
        {error ? <p role="alert" className="notice">{error}</p> : null}
        <form className="desk__form" onSubmit={(e) => void send(e)}>
          <input type="text" value={text} maxLength={2000} placeholder="Reply as iCell Support" onChange={(e) => setText(e.target.value)} />
          <button type="submit" className="btn btn--primary btn--small" disabled={busy || !text.trim()}>Send</button>
        </form>
      </div>
    )
  }
  return (
    <div className="settings">
      {error ? <p role="alert" className="notice">{error}</p> : null}
      {rows === null ? <p className="muted">Loading…</p> : null}
      {rows && rows.length === 0 ? <p className="muted">Nobody has written to support yet.</p> : null}
      {(rows ?? []).map((r) => (
        <button key={r.user_id} type="button" className="ws__item card" onClick={() => { setOpen(r); void supportThread(r.user_id).then(setMsgs).catch((e) => setError(errorMessage(e))) }}>
          <span className="ws__txt"><strong>{r.display_name || r.username}</strong><small>{r.last_body}</small></span>
          {r.unread > 0 ? <span className="badge">{r.unread}</span> : null}
        </button>
      ))}
    </div>
  )
}
