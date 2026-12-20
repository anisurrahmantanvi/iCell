import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

function privateHost(h: string): boolean {
  const host = h.toLowerCase()
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.lan')) return true
  if (host.includes(':')) return true // IPv6 literals are not previewed
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host)
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])]
    if (a === 10 || a === 127 || a === 0 || a >= 224) return true
    if (a === 169 && b === 254) return true
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 192 && b === 168) return true
    if (a === 100 && b >= 64 && b <= 127) return true
  }
  return false
}

async function resolvesPrivate(host: string): Promise<boolean> {
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return privateHost(host)
  try {
    const a = await Deno.resolveDns(host, 'A')
    if (a.some((ip) => privateHost(ip))) return true
  } catch { /* no A record or no DNS permission: rely on the hostname check */ }
  try {
    const a6 = await Deno.resolveDns(host, 'AAAA')
    if (a6.length > 0 && (await Deno.resolveDns(host, 'A').catch(() => [])).length === 0) return true
  } catch { /* ignore */ }
  return false
}

const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#x27;/g, "'").trim()

function meta(html: string, keys: string[]): string | null {
  for (const k of keys) {
    const re1 = new RegExp(`<meta[^>]+(?:property|name)=["']${k}["'][^>]*content=["']([^"']*)["']`, 'i')
    const re2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${k}["']`, 'i')
    const m = re1.exec(html) ?? re2.exec(html)
    if (m && m[1].trim()) return decode(m[1])
  }
  return null
}

async function readLimited(res: Response, max: number): Promise<string> {
  const reader = res.body?.getReader()
  if (!reader) return ''
  const chunks: Uint8Array[] = []
  let total = 0
  while (total < max) {
    const { done, value } = await reader.read()
    if (done || !value) break
    chunks.push(value)
    total += value.length
  }
  try { await reader.cancel() } catch { /* ignore */ }
  const all = new Uint8Array(total)
  let o = 0
  for (const c of chunks) { all.set(c, o); o += c.length }
  return new TextDecoder('utf-8', { fatal: false }).decode(all)
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'method' }, 405)
  const url = Deno.env.get('SUPABASE_URL')!
  const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } })
  const { data: u } = await asUser.auth.getUser()
  const me = u?.user?.id
  if (!me) return json({ error: 'auth' }, 401)

  // 120 previews per hour per person
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const since = new Date(Date.now() - 3600_000).toISOString()
  const { count } = await admin.from('rate_events').select('*', { count: 'exact', head: true }).eq('user_id', me).eq('bucket', 'link_preview').gt('at', since)
  if ((count ?? 0) >= 120) return json({ error: 'rate_limited' }, 429)
  await admin.from('rate_events').insert({ user_id: me, bucket: 'link_preview' })

  let target = ''
  try { target = String((await req.json()).url ?? '') } catch { return json({ error: 'bad' }, 400) }
  let cur: URL
  try { cur = new URL(target) } catch { return json({ error: 'bad_url' }, 400) }

  try {
    let res: Response | null = null
    for (let hop = 0; hop < 4; hop++) {
      if (!['http:', 'https:'].includes(cur.protocol) || cur.username || cur.password) return json({ error: 'bad_url' }, 400)
      if (privateHost(cur.hostname) || (await resolvesPrivate(cur.hostname))) return json({ error: 'blocked' }, 400)
      res = await fetch(cur.toString(), {
        redirect: 'manual',
        signal: AbortSignal.timeout(6000),
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; iCellLinkPreview/1.0)', Accept: 'text/html,application/xhtml+xml' },
      })
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        cur = new URL(res.headers.get('location')!, cur)
        res = null
        continue
      }
      break
    }
    if (!res || !res.ok) return json({ error: 'unavailable' }, 200)
    const type = res.headers.get('content-type') ?? ''
    if (!type.includes('text/html') && !type.includes('xhtml')) return json({ title: cur.hostname, description: null, image: null, site: cur.hostname, url: cur.toString() })
    const html = await readLimited(res, 400_000)
    const head = html.slice(0, 400_000)
    const title = meta(head, ['og:title', 'twitter:title']) ?? decode(/<title[^>]*>([^<]*)<\/title>/i.exec(head)?.[1] ?? '')
    const description = meta(head, ['og:description', 'twitter:description', 'description'])
    let image = meta(head, ['og:image', 'og:image:url', 'twitter:image'])
    if (image) {
      try { const iu = new URL(image, cur); image = iu.protocol === 'https:' ? iu.toString() : null } catch { image = null }
    }
    const site = meta(head, ['og:site_name']) ?? cur.hostname.replace(/^www\./, '')
    return json({ title: (title || cur.hostname).slice(0, 160), description: description ? description.slice(0, 220) : null, image, site: site.slice(0, 60), url: cur.toString() })
  } catch {
    return json({ error: 'unavailable' }, 200)
  }
})

