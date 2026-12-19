import { supabase } from '@/lib/supabase'
import { addContact, type Person } from '@/services/contacts'
import { clearCallRequests, listCallRequests } from '@/services/calls'

export interface MessageRequest {
  other_id: string
  last_body: string
  last_at: string
  unread: number
  /** How many times this person tried to call me (did not ring). */
  calls: number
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
    calls: 0,
    person: null as Person | null,
  }))
  const me = (await supabase.auth.getUser()).data.user?.id
  if (me) {
    for (const c of await listCallRequests(me).catch(() => [])) {
      const row = rows.find((r) => r.other_id === c.callerId)
      if (row) row.calls = c.count
      else rows.push({ other_id: c.callerId, last_body: '', last_at: c.lastAt, unread: 0, calls: c.count, person: null })
    }
  }
  if (rows.length === 0) return []
  const ppl = await supabase.from('profiles').select(PERSON_COLS).in('id', rows.map((r) => r.other_id))
  if (ppl.error) throw new Error(ppl.error.message)
  const byId = new Map(((ppl.data ?? []) as Person[]).map((p) => [p.id, p]))
  for (const r of rows) r.person = byId.get(r.other_id) ?? null
  return rows.sort((x, y) => y.last_at.localeCompare(x.last_at))
}

/** Accepting = adding them to my contacts: their chat then moves into Chats. */
export async function acceptRequest(otherId: string): Promise<void> {
  await addContact(otherId)
  await clearCallRequests(otherId).catch(() => undefined)
}

export async function dismissRequest(otherId: string): Promise<void> {
  const { error } = await supabase.rpc('dismiss_request', { p_other: otherId })
  if (error) throw new Error(error.message)
  await clearCallRequests(otherId).catch(() => undefined)
}
