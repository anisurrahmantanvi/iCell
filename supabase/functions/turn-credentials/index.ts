import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

// Gives a signed-in person short-lived TURN relay credentials so calls connect on strict networks.
// The relay account's keys live only in this function's secrets (Supabase > Edge Functions > Secrets), never in the app:
//   Cloudflare Realtime TURN:  CF_TURN_KEY_ID  +  CF_TURN_API_TOKEN       (credentials made fresh per call, valid 1 hour)
//   or any other TURN service: TURN_URLS (comma separated, e.g. turn:host:3478,turns:host:443?transport=tcp) + TURN_USERNAME + TURN_CREDENTIAL
// With none of these set, only the public STUN server is returned (calls still work on friendly networks).
const STUN = { urls: 'stun:stun.l.google.com:19302' }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'method' }, 405)
  const url = Deno.env.get('SUPABASE_URL')!
  const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } })
  const { data: u } = await asUser.auth.getUser()
  const me = u?.user?.id
  if (!me) return json({ error: 'auth' }, 401)

  // 60 requests per hour per person
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const since = new Date(Date.now() - 3600_000).toISOString()
  const { count } = await admin.from('rate_events').select('*', { count: 'exact', head: true }).eq('user_id', me).eq('bucket', 'turn').gt('at', since)
  if ((count ?? 0) >= 60) return json({ error: 'rate_limited' }, 429)
  await admin.from('rate_events').insert({ user_id: me, bucket: 'turn' })

  const keyId = Deno.env.get('CF_TURN_KEY_ID')
  const token = Deno.env.get('CF_TURN_API_TOKEN')
  if (keyId && token) {
    try {
      const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ttl: 3600 }),
        signal: AbortSignal.timeout(5000),
      })
      if (r.ok) {
        const d = await r.json() as { iceServers?: unknown }
        const list = Array.isArray(d.iceServers) ? d.iceServers : d.iceServers ? [d.iceServers] : []
        if (list.length) return json({ iceServers: list, relay: true })
      }
    } catch { /* fall through to the other options */ }
  }

  const urls = (Deno.env.get('TURN_URLS') ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  const username = Deno.env.get('TURN_USERNAME')
  const credential = Deno.env.get('TURN_CREDENTIAL')
  if (urls.length && username && credential) return json({ iceServers: [STUN, { urls, username, credential }], relay: true })

  return json({ iceServers: [STUN], relay: false })
})
