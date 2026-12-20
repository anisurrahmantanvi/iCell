import { useCallback, useEffect, useState } from 'react'
import { safeSrc } from '@/lib/safeSrc'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ic } from '@/lib/iconnecto'
import { supabase } from '@/lib/supabase'
import { parseAtt, type Att } from '@/lib/att'
import { AttIcon } from '@/components/AttIcon'
import { getLinkPreview, URL_RE, type LinkPreview } from '@/services/linkPreview'
import { getLive, isLiveRunning, stopLive, type LiveRow } from '@/services/live'

type Route = 'icell' | 'iconnecto'
const clientOf = (route: Route): SupabaseClient => (route === 'iconnecto' ? ic : supabase)

const cache = new Map<string, { url: string; at: number }>()
async function signed(route: Route, path: string): Promise<string> {
  const key = route + path
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < 45 * 60_000) return hit.url
  const { data, error } = await clientOf(route).storage.from('chat-media').createSignedUrl(path, 3600)
  if (error || !data) throw new Error(error?.message ?? 'Could not open the file.')
  cache.set(key, { url: data.signedUrl, at: Date.now() })
  return data.signedUrl
}

export function useUrl(route: Route, path: string | null) {
  const [url, setUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!path) return
    let off = false
    signed(route, path).then((u) => !off && setUrl(u), () => !off && setFailed(true))
    return () => {
      off = true
    }
  }, [route, path])
  return { url, failed }
}

/** A photo that can be opened exactly once by the receiver. The sender only sees whether it was opened. */
function ViewOnce({ route, messageId, mine }: { route: Route; messageId: string; mine: boolean }) {
  const [state, setState] = useState<'new' | 'opened' | 'sent' | null | 'loading'>('loading')
  const [url, setUrl] = useState<string | null>(null)
  const [left, setLeft] = useState(0)
  const [err, setErr] = useState<string | null>(null)

  const refresh = useCallback(() => {
    void clientOf(route).rpc('view_once_state', { p_message: messageId }).then(({ data, error }) => setState(error ? null : ((data as 'new' | 'opened' | 'sent' | null) ?? null)))
  }, [route, messageId])
  useEffect(refresh, [refresh])

  useEffect(() => {
    // Android: no screenshots or screen recording while the photo is open.
    const w = window as unknown as { IcellSecure?: { set: (on: boolean) => void } }
    w.IcellSecure?.set(!!url)
    return () => w.IcellSecure?.set(false)
  }, [url])

  useEffect(() => {
    if (!url) return
    setLeft(40)
    const t = window.setInterval(() => setLeft((n) => n - 1), 1000)
    return () => window.clearInterval(t)
  }, [url])
  useEffect(() => {
    if (url && left <= 0) {
      setUrl(null)
      refresh()
    }
  }, [left, url, refresh])

  async function open() {
    setErr(null)
    const { data, error } = await clientOf(route).functions.invoke('view-once', { body: { message_id: messageId } })
    if (!error && data?.url) {
      setUrl(data.url as string)
      return
    }
    let code = 'failed'
    try {
      const b = await (error as { context?: Response } | null)?.context?.json()
      if (b?.error) code = String(b.error)
    } catch {
      /* generic */
    }
    if (code === 'opened') {
      setState('opened')
      return
    }
    setErr('Could not open this photo.')
  }

  const label = (
    <>
      <AttIcon kind="once" size={18} />{' '}
      {state === 'loading' ? 'View once photo'
        : state === 'opened' ? (mine ? 'Opened' : 'Opened · gone')
        : mine ? 'View once photo · not opened yet'
        : 'View once photo · tap to open'}
    </>
  )
  return (
    <>
      {mine || state === 'opened' || state === null ? (
        <span className="att__note">{label}</span>
      ) : (
        <button type="button" className="att__once" onClick={() => void open()}>{label}</button>
      )}
      {err ? <span className="att__note">{err}</span> : null}
      {url ? (
        <div className="att__big" role="dialog" aria-label="View once photo" onContextMenu={(e) => e.preventDefault()}>
          <img src={safeSrc(url)} alt="View once photo" draggable={false} />
          <span className="att__count">Closes in {Math.max(left, 0)} s · opens only once</span>
          <button type="button" className="btn att__close" onClick={() => { setUrl(null); refresh() }}>Close</button>
        </div>
      ) : null}
    </>
  )
}

function Media({ route, att, messageId, mine }: { route: Route; att: Extract<Att, { k: 'image' | 'file' | 'audio' | 'voice' }>; messageId: string; mine: boolean }) {
  const once = att.k === 'image' && !!att.o
  const { url, failed } = useUrl(route, once ? null : att.p)
  const [big, setBig] = useState(false)
  if (once) return <ViewOnce route={route} messageId={messageId} mine={mine} />
  if (failed) return <span className="att__note">Could not load this {att.k === 'voice' ? 'voice message' : att.k}.</span>
  if (!url) return <span className="att__note">Loading…</span>
  if (att.k === 'image')
    return (
      <>
        <button type="button" className="att__img" onClick={() => setBig(true)}><img src={safeSrc(url)} alt={att.n ?? 'Photo'} loading="lazy" /></button>
        {big ? (
          <div className="att__big" role="dialog" aria-label="Photo" onClick={() => setBig(false)}>
            <img src={safeSrc(url)} alt={att.n ?? 'Photo'} />
          </div>
        ) : null}
      </>
    )
  if (att.k === 'voice' || att.k === 'audio')
    return (
      <span className="att__audio">
        <span><AttIcon kind={att.k === 'voice' ? 'voice' : 'audio'} /> {att.k === 'voice' ? 'Voice message' : (att.n ?? 'Audio')}{att.d ? ` · ${Math.floor(att.d / 60)}:${String(Math.round(att.d % 60)).padStart(2, '0')}` : ''}</span>
        <audio controls preload="none" src={url} />
      </span>
    )
  return <a className="att__file" href={url} target="_blank" rel="noreferrer"><AttIcon kind="file" /> {att.n ?? 'File'}</a>
}

function mapUrl(lat: number, lng: number): string {
  const d = 0.004
  return `https://www.openstreetmap.org/export/embed.html?bbox=${lng - d},${lat - d * 0.7},${lng + d},${lat + d * 0.7}&layer=mapnik&marker=${lat},${lng}`
}

function ago(iso: string): string {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000))
  return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`
}

/** A live location with a timer: the map follows the sender until the time is up or they stop. */
function Live({ id, until, mine }: { id: string; until: string; mine: boolean }) {
  const [row, setRow] = useState<LiveRow | null | undefined>(undefined)
  const [, tick] = useState(0)
  useEffect(() => {
    let off = false
    const load = () => void getLive(id).then((r) => !off && setRow(r))
    load()
    const t = window.setInterval(() => { load(); tick((n) => n + 1) }, 10_000)
    return () => {
      off = true
      window.clearInterval(t)
    }
  }, [id])
  const ended = row === null || (row && (row.stopped_at !== null || new Date(row.expires_at).getTime() < Date.now())) || new Date(until).getTime() < Date.now()
  if (row === undefined) return <span className="att__note"><AttIcon kind="live" /> Live location…</span>
  if (ended || !row)
    return <span className="att__note"><AttIcon kind="live" /> Live location ended</span>
  return (
    <span className="att__live">
      <iframe title="Live location" src={mapUrl(row.lat, row.lng)} loading="lazy" />
      <span className="att__note"><AttIcon kind="live" /> Live until {new Date(until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · updated {ago(row.updated_at)}</span>
      {mine ? (
        <>
          {!isLiveRunning(id) ? <span className="att__note">Updates only while iCell is open on this phone.</span> : null}
          <button type="button" className="btn btn--small" onClick={() => { stopLive(id); setRow(null) }}>Stop sharing</button>
        </>
      ) : (
        <a className="att__file" href={`https://www.openstreetmap.org/?mlat=${row.lat}&mlon=${row.lng}#map=17/${row.lat}/${row.lng}`} target="_blank" rel="noreferrer">Open in map</a>
      )}
    </span>
  )
}

function LinkCard({ url }: { url: string }) {
  const [p, setP] = useState<LinkPreview | null | undefined>(undefined)
  useEffect(() => {
    let off = false
    void getLinkPreview(url).then((r) => !off && setP(r))
    return () => {
      off = true
    }
  }, [url])
  if (!p) return null
  return (
    <a className="lcard" href={p.url} target="_blank" rel="noreferrer noopener">
      {p.image ? <img src={safeSrc(p.image)} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.display = 'none' }} /> : null}
      <span className="lcard__body">
        <strong>{p.title}</strong>
        {p.description ? <span className="lcard__desc">{p.description}</span> : null}
        <span className="lcard__site">{p.site}</span>
      </span>
    </a>
  )
}

/** Plain text where links are tappable and the first one gets a preview card. */
function TextWithLinks({ text }: { text: string }) {
  const m = URL_RE.exec(text)
  if (!m) return <span>{text}</span>
  const url = m[0].replace(/[).,;!?]+$/, '')
  const parts = text.split(url)
  return (
    <span className="att">
      <span>
        {parts[0]}
        <a className="att__file" href={url} target="_blank" rel="noreferrer noopener">{url}</a>
        {parts.slice(1).join(url)}
      </span>
      <LinkCard url={url} />
    </span>
  )
}

/** A chat message body: plain text, or an attachment (photo, view-once, voice, audio, file, location, live location, contact, event). */
export function MessageBody({ content, route, messageId, mine }: { content: string; route: Route; messageId: string; mine: boolean }) {
  const { att, text } = parseAtt(content)
  if (!att) return <TextWithLinks text={content} />
  let body: React.ReactNode
  if (att.k === 'image' || att.k === 'file' || att.k === 'audio' || att.k === 'voice') body = <Media route={route} att={att} messageId={messageId} mine={mine} />
  else if (att.k === 'live') body = route === 'icell' ? <Live id={att.id} until={att.until} mine={mine} /> : <span className="att__note"><AttIcon kind="live" /> Live location</span>
  else if (att.k === 'loc')
    body = (
      <span className="att__live">
        <iframe title="Location" src={mapUrl(att.lat, att.lng)} loading="lazy" />
        <a className="att__file" href={`https://www.openstreetmap.org/?mlat=${att.lat}&mlon=${att.lng}#map=17/${att.lat}/${att.lng}`} target="_blank" rel="noreferrer"><AttIcon kind="loc" /> Open location</a>
      </span>
    )
  else if (att.k === 'contact') body = <span><AttIcon kind="contact" /> Contact: {att.dn ?? ''} @{att.u}</span>
  else if (att.k === 'event') body = <span><AttIcon kind="event" /> {att.t}{att.w ? ` · ${att.w}` : ''} · {new Date(att.at).toLocaleString()}</span>
  else body = null
  const isPhoto = att.k === 'image'
  return (
    <span className={isPhoto ? 'att att--photo' : 'att'}>
      {body}
      {text ? <span className={isPhoto ? 'att__cap' : undefined}>{text}</span> : null}
    </span>
  )
}
