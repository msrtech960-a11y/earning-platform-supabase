// Publisher campaign/task thumbnail image (migration 0028).
// One image per video campaign / task, compressed to <=100 KB
// before upload (William rule). Bucket: campaign-images
// (public read; owner folder write/delete).
import { supabase } from './supabase'
import { compressImageTo100KB } from './compressImage'

export const CAMPAIGN_IMAGE_BUCKET = 'campaign-images'

export async function compressCampaignImage(file: File): Promise<File> {
  return compressImageTo100KB(file, 1280)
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
