// ---------------------------------------------------------------------------
// VideosPage — clean page: ONLY publisher video campaigns.
// Worker: all campaigns together as tiles (own campaigns never shown —
// the feed excludes publisher_id = me; they appear in every other
// account). Publisher: create campaign + my campaigns + proof review.
// (Community videos / Watch & earn / old Post-a-video sections removed
// at the owner's request, 2026-12-12.)
// ---------------------------------------------------------------------------
import { useAuth } from '../lib/auth'
import { useAppConfig } from '../lib/appConfig'
import { VideoCampaigns } from '../components/VideoCampaigns'
import { Card, EmptyState } from '../components/ui'

export function VideosPage() {
  const { mode } = useAuth()
  const { features } = useAppConfig()
  const publisher = mode === 'publisher' && features.publisherMode

  // Feature flags from GitHub app-config.json.
  if (!features.videos || !features.videoCampaigns) {
    return (
      <div className="page">
        <Card>
          <EmptyState
            title="Coming soon"
            body="Video tasks are not available right now. Please check back later."
          />
        </Card>
      </div>
    )
  }

  return (
    <div className="page videos-page">


      <VideoCampaigns publisher={publisher} />
    </div>
  )
}
