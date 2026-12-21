import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import { loadIceServers } from '@/lib/ice'
import { REMOTE_CONTROL } from '@/lib/supportFeatures'
import { canShareScreen, RemoteSupport, type CaptureOpts, type RemoteStatus } from '@/lib/remote'
import { SupportLink, type LinkStats, type LinkState } from '@/lib/supportLink'
import { endSession, getSession, listEvents, logEvent, permsOf, revokePermission, startSession, subscribeSessions, type Perms, type SupportEvent, type SupportSession } from '@/services/support'
import { getPerson, personName, type Person } from '@/services/contacts'

type Q = 'low' | 'mid' | 'high'
const QUALITY: Record<Q, CaptureOpts> = { low: { fps: 2, width: 360, quality: 40 }, mid: { fps: 4, width: 540, quality: 50 }, high: { fps: 6, width: 720, quality: 60 } }
const NO_PERMS: Perms = { view: false, control: false, type: false, clipboard: false, files: false }
const MAX_FILE = 10 * 1024 * 1024
const CHUNK = 16 * 1024
/** In the screen-sharing-only release every other permission is treated as off, whatever the database says. */
const clean = (p: Perms): Perms => (REMOTE_CONTROL ? p : { ...NO_PERMS, view: p.view })
const FINISHED = ['ended', 'declined', 'cancelled', 'revoked', 'expired']

function b64ToBuf(b64: string): ArrayBuffer {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out.buffer
}
const mmss = (ms: number): string => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}
const WHAT: Record<string, string> = { view: 'see the screen', control: 'touch and swipe', type: 'type text', clipboard: 'share copied text', files: 'send files' }

interface Incoming { id: string; name: string; size: number; from: 'me' | 'them' }
interface Got { id: string; name: string; url: string }

/**
 * One support session, for both people. The OWNER is the person being helped: their phone shares the screen and does
 * what the helper asks, but only what they allowed, only until the timer ends, and they can stop it at any moment.
 * The HELPER sees the screen and (if allowed) touches, types and sends files.
 */
export function SupportSessionView({ myId, sessionId, inCall, onMinimize, onClose, onCall }: { myId: string; sessionId: string; inCall: boolean; onMinimize: () => void; onClose: () => void; onCall: (person: Person, video: boolean) => void }) {
  const [s, setS] = useState<SupportSession | null>(null)
  const [other, setOther] = useState<Person | null>(null)
  const [link, setLink] = useState<LinkState>('connecting')
  const [perms, setPerms] = useState<Perms>(NO_PERMS)
  const [left, setLeft] = useState<number | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [frame, setFrame] = useState<string | null>(null)
  const [stats, setStats] = useState<LinkStats | null>(null)
  const [device, setDevice] = useState<Record<string, unknown> | null>(null)
  const [events, setEvents] = useState<SupportEvent[]>([])
  const [panel, setPanel] = useState<'none' | 'info' | 'log'>('none')
  const [q, setQ] = useState<Q>('mid')
  const [zoom, setZoom] = useState(1)
  const [typed, setTyped] = useState('')
  const [accOn, setAccOn] = useState<boolean | null>(null)
  const [prompt, setPrompt] = useState<{ kind: 'clip'; text: string } | { kind: 'file'; offer: Incoming } | null>(null)
  const [progress, setProgress] = useState<string | null>(null)
  const [got, setGot] = useState<Got[]>([])
  const [paused, setPaused] = useState(false)
  const pausedRef = useRef(false)

  const linkRef = useRef<SupportLink | null>(null)
  const permsRef = useRef<Perms>(NO_PERMS)
  const sRef = useRef<SupportSession | null>(null)
  const startedRef = useRef(false)
  const cleanedRef = useRef(false)
  const frameUrl = useRef<string | null>(null)
  const lastFrameAt = useRef(0)
  const accRef = useRef<boolean | null>(null)
  const inFile = useRef<{ id: string; name: string; size: number; parts: ArrayBuffer[]; got: number } | null>(null)
  const pendingOut = useRef<Map<string, File>>(new Map())
  const fileInput = useRef<HTMLInputElement | null>(null)
  const down = useRef<{ x: number; y: number; t: number } | null>(null)
  const imgRef = useRef<HTMLImageElement | null>(null)

  const role: 'owner' | 'helper' | null = s ? (s.owner_id === myId ? 'owner' : 'helper') : null
  const finished = s ? FINISHED.includes(s.status) : false

  const apply = useCallback((x: SupportSession) => {
    sRef.current = x
    setS(x)
    permsRef.current = x.status === 'requested' ? NO_PERMS : clean(permsOf(x))
    setPerms(permsRef.current)
  }, [])

  // Load the session and follow it live.
  useEffect(() => {
    let off = false
    void getSession(sessionId).then((x) => { if (!off && x) apply(x) })
    const un = subscribeSessions(myId, (x) => { if (x.id === sessionId) apply(x) })
    return () => { off = true; un() }
  }, [sessionId, myId, apply])
  useEffect(() => {
    if (!s) return
    void getPerson(s.owner_id === myId ? s.helper_id : s.owner_id).then(setOther).catch(() => undefined)
  }, [s?.owner_id, s?.helper_id, myId]) // eslint-disable-line react-hooks/exhaustive-deps

  const cleanup = useCallback(() => {
    if (cleanedRef.current) return
    cleanedRef.current = true
    linkRef.current?.close()
    linkRef.current = null
    if (canShareScreen()) {
      void RemoteSupport.disarm().catch(() => undefined)
      void RemoteSupport.stopCapture().catch(() => undefined)
    }
    if (frameUrl.current) URL.revokeObjectURL(frameUrl.current)
  }, [])
  useEffect(() => cleanup, [cleanup])

  const stop = useCallback(async (reason: string) => {
    try { await endSession(sessionId, reason) } catch { /* already finished */ }
    cleanup()
  }, [sessionId, cleanup])

  // When the session finishes (by either side, by timeout or by revocation) everything is shut down.
  useEffect(() => {
    if (!finished) return
    cleanup()
    void listEvents(sessionId).then(setEvents).catch(() => undefined)
  }, [finished, sessionId, cleanup])

  // Timer: counts down to the end time and stops the session by itself.
  useEffect(() => {
    if (!s?.expires_at || finished) { setLeft(null); return }
    const end = new Date(s.expires_at).getTime()
    const tick = () => {
      const l = end - Date.now()
      setLeft(l)
      if (l <= 0 && s.status === 'active') void stop('time over')
    }
    tick()
    const t = window.setInterval(tick, 1000)
    return () => window.clearInterval(t)
  }, [s?.expires_at, s?.status, finished, stop])

  // ---- Connection ----
  useEffect(() => {
    if (!s || !role || startedRef.current || finished) return
    if (role === 'owner' && s.status !== 'approved') return
    if (role === 'helper' && s.status !== 'approved' && s.status !== 'active') return
    startedRef.current = true
    void (async () => {
      try {
        if (role === 'owner' && s.allow_view) {
          if (!canShareScreen()) { setNote('Screen sharing works only in the Android app.'); await stop('screen sharing not available'); return }
          try { await RemoteSupport.startCapture(QUALITY.mid) } catch { setNote('Screen sharing was not allowed.'); await stop('screen share declined'); return }
        }
        const ice = await loadIceServers()
        const l = new SupportLink(sessionId, myId, role, ice, {
          onState: (st) => setLink(st),
          onBye: () => { cleanup(); void getSession(sessionId).then((x) => x && apply(x)) },
          onFrame: (buf) => {
            const url = URL.createObjectURL(new Blob([buf], { type: 'image/jpeg' }))
            if (frameUrl.current) URL.revokeObjectURL(frameUrl.current)
            frameUrl.current = url
            lastFrameAt.current = Date.now()
            setFrame(url)
          },
          onCtl: (m) => onCtl(m),
          onFile: (m) => onFile(m),
        })
        linkRef.current = l
        await l.start()
      } catch (e) {
        setNote(e instanceof Error ? e.message : 'Could not connect.')
        if (role === 'owner') await stop('connection failed')
      }
    })()
  }, [s?.status, role]) // eslint-disable-line react-hooks/exhaustive-deps

  // Owner: when connected, start the clock and send what the helper needs to know.
  useEffect(() => {
    if (role !== 'owner' || link !== 'connected' || sRef.current?.status !== 'approved') return
    void (async () => {
      let info: Record<string, unknown> = { android: /Android ([\d.]+)/.exec(navigator.userAgent)?.[1] ?? '' }
      if (canShareScreen()) {
        try { const st: RemoteStatus = await RemoteSupport.status(); info = { android: st.android, sdk: st.sdk, model: st.model }; setAccOn(st.accessibility); accRef.current = st.accessibility } catch { /* ignore */ }
      }
      const nav = navigator as Navigator & { connection?: { effectiveType?: string; downlink?: number } }
      info.network = nav.connection?.effectiveType ?? 'unknown'
      info.app = 'iCell'
      try { await startSession(sessionId, info) } catch (e) { setNote(e instanceof Error ? e.message : 'Could not start.'); await stop('start failed'); return }
      setDevice(info)
      sendPerms()
      linkRef.current?.sendCtl({ t: 'device', info })
    })()
  }, [link, role, s?.status]) // eslint-disable-line react-hooks/exhaustive-deps

  // Owner: frames out; touch/typing armed only while allowed and only until the end time.
  useEffect(() => {
    if (role !== 'owner' || !canShareScreen()) return
    const hs: Array<{ remove: () => Promise<void> }> = []
    let gone = false
    void RemoteSupport.addListener('frame', (f) => {
      if (!permsRef.current.view || pausedRef.current) return
      linkRef.current?.sendFrame(b64ToBuf(f.data))
    }).then((x) => { if (gone) void x.remove(); else hs.push(x) })
    void RemoteSupport.addListener('stopped', () => { void stop('stopped from the notification') }).then((x) => { if (gone) void x.remove(); else hs.push(x) })
    return () => { gone = true; hs.forEach((x) => void x.remove()) }
  }, [role, stop])
  const togglePause = (): void => {
    const v = !pausedRef.current
    pausedRef.current = v
    setPaused(v)
    linkRef.current?.sendCtl({ t: 'paused', v })
    logEvent(sessionId, 'screen_view', v ? 'sharing paused' : 'sharing resumed')
  }
  const sendPerms = useCallback(() => {
    linkRef.current?.sendCtl({ t: 'perms', perms: permsRef.current, control_ready: accRef.current !== false })
    linkRef.current?.sendCtl({ t: 'paused', v: pausedRef.current })
  }, [])
  useEffect(() => {
    if (role !== 'owner' || !s || !canShareScreen()) return
    const open = s.status === 'active' && s.expires_at
    if (open && (perms.control || perms.type)) void RemoteSupport.arm({ control: perms.control, type: perms.type, untilMs: new Date(s.expires_at as string).getTime() }).catch(() => undefined)
    else void RemoteSupport.disarm().catch(() => undefined)
    if (!perms.view) void RemoteSupport.stopCapture().catch(() => undefined)
    sendPerms()
  }, [perms, s?.status, s?.expires_at, role, sendPerms]) // eslint-disable-line react-hooks/exhaustive-deps

  // Both: network quality and connection checks.
  useEffect(() => {
    if (link !== 'connected') return
    const t = window.setInterval(() => { void linkRef.current?.stats().then(setStats) }, 3000)
    void linkRef.current?.stats().then(setStats)
    return () => window.clearInterval(t)
  }, [link])

  // ---- Messages ----
  function onCtl(m: Record<string, unknown>): void {
    const sess = sRef.current
    if (!sess) return
    const mine = sess.owner_id === myId
    if (!mine) {
      if (m.t === 'perms') { permsRef.current = clean(m.perms as Perms); setPerms(permsRef.current); if (m.control_ready === false) setNote('Touch control is not turned on on their phone yet.') }
      else if (m.t === 'device') setDevice(m.info as Record<string, unknown>)
      else if (m.t === 'paused') { setPaused(m.v === true); if (m.v === true) setFrame(null) }
      else if (m.t === 'clip' && permsRef.current.clipboard) setPrompt({ kind: 'clip', text: String(m.v ?? '').slice(0, 2000) })
      return
    }
    const p = permsRef.current
    const num = (v: unknown): number => Math.min(1, Math.max(0, Number(v) || 0))
    if (sess.status !== 'active' || !canShareScreen()) return
    if (m.t === 'tap' && p.control) { void RemoteSupport.tap({ x: num(m.x), y: num(m.y) }); logEvent(sessionId, 'touch', 'tap') }
    else if (m.t === 'swipe' && p.control) { void RemoteSupport.swipe({ x1: num(m.x1), y1: num(m.y1), x2: num(m.x2), y2: num(m.y2), ms: Math.min(1500, Math.max(80, Number(m.ms) || 300)) }); logEvent(sessionId, 'touch', 'swipe') }
    else if (m.t === 'nav' && p.control && (m.a === 'back' || m.a === 'home' || m.a === 'recents')) { void RemoteSupport.nav({ action: m.a }); logEvent(sessionId, m.a) }
    else if (m.t === 'text' && p.type) { const v = String(m.v ?? '').slice(0, 500); void RemoteSupport.text({ value: v }); logEvent(sessionId, 'text', `${v.length} characters`) }
    else if (m.t === 'clip' && p.clipboard) setPrompt({ kind: 'clip', text: String(m.v ?? '').slice(0, 2000) })
    else if (m.t === 'quality' && p.view && (m.q === 'low' || m.q === 'mid' || m.q === 'high')) void RemoteSupport.setCapture(QUALITY[m.q as Q]).catch(() => undefined)
  }

  function onFile(m: string | ArrayBuffer): void {
    const l = linkRef.current
    if (typeof m !== 'string') {
      const f = inFile.current
      if (!f) return
      f.parts.push(m)
      f.got += m.byteLength
      setProgress(`Receiving ${f.name}: ${Math.round((f.got / f.size) * 100)}%`)
      return
    }
    let j: Record<string, unknown>
    try { j = JSON.parse(m) as Record<string, unknown> } catch { return }
    const id = String(j.id ?? '')
    if (j.t === 'offer') {
      const size = Number(j.size) || 0
      if (!permsRef.current.files || size <= 0 || size > MAX_FILE || inFile.current) { void l?.sendFile(JSON.stringify({ t: 'reject', id })); return }
      setPrompt({ kind: 'file', offer: { id, name: String(j.name ?? 'file').replace(/[^\w.\- ]/g, '_').slice(0, 80), size, from: 'them' } })
    } else if (j.t === 'accept') {
      const f = pendingOut.current.get(id)
      if (f) void sendChunks(id, f)
    } else if (j.t === 'reject') {
      pendingOut.current.delete(id)
      setProgress(null)
      setNote('They did not accept the file.')
    } else if (j.t === 'end') {
      const f = inFile.current
      if (f && f.id === id) {
        inFile.current = null
        const url = URL.createObjectURL(new Blob(f.parts))
        setGot((g) => [...g, { id, name: f.name, url }])
        setProgress(null)
        logEvent(sessionId, 'file', `received ${f.name}`)
      }
    }
  }

  async function sendChunks(id: string, f: File): Promise<void> {
    const l = linkRef.current
    if (!l) return
    try {
      for (let o = 0; o < f.size; o += CHUNK) {
        await l.sendFile(await f.slice(o, o + CHUNK).arrayBuffer())
        setProgress(`Sending ${f.name}: ${Math.min(100, Math.round(((o + CHUNK) / f.size) * 100))}%`)
      }
      await l.sendFile(JSON.stringify({ t: 'end', id }))
      logEvent(sessionId, 'file', `sent ${f.name}`)
    } catch { setNote('File sending failed.') }
    pendingOut.current.delete(id)
    setProgress(null)
  }

  function pickFile(f: File | undefined): void {
    if (!f) return
    if (!permsRef.current.files) { setNote('File sharing is not allowed in this session.'); return }
    if (f.size > MAX_FILE) { setNote('Files up to 10 MB can be sent.'); return }
    const id = crypto.randomUUID()
    pendingOut.current.set(id, f)
    setProgress(`Waiting for them to accept ${f.name}…`)
    void linkRef.current?.sendFile(JSON.stringify({ t: 'offer', id, name: f.name, size: f.size })).catch(() => setNote('Not connected.'))
    if (fileInput.current) fileInput.current.value = ''
  }

  function answerPrompt(ok: boolean): void {
    const p = prompt
    setPrompt(null)
    if (!p) return
    if (p.kind === 'clip') {
      if (ok) void navigator.clipboard?.writeText(p.text).then(() => { setNote('Copied.'); logEvent(sessionId, 'clipboard', 'received text') }, () => setNote('Could not copy.'))
    } else {
      const l = linkRef.current
      if (ok) {
        inFile.current = { id: p.offer.id, name: p.offer.name, size: p.offer.size, parts: [], got: 0 }
        void l?.sendFile(JSON.stringify({ t: 'accept', id: p.offer.id }))
      } else void l?.sendFile(JSON.stringify({ t: 'reject', id: p.offer.id }))
    }
  }

  // ---- Helper: touch on the picture ----
  function pos(e: RPointerEvent): { x: number; y: number } | null {
    const r = imgRef.current?.getBoundingClientRect()
    if (!r || r.width === 0) return null
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) }
  }
  function onDown(e: RPointerEvent): void {
    if (!perms.control) return
    const p = pos(e)
    if (p) down.current = { ...p, t: Date.now() }
  }
  function onUp(e: RPointerEvent): void {
    const d = down.current
    down.current = null
    const p = pos(e)
    if (!d || !p || !perms.control) return
    const dist = Math.hypot(p.x - d.x, p.y - d.y)
    const ms = Date.now() - d.t
    if (dist < 0.02) linkRef.current?.sendCtl({ t: 'tap', x: p.x, y: p.y })
    else linkRef.current?.sendCtl({ t: 'swipe', x1: d.x, y1: d.y, x2: p.x, y2: p.y, ms })
  }

  const quality = useMemo(() => {
    if (!stats || stats.rttMs === null) return 'Checking…'
    return stats.rttMs < 150 ? 'Good' : stats.rttMs < 400 ? 'Fair' : 'Poor'
  }, [stats])

  const waitingText = !s ? 'Loading…' : s.status === 'requested' ? (role === 'helper' ? `Waiting for ${personName(other)} to answer…` : 'Waiting for your answer…') : link === 'connected' ? '' : link === 'failed' ? 'Could not connect. Try again.' : 'Connecting…'
  const report = useMemo(() => {
    if (!s) return ''
    const lines = [`iCell support session report`, `With: ${personName(other)}`, `Role: ${role === 'owner' ? 'was helped' : 'helper'}`, `Status: ${s.status}${s.end_reason ? ` (${s.end_reason})` : ''}`, `Asked: ${s.created_at}`, `Started: ${s.started_at ?? '-'}`, `Ended: ${s.ended_at ?? '-'}`, `Allowed: ${Object.entries(permsOf(s)).filter(([, v]) => v).map(([k]) => k).join(', ') || 'nothing'}`, `Device: ${JSON.stringify(s.device_info ?? {})}`, '', 'Log:']
    for (const e of events) lines.push(`${new Date(e.at).toLocaleTimeString()}  ${e.kind}${e.detail ? ` (${e.detail})` : ''}`)
    return lines.join('\n')
  }, [s, other, role, events])

  if (!s || !role) return <div className="sup"><p className="sup__wait">Loading…</p></div>

  if (finished) {
    return (
      <div className="sup">
        <div className="sup__bar"><strong>Session {s.status}</strong><button type="button" className="btn btn--small" onClick={onClose}>Close</button></div>
        <div className="sup__body">
          <p className="card__small">{role === 'owner' ? 'Remote access to your phone is now off.' : 'The session is over.'}</p>
          <pre className="sup__report">{report}</pre>
          <button type="button" className="btn btn--small" onClick={() => { void navigator.clipboard?.writeText(report).then(() => setNote('Report copied.'), () => undefined) }}>Copy report</button>
          {note ? <p className="card__small">{note}</p> : null}
        </div>
      </div>
    )
  }

  const live = link === 'connected' && s.status === 'active'
  return (
    <div className="sup">
      <div className="sup__bar">
        <span className={`sup__dot ${live ? 'sup__dot--on' : ''}`} aria-hidden />
        <strong>{role === 'owner' ? `${personName(other)} is helping you` : `Helping ${personName(other)}`}</strong>
        {left !== null && s.status === 'active' ? <span className="sup__time" aria-label="Time left">{mmss(left)}</span> : null}
        {inCall ? <button type="button" className="btn btn--small" onClick={onMinimize}>Back to call</button> : null}
        {role === 'helper' ? <button type="button" className="btn btn--small" onClick={() => void stop('ended by helper')}>End</button> : null}
      </div>

      {role === 'owner' ? (
        <div className="sup__owner">
          <p className="sup__banner" role="status">Remote access is ON. {personName(other)} can {Object.entries(perms).filter(([, v]) => v).map(([k]) => WHAT[k]).join(', ') || 'do nothing yet'}.</p>
          <button type="button" className="sup__stop" onClick={() => void stop('stopped by owner')}>STOP NOW</button>
          <button type="button" className="btn" onClick={togglePause}>{paused ? 'Resume sharing' : 'Pause sharing (hide my screen for a moment)'}</button>
          <p className="card__small">Before you share: close bank and bKash/Nagad apps, and do not open messages that contain OTP codes. Never read out a PIN, OTP or password.</p>
          <div className="sup__chips">
            {(['control', 'type', 'clipboard', 'files'] as const).filter((k) => perms[k]).map((k) => (
              <button key={k} type="button" className="chip" onClick={() => void revokePermission(sessionId, k).catch(() => undefined)}>Turn off: {WHAT[k]}</button>
            ))}
          </div>
          {(perms.control || perms.type) && accOn === false ? (
            <div className="card">
              <p className="card__small">To let them touch or type, turn on <strong>iCell Remote Control</strong> in Accessibility settings. Until then they can only watch.</p>
              <button type="button" className="btn btn--small" onClick={() => void RemoteSupport.openAccessibilitySettings().catch(() => undefined)}>Open Accessibility settings</button>
              <button type="button" className="btn btn--small" onClick={() => void RemoteSupport.status().then((x) => { setAccOn(x.accessibility); accRef.current = x.accessibility; sendPerms() }).catch(() => undefined)}>I turned it on</button>
            </div>
          ) : null}
          {waitingText ? <p className="card__small">{waitingText}</p> : null}
          <div className="sup__row">
            {!inCall ? <button type="button" className="btn btn--small" onClick={() => other && onCall(other, false)}>Voice call</button> : null}
            {!inCall ? <button type="button" className="btn btn--small" onClick={() => other && onCall(other, true)}>Video call</button> : null}
            {perms.files ? <button type="button" className="btn btn--small" onClick={() => fileInput.current?.click()}>Send a file</button> : null}
            {perms.clipboard ? <button type="button" className="btn btn--small" onClick={() => { void navigator.clipboard?.readText().then((t) => { if (t) { linkRef.current?.sendCtl({ t: 'clip', v: t.slice(0, 2000) }); logEvent(sessionId, 'clipboard', 'sent text') } }, () => setNote('Allow clipboard access to send copied text.')) }}>Send copied text</button> : null}
          </div>
        </div>
      ) : (
        <div className="sup__helper">
          {paused ? <p className="sup__wait">They paused sharing for a moment.</p> : !frame || !perms.view ? <p className="sup__wait">{waitingText || (perms.view ? 'Waiting for the first picture…' : 'View access was not given.')}</p> : (
            <div className="sup__screen" style={{ overflow: zoom > 1 ? 'auto' : 'hidden' }}>
              <img ref={imgRef} src={frame} alt="Their screen" draggable={false} style={{ width: `${zoom * 100}%`, touchAction: perms.control ? 'none' : 'auto' }} onPointerDown={onDown} onPointerUp={onUp} />
            </div>
          )}
          <div className="sup__tools">
            {perms.control ? (
              <div className="sup__row">
                <button type="button" className="btn btn--small" onClick={() => linkRef.current?.sendCtl({ t: 'nav', a: 'back' })}>Back</button>
                <button type="button" className="btn btn--small" onClick={() => linkRef.current?.sendCtl({ t: 'nav', a: 'home' })}>Home</button>
                <button type="button" className="btn btn--small" onClick={() => linkRef.current?.sendCtl({ t: 'nav', a: 'recents' })}>Recent apps</button>
              </div>
            ) : null}
            {perms.type ? (
              <form className="sup__row" onSubmit={(e) => { e.preventDefault(); if (typed) { linkRef.current?.sendCtl({ t: 'text', v: typed }); setTyped('') } }}>
                <input type="text" value={typed} maxLength={500} onChange={(e) => setTyped(e.target.value)} placeholder="Type into the field they selected" aria-label="Text to type" />
                <button type="submit" className="btn btn--small" disabled={!typed}>Type</button>
              </form>
            ) : null}
            <div className="sup__row">
              {(['low', 'mid', 'high'] as const).map((k) => (
                <button key={k} type="button" className={`chip ${q === k ? 'chip--on' : ''}`} onClick={() => { setQ(k); linkRef.current?.sendCtl({ t: 'quality', q: k }) }}>{k === 'low' ? 'Data saver' : k === 'mid' ? 'Normal' : 'Sharp'}</button>
              ))}
              <button type="button" className="chip" onClick={() => setZoom((z) => (z >= 3 ? 1 : z + 1))}>Zoom {zoom}×</button>
              {frame ? <a className="chip" href={frame} download={`screen-${Date.now()}.jpg`} onClick={() => logEvent(sessionId, 'screen_view', 'screenshot saved')}>Save screenshot</a> : null}
            </div>
            <div className="sup__row">
              {!inCall ? <button type="button" className="btn btn--small" onClick={() => other && onCall(other, false)}>Voice call</button> : null}
              {!inCall ? <button type="button" className="btn btn--small" onClick={() => other && onCall(other, true)}>Video call</button> : null}
              {perms.files ? <button type="button" className="btn btn--small" onClick={() => fileInput.current?.click()}>Send a file</button> : null}
              {perms.clipboard ? <button type="button" className="btn btn--small" onClick={() => { void navigator.clipboard?.readText().then((t) => { if (t) { linkRef.current?.sendCtl({ t: 'clip', v: t.slice(0, 2000) }); logEvent(sessionId, 'clipboard', 'sent text') } }, () => setNote('Allow clipboard access to send copied text.')) }}>Send copied text</button> : null}
            </div>
          </div>
        </div>
      )}

      <input ref={fileInput} type="file" hidden onChange={(e) => pickFile(e.target.files?.[0])} />
      {progress ? <p className="card__small sup__pad">{progress}</p> : null}
      {note ? <p className="card__small sup__pad" role="status">{note}</p> : null}
      {got.map((g) => <a key={g.id} className="chip sup__pad" href={g.url} download={g.name}>Save {g.name}</a>)}

      <div className="sup__foot">
        <button type="button" className="chip" onClick={() => setPanel(panel === 'info' ? 'none' : 'info')}>Connection &amp; device</button>
        <button type="button" className="chip" onClick={() => { const n = panel === 'log' ? 'none' : 'log'; setPanel(n); if (n === 'log') void listEvents(sessionId).then(setEvents).catch(() => undefined) }}>Activity log</button>
      </div>
      {panel === 'info' ? (
        <div className="card sup__pad">
          <p className="card__small">Network quality: <strong>{quality}</strong>{stats?.rttMs != null ? ` (${stats.rttMs} ms)` : ''}</p>
          <p className="card__small">Connection: {link}{stats ? `, ${stats.route === 'relay' ? 'through a relay server' : stats.route === 'direct' ? 'direct' : 'route unknown'}` : ''}</p>
          <p className="card__small">Device: {device ? Object.entries(device).map(([k, v]) => `${k}: ${String(v)}`).join(', ') : 'not shared yet'}</p>
        </div>
      ) : null}
      {panel === 'log' ? (
        <ul className="card sup__pad sup__log">{events.length ? events.map((e) => <li key={e.id}>{new Date(e.at).toLocaleTimeString()} {e.kind}{e.detail ? ` (${e.detail})` : ''}</li>) : <li>Nothing yet.</li>}</ul>
      ) : null}

      {prompt ? (
        <div className="sheet" role="dialog" aria-modal="true">
          <div className="sheet__box">
            <p className="sheet__title">{prompt.kind === 'clip' ? `${personName(other)} sent copied text` : `${personName(other)} wants to send ${prompt.offer.name}`}</p>
            <p className="sheet__note">{prompt.kind === 'clip' ? prompt.text.slice(0, 200) : `${Math.round(prompt.offer.size / 1024)} KB`}</p>
            <button type="button" className="sheet__row" onClick={() => answerPrompt(true)}>{prompt.kind === 'clip' ? 'Copy it' : 'Accept'}</button>
            <button type="button" className="sheet__row" onClick={() => answerPrompt(false)}>No thanks</button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
