export type CallStatus = 'ringing' | 'request' | 'accepted' | 'declined' | 'cancelled' | 'missed' | 'ended' | 'failed'

export interface CallSession {
  id: string
  caller_id: string
  callee_id: string
  status: CallStatus
  kind?: 'voice' | 'video'
  created_at: string
  started_at: string | null
  ended_at: string | null
}
