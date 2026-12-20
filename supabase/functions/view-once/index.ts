import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

// Opens a view-once photo for its recipient exactly one time: marks it opened, then returns a link that works for 45 seconds.
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'method' }, 405)
  const url = Deno.env.get('SUPABASE_URL')!
  const authHeader = req.headers.get('Authorization') ?? ''
  const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authHeader } } })
  const { data: u } = await asUser.auth.getUser()
  const me = u?.user?.id
  if (!me) return json({ error: 'auth' }, 401)
  let body: { message_id?: string } = {}
  try { body = await req.json() } catch { return json({ error: 'bad' }, 400) }
  if (!body.message_id) return json({ error: 'bad' }, 400)

  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const { data: m } = await admin.from('messages').select('id, sender_id, recipient_id, body').eq('id', body.message_id).maybeSingle()
  if (!m || m.recipient_id !== me) return json({ error: 'not_found' }, 404)
  const { data: blocked } = await admin.rpc('is_blocked_between', { a: m.sender_id, b: me })
  if (blocked) return json({ error: 'not_found' }, 404)
  let att: { k?: string; p?: string; o?: number } | null = null
  try {
    if (m.body.startsWith('::att::')) { const rest = m.body.slice(7); const nl = rest.indexOf('\n'); att = JSON.parse(nl === -1 ? rest : rest.slice(0, nl)) }
  } catch { att = null }
  if (!att || att.k !== 'image' || att.o !== 1 || !att.p) return json({ error: 'not_once' }, 400)
  if (!att.p.startsWith(m.sender_id + '/')) return json({ error: 'not_found' }, 404)

  const signed = await admin.storage.from('chat-media').createSignedUrl(att.p, 45)
  if (signed.error || !signed.data) return json({ error: 'failed' }, 500)
  const ins = await admin.from('view_once_opened').insert({ message_id: m.id, user_id: me })
  if (ins.error) return json({ error: 'opened' }, 409)
  return json({ url: signed.data.signedUrl })
})

