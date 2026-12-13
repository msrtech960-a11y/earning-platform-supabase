// Publisher campaign/task thumbnail image (migration 0028).
// One image per video campaign / task, compressed before upload so
// storage stays tiny (~100-300 KB each). Bucket: campaign-images
// (public read; owner folder write/delete).
import { supabase } from './supabase'

export const CAMPAIGN_IMAGE_BUCKET = 'campaign-images'

/** Shrink to max 1280px JPEG ~0.78 before upload. Falls back to original. */
export async function compressCampaignImage(file: File): Promise<File> {
  try {
    const bmp = await createImageBitmap(file)
    const scale = Math.min(1, 1280 / Math.max(bmp.width, bmp.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bmp.width * scale))
    canvas.height = Math.max(1, Math.round(bmp.height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.78))
    if (!blob) return file
    if (scale >= 1 && blob.size >= file.size) return file
    return new File([blob], 'campaign-image.jpg', { type: 'image/jpeg' })
  } catch {
    return file
  }
}

export function campaignImagePathFromUrl(url: string | null | undefined): string | null {
  if (!url) return null
  const marker = `/${CAMPAIGN_IMAGE_BUCKET}/`
  const idx = url.indexOf(marker)
  if (idx < 0) return null
  const path = url.slice(idx + marker.length).split('?')[0]
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}

/** Upload compressed image into the owner's folder; returns public URL. */
export async function uploadCampaignImage(userId: string, file: File): Promise<string> {
  const compressed = await compressCampaignImage(file)
  const ext = (compressed.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg'
  const path = `${userId}/img-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`
  const { error } = await supabase.storage.from(CAMPAIGN_IMAGE_BUCKET).upload(path, compressed, {
    contentType: compressed.type || 'image/jpeg',
    upsert: false,
  })
  if (error) {
    throw new Error(
      /bucket|not found/i.test(error.message)
        ? 'Campaign image is not active yet — migration 0028 must be run first.'
        : `Image upload failed: ${error.message}`,
    )
  }
  return supabase.storage.from(CAMPAIGN_IMAGE_BUCKET).getPublicUrl(path).data.publicUrl
}

/** Best-effort delete of a replaced/removed campaign image object. */
export async function deleteCampaignImage(url: string | null | undefined): Promise<void> {
  const path = campaignImagePathFromUrl(url)
  if (!path) return
  try {
    await supabase.storage.from(CAMPAIGN_IMAGE_BUCKET).remove([path])
  } catch {
    // best effort — orphan cleanup never blocks the user flow
  }
}
