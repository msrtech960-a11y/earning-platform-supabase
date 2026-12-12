// ---------------------------------------------------------------------------
// VideosPage — clean page: ONLY publisher video campaigns.
// Worker: all campaigns together as tiles (own campaigns never shown —
// the feed excludes publisher_id = me; they appear in every other
// account). Publisher: create campaign + my campaigns + proof review.
// (Community videos / Watch & earn / old Post-a-video sections removed
// at the owner's request, 2026-12-12.)
// ---------------------------------------------------------------------------
import { useAuth } from '../lib/auth'
import { VideoCampaigns } from '../components/VideoCampaigns'
import { PageHead } from '../components/ui'

export function VideosPage() {
  const { mode } = useAuth()
  const publisher = mode === 'publisher'

  return (
    <div className="page">
      <PageHead
        title="Videos"
        sub={
          publisher
            ? 'Create video campaigns and review worker proof.'
            : 'Complete video tasks from publishers and earn Taka.'
        }
      />

      <div className="hero-strip">
        <span className="png-tile png-tile-md">
          <img
            src="https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/3d-play.png"
            alt="Play button with gold coins"
          />
        </span>
        <div className="hero-strip-info">
          <h2>{publisher ? '📢 Video campaigns' : '🎬 Video tasks'}</h2>
          <p>
            {publisher
              ? 'Your campaigns run in every other account 🚀'
              : 'Pick a platform, do the actions, send proof, get paid 🍿'}
          </p>
        </div>
      </div>

      <VideoCampaigns publisher={publisher} />
    </div>
  )
}
