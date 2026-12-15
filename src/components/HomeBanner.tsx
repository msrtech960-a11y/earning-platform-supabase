// ---------------------------------------------------------------------------
// HomeBannerSlider + LiveMessageBar — top of Home (William 2026-12-13).
// Banners auto-slide, dots + swipe; a banner navigates only when the admin
// set a link (internal "#/..." route or external URL). Live message is an
// elegant marquee bar under the slider. Both hide when empty/not set up.
// ---------------------------------------------------------------------------
import { useEffect, useRef, useState } from 'react'
import { Megaphone } from 'lucide-react'
import { fetchHomeBanners, fetchLiveMessage, type HomeBanner } from '../lib/homeContent'
import { supabase } from '../lib/supabase'
import { useLiveTick } from '../lib/liveSync'

function openBanner(b: HomeBanner) {
  const link = (b.link_url ?? '').trim()
  if (!link) return
  if (link.startsWith('#/')) {
    window.location.hash = link.slice(1)
  } else if (link.startsWith('/')) {
    window.location.hash = link
  } else {
    window.open(link, '_blank', 'noopener')
  }
}

export function HomeBannerSlider() {
  const [banners, setBanners] = useState<HomeBanner[]>([])
  const [index, setIndex] = useState(0)
  const touchX = useRef<number | null>(null)
  // Live (William 2026-12-15): admin delete/approve must reflect in the
  // app instantly, no re-enter. Global live-sync events + a dedicated
  // home_banners channel (DELETE removes the slide immediately) + 5s
  // poll fallback if Realtime is unavailable.
  const liveTick = useLiveTick(5000)

  useEffect(() => {
    let cancelled = false
    void fetchHomeBanners().then((rows) => {
      if (!cancelled) setBanners(rows)
    })
    return () => {
      cancelled = true
    }
  }, [liveTick])

  useEffect(() => {
    const channel = supabase
      .channel(`home-banners-${Math.random().toString(36).slice(2)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'home_banners' },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            const oldId = (payload.old as { id?: string } | null)?.id
            if (oldId) setBanners((rows) => rows.filter((b) => b.id !== oldId))
          }
          void fetchHomeBanners().then(setBanners)
        },
      )
      .subscribe()
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [])

  useEffect(() => {
    if (index >= banners.length) setIndex(0)
  }, [banners.length, index])

  useEffect(() => {
    if (banners.length < 2) return
    const t = setInterval(() => setIndex((i) => (i + 1) % banners.length), 4000)
    return () => clearInterval(t)
  }, [banners.length])

  if (banners.length === 0) return null
  const safe = Math.min(index, banners.length - 1)

  return (
    <div
      className="home-banner"
      onTouchStart={(e) => {
        touchX.current = e.touches[0].clientX
      }}
      onTouchEnd={(e) => {
        if (touchX.current === null || banners.length < 2) return
        const dx = e.changedTouches[0].clientX - touchX.current
        touchX.current = null
        if (Math.abs(dx) < 40) return
        setIndex((i) =>
          dx < 0 ? (i + 1) % banners.length : (i - 1 + banners.length) % banners.length,
        )
      }}
    >
      <div
        className="home-banner-track"
        style={{ transform: `translateX(-${safe * 100}%)` }}
      >
        {banners.map((b) => {
          const clickable = !!(b.link_url ?? '').trim()
          return (
            <div
              key={b.id}
              className={`home-banner-slide${clickable ? ' is-clickable' : ''}`}
              role={clickable ? 'button' : undefined}
              aria-label={b.title || 'Banner'}
              onClick={() => openBanner(b)}
            >
              <img src={b.image_url} alt={b.title || 'TazUp banner'} loading="lazy" />
              {b.title ? <div className="home-banner-title">{b.title}</div> : null}
            </div>
          )
        })}
      </div>
      {banners.length > 1 ? (
        <div className="home-banner-dots">
          {banners.map((b, i) => (
            <button
              key={b.id}
              type="button"
              aria-label={`Banner ${i + 1}`}
              className={i === safe ? 'is-active' : ''}
              onClick={() => setIndex(i)}
            />
          ))}
        </div>
      ) : null}
    </div>
  )
}

export function LiveMessageBar() {
  const [message, setMessage] = useState('')
  const liveTick = useLiveTick(5000)

  useEffect(() => {
    let cancelled = false
    void fetchLiveMessage().then((m) => {
      if (!cancelled) setMessage(m)
    })
    return () => {
      cancelled = true
    }
  }, [liveTick])

  if (!message) return null
  return (
    <div className="live-message" role="status">
      <span className="live-message-icon">
        <Megaphone size={16} />
      </span>
      <div className="live-message-viewport">
        <div className="live-message-text">{message}</div>
      </div>
    </div>
  )
}
