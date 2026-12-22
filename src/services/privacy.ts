import { supabase } from '@/lib/supabase'

export type LastSeenWho = 'everyone' | 'contacts' | 'nobody'
export type CallsWho = 'everyone' | 'contacts' | 'nobody'
export type OnlineWho = 'everyone' | 'same' | 'off'
export interface PrivacySettings {
  last_seen: LastSeenWho
  online: OnlineWho
  calls_from: CallsWho
}

export const DEFAULT_PRIVACY: PrivacySettings = { last_seen: 'everyone', online: 'everyone', calls_from: 'everyone' }

export async function loadPrivacy(userId: string): Promise<PrivacySettings> {
  const { data, error } = await supabase.from('user_settings').select('last_seen, online, calls_from').eq('user_id', userId).maybeSingle()
  if (error) throw new Error(error.message)
  return (data as PrivacySettings | null) ?? DEFAULT_PRIVACY
}

export async function savePrivacy(userId: string, s: PrivacySettings): Promise<void> {
  const up = await supabase.from('user_settings').update({ last_seen: s.last_seen, online: s.online, calls_from: s.calls_from }).eq('user_id', userId).select('user_id')
  if (up.error) throw new Error(up.error.message)
  if ((up.data ?? []).length === 0) {
    const ins = await supabase.from('user_settings').insert({ last_seen: s.last_seen, online: s.online, calls_from: s.calls_from })
    if (ins.error) throw new Error(ins.error.message)
  }
}
