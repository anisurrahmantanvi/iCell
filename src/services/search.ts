import { supabase } from '@/lib/supabase'
import type { Person } from '@/services/contacts'

export interface MessageHit {
  id: string
  otherId: string
  body: string
  created_at: string
  fromMe: boolean
  person: Person | null
}

const PERSON_COLS = 'id, username, display_name, avatar_url, badge'

/** Search the text of my iCell messages (only messages I sent or received can be found). */
export async function searchMessages(myId: string, query: string): Promise<MessageHit[]> {
  const q = query.trim().replace(/[%_\\,()]/g, '')
  if (q.length < 2) return []
  const { data, error } = await supabase
    .from('messages')
    .select('id, sender_id, recipient_id, body, created_at')
    .ilike('body', `%${q}%`)
    .order('created_at', { ascending: false })
    .limit(30)
  if (error) throw new Error(error.message)
  const rows = (data ?? []) as Array<{ id: string; sender_id: string; recipient_id: string; body: string; created_at: string }>
  if (rows.length === 0) return []
  const ids = [...new Set(rows.map((r) => (r.sender_id === myId ? r.recipient_id : r.sender_id)))]
  const ppl = await supabase.from('profiles').select(PERSON_COLS).in('id', ids)
  const byId = new Map(((ppl.data ?? []) as Person[]).map((p) => [p.id, p]))
  return rows.map((r) => {
    const otherId = r.sender_id === myId ? r.recipient_id : r.sender_id
    return { id: r.id, otherId, body: r.body, created_at: r.created_at, fromMe: r.sender_id === myId, person: byId.get(otherId) ?? null }
  })
}
