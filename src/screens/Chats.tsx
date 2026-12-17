import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Face } from '@/components/Face'
import { errorMessage } from '@/lib/supabase'
import { personName, type Person } from '@/services/contacts'
import {
  iconnectoThread,
  icellThread,
  listConversations,
  routeFor,
  subscribeAnyMessage,
  type ChatMessage,
  type Conversation,
  type Route,
  type RouteChoice,
  type Thread as ThreadApi,
} from '@/services/messages'

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
function dayOrTime(iso: string): string {
  const d = new Date(iso)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) return timeOf(iso)
  const y = new Date(now)
  y.setDate(now.getDate() - 1)
  if (d.toDateString() === y.toDateString()) return 'Yesterday'
  return d.toLocaleDateString([], { day: '2-digit', month: '2-digit', year: '2-digit' })
}

/** The chat list. When `open` is set (from Contacts) that person's chat is shown at once. */
export function Chats({
  myId,
  meIcellOnly,
  kind,
  open,
  onOpenChange,
  onCall,
  onUnread,
  onLink,
  linking,
}: {
  myId: string
  meIcellOnly: boolean
  /** 'icell' = chats with iCell people. 'iconnecto' = the iConnecto chats (needs the account linked). */
  kind: Route
  open: Person | null
  onOpenChange: (p: Person | null) => void
  onCall: (p: Person) => void
  /** Reports the unread total for this tab. */
  onUnread: (n: number) => void
  onLink: () => void
  linking: boolean
}) {
  const [convos, setConvos] = useState<Conversation[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const locked = kind === 'iconnecto' && meIcellOnly

  const reload = useCallback(async () => {
    if (locked) {
      setConvos([])
      onUnread(0)
      return
    }
    try {
      const list = (await listConversations(myId)).filter((c) => c.route === kind)
      setConvos(list)
      setError(null)
      onUnread(list.reduce((n, c) => n + c.unread, 0))
    } catch (e) {
      setError(errorMessage(e))
      setConvos([])
    }
  }, [myId, kind, locked, onUnread])

  useEffect(() => {
    void reload()
  }, [reload, open])

  useEffect(() => subscribeAnyMessage(myId, () => void reload()), [myId, reload])

  if (open) return <ThreadView myId={myId} meIcellOnly={meIcellOnly} person={open} onBack={() => onOpenChange(null)} onCall={onCall} />

  if (locked) {
    return (
      <div className="wa-empty">
        <div className="wa-empty__mark" aria-hidden>ic</div>
        <h2>Link iConnecto</h2>
        <p className="muted">Link your iConnecto account to read and send iConnecto messages here. Without the link, iConnecto messages are not possible. Same account, same username.</p>
        <button type="button" className="btn btn--primary" disabled={linking} onClick={onLink}>{linking ? 'Linking…' : 'Link iConnecto'}</button>
      </div>
    )
  }

  const shown = (convos ?? []).filter((c) => {
    const t = q.trim().toLowerCase()
    return !t || personName(c.person).toLowerCase().includes(t) || (c.person?.username ?? '').toLowerCase().includes(t)
  })

  return (
    <div className="wa-list">
      <label className="wa-search">
        <span className="sr">Search chats</span>
        <input type="search" placeholder={kind === 'iconnecto' ? 'Search iConnecto chats' : 'Search chats'} value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
      </label>
      {error ? <p role="alert" className="notice">{error}</p> : null}
      {convos === null ? <p className="muted wa-pad">Loading…</p> : null}
      {convos !== null && convos.length === 0 && !error ? (
        <p className="muted wa-pad">{kind === 'iconnecto' ? 'No iConnecto chats yet. Tap + and choose a person who has iConnecto linked.' : 'No chats yet. Tap + to start one.'}</p>
      ) : null}
      <ul className="wa-rows">
        {shown.map((c) => (
          <li key={c.key}>
            <button type="button" className="wa-row" onClick={() => c.person && onOpenChange(c.person)} disabled={!c.person}>
              <Face person={c.person} size="large" />
              <span className="wa-row__text">
                <span className="wa-row__top">
                  <strong>{personName(c.person)}</strong>
                  <span className={c.unread > 0 ? 'wa-row__time wa-row__time--new' : 'wa-row__time'}>{dayOrTime(c.lastAt)}</span>
                </span>
                <span className="wa-row__bottom">
                  <span className="muted wa-row__preview">{c.lastFromMe ? 'You: ' : ''}{c.lastBody}</span>
                  {c.unread > 0 ? <span className="badge">{c.unread}</span> : null}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

function ThreadView({ myId, meIcellOnly, person, onBack, onCall }: { myId: string; meIcellOnly: boolean; person: Person; onBack: () => void; onCall: (p: Person) => void }) {
  const [route, setRoute] = useState<RouteChoice | null>(null)
  const [msgs, setMsgs] = useState<ChatMessage[] | null>(null)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [blocked, setBlocked] = useState(false)
  const endRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    let off = false
    void routeFor(person.id, meIcellOnly).then((r) => !off && setRoute(r))
    return () => {
      off = true
    }
  }, [person.id, meIcellOnly])

  const api = useMemo<ThreadApi | null>(
    () => (route === 'iconnecto' ? iconnectoThread(person.id) : route === 'icell' ? icellThread(myId, person.id) : null),
    [route, myId, person.id],
  )

  useEffect(() => {
    if (!api) return
    let off = false
    let unsub: (() => void) | null = null
    void (async () => {
      try {
        const list = await api.load()
        if (off) return
        setMsgs(list)
        await api.markRead().catch(() => undefined)
        unsub = await api.subscribe((m) => {
          setMsgs((cur) => (cur && !cur.some((x) => x.id === m.id) ? [...cur, m] : cur))
          void api.markRead().catch(() => undefined)
        })
        if (off) unsub()
      } catch (e) {
        if (off) return
        const msg = errorMessage(e)
        setMsgs((m) => m ?? [])
        if (msg.includes('messaging is not available')) setBlocked(true)
        else setError(msg)
      }
    })()
    return () => {
      off = true
      unsub?.()
    }
  }, [api])

  useEffect(() => {
    if (route === 'needs-link') setMsgs([])
  }, [route])

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [msgs])

  async function send(e: FormEvent) {
    e.preventDefault()
    const body = text.trim()
    if (!body || sending || !api) return
    setSending(true)
    setError(null)
    try {
      const m = await api.send(body)
      setMsgs((cur) => (cur ? [...cur, m] : [m]))
      setText('')
    } catch (err) {
      const msg = errorMessage(err)
      if (msg.includes('rate_limited')) setError('You are sending too fast. Wait a moment.')
      else if (msg.includes('row-level security') || msg.includes('permission') || msg.includes('messaging is not available')) {
        setError(
          meIcellOnly && route === 'icell'
            ? 'This person may use iConnecto. Switch on iConnecto in Settings to message people there. You can still call them.'
            : 'This message was not allowed. You can message people in your contacts, and not if one of you blocked the other. For iConnecto people their message settings also apply.',
        )
      } else setError(msg)
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="thread">
      <div className="thread__top">
        <button type="button" className="icon" aria-label="Back to chats" onClick={onBack}>←</button>
        <Face person={person} />
        <span className="row__text">
          <strong>{personName(person)}</strong>
          <span className="muted">@{person.username}{route === 'iconnecto' ? ' · iConnecto chat' : ''}</span>
        </span>
        <button type="button" className="btn btn--small btn--primary" onClick={() => onCall(person)}>Call</button>
      </div>
      <div className="thread__msgs">
        {msgs === null ? <p className="muted">Loading…</p> : null}
        {msgs !== null && msgs.length === 0 && !blocked ? <p className="muted">Say hello.</p> : null}
        {blocked ? <p role="alert" className="notice">Messaging this person is not available.</p> : null}
        {route === 'needs-link' ? <p role="alert" className="notice">This person uses iConnecto. Link iConnecto in Settings to message them. You can still call.</p> : null}
        {(msgs ?? []).map((m) => (
          <div key={m.id} className={m.sender_id === myId ? 'bubble bubble--me' : 'bubble'}>
            <span>{m.body}</span>
            <small>{timeOf(m.created_at)}</small>
          </div>
        ))}
        <div ref={endRef} />
      </div>
      {error ? <p role="alert" className="notice">{error}</p> : null}
      <form className="thread__form" onSubmit={(e) => void send(e)}>
        <input type="text" placeholder="Message" maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" />
        <button type="submit" className="btn btn--primary" disabled={sending || !text.trim() || !api || blocked || route === 'needs-link'}>Send</button>
      </form>
    </div>
  )
}
