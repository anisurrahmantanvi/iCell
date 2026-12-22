import { channelName } from '@/lib/supabase'
import { supabase } from '@/lib/supabase'
import { ic } from '@/lib/iconnecto'
import * as icell from '@/services/calls'
import { getPerson, type Person } from '@/services/contacts'
import type { CallSession, CallStatus } from '@/types'

export type CallRoute = 'icell' | 'iconnecto'
type Signal = icell.CallSignal

/** Everything a call needs from a database. iCell calls use iCell's project; iConnecto calls use the linked iConnecto account in iConnecto's project. */
export interface CallBackend {
  route: CallRoute
  getCall: (id: string) => Promise<CallSession | null>
  setStatus: (id: string, status: CallStatus) => Promise<void>
  sendSignal: (callId: string, kind: Signal['kind'], payload: Record<string, unknown>) => Promise<void>
  fetchSignals: (callId: string) => Promise<Signal[]>
  subscribeSignals: (callId: string, on: (s: Signal) => void) => () => void
  subscribeStatus: (callId: string, on: (c: CallSession) => void) => () => void
  subscribeIncoming: (myId: string, on: (c: CallSession) => void) => () => void
  getPeer: (id: string) => Promise<Person | null>
  create: (calleeId: string, video: boolean) => Promise<CallSession>
}

export const icellBackend: CallBackend = {
  route: 'icell',
  getCall: icell.getCall,
  setStatus: icell.setCallStatus,
  sendSignal: icell.sendSignal,
  fetchSignals: icell.fetchSignals,
  subscribeSignals: icell.subscribeSignals,
  subscribeStatus: icell.subscribeCallStatus,
  subscribeIncoming: icell.subscribeIncomingCalls,
  getPeer: (id) => getPerson(id),
  create: (calleeId, video) => icell.createCall(calleeId, video ? 'video' : 'voice'),
}

const IC_COLS = 'id, caller_id, callee_id, call_type, status, created_at, started_at, ended_at'
interface IcRow { id: string; caller_id: string; callee_id: string; call_type: string; status: CallStatus; created_at: string; started_at: string | null; ended_at: string | null }
const fromIc = (r: IcRow): CallSession => ({ id: r.id, caller_id: r.caller_id, callee_id: r.callee_id, status: r.status, kind: r.call_type === 'video' ? 'video' : 'voice', created_at: r.created_at, started_at: r.started_at, ended_at: r.ended_at }) as CallSession

/** iConnecto's own call tables, used with the person's linked iConnecto login. The iConnecto app understands these calls too. */
export const iconnectoBackend: CallBackend = {
  route: 'iconnecto',
  async getCall(id) {
    const { data, error } = await ic.from('call_sessions').select(IC_COLS).eq('id', id).maybeSingle()
    if (error) throw new Error(error.message)
    return data ? fromIc(data as IcRow) : null
  },
  async setStatus(id, status) {
    const { error } = await ic.from('call_sessions').update({ status }).eq('id', id)
    if (error) throw new Error(error.message)
  },
  async sendSignal(callId, kind, payload) {
    const { error } = await ic.from('call_signals').insert({ call_id: callId, kind, payload })
    if (error) throw new Error(error.message)
  },
  async fetchSignals(callId) {
    const { data, error } = await ic.from('call_signals').select('id, call_id, sender_id, kind, payload, created_at').eq('call_id', callId).order('id', { ascending: true }).limit(200)
    if (error) throw new Error(error.message)
    return (data ?? []) as Signal[]
  },
  subscribeSignals(callId, on) {
    const ch = ic.channel(channelName(`ic-signals:${callId}`)).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'call_signals', filter: `call_id=eq.${callId}` }, (p) => on(p.new as Signal)).subscribe()
    return () => { void ic.removeChannel(ch) }
  },
  subscribeStatus(callId, on) {
    const ch = ic.channel(channelName(`ic-status:${callId}`)).on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'call_sessions', filter: `id=eq.${callId}` }, (p) => on(fromIc(p.new as IcRow))).subscribe()
    return () => { void ic.removeChannel(ch) }
  },
  subscribeIncoming(myId, on) {
    const ch = ic.channel(channelName(`ic-incoming:${myId}`)).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'call_sessions', filter: `callee_id=eq.${myId}` }, (p) => {
      const c = fromIc(p.new as IcRow)
      if (c.status === 'ringing') on(c)
    }).subscribe()
    return () => { void ic.removeChannel(ch) }
  },
  async getPeer(id) {
    const { data } = await ic.from('profiles').select('id, username, display_name, avatar_url').eq('id', id).maybeSingle()
    if (!data) return null
    return { ...(data as Omit<Person, 'badge'>), badge: null }
  },
  async create(calleeId, video) {
    const { data, error } = await ic.from('call_sessions').insert({ callee_id: calleeId, call_type: video ? 'video' : 'audio' }).select(IC_COLS).single()
    if (error) throw new Error(error.message)
    return fromIc(data as IcRow)
  },
}

export const backendFor = (r: CallRoute): CallBackend => (r === 'iconnecto' ? iconnectoBackend : icellBackend)
void supabase
