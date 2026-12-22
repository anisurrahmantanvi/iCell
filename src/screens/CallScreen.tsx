import { getCallPrefs } from '@/lib/callPrefs'
import { useEffect, useRef, useState } from 'react'
import { MessageCircle, Mic, MicOff, MoreHorizontal, PhoneOff, SwitchCamera, User, Video as VideoIcon, VideoOff, Volume2, VolumeX } from 'lucide-react'
import { Face } from '@/components/Face'
import type { CallApi } from '@/hooks/useCall'
import { CallSetup, isNative } from '@/lib/native'
import { personName, type Person } from '@/services/contacts'

function RemoteAudio({ stream }: { stream: MediaStream | null }) {
  const ref = useRef<HTMLAudioElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.srcObject = stream
    if (stream) void el.play().catch(() => undefined) // autoplay can be refused until the person taps
  }, [stream])
  return <audio ref={ref} autoPlay />
}

function VideoEl({ stream, muted, className }: { stream: MediaStream | null; muted?: boolean; className: string }) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.srcObject = stream
    if (stream) void el.play().catch(() => undefined)
  }, [stream])
  return <video ref={ref} className={className} autoPlay playsInline muted={muted} />
}

export function duration(total: number): string {
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

/** Bars for the phone's network type (not a measurement of this call). Hidden when the phone does not say. */
function NetBars() {
  const c = (navigator as Navigator & { connection?: { effectiveType?: string } }).connection?.effectiveType
  const n = c === '4g' ? 4 : c === '3g' ? 3 : c === '2g' ? 2 : c === 'slow-2g' ? 1 : 0
  if (!n) return null
  return <span className="cs__bars" role="img" aria-label={`Network ${c}`}>{[1, 2, 3, 4].map((i) => <i key={i} className={i <= n ? 'on' : ''} style={{ height: 4 + i * 3 }} />)}</span>
}

function statusLabel(api: CallApi): string {
  switch (api.phase) {
    case 'loading': return 'Loading…'
    case 'starting': return api.isVideo ? 'Allow camera and microphone…' : 'Allow microphone access…'
    case 'ringing': return 'Ringing…'
    case 'connecting': return 'Connecting…'
    case 'connected': return duration(api.seconds)
    case 'ended': return api.endReason ?? 'Call ended'
    case 'error': return 'Call problem'
  }
}

export function CallScreen({ api, onClose, onHelp, onMinimize }: { api: CallApi; onClose: () => void; onHelp?: (peer: Person) => Promise<void>; onMinimize?: () => void }) {
  const { phase } = api
  const name = personName(api.peer)
  const live = phase === 'starting' || phase === 'ringing' || phase === 'connecting' || phase === 'connected'
  const [helpMsg, setHelpMsg] = useState<string | null>(null)
  const [helpBusy, setHelpBusy] = useState(false)
  const [more, setMore] = useState(false)
  const [speaker, setSpeaker] = useState(api.isVideo ? getCallPrefs().videoSpeaker : getCallPrefs().voiceSpeaker)

  // Loudspeaker: video calls start on the speaker, voice calls at the ear; the Audio button switches.
  useEffect(() => {
    if (phase !== 'connected' || !isNative()) return
    void CallSetup.setSpeaker({ on: speaker }).catch(() => undefined)
  }, [phase, speaker])

  // If the audio path takes a while, say why instead of leaving the person guessing.
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (phase !== 'connecting') {
      setSlow(false)
      return
    }
    const id = window.setTimeout(() => setSlow(true), 12_000)
    return () => window.clearTimeout(id)
  }, [phase])

  function askHelp() {
    const peer = api.peer
    if (!peer || !onHelp) return
    setMore(false)
    setHelpBusy(true)
    setHelpMsg(null)
    void onHelp(peer)
      .then(() => setHelpMsg(`Asked ${personName(peer)} to share their screen. Waiting for their answer…`), (e) => setHelpMsg(e instanceof Error ? e.message : 'Could not ask.'))
      .finally(() => setHelpBusy(false))
  }

  return (
    <div className="cs" role="region" aria-label={`Call with ${name}`}>
      <header className="cs__top">
        <strong>iCell</strong>
        <span className="cs__badge">{api.isVideo ? 'Video' : 'Voice'}</span>
        <NetBars />
      </header>

      <section className="cs__card">
        {api.isVideo ? <VideoEl stream={api.remoteStream} className="cs__remote" /> : <RemoteAudio stream={api.remoteStream} />}
        {!api.isVideo || !api.remoteStream ? <div className="cs__avatar"><Face person={api.peer} size="large" /></div> : null}
        <div className="cs__who">
          <h1>{name}</h1>
          <p className="cs__status" role="status" aria-live="polite">{phase === 'connected' ? `${duration(api.seconds)} · Connected` : statusLabel(api)}</p>
        </div>
        <div className="cs__notes">
          {helpMsg ? <p role="status" className="notice notice--soft">{helpMsg}</p> : null}
          {phase === 'error' && api.problem ? <p role="alert" className="notice">{api.problem.message}</p> : null}
          {phase === 'connecting' && slow ? (
            <p role="status" className="notice notice--soft">Still connecting… If this never connects, one of you may be on a network that needs a relay (TURN) server.</p>
          ) : null}
        </div>
        {api.isVideo ? (
          api.localStream && !api.cameraOff ? <VideoEl stream={api.localStream} muted className="cs__you cs__you--live" /> : <div className="cs__you"><User size={26} aria-hidden /><span>You</span></div>
        ) : null}
      </section>

      <section className="cs__panel">
        {live ? (
          <>
            <div className="cs__grid">
              <button type="button" className="cs__btn" aria-pressed={api.muted} disabled={phase === 'starting'} onClick={api.toggleMute}>
                <span>{api.muted ? <MicOff size={24} aria-hidden /> : <Mic size={24} aria-hidden />}</span>{api.muted ? 'Unmute' : 'Mute'}
              </button>
              {api.isVideo ? (
                <>
                  <button type="button" className="cs__btn" aria-pressed={api.cameraOff} disabled={phase === 'starting'} onClick={api.toggleCamera}>
                    <span>{api.cameraOff ? <VideoOff size={24} aria-hidden /> : <VideoIcon size={24} aria-hidden />}</span>{api.cameraOff ? 'Camera on' : 'Video'}
                  </button>
                  <button type="button" className="cs__btn" disabled={phase === 'starting'} onClick={api.flipCamera}>
                    <span><SwitchCamera size={24} aria-hidden /></span>Flip
                  </button>
                </>
              ) : null}
              <button type="button" className="cs__btn" aria-pressed={speaker} onClick={() => setSpeaker((v) => !v)}>
                <span>{speaker ? <Volume2 size={24} aria-hidden /> : <VolumeX size={24} aria-hidden />}</span>Audio
              </button>
            </div>
            <div className="cs__row">
              <button type="button" className="cs__small" aria-label="Back to chats. The call keeps going" onClick={onMinimize} disabled={!onMinimize}><MessageCircle size={24} aria-hidden /></button>
              <button type="button" className="cs__end" aria-label={phase === 'ringing' && api.isCaller ? 'Cancel call' : 'End call'} onClick={() => void api.hangUp()}><PhoneOff size={30} aria-hidden /></button>
              <button type="button" className="cs__small" aria-label="More" aria-expanded={more} disabled={helpBusy} onClick={() => setMore((v) => !v)}><MoreHorizontal size={24} aria-hidden /></button>
            </div>
          </>
        ) : (
          <button type="button" className="btn btn--primary" onClick={onClose}>Close</button>
        )}
      </section>

      {more ? (
        <>
          <button type="button" className="menu__scrim" aria-label="Close menu" style={{ zIndex: 60 }} onClick={() => setMore(false)} />
          <div className="cs__more" role="menu">
            {onHelp && phase === 'connected' && api.peer ? <button type="button" role="menuitem" onClick={askHelp}>See their screen (they must allow it)</button> : null}
            {onMinimize ? <button type="button" role="menuitem" onClick={() => { setMore(false); onMinimize() }}>Go to chats (call keeps running)</button> : null}
            <button type="button" role="menuitem" onClick={() => setMore(false)}>Cancel</button>
          </div>
        </>
      ) : null}
    </div>
  )
}
