import { channelName, supabase } from '@/lib/supabase'
import type { CallSession, CallStatus } from '@/types'

const CALL_COLS = 'id, caller_id, callee_id, status, kind, created_at, started_at, ended_at'

export type SignalKind = 'offer' | 'answer' | 'ice' | 'hangup'
export interface CallSignal {
  id: number
  call_id: string
  sender_id: string
  kind: SignalKind
  payload: Record<string, unknown>
  created_at: string
}

export async function createCall(calleeId: string, kind: 'voice' | 'video' = 'voice'): Promise<CallSession> {
  const { data, error } = await supabase.from('calls').insert({ callee_id: calleeId, kind }).select(CALL_COLS).single()
  if (error) throw new Error(error.message)
  return data as CallSession
}

export async function getCall(id: string): Promise<CallSession | null> {
  const { data, error } = await supabase.from('calls').select(CALL_COLS).eq('id', id).maybeSingle()
  if (error) throw new Error(error.message)
  return (data as CallSession | null) ?? null
}

export async function setCallStatus(id: string, status: CallStatus): Promise<void> {
  const { error } = await supabase.from('calls').update({ status }).eq('id', id)
  if (error) throw new Error(error.message)
}

export async function sendSignal(callId: string, kind: SignalKind, payload: Record<string, unknown>): Promise<void> {
  const { error } = await supabase.from('call_signals').insert({ call_id: callId, kind, payload })
  if (error) throw new Error(error.message)
}

/** Signals stored before this phone subscribed (the offer may arrive before the callee answers). */
export async function fetchSignals(callId: string): Promise<CallSignal[]> {
  const { data, error } = await supabase
    .from('call_signals')
    .select('id, call_id, sender_id, kind, payload, created_at')
    .eq('call_id', callId)
    .order('id', { ascending: true })
    .limit(200)
  if (error) throw new Error(error.message)
  return (data ?? []) as CallSignal[]
}

export function subscribeSignals(callId: string, onSignal: (s: CallSignal) => void): () => void {
  const channel = supabase
    .channel(channelName(`icell-signals:${callId}`))
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'call_signals', filter: `call_id=eq.${callId}` }, (p) => onSignal(p.new as CallSignal))
    .subscribe()
  return () => {
    void supabase.removeChannel(channel)
  }
}

export function subscribeCallStatus(callId: string, onChange: (c: CallSession) => void): () => void {
  const channel = supabase
    .channel(channelName(`icell-status:${callId}`))
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'calls', filter: `id=eq.${callId}` }, (p) => onChange(p.new as CallSession))
    .subscribe()
  return () => {
    void supabase.removeChannel(channel)
  }
}

export function subscribeIncomingCalls(userId: string, onIncoming: (c: CallSession) => void): () => void {
  const channel = supabase
    .channel(channelName(`icell-incoming:${userId}`))
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'calls', filter: `callee_id=eq.${userId}` }, (p) => {
      const call = p.new as CallSession
      if (call.status === 'ringing') onIncoming(call)
    })
    .subscribe()
  return () => {
    void supabase.removeChannel(channel)
  }
}

export interface CallLogEntry {
  id: string
  otherId: string
  outgoing: boolean
  status: CallStatus
  kind: 'voice' | 'video'
  created_at: string
  started_at: string | null
  ended_at: string | null
}

/** My latest 60 calls, newest first (both directions). */
export async function listCallLog(myId: string): Promise<CallLogEntry[]> {
  const { data, error } = await supabase.from('calls').select(CALL_COLS).order('created_at', { ascending: false }).limit(60)
  if (error) throw new Error(error.message)
  return ((data ?? []) as CallSession[]).map((c) => ({
    id: c.id,
    otherId: c.caller_id === myId ? c.callee_id : c.caller_id,
    outgoing: c.caller_id === myId,
    status: c.status,
    kind: c.kind ?? 'voice',
    created_at: c.created_at,
    started_at: c.started_at,
    ended_at: c.ended_at,
  }))
}

/** Strangers who tried to call me (their calls did not ring). One entry per person. */
export async function listCallRequests(myId: string): Promise<Array<{ callerId: string; count: number; lastAt: string }>> {
  const { data, error } = await supabase.from('calls').select('caller_id, created_at').eq('callee_id', myId).eq('status', 'request').order('created_at', { ascending: false }).limit(200)
  if (error) throw new Error(error.message)
  const by = new Map<string, { callerId: string; count: number; lastAt: string }>()
  for (const r of (data ?? []) as Array<{ caller_id: string; created_at: string }>) {
    const e = by.get(r.caller_id)
    if (e) e.count += 1
    else by.set(r.caller_id, { callerId: r.caller_id, count: 1, lastAt: r.created_at })
  }
  return [...by.values()]
}

/** Accepting or deleting a call request closes all pending ones from that person. */
export async function clearCallRequests(callerId: string): Promise<void> {
  const { error } = await supabase.from('calls').update({ status: 'declined' }).eq('caller_id', callerId).eq('status', 'request')
  if (error) throw new Error(error.message)
}

export function subscribeCallRequests(userId: string, onRequest: () => void): () => void {
  const channel = supabase
    .channel(channelName(`icell-callreq:${userId}`))
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'calls', filter: `callee_id=eq.${userId}` }, (p) => {
      if ((p.new as CallSession).status === 'request') onRequest()
    })
    .subscribe()
  return () => {
    void supabase.removeChannel(channel)
  }
}
