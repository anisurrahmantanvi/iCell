import { supabase } from '@/lib/supabase'

/** Deletes this iCell account for good (login, profile, messages, calls, photos). The server checks the password again. */
export async function deleteMyAccount(password: string): Promise<void> {
  const { data, error } = await supabase.functions.invoke('delete-account', { body: { password, confirm: 'DELETE' } })
  if (error) {
    let code = ''
    try {
      const ctx = (error as { context?: Response }).context
      if (ctx) code = ((await ctx.json()) as { error?: string }).error ?? ''
    } catch {
      code = ''
    }
    if (code === 'wrong_password') throw new Error('That password is not right.')
    throw new Error('The account could not be deleted. Nothing was removed if this message shows. Try again in a moment.')
  }
  if (!(data as { ok?: boolean } | null)?.ok) throw new Error('The account could not be deleted. Try again in a moment.')
}
