import { channelName, supabase } from '@/lib/supabase'

export type SupportStatus = 'requested' | 'approved' | 'active' | 'ended' | 'declined' | 'cancelled' | 'revoked' | 'expired'
export interface Perms { view: boolean; control: boolean; type: boolean; clipboard: boolean; files: boolean }
export interface SupportSession {
  id: string
  helper_id: string
  owner_id: string
  status: SupportStatus
  ask_view: boolean; ask_control: boolean; ask_type: boolean; ask_clipboard: boolean; ask_files: boolean
  allow_view: boolean; allow_control: boolean; allow_type: boolean; allow_clipboard: boolean; allow_files: boolean
  minutes: number
  created_at: string
  approved_at: string | null
  started_at: string | null
  expires_at: string | null
  ended_at: string | null
  ended_by: string | null
  end_reason: string | null
  device_info: Record<string, unknown> | null
}
export interface SupportEvent { id: number; session_id: string; actor_id: string | null; kind: string; detail: string | null; at: string }
export interface SupportSignal { id: number; session_id: string; sender_id: string; kind: 'offer' | 'answer' | 'ice' | 'bye'; payload: Record<string, unknown> }

const COLS = 'id, helper_id, owner_id, status, ask_view, ask_control, ask_type, ask_clipboard, ask_files, allow_view, allow_control, allow_type, allow_clipboard, allow_files, minutes, created_at, approved_at, started_at, expires_at, ended_at, ended_by, end_reason, device_info'

export const permsOf = (s: SupportSession): Perms => ({ view: s.allow_view, control: s.allow_control, type: s.allow_type, clipboard: s.allow_clipboard, files: s.allow_files })
export const isOpen = (s: SupportSession): boolean => (s.status === 'approved' || s.status === 'active') && (!s.expires_at || new Date(s.expires_at).getTime() > Date.now())

function fail(error: { message: string } | null): void {
  if (!error) return
  const m = error.message
  if (m.includes('not added you as a contact')) throw new Error('This person has not added you as a contact, so you cannot ask for a session.')
  if (m.includes('already open')) throw new Error('A session with this person is already open.')
  if (m.includes('too many requests')) throw new Error('Too many requests. Try again in a while.')
  if (m.includes('not allowed')) throw new Error('You cannot do that.')
  if (m.includes('expired')) throw new Error('This request has expired.')
  throw new Error(m)
}

export async function requestSession(ownerId: string, ask: Partial<Perms> & { minutes: number }): Promise<string> {
  const { data, error } = await supabase.rpc('support_request', { p_owner: ownerId, p_view: ask.view ?? true, p_control: !!ask.control, p_type: !!ask.type, p_clipboard: !!ask.clipboard, p_files: !!ask.files, p_minutes: ask.minutes })
  fail(error)
  return data as string
}
export async function respondSession(id: string, accept: boolean, grant: Perms, minutes: number): Promise<void> {
  const { error } = await supabase.rpc('support_respond', { p_id: id, p_accept: accept, p_view: grant.view, p_control: grant.control, p_type: grant.type, p_clipboard: grant.clipboard, p_files: grant.files, p_minutes: minutes })
  fail(error)
}
export async function startSession(id: string, device: Record<string, unknown>): Promise<string> {
  const { data, error } = await supabase.rpc('support_start', { p_id: id, p_device: device })
  fail(error)
  return data as string
}
export async function endSession(id: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc('support_end', { p_id: id, p_reason: reason })
  fail(error)
}
export async function revokePermission(id: string, what: 'view' | 'control' | 'type' | 'clipboard' | 'files'): Promise<void> {
  const { error } = await supabase.rpc('support_revoke', { p_id: id, p_what: what })
  fail(error)
}
export function logEvent(id: string, kind: string, detail = ''): void {
  void supabase.rpc('support_log', { p_id: id, p_kind: kind, p_detail: detail }).then(() => undefined, () => undefined)
}

export async function getSession(id: string): Promise<SupportSession | null> {
  const { data } = await supabase.from('support_sessions').select(COLS).eq('id', id).maybeSingle()
  return (data as SupportSession | null) ?? null
}
export async function listSessions(): Promise<SupportSession[]> {
  const { data, error } = await supabase.from('support_sessions').select(COLS).order('created_at', { ascending: false }).limit(30)
  if (error) throw new Error(error.message)
  return (data ?? []) as SupportSession[]
}
export async function listEvents(id: string): Promise<SupportEvent[]> {
  const { data, error } = await supabase.from('support_events').select('id, session_id, actor_id, kind, detail, at').eq('session_id', id).order('id', { ascending: true }).limit(500)
  if (error) throw new Error(error.message)
  return (data ?? []) as SupportEvent[]
}

/** Any change to a session I am part of (a request for me, an answer to my request, an end). */
export function subscribeSessions(myId: string, on: (s: SupportSession) => void): () => void {
  const ch = supabase.channel(channelName(`icell-support:${myId}`))
  for (const col of ['owner_id', 'helper_id']) {
    for (const event of ['INSERT', 'UPDATE'] as const) {
      ch.on('postgres_changes', { event, schema: 'public', table: 'support_sessions', filter: `${col}=eq.${myId}` }, (p) => on(p.new as SupportSession))
    }
  }
  ch.subscribe()
  return () => { void supabase.removeChannel(ch) }
}

export async function sendSupportSignal(sessionId: string, kind: SupportSignal['kind'], payload: Record<string, unknown>): Promise<void> {
  const { error } = await supabase.from('support_signals').insert({ session_id: sessionId, kind, payload })
  if (error) throw new Error(error.message)
}
export async function fetchSupportSignals(sessionId: string): Promise<SupportSignal[]> {
  const { data } = await supabase.from('support_signals').select('id, session_id, sender_id, kind, payload').eq('session_id', sessionId).order('id', { ascending: true }).limit(300)
  return (data ?? []) as SupportSignal[]
}
export function subscribeSupportSignals(sessionId: string, on: (s: SupportSignal) => void): () => void {
  const ch = supabase.channel(channelName(`icell-supsig:${sessionId}`))
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'support_signals', filter: `session_id=eq.${sessionId}` }, (p) => on(p.new as SupportSignal))
    .subscribe()
  return () => { void supabase.removeChannel(ch) }
}
