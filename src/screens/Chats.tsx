import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Face } from '@/components/Face'
import { errorMessage } from '@/lib/supabase'
import { personName, type Person } from '@/services/contacts'
import {
  listConversations,
  listThread,
  markThreadRead,
  sendMessage,
  subscribeIncomingMessages,
  type Conversation,
  type Message,
} from '@/services/messages'

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

/** The chat list. When `open` is set (from Contacts) that person's chat is shown at once. */
export function Chats({
  myId,
  open,
  onOpenChange,
  onCall,
  onUnread,
}: {
  myId: string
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

  useEffect(() => subscribeIncomingMessages(myId, () => void reload()), [myId, reload])

  if (open) return <Thread myId={myId} person={open} onBack={() => onOpenChange(null)} onCall={onCall} />

  return (
    <div className="contacts">
      {error ? <p role="alert" className="notice">{error}</p> : null}
      {convos === null ? <p className="muted">Loading…</p> : null}
      {convos !== null && convos.length === 0 && !error ? <p className="muted">No chats yet. Open Contacts and tap Message next to a person.</p> : null}
      <ul className="list">
        {(convos ?? []).map((c) => (
          <li key={c.otherId}>
            <button type="button" className="row row--btn" onClick={() => c.person && onOpenChange(c.person)} disabled={!c.person}>
              <Face person={c.person} />
              <span className="row__text">
                <strong>{personName(c.person)}</strong>
                <span className="muted">{c.last.sender_id === myId ? 'You: ' : ''}{c.last.body}</span>
              </span>
              {c.unread > 0 ? <span className="badge">{c.unread}</span> : null}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Thread({ myId, person, onBack, onCall }: { myId: string; person: Person; onBack: () => void; onCall: (p: Person) => void }) {
  const [msgs, setMsgs] = useState<Message[] | null>(null)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const endRef = useRef<HTMLDivElement | null>(null)

  const load = useCallback(async () => {
    try {
      setMsgs(await listThread(myId, person.id))
      await markThreadRead(myId, person.id)
      setError(null)
    } catch (e) {
      setError(errorMessage(e))
      setMsgs((m) => m ?? [])
    }
  }, [myId, person.id])

  useEffect(() => {
    void load()
  }, [load])

  // A new message from this person: show it and mark it read.
  useEffect(
    () =>
      subscribeIncomingMessages(myId, (m) => {
        if (m.sender_id !== person.id) return
        setMsgs((cur) => (cur && !cur.some((x) => x.id === m.id) ? [...cur, m] : cur))
        void markThreadRead(myId, person.id).catch(() => undefined)
      }),
    [myId, person.id],
  )

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [msgs])

  async function send(e: FormEvent) {
    e.preventDefault()
    const body = text.trim()
    if (!body || sending) return
    setSending(true)
    setError(null)
    try {
      const m = await sendMessage(person.id, body)
      setMsgs((cur) => (cur ? [...cur, m] : [m]))
      setText('')
    } catch (err) {
      const msg = errorMessage(err)
      setError(msg.includes('rate_limited') ? 'You are sending too fast. Wait a moment.' : msg.includes('row-level security') || msg.includes('permission') ? 'You can message only people in your contacts (or people who messaged you), and not if one of you blocked the other.' : msg)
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
          <span className="muted">@{person.username}</span>
        </span>
        <button type="button" className="btn btn--small btn--primary" onClick={() => onCall(person)}>Call</button>
      </div>
      <div className="thread__msgs">
        {msgs === null ? <p className="muted">Loading…</p> : null}
        {msgs !== null && msgs.length === 0 ? <p className="muted">Say hello.</p> : null}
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
        <button type="submit" className="btn btn--primary" disabled={sending || !text.trim()}>Send</button>
      </form>
    </div>
  )
}
