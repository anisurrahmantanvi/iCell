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

export type AttKind = 'image' | 'once' | 'file' | 'audio' | 'voice' | 'loc' | 'live' | 'contact' | 'event' | 'other'

/** For chat lists: which kind of attachment (for the icon) and the text to show. The list keeps only the first characters, so a cut-off attachment is read loosely. */
export function previewParts(content: string): { kind: AttKind | null; text: string } {
  if (!content.startsWith(PREFIX)) return { kind: null, text: content }
  const parsed = parseAtt(content)
  const att = parsed.att
  // A list keeps only the start of a message, so a cut-off attachment cannot be read fully: show just its label.
  const text = att ? parsed.text : ''
  const k = att?.k ?? /"k":"([a-z]+)"/.exec(content)?.[1]
  const once = att ? 'o' in att && !!att.o : /"o":1/.test(content)
  const map: Record<string, [AttKind, string]> = {
    image: once ? ['once', 'View once photo'] : ['image', 'Photo'],
    file: ['file', 'File'], audio: ['audio', 'Audio'], voice: ['voice', 'Voice message'],
    loc: ['loc', 'Location'], live: ['live', 'Live location'], contact: ['contact', 'Contact'], event: ['event', 'Event'],
  }
  const [kind, label] = map[k ?? ''] ?? ['other', 'Attachment']
  return { kind, text: text ? `${label} · ${text}` : label }
}
