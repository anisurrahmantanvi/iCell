import { supabase } from '@/lib/supabase'

export interface Presence {
  online: boolean
  /** null when the person hides it (or has never been seen). */
  lastSeen: string | null
}

/** Tells the server "I am here" now, then once a minute while the app is open and visible. Returns the stop function. */
export function startHeartbeat(): () => void {
  const ping = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
    void supabase.rpc('touch_presence').then(() => undefined, () => undefined)
  }
  ping()
  const t = window.setInterval(ping, 60_000)
  document.addEventListener('visibilitychange', ping)
  return () => {
    window.clearInterval(t)
    document.removeEventListener('visibilitychange', ping)
  }
}

/** What the person has allowed me to see. Hidden parts come back as offline / null. */
export async function getPresence(ids: string[]): Promise<Map<string, Presence>> {
  const out = new Map<string, Presence>()
  if (ids.length === 0) return out
  const { data, error } = await supabase.rpc('get_presence', { p_ids: ids })
  if (error) return out
  for (const r of (data ?? []) as Array<{ id: string; online: boolean; last_seen: string | null }>) out.set(r.id, { online: r.online, lastSeen: r.last_seen })
  return out
}

export function presenceText(p: Presence | undefined): string | null {
  if (!p) return null
  if (p.online) return 'online'
  if (!p.lastSeen) return null
  const d = new Date(p.lastSeen)
  const now = new Date()
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  if (d.toDateString() === now.toDateString()) return `last seen today at ${time}`
  const y = new Date(now)
  y.setDate(now.getDate() - 1)
  if (d.toDateString() === y.toDateString()) return `last seen yesterday at ${time}`
  return `last seen ${d.toLocaleDateString([], { day: '2-digit', month: '2-digit', year: '2-digit' })}`
}
