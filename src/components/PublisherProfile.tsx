// PublisherProfileCard — photo, name, verified, live published/link
// counts (publisher_stats RPC, refreshed by live tick).
import { useEffect, useState } from 'react'
import { BadgeCheck, Link2, Megaphone } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useLiveTick } from '../lib/liveSync'
import { Avatar, Card, Icon3D, formatDate } from './ui'

interface PublisherStats {
  display_name: string | null
  name?: string | null
  avatar_url: string | null
  is_verified: boolean | null
  created_at: string | null
  campaigns_published?: number
  tasks_published?: number
  total_published?: number
  links_given?: number
}

export function PublisherProfileCard({ publisherId, fallback }: {
  publisherId: string
  fallback?: PublisherStats | null
}) {
  const liveTick = useLiveTick()
  const [pub, setPub] = useState<PublisherStats | null>(fallback ?? null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const { data } = await supabase.rpc('publisher_stats', { p_publisher_id: publisherId })
      const res = data as { ok?: boolean; publisher?: PublisherStats } | null
      if (!cancelled && res?.ok && res.publisher) setPub(res.publisher)
    })()
    return () => { cancelled = true }
  }, [publisherId, liveTick])

  const name = pub?.display_name?.trim() || pub?.name?.trim() || 'Publisher'
  return (
    <Card className="mt vc-publisher-card">
      <Avatar name={name} imageUrl={pub?.avatar_url} size="md" verified={!!pub?.is_verified} />
      <div className="vc-publisher-main">
        <div className="vc-publisher-name">
          {name}
          {pub?.is_verified ? <BadgeCheck size={17} className="vc-verified-ico" /> : null}
        </div>
        <div className="vc-job-meta">
          Publisher{pub?.created_at ? ` · Member since ${formatDate(pub.created_at)}` : ''}
        </div>
        {pub?.total_published !== undefined ? (
          <div className="vc-publisher-stats">
            <span><Icon3D icon={Megaphone} tone="violet" size="sm" /> {pub.total_published} published <small>{pub.campaigns_published ?? 0} video · {pub.tasks_published ?? 0} tasks</small></span>
            <span><Icon3D icon={Link2} tone="blue" size="sm" /> {pub.links_given ?? 0} links</span>
          </div>
        ) : null}
      </div>
    </Card>
  )
}
