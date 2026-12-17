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
  type Thread as ThreadApi,
} from '@/services/messages'

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

/** The chat list. When `open` is set (from Contacts) that person's chat is shown at once. */
export function Chats({
  myId,
  meIcellOnly,
  open,
  onOpenChange,
  onCall,
  onUnread,
}: {
  myId: string
  meIcellOnly: boolean
  open: Person | null
  onOpenChange: (p: Person | null) => void
  onCall: (p: Person) => void
  onUnread: (n: number) => void
}) {
  const [convos, setConvos] = useState<Conversation[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    try {
      const list = await listConversations(myId)
      setConvos(list)
      setError(null)
      onUnread(list.reduce((n, c) => n + c.unread, 0))
    } catch (e) {
      setError(errorMessage(e))
      setConvos([])
    }
  }, [myId, onUnread])

  useEffect(() => {
    void reload()
  }, [reload, open])

  useEffect(() => subscribeAnyMessage(myId, () => void reload()), [myId, reload])

  if (open) return <ThreadView myId={myId} meIcellOnly={meIcellOnly} person={open} onBack={() => onOpenChange(null)} onCall={onCall} />

  return (
    <div className="contacts">
      {error ? <p role="alert" className="notice">{error}</p> : null}
      {convos === null ? <p className="muted">Loading…</p> : null}
      {convos !== null && convos.length === 0 && !error ? <p className="muted">No chats yet. Open Contacts and tap Message next to a person.</p> : null}
      <ul className="list">
        {(convos ?? []).map((c) => (
          <li key={c.key}>
            <button type="button" className="row row--btn" onClick={() => c.person && onOpenChange(c.person)} disabled={!c.person}>
              <Face person={c.person} />
              <span className="row__text">
                <strong>{personName(c.person)}</strong>
                <span className="muted">{c.lastFromMe ? 'You: ' : ''}{c.lastBody}</span>
              </span>
              {c.unread > 0 ? <span className="badge">{c.unread}</span> : null}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

function ThreadView({ myId, meIcellOnly, person, onBack, onCall }: { myId: string; meIcellOnly: boolean; person: Person; onBack: () => void; onCall: (p: Person) => void }) {
  const [route, setRoute] = useState<Route | null>(null)
  const [msgs, setMsgs] = useState<ChatMessage[] | null>(null)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [blocked, setBlocked] = useState(false)
  const endRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    let off = false
    void routeFor(myId, person.id, meIcellOnly).then((r) => !off && setRoute(r))
    return () => {
      off = true
    }
  }, [myId, person.id, meIcellOnly])

  const api = useMemo<ThreadApi | null>(
    () => (route === 'iconnecto' ? iconnectoThread(myId, person.id) : route === 'icell' ? icellThread(myId, person.id) : null),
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
        <button type="submit" className="btn btn--primary" disabled={sending || !text.trim() || !api || blocked}>Send</button>
      </form>
    </div>
  )
}
