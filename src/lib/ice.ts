import { supabase } from '@/lib/supabase'

/**
 * Servers WebRTC uses to find a route between two phones.
 * A public STUN server is always included. When the project has a TURN relay set up (secrets in the Supabase function
 * "turn-credentials"), short-lived relay credentials are fetched here, so calls also connect on strict networks.
 * No relay key is ever stored in the app. If the fetch fails or is slow, the call simply goes on with STUN only.
 */
const STUN_ONLY: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }]
let cache: { at: number; servers: RTCIceServer[] } | null = null

export async function loadIceServers(): Promise<RTCIceServer[]> {
  if (cache && Date.now() - cache.at < 20 * 60_000) return cache.servers
  try {
    const call = supabase.functions.invoke('turn-credentials', { body: {} })
    const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000))
    const res = await Promise.race([call, timeout])
    const list = (res && !res.error ? (res.data as { iceServers?: RTCIceServer[] } | null)?.iceServers : null) ?? null
    if (Array.isArray(list) && list.length > 0) {
      cache = { at: Date.now(), servers: list }
      return list
    }
  } catch {
    // fall through to STUN only
  }
  return STUN_ONLY
}
