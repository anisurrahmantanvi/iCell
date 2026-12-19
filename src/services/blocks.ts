import { supabase } from '@/lib/supabase'

export async function iBlocked(otherId: string): Promise<boolean> {
  const { data, error } = await supabase.from('blocks').select('blocked_id').eq('blocked_id', otherId).maybeSingle()
  if (error) return false
  return !!data
}

export async function blockPerson(otherId: string): Promise<void> {
  const { error } = await supabase.from('blocks').insert({ blocked_id: otherId })
  if (error && !error.message.toLowerCase().includes('duplicate')) throw new Error(error.message)
}

export async function unblockPerson(otherId: string): Promise<void> {
  const { error } = await supabase.from('blocks').delete().eq('blocked_id', otherId)
  if (error) throw new Error(error.message)
}
