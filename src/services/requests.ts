import { supabase } from '@/lib/supabase'
import { addContact, type Person } from '@/services/contacts'

export interface MessageRequest {
  other_id: string
  last_body: string
  last_at: string
  unread: number
  person: Person | null
}

const PERSON_COLS = 'id, username, display_name, avatar_url, badge'

/** People who are not in my contacts, wrote to me, and I have not written back to. */
export async function listRequests(): Promise<MessageRequest[]> {
  const { data, error } = await supabase.rpc('my_message_requests')
  if (error) throw new Error(error.message)
  const rows = ((data ?? []) as Array<{ other_id: string; last_body: string; last_at: string; unread: number | string }>).map((r) => ({
    ...r,
    unread: Number(r.unread) || 0,
    person: null as Person | null,
  }))
  if (rows.length === 0) return []
  const ppl = await supabase.from('profiles').select(PERSON_COLS).in('id', rows.map((r) => r.other_id))
  if (ppl.error) throw new Error(ppl.error.message)
  const byId = new Map(((ppl.data ?? []) as Person[]).map((p) => [p.id, p]))
  for (const r of rows) r.person = byId.get(r.other_id) ?? null
  return rows
}

/** Accepting = adding them to my contacts: their chat then moves into Chats. */
export async function acceptRequest(otherId: string): Promise<void> {
  await addContact(otherId)
}

export async function dismissRequest(otherId: string): Promise<void> {
  const { error } = await supabase.rpc('dismiss_request', { p_other: otherId })
  if (error) throw new Error(error.message)
}
