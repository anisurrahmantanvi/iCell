import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

// Deletes the signed-in person's iCell account for good. They must send their password again (checked here, not trusted from the app).
// Order: check password -> remove their files -> hand over groups they created -> delete the login (database rows are removed by cascade).
async function listAll(admin: SupabaseClient, bucket: string, prefix: string, depth = 0): Promise<string[]> {
  if (depth > 3) return []
  const out: string[] = []
  const { data } = await admin.storage.from(bucket).list(prefix, { limit: 1000 })
  for (const o of data ?? []) {
    const path = `${prefix}/${o.name}`
    if (o.id === null) out.push(...(await listAll(admin, bucket, path, depth + 1)))
    else out.push(path)
  }
  return out
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'method' }, 405)
  const url = Deno.env.get('SUPABASE_URL')!
  const anon = Deno.env.get('SUPABASE_ANON_KEY')!
  const asUser = createClient(url, anon, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } })
  const { data: u } = await asUser.auth.getUser()
  const me = u?.user?.id
  const email = u?.user?.email
  if (!me || !email) return json({ error: 'auth' }, 401)

  let body: { password?: string; confirm?: string } = {}
  try { body = await req.json() } catch { return json({ error: 'bad' }, 400) }
  if (body.confirm !== 'DELETE' || !body.password) return json({ error: 'bad' }, 400)

  const checker = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } })
  const ok = await checker.auth.signInWithPassword({ email, password: body.password })
  if (ok.error) return json({ error: 'wrong_password' }, 403)

  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } })
  for (const bucket of ['avatars', 'chat-media']) {
    const files = await listAll(admin, bucket, me)
    for (let i = 0; i < files.length; i += 100) await admin.storage.from(bucket).remove(files.slice(i, i + 100))
  }
  const prep = await admin.rpc('prepare_account_deletion', { p_user: me })
  if (prep.error) return json({ error: 'failed' }, 500)
  const del = await admin.auth.admin.deleteUser(me)
  if (del.error) return json({ error: 'failed' }, 500)
  return json({ ok: true })
})
