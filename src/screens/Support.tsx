import { useCallback, useEffect, useState } from 'react'
import { Face } from '@/components/Face'
import { errorMessage } from '@/lib/supabase'
import { listContacts, getPerson, personName, type Contact, type Person } from '@/services/contacts'
import { listSessions, requestSession, respondSession, subscribeSessions, type Perms, type SupportSession } from '@/services/support'
import { REMOTE_CONTROL } from '@/lib/supportFeatures'
import { useBackLayer } from '@/lib/backstack'
import { SupportSessionView } from './SupportSession'

const KEYS = (Object.keys({ view: 1, control: 1, type: 1, clipboard: 1, files: 1 }) as Array<keyof Perms>).filter((k) => REMOTE_CONTROL || k === 'view')

export const joinSupport = (id: string): void => { window.dispatchEvent(new CustomEvent('icell-support-join', { detail: id })) }

const LABEL: Record<keyof Perms, string> = { view: 'See the screen', control: 'Touch and swipe', type: 'Type text', clipboard: 'Share copied text', files: 'Send files' }
const TIMES = [5, 10, 15, 30, 60]

/** Lives in Home. Shows incoming requests and the running session on top of everything. */
export function SupportHost({ myId, inCall, onCall }: { myId: string; inCall: boolean; onCall: (p: Person, video: boolean) => void }) {
  const [incoming, setIncoming] = useState<SupportSession | null>(null)
  const [who, setWho] = useState<Person | null>(null)
  const [active, setActive] = useState<string | null>(null)
  const [minimized, setMinimized] = useState(false)
  useBackLayer(active !== null && !minimized, () => setMinimized(true))
  const [grant, setGrant] = useState<Perms>({ view: true, control: false, type: false, clipboard: false, files: false })
  const [minutes, setMinutes] = useState(15)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const take = useCallback((s: SupportSession) => {
    if (s.owner_id !== myId) return
    if (s.status === 'requested' && Date.now() - new Date(s.created_at).getTime() < 10 * 60_000) {
      setIncoming(s)
      setGrant({ view: true, control: false, type: false, clipboard: false, files: false })
      setMinutes(Math.min(15, s.minutes))
      void getPerson(s.helper_id).then(setWho).catch(() => undefined)
    } else setIncoming((cur) => (cur && cur.id === s.id ? null : cur))
  }, [myId])

  useEffect(() => {
    void listSessions().then((all) => { const r = all.find((s) => s.owner_id === myId && s.status === 'requested'); if (r) take(r) }).catch(() => undefined)
    return subscribeSessions(myId, take)
  }, [myId, take])
  useEffect(() => {
    const on = (e: Event) => { setMinimized(false); setActive(String((e as CustomEvent).detail)) }
    window.addEventListener('icell-support-join', on)
    return () => window.removeEventListener('icell-support-join', on)
  }, [])

  async function answer(accept: boolean) {
    if (!incoming || busy) return
    setBusy(true)
    setError(null)
    try {
      await respondSession(incoming.id, accept, grant, minutes)
      const id = incoming.id
      setIncoming(null)
      if (accept) { setMinimized(false); setActive(id) }
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {incoming ? (
        <div className="sheet sheet--top" role="dialog" aria-modal="true" aria-label="Remote help request">
          <div className="sheet__box sup__ask">
            <p className="sheet__title">{personName(who)} wants to see your screen</p>
            <p className="sheet__note"><strong>Only accept if you asked this person for help.</strong> Never share passwords, OTP codes or bank details, and hang up if anyone pressures you.</p>
            {KEYS.filter((k) => incoming[`ask_${k}` as keyof SupportSession]).map((k) => (
              <label key={k} className="sup__check">
                <input type="checkbox" checked={grant[k]} disabled={k === 'view'} onChange={(e) => setGrant({ ...grant, [k]: e.target.checked })} />
                <span>{LABEL[k]}</span>
              </label>
            ))}
            <label className="sup__check">
              <span>For how long</span>
              <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
                {TIMES.filter((t) => t <= incoming.minutes).map((t) => <option key={t} value={t}>{t} minutes</option>)}
              </select>
            </label>
            <p className="sheet__note">You can stop at any moment with the big STOP button. Android will also ask you to allow screen sharing.</p>
            {error ? <p role="alert" className="notice">{error}</p> : null}
            <button type="button" className="sheet__row" disabled={busy} onClick={() => void answer(true)}>Allow</button>
            <button type="button" className="sheet__row" disabled={busy} onClick={() => void answer(false)}>Decline</button>
          </div>
        </div>
      ) : null}
      {active ? (
        <>
          <div style={{ display: minimized ? 'none' : 'block' }}>
            <SupportSessionView key={active} myId={myId} sessionId={active} inCall={inCall} onMinimize={() => setMinimized(true)} onClose={() => setActive(null)} onCall={onCall} />
          </div>
          {minimized ? <button type="button" className="sup__pill" onClick={() => setMinimized(false)}>Screen sharing is on. Tap to open</button> : null}
        </>
      ) : null}
    </>
  )
}

/** Settings > Remote assistance: ask a contact for a session, and see past sessions with their reports. */
export function SupportHub({ myId }: { myId: string }) {
  const [contacts, setContacts] = useState<Contact[]>([])
  const [history, setHistory] = useState<SupportSession[]>([])
  const [pick, setPick] = useState<Person | null>(null)
  const [ask, setAsk] = useState<Perms>({ view: true, control: false, type: false, clipboard: false, files: false })
  const [minutes, setMinutes] = useState(15)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [names, setNames] = useState<Record<string, string>>({})

  const reload = useCallback(() => {
    void listContacts().then(setContacts).catch(() => undefined)
    void listSessions().then(async (h) => {
      setHistory(h)
      const ids = [...new Set(h.map((x) => (x.owner_id === myId ? x.helper_id : x.owner_id)))]
      const pairs = await Promise.all(ids.map(async (id) => [id, personName(await getPerson(id).catch(() => null))] as const))
      setNames(Object.fromEntries(pairs))
    }).catch(() => undefined)
  }, [myId])
  useEffect(() => { reload() }, [reload])

  async function send() {
    if (!pick || busy) return
    setBusy(true)
    setError(null)
    try {
      const id = await requestSession(pick.id, { ...ask, minutes })
      setPick(null)
      joinSupport(id)
      reload()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="settings">
      <div className="card">
        <p className="card__label">Help someone</p>
        <p className="card__small">Ask a contact if you may see their screen while you talk to them. They decide for how long, and they can stop it at any time. To get help yourself, ask your helper to send you a request from here. They must be in your contacts.</p>
      </div>
      {pick ? (
        <div className="card">
          <p className="card__label">Ask {personName(pick)} for</p>
          {KEYS.map((k) => (
            <label key={k} className="sup__check">
              <input type="checkbox" checked={ask[k]} disabled={k === 'view'} onChange={(e) => setAsk({ ...ask, [k]: e.target.checked })} />
              <span>{LABEL[k]}</span>
            </label>
          ))}
          <label className="sup__check"><span>For up to</span>
            <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>{TIMES.map((t) => <option key={t} value={t}>{t} minutes</option>)}</select>
          </label>
          {error ? <p role="alert" className="notice">{error}</p> : null}
          <button type="button" className="btn btn--primary btn--small" disabled={busy} onClick={() => void send()}>{busy ? 'Sending…' : 'Send request'}</button>
          <button type="button" className="btn btn--small" onClick={() => setPick(null)}>Cancel</button>
        </div>
      ) : (
        <ul className="list">
          {contacts.map((c) => c.person ? (
            <li key={c.contact_id}>
              <button type="button" className="row row--btn" onClick={() => { setPick(c.person); setError(null) }}>
                <Face person={c.person} />
                <span className="row__text"><strong>{personName(c.person)}</strong><small>Ask to help remotely</small></span>
              </button>
            </li>
          ) : null)}
          {contacts.length === 0 ? <li className="card__small">Add contacts first.</li> : null}
        </ul>
      )}
      <div className="card">
        <p className="card__label">Past sessions</p>
        {history.length === 0 ? <p className="card__small">None yet.</p> : (
          <ul className="list">
            {history.map((h) => (
              <li key={h.id}>
                <button type="button" className="row row--btn" onClick={() => joinSupport(h.id)}>
                  <span className="row__text"><strong>{names[h.owner_id === myId ? h.helper_id : h.owner_id] ?? '…'}</strong><small>{h.owner_id === myId ? 'Helped you' : 'You helped'} · {h.status} · {new Date(h.created_at).toLocaleString()}</small></span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
