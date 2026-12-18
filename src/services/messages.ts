import { channelName, supabase } from '@/lib/supabase'
import type { Person } from '@/services/contacts'
import { IC_BRIDGE } from '@/lib/flags'

/**
 * Two kinds of chat live side by side:
 *  - 'iconnecto': between two people who both have iConnecto switched on. Same chat as in the iConnecto app (tables chats / messages).
 *  - 'icell':     with an iCell-only person (table messages).
 * The database enforces which one is allowed; the app picks the right one so the person never has to.
 */
export type Route = 'iconnecto' | 'icell'
/** 'needs-link' = this person uses iConnecto but my account is not linked to iConnecto yet. */
export type RouteChoice = Route | 'needs-link'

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
  for (const m of (data ?? []) as IcellRow[]) {
    const otherId = m.sender_id === myId ? m.recipient_id : m.sender_id
    let c = byOther.get(otherId)
    if (!c) {
      c = { key: `icell:${otherId}`, otherId, person: null, route: 'icell', lastBody: m.body, lastAt: m.created_at, lastFromMe: m.sender_id === myId, unread: 0 }
      byOther.set(otherId, c)
    }
    if (m.recipient_id === myId && !m.read_at) c.unread += 1
  }
  const list = [...byOther.values()]
  if (list.length === 0) return []
  const ppl = await supabase.from('profiles').select(PERSON_COLS).in('id', list.map((c) => c.otherId))
  if (ppl.error) throw new Error(ppl.error.message)
  const byId = new Map(((ppl.data ?? []) as Person[]).map((p) => [p.id, p]))
  for (const c of list) c.person = byId.get(c.otherId) ?? null
  return list
}

/** iConnecto chats this person can see. Message requests (strangers) are left in iConnecto until accepted there. */
async function iconnectoConversations(): Promise<Conversation[]> {
  if (!IC_BRIDGE) return []
  const mine = await supabase.rpc('my_chats')
  if (mine.error) return []
  const reqs = await supabase.rpc('my_message_requests')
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

export async function listConversations(myId: string): Promise<Conversation[]> {
  const [a, b] = await Promise.all([icellConversations(myId), iconnectoConversations().catch(() => [] as Conversation[])])
  return [...a, ...b].sort((x, y) => y.lastAt.localeCompare(x.lastAt))
}

/** Which kind of chat to use with this person. */
export async function routeFor(otherId: string, meIcellOnly: boolean): Promise<RouteChoice> {
  if (!IC_BRIDGE) return 'icell'
  const { data } = await supabase.from('profiles').select('icell_only').eq('id', otherId).maybeSingle()
  const otherIcellOnly = (data as { icell_only?: boolean } | null)?.icell_only ?? false
  if (otherIcellOnly) return 'icell'
  return meIcellOnly ? 'needs-link' : 'iconnecto'
}

export interface Thread {
  route: Route
  load: () => Promise<ChatMessage[]>
  send: (body: string) => Promise<ChatMessage>
  markRead: () => Promise<void>
  /** Calls back for each new message from the other person. Returns the unsubscribe function. */
  subscribe: (onMessage: (m: ChatMessage) => void) => Promise<() => void>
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
    const { data, error } = await supabase.rpc('get_or_create_dm', { p_other: otherId })
    if (error) throw new Error(error.message)
    chatId = String(data)
    return chatId
  }
  return {
    route: 'iconnecto',
    async load() {
      const id = await chat()
      const { data, error } = await supabase.from('messages').select('id, sender_id, content, created_at').eq('chat_id', id).order('created_at', { ascending: false }).limit(200)
      if (error) throw new Error(error.message)
      return ((data ?? []) as Array<{ id: string; sender_id: string; content: string; created_at: string }>)
        .map((r) => ({ id: r.id, sender_id: r.sender_id, body: r.content, created_at: r.created_at }))
        .reverse()
    },
    async send(body) {
      const id = await chat()
      const { data, error } = await supabase.from('messages').insert({ chat_id: id, content: body.trim(), via: 'icell' }).select('id, sender_id, content, created_at').single()
      if (error) throw new Error(error.message)
      const r = data as { id: string; sender_id: string; content: string; created_at: string }
      return { id: r.id, sender_id: r.sender_id, body: r.content, created_at: r.created_at }
    },
    async markRead() {
      const { error } = await supabase.rpc('mark_chat_read', { p_chat: await chat() })
      if (error) throw new Error(error.message)
    },
    async subscribe(onMessage) {
      const id = await chat()
      const ch = supabase
        .channel(channelName(`icell-chat:${id}`))
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `chat_id=eq.${id}` }, (p) => {
          const r = p.new as { id: string; sender_id: string; content: string; created_at: string }
          if (r.sender_id === otherId) onMessage({ id: r.id, sender_id: r.sender_id, body: r.content, created_at: r.created_at })
        })
        .subscribe()
      return () => {
        void supabase.removeChannel(ch)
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
export function subscribeAnyMessage(myId: string, onChange: () => void): () => void {
  const offIcell = subscribeIcell(myId, onChange)
  // Bridge only: iConnecto's own messages table lives in another project, so this is off for now.
  if (!IC_BRIDGE) return offIcell
  const ch = supabase
    .channel(channelName(`icell-any:${myId}`))
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, onChange)
    .subscribe()
  return () => {
    offIcell()
    void supabase.removeChannel(ch)
  }
}
