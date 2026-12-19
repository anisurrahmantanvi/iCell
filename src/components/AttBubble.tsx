import { useEffect, useState } from 'react'
import { ic } from '@/lib/iconnecto'
import { parseAtt, type Att } from '@/lib/att'

const cache = new Map<string, { url: string; at: number }>()
async function signed(path: string): Promise<string> {
  const hit = cache.get(path)
  if (hit && Date.now() - hit.at < 45 * 60_000) return hit.url
  const { data, error } = await ic.storage.from('chat-media').createSignedUrl(path, 3600)
  if (error || !data) throw new Error(error?.message ?? 'Could not open the file.')
  cache.set(path, { url: data.signedUrl, at: Date.now() })
  return data.signedUrl
}

function useUrl(path: string | null) {
  const [url, setUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!path) return
    let off = false
    signed(path).then((u) => !off && setUrl(u), () => !off && setFailed(true))
    return () => {
      off = true
    }
  }, [path])
  return { url, failed }
}

function Media({ att }: { att: Extract<Att, { k: 'image' | 'file' | 'audio' | 'voice' }> }) {
  const once = att.k === 'image' && !!att.o
  const { url, failed } = useUrl(once ? null : att.p)
  const [big, setBig] = useState(false)
  if (once) return <span className="att__note">📷 View once photo — open it in iConnecto</span>
  if (failed) return <span className="att__note">Could not load this {att.k === 'voice' ? 'voice message' : att.k}.</span>
  if (!url) return <span className="att__note">Loading…</span>
  if (att.k === 'image')
    return (
      <>
        <button type="button" className="att__img" onClick={() => setBig(true)}><img src={url} alt={att.n ?? 'Photo'} loading="lazy" /></button>
        {big ? (
          <div className="att__big" role="dialog" aria-label="Photo" onClick={() => setBig(false)}>
            <img src={url} alt={att.n ?? 'Photo'} />
          </div>
        ) : null}
      </>
    )
  if (att.k === 'voice' || att.k === 'audio')
    return (
      <span className="att__audio">
        <span>{att.k === 'voice' ? '🎤 Voice message' : `🎵 ${att.n ?? 'Audio'}`}{att.d ? ` · ${Math.floor(att.d / 60)}:${String(Math.round(att.d % 60)).padStart(2, '0')}` : ''}</span>
        <audio controls preload="none" src={url} />
      </span>
    )
  return <a className="att__file" href={url} target="_blank" rel="noreferrer">📄 {att.n ?? 'File'}</a>
}

/** A chat message body: plain text, or an iConnecto attachment (photo, voice, audio, file, place, contact, event). */
export function MessageBody({ content, iconnecto }: { content: string; iconnecto: boolean }) {
  const { att, text } = parseAtt(content)
  if (!att) return <span>{content}</span>
  let body: React.ReactNode
  if (att.k === 'image' || att.k === 'file' || att.k === 'audio' || att.k === 'voice') body = iconnecto ? <Media att={att} /> : <span className="att__note">Attachment</span>
  else if (att.k === 'loc') body = <a className="att__file" href={`https://www.openstreetmap.org/?mlat=${att.lat}&mlon=${att.lng}#map=16/${att.lat}/${att.lng}`} target="_blank" rel="noreferrer">📍 Location</a>
  else if (att.k === 'contact') body = <span>👤 Contact: {att.dn ?? ''} @{att.u}</span>
  else if (att.k === 'event') body = <span>📅 {att.t}{att.w ? ` · ${att.w}` : ''} · {new Date(att.at).toLocaleString()}</span>
  else body = null
  return (
    <span className="att">
      {body}
      {text ? <span>{text}</span> : null}
    </span>
  )
}
