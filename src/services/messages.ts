import { channelName, supabase } from '@/lib/supabase'
import type { Person } from '@/services/contacts'

export interface Message {
  id: string
  sender_id: string
  recipient_id: string
  body: string
  created_at: string
  read_at: string | null
}

export interface Conversation {
  otherId: string
  person: Person | null
  last: Message
  unread: number
}

const COLS = 'id, sender_id, recipient_id, body, created_at, read_at'
const PERSON_COLS = 'id, username, display_name, avatar_url, badge'

/** One list row per person, newest first. Reads the latest 300 messages and groups them here. */
export async function listConversations(myId: string): Promise<Conversation[]> {
  const { data, error } = await supabase.from('icell_messages').select(COLS).order('created_at', { ascending: false }).limit(300)
  if (error) throw new Error(error.message)
  const rows = (data ?? []) as Message[]
  const byOther = new Map<string, Conversation>()
  for (const m of rows) {
    const otherId = m.sender_id === myId ? m.recipient_id : m.sender_id
    let c = byOther.get(otherId)
    if (!c) {
      c = { otherId, person: null, last: m, unread: 0 }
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

/** The latest 200 messages with one person, oldest first. */
export async function listThread(myId: string, otherId: string): Promise<Message[]> {
  const { data, error } = await supabase
    .from('icell_messages')
    .select(COLS)
    .or(`and(sender_id.eq.${myId},recipient_id.eq.${otherId}),and(sender_id.eq.${otherId},recipient_id.eq.${myId})`)
    .order('created_at', { ascending: false })
    .limit(200)
  if (error) throw new Error(error.message)
  return ((data ?? []) as Message[]).reverse()
}

export async function sendMessage(recipientId: string, body: string): Promise<Message> {
  const { data, error } = await supabase.from('icell_messages').insert({ recipient_id: recipientId, body: body.trim() }).select(COLS).single()
  if (error) throw new Error(error.message)
  return data as Message
}

export async function markThreadRead(myId: string, otherId: string): Promise<void> {
  const { error } = await supabase
    .from('icell_messages')
    .update({ read_at: new Date().toISOString() })
    .eq('sender_id', otherId)
    .eq('recipient_id', myId)
    .is('read_at', null)
  if (error) throw new Error(error.message)
}

/** Live: calls back for every message addressed to me. Returns the unsubscribe function. */
export function subscribeIncomingMessages(myId: string, onMessage: (m: Message) => void): () => void {
  const ch = supabase
    .channel(channelName(`icell-msgs:${myId}`))
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'icell_messages', filter: `recipient_id=eq.${myId}` }, (p) => onMessage(p.new as Message))
    .subscribe()
  return () => {
    void supabase.removeChannel(ch)
  }
}
