import { supabase } from '@/lib/supabase'

/** Shrink the picked photo to at most 512 px (JPEG) so it stays small and loads fast. */
async function shrink(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file)
  const scale = Math.min(1, 512 / Math.max(bmp.width, bmp.height))
  const w = Math.max(1, Math.round(bmp.width * scale))
  const h = Math.max(1, Math.round(bmp.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('This phone could not prepare the photo.')
  ctx.drawImage(bmp, 0, 0, w, h)
  return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('This phone could not prepare the photo.'))), 'image/jpeg', 0.85))
}

/** Uploads to the person's own folder in the public "avatars" bucket and saves the address on their profile. Returns the new address. */
export async function setProfilePhoto(userId: string, file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Please choose a photo.')
  const blob = await shrink(file)
  const path = `${userId}/avatar-${Date.now()}.jpg`
  const up = await supabase.storage.from('avatars').upload(path, blob, { contentType: 'image/jpeg', upsert: false })
  if (up.error) throw new Error(up.error.message)
  const url = supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl
  const save = await supabase.from('profiles').update({ avatar_url: url }).eq('id', userId)
  if (save.error) throw new Error(save.error.message)
  // Remove older photos of this person (best effort).
  const old = await supabase.storage.from('avatars').list(userId)
  const stale = (old.data ?? []).filter((o) => o.name.startsWith('avatar-')).map((o) => `${userId}/${o.name}`).filter((p) => p !== path)
  if (stale.length) void supabase.storage.from('avatars').remove(stale)
  return url
}

export async function removeProfilePhoto(userId: string): Promise<void> {
  const save = await supabase.from('profiles').update({ avatar_url: null }).eq('id', userId)
  if (save.error) throw new Error(save.error.message)
  const old = await supabase.storage.from('avatars').list(userId)
  const all = (old.data ?? []).filter((o) => o.name.startsWith('avatar-')).map((o) => `${userId}/${o.name}`)
  if (all.length) void supabase.storage.from('avatars').remove(all)
}

/** Group photo: saved in the admin's own folder (file name starts with group-<id>-), then the address is set on the group. Only group admins can change it. */
export async function setGroupPhoto(userId: string, groupId: string, file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Please choose a photo.')
  const blob = await shrink(file)
  const prefix = `group-${groupId}-`
  const path = `${userId}/${prefix}${Date.now()}.jpg`
  const up = await supabase.storage.from('avatars').upload(path, blob, { contentType: 'image/jpeg', upsert: false })
  if (up.error) throw new Error(up.error.message)
  const url = supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl
  const save = await supabase.from('groups').update({ avatar_url: url }).eq('id', groupId).select('id')
  if (save.error) throw new Error(save.error.message)
  if (!save.data || save.data.length === 0) {
    void supabase.storage.from('avatars').remove([path])
    throw new Error('Only a group admin can change the group photo.')
  }
  const old = await supabase.storage.from('avatars').list(userId)
  const stale = (old.data ?? []).filter((o) => o.name.startsWith(prefix)).map((o) => `${userId}/${o.name}`).filter((p) => p !== path)
  if (stale.length) void supabase.storage.from('avatars').remove(stale)
  return url
}
