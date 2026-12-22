import { useCallback, useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { errorMessage, supabase } from '@/lib/supabase'
import { askPushOnceAfterSignIn, disablePushForThisPhone } from '@/lib/push'
import { createCall, setCallStatus, subscribeCallRequests } from '@/services/calls'
import type { Person } from '@/services/contacts'
import { ActiveCall } from './ActiveCall'
import { Calls } from './Calls'
import { Chats, ThreadView } from './Chats'
import { Requests } from './Requests'
import { startHeartbeat } from '@/services/presence'
import { listRequests } from '@/services/requests'
import { subscribeAnyMessage, type Route } from '@/services/messages'
import { Contacts } from './Contacts'
import { Icon } from '@/components/Icon'
import { useIcLink } from '@/lib/iconnecto'
import { IcPicker } from './IconnectoLink'
import { Settings } from './Settings'
import { Groups } from './Groups'
import { useBackLayer } from '@/lib/backstack'
import { IncomingCall } from './IncomingCall'
import { iconnectoBackend, type CallRoute } from '@/services/callBackend'
import { SupportHost, joinSupport } from './Support'
import { requestSession } from '@/services/support'

type Tab = 'chats' | 'iconnecto' | 'groups' | 'calls' | 'settings'

const ALL_TABS: Array<{ id: Tab; label: string }> = [
  { id: 'chats', label: 'Chats' },
  { id: 'iconnecto', label: 'iConnecto' },
  { id: 'groups', label: 'Groups' },
  { id: 'calls', label: 'Calls' },
  { id: 'settings', label: 'Settings' },
]

interface Me {
  username: string
  display_name: string | null
  avatar_url: string | null
}

export function Home({ session }: { session: Session }) {
  const [tab, setTab] = useState<Tab>('chats')
  const [me, setMe] = useState<Me | null>(null)
  const [activeCall, setActiveCallRaw] = useState<string | null>(null)
  const [activeRoute, setActiveRoute] = useState<CallRoute>('icell')
  const [callMin, setCallMin] = useState(false)
  const setActiveCall = useCallback((id: string | null, route: CallRoute = 'icell') => { setCallMin(false); setActiveRoute(route); setActiveCallRaw(id) }, [])
  const [notice, setNotice] = useState<string | null>(null)
  const [pushedCallId, setPushedCallId] = useState<string | null>(null)
  const myId = session.user.id
  const [chatWith, setChatWith] = useState<{ person: Person; route: Route } | null>(null)
  const [requestsOpen, setRequestsOpen] = useState(false)
  const [requestCount, setRequestCount] = useState(0)
  const [groupsImmersive, setGroupsImmersive] = useState(false)
  const [unreadGroups, setUnreadGroups] = useState(0)
  const [unreadIcell, setUnreadIcell] = useState(0)
  const [unreadIconnecto, setUnreadIconnecto] = useState(0)
  const [picking, setPicking] = useState(false)
  const [callsVersion, setCallsVersion] = useState(0)
  const link = useIcLink()
  const linked = link.userId !== null
  const TABS = ALL_TABS.filter((t) => t.id !== 'settings' && (linked || t.id !== 'iconnecto'))
  const [menu, setMenu] = useState(false)
  // Phone Back button: close the top-most thing first (menu, then an open chat / new-chat list, then go back to Chats).
  useBackLayer(tab !== 'chats', () => setTab('chats'))
  useBackLayer(chatWith !== null, () => setChatWith(null))
  useBackLayer(picking, () => setPicking(false))
  useBackLayer(requestsOpen, () => setRequestsOpen(false))
  useBackLayer(menu, () => setMenu(false))
  // Phone Back during a call: go to the chats and keep the call running (a bar at the top returns to it).
  useBackLayer(activeCall !== null && !callMin, () => setCallMin(true))
  // "I am online" signal (Last seen / Online status), once a minute while the app is open.
  useEffect(() => startHeartbeat(myId, !!link.userId), [myId, link.userId])

  // Message requests: how many people are waiting.
  const loadRequests = useCallback(() => {
    void listRequests().then((r) => setRequestCount(r.length)).catch(() => undefined)
  }, [])
  useEffect(() => {
    loadRequests()
    const offMsg = subscribeAnyMessage(myId, false, loadRequests)
    const offCall = subscribeCallRequests(myId, loadRequests)
    return () => {
      offMsg()
      offCall()
    }
  }, [myId, loadRequests])

  useEffect(() => {
    if (link.ready && !linked && tab === 'iconnecto') setTab('settings')
  }, [link.ready, linked, tab])

  // Read-only: shows who is signed in, from the shared iConnecto profile.
  useEffect(() => {
    let off = false
    void supabase
      .from('profiles')
      .select('username, display_name, avatar_url')
      .eq('id', myId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (off || error || !data) return
        setMe(data as Me)
      })
    return () => {
      off = true
    }
  }, [myId])

  // After sign-in: if call alerts are already allowed, refresh this phone's token; if never asked, show Android's allow box once.
  useEffect(() => {
    void askPushOnceAfterSignIn()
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

  const startCall = useCallback(async (person: Person, video = false, route: CallRoute = 'icell') => {
    setNotice(null)
    try {
      if (route === 'iconnecto') {
        const c = await iconnectoBackend.create(person.id, video)
        setActiveCall(c.id, 'iconnecto')
        return
      }
      const call = await createCall(person.id, video ? 'video' : 'voice')
      if (call.status === 'request') setNotice('They do not have you in their contacts yet, so the call did not ring. They got a call request and can accept it.')
      else setActiveCall(call.id)
    } catch (e) {
      const m = errorMessage(e)
      setNotice(m.toLowerCase().includes('not allowed') ? 'You cannot call this person.' : m.includes('public.calls') ? 'Calls need a one-time database setup (icell_0002_calls.sql) that has not been run yet.' : m)
    }
  }, [])


  function openChatWith(p: Person) {
    setNotice(null)
    setPicking(false)
    setRequestsOpen(false)
    setChatWith({ person: p, route: 'icell' })
    setTab('chats')
  }

  const showBar = chatWith === null && !picking && !requestsOpen && (tab === 'chats' || tab === 'iconnecto')
  const chrome = chatWith === null && !picking && !requestsOpen && !groupsImmersive

  return (
    <div className="shell">
      {chrome && tab !== 'settings' ? (
        <header className="top">
          <strong className="top__brand">iCell</strong>
          <button type="button" className="icon" aria-label="Menu" aria-expanded={menu} onClick={() => setMenu((v) => !v)}>⋮</button>
        </header>
      ) : null}
      {menu ? (
        <>
          <button type="button" className="menu__scrim" aria-label="Close menu" onClick={() => setMenu(false)} />
          <div className="menu" role="menu">
            <button type="button" role="menuitem" onClick={() => { setMenu(false); setTab('settings') }}>Profile &amp; settings</button>
            <button type="button" role="menuitem" onClick={() => { setMenu(false); setTab('settings') }}>{linked ? 'iConnecto account' : 'Link iConnecto'}</button>
            <button type="button" role="menuitem" onClick={() => { setMenu(false); void disablePushForThisPhone().finally(() => void supabase.auth.signOut()) }}>Sign out</button>
          </div>
        </>
      ) : null}

      <main className="body">
        {notice ? <p role="alert" className="notice">{notice}</p> : null}
        {picking ? (
          <div className="wa-pick">
            <div className="wa-pick__top">
              <button type="button" className="icon" aria-label="Back" onClick={() => setPicking(false)}>←</button>
              <strong>New chat</strong>
            </div>
            {tab === 'iconnecto' && link.userId ? (
              <IcPicker icId={link.userId} onPick={(p) => { setPicking(false); setChatWith({ person: p, route: 'iconnecto' }) }} />
            ) : (
            <Contacts onCall={(p) => void startCall(p)} onMessage={(p) => openChatWith(p)} />
            )}
          </div>
        ) : null}
        {chatWith ? (
          <ThreadView
            myId={myId}
            icId={link.userId}
            route={chatWith.route}
            person={chatWith.person}
            onBack={() => { setChatWith(null); loadRequests() }}
            onCall={(p, v, r) => void startCall(p, v, r)}
          />
        ) : null}
        {requestsOpen && !chatWith ? (
          <Requests onBack={() => setRequestsOpen(false)} onOpen={(p) => openChatWith(p)} onChanged={loadRequests} />
        ) : null}
        {/* The chat lists stay mounted (just hidden), so switching tabs is instant instead of loading again. */}
        <div style={{ display: !picking && !chatWith && !requestsOpen && tab === 'chats' ? 'block' : 'none', height: '100%' }}>
          <Chats
            myId={myId}
            icId={link.userId}
            kind="all"
            onOpen={(p, route) => setChatWith({ person: p, route })}
            onUnread={setUnreadIcell}
            requestCount={requestCount}
            onOpenRequests={() => setRequestsOpen(true)}
          />
        </div>
        {linked ? (
          <div style={{ display: !picking && !chatWith && !requestsOpen && tab === 'iconnecto' ? 'block' : 'none', height: '100%' }}>
            <Chats
              myId={myId}
              icId={link.userId}
              kind="iconnecto"
              onOpen={(p, route) => setChatWith({ person: p, route })}
              onUnread={setUnreadIconnecto}
            />
          </div>
        ) : null}
        <div style={{ display: !picking && !chatWith && !requestsOpen && tab === 'groups' ? 'block' : 'none', height: '100%' }}>
          <Groups myId={myId} onImmersive={setGroupsImmersive} onUnread={setUnreadGroups} />
        </div>
        {!picking && tab === 'calls' ? <Calls myId={myId} onCall={(p) => void startCall(p)} version={callsVersion} /> : null}
        {!picking && tab === 'settings' ? (
          <Settings
            session={session}
            username={me?.username ?? null}
            displayName={me?.display_name ?? null}
            avatarUrl={me?.avatar_url ?? null}
            onAvatarChanged={(u) => setMe((m) => (m ? { ...m, avatar_url: u } : m))}
            link={link}
            onBack={() => setTab('chats')}
            onOpenIconnecto={() => setTab('iconnecto')}
            onOpenChat={(p) => openChatWith(p)}
            onNameSaved={(n) => setMe((m) => (m ? { ...m, display_name: n } : m))}
          />
        ) : null}
      </main>

      {showBar ? (
        <button type="button" className="fab" aria-label="New chat" onClick={() => setPicking(true)}>
          <Icon name="plus" />
        </button>
      ) : null}

      {chrome && tab !== 'settings' ? (
        <nav className="tabs" aria-label="Main" style={{ gridTemplateColumns: `repeat(${TABS.length}, 1fr)` }}>
          {TABS.map((t) => {
            const n = t.id === 'chats' ? unreadIcell : t.id === 'iconnecto' ? unreadIconnecto : t.id === 'groups' ? unreadGroups : 0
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
                  <Icon name={t.id === 'chats' ? 'chat' : t.id === 'iconnecto' ? 'ic' : t.id === 'groups' ? 'groups' : t.id === 'calls' ? 'phone' : 'gear'} />
                  {n > 0 ? <span className="badge badge--tab">{n}</span> : null}
                </span>
                <span className="tabs__label">{t.label}</span>
              </button>
            )
          })}
        </nav>
      ) : null}

      <SupportHost myId={myId} inCall={activeCall !== null} onCall={(p, v) => void startCall(p, v)} />
      <IncomingCall myId={myId} busy={activeCall !== null} pushedCallId={pushedCallId} onAnswer={(id) => setActiveCall(id)} />
      {link.userId ? <IncomingCall key={link.userId} route="iconnecto" myId={link.userId} busy={activeCall !== null} pushedCallId={null} onAnswer={(id) => setActiveCall(id, 'iconnecto')} /> : null}
      {activeCall ? <ActiveCall callId={activeCall} myId={activeRoute === 'iconnecto' ? (link.userId ?? myId) : myId} route={activeRoute} minimized={callMin} onMinimize={() => setCallMin(true)} onRestore={() => setCallMin(false)} onClose={() => { setActiveCall(null); setCallsVersion((v) => v + 1) }} onHelp={async (p) => { joinSupport(await requestSession(p.id, { view: true, minutes: 15 })) }} /> : null}
    </div>
  )
}
