import { supabase } from '@/lib/supabase'

export interface LinkPreview { title: string; description: string | null; image: string | null; site: string; url: string }

const cache = new Map<string, Promise<LinkPreview | null>>()

export const URL_RE = /https?:\/\/[^\s<>"']+/i

/** Link card data (title, picture, text) read by a server function, so the other site never sees the phone. */
export function getLinkPreview(url: string): Promise<LinkPreview | null> {
  const hit = cache.get(url)
  if (hit) return hit
  const p = supabase.functions
    .invoke('link-preview', { body: { url } })
    .then(({ data, error }) => (error || !data || data.error || !data.title ? null : (data as LinkPreview)))
    .catch(() => null)
  cache.set(url, p)
  return p
}
