import { channelName, supabase } from '@/lib/supabase'
import type { Person } from '@/services/contacts'
import { ic } from '@/lib/iconnecto'

/**
 * Two kinds of chat: 'icell' (iCell people, this app's own database) and 'iconnecto' (people on iConnecto, reached through the linked
 * iConnecto login, so it is the same chat as in the iConnecto app).
 */
export type Route = 'iconnecto' | 'icell'

export interface ChatMessage {
  id: string
  sender_id: string
  body: string
  created_at: string
}

export interface Conversation {
  key: string
  otherId: string
  person: Person | null
  route: Route
  lastBody: string
  lastAt: string
  lastFromMe: boolean
  unread: number
}

const ICELL_COLS = 'id, sender_id, recipient_id, body, created_at, read_at'
const PERSON_COLS = 'id, username, display_name, avatar_url, badge'

interface IcellRow extends ChatMessage {
  recipient_id: string
  read_at: string | null
}
interface MyChatRow {
  chat_id: string
  other_id: string
  other_username: string
  other_display_name: string | null
  other_avatar_url: string | null
  last_message_at: string | null
  last_message_preview: string | null
  unread_count: number | string
}

async function icellConversations(myId: string): Promise<Conversation[]> {
  const { data, error } = await supabase.from('messages').select(ICELL_COLS).order('created_at', { ascending: false }).limit(300)
  if (error) throw new Error(error.message)
  const byOther = new Map<string, Conversation>()
  const iSent = new Set<string>()
  for (const m of (data ?? []) as IcellRow[]) {
    const otherId = m.sender_id === myId ? m.recipient_id : m.sender_id
    if (m.sender_id === myId) iSent.add(otherId)
    let c = byOther.get(otherId)
    if (!c) {
      c = { key: `icell:${otherId}`, otherId, person: null, route: 'icell', lastBody: m.body, lastAt: m.created_at, lastFromMe: m.sender_id === myId, unread: 0 }
      byOther.set(otherId, c)
    }
    if (m.recipient_id === myId && !m.read_at) c.unread += 1
  }
  // A chat belongs in Chats when the person is in my contacts or I have written to them. Others are "message requests".
  const cts = await supabase.from('contacts').select('contact_id')
  const mine = new Set(((cts.data ?? []) as Array<{ contact_id: string }>).map((c) => c.contact_id))
  const list = [...byOther.values()].filter((c) => iSent.has(c.otherId) || mine.has(c.otherId))
  if (list.length === 0) return []
  const ppl = await supabase.from('profiles').select(PERSON_COLS).in('id', list.map((c) => c.otherId))
  if (ppl.error) throw new Error(ppl.error.message)
  const byId = new Map(((ppl.data ?? []) as Person[]).map((p) => [p.id, p]))
  for (const c of list) c.person = byId.get(c.otherId) ?? null
  return list
}

/** iConnecto chats this person can see. Message requests (strangers) are left in iConnecto until accepted there. */
async function iconnectoConversations(): Promise<Conversation[]> {
  const [mine, reqs] = await Promise.all([ic.rpc('my_chats'), ic.rpc('my_message_requests')])
  if (mine.error) return []
  const requestIds = new Set(Array.isArray(reqs.data) ? (reqs.data as unknown[]).map(String) : [])
  return ((mine.data ?? []) as MyChatRow[])
    .filter((r) => r.last_message_at && !requestIds.has(r.chat_id))
    .map((r) => ({
      key: `chat:${r.chat_id}`,
      otherId: r.other_id,
      person: { id: r.other_id, username: r.other_username, display_name: r.other_display_name, avatar_url: r.other_avatar_url, badge: null },
      route: 'iconnecto' as const,
      lastBody: r.last_message_preview ?? '',
      lastAt: r.last_message_at as string,
      lastFromMe: false,
      unread: Number(r.unread_count) || 0,
    }))
}

/** kind 'all' = iCell chats plus iConnecto chats (when linked); 'iconnecto' = only the iConnecto chats. */
export async function listConversations(myId: string, kind: 'all' | 'iconnecto', linked: boolean): Promise<Conversation[]> {
  const [a, b] = await Promise.all([
    kind === 'all' ? icellConversations(myId) : Promise.resolve([] as Conversation[]),
    linked ? iconnectoConversations().catch(() => [] as Conversation[]) : Promise.resolve([] as Conversation[]),
  ])
  return [...a, ...b].sort((x, y) => y.lastAt.localeCompare(x.lastAt))
}

export interface Thread {
  route: Route
  load: () => Promise<ChatMessage[]>
  send: (body: string) => Promise<ChatMessage>
  /** Uploads a photo to this chat's private storage and returns its path (to be put in an attachment message). */
  upload: (blob: Blob, name: string, once: boolean) => Promise<string>
  markRead: () => Promise<void>
  /** Calls back for each new message from the other person. Returns the unsubscribe function. */
  subscribe: (onMessage: (m: ChatMessage) => void) => Promise<() => void>
}


function extOf(name: string, type: string): string {
  const m = /\.([a-z0-9]{1,8})$/i.exec(name)
  if (m) return m[1].toLowerCase()
  return type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : 'jpg'
}

export function icellThread(myId: string, otherId: string): Thread {
  return {
    route: 'icell',
    async load() {
      const { data, error } = await supabase
        .from('messages')
        .select(ICELL_COLS)
        .or(`and(sender_id.eq.${myId},recipient_id.eq.${otherId}),and(sender_id.eq.${otherId},recipient_id.eq.${myId})`)
        .order('created_at', { ascending: false })
        .limit(200)
      if (error) throw new Error(error.message)
      return ((data ?? []) as ChatMessage[]).reverse()
    },
    async send(body) {
      const { data, error } = await supabase.from('messages').insert({ recipient_id: otherId, body: body.trim() }).select(ICELL_COLS).single()
      if (error) throw new Error(error.message)
      return data as ChatMessage
    },
    async upload(blob, name, once) {
      const path = `${myId}/${otherId}/${once ? 'once-' : ''}${crypto.randomUUID()}.${extOf(name, blob.type)}`
      const { error } = await supabase.storage.from('chat-media').upload(path, blob, { contentType: (blob.type || 'application/octet-stream').split(';')[0], upsert: false })
      if (error) throw new Error(error.message)
      return path
    },
    async markRead() {
      const { error } = await supabase
        .from('messages')
        .update({ read_at: new Date().toISOString() })
        .eq('sender_id', otherId)
        .eq('recipient_id', myId)
        .is('read_at', null)
      if (error) throw new Error(error.message)
    },
    async subscribe(onMessage) {
      return subscribeIcell(myId, (m) => {
        if (m.sender_id === otherId) onMessage(m)
      })
    },
  }
}

export function iconnectoThread(otherId: string): Thread {
  let chatId: string | null = null
  const chat = async (): Promise<string> => {
    if (chatId) return chatId
    const { data, error } = await ic.rpc('get_or_create_dm', { p_other: otherId })
    if (error) throw new Error(error.message)
    chatId = String(data)
    return chatId
  }
  return {
    route: 'iconnecto',
    async load() {
      const id = await chat()
      const { data, error } = await ic.from('messages').select('id, sender_id, content, created_at').eq('chat_id', id).order('created_at', { ascending: false }).limit(200)
      if (error) throw new Error(error.message)
      return ((data ?? []) as Array<{ id: string; sender_id: string; content: string; created_at: string }>)
        .map((r) => ({ id: r.id, sender_id: r.sender_id, body: r.content, created_at: r.created_at }))
        .reverse()
    },
    async send(body) {
      const id = await chat()
      const { data, error } = await ic.from('messages').insert({ chat_id: id, content: body.trim(), via: 'icell' }).select('id, sender_id, content, created_at').single()
      if (error) throw new Error(error.message)
      const r = data as { id: string; sender_id: string; content: string; created_at: string }
      return { id: r.id, sender_id: r.sender_id, body: r.content, created_at: r.created_at }
    },
    async upload(blob, name, once) {
      const me = (await ic.auth.getUser()).data.user?.id
      if (!me) throw new Error('Link iConnecto first.')
      const path = `${await chat()}/${me}/${once ? 'once-' : ''}${crypto.randomUUID()}.${extOf(name, blob.type)}`
      const { error } = await ic.storage.from('chat-media').upload(path, blob, { contentType: (blob.type || 'application/octet-stream').split(';')[0], upsert: false })
      if (error) throw new Error(error.message)
      return path
    },
    async markRead() {
      const { error } = await ic.rpc('mark_chat_read', { p_chat: await chat() })
      if (error) throw new Error(error.message)
    },
    async subscribe(onMessage) {
      const id = await chat()
      const ch = ic
        .channel(channelName(`icell-chat:${id}`))
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `chat_id=eq.${id}` }, (p) => {
          const r = p.new as { id: string; sender_id: string; content: string; created_at: string }
          if (r.sender_id === otherId) onMessage({ id: r.id, sender_id: r.sender_id, body: r.content, created_at: r.created_at })
        })
        .subscribe()
      return () => {
        void ic.removeChannel(ch)
      }
    },
  }
}

function subscribeIcell(myId: string, onMessage: (m: ChatMessage) => void): () => void {
  const ch = supabase
    .channel(channelName(`icell-msgs:${myId}`))
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `recipient_id=eq.${myId}` }, (p) => onMessage(p.new as ChatMessage))
    .subscribe()
  return () => {
    void supabase.removeChannel(ch)
  }
}

/** Any new message for me, either kind: used to refresh the chat list and the unread badge. */
export function subscribeAnyMessage(myId: string, linked: boolean, onChange: () => void): () => void {
  const offIcell = subscribeIcell(myId, onChange)
  if (!linked) return offIcell
  const ch = ic
    .channel(channelName(`icell-any:${myId}`))
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, onChange)
    .subscribe()
  return () => {
    offIcell()
    void ic.removeChannel(ch)
  }
}
