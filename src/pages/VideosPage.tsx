// ---------------------------------------------------------------------------
// VideosPage — admin watch-to-earn videos (with progress tracking), post
// your own video for the admin-set fee, and community videos.
// ---------------------------------------------------------------------------
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Play } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { fetchSettings, settingNum } from '../lib/data'
import type { AdminVideo, UserVideo } from '../lib/types'
import { VideoCampaigns } from '../components/VideoCampaigns'
import {
  Button,
  Card,
  EmptyState,
  Field,
  formatDate,
  formatTaka,
  Icon3D,
  Notice,
  PageHead,
  Spinner,
  statusBadge,
  TextInput,
} from '../components/ui'

function fmtDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${m}:${r.toString().padStart(2, '0')}`
}

export function VideosPage() {
  const { user, mode } = useAuth()
  const publisher = mode === 'publisher'
  const [videos, setVideos] = useState<AdminVideo[]>([])
  const [progress, setProgress] = useState<Record<string, { completed: boolean; claimed: boolean }>>({})
  const [myVideos, setMyVideos] = useState<UserVideo[]>([])
  const [community, setCommunity] = useState<UserVideo[]>([])
  const [fee, setFee] = useState(10)
  const [showForm, setShowForm] = useState(false)
  const [title, setTitle] = useState('')
  const [link, setLink] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')
  const [busyId, setBusyId] = useState('')

  const load = async () => {
    if (!user) return
    const settings = await fetchSettings()
    setFee(settingNum(settings, 'video_post_fee', 10))
    const [vRes, pRes, mvRes, cRes] = await Promise.all([
      supabase.from('videos').select('*').eq('status', 'active').order('created_at', { ascending: false }),
      supabase.from('video_progress').select('video_id, completed, claimed').eq('user_id', user.id),
      supabase.from('user_videos').select('*').eq('user_id', user.id).order('created_at', { ascending: false }),
      supabase.from('user_videos').select('*').eq('status', 'active').order('created_at', { ascending: false }),
    ])
    setVideos((vRes.data ?? []) as AdminVideo[])
    const map: Record<string, { completed: boolean; claimed: boolean }> = {}
    for (const row of (pRes.data ?? []) as { video_id: string; completed: boolean; claimed: boolean }[]) {
      map[row.video_id] = { completed: row.completed, claimed: row.claimed }
    }
    setProgress(map)
    setMyVideos((mvRes.data ?? []) as UserVideo[])
    setCommunity((cRes.data ?? []) as UserVideo[])
    setLoading(false)
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id])

  if (loading) return <Spinner />

  const markWatched = async (v: AdminVideo) => {
    if (!user) return
    setError('')
    setMsg('')
    setBusyId(v.id)
    const { error: e } = await supabase.from('video_progress').upsert(
      {
        video_id: v.id,
        user_id: user.id,
        watched_seconds: Number(v.duration_seconds),
        completed: true,
        claimed: true,
      },
      { onConflict: 'video_id,user_id' },
    )
    setBusyId('')
    if (e) {
      setError(e.message)
      return
    }
    setProgress((prev) => ({ ...prev, [v.id]: { completed: true, claimed: true } }))
    setMsg('Marked as watched. Reward pending — credited by the money Edge Function after admin review.')
  }

  const postVideo = async (e: FormEvent) => {
    e.preventDefault()
    if (!user) return
    if (!title.trim()) {
      setError('Enter a title.')
      return
    }
    if (!link.trim().startsWith('http')) {
      setError('Link must start with http:// or https://')
      return
    }
    setError('')
    setMsg('')
    setBusyId('post')
    const { data, error: err } = await supabase
      .from('user_videos')
      .insert({
        user_id: user.id,
        title: title.trim(),
        link: link.trim(),
        fee,
        status: 'pending',
      })
      .select()
      .single()
    setBusyId('')
    if (err || !data) {
      setError(err?.message ?? 'Could not post the video.')
      return
    }
    setMyVideos((prev) => [data as UserVideo, ...prev])
    setTitle('')
    setLink('')
    setShowForm(false)
    setMsg(`Video submitted for review. The ${formatTaka(fee)} fee is only taken if the admin approves it.`)
  }

  const cancelVideo = async (v: UserVideo) => {
    setError('')
    setBusyId(v.id)
    const { error: e } = await supabase.from('user_videos').delete().eq('id', v.id).eq('status', 'pending')
    setBusyId('')
    if (e) {
      setError(e.message)
      return
    }
    setMyVideos((prev) => prev.filter((x) => x.id !== v.id))
    setMsg('Video cancelled.')
  }

  return (
    <div className="page">
      <PageHead title="Videos" sub={publisher ? 'Post your videos and see how they are running.' : 'Watch videos and earn Taka.'} />

      <div className="hero-strip">
        <span className="png-tile png-tile-md">
          <img src="https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/3d-play.png" alt="Play button with gold coins" />
        </span>
        <div className="hero-strip-info">
          <h2>{publisher ? '📢 My videos' : '▶️ Watch & earn'}</h2>
          <p>{publisher ? 'Post a video — workers watch it here 🎬' : 'Watch videos and earn real Taka 🍿'}</p>
        </div>
      </div>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {msg ? <Notice tone="ok">{msg}</Notice> : null}

      <VideoCampaigns publisher={publisher} />

      {publisher ? (
      <Button tone="gold" block onClick={() => setShowForm((v) => !v)}>
        {showForm ? 'Close form' : '+ Post a video'}
      </Button>
      ) : null}

      {publisher && showForm ? (
        <Card className="mt">
          <h3>📤 Post a video</h3>
          <p className="muted small">
            Posting fee: {formatTaka(fee)}. The fee is only taken if the admin approves your video.
          </p>
          <form onSubmit={postVideo}>
            <Field label="Title">
              <TextInput
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Video title"
                maxLength={80}
              />
            </Field>
            <Field label="Video link">
              <TextInput
                type="url"
                required
                value={link}
                onChange={(e) => setLink(e.target.value)}
                placeholder="https://…"
              />
            </Field>
            <Button tone="gold" block type="submit" disabled={busyId === 'post'}>
              {busyId === 'post' ? 'Posting…' : `Post video (${formatTaka(fee)} fee on approval)`}
            </Button>
          </form>
        </Card>
      ) : null}

      {!publisher ? (
      <Card className="mt">
        <h3>🎬 Watch &amp; earn</h3>
        {videos.length === 0 ? (
          <EmptyState title="📭 No videos right now" body="The admin has not posted any watch-to-earn videos yet." />
        ) : (
          videos.map((v) => {
            const p = progress[v.id]
            const done = !!p?.completed
            return (
              <div key={v.id} className="list-row">
                <span className="list-row-ico">
                  <Icon3D icon={Play} tone="navy" size="sm" />
                </span>
                <div className="list-row-main">
                  <div className="list-row-title">{v.title}</div>
                  <div className="list-row-sub">
                    {v.description || 'Watch this video to earn.'}
                  </div>
                  <div className="list-row-sub">
                    {fmtDuration(Number(v.duration_seconds))} · Reward {formatTaka(v.reward)}
                    {done ? ' · Watched' : ''}
                  </div>
                </div>
                <div className="row-actions">
                  <Button
                    tone="navy"
                    className="btn-sm"
                    onClick={() => window.open(v.url, '_blank', 'noopener,noreferrer')}
                  >
                    Watch
                  </Button>
                  {done ? (
                    <span className="small muted">Reward pending</span>
                  ) : (
                    <Button
                      tone="green"
                      className="btn-sm"
                      disabled={busyId === v.id}
                      onClick={() => void markWatched(v)}
                    >
                      {busyId === v.id ? 'Saving…' : 'Mark watched'}
                    </Button>
                  )}
                </div>
              </div>
            )
          })
        )}
        <p className="small muted mt">
          Watch a video to the end, then press “Mark watched”. The reward is credited by the
          money service after admin review — it is not paid instantly.
        </p>
      </Card>
      ) : null}

      {publisher ? (
      <Card className="mt">
        <h3>📹 My posted videos</h3>
        {myVideos.length === 0 ? (
          <EmptyState title="🎥 You have not posted any videos" body="Use “+ Post a video” above." />
        ) : (
          myVideos.map((v) => (
            <div key={v.id} className="list-row">
              <div className="list-row-main">
                <div className="list-row-title">{v.title}</div>
                <div className="list-row-sub">
                  Fee {formatTaka(v.fee)} · {formatDate(v.created_at)}
                  {v.status === 'active'
                    ? ' · Live for workers 🌍'
                    : v.status === 'pending'
                      ? ' · Waiting for admin approval ⏳'
                      : ' · Not approved'}
                </div>
              </div>
              {statusBadge(v.status)}
              {v.status === 'pending' ? (
                <Button
                  tone="danger"
                  className="btn-sm"
                  disabled={busyId === v.id}
                  onClick={() => void cancelVideo(v)}
                >
                  Cancel
                </Button>
              ) : null}
            </div>
          ))
        )}
      </Card>
      ) : null}

      {!publisher ? (
      <Card className="mt">
        <h3>🌍 Community videos</h3>
        {community.length === 0 ? (
          <EmptyState title="🌍 No community videos yet" body="Videos approved by the admin will appear here." />
        ) : (
          community.map((v) => (
            <div key={v.id} className="list-row">
              <span className="list-row-ico">
                <Icon3D icon={Play} tone="gold" size="sm" />
              </span>
              <div className="list-row-main">
                <div className="list-row-title">{v.title}</div>
                <div className="list-row-sub">{formatDate(v.created_at)}</div>
              </div>
              <Button
                tone="navy"
                className="btn-sm"
                onClick={() => window.open(v.link, '_blank', 'noopener,noreferrer')}
              >
                Watch
              </Button>
            </div>
          ))
        )}
        <p className="small muted mt">Community videos carry no reward — they are for watching only.</p>
      </Card>
      ) : null}
    </div>
  )
}
