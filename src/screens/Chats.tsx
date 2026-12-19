import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Profile } from './Profile'
import { useBackLayer } from '@/lib/backstack'
import { Face } from '@/components/Face'
import { MessageBody } from '@/components/AttBubble'
import { previewOf } from '@/lib/att'
import { Icon } from '@/components/Icon'
import { getIcPresence, getPresence, presenceText, type Presence } from '@/services/presence'
import { searchMessages, type MessageHit } from '@/services/search'
import { errorMessage } from '@/lib/supabase'
import { personName, type Person } from '@/services/contacts'
import {
  iconnectoThread,
  icellThread,
  listConversations,
  subscribeAnyMessage,
  type ChatMessage,
  type Conversation,
  type Route,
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

/** The chat list: iCell chats (plus iConnecto chats when linked) with a small icon box for where each chat lives. */
export function Chats({
  myId,
  icId,
  kind,
  onOpen,
  onUnread,
  requestCount,
  onOpenRequests,
}: {
  myId: string
  /** My iConnecto user id when iConnecto is linked, otherwise null. */
  icId: string | null
  /** 'all' = everything; 'iconnecto' = only the iConnecto chats (the iConnecto tab). */
  kind: 'all' | 'iconnecto'
  onOpen: (p: Person, route: Route) => void
  /** Reports the unread total for this list. */
  onUnread: (n: number) => void
  requestCount?: number
  onOpenRequests?: () => void
}) {
  const [convos, setConvos] = useState<Conversation[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<MessageHit[]>([])
  const seq = useRef(0)
  const linked = icId !== null

  const reload = useCallback(async () => {
    try {
      const list = await listConversations(myId, kind, linked)
      setConvos(list)
      setError(null)
      onUnread(list.reduce((n, c) => n + c.unread, 0))
    } catch (e) {
      setError(errorMessage(e))
      setConvos((c) => c ?? [])
    }
  }, [myId, kind, linked, onUnread])

  useEffect(() => {
    void reload()
  }, [reload])

  useEffect(() => subscribeAnyMessage(myId, linked, () => void reload()), [myId, linked, reload])

  // Message search: looks inside the text of my iCell messages, after a short pause.
  useEffect(() => {
    const term = q.trim()
    const mine = ++seq.current
    if (kind !== 'all' || term.length < 2) {
      setHits([])
      return
    }
    const t = window.setTimeout(() => {
      searchMessages(myId, term)
        .then((r) => seq.current === mine && setHits(r))
        .catch(() => seq.current === mine && setHits([]))
    }, 300)
    return () => window.clearTimeout(t)
  }, [q, kind, myId])

  const shown = (convos ?? []).filter((c) => {
    const t = q.trim().toLowerCase()
    return !t || personName(c.person).toLowerCase().includes(t) || (c.person?.username ?? '').toLowerCase().includes(t)
  })

  const [onlineMap, setOnlineMap] = useState<Map<string, Presence>>(new Map())
  const idsKey = (convos ?? []).filter((c) => c.person).map((c) => `${c.route}:${c.person!.id}`).join(',')
  useEffect(() => {
    if (!idsKey) return
    let off = false
    const load = () => {
      const keys = idsKey.split(',')
      const pick = (r: string) => keys.filter((k) => k.startsWith(r + ':')).map((k) => k.slice(r.length + 1))
      void Promise.all([getPresence(pick('icell')), getIcPresence(pick('iconnecto'))]).then(([a, b]) => !off && setOnlineMap(new Map([...a, ...b])))
    }
    load()
    const t = window.setInterval(load, 30_000)
    return () => {
      off = true
      window.clearInterval(t)
    }
  }, [idsKey])

  return (
    <div className="wa-list">
      <label className="wa-search">
        <span className="sr">Search chats and messages</span>
        <input type="search" placeholder={kind === 'iconnecto' ? 'Search iConnecto chats' : 'Search chats and messages'} value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
      </label>
      {error ? <p role="alert" className="notice">{error}</p> : null}
      {kind === 'all' && (requestCount ?? 0) > 0 && !q.trim() ? (
        <button type="button" className="wa-req" onClick={onOpenRequests}>
          <span className="wa-req__ico" aria-hidden>✉</span>
          <span><strong>Message requests</strong><small>People who are not in your contacts</small></span>
          <span className="badge">{requestCount}</span>
        </button>
      ) : null}
      {convos === null ? <p className="muted wa-pad">Loading…</p> : null}
      {convos !== null && convos.length === 0 && !error && !q.trim() ? (
        <p className="muted wa-pad">{kind === 'iconnecto' ? 'No iConnecto chats yet. Tap + and search for a person on iConnecto.' : 'No chats yet. Tap + to start one.'}</p>
      ) : null}
      <ul className="wa-rows">
        {shown.map((c) => (
          <li key={c.key}>
            <button type="button" className="wa-row" onClick={() => c.person && onOpen(c.person, c.route)} disabled={!c.person}>
              <span className="wa-av">
                <Face person={c.person} size="large" />
                <SourceBox route={c.route} />
                {c.person && onlineMap.get(c.person.id)?.online ? <span className="wa-dot" title="online" /> : null}
              </span>
              <span className="wa-row__text">
                <span className="wa-row__top">
                  <strong>{personName(c.person)}</strong>
                  <span className={c.unread > 0 ? 'wa-row__time wa-row__time--new' : 'wa-row__time'}>{dayOrTime(c.lastAt)}</span>
                </span>
                <span className="wa-row__bottom">
                  <span className="muted wa-row__preview">{c.lastFromMe ? 'You: ' : ''}{previewOf(c.lastBody)}</span>
                  {c.unread > 0 ? <span className="badge">{c.unread}</span> : null}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {hits.length > 0 ? (
        <>
          <p className="gx__label wa-pad">Messages</p>
          <ul className="wa-rows">
            {hits.map((h) => (
              <li key={h.id}>
                <button type="button" className="wa-row" onClick={() => h.person && onOpen(h.person, 'icell')} disabled={!h.person}>
                  <span className="wa-av"><Face person={h.person} size="large" /><SourceBox route="icell" /></span>
                  <span className="wa-row__text">
                    <span className="wa-row__top">
                      <strong>{personName(h.person)}</strong>
                      <span className="wa-row__time">{dayOrTime(h.created_at)}</span>
                    </span>
                    <span className="wa-row__bottom"><span className="muted wa-row__preview">{h.fromMe ? 'You: ' : ''}{previewOf(h.body)}</span></span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {q.trim().length >= 2 && kind === 'all' && shown.length === 0 && hits.length === 0 ? <p className="muted wa-pad">Nothing found.</p> : null}
    </div>
  )
}

/** The small icon box on a chat's photo: iCell or iConnecto. */
/** Only iConnecto chats carry a source icon; plain iCell chats stay clean. */
function SourceBox({ route }: { route: Route }) {
  return route === 'iconnecto' ? <span className="wa-src wa-src--ic" title="iConnecto chat"><Icon name="ic" /></span> : null
}

export function ThreadView({ myId, icId, route, person, onBack, onCall }: { myId: string; icId: string | null; route: Route; person: Person; onBack: () => void; onCall: (p: Person) => void }) {
  const selfId = route === 'iconnecto' ? icId ?? myId : myId
  const [msgs, setMsgs] = useState<ChatMessage[] | null>(null)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [blocked, setBlocked] = useState(false)
  const endRef = useRef<HTMLDivElement | null>(null)
  const [presence, setPresence] = useState<Presence | undefined>()
  const [profile, setProfile] = useState(false)
  useBackLayer(profile, () => setProfile(false))

  // Online / last seen of this person (iCell people only; what they allow me to see).
  useEffect(() => {
    let off = false
    const load = () => void (route === 'iconnecto' ? getIcPresence : getPresence)([person.id]).then((m) => !off && setPresence(m.get(person.id)))
    load()
    const t = window.setInterval(load, 30_000)
    return () => {
      off = true
      window.clearInterval(t)
    }
  }, [route, person.id])

  const api = useMemo<ThreadApi | null>(
    () => (route === 'iconnecto' ? iconnectoThread(person.id) : icellThread(myId, person.id)),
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
          route === 'iconnecto'
            ? 'This message was not allowed. iConnecto message settings of that person apply.'
            : 'This message was not allowed. You can message people in your contacts.',
        )
      } else setError(msg)
    } finally {
      setSending(false)
    }
  }

  if (profile) return <Profile person={person} route={route} onBack={() => setProfile(false)} onCall={onCall} />

  return (
    <div className="thread">
      <div className="thread__top">
        <button type="button" className="icon" aria-label="Back to chats" onClick={onBack}><Icon name="back" /></button>
        <button type="button" className="thread__who" aria-label="Open profile" onClick={() => setProfile(true)}>
          <Face person={person} />
          <span className="row__text">
            <strong>{personName(person)}</strong>
            <span className={presence?.online ? 'ws__online' : 'muted'}>{presenceText(presence) ?? `@${person.username}${route === 'iconnecto' ? ' · iConnecto' : ''}`}</span>
          </span>
        </button>
        {route === 'icell' ? <button type="button" className="btn btn--small btn--primary" onClick={() => onCall(person)}>Call</button> : null}
      </div>
      <div className="thread__msgs">
        {msgs === null ? <p className="muted">Loading…</p> : null}
        {msgs !== null && msgs.length === 0 && !blocked ? <p className="muted">Say hello.</p> : null}
        {blocked ? <p role="alert" className="notice">Messaging this person is not available.</p> : null}
        {(msgs ?? []).map((m) => (
          <div key={m.id} className={m.sender_id === selfId ? 'bubble bubble--me' : 'bubble'}>
            <MessageBody content={m.body} iconnecto={route === 'iconnecto'} />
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
