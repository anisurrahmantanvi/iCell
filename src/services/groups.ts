import { channelName, supabase } from '@/lib/supabase'
import type { Person } from '@/services/contacts'

export interface GroupRow {
  id: string
  name: string
  member_count: number
  last_body: string | null
  last_sender: string | null
  last_at: string
  unread: number
  avatar_url: string | null
}

export interface GroupMessage {
  id: string
  sender_id: string
  body: string
  created_at: string
}

const PERSON_COLS = 'id, username, display_name, avatar_url, badge'

export async function listGroups(): Promise<GroupRow[]> {
  const { data, error } = await supabase.rpc('my_groups')
  if (error) throw new Error(error.message)
  return ((data ?? []) as Array<GroupRow & { member_count: number | string; unread: number | string }>).map((g) => ({
    ...g,
    member_count: Number(g.member_count) || 0,
    unread: Number(g.unread) || 0,
  }))
}

export async function createGroup(name: string, memberIds: string[]): Promise<string> {
  const { data, error } = await supabase.rpc('create_group', { p_name: name.trim(), p_members: memberIds })
  if (error) throw new Error(error.message)
  return String(data)
}

export interface Member {
  person: Person
  admin: boolean
}

export async function listMembers(groupId: string): Promise<Person[]> {
  return (await listMembersWithRole(groupId)).map((m) => m.person)
}

export async function listMembersWithRole(groupId: string): Promise<Member[]> {
  const m = await supabase.from('group_members').select('user_id, role').eq('group_id', groupId)
  if (m.error) throw new Error(m.error.message)
  const rows = (m.data ?? []) as Array<{ user_id: string; role: string }>
  if (rows.length === 0) return []
  const p = await supabase.from('profiles').select(PERSON_COLS).in('id', rows.map((r) => r.user_id))
  if (p.error) throw new Error(p.error.message)
  const byId = new Map(((p.data ?? []) as Person[]).map((x) => [x.id, x]))
  return rows.flatMap((r) => {
    const person = byId.get(r.user_id)
    return person ? [{ person, admin: r.role === 'admin' }] : []
  })
}

export async function addGroupMembers(groupId: string, memberIds: string[]): Promise<void> {
  const { error } = await supabase.rpc('add_group_members', { p_group: groupId, p_members: memberIds })
  if (error) throw new Error(error.message)
}

export async function leaveGroup(groupId: string, myId: string): Promise<void> {
  const { error } = await supabase.from('group_members').delete().eq('group_id', groupId).eq('user_id', myId)
  if (error) throw new Error(error.message)
}

export async function loadGroupMessages(groupId: string): Promise<GroupMessage[]> {
  const { data, error } = await supabase
    .from('group_messages')
    .select('id, sender_id, body, created_at')
    .eq('group_id', groupId)
    .order('created_at', { ascending: false })
    .limit(200)
  if (error) throw new Error(error.message)
  return ((data ?? []) as GroupMessage[]).reverse()
}

export async function sendGroupMessage(groupId: string, body: string): Promise<GroupMessage> {
  const { data, error } = await supabase.from('group_messages').insert({ group_id: groupId, body: body.trim() }).select('id, sender_id, body, created_at').single()
  if (error) throw new Error(error.message)
  return data as GroupMessage
}

export async function markGroupRead(groupId: string, myId: string): Promise<void> {
  await supabase.from('group_members').update({ last_read_at: new Date().toISOString() }).eq('group_id', groupId).eq('user_id', myId)
}

export function subscribeGroupMessages(groupId: string, onMessage: (m: GroupMessage) => void): () => void {
  const ch = supabase
    .channel(channelName(`icell-group:${groupId}`))
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'group_messages', filter: `group_id=eq.${groupId}` }, (p) => onMessage(p.new as GroupMessage))
    .subscribe()
  return () => {
    void supabase.removeChannel(ch)
  }
}

/** Any new group message, or being added to / leaving a group: refresh the list. */
export function subscribeGroupList(myId: string, onChange: () => void): () => void {
  const ch = supabase
    .channel(channelName(`icell-groups:${myId}`))
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'group_messages' }, onChange)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'group_members', filter: `user_id=eq.${myId}` }, onChange)
    .subscribe()
  return () => {
    void supabase.removeChannel(ch)
  }
}
