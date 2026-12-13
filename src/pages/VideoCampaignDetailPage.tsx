// VideoCampaignDetailPage — /videos/:id full detail: guideline (incl.
// VPN), step-by-step how to work, publisher profile, Open video and
// proof upload. Card click on Videos page lands here.
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, BadgeCheck, Camera, Check, ImagePlus, Link2, ListChecks, Play, Search, ShieldCheck, Users, Wallet } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useLiveTick } from '../lib/liveSync'
import { showInterstitialAd } from '../services/admob.service'
import { ActionBadges, CAMPAIGN_ACTIONS, PlatformIcon, VpnBadge, campaignOpenLabel, compressProof } from '../components/VideoCampaigns'
import type { VideoCampaign, VideoCampaignSubmission } from '../lib/types'
import { Avatar, Button, Card, EmptyState, Icon3D, Notice, Spinner, formatDate, formatTaka, statusBadge } from '../components/ui'

interface PublisherInfo { display_name: string | null; avatar_url: string | null; is_verified: boolean | null; created_at: string | null }

export function VideoCampaignDetailPage() {
  const { id } = useParams<{ id: string }>()
  const { user } = useAuth()
  const navigate = useNavigate()
  const liveTick = useLiveTick()
  const [campaign, setCampaign] = useState<VideoCampaign | null>(null)
  const [publisher, setPublisher] = useState<PublisherInfo | null>(null)
  const [mine, setMine] = useState<VideoCampaignSubmission | null>(null)
  const [files, setFiles] = useState<(File | null)[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')

  useEffect(() => {
    if (!id || !user) return
    let cancelled = false
    ;(async () => {
      const [cRes, sRes, pRes] = await Promise.all([
        supabase.from('video_campaigns').select('*').eq('id', id).maybeSingle(),
        supabase.from('video_campaign_submissions').select('*').eq('campaign_id', id).eq('worker_id', user.id).maybeSingle(),
        supabase.rpc('campaign_publisher', { p_campaign_id: id }),
      ])
      if (cancelled) return
      const c = (cRes.data ?? null) as VideoCampaign | null
      setCampaign(c)
      setMine((sRes.data ?? null) as VideoCampaignSubmission | null)
      const pub = pRes.data as { ok?: boolean; publisher?: PublisherInfo } | null
      if (pub?.ok && pub.publisher) setPublisher(pub.publisher)
      if (c) setFiles((prev) => (prev.length === c.proof_images ? prev : Array.from({ length: c.proof_images }, () => null)))
      setLoading(false)
    })()
    return () => { cancelled = true }
  }, [id, user, liveTick])

  if (loading) return <Spinner />
  if (!campaign) {
    return (
      <div className="page"><Card>
        <EmptyState title="Campaign not found" body="This video campaign may have ended."
          action={<Link to="/videos"><Button>Back to videos</Button></Link>} />
      </Card></div>
    )
  }

  const qty = campaign.quantity ?? 0
  const done = campaign.completed_count ?? 0
  const remaining = Math.max(0, qty - done)
  const pct = qty > 0 ? Math.min(100, Math.round((done / qty) * 100)) : 0
  const actions = campaign.required_actions ?? []
  const isOwn = user?.id === campaign.publisher_id
  const actionLabels = actions.map((t) => CAMPAIGN_ACTIONS.find((a) => a.type === t)?.label ?? t)

  const submitProof = async () => {
    if (!user) return
    if (files.length !== campaign.proof_images || files.some((f) => !f)) {
      setError(`Upload exactly ${campaign.proof_images} proof ${campaign.proof_images === 1 ? 'image' : 'images'} to submit.`)
      return
    }
    setError(''); setMsg(''); setBusy(true)
    const urls: string[] = []
    for (let i = 0; i < files.length; i++) {
      const file = await compressProof(files[i] as File)
      const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg'
      const path = `${user.id}/${campaign.id}-${i + 1}-${Date.now()}.${ext}`
      const { error: upErr } = await supabase.storage.from('proof-images').upload(path, file, {
        contentType: file.type || 'image/jpeg', upsert: false,
      })
      if (upErr) { setBusy(false); setError(`Proof image ${i + 1} upload failed: ${upErr.message}`); return }
      urls.push(supabase.storage.from('proof-images').getPublicUrl(path).data.publicUrl)
    }
    const { data, error: insErr } = await supabase.from('video_campaign_submissions').insert({
      campaign_id: campaign.id, worker_id: user.id, worker_email: user.email ?? null,
      action_type: 'all', reward: Number(campaign.reward_per_task ?? 0),
      proof_urls: urls, status: 'pending',
    }).select('*').maybeSingle()
    setBusy(false)
    if (insErr) {
      setError(insErr.message.includes('duplicate') || insErr.message.includes('unique')
        ? 'You already submitted proof for this campaign.' : insErr.message)
      return
    }
    setMine((data ?? null) as VideoCampaignSubmission | null)
    setMsg('Proof submitted! The publisher will review it — you get paid on approval.')
    showInterstitialAd()
  }

  return (
    <div className="page vc-detail">
      <button type="button" className="vc-back" onClick={() => navigate('/videos')}>
        <ArrowLeft size={17} strokeWidth={2.6} /> Videos
      </button>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {msg ? <Notice tone="ok">{msg}</Notice> : null}

      <Card className="vc-detail-hero">
        <div className="vc-job-top">
          <span className="vc-job-logo"><PlatformIcon platform={campaign.platform} size="lg" /></span>
          <div className="vc-job-main">
            <div className="vc-detail-title">{campaign.title}</div>
            <div className="vc-job-reward">{formatTaka(campaign.reward_per_task ?? 0)}</div>
            <div className="vc-job-meta">{campaign.platform} · {formatDate(campaign.created_at)}</div>
          </div>
          {statusBadge(campaign.status)}
        </div>
        <div className="vc-job-chips">
          <VpnBadge required={campaign.vpn_required} note={campaign.vpn_note} />
          <ActionBadges actions={actions} />
        </div>
        <div className="vc-job-progress">
          <span>{done} OF {qty} completed</span>
          <span className="job-progress-bar"><span className="job-progress-fill" style={{ width: `${pct}%` }} /></span>
          <span>{remaining} slots left</span>
        </div>
        <div className="vc-detail-stats">
          <div><Icon3D icon={Wallet} tone="green" size="sm" /><span><strong>{formatTaka(campaign.reward_per_task ?? 0)}</strong><small>Reward</small></span></div>
          <div><Icon3D icon={Users} tone="blue" size="sm" /><span><strong>{remaining}</strong><small>Slots left</small></span></div>
          <div><Icon3D icon={Camera} tone="violet" size="sm" /><span><strong>{campaign.proof_images}</strong><small>Proof images</small></span></div>
        </div>
      </Card>

      {campaign.description ? (
        <Card className="mt">
          <h3 className="h-ico"><Icon3D icon={Link2} tone="blue" size="sm" /> Publisher description</h3>
          <p className="vc-description-text">{campaign.description}</p>
        </Card>
      ) : null}

      <Card className="mt">
        <h3 className="h-ico"><Icon3D icon={ListChecks} tone="teal" size="sm" /> How to work</h3>
        <ol className="vc-steps">
          {campaign.vpn_required ? (
            <li><strong>Turn on VPN{campaign.vpn_note ? ` — ${campaign.vpn_note}` : ''}.</strong> Do the full task with the VPN on.</li>
          ) : (
            <li><strong>No VPN needed.</strong> Work normally from your own connection.</li>
          )}
          {campaign.link ? (
            <li>Tap <strong>{campaignOpenLabel(campaign.platform, actions)}</strong> below — it will open in {campaign.platform}.</li>
          ) : (
            <li><strong>Search it yourself:</strong> open {campaign.platform} and search for <strong>“{campaign.title}”</strong>{campaign.description ? <> — follow the publisher description above</> : null}.</li>
          )}
          <li>Do all actions together: <strong>{actionLabels.join(' + ') || 'View'}</strong>.</li>
          <li>Take <strong>{campaign.proof_images} screenshot{campaign.proof_images === 1 ? '' : 's'}</strong> clearly showing the completed actions.</li>
          <li>Upload the proof here and submit. The publisher reviews it — <strong>{formatTaka(campaign.reward_per_task ?? 0)}</strong> is paid to your Earning balance on approval.</li>
        </ol>
        <div className={campaign.vpn_required ? 'vc-guideline vc-guideline-vpn' : 'vc-guideline'}>
          <ShieldCheck size={18} strokeWidth={2.4} />
          <span>{campaign.vpn_required
            ? <>VPN is <strong>required</strong> for this task{campaign.vpn_note ? <> — {campaign.vpn_note}</> : null}. Without VPN your proof may be rejected.</>
            : <>VPN is <strong>not required</strong> for this task.</>}</span>
        </div>
      </Card>

      <Card className="mt vc-publisher-card">
        <Avatar name={publisher?.display_name ?? 'Publisher'} imageUrl={publisher?.avatar_url} size="lg" verified={!!publisher?.is_verified} />
        <div className="vc-job-main">
          <div className="vc-publisher-name">
            {publisher?.display_name || 'TazUp publisher'}
            {publisher?.is_verified ? <BadgeCheck size={17} className="vc-verified-ico" /> : null}
          </div>
          <div className="vc-job-meta">Publisher{publisher?.created_at ? ` · Member since ${formatDate(publisher.created_at)}` : ''}</div>
        </div>
      </Card>

      <Card className="mt">
        {campaign.link ? (
          <Button tone="navy" block onClick={() => window.open(campaign.link as string, '_blank', 'noopener,noreferrer')}>
            <Play size={17} className="inline-ico" /> {campaignOpenLabel(campaign.platform, actions)}
          </Button>
        ) : (
          <div className="vc-guideline">
            <Search size={18} strokeWidth={2.4} />
            <span>No link for this task — search <strong>“{campaign.title}”</strong> on {campaign.platform} yourself{campaign.description ? <> and follow the publisher description above</> : null}, then upload your proof below.</span>
          </div>
        )}
        {isOwn ? (
          <p className="small muted vc-detail-note">This is your own campaign — workers complete it from their accounts.</p>
        ) : mine ? (
          <p className="small vc-detail-note">Your proof: {statusBadge(mine.status)}
            {mine.status === 'pending' ? ' waiting for publisher review' : ''}
            {mine.status === 'approved' ? ` — ${formatTaka(mine.reward)} paid` : ''}
            {mine.status === 'rejected' ? ' — rejected by the publisher' : ''}</p>
        ) : remaining <= 0 ? (
          <p className="small muted vc-detail-note">Full — no slots left.</p>
        ) : (
          <div className="proof-upload-box">
            <p className="small muted">
              Upload exactly {campaign.proof_images} proof {campaign.proof_images === 1 ? 'image' : 'images'}.
              Submit unlocks when {campaign.proof_images === 1 ? 'the image is' : 'all images are'} added.
            </p>
            <div className="proof-slots">
              {files.map((file, i) => (
                <label key={i} className="proof-slot vc-proof-slot">
                  {file ? <img src={URL.createObjectURL(file)} alt={`Proof ${i + 1} preview`} />
                    : <span className="proof-slot-empty"><ImagePlus size={22} strokeWidth={2.2} />Image {i + 1}</span>}
                  <input type="file" accept="image/*" hidden
                    onChange={(e) => {
                      const f = e.target.files?.[0] ?? null
                      setFiles((prev) => prev.map((x, j) => (j === i ? f : x)))
                    }} />
                </label>
              ))}
            </div>
            <Button tone="green" block disabled={busy || files.some((f) => !f)} onClick={() => void submitProof()}>
              {busy ? 'Submitting…'
                : files.some((f) => !f)
                  ? `Add ${files.filter((f) => !f).length} more image${files.filter((f) => !f).length === 1 ? '' : 's'}`
                  : <><Check size={16} className="inline-ico" /> Submit proof &amp; earn {formatTaka(campaign.reward_per_task ?? 0)}</>}
            </Button>
          </div>
        )}
      </Card>
    </div>
  )
}
