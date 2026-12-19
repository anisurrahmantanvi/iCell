/** Iconnecto attachments travel inside the message text as "::att::{json}" plus an optional caption line. */
export type Att =
  | { k: 'image' | 'file' | 'audio' | 'voice'; p: string; n?: string; s?: number; d?: number; o?: 1 }
  | { k: 'loc'; lat: number; lng: number }
  | { k: 'live'; id: string; until: string }
  | { k: 'contact'; u: string; dn?: string }
  | { k: 'event'; t: string; at: string; w?: string }

const PREFIX = '::att::'

export function encodeAtt(a: Att, caption = ''): string {
  return `${PREFIX}${JSON.stringify(a)}${caption.trim() ? `\n${caption.trim()}` : ''}`
}

export function parseAtt(content: string): { att: Att | null; text: string } {
  if (!content.startsWith(PREFIX)) return { att: null, text: content }
  const rest = content.slice(PREFIX.length)
  const nl = rest.indexOf('\n')
  try {
    const att = JSON.parse(nl === -1 ? rest : rest.slice(0, nl)) as Att
    if (!att || typeof att !== 'object' || !('k' in att)) throw new Error('bad')
    return { att, text: nl === -1 ? '' : rest.slice(nl + 1) }
  } catch {
    return { att: null, text: content }
  }
}

/** Short text for chat lists (the list keeps only the first characters, so a cut-off attachment is read loosely). */
export function previewOf(content: string): string {
  if (!content.startsWith(PREFIX)) return content
  const { att, text } = parseAtt(content)
  const k = att?.k ?? /"k":"([a-z]+)"/.exec(content)?.[1]
  const once = att ? 'o' in att && !!att.o : /"o":1/.test(content)
  const label =
    k === 'image' ? (once ? '📷 View once photo' : '📷 Photo') : k === 'file' ? '📄 File' : k === 'audio' ? '🎵 Audio' : k === 'voice' ? '🎤 Voice message'
    : k === 'loc' ? '📍 Location' : k === 'live' ? '📍 Live location' : k === 'contact' ? '👤 Contact' : k === 'event' ? '📅 Event' : '📎 Attachment'
  return text ? `${label} ${text}` : label
}
