import { useCallback, useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'

// In-app gallery viewer for proof screenshots — clicking a proof image
// opens this instead of leaving the app for the raw storage link.
// Pinch / wheel / double-tap zoom, drag to pan, prev/next for 2 images.
export function ProofImageViewer({
  urls,
  index,
  onClose,
}: {
  urls: string[]
  index: number
  onClose: () => void
}) {
  const [cur, setCur] = useState(index)
  const [scale, setScale] = useState(1)
  const [tx, setTx] = useState(0)
  const [ty, setTy] = useState(0)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const pinchDist = useRef(0)
  const pinchScale = useRef(1)
  const lastTap = useRef(0)

  const reset = useCallback(() => {
    setScale(1)
    setTx(0)
    setTy(0)
  }, [])

  const go = useCallback(
    (dir: number) => {
      setCur((c) => Math.min(urls.length - 1, Math.max(0, c + dir)))
      reset()
    },
    [urls.length, reset],
  )

  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowRight') go(1)
      if (e.key === 'ArrowLeft') go(-1)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prev
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose, go])

  const zoomBy = (f: number) =>
    setScale((s) => {
      const next = Math.min(5, Math.max(1, s * f))
      if (next === 1) {
        setTx(0)
        setTy(0)
      }
      return next
    })

  const onPointerDown = (e: React.PointerEvent) => {
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      pinchDist.current = Math.hypot(a.x - b.x, a.y - b.y)
      pinchScale.current = scale
    }
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const prevP = pointers.current.get(e.pointerId)
    if (!prevP) return
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      const d = Math.hypot(a.x - b.x, a.y - b.y)
      if (pinchDist.current > 0) {
        setScale(Math.min(5, Math.max(1, (pinchScale.current * d) / pinchDist.current)))
      }
    } else if (scale > 1) {
      setTx((v) => v + (e.clientX - prevP.x))
      setTy((v) => v + (e.clientY - prevP.y))
    }
  }
  const endPointer = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId)
    if (scale <= 1) reset()
  }
  const onTap = () => {
    const now = Date.now()
    if (now - lastTap.current < 300) {
      if (scale > 1) reset()
      else setScale(2.5)
      lastTap.current = 0
    } else {
      lastTap.current = now
    }
  }

  return (
    <div className="proof-viewer" role="dialog" aria-modal="true" aria-label="Proof image">
      <div className="proof-viewer-bar">
        <span className="proof-viewer-count">
          {cur + 1} / {urls.length}
        </span>
        <div className="proof-viewer-tools">
          <button type="button" aria-label="Zoom out" onClick={() => zoomBy(1 / 1.4)}>
            −
          </button>
          <button type="button" aria-label="Reset zoom" onClick={reset}>
            {Math.round(scale * 100)}%
          </button>
          <button type="button" aria-label="Zoom in" onClick={() => zoomBy(1.4)}>
            +
          </button>
          <button type="button" aria-label="Close" className="proof-viewer-close" onClick={onClose}>
            <X size={18} strokeWidth={2.6} />
          </button>
        </div>
      </div>
      <div
        className="proof-viewer-stage"
        onWheel={(e) => zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15)}
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose()
        }}
      >
        <img
          src={urls[cur]}
          alt={`Proof ${cur + 1}`}
          draggable={false}
          style={{
            transform: `translate(${tx}px, ${ty}px) scale(${scale})`,
            cursor: scale > 1 ? 'grab' : 'zoom-in',
            touchAction: 'none',
          }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endPointer}
          onPointerCancel={endPointer}
          onDoubleClick={onTap}
          onClick={onTap}
        />
      </div>
      {urls.length > 1 ? (
        <>
          <button
            type="button"
            aria-label="Previous image"
            className="proof-viewer-nav proof-viewer-prev"
            disabled={cur === 0}
            onClick={() => go(-1)}
          >
            ‹
          </button>
          <button
            type="button"
            aria-label="Next image"
            className="proof-viewer-nav proof-viewer-next"
            disabled={cur === urls.length - 1}
            onClick={() => go(1)}
          >
            ›
          </button>
          <div className="proof-viewer-dots">
            {urls.map((u, i) => (
              <button
                key={u + i}
                type="button"
                aria-label={`Image ${i + 1}`}
                className={i === cur ? 'active' : ''}
                onClick={() => {
                  setCur(i)
                  reset()
                }}
              />
            ))}
          </div>
        </>
      ) : null}
    </div>
  )
}

/** Thumbnail strip that opens the in-app viewer (never the raw link). */
export function ProofThumbs({ urls }: { urls: string[] }) {
  const [open, setOpen] = useState<number | null>(null)
  if (urls.length === 0) return null
  return (
    <>
      <div className="proof-thumbs">
        {urls.map((url, i) => (
          <button
            key={i}
            type="button"
            className="proof-thumb-btn"
            aria-label={`View proof ${i + 1}`}
            onClick={() => setOpen(i)}
          >
            <img src={url} alt={`Proof ${i + 1}`} loading="lazy" />
          </button>
        ))}
      </div>
      {open !== null ? (
        <ProofImageViewer urls={urls} index={open} onClose={() => setOpen(null)} />
      ) : null}
    </>
  )
}
