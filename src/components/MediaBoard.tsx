import { useMemo, useState } from 'react'
import { safeSrc } from '@/lib/safeSrc'
import { Image as ImageIcon, Link as LinkIcon } from 'lucide-react'
import { useUrl } from '@/components/AttBubble'
import { parseAtt } from '@/lib/att'
import { URL_RE } from '@/services/linkPreview'
import type { ChatMessage } from '@/services/messages'

type Route = 'icell' | 'iconnecto'

function Thumb({ route, path, onOpen }: { route: Route; path: string; onOpen: (url: string) => void }) {
  const { url, failed } = useUrl(route, path)
  if (failed) return <span className="board__thumb board__thumb--x" />
  if (!url) return <span className="board__thumb" />
  return <button type="button" className="board__thumb" onClick={() => onOpen(url)}><img src={safeSrc(url)} alt="" loading="lazy" /></button>
}

/** Every photo and link of this chat in one place (from the messages loaded in the chat). */
export function MediaBoard({ msgs, route }: { msgs: ChatMessage[]; route: Route }) {
  const [tab, setTab] = useState<'photos' | 'links'>('photos')
  const [big, setBig] = useState<string | null>(null)
  const { photos, links } = useMemo(() => {
    const photos: Array<{ id: string; path: string }> = []
    const links: Array<{ id: string; url: string; at: string }> = []
    for (const m of [...msgs].reverse()) {
      const { att, text } = parseAtt(m.body)
      if (att && att.k === 'image' && !att.o) photos.push({ id: m.id, path: att.p })
      const hit = URL_RE.exec(att ? text : m.body)
      if (hit) links.push({ id: m.id, url: hit[0].replace(/[).,;!?]+$/, ''), at: m.created_at })
    }
    return { photos, links }
  }, [msgs])

  return (
    <div className="card board">
      <div className="board__tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'photos'} className={tab === 'photos' ? 'on' : ''} onClick={() => setTab('photos')}><ImageIcon size={16} aria-hidden /> Photos ({photos.length})</button>
        <button type="button" role="tab" aria-selected={tab === 'links'} className={tab === 'links' ? 'on' : ''} onClick={() => setTab('links')}><LinkIcon size={16} aria-hidden /> Links ({links.length})</button>
      </div>
      {tab === 'photos' ? (
        photos.length === 0 ? <p className="card__small">No photos in this chat yet. View once photos are not saved here.</p> : (
          <div className="board__grid">{photos.map((p) => <Thumb key={p.id} route={route} path={p.path} onOpen={setBig} />)}</div>
        )
      ) : links.length === 0 ? (
        <p className="card__small">No links in this chat yet.</p>
      ) : (
        <ul className="board__links">
          {links.map((l) => (
            <li key={l.id}>
              <a href={l.url} target="_blank" rel="noreferrer noopener">{l.url}</a>
              <span className="muted">{new Date(l.at).toLocaleDateString()}</span>
            </li>
          ))}
        </ul>
      )}
      {big ? (
        <div className="att__big" role="dialog" aria-label="Photo" onClick={() => setBig(null)}>
          <img src={safeSrc(big)} alt="Photo" />
        </div>
      ) : null}
    </div>
  )
}
