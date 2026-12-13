// William rule: EVERY uploaded image is compressed to <= 100 KB
// before storage (publisher image, proof, banner, icons, avatar).
// Resize + quality loop until under the limit.
export const MAX_IMAGE_BYTES = 100_000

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
