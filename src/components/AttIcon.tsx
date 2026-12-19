import { CalendarDays, FileText, Image as ImageIcon, Eye, MapPin, Mic, Music, Navigation, Paperclip, UserRound } from 'lucide-react'
import { previewParts, type AttKind } from '@/lib/att'

export function AttIcon({ kind, size = 16 }: { kind: AttKind; size?: number }) {
  const p = { size, 'aria-hidden': true as const, className: 'att__ico' }
  switch (kind) {
    case 'image': return <ImageIcon {...p} />
    case 'once': return <Eye {...p} />
    case 'file': return <FileText {...p} />
    case 'audio': return <Music {...p} />
    case 'voice': return <Mic {...p} />
    case 'loc': return <MapPin {...p} />
    case 'live': return <Navigation {...p} />
    case 'contact': return <UserRound {...p} />
    case 'event': return <CalendarDays {...p} />
    default: return <Paperclip {...p} />
  }
}

/** One line for chat lists: a small icon for attachments, then the text. */
export function PreviewLine({ body }: { body: string }) {
  const { kind, text } = previewParts(body)
  return <>{kind ? <AttIcon kind={kind} /> : null}{kind ? ' ' : ''}{text}</>
}
