import { useCallback, useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { errorMessage, supabase } from '@/lib/supabase'
import { disablePushForThisPhone, refreshPushIfAllowed } from '@/lib/push'
import { createCall, setCallStatus } from '@/services/calls'
import type { Person } from '@/services/contacts'
import { ActiveCall } from './ActiveCall'
import { CallAlerts } from './CallAlerts'
import { Calls } from './Calls'
import { Chats } from './Chats'
import { Contacts } from './Contacts'
import { Icon } from '@/components/Icon'
import { routeFor } from '@/services/messages'
import { IC_BRIDGE } from '@/lib/flags'
import { IncomingCall } from './IncomingCall'

type Tab = 'chats' | 'iconnecto' | 'calls' | 'settings'

const ALL_TABS: Array<{ id: Tab; label: string }> = [
  { id: 'chats', label: 'Chats' },
  { id: 'iconnecto', label: 'iConnecto' },
  { id: 'calls', label: 'Calls' },
  { id: 'settings', label: 'Settings' },
]

const TABS = ALL_TABS.filter((t) => IC_BRIDGE || t.id !== 'iconnecto')

interface Me {
  username: string
  display_name: string | null
  icell_only?: boolean
}

export function Home({ session }: { session: Session }) {
  const [tab, setTab] = useState<Tab>('chats')
  const [me, setMe] = useState<Me | null>(null)
  const [meError, setMeError] = useState(false)
  const [activeCall, setActiveCall] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [pushedCallId, setPushedCallId] = useState<string | null>(null)
  const myId = session.user.id
  const [chatWith, setChatWith] = useState<Person | null>(null)
  const [unreadIcell, setUnreadIcell] = useState(0)
  const [unreadIconnecto, setUnreadIconnecto] = useState(0)
  const [picking, setPicking] = useState(false)
  const [callsVersion, setCallsVersion] = useState(0)
  const [switching, setSwitching] = useState(false)
  const [switchMsg, setSwitchMsg] = useState<string | null>(null)

  // Read-only: shows who is signed in, from the shared iConnecto profile.
  useEffect(() => {
    let off = false
    void supabase
      .from('profiles')
      .select('username, display_name')
      .eq('id', myId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (off) return
        if (error || !data) setMeError(true)
        else setMe(data as Me)
      })
    return () => {
      off = true
    }
  }, [myId])

  // If this phone already allowed call alerts, keep its token fresh. Never asks anything.
  useEffect(() => {
    void refreshPushIfAllowed()
  }, [myId])

  // The Android app passes a tapped call notification (ring / answer / decline) to the page. Each hand-off has a number so it runs once.
  useEffect(() => {
    let lastN = 0
    const read = () => {
      const w = window as unknown as { __icellPendingCall?: { callId: string; action: string; n: number } | null }
      const p = w.__icellPendingCall
      if (!p || p.n === lastN) return
      lastN = p.n
      if (p.action === 'decline') void setCallStatus(p.callId, 'declined').catch(() => undefined)
      else if (p.action === 'answer') setActiveCall(p.callId)
      else setPushedCallId(p.callId)
    }
    read()
    window.addEventListener('icell-call', read)
    return () => window.removeEventListener('icell-call', read)
  }, [])

  const startCall = useCallback(async (person: Person) => {
    setNotice(null)
    try {
      const call = await createCall(person.id)
      setActiveCall(call.id)
    } catch (e) {
      const m = errorMessage(e)
      setNotice(m.includes('public.calls') ? 'Calls need a one-time database setup (icell_0002_calls.sql) that has not been run yet.' : m)
    }
  }, [])

  async function switchOnIconnecto() {
    if (switching) return
    setSwitching(true)
    setSwitchMsg(null)
    const { error } = await supabase.rpc('activate_iconnecto')
    setSwitching(false)
    if (error) {
      setSwitchMsg(errorMessage(error))
      return
    }
    setMe((m) => (m ? { ...m, icell_only: false } : m))
    setSwitchMsg('iConnecto is on for this account. Open iConnecto and sign in with the same email and password.')
  }

  const name = me?.display_name || me?.username || session.user.email || 'You'

  async function openChatWith(p: Person) {
    setNotice(null)
    const r = await routeFor(p.id, me?.icell_only ?? false)
    if (r === 'needs-link') {
      setPicking(false)
      setTab('iconnecto')
      setNotice('This person uses iConnecto. Link iConnecto (below) to message them. You can still call them.')
      return
    }
    setPicking(false)
    setChatWith(p)
    setTab(r === 'iconnecto' ? 'iconnecto' : 'chats')
  }

  const icellOnly = IC_BRIDGE ? me?.icell_only ?? false : false
  const showBar = chatWith === null && !picking && (tab === 'chats' || tab === 'iconnecto')

  return (
    <div className="shell">
      {chatWith === null && !picking ? (
        <header className="top">
          <strong className="top__brand">iCell</strong>
          <span className="top__who" title={meError ? 'Profile could not be loaded' : undefined}>{name}</span>
        </header>
      ) : null}

      <main className="body">
        {notice ? <p role="alert" className="notice">{notice}</p> : null}
        {picking ? (
          <div className="wa-pick">
            <div className="wa-pick__top">
              <button type="button" className="icon" aria-label="Back" onClick={() => setPicking(false)}>←</button>
              <strong>New chat</strong>
            </div>
            <Contacts onCall={(p) => void startCall(p)} onMessage={(p) => void openChatWith(p)} />
          </div>
        ) : null}
        {!picking && (tab === 'chats' || tab === 'iconnecto') ? (
          <Chats
            key={tab}
            myId={myId}
            meIcellOnly={icellOnly}
            kind={tab === 'iconnecto' ? 'iconnecto' : 'icell'}
            open={chatWith}
            onOpenChange={setChatWith}
            onCall={(p) => void startCall(p)}
            onUnread={tab === 'iconnecto' ? setUnreadIconnecto : setUnreadIcell}
            onLink={() => void switchOnIconnecto()}
            linking={switching}
          />
        ) : null}
        {!picking && tab === 'calls' ? <Calls myId={myId} onCall={(p) => void startCall(p)} version={callsVersion} /> : null}
        {!picking && tab === 'settings' && (
          <div className="settings">
            <div className="card">
              <p className="card__label">Signed in as</p>
              <p className="card__value">{name}</p>
              <p className="card__small">{session.user.email}</p>
            </div>
            {IC_BRIDGE ? (
            <div className="card">
              <p className="card__value">iConnecto</p>
              {icellOnly ? (
                <>
                  <p className="card__small">Not linked. This is an iCell-only account, so you are hidden in iConnecto and cannot send iConnecto messages. Link it to use iConnecto messages with this same account.</p>
                  <button type="button" className="btn btn--primary btn--small" disabled={switching} onClick={() => void switchOnIconnecto()}>
                    {switching ? 'Linking…' : 'Link iConnecto'}
                  </button>
                </>
              ) : (
                <p className="card__small">Linked. Messages you send here to people with iConnecto go to their iConnecto chat, marked with a small “ic”.</p>
              )}
            </div>
            ) : null}
            {switchMsg ? <p role="status" className="notice">{switchMsg}</p> : null}
            <CallAlerts />
            <button
              type="button"
              className="btn"
              onClick={() => {
                void disablePushForThisPhone().finally(() => void supabase.auth.signOut())
              }}
            >
              Sign out
            </button>
          </div>
        )}
      </main>

      {showBar ? (
        <button type="button" className="fab" aria-label="New chat" onClick={() => setPicking(true)}>
          <Icon name="plus" />
        </button>
      ) : null}

      {chatWith === null && !picking ? (
        <nav className="tabs" aria-label="Main">
          {TABS.map((t) => {
            const n = t.id === 'chats' ? unreadIcell : t.id === 'iconnecto' ? unreadIconnecto : 0
            return (
              <button
                key={t.id}
                type="button"
                className="tabs__btn"
                aria-current={tab === t.id ? 'page' : undefined}
                onClick={() => {
                  setTab(t.id)
                  if (t.id === 'calls') setCallsVersion((v) => v + 1)
                }}
              >
                <span className="tabs__pill">
                  <Icon name={t.id === 'chats' ? 'chat' : t.id === 'iconnecto' ? 'ic' : t.id === 'calls' ? 'phone' : 'gear'} />
                  {n > 0 ? <span className="badge badge--tab">{n}</span> : null}
                </span>
                <span className="tabs__label">{t.label}</span>
              </button>
            )
          })}
        </nav>
      ) : null}

      <IncomingCall myId={myId} busy={activeCall !== null} pushedCallId={pushedCallId} onAnswer={setActiveCall} />
      {activeCall ? <ActiveCall callId={activeCall} myId={myId} onClose={() => { setActiveCall(null); setCallsVersion((v) => v + 1) }} /> : null}
    </div>
  )
}
