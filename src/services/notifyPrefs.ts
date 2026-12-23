import { supabase } from '@/lib/supabase'

export interface NotifyPrefs {
  notify_messages: boolean
  notify_missed: boolean
}

export const DEFAULT_NOTIFY: NotifyPrefs = { notify_messages: true, notify_missed: true }

export async function loadNotifyPrefs(userId: string): Promise<NotifyPrefs> {
  const { data, error } = await supabase.from('user_settings').select('notify_messages, notify_missed').eq('user_id', userId).maybeSingle()
  if (error) throw new Error(error.message)
  return (data as NotifyPrefs | null) ?? DEFAULT_NOTIFY
}

export async function saveNotifyPrefs(userId: string, p: NotifyPrefs): Promise<void> {
  const up = await supabase.from('user_settings').update(p).eq('user_id', userId).select('user_id')
  if (up.error) throw new Error(up.error.message)
  if ((up.data ?? []).length === 0) {
    const ins = await supabase.from('user_settings').insert(p)
    if (ins.error) throw new Error(ins.error.message)
  }
}
