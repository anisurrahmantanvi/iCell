import { supabase } from '@/lib/supabase'

/** Live location: while iCell is open, my position is sent every ~10 s until the timer ends or I stop. */
interface Running { watch: number; timer: number; last: number }
const running = new Map<string, Running>()

function position(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject(new Error('This phone cannot share location.'))
    navigator.geolocation.getCurrentPosition(resolve, (e) => reject(new Error(e.code === 1 ? 'Location permission was denied. Allow location for iCell in phone settings.' : 'Could not get your location. Turn on GPS and try again.')), {
      enableHighAccuracy: true,
      timeout: 20_000,
      maximumAge: 5_000,
    })
  })
}

/** One-time position (for "Send my current location"). */
export async function currentPosition(): Promise<{ lat: number; lng: number }> {
  const p = await position()
  return { lat: p.coords.latitude, lng: p.coords.longitude }
}

export async function startLive(recipientId: string, minutes: number): Promise<{ id: string; until: string }> {
  const p = await position()
  const until = new Date(Date.now() + minutes * 60_000)
  const { data, error } = await supabase
    .from('live_locations')
    .insert({ recipient_id: recipientId, lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, expires_at: until.toISOString() })
    .select('id')
    .single()
  if (error) throw new Error(error.message)
  const id = (data as { id: string }).id
  const r: Running = {
    last: Date.now(),
    watch: navigator.geolocation.watchPosition(
      (pos) => {
        if (Date.now() - r.last < 10_000) return
        r.last = Date.now()
        void supabase.from('live_locations').update({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy }).eq('id', id).then(() => undefined, () => undefined)
      },
      () => undefined,
      { enableHighAccuracy: true, maximumAge: 5_000, timeout: 30_000 },
    ),
    timer: window.setTimeout(() => stopLive(id, false), minutes * 60_000 + 500),
  }
  running.set(id, r)
  return { id, until: until.toISOString() }
}

export function isLiveRunning(id: string): boolean {
  return running.has(id)
}

export function stopLive(id: string, markStopped = true): void {
  const r = running.get(id)
  if (r) {
    navigator.geolocation.clearWatch(r.watch)
    window.clearTimeout(r.timer)
    running.delete(id)
  }
  if (markStopped) void supabase.from('live_locations').update({ stopped_at: new Date().toISOString() }).eq('id', id).then(() => undefined, () => undefined)
}

export interface LiveRow {
  id: string
  sender_id: string
  lat: number
  lng: number
  updated_at: string
  expires_at: string
  stopped_at: string | null
}

export async function getLive(id: string): Promise<LiveRow | null> {
  const { data, error } = await supabase.from('live_locations').select('id, sender_id, lat, lng, updated_at, expires_at, stopped_at').eq('id', id).maybeSingle()
  if (error) return null
  return (data as LiveRow | null) ?? null
}
