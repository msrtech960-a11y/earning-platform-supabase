// William rule: EVERY uploaded image is compressed to <= 100 KB
// before storage (publisher image, proof, banner, icons, avatar).
// Resize + quality loop until under the limit.
export const MAX_IMAGE_BYTES = 100_000

// Home banner = YouTube long-video thumbnail size (William 2026-12-14):
// 1280 x 720, 16:9. Uploads are centre-cropped to 16:9 and resized to at
// most 1280x720 so the WHOLE thumbnail shows on Home, app + website,
// with nothing cut off. Still compressed to <= 100 KB.
export const BANNER_WIDTH = 1280
export const BANNER_HEIGHT = 720

export async function prepareBannerImage(file: File): Promise<File> {
  try {
    const bmp = await createImageBitmap(file)
    // Largest centred 16:9 crop inside the source image.
    const targetRatio = BANNER_WIDTH / BANNER_HEIGHT
    let cropW = bmp.width
    let cropH = Math.round(cropW / targetRatio)
    if (cropH > bmp.height) {
      cropH = bmp.height
      cropW = Math.round(cropH * targetRatio)
    }
    const cropX = Math.round((bmp.width - cropW) / 2)
    const cropY = Math.round((bmp.height - cropH) / 2)
    // Never upscale past the source crop; cap at 1280x720.
    let outW = Math.min(BANNER_WIDTH, cropW)
    for (let round = 0; round < 10; round++) {
      const outH = Math.round((outW * BANNER_HEIGHT) / BANNER_WIDTH)
      const canvas = document.createElement('canvas')
      canvas.width = outW
      canvas.height = outH
      const ctx = canvas.getContext('2d')
      if (!ctx) return file
      ctx.drawImage(bmp, cropX, cropY, cropW, cropH, 0, 0, outW, outH)
      for (const quality of [0.85, 0.76, 0.66, 0.56, 0.46, 0.36]) {
        let blob = await new Promise<Blob | null>((res) =>
          canvas.toBlob(res, 'image/webp', quality),
        )
        let ext = 'webp'
        if (!blob || blob.type !== 'image/webp') {
          blob = await new Promise<Blob | null>((res) =>
            canvas.toBlob(res, 'image/jpeg', quality),
          )
          ext = 'jpg'
        }
        if (blob && blob.size <= MAX_IMAGE_BYTES) {
          return new File([blob], `banner-1280x720.${ext}`, { type: blob.type })
        }
      }
      outW = Math.round(outW * 0.8)
      if (outW < 320) break
    }
    return file
  } catch {
    return file
  }
}

export async function compressImageTo100KB(
  file: File,
  maxDim = 1280,
): Promise<File> {
  if (file.size <= MAX_IMAGE_BYTES && file.type !== 'image/png') return file
  try {
    const bmp = await createImageBitmap(file)
    let dim = Math.min(maxDim, Math.max(bmp.width, bmp.height))
    for (let round = 0; round < 12; round++) {
      const scale = dim / Math.max(bmp.width, bmp.height)
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(bmp.width * scale))
      canvas.height = Math.max(1, Math.round(bmp.height * scale))
      const ctx = canvas.getContext('2d')
      if (!ctx) return file
      ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height)
      for (const quality of [0.82, 0.72, 0.62, 0.52, 0.42, 0.34]) {
        // WebP keeps transparency (icons/logos) and compresses best.
        let blob = await new Promise<Blob | null>((res) =>
          canvas.toBlob(res, 'image/webp', quality),
        )
        let ext = 'webp'
        if (!blob || blob.type !== 'image/webp') {
          const flat = document.createElement('canvas')
          flat.width = canvas.width
          flat.height = canvas.height
          const fctx = flat.getContext('2d')
          if (!fctx) return file
          fctx.fillStyle = '#ffffff'
          fctx.fillRect(0, 0, flat.width, flat.height)
          fctx.drawImage(canvas, 0, 0)
          blob = await new Promise<Blob | null>((res) =>
            flat.toBlob(res, 'image/jpeg', quality),
          )
          ext = 'jpg'
        }
        if (blob && blob.size <= MAX_IMAGE_BYTES) {
          return new File([blob], `image.${ext}`, { type: blob.type })
        }
      }
      dim = Math.round(dim * 0.75)
      if (dim < 160) break
    }
    return file
  } catch {
    return file
  }
}
