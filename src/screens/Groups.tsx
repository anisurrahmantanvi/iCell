import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Face } from '@/components/Face'
import { Icon } from '@/components/Icon'
import { useBackLayer } from '@/lib/backstack'
import { errorMessage } from '@/lib/supabase'
import { listContacts, personName, type Contact, type Person } from '@/services/contacts'
import { setGroupPhoto } from '@/services/avatar'
import {
  addGroupMembers,
  createGroup,
  leaveGroup,
  listGroups,
  listMembersWithRole,
  loadGroupMessages,
  markGroupRead,
  sendGroupMessage,
  subscribeGroupList,
  subscribeGroupMessages,
  type GroupMessage,
  type GroupRow,
  type Member,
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
const groupFace = (name: string, avatar: string | null = null): Person => ({ id: name, username: name, display_name: name, avatar_url: avatar, badge: null })

export function Groups({ myId, onImmersive, onUnread }: { myId: string; onImmersive: (b: boolean) => void; onUnread: (n: number) => void }) {
  const [groups, setGroups] = useState<GroupRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sel, setSel] = useState<GroupRow | null>(null)
  const [creating, setCreating] = useState(false)
  const [startName, setStartName] = useState('')
  useBackLayer(sel !== null, () => setSel(null))
  useBackLayer(creating, () => setCreating(false))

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
        initialName={startName}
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
      {groups !== null && groups.length === 0 && !error ? (
        <EmptyGroups onStart={(n) => { setStartName(n); setCreating(true) }} />
      ) : null}
      <ul className="wa-rows">
        {(groups ?? []).map((g) => (
          <li key={g.id}>
            <button type="button" className="wa-row" onClick={() => setSel(g)}>
              <Face person={groupFace(g.name, g.avatar_url)} size="large" />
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
      <button type="button" className="fab" aria-label="New group" onClick={() => { setStartName(''); setCreating(true) }}>
        <Icon name="plus" />
      </button>
    </div>
  )
}

const IDEAS: Array<{ name: string; hint: string; emoji: string; tint: string }> = [
  { name: 'Family', hint: 'Keep everyone at home in one place', emoji: '🏠', tint: 'rgba(255, 140, 120, .22)' },
  { name: 'Close friends', hint: 'Plans, jokes and photos', emoji: '🎉', tint: 'rgba(120, 170, 255, .22)' },
  { name: 'Study group', hint: 'Share notes and deadlines', emoji: '📚', tint: 'rgba(255, 205, 90, .25)' },
  { name: 'Work team', hint: 'Quick updates without email', emoji: '💼', tint: 'rgba(61, 220, 151, .25)' },
]

/** Shown when there are no groups yet: a small community picture and a few ideas that start the "New group" screen with that name. */
function EmptyGroups({ onStart }: { onStart: (name: string) => void }) {
  return (
    <div className="gx">
      <svg className="gx__art" viewBox="0 0 320 200" role="img" aria-label="People gathered in a community">
        <defs>
          <linearGradient id="gxg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#3ddc97" stopOpacity=".35" />
            <stop offset="1" stopColor="#12a66a" stopOpacity=".12" />
          </linearGradient>
        </defs>
        <ellipse cx="160" cy="112" rx="150" ry="84" fill="url(#gxg)" />
        <circle cx="52" cy="48" r="5" fill="#3ddc97" opacity=".6" />
        <circle cx="272" cy="40" r="7" fill="#7fb2ff" opacity=".6" />
        <circle cx="288" cy="150" r="4" fill="#ffcd5a" opacity=".8" />
        <circle cx="36" cy="140" r="6" fill="#ff8c78" opacity=".6" />
        <path d="M60 104 L128 76 M192 76 L262 108 M160 150 L98 118 M160 150 L224 118" stroke="#12a66a" strokeOpacity=".35" strokeWidth="2" strokeDasharray="4 5" fill="none" />
        <g>
          <circle cx="160" cy="62" r="26" fill="#12a66a" />
          <circle cx="160" cy="54" r="9" fill="#fff" />
          <path d="M143 78a17 15 0 0 1 34 0z" fill="#fff" />
        </g>
        <g>
          <circle cx="68" cy="108" r="22" fill="#7fb2ff" />
          <circle cx="68" cy="101" r="7.5" fill="#fff" />
          <path d="M54 121a14 12 0 0 1 28 0z" fill="#fff" />
        </g>
        <g>
          <circle cx="254" cy="112" r="22" fill="#ffcd5a" />
          <circle cx="254" cy="105" r="7.5" fill="#fff" />
          <path d="M240 125a14 12 0 0 1 28 0z" fill="#fff" />
        </g>
        <g>
          <circle cx="104" cy="148" r="19" fill="#ff8c78" />
          <circle cx="104" cy="142" r="6.5" fill="#fff" />
          <path d="M92 159a12 10 0 0 1 24 0z" fill="#fff" />
        </g>
        <g>
          <circle cx="216" cy="148" r="19" fill="#b497ff" />
          <circle cx="216" cy="142" r="6.5" fill="#fff" />
          <path d="M204 159a12 10 0 0 1 24 0z" fill="#fff" />
        </g>
      </svg>
      <h2>Bring your people together</h2>
      <p>Make a group to chat with family, friends or your team in one place.</p>
      <button type="button" className="btn btn--primary gx__cta" onClick={() => onStart('')}>Create a group</button>
      <p className="gx__label">Ideas to start with</p>
      <div className="gx__cards">
        {IDEAS.map((i) => (
          <button key={i.name} type="button" className="gx__card" onClick={() => onStart(i.name)}>
            <span className="gx__dot" style={{ background: i.tint }} aria-hidden>{i.emoji}</span>
            <span><strong>{i.name}</strong><small>{i.hint}</small></span>
          </button>
        ))}
      </div>
    </div>
  )
}

function CreateGroup({ initialName, onBack, onCreated }: { initialName: string; onBack: () => void; onCreated: (id: string) => void | Promise<void> }) {
  const [contacts, setContacts] = useState<Contact[] | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [name, setName] = useState(initialName)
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
  const [members, setMembers] = useState<Member[]>([])
  const [showMembers, setShowMembers] = useState(false)
  const [adding, setAdding] = useState(false)
  const [photo, setPhoto] = useState<string | null>(group.avatar_url)
  const [photoBusy, setPhotoBusy] = useState(false)
  const photoRef = useRef<HTMLInputElement | null>(null)
  const isAdmin = members.some((m) => m.person.id === myId && m.admin)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const endRef = useRef<HTMLDivElement | null>(null)
  const names = useMemo(() => new Map(members.map((m) => [m.person.id, personName(m.person)])), [members])

  useEffect(() => {
    let off = false
    let unsub: (() => void) | null = null
    void (async () => {
      try {
        const [list, ppl] = await Promise.all([loadGroupMessages(group.id), listMembersWithRole(group.id)])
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

  async function pickPhoto(file: File | undefined) {
    if (!file || photoBusy) return
    setPhotoBusy(true)
    setError(null)
    try {
      setPhoto(await setGroupPhoto(myId, group.id, file))
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setPhotoBusy(false)
    }
  }

  async function addPeople(ids: string[]) {
    await addGroupMembers(group.id, ids)
    setMembers(await listMembersWithRole(group.id))
    setAdding(false)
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
        <Face person={groupFace(group.name, photo)} />
        <button type="button" className="row__text ws__headbtn" onClick={() => setShowMembers((v) => !v)}>
          <strong>{group.name}</strong>
          <span className="muted">{members.length || group.member_count} members · tap for info</span>
        </button>
      </div>
      {adding ? <AddPeople myId={myId} existing={new Set(members.map((m) => m.person.id))} onCancel={() => setAdding(false)} onAdd={addPeople} /> : null}
      {showMembers && !adding ? (
        <div className="card">
          <p className="card__label">Members</p>
          <ul className="wa-rows">
            {members.map((m) => (
              <li key={m.person.id} className="wa-row">
                <Face person={m.person} />
                <span className="wa-row__text">
                  <span className="wa-row__top"><strong>{m.person.id === myId ? 'You' : personName(m.person)}</strong>{m.admin ? <span className="muted"> Admin</span> : null}</span>
                </span>
              </li>
            ))}
          </ul>
          <input ref={photoRef} type="file" accept="image/*" hidden onChange={(e) => { void pickPhoto(e.target.files?.[0]); e.target.value = '' }} />
          {isAdmin ? (
            <p>
              <button type="button" className="btn btn--small" onClick={() => setAdding(true)}>Add people</button>{' '}
              <button type="button" className="btn btn--small" disabled={photoBusy} onClick={() => photoRef.current?.click()}>{photoBusy ? 'Saving photo…' : 'Change group photo'}</button>
            </p>
          ) : null}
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

/** Admin picks people from their own contacts who are not in the group yet. The database re-checks contacts and blocks. */
function AddPeople({ existing, onCancel, onAdd }: { myId: string; existing: Set<string>; onCancel: () => void; onAdd: (ids: string[]) => Promise<void> }) {
  const [contacts, setContacts] = useState<Contact[] | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    void listContacts().then((c) => setContacts(c.filter((x) => !existing.has(x.contact_id)))).catch((e) => {
      setError(errorMessage(e))
      setContacts([])
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps -- read once when the panel opens
  function toggle(id: string) {
    setPicked((cur) => {
      const n = new Set(cur)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  }
  async function submit() {
    if (busy || picked.size === 0) return
    setBusy(true)
    setError(null)
    try {
      await onAdd([...picked])
    } catch (e) {
      setError(errorMessage(e))
      setBusy(false)
    }
  }
  return (
    <div className="card">
      <p className="card__label">Add people ({picked.size} selected)</p>
      {error ? <p role="alert" className="notice">{error}</p> : null}
      {contacts === null ? <p className="muted">Loading…</p> : null}
      {contacts !== null && contacts.length === 0 ? <p className="muted">Everyone in your contacts is already here.</p> : null}
      <ul className="wa-rows">
        {(contacts ?? []).map((c) => (
          <li key={c.contact_id}>
            <button type="button" className="wa-row" aria-pressed={picked.has(c.contact_id)} onClick={() => toggle(c.contact_id)}>
              <Face person={c.person} />
              <span className="wa-row__text"><span className="wa-row__top"><strong>{personName(c.person)}</strong></span></span>
              <span className={picked.has(c.contact_id) ? 'tick tick--on' : 'tick'} aria-hidden>{picked.has(c.contact_id) ? '✓' : ''}</span>
            </button>
          </li>
        ))}
      </ul>
      <p>
        <button type="button" className="btn btn--primary btn--small" disabled={busy || picked.size === 0} onClick={() => void submit()}>{busy ? 'Adding…' : 'Add'}</button>{' '}
        <button type="button" className="btn btn--small" disabled={busy} onClick={onCancel}>Cancel</button>
      </p>
    </div>
  )
}
