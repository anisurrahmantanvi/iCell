import { supabase } from '@/lib/supabase'
import { ic } from '@/lib/iconnecto'

export type NameState = 'idle' | 'checking' | 'free' | 'taken_icell' | 'taken_iconnecto'

/**
 * Is this username free in iCell and in iConnecto? Both answer only yes or no (usernames are public in both apps anyway).
 * If iConnecto cannot be reached, only iCell is checked: the check is a help, the database stays the final judge.
 */
export async function checkUsername(u: string): Promise<NameState> {
  const a = await supabase.rpc('username_available', { p_username: u })
  if (!a.error && a.data !== true) return 'taken_icell'
  const b = await ic.rpc('username_available', { p_username: u })
  if (!b.error && b.data !== true) return 'taken_iconnecto'
  return 'free'
}
