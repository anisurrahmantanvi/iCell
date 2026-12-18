import { useEffect, useState } from 'react'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Person } from '@/services/contacts'

/**
 * "Link iConnecto": iCell has its own accounts (its own Supabase project). Linking means signing in to the iConnecto project
 * with the person's OWN iConnecto email and password, typed in the app and sent straight to iConnecto's login. Only iConnecto's
 * public (publishable) key is used here; what the person may read or write there is decided by iConnecto's database rules.
 * The iConnecto login is kept on this phone only, under its own storage key, separate from the iCell login.
 */
const IC_URL = 'https://hcfehacsfirzwjqqcabb.supabase.co'
const IC_PUBLISHABLE_KEY = 'sb_publishable_sSm3MgXAmUpwFaPdwgPvUA_TmTFjstu'

export const ic: SupabaseClient = createClient(IC_URL, IC_PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'icell-iconnecto-link' },
})

export interface IcLink {
  /** undefined while still checking the saved login. */
  ready: boolean
  userId: string | null
  email: string | null
}

export function useIcLink(): IcLink {
  const [state, setState] = useState<IcLink>({ ready: false, userId: null, email: null })
  useEffect(() => {
    let off = false
    void ic.auth
      .getSession()
      .then(({ data }) => {
        if (!off) setState({ ready: true, userId: data.session?.user.id ?? null, email: data.session?.user.email ?? null })
      })
      .catch(() => !off && setState({ ready: true, userId: null, email: null }))
    const { data } = ic.auth.onAuthStateChange((_e, s) => {
      setState({ ready: true, userId: s?.user.id ?? null, email: s?.user.email ?? null })
    })
    return () => {
      off = true
      data.subscription.unsubscribe()
    }
  }, [])
  return state
}

export async function linkIconnecto(email: string, password: string): Promise<void> {
  const { error } = await ic.auth.signInWithPassword({ email: email.trim(), password })
  if (error) throw new Error(error.message)
}

export async function unlinkIconnecto(): Promise<void> {
  // 'local' only ends THIS phone's iCell link. The default (global) would also sign the person out of the iConnecto app and every other device.
  await ic.auth.signOut({ scope: 'local' })
}

const LIKE_SAFE = /[%_,()\\]/g
/** Find iConnecto people by username or name (their own profile search rules apply). */
export async function searchIcPeople(query: string, myIcId: string): Promise<Person[]> {
  const q = query.trim().replace(LIKE_SAFE, '')
  if (q.length < 2) return []
  const { data, error } = await ic
    .from('profiles')
    .select('id, username, display_name, avatar_url')
    .or(`username.ilike.%${q}%,display_name.ilike.%${q}%`)
    .neq('id', myIcId)
    .limit(20)
  if (error) throw new Error(error.message)
  return ((data ?? []) as Array<Omit<Person, 'badge'>>).map((p) => ({ ...p, badge: null }))
}
