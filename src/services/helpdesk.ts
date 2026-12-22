import { supabase } from '@/lib/supabase'
import { getPerson, type Person } from '@/services/contacts'

/** "Contact us": makes iCell Support a contact, sends the one-time automatic welcome, and returns the support account. */
export async function contactSupport(): Promise<Person> {
  const r = await supabase.rpc('contact_support')
  if (r.error) throw new Error(r.error.message)
  const p = await getPerson(String(r.data))
  if (!p) throw new Error('Support is not available right now.')
  return p
}

export async function isSupportAgent(): Promise<boolean> {
  const r = await supabase.rpc('support_is_agent')
  return !r.error && r.data === true
}

export interface InboxRow { user_id: string; username: string; display_name: string | null; last_body: string; last_at: string; unread: number }
export interface DeskMessage { id: string; from_support: boolean; body: string; created_at: string }

export async function supportInbox(): Promise<InboxRow[]> {
  const r = await supabase.rpc('support_inbox')
  if (r.error) throw new Error(r.error.message)
  return ((r.data ?? []) as InboxRow[]).map((x) => ({ ...x, unread: Number(x.unread) }))
}

export async function supportThread(userId: string): Promise<DeskMessage[]> {
  const r = await supabase.rpc('support_thread', { p_user: userId })
  if (r.error) throw new Error(r.error.message)
  return (r.data ?? []) as DeskMessage[]
}

export async function supportReply(userId: string, body: string): Promise<void> {
  const r = await supabase.rpc('support_reply', { p_user: userId, p_body: body })
  if (r.error) throw new Error(r.error.message)
}
