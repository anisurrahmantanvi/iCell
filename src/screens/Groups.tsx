import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Face } from '@/components/Face'
import { Icon } from '@/components/Icon'
import { errorMessage } from '@/lib/supabase'
import { listContacts, personName, type Contact, type Person } from '@/services/contacts'
import {
  createGroup,
  leaveGroup,
  listGroups,
  listMembers,
  loadGroupMessages,
  markGroupRead,
  sendGroupMessage,
  subscribeGroupList,
  subscribeGroupMessages,
  type GroupMessage,
  type GroupRow,
} from '@/services/groups'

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
const groupFace = (name: string): Person => ({ id: name, username: name, display_name: name, avatar_url: null, badge: null })

export function Groups({ myId, onImmersive, onUnread }: { myId: string; onImmersive: (b: boolean) => void; onUnread: (n: number) => void }) {
  const [groups, setGroups] = useState<GroupRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sel, setSel] = useState<GroupRow | null>(null)
  const [creating, setCreating] = useState(false)

  const reload = useCallback(async () => {
    try {
      const list = await listGroups()
      setGroups(list)
      setError(null)
      onUnread(list.reduce((n, g) => n + g.unread, 0))
    } catch (e) {
      setError(errorMessage(e))
      setGroups((g) => g ?? [])
    }
  }, [onUnread])

  useEffect(() => {
    void reload()
  }, [reload, sel, creating])
  useEffect(() => subscribeGroupList(myId, () => void reload()), [myId, reload])
  useEffect(() => {
    onImmersive(sel !== null || creating)
  }, [sel, creating, onImmersive])

  if (creating) {
    return (
      <CreateGroup
        onBack={() => setCreating(false)}
        onCreated={async (id) => {
          setCreating(false)
          const list = await listGroups().catch(() => [] as GroupRow[])
          setGroups(list)
          const g = list.find((x) => x.id === id)
          if (g) setSel(g)
        }}
      />
    )
  }
  if (sel) return <GroupThread myId={myId} group={sel} onBack={() => setSel(null)} />

  return (
    <div className="wa-list">
      {error ? <p role="alert" className="notice">{error}</p> : null}
      {groups === null ? <p className="muted wa-pad">Loading…</p> : null}
      {groups !== null && groups.length === 0 && !error ? <p className="muted wa-pad">No groups yet. Tap + to make one with people from your contacts.</p> : null}
      <ul className="wa-rows">
        {(groups ?? []).map((g) => (
          <li key={g.id}>
            <button type="button" className="wa-row" onClick={() => setSel(g)}>
              <Face person={groupFace(g.name)} size="large" />
              <span className="wa-row__text">
                <span className="wa-row__top">
                  <strong>{g.name}</strong>
                  <span className={g.unread > 0 ? 'wa-row__time wa-row__time--new' : 'wa-row__time'}>{dayOrTime(g.last_at)}</span>
                </span>
                <span className="wa-row__bottom">
                  <span className="muted wa-row__preview">{g.last_body ? `${g.last_sender === myId ? 'You: ' : ''}${g.last_body}` : `${g.member_count} members`}</span>
                  {g.unread > 0 ? <span className="badge">{g.unread}</span> : null}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="fab" aria-label="New group" onClick={() => setCreating(true)}>
        <Icon name="plus" />
      </button>
    </div>
  )
}

function CreateGroup({ onBack, onCreated }: { onBack: () => void; onCreated: (id: string) => void | Promise<void> }) {
  const [contacts, setContacts] = useState<Contact[] | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void listContacts().then(setContacts).catch((e) => {
      setError(errorMessage(e))
      setContacts([])
    })
  }, [])

  function toggle(id: string) {
    setPicked((cur) => {
      const n = new Set(cur)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy || !name.trim() || picked.size === 0) return
    setBusy(true)
    setError(null)
    try {
      const id = await createGroup(name, [...picked])
      await onCreated(id)
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }

  return (
    <form className="wa-pick" onSubmit={(e) => void submit(e)}>
      <div className="wa-pick__top">
        <button type="button" className="icon" aria-label="Back" onClick={onBack}><Icon name="back" /></button>
        <strong>New group</strong>
      </div>
      <label className="wa-search">
        <span className="sr">Group name</span>
        <input type="text" placeholder="Group name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
      </label>
      <p className="muted wa-pad">Add people from your contacts ({picked.size} selected)</p>
      {error ? <p role="alert" className="notice">{error}</p> : null}
      {contacts === null ? <p className="muted wa-pad">Loading…</p> : null}
      {contacts !== null && contacts.length === 0 ? <p className="muted wa-pad">You have no contacts yet. Add people from Chats, then make a group.</p> : null}
      <ul className="wa-rows">
        {(contacts ?? []).map((c) => (
          <li key={c.contact_id}>
            <button type="button" className="wa-row" aria-pressed={picked.has(c.contact_id)} onClick={() => toggle(c.contact_id)}>
              <Face person={c.person} size="large" />
              <span className="wa-row__text">
                <span className="wa-row__top"><strong>{personName(c.person)}</strong></span>
                <span className="wa-row__bottom"><span className="muted">@{c.person?.username}</span></span>
              </span>
              <span className={picked.has(c.contact_id) ? 'tick tick--on' : 'tick'} aria-hidden>{picked.has(c.contact_id) ? '✓' : ''}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="wa-pad">
        <button type="submit" className="btn btn--primary" disabled={busy || !name.trim() || picked.size === 0}>{busy ? 'Creating…' : 'Create group'}</button>
      </div>
    </form>
  )
}

function GroupThread({ myId, group, onBack }: { myId: string; group: GroupRow; onBack: () => void }) {
  const [msgs, setMsgs] = useState<GroupMessage[] | null>(null)
  const [members, setMembers] = useState<Person[]>([])
  const [showMembers, setShowMembers] = useState(false)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const endRef = useRef<HTMLDivElement | null>(null)
  const names = useMemo(() => new Map(members.map((m) => [m.id, personName(m)])), [members])

  useEffect(() => {
    let off = false
    let unsub: (() => void) | null = null
    void (async () => {
      try {
        const [list, ppl] = await Promise.all([loadGroupMessages(group.id), listMembers(group.id)])
        if (off) return
        setMsgs(list)
        setMembers(ppl)
        void markGroupRead(group.id, myId)
        unsub = subscribeGroupMessages(group.id, (m) => {
          setMsgs((cur) => (cur && !cur.some((x) => x.id === m.id) ? [...cur, m] : cur))
          void markGroupRead(group.id, myId)
        })
        if (off) unsub()
      } catch (e) {
        if (!off) {
          setError(errorMessage(e))
          setMsgs((m) => m ?? [])
        }
      }
    })()
    return () => {
      off = true
      unsub?.()
    }
  }, [group.id, myId])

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
      const m = await sendGroupMessage(group.id, body)
      setMsgs((cur) => (cur && !cur.some((x) => x.id === m.id) ? [...cur, m] : cur ?? [m]))
      setText('')
    } catch (err) {
      const msg = errorMessage(err)
      setError(msg.includes('too many requests') ? 'You are sending too fast. Wait a moment.' : msg)
    } finally {
      setSending(false)
    }
  }

  async function leave() {
    if (!window.confirm(`Leave "${group.name}"?`)) return
    try {
      await leaveGroup(group.id, myId)
      onBack()
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  return (
    <div className="thread">
      <div className="thread__top">
        <button type="button" className="icon" aria-label="Back to groups" onClick={onBack}><Icon name="back" /></button>
        <Face person={groupFace(group.name)} />
        <button type="button" className="row__text ws__headbtn" onClick={() => setShowMembers((v) => !v)}>
          <strong>{group.name}</strong>
          <span className="muted">{members.length || group.member_count} members · tap for info</span>
        </button>
      </div>
      {showMembers ? (
        <div className="card">
          <p className="card__label">Members</p>
          <p className="card__small">{members.map((m) => personName(m)).join(', ')}</p>
          <button type="button" className="btn btn--small" onClick={() => void leave()}>Leave group</button>
        </div>
      ) : null}
      <div className="thread__msgs">
        {msgs === null ? <p className="muted">Loading…</p> : null}
        {msgs !== null && msgs.length === 0 ? <p className="muted">Say hello to the group.</p> : null}
        {(msgs ?? []).map((m) => (
          <div key={m.id} className={m.sender_id === myId ? 'bubble bubble--me' : 'bubble'}>
            {m.sender_id !== myId ? <small className="bubble__who">{names.get(m.sender_id) ?? 'Member'}</small> : null}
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
