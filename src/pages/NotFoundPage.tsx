// ---------------------------------------------------------------------------
// NotFoundPage — beautiful animated 404 (William 2026-12-13).
// Big gradient 404 digits, a floating rocket + gold coins SVG scene,
// "Page not found", Go Home + Go Back. Pure SVG/CSS art (no image files,
// so it works on both sites and inside the app). Catch-all route in App.tsx.
// ---------------------------------------------------------------------------
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, Home } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { Button } from '../components/ui'

const LOGO =
  'https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/tazup-icon.png'

/** Floating rocket + coins illustration (SVG, animated by CSS classes). */
function LostRocketArt() {
  return (
    <svg
      className="nf-art"
      viewBox="0 0 340 240"
      role="img"
      aria-label="A rocket lost among floating gold coins"
    >
      <defs>
        <linearGradient id="nf-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#2b3a6b" />
          <stop offset="60%" stopColor="#1d2b53" />
          <stop offset="100%" stopColor="#141b36" />
        </linearGradient>
        <linearGradient id="nf-body" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="55%" stopColor="#eef1f8" />
          <stop offset="100%" stopColor="#c9d2e8" />
        </linearGradient>
        <linearGradient id="nf-coin" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffe08a" />
          <stop offset="55%" stopColor="#f5c542" />
          <stop offset="100%" stopColor="#d99a06" />
        </linearGradient>
        <linearGradient id="nf-flame" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fff3c4" />
          <stop offset="45%" stopColor="#f5c542" />
          <stop offset="100%" stopColor="#f97316" stopOpacity="0.15" />
        </linearGradient>
      </defs>

      {/* sky disc */}
      <circle cx="170" cy="118" r="104" fill="url(#nf-sky)" />
      <circle cx="170" cy="118" r="104" fill="none" stroke="#f5c542" strokeOpacity="0.35" strokeWidth="2" />
      <circle cx="170" cy="118" r="88" fill="none" stroke="#ffffff" strokeOpacity="0.12" strokeWidth="1.5" strokeDasharray="3 7" className="nf-orbit" />

      {/* stars */}
      <g fill="#ffe08a">
        <circle className="nf-star" cx="104" cy="58" r="2.6" />
        <circle className="nf-star nf-star-2" cx="238" cy="46" r="2.2" />
        <circle className="nf-star nf-star-3" cx="262" cy="104" r="2.8" />
        <circle className="nf-star" cx="84" cy="122" r="2" />
        <circle className="nf-star nf-star-2" cx="210" cy="76" r="1.8" />
        <path className="nf-star nf-star-3" d="M128 84l2.2 5.4 5.4 2.2-5.4 2.2-2.2 5.4-2.2-5.4-5.4-2.2 5.4-2.2z" />
        <path className="nf-star" d="M248 150l1.8 4.4 4.4 1.8-4.4 1.8-1.8 4.4-1.8-4.4-4.4-1.8 4.4-1.8z" />
      </g>

      {/* ground shadow */}
      <ellipse className="nf-shadow" cx="170" cy="212" rx="52" ry="9" fill="#141b36" opacity="0.28" />

      {/* rocket */}
      <g className="nf-rocket">
        {/* flame */}
        <path className="nf-flame" d="M158 168c2 16 6 26 12 36 6-10 10-20 12-36-8 5-16 5-24 0z" fill="url(#nf-flame)" />
        {/* fins */}
        <path d="M146 128c-14 8-22 24-24 42 10-2 20-8 27-16z" fill="#e11d48" />
        <path d="M194 128c14 8 22 24 24 42-10-2-20-8-27-16z" fill="#e11d48" />
        {/* body */}
        <path d="M170 34c20 18 28 44 28 74 0 22-4 44-10 62H152c-6-18-10-40-10-62 0-30 8-56 28-74z" fill="url(#nf-body)" />
        {/* nose */}
        <path d="M170 34c11 10 18 23 23 38H147c5-15 12-28 23-38z" fill="#f5c542" />
        {/* window */}
        <circle cx="170" cy="104" r="17" fill="#1d2b53" />
        <circle cx="170" cy="104" r="17" fill="none" stroke="#f5c542" strokeWidth="4" />
        <circle cx="163" cy="97" r="5" fill="#ffffff" opacity="0.75" />
        {/* stripe */}
        <path d="M144 146h52l-2 12h-48z" fill="#f5c542" />
        {/* question mark badge */}
        <g className="nf-badge">
          <circle cx="206" cy="66" r="17" fill="#f5c542" stroke="#ffffff" strokeWidth="3" />
          <text x="206" y="74" textAnchor="middle" fontSize="22" fontWeight="900" fill="#141b36">?</text>
        </g>
      </g>

      {/* floating coins */}
      <g className="nf-coin nf-coin-1">
        <circle cx="72" cy="176" r="19" fill="url(#nf-coin)" stroke="#b97e04" strokeWidth="2" />
        <circle cx="72" cy="176" r="13.5" fill="none" stroke="#fff3c4" strokeWidth="2" />
        <text x="72" y="183" textAnchor="middle" fontSize="17" fontWeight="900" fill="#8a5c00">৳</text>
      </g>
      <g className="nf-coin nf-coin-2">
        <circle cx="272" cy="182" r="15" fill="url(#nf-coin)" stroke="#b97e04" strokeWidth="2" />
        <circle cx="272" cy="182" r="10" fill="none" stroke="#fff3c4" strokeWidth="2" />
        <text x="272" y="188" textAnchor="middle" fontSize="14" fontWeight="900" fill="#8a5c00">৳</text>
      </g>
      <g className="nf-coin nf-coin-3">
        <circle cx="292" cy="70" r="11" fill="url(#nf-coin)" stroke="#b97e04" strokeWidth="1.6" />
        <text x="292" y="75" textAnchor="middle" fontSize="11" fontWeight="900" fill="#8a5c00">৳</text>
      </g>
      <g className="nf-coin nf-coin-4">
        <circle cx="50" cy="86" r="10" fill="url(#nf-coin)" stroke="#b97e04" strokeWidth="1.6" />
        <text x="50" y="91" textAnchor="middle" fontSize="10" fontWeight="900" fill="#8a5c00">৳</text>
      </g>

      {/* clouds */}
      <g className="nf-cloud" fill="#ffffff" opacity="0.92">
        <ellipse cx="96" cy="206" rx="30" ry="12" />
        <ellipse cx="118" cy="198" rx="22" ry="11" />
      </g>
      <g className="nf-cloud nf-cloud-2" fill="#ffffff" opacity="0.85">
        <ellipse cx="246" cy="210" rx="28" ry="11" />
        <ellipse cx="226" cy="202" rx="19" ry="10" />
      </g>
    </svg>
  )
}

export function NotFoundPage() {
  const navigate = useNavigate()
  const { user, isAdmin } = useAuth()
  const homePath = isAdmin ? '/admin' : user ? '/home' : '/'

  const goBack = () => {
    if (window.history.length > 1) navigate(-1)
    else navigate(homePath)
  }

  return (
    <div className="nf-page">
      <div className="nf-card">
        <div className="nf-brand">
          <img src={LOGO} alt="TazUp logo" />
          <span>TazUp</span>
        </div>

        <div className="nf-digits" aria-hidden="true">
          <span className="nf-digit nf-digit-1">4</span>
          <span className="nf-digit nf-digit-0">0</span>
          <span className="nf-digit nf-digit-2">4</span>
        </div>

        <LostRocketArt />

        <h1 className="nf-title">Page not found</h1>
        <p className="nf-sub">
          Oops! This page flew off somewhere. The link may be wrong, or the page
          may have been moved.
        </p>

        <div className="nf-actions">
          <Button tone="gold" onClick={() => navigate(homePath)}>
            <Home size={18} /> Go Home
          </Button>
          <Button tone="ghost" onClick={goBack}>
            <ArrowLeft size={18} /> Go Back
          </Button>
        </div>
      </div>
    </div>
  )
}
