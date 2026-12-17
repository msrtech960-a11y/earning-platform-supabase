// ---------------------------------------------------------------------------
// VideoCampaigns — Publisher video campaigns v2 (migration 0010).
//
// ONE combined task: publisher selects ONE platform, clicks any of that
// platform's actions (e.g. YouTube Subscribe, Facebook Follow), and the
// worker does ALL selected actions
// together in a single task. ONE reward per task, ONE quantity. Proof
// images: publisher types 1-5; the worker must upload
// exactly that many or cannot submit.
//
// The proof charge is a hidden platform fee included in the total cost
// server-side. It is NEVER shown here — users see reward per task,
// quantity and TOTAL cost only. The live total comes from the
// preview_video_campaign_total RPC (returns the total and nothing else);
// create_video_campaign recomputes and deducts upfront.
//
// On approval the proof images are DELETED from storage immediately
// (delete objects first, then approve RPC clears proof_urls), so storage
// stays small however many tasks complete.
// ---------------------------------------------------------------------------
import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveTick } from '../lib/liveSync'
import type { CSSProperties, FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { ArrowDownNarrowWide, ArrowUpNarrowWide, BadgeCheck, BellPlus, BookOpen, Bug, CalendarCheck2, CircleHelp, Gift, Heart, MessageSquareHeart, Scale, ShoppingCart, Sparkles, ChevronDown, Clock3, Download, History, Link2, Pencil, Bookmark, Check, Eye, Globe, ImagePlus, Megaphone, MessageCircle, Minus, MousePointerClick, PenLine, Plus, ReceiptText, Repeat2, Rocket, SquarePlay, Share2, ShieldCheck, ShieldOff, Search, Smartphone, Star, Target, Timer, ClipboardList, ThumbsUp, Trash2, TriangleAlert, UserPlus, UserRoundCheck, UserRoundPlus, Wallet, X } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { ProofThumbs } from './ProofImageViewer'
import { CampaignImagePicker } from './CampaignImagePicker'
import { DeviceBadge, DeviceTargetPicker, rowDeviceTarget } from './DeviceTarget'
import type { DeviceTarget } from './DeviceTarget'
import type { CampaignImageState } from './CampaignImagePicker'
import { deleteCampaignImage, uploadCampaignImage } from '../lib/campaignImage'
import { compressImageTo100KB } from '../lib/compressImage'
import { useAuth } from '../lib/auth'
import { fetchWallet } from '../lib/data'
import type {
  VideoCampaign,
  VideoCampaignActionType,
  VideoCampaignPlatform,
  VideoCampaignSubmission,
} from '../lib/types'
import {
  Button,
  Card,
  ConfirmSheet,
  Icon3D,
  EmptyState,
  Field,
  Notice,
  Spinner,
  TextInput,
  formatDate,
  formatTaka,
  statusBadge,
} from './ui'

export const CAMPAIGN_PLATFORMS: { name: VideoCampaignPlatform }[] = [
  { name: 'YouTube' }, { name: 'Facebook' }, { name: 'TikTok' }, { name: 'Instagram' },
  { name: 'X (Twitter)' }, { name: 'Telegram' }, { name: 'WhatsApp' }, { name: 'Snapchat' },
  { name: 'LinkedIn' }, { name: 'Pinterest' }, { name: 'Reddit' }, { name: 'Threads' },
  { name: 'Discord' }, { name: 'Twitch' }, { name: 'Bluesky' }, { name: 'Other' },
]

export const CAMPAIGN_ACTIONS: { type: VideoCampaignActionType; label: string; icon: LucideIcon; tone: 'violet' | 'rose' | 'teal' | 'amber' | 'red' | 'blue' | 'green' | 'navy'; hint: string }[] = [
  { type: 'view', label: 'View', icon: Eye, tone: 'violet', hint: 'Watch / open it' },
  { type: 'like', label: 'Like', icon: ThumbsUp, tone: 'rose', hint: 'Like the post' },
  { type: 'comment', label: 'Comment', icon: MessageCircle, tone: 'teal', hint: 'Write a comment' },
  { type: 'share', label: 'Share', icon: Share2, tone: 'amber', hint: 'Share it' },
  { type: 'subscribe', label: 'Subscribe', icon: BellPlus, tone: 'red', hint: 'Subscribe to the channel' },
  { type: 'watch_ads', label: 'Watch Ads', icon: SquarePlay, tone: 'amber', hint: 'Watch the ads in the video' },
  { type: 'follow', label: 'Follow', icon: UserPlus, tone: 'blue', hint: 'Follow the account / page' },
  { type: 'repost', label: 'Repost', icon: Repeat2, tone: 'green', hint: 'Repost the post' },
  { type: 'join', label: 'Join', icon: UserRoundPlus, tone: 'teal', hint: 'Join the group / channel' },
  { type: 'save', label: 'Save', icon: Bookmark, tone: 'navy', hint: 'Save the pin / post' },
  { type: 'click', label: 'Click', icon: MousePointerClick, tone: 'blue', hint: 'Open / click the link' },
  { type: 'visit', label: 'Visit website', icon: Globe, tone: 'teal', hint: 'Open the website' },
  { type: 'signup', label: 'Sign up', icon: UserRoundCheck, tone: 'green', hint: 'Create an account' },
  { type: 'download', label: 'Download app', icon: Download, tone: 'blue', hint: 'Download the app' },
  { type: 'install', label: 'Install app', icon: Smartphone, tone: 'violet', hint: 'Install & open the app' },
  { type: 'rate', label: 'Rate app', icon: Star, tone: 'amber', hint: 'Give a star rating' },
  { type: 'review', label: 'Write review', icon: PenLine, tone: 'rose', hint: 'Write a review' },
  { type: 'stay', label: 'Stay on site', icon: Timer, tone: 'amber', hint: 'Stay for the given seconds' },
  { type: 'boost', label: 'Boost link', icon: Rocket, tone: 'violet', hint: 'Open & boost the link' },
  { type: 'ad', label: 'Ad link', icon: Megaphone, tone: 'rose', hint: 'Open the ad link' },
  { type: 'search', label: 'Search & click', icon: Search, tone: 'blue', hint: 'Search, then click the result' },
  { type: 'form', label: 'Fill form', icon: ClipboardList, tone: 'teal', hint: 'Fill & submit the form' },
  { type: 'test', label: 'Test it', icon: Bug, tone: 'violet', hint: 'Test the app / website' },
  { type: 'feedback', label: 'Give feedback', icon: MessageSquareHeart, tone: 'rose', hint: 'Share honest feedback' },
  { type: 'wishlist', label: 'Add to wishlist', icon: Heart, tone: 'rose', hint: 'Save it to wishlist' },
  { type: 'cart', label: 'Add to cart', icon: ShoppingCart, tone: 'amber', hint: 'Add the product to cart' },
  { type: 'claim', label: 'Claim offer', icon: Gift, tone: 'green', hint: 'Claim the offer / coupon' },
  { type: 'quiz', label: 'Play quiz', icon: CircleHelp, tone: 'blue', hint: 'Answer the quiz questions' },
  { type: 'read', label: 'Read article', icon: BookOpen, tone: 'teal', hint: 'Read the article / blog' },
  { type: 'trial', label: 'Start free trial', icon: Sparkles, tone: 'amber', hint: 'Start the free trial' },
  { type: 'attend', label: 'Attend / join', icon: CalendarCheck2, tone: 'navy', hint: 'Register & attend online' },
  { type: 'verify', label: 'Verify account', icon: BadgeCheck, tone: 'green', hint: 'Verify email / account' },
  { type: 'compare', label: 'Compare / check', icon: Scale, tone: 'blue', hint: 'Compare price / details' },
]

/** Actions each platform really has — publisher only sees these. */
export const PLATFORM_ACTIONS: Record<VideoCampaignPlatform, VideoCampaignActionType[]> = {
  YouTube: ['view', 'like', 'comment', 'subscribe', 'watch_ads'],
  Facebook: ['view', 'like', 'comment', 'share', 'follow', 'watch_ads'],
  TikTok: ['view', 'like', 'comment', 'share', 'follow', 'watch_ads'],
  Instagram: ['view', 'like', 'comment', 'share', 'follow', 'watch_ads'],
  'X (Twitter)': ['view', 'like', 'comment', 'repost', 'follow', 'watch_ads'],
  Telegram: ['view', 'join', 'share'],
  WhatsApp: ['join', 'share'],
  Snapchat: ['view', 'follow', 'share'],
  LinkedIn: ['view', 'like', 'comment', 'share', 'follow'],
  Pinterest: ['view', 'save', 'share', 'follow'],
  Reddit: ['view', 'like', 'comment', 'share', 'join'],
  Threads: ['view', 'like', 'comment', 'repost', 'follow'],
  Discord: ['view', 'join', 'share'],
  Twitch: ['view', 'comment', 'share', 'follow', 'watch_ads'],
  Bluesky: ['view', 'like', 'comment', 'repost', 'follow'],
  Website: ['visit', 'signup', 'download', 'install', 'rate', 'review', 'click', 'comment', 'share'],
  Other: ['view', 'like', 'comment', 'share', 'follow'],
}

export function actionsForPlatform(platform: string) {
  const allowed = PLATFORM_ACTIONS[platform as VideoCampaignPlatform] ?? PLATFORM_ACTIONS.Other
  return CAMPAIGN_ACTIONS.filter((a) => allowed.includes(a.type))
}

/** Link field label depends on the selected actions: Subscribe-only asks
 *  for the channel link, Follow-only for the page/profile link, Join-only
 *  for the group/channel link; anything with View/Like/Comment/mixed
 *  asks for the video/post link. */
export function campaignLinkLabel(platform: string, actions: string[]): string {
  if (actions.length === 1 && actions[0] === 'subscribe') return 'YouTube channel link'
  if (actions.length === 1 && actions[0] === 'follow') {
    return platform === 'Facebook' ? 'Facebook page / profile link' : `${platform} profile link`
  }
  if (actions.length === 1 && actions[0] === 'join') return `${platform} group / channel link`
  if (platform === 'Website') return 'Website link'
  return 'Video link'
}

export function campaignOpenLabel(platform: string, actions: string[]): string {
  if (actions.length === 1 && actions[0] === 'subscribe') return 'Open channel'
  if (actions.length === 1 && actions[0] === 'follow') return platform === 'Facebook' ? 'Open page' : 'Open profile'
  if (actions.length === 1 && actions[0] === 'join') return 'Open group / channel'
  if (platform === 'Website') return 'Open website'
  return 'Open video'
}

/** Clear VPN status pill — always fully visible inside the card. */
export function VpnBadge({ required, note }: { required?: boolean | null; note?: string | null }) {
  return required ? (
    <span className="vc-vpn-chip vc-vpn-chip-on">
      <ShieldCheck size={14} strokeWidth={2.7} /> VPN required{note ? `: ${note}` : ''}
    </span>
  ) : (
    <span className="vc-vpn-chip vc-vpn-chip-off">
      <ShieldOff size={14} strokeWidth={2.5} /> No VPN
    </span>
  )
}

function actionMeta(type: string) {
  return CAMPAIGN_ACTIONS.find((a) => a.type === type) ?? CAMPAIGN_ACTIONS[0]
}


const PLATFORM_SLUGS: Record<string, string> = {
  YouTube: 'youtube',
  Facebook: 'facebook',
  TikTok: 'tiktok',
  Instagram: 'instagram',
  'X (Twitter)': 'x',
  Telegram: 'telegram',
  WhatsApp: 'whatsapp',
  Snapchat: 'snapchat',
  LinkedIn: 'linkedin',
  Pinterest: 'pinterest',
  Reddit: 'reddit',
  Threads: 'threads',
  Discord: 'discord',
  Twitch: 'twitch',
  Bluesky: 'bluesky',
  Website: 'website',
  Other: 'other',
}

export function platformSlug(name: string): string {
  return PLATFORM_SLUGS[name] ?? 'other'
}

const PLATFORM_IMG_BASE =
  'https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/platforms'

/** Platform PNG logo with gradient-tile fallback if the image fails to load. */
const NEW_PLATFORM_TILES: Record<string, { bg: string; glyph: string }> = {
  Reddit: { bg: 'linear-gradient(145deg,#ff7a3d,#ff4500)', glyph: 'R' },
  Threads: { bg: 'linear-gradient(145deg,#3a3a3a,#000)', glyph: '@' },
  Discord: { bg: 'linear-gradient(145deg,#7b8cff,#5865f2)', glyph: 'D' },
  Twitch: { bg: 'linear-gradient(145deg,#a970ff,#772ce8)', glyph: 'T' },
  Bluesky: { bg: 'linear-gradient(145deg,#4db2ff,#0f7bff)', glyph: 'B' },
}

export function PlatformIcon({
  platform,
  size = 'md',
}: {
  platform: string
  size?: 'sm' | 'md' | 'lg'
}) {
  const [failed, setFailed] = useState(false)
  const tile = NEW_PLATFORM_TILES[platform]
  if (tile) {
    return (
      <span
        className={`platform-icon platform-icon-${size} platform-icon-new`}
        style={{ background: tile.bg }}
        aria-hidden="true"
      >
        {tile.glyph}
      </span>
    )
  }
  if (failed) {
    return (
      <span className={`platform-icon platform-icon-${size} platform-icon-fallback`} aria-hidden="true">
        <Globe size={size === 'lg' ? 26 : size === 'md' ? 20 : 16} strokeWidth={2.2} />
      </span>
    )
  }
  return (
    <img
      className={`platform-icon platform-icon-${size}`}
      src={`${PLATFORM_IMG_BASE}/${platformSlug(platform)}.png`}
      alt={platform}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  )
}

interface RpcResult {
  ok: boolean
  reason?: string
  [key: string]: unknown
}

/** Storage object path inside the proof-images bucket, from a public URL. */
function proofPathFromUrl(url: string): string | null {
  const marker = '/proof-images/'
  const idx = url.indexOf(marker)
  if (idx < 0) return null
  const path = url.slice(idx + marker.length).split('?')[0]
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}

export function ActionBadges({ actions }: { actions: string[] | null | undefined }) {
  if (!actions || actions.length === 0) return null
  return (
    <span className="vc-action-badges">
      {actions.map((t) => {
        const meta = actionMeta(t)
        return (
          <span key={t} className={`vc-action-badge vc-action-badge-${t}`}>
            <meta.icon size={14} strokeWidth={2.4} /> {meta.label}
          </span>
        )
      })}
    </span>
  )
}

export type WatchMinutes = number | null
export const WATCH_OPTIONS: { value: WatchMinutes; label: string }[] = [
  { value: null, label: 'No limit' },
  { value: 1, label: '1 min' },
  { value: 2, label: '2 min' },
  { value: 3, label: '3 min' },
  { value: 5, label: '5 min' },
  { value: 10, label: '10 min' },
  { value: 0, label: 'Full video' },
]
export function watchLabel(minutes: number | null | undefined): string | null {
  if (minutes === null || minutes === undefined) return null
  return minutes === 0 ? 'Watch full video' : `Watch ${minutes} min`
}
export function WatchBadge({ row }: { row: { watch_minutes?: number | null } }) {
  const label = watchLabel(row.watch_minutes)
  if (!label) return null
  return (
    <span className="vc-vpn-chip watch-chip">
      <Timer size={14} strokeWidth={2.7} /> {label}
    </span>
  )
}
export function WatchDurationPicker({ value, onChange }: {
  value: WatchMinutes
  onChange: (v: WatchMinutes) => void
}) {
  return (
    <div className="watch-picker">
      <div className="chip-row" role="radiogroup" aria-label="Watch duration">
        {WATCH_OPTIONS.map((o) => (
          <button key={o.label} type="button" role="radio" aria-checked={value === o.value}
            className={`chip${value === o.value ? ' chip-active' : ''}`}
            onClick={() => onChange(o.value)}>
            <Timer size={14} className="inline-ico" /> {o.label}
          </button>
        ))}
      </div>
      {value !== null ? (
        <div className="conn-preview"><span>Worker will see</span><WatchBadge row={{ watch_minutes: value }} /></div>
      ) : null}
    </div>
  )
}
async function saveWatchMinutes(campaignId: string, minutes: WatchMinutes): Promise<string> {
  const { data, error } = await supabase.rpc('set_watch_minutes', {
    p_campaign_id: campaignId,
    p_minutes: minutes,
  })
  if (error) return 'Watch duration is not active yet — migration 0058 must be run first.'
  const result = data as RpcResult | null
  return result?.ok ? '' : `Watch duration could not be saved (${result?.reason ?? 'unknown error'}).`
}

export function VideoCampaigns({ publisher }: { publisher: boolean }) {
  return publisher ? <PublisherCampaigns /> : <WorkerCampaigns />
}

// ===========================================================================
// Publisher: create form + my campaigns + submission review
// ===========================================================================
function PublisherCampaigns() {
  const { user } = useAuth()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')
  const [balance, setBalance] = useState(0)
  const [campaigns, setCampaigns] = useState<VideoCampaign[]>([])
  const [submissions, setSubmissions] = useState<VideoCampaignSubmission[]>([])
  const [busy, setBusy] = useState(false)
  const [busyId, setBusyId] = useState('')
  const [editingId, setEditingId] = useState('')
  const [deleting, setDeleting] = useState<VideoCampaign | null>(null)
  const [deleteBusy, setDeleteBusy] = useState(false)

  // Form state
  const [platform, setPlatform] = useState<VideoCampaignPlatform>('YouTube')
  const [selected, setSelected] = useState<Record<VideoCampaignActionType, boolean>>({
    view: true, like: false, comment: false, share: false, subscribe: false,
    follow: false, repost: false, join: false, save: false, click: false,
    visit: false, signup: false, download: false, install: false, rate: false, review: false,
    stay: false, boost: false, ad: false, search: false, form: false,
    test: false, feedback: false, wishlist: false, cart: false, claim: false, quiz: false,
    read: false, trial: false, attend: false, verify: false, compare: false, watch_ads: false,
  })
  const [title, setTitle] = useState('')
  const [link, setLink] = useState('')
  const [addLink, setAddLink] = useState(true)
  const [description, setDescription] = useState('')
  const [reward, setReward] = useState('')
  const [quantity, setQuantity] = useState('')
  const [proofImages, setProofImages] = useState(1)
  const [vpnRequired, setVpnRequired] = useState(false)
  const [vpnNote, setVpnNote] = useState('')
  const [deviceTarget, setDeviceTarget] = useState<DeviceTarget>('both')
  const [watchMinutes, setWatchMinutes] = useState<WatchMinutes>(null)
  const [imageState, setImageState] = useState<CampaignImageState>({ file: null, removed: false })

  // Live total from the server (total only — proof fee stays hidden).
  const [totalCost, setTotalCost] = useState<number | null>(null)
  const [totalLoading, setTotalLoading] = useState(false)
  const previewSeq = useRef(0)

  const rewardNum = Math.round((Number(reward) || 0) * 1000) / 1000
  const quantityNum = Math.floor(Number(quantity) || 0)
  const availableActions = useMemo(() => actionsForPlatform(platform), [platform])
  const selectedActions = useMemo(
    () => availableActions.filter((a) => selected[a.type]).map((a) => a.type),
    [availableActions, selected],
  )
  const insufficient = totalCost !== null && totalCost > 0 && totalCost > balance

  const load = async () => {
    if (!user) return
    const [wallet, campRes] = await Promise.all([
      fetchWallet(user.id),
      supabase
        .from('video_campaigns')
        .select('*')
        .eq('publisher_id', user.id)
        .order('created_at', { ascending: false }),
    ])
    setBalance(Number(wallet?.publisher_balance ?? wallet?.balance ?? 0))
    if (campRes.error) {
      setError(campRes.error.message)
      setLoading(false)
      return
    }
    // Deleted (cancelled) campaigns are gone from My campaigns; the
    // row only remains server-side for transaction history.
    const camps = ((campRes.data ?? []) as VideoCampaign[]).filter((c) => c.status !== 'cancelled')
    setCampaigns(camps)
    if (camps.length > 0) {
      const { data: subData } = await supabase
        .from('video_campaign_submissions')
        .select('*')
        .in(
          'campaign_id',
          camps.map((c) => c.id),
        )
        .order('created_at', { ascending: false })
      setSubmissions((subData ?? []) as VideoCampaignSubmission[])
    } else {
      setSubmissions([])
    }
    setLoading(false)
  }

  const liveTick = useLiveTick(5000)
  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, liveTick])

  // Debounced live total preview (server returns total only).
  useEffect(() => {
    if (!(rewardNum > 0) || quantityNum < 1 || proofImages < 1 || proofImages > 5) {
      setTotalCost(null)
      setTotalLoading(false)
      return
    }
    const seq = ++previewSeq.current
    if (totalCost === null) setTotalLoading(true)
    const timer = window.setTimeout(() => {
      void (async () => {
        const { data, error: rpcErr } = await supabase.rpc('preview_video_campaign_total', {
          p_reward: rewardNum,
          p_quantity: quantityNum,
          p_proof_images: proofImages,
        })
        if (previewSeq.current !== seq) return
        setTotalLoading(false)
        const result = data as RpcResult | null
        if (rpcErr || !result?.ok) {
          setTotalCost(null)
          return
        }
        setTotalCost(Number(result.total_cost ?? 0))
      })()
    }, 400)
    return () => window.clearTimeout(timer)
  }, [rewardNum, quantityNum, proofImages, liveTick])

  const createCampaign = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setMsg('')
    if (selectedActions.length === 0) {
      return setError(`Select at least one ${platform} action.`)
    }
    if (!title.trim()) return setError('Enter the title.')
    if (addLink && !link.trim().startsWith('http')) {
      return setError(`${campaignLinkLabel(platform, selectedActions)} must start with http:// or https:// — or turn off Add link.`)
    }
    if (!addLink && !description.trim()) {
      return setError('Without a link, write a description so workers can search and find it themselves.')
    }
    if (!(rewardNum > 0)) return setError('Enter the reward per task (Tk).')
    if (quantityNum < 1) return setError('Enter how many tasks you want.')
    if (proofImages < 1 || proofImages > 5) return setError('Proof images must be between 1 and 5.')
    if (totalCost === null) {
      return setError('Total cost is still calculating — wait a moment and try again.')
    }
    if (insufficient) {
      return setError(
        `Insufficient balance: this campaign costs ${formatTaka(totalCost)} but your balance is ${formatTaka(balance)}. Deposit first, then create the campaign.`,
      )
    }
    setBusy(true)
    let imageUrl = ''
    if (imageState.file && user) {
      try {
        imageUrl = await uploadCampaignImage(user.id, imageState.file)
      } catch (e) {
        setBusy(false)
        return setError(e instanceof Error ? e.message : 'Image upload failed.')
      }
    }
    const baseParams = {
      p_platform: platform,
      p_title: title.trim(),
      p_link: addLink ? link.trim() : '',
      p_actions: selectedActions,
      p_reward: rewardNum,
      p_quantity: quantityNum,
      p_proof_images: proofImages,
    }
    let { data, error: rpcErr } = await supabase.rpc('create_video_campaign', {
      ...baseParams,
      p_vpn_required: vpnRequired,
      p_vpn_note: vpnRequired ? vpnNote.trim() : '',
      p_description: description.trim(),
      p_image_url: imageUrl,
      p_device_target: deviceTarget,
    })
    // Before migration 0044 the device param does not exist yet:
    // retry without it only when 'both' was picked (nothing is lost);
    // a mobile/computer pick must never silently become both.
    if (rpcErr && /p_device_target/i.test(rpcErr.message)) {
      if (deviceTarget !== 'both') {
        if (imageUrl) await deleteCampaignImage(imageUrl)
        setBusy(false)
        return setError('Device option is not active yet — migration 0044 must be run first.')
      }
      const retry = await supabase.rpc('create_video_campaign', {
        ...baseParams,
        p_vpn_required: vpnRequired,
        p_vpn_note: vpnRequired ? vpnNote.trim() : '',
        p_description: description.trim(),
        p_image_url: imageUrl,
      })
      data = retry.data; rpcErr = retry.error
    }
    // Before migration 0026 the description param does not exist yet:
    // retry the old signature only when a link is given and no
    // description would be lost (never silently drop either).
    if (rpcErr && addLink && !description.trim() && !imageUrl && /p_description|p_vpn|create_video_campaign|schema cache|function/i.test(rpcErr.message)) {
      const retry = await supabase.rpc('create_video_campaign', {
        ...baseParams,
        p_vpn_required: vpnRequired,
        p_vpn_note: vpnRequired ? vpnNote.trim() : '',
      })
      data = retry.data; rpcErr = retry.error
      if (rpcErr && !vpnRequired && /p_vpn|schema cache|function/i.test(rpcErr.message)) {
        const retry2 = await supabase.rpc('create_video_campaign', baseParams)
        data = retry2.data; rpcErr = retry2.error
      }
    } else if (rpcErr && imageUrl && /p_image_url|schema cache/i.test(rpcErr.message)) {
      await deleteCampaignImage(imageUrl)
      setBusy(false)
      return setError('Campaign image is not active yet — migration 0028 must be run first.')
    } else if (rpcErr && /p_description|schema cache/i.test(rpcErr.message)) {
      if (imageUrl) await deleteCampaignImage(imageUrl)
      setBusy(false)
      return setError('Optional link / description is not active yet — migration 0026 must be run first.')
    }
    setBusy(false)
    if (rpcErr) { if (imageUrl) await deleteCampaignImage(imageUrl); return setError(rpcErr.message) }
    const result = data as RpcResult | null
    if (!result?.ok && (result?.reason === 'invalid_action_type' || result?.reason === 'invalid_actions')) {
      return setError('This platform action is not active yet — migration 0057 must be run first.')
    }
    if (!result?.ok) {
      if (imageUrl) await deleteCampaignImage(imageUrl)
      if (result?.reason === 'insufficient_balance') {
        return setError(
          `Insufficient balance: this campaign costs ${formatTaka(Number(result.total_cost ?? totalCost))} but your balance is ${formatTaka(Number(result.balance ?? balance))}. Deposit first, then create the campaign.`,
        )
      }
      return setError(`Could not create the campaign (${result?.reason ?? 'unknown error'}).`)
    }
    let watchNote = ''
    if (watchMinutes !== null && result.campaign_id) {
      watchNote = await saveWatchMinutes(String(result.campaign_id), watchMinutes)
    }
    setMsg(
      `Campaign created and live for workers! ${formatTaka(Number(result.total_cost ?? totalCost))} was deducted from your balance.${watchNote ? ` ${watchNote}` : ''}`,
    )
    setTitle('')
    setLink('')
    setDescription('')
    setReward('')
    setQuantity('')
    setVpnRequired(false)
    setVpnNote('')
    setDeviceTarget('both')
    setWatchMinutes(null)
    setImageState({ file: null, removed: false })
    await load()
  }

  const review = async (sub: VideoCampaignSubmission, approve: boolean) => {
    setError('')
    setMsg('')
    setBusyId(sub.id)
    let deleteNote = ''
    if (approve) {
      // Delete the proof images from storage FIRST (the delete policy
      // matches pending submissions), then approve — approval clears
      // proof_urls. If deletion fails we still approve and say so.
      const paths = (sub.proof_urls ?? [])
        .map(proofPathFromUrl)
        .filter((p): p is string => Boolean(p))
      if (paths.length > 0) {
        const { error: delErr } = await supabase.storage.from('proof-images').remove(paths)
        deleteNote = delErr
          ? ' (Proof images could not be deleted from storage — please tell the admin.)'
          : 'Proof images deleted from storage'
      }
    }
    const { data, error: rpcErr } = await supabase.rpc(
      approve ? 'approve_video_submission' : 'reject_video_submission',
      { p_submission_id: sub.id },
    )
    setBusyId('')
    if (rpcErr) return setError(rpcErr.message)
    const result = data as RpcResult | null
    if (!result?.ok) {
      return setError(
        result?.reason === 'campaign_full'
          ? 'This campaign is already full — this submission cannot be approved.'
          : `Could not ${approve ? 'approve' : 'reject'} (${result?.reason ?? 'unknown error'}).`,
      )
    }
    setMsg(
      approve
        ? `Approved — ${formatTaka(Number(result.reward ?? sub.reward))} paid to the worker.${deleteNote}`
        : 'Submission rejected. The slot is free for another worker.',
    )
    await load()
  }

  // Remaining budget that comes back on delete (server computes the
  // same way in delete_video_campaign; proof fee itself never shown).
  const refundEstimate = (c: VideoCampaign) => {
    const unit = Number(c.reward_per_task ?? 0) + Number(c.proof_price ?? 0) * Number(c.proof_images ?? 0)
    return Math.max(Math.round((Number(c.total_cost ?? 0) - Math.round((c.completed_count ?? 0) * unit * 1000) / 1000) * 1000) / 1000, 0)
  }

  const deleteCampaign = async () => {
    if (!deleting) return
    setError('')
    setMsg('')
    setDeleteBusy(true)
    const { data, error: rpcErr } = await supabase.rpc('delete_video_campaign', {
      p_campaign_id: deleting.id,
    })
    setDeleteBusy(false)
    if (rpcErr) {
      setDeleting(null)
      return setError(/delete_video_campaign|schema cache|function/i.test(rpcErr.message)
        ? 'Delete is not active yet — migrations 0040 + 0041 must be run first.'
        : rpcErr.message)
    }
    const result = data as RpcResult | null
    if (!result?.ok) {
      setDeleting(null)
      return setError(
        result?.reason === 'pending_submissions'
          ? 'Delete with pending submissions is not active yet — migration 0058 must be run first.'
          : `Could not delete the campaign (${result?.reason ?? 'unknown error'}).`,
      )
    }
    if (deleting.image_url) void deleteCampaignImage(deleting.image_url)
    const refund = Number(result.refund ?? 0)
    setDeleting(null)
    setMsg(
      refund > 0
        ? `Campaign deleted. ${formatTaka(refund)} refunded to your Deposit balance.`
        : 'Campaign deleted.',
    )
    await load()
  }

  if (loading) return <Spinner small />

  const pendingSubs = submissions.filter((s) => s.status === 'pending')
  const reviewedSubs = submissions.filter((s) => s.status !== 'pending')
  const campaignById = new Map(campaigns.map((c) => [c.id, c]))

  return (
    <>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {msg ? <Notice tone="ok">{msg}</Notice> : null}

      <Card className="mt vc-create-card">
        <form onSubmit={createCampaign}>
          <div className="vc-step">
            <span className="vc-step-num">1</span>
            <span className="vc-step-title">Platform</span>
            <span className="vc-step-hint">select one</span>
          </div>
          <div className="chip-row" role="radiogroup" aria-label="Platform">
            {CAMPAIGN_PLATFORMS.map((p) => (
              <button
                key={p.name}
                type="button"
                role="radio"
                aria-checked={platform === p.name}
                className={`chip vc-platform-chip${platform === p.name ? ' chip-active' : ''}`}
                onClick={() => {
                  setPlatform(p.name)
                  const allowed = PLATFORM_ACTIONS[p.name]
                  setSelected((prev) => {
                    const next = { ...prev }
                    for (const a of CAMPAIGN_ACTIONS) if (!allowed.includes(a.type)) next[a.type] = false
                    if (!allowed.some((t) => next[t])) next[allowed[0]] = true
                    return next
                  })
                }}
              >
                <PlatformIcon platform={p.name} size="sm" /> {p.name}
              </button>
            ))}
          </div>

          <div className="vc-step">
            <span className="vc-step-num">2</span>
            <span className="vc-step-title">Actions</span>
            <span className="vc-step-hint">one or all — done together in one task</span>
          </div>
          <div className="vc-action-grid">
            {availableActions.map((a) => (
              <button
                key={a.type}
                type="button"
                aria-pressed={selected[a.type]}
                className={`vc-action-card vc-action-${a.type}${selected[a.type] ? ' vc-action-card-active' : ''}`}
                onClick={() => setSelected((prev) => ({ ...prev, [a.type]: !prev[a.type] }))}
              >
                <Icon3D icon={a.icon} tone={a.tone} size="md" className="vc-action-icon-tile" />
                <span className="vc-action-card-label">{a.label}</span>
                <span className="vc-action-card-hint">{a.hint}</span>
                {selected[a.type] ? <span className="vc-action-card-check" aria-hidden="true"><Check size={14} strokeWidth={3.2} /></span> : null}
              </button>
            ))}
          </div>

          <div className="vc-step conn-edit-step">
            <span className="vc-step-title">Watch duration</span>
            <span className="vc-step-hint">optional — how long the worker watches</span>
          </div>
          <WatchDurationPicker value={watchMinutes} onChange={setWatchMinutes} />

          <div className="vc-step">
            <span className="vc-step-num">3</span>
            <span className="vc-step-title">Title &amp; link</span>
            <span className="vc-step-hint">link optional</span>
          </div>
          <Field label="Title">
            <TextInput
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={selectedActions.length === 1 && selectedActions[0] === 'subscribe' ? 'Channel name' : 'Video / post title'}
              maxLength={200}
            />
          </Field>
          <div className="vc-vpn-box">
            <button type="button" role="switch" aria-checked={addLink}
              className={`vc-vpn-toggle${addLink ? ' vc-vpn-on' : ''}`}
              onClick={() => setAddLink((v) => !v)}>
              <span className="vc-vpn-toggle-text">
                <Icon3D icon={Link2} tone={addLink ? 'blue' : 'grey'} size="sm" />
                <span><strong>Add link</strong><small>{addLink ? campaignLinkLabel(platform, selectedActions) : 'No link — workers search it themselves'}</small></span>
              </span>
              <span className="vc-switch" aria-hidden="true"><span /></span>
            </button>
            {addLink ? (
              <Field label={campaignLinkLabel(platform, selectedActions)}>
                <TextInput
                  type="url"
                  value={link}
                  onChange={(e) => setLink(e.target.value)}
                  placeholder="https://…"
                />
              </Field>
            ) : null}
          </div>
          <Field label={addLink ? 'Description (optional)' : 'Description — how workers find it'}>
            <textarea
              className="input vc-description-input"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={addLink
                ? 'Guideline for workers — e.g. watch full video, comment nicely…'
                : 'e.g. Search YouTube for “channel name”, open the first channel, subscribe and screenshot…'}
              maxLength={2000}
              rows={3}
            />
          </Field>

          <CampaignImagePicker state={imageState} onChange={setImageState} />

          <div className="vc-step">
            <span className="vc-step-num">4</span>
            <span className="vc-step-title">Reward &amp; quantity</span>
          </div>
          <div className="campaign-action-inputs">
            <Field label="Reward per task (Tk)">
              <TextInput
                type="number"
                inputMode="decimal"
                min="0.001"
                step="0.001"
                value={reward}
                onChange={(e) => setReward(e.target.value)}
                placeholder="0.000"
              />
            </Field>
            <Field label="How many tasks?">
              <TextInput
                type="number"
                inputMode="numeric"
                min="1"
                step="1"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                placeholder="0"
              />
            </Field>
          </div>

          <div className="vc-step">
            <span className="vc-step-num">5</span>
            <span className="vc-step-title">Proof images</span>
            <span className="vc-step-hint">type 1–5</span>
          </div>
          <div className="vc-proof-picker">
            <div className="vc-proof-top">
              <div className="vc-proof-label">
                <span className="vc-proof-label-icon"><ImagePlus size={20} strokeWidth={2.4} /></span>
                <span className="vc-proof-label-text">
                  <strong>{proofImages || 0} proof {proofImages === 1 ? 'image' : 'images'}</strong>
                  <small>Worker uploads exactly {proofImages || 0}</small>
                </span>
              </div>
              <div className="vc-proof-stepper">
                <button type="button" aria-label="One less proof image" disabled={proofImages <= 1}
                  onClick={() => setProofImages((n) => Math.max(1, n - 1))}><Minus size={18} strokeWidth={3} /></button>
                <input
                  type="number" inputMode="numeric" min="1" max="5" step="1"
                  aria-label="How many proof images"
                  value={proofImages}
                  onChange={(e) => {
                    const n = Math.floor(Number(e.target.value) || 0)
                    setProofImages(Math.min(5, Math.max(0, n)))
                  }}
                  onBlur={() => setProofImages((n) => Math.min(5, Math.max(1, n || 1)))}
                />
                <button type="button" aria-label="One more proof image" disabled={proofImages >= 5}
                  onClick={() => setProofImages((n) => Math.min(5, n + 1))}><Plus size={18} strokeWidth={3} /></button>
              </div>
            </div>
            <div className="vc-proof-quick" role="radiogroup" aria-label="Proof images quick select">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" role="radio" aria-checked={proofImages === n}
                  className={proofImages === n ? 'vc-proof-quick-active' : ''}
                  onClick={() => setProofImages(n)}>{n}</button>
              ))}
            </div>
            <div className="vc-proof-slots" aria-hidden="true">
              {[1, 2, 3, 4, 5].map((n) => (
                <span key={n} className={n <= proofImages ? 'vc-proof-slot-visual vc-proof-slot-on' : 'vc-proof-slot-visual'}>
                  <ImagePlus size={14} strokeWidth={2.4} />
                </span>
              ))}
              <span className="vc-proof-slots-note">{proofImages || 0} screenshot{proofImages === 1 ? '' : 's'} required</span>
            </div>
          </div>


          <div className="vc-step">
            <span className="vc-step-num">6</span>
            <span className="vc-step-title">VPN</span>
            <span className="vc-step-hint">worker guideline</span>
          </div>
          <div className="vc-vpn-box">
            <button type="button" role="switch" aria-checked={vpnRequired}
              className={`vc-vpn-toggle${vpnRequired ? ' vc-vpn-on' : ''}`}
              onClick={() => setVpnRequired((v) => !v)}>
              <span className="vc-vpn-toggle-text">
                <Icon3D icon={ShieldCheck} tone={vpnRequired ? 'green' : 'grey'} size="sm" />
                <span><strong>VPN required</strong><small>{vpnRequired ? 'Worker must use VPN' : 'No VPN needed'}</small></span>
              </span>
              <span className="vc-switch" aria-hidden="true"><span /></span>
            </button>
            {vpnRequired ? (
              <Field label="VPN country / note">
                <TextInput value={vpnNote} onChange={(e) => setVpnNote(e.target.value)}
                  placeholder="e.g. USA VPN — watch full video" maxLength={200} />
              </Field>
            ) : null}
          </div>
          <div className="vc-step">
            <span className="vc-step-num">7</span>
            <span className="vc-step-title">Device</span>
            <span className="vc-step-hint">optional — mobile, computer or both</span>
          </div>
          <DeviceTargetPicker target={deviceTarget} onTarget={setDeviceTarget} />
          <div className="vc-summary">
            <div className="vc-summary-row">
              <span className="vc-sum-label"><Icon3D icon={Target} tone="violet" size="sm" /> Reward per task</span>
              <span>{rewardNum > 0 ? formatTaka(rewardNum) : '—'}</span>
            </div>
            <div className="vc-summary-row">
              <span className="vc-sum-label"><Icon3D icon={ReceiptText} tone="blue" size="sm" /> Number of tasks</span>
              <span>{quantityNum >= 1 ? quantityNum : '—'}</span>
            </div>
            <div className="vc-summary-row">
              <span className="vc-sum-label"><Icon3D icon={ImagePlus} tone="teal" size="sm" /> Proof images</span>
              <span>{proofImages >= 1 && proofImages <= 5 ? proofImages : '1–5'}</span>
            </div>
            <div className="vc-summary-row vc-summary-total">
              <span className="vc-sum-label"><Icon3D icon={Wallet} tone="gold" size="sm" /> Total cost</span>
              <span>
                {totalLoading
                  ? 'Calculating…'
                  : totalCost !== null
                    ? formatTaka(totalCost)
                    : 'Enter reward & quantity'}
              </span>
            </div>
            <div className="vc-summary-row vc-summary-balance">
              <span className="vc-sum-label"><Icon3D icon={Wallet} tone="green" size="sm" /> Your balance</span>
              <span>{formatTaka(balance)}</span>
            </div>
          </div>

          {insufficient && totalCost !== null ? (
            <Notice tone="warn">
              <TriangleAlert size={16} className="inline-ico" /> Insufficient balance — you need {formatTaka(totalCost - balance)} more.{' '}
              <Link to="/wallet">Deposit from Wallet →</Link>
            </Notice>
          ) : null}

          <Button
            tone="gold"
            block
            type="submit"
            disabled={busy || insufficient || totalCost === null || totalLoading}
          >
            <Rocket size={18} className="inline-ico" />{' '}
            {busy
              ? 'Creating…'
              : totalCost !== null
                ? `Create campaign (${formatTaka(totalCost)})`
                : 'Create campaign'}
          </Button>
        </form>
      </Card>

      <Card className="mt">
        <h3 className="h-ico"><Icon3D icon={Megaphone} tone="violet" size="sm" /> My video campaigns ({campaigns.length})</h3>
        {campaigns.length === 0 ? (
          <EmptyState title="No campaigns yet" body="Create your first video campaign above." />
        ) : (
          campaigns.map((c) => {
            const qty = c.quantity ?? 0
            const done = c.completed_count ?? 0
            const pct = qty > 0 ? Math.min(100, Math.round((done / qty) * 100)) : 0
            return (
              <div key={c.id} className="campaign-card">
                <div className="campaign-card-top">
                  <span className="vc-tile-platform"><PlatformIcon platform={c.platform} size="lg" /></span>
                  <div className="list-row-title">{c.title}</div>
                  {statusBadge(c.status)}
                </div>
                <div className="list-row-sub campaign-meta">
                  {formatDate(c.created_at)} · Total {formatTaka(c.total_cost)} · {c.proof_images}{' '}
                  proof {c.proof_images === 1 ? 'image' : 'images'}
                  {c.reward_per_task !== null && c.reward_per_task !== undefined
                    ? ` · ${formatTaka(c.reward_per_task)} per task`
                    : ''}
                </div>
                {c.description ? <p className="small muted vc-campaign-desc">{c.description}</p> : null}
                <div className="campaign-chips">
                  <span className="vc-platform-tag">
                    <PlatformIcon platform={c.platform} size="sm" /> {c.platform}
                  </span>
                  <ActionBadges actions={c.required_actions} />
                  <VpnBadge required={c.vpn_required} note={c.vpn_note} />
                  <DeviceBadge row={c} />
                  <WatchBadge row={c} />
                </div>
                <div className="row-actions">
                  <Button tone="ghost" className="btn-sm" onClick={() => setEditingId(editingId === c.id ? '' : c.id)}>
                    <Pencil size={14} className="inline-ico" /> {editingId === c.id ? 'Close edit' : 'Edit & republish'}
                  </Button>
                  <Button tone="danger" className="btn-sm" onClick={() => setDeleting(c)}>
                    <Trash2 size={14} className="inline-ico" /> Delete
                  </Button>
                </div>
                {editingId === c.id ? (
                  <CampaignEditPanel campaign={c} onDone={async (message) => { setEditingId(''); setMsg(message); await load() }} onError={setError} />
                ) : null}
                {qty > 0 ? (
                  <div className="campaign-progress">
                    <div className="campaign-progress-label">
                      <span className="vc-sum-label"><Check size={15} strokeWidth={3} className="inline-ico" /> Tasks completed</span>
                      <span>
                        {done}/{qty} done
                      </span>
                    </div>
                    <div className="campaign-progress-bar">
                      <div className="campaign-progress-fill" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                ) : null}
              </div>
            )
          })
        )}
      </Card>

      <Card className="mt">
        <h3 className="h-ico"><Icon3D icon={ReceiptText} tone="teal" size="sm" /> Proof submissions to review ({pendingSubs.length})</h3>
        {pendingSubs.length === 0 ? (
          <EmptyState title="Nothing to review" body="Worker proof submissions will appear here." />
        ) : (
          pendingSubs.map((s) => (
            <SubmissionRow
              key={s.id}
              sub={s}
              campaign={campaignById.get(s.campaign_id)}
              busy={busyId === s.id}
              onReview={review}
            />
          ))
        )}
        {reviewedSubs.length > 0 ? (
          <>
            <h4 className="mt">Reviewed ({reviewedSubs.length})</h4>
            {reviewedSubs.slice(0, 20).map((s) => (
              <SubmissionRow key={s.id} sub={s} campaign={campaignById.get(s.campaign_id)} />
            ))}
          </>
        ) : null}
      </Card>

      {deleting ? (
        <ConfirmSheet
          title="Delete this campaign?"
          confirmLabel="Delete campaign"
          busy={deleteBusy}
          onClose={() => setDeleting(null)}
          onConfirm={() => void deleteCampaign()}
          body={(
            <>
              <p><strong>{deleting.title}</strong> ({deleting.platform}) will be removed for workers. This cannot be undone.</p>
              <p>
                {deleting.completed_count ?? 0} of {deleting.quantity ?? 0} tasks completed
                {submissions.some((s) => s.campaign_id === deleting.id && s.status === 'pending')
                  ? ' — pending submissions will be rejected automatically.'
                  : '.'}
              </p>
              {refundEstimate(deleting) > 0 ? (
                <div className="confirm-refund">
                  <span>Refund to Deposit balance</span>
                  <span className="confirm-refund-amount">{formatTaka(refundEstimate(deleting))}</span>
                </div>
              ) : null}
            </>
          )}
        />
      ) : null}
    </>
  )
}

function CampaignEditPanel({ campaign, onDone, onError }: {
  campaign: VideoCampaign
  onDone: (message: string) => Promise<void>
  onError: (message: string) => void
}) {
  const [title, setTitle] = useState(campaign.title)
  const [addLink, setAddLink] = useState(!!campaign.link)
  const [link, setLink] = useState(campaign.link ?? '')
  const [description, setDescription] = useState(campaign.description ?? '')
  const [vpnRequired, setVpnRequired] = useState(!!campaign.vpn_required)
  const [vpnNote, setVpnNote] = useState(campaign.vpn_note ?? '')
  const [deviceTarget, setDeviceTarget] = useState<DeviceTarget>(rowDeviceTarget(campaign))
  const [watchMinutes, setWatchMinutes] = useState<WatchMinutes>(campaign.watch_minutes ?? null)
  const [acts, setActs] = useState<string[]>(campaign.required_actions ?? ['view'])
  const [imageState, setImageState] = useState<CampaignImageState>({ file: null, removed: false })
  const [busy, setBusy] = useState(false)
  const { user } = useAuth()
  const available = actionsForPlatform(campaign.platform)

  const save = async () => {
    if (!title.trim()) return onError('Enter the title.')
    if (acts.length === 0) return onError('Select at least one action.')
    if (addLink && !link.trim().startsWith('http')) return onError(`${campaignLinkLabel(campaign.platform, acts)} must start with http:// or https://`)
    if (!addLink && !description.trim()) return onError('Without a link, write a description so workers can search it themselves.')
    setBusy(true)
    let newImageUrl: string | null = null
    if (imageState.file && user) {
      try {
        newImageUrl = await uploadCampaignImage(user.id, imageState.file)
      } catch (e) {
        setBusy(false)
        return onError(e instanceof Error ? e.message : 'Image upload failed.')
      }
    }
    const { data, error } = await supabase.rpc('update_video_campaign', {
      p_campaign_id: campaign.id,
      p_title: title.trim(),
      p_link: addLink ? link.trim() : '',
      p_description: description.trim(),
      p_actions: acts,
      p_vpn_required: vpnRequired,
      p_vpn_note: vpnRequired ? vpnNote.trim() : '',
      p_image_url: newImageUrl ?? (imageState.removed ? '' : null),
      p_device_target: deviceTarget,
    })
    setBusy(false)
    if (error) {
      if (newImageUrl) await deleteCampaignImage(newImageUrl)
      return onError(/p_device_target/i.test(error.message)
        ? 'Device option is not active yet — migration 0044 must be run first.'
        : /p_image_url/i.test(error.message)
        ? 'Campaign image is not active yet — migration 0028 must be run first.'
        : /update_video_campaign|schema cache|function/i.test(error.message)
          ? 'Edit is not active yet — migration 0027 must be run first.' : error.message)
    }
    const result = data as RpcResult | null
    if (!result?.ok) {
      if (newImageUrl) await deleteCampaignImage(newImageUrl)
      return onError(`Could not save (${result?.reason ?? 'unknown error'}).`)
    }
    if ((newImageUrl || imageState.removed) && campaign.image_url) {
      await deleteCampaignImage(campaign.image_url)
    }
    const watchNote = watchMinutes !== (campaign.watch_minutes ?? null)
      ? await saveWatchMinutes(campaign.id, watchMinutes)
      : ''
    await onDone(`Campaign updated and republished — workers see the new version now.${watchNote ? ` ${watchNote}` : ''}`)
  }

  return (
    <div className="vc-edit-panel">
      <Field label="Title">
        <TextInput value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
      </Field>
      <div className="vc-action-grid">
        {available.map((a) => (
          <button key={a.type} type="button" aria-pressed={acts.includes(a.type)}
            className={`vc-action-card vc-action-${a.type}${acts.includes(a.type) ? ' vc-action-card-active' : ''}`}
            onClick={() => setActs((prev) => prev.includes(a.type) ? prev.filter((t) => t !== a.type) : [...prev, a.type])}>
            <Icon3D icon={a.icon} tone={a.tone} size="md" className="vc-action-icon-tile" />
            <span className="vc-action-card-label">{a.label}</span>
            {acts.includes(a.type) ? <span className="vc-action-card-check" aria-hidden="true"><Check size={14} strokeWidth={3.2} /></span> : null}
          </button>
        ))}
      </div>
      <div className="vc-vpn-box">
        <button type="button" role="switch" aria-checked={addLink}
          className={`vc-vpn-toggle${addLink ? ' vc-vpn-on' : ''}`} onClick={() => setAddLink((v) => !v)}>
          <span className="vc-vpn-toggle-text">
            <Icon3D icon={Link2} tone={addLink ? 'blue' : 'grey'} size="sm" />
            <span><strong>Add link</strong><small>{addLink ? campaignLinkLabel(campaign.platform, acts) : 'No link — workers search it themselves'}</small></span>
          </span>
          <span className="vc-switch" aria-hidden="true"><span /></span>
        </button>
        {addLink ? (
          <Field label={campaignLinkLabel(campaign.platform, acts)}>
            <TextInput type="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://…" />
          </Field>
        ) : null}
      </div>
      <Field label={addLink ? 'Description (optional)' : 'Description — how workers find it'}>
        <textarea className="input vc-description-input" value={description}
          onChange={(e) => setDescription(e.target.value)} maxLength={2000} rows={3} />
      </Field>
      <CampaignImagePicker currentUrl={campaign.image_url} state={imageState} onChange={setImageState} />
      <div className="vc-vpn-box">
        <button type="button" role="switch" aria-checked={vpnRequired}
          className={`vc-vpn-toggle${vpnRequired ? ' vc-vpn-on' : ''}`} onClick={() => setVpnRequired((v) => !v)}>
          <span className="vc-vpn-toggle-text">
            <Icon3D icon={ShieldCheck} tone={vpnRequired ? 'green' : 'grey'} size="sm" />
            <span><strong>VPN required</strong><small>{vpnRequired ? 'Worker must use VPN' : 'No VPN needed'}</small></span>
          </span>
          <span className="vc-switch" aria-hidden="true"><span /></span>
        </button>
        {vpnRequired ? (
          <Field label="VPN country / note">
            <TextInput value={vpnNote} onChange={(e) => setVpnNote(e.target.value)} maxLength={200} placeholder="e.g. USA VPN" />
          </Field>
        ) : null}
      </div>
      <div className="vc-step conn-edit-step">
        <span className="vc-step-title">Watch duration</span>
        <span className="vc-step-hint">optional — how long the worker watches</span>
      </div>
      <WatchDurationPicker value={watchMinutes} onChange={setWatchMinutes} />
      <div className="vc-step conn-edit-step">
        <span className="vc-step-title">Device</span>
        <span className="vc-step-hint">optional — mobile, computer or both</span>
      </div>
      <DeviceTargetPicker target={deviceTarget} onTarget={setDeviceTarget} />
      <Button tone="gold" block disabled={busy} onClick={() => void save()}>
        <Rocket size={16} className="inline-ico" /> {busy ? 'Saving…' : 'Save & republish'}
      </Button>
    </div>
  )
}

function SubmissionRow({
  sub,
  campaign,
  busy,
  onReview,
}: {
  sub: VideoCampaignSubmission
  campaign?: VideoCampaign
  busy?: boolean
  onReview?: (sub: VideoCampaignSubmission, approve: boolean) => Promise<void>
}) {
  const urls = sub.proof_urls ?? []
  return (
    <div className="campaign-card">
      <div className="campaign-card-head">
        <div className="list-row-main">
          <div className="list-row-title">{campaign?.title ?? 'Campaign'}</div>
          <div className="list-row-sub">
            {sub.worker_email ?? `Worker …${sub.worker_id.slice(-4)}`} · {formatDate(sub.created_at)} ·
            Reward {formatTaka(sub.reward)}
          </div>
          <ActionBadges actions={campaign?.required_actions} />
        </div>
        {statusBadge(sub.status)}
      </div>
      {urls.length > 0 ? (
        <ProofThumbs urls={urls} />
      ) : sub.status === 'approved' ? (
        <p className="small muted vc-proof-deleted"><Trash2 size={14} className="inline-ico" /> Proof deleted after approval</p>
      ) : null}
      {onReview && sub.status === 'pending' ? (
        <div className="row-actions">
          <Button tone="green" className="btn-sm" disabled={busy} onClick={() => void onReview(sub, true)}>
            {busy ? 'Working…' : <><Check size={15} className="inline-ico" /> Approve &amp; pay {formatTaka(sub.reward)}</>}
          </Button>
          <Button tone="danger" className="btn-sm" disabled={busy} onClick={() => void onReview(sub, false)}>
            <X size={15} className="inline-ico" /> Reject
          </Button>
        </div>
      ) : null}
    </div>
  )
}

/** Proof screenshots compressed to <=100 KB before upload (William
 *  rule) so storage stays tiny however many users submit. */
export async function compressProof(file: File): Promise<File> {
  return compressImageTo100KB(file, 1080)
}


// ===========================================================================
// Worker: active campaigns feed + proof submission
// ===========================================================================
function WorkerCampaigns() {
  const { user } = useAuth()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [campaigns, setCampaigns] = useState<VideoCampaign[]>([])
  const [mySubs, setMySubs] = useState<VideoCampaignSubmission[]>([])
  const [platformFilter, setPlatformFilter] = useState<string>('All')
  const [platformPickerOpen, setPlatformPickerOpen] = useState(false)
  const [sortOpen, setSortOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [history, setHistory] = useState<{ id: string; title: string; platform: string; reward: number; status: string; created_at: string }[]>([])
  const [sort, setSort] = useState<'old' | 'new' | 'reward-high' | 'reward-low'>('old')
  const navigate = useNavigate()

  const load = async () => {
    if (!user) return
    const [campRes, subRes] = await Promise.all([
      supabase
        .from('video_campaigns')
        .select('*')
        .eq('status', 'active')
        .neq('publisher_id', user.id)
        .not('reward_per_task', 'is', null)
        .order('created_at', { ascending: false }),
      supabase
        .from('video_campaign_submissions')
        .select('*')
        .eq('worker_id', user.id)
        .order('created_at', { ascending: false }),
    ])
    if (campRes.error) setError(campRes.error.message)
    setCampaigns((campRes.data ?? []) as VideoCampaign[])
    const subs = (subRes.data ?? []) as VideoCampaignSubmission[]
    setMySubs(subs)
    // User history: my video + general task submissions with real titles
    // (approved = paid, pending = waiting). Titles fetched by id so
    // completed/cancelled campaigns still show their name.
    const campIds = [...new Set(subs.map((x) => x.campaign_id))]
    const [histCampRes, taskSubRes] = await Promise.all([
      campIds.length
        ? supabase.from('video_campaigns').select('id,title,platform').in('id', campIds)
        : Promise.resolve({ data: [] as { id: string; title: string; platform: string }[] }),
      supabase.from('task_submissions').select('*').eq('user_id', user.id).order('created_at', { ascending: false }),
    ])
    const campMap = new Map(((histCampRes.data ?? []) as { id: string; title: string; platform: string }[]).map((c) => [c.id, c]))
    const taskSubs = (taskSubRes.data ?? []) as { id: string; task_id: string; status: string; created_at: string }[]
    const taskIds = [...new Set(taskSubs.map((x) => x.task_id))]
    const taskRes = taskIds.length
      ? await supabase.from('tasks').select('id,title,platform,reward').in('id', taskIds)
      : { data: [] as { id: string; title: string; platform: string; reward: number }[] }
    const taskMap = new Map(((taskRes.data ?? []) as { id: string; title: string; platform: string; reward: number }[]).map((t) => [t.id, t]))
    setHistory([
      ...subs.map((x) => ({
        id: `v-${x.id}`, title: campMap.get(x.campaign_id)?.title ?? 'Video task',
        platform: campMap.get(x.campaign_id)?.platform ?? 'Video',
        reward: Number(x.reward ?? 0), status: x.status, created_at: x.created_at,
      })),
      ...taskSubs.map((x) => ({
        id: `t-${x.id}`, title: taskMap.get(x.task_id)?.title ?? 'Task',
        platform: taskMap.get(x.task_id)?.platform ?? 'Task',
        reward: Number(taskMap.get(x.task_id)?.reward ?? 0), status: x.status, created_at: x.created_at,
      })),
    ].sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at)))
    setLoading(false)
  }

  const liveTick = useLiveTick()
  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, liveTick])

  const subFor = (campaignId: string) => mySubs.find((s) => s.campaign_id === campaignId)

  useEffect(() => {
    if (!platformPickerOpen && !sortOpen && !historyOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setPlatformPickerOpen(false); setSortOpen(false); setHistoryOpen(false) } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [platformPickerOpen, sortOpen, historyOpen])

  if (loading) return <Spinner small />

  const filterPlatforms = CAMPAIGN_PLATFORMS.filter((p) =>
    campaigns.some((c) => c.platform === p.name),
  )
  const visibleCampaigns = (platformFilter === 'All'
    ? campaigns
    : campaigns.filter((c) => c.platform === platformFilter))
    .slice()
    .sort((a, b) => {
      const olderFirst = +new Date(a.created_at) - +new Date(b.created_at)
      if (sort === 'reward-high') return (Number(b.reward_per_task ?? 0) - Number(a.reward_per_task ?? 0)) || olderFirst
      if (sort === 'reward-low') return (Number(a.reward_per_task ?? 0) - Number(b.reward_per_task ?? 0)) || olderFirst
      if (sort === 'old') return olderFirst
      return +new Date(b.created_at) - +new Date(a.created_at)
    })

  return (
    <>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <Card className="mt">
        {/* Always show the platform picker (William rule): every platform
            stays visible with its task count even when there are no tasks
            for this user — e.g. all active campaigns are their own, which
            are never shown earnable to themselves. */}
          <button
            type="button"
            className="vc-platform-picker-btn"
            onClick={() => setPlatformPickerOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={platformPickerOpen}
            aria-label={`Platform: ${platformFilter === 'All' ? 'All platforms' : platformFilter}. Tap to choose a platform`}
          >
            <span className="vc-platform-picker-icon">
              {platformFilter === 'All'
                ? <Globe size={20} strokeWidth={2.4} />
                : <PlatformIcon platform={platformFilter} size="md" />}
            </span>
            <span className="vc-platform-picker-text">
              <b>{platformFilter === 'All' ? 'All platforms' : platformFilter}</b>
              <small>{visibleCampaigns.length} {visibleCampaigns.length === 1 ? 'task' : 'tasks'}</small>
            </span>
            <ChevronDown size={20} strokeWidth={2.6} className="vc-platform-picker-chev" />
          </button>
        <div className="chip-row vc-filter-row vc-filter-desktop" role="tablist" aria-label="Filter by platform">
            <button
              type="button"
              role="tab"
              aria-selected={platformFilter === 'All'}
              className={`chip vc-platform-chip${platformFilter === 'All' ? ' chip-active' : ''}`}
              onClick={() => setPlatformFilter('All')}
            >
              <Globe size={15} className="inline-ico" /> All platforms
            </button>
            {filterPlatforms.map((p) => (
              <button
                key={p.name}
                type="button"
                role="tab"
                aria-selected={platformFilter === p.name}
                className={`chip vc-platform-chip${platformFilter === p.name ? ' chip-active' : ''}`}
                onClick={() => setPlatformFilter(p.name)}
              >
                <PlatformIcon platform={p.name} size="sm" /> {p.name}
              </button>
            ))}
          </div>
        <div className="vc-mobile-tools">
          <button type="button" className="vc-tool-btn" onClick={() => setSortOpen(true)} aria-haspopup="dialog" aria-expanded={sortOpen}>
            <span className="vc-tool-icon vc-tool-icon-sort">{sort === 'reward-low' ? <ArrowUpNarrowWide size={17} strokeWidth={2.5} /> : sort === 'new' ? <Clock3 size={17} strokeWidth={2.5} /> : <ArrowDownNarrowWide size={17} strokeWidth={2.5} />}</span>
            <span className="vc-tool-text"><b>{sort === 'reward-high' ? 'High to low' : sort === 'reward-low' ? 'Low to high' : sort === 'new' ? 'Newest first' : 'Sort'}</b><small>{sort === 'old' ? 'Reward' : 'Sort'}</small></span>
            <ChevronDown size={16} strokeWidth={2.6} className="vc-tool-chev" />
          </button>
          <button type="button" className="vc-tool-btn" onClick={() => setHistoryOpen(true)} aria-haspopup="dialog" aria-expanded={historyOpen}>
            <span className="vc-tool-icon vc-tool-icon-history"><History size={17} strokeWidth={2.5} /></span>
            <span className="vc-tool-text"><b>My history</b><small>{history.filter((h) => h.status === 'pending').length} pending · {history.filter((h) => h.status === 'approved').length} paid</small></span>
            <ChevronDown size={16} strokeWidth={2.6} className="vc-tool-chev" />
          </button>
        </div>
        <div className="job-toolbar vc-toolbar-desktop">
            <span className="job-toolbar-hint">Category: use platform filter above</span>
            <label>
              Sort
              <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Sort jobs">
                <option value="old" hidden>Sort</option>
                <option value="new">Newest first</option>
                <option value="reward-high">Reward: high to low</option>
                <option value="reward-low">Reward: low to high</option>
              </select>
            </label>
          </div>
        {campaigns.length === 0 ? (
          <EmptyState title="No campaigns right now" body="Other publishers' video campaigns will appear here. Your own campaigns are never shown to you." />
        ) : visibleCampaigns.length === 0 ? (
          <EmptyState
            title={`No ${platformFilter} campaigns`}
            body="No video tasks on this platform right now — try All platforms."
          />
        ) : (
          visibleCampaigns.map((c, idx) => {
            const qty = c.quantity ?? 0
            const done = c.completed_count ?? 0
            const remaining = Math.max(0, qty - done)
            const mine = subFor(c.id)
            const pct = qty > 0 ? Math.min(100, Math.round((done / qty) * 100)) : 0
            return (
              <button key={c.id} type="button" className="vc-job-card animated-job-card"
                style={{ '--job-i': Math.min(idx, 8) } as CSSProperties}
                onClick={() => navigate(`/videos/${c.id}`)}
                aria-label={`Open ${c.title}`}>
                <span className="vc-job-top">
                  <span className="vc-job-logo animated-job-logo"><PlatformIcon platform={c.platform} size="lg" /></span>
                  <span className="vc-job-main">
                    <span className="vc-job-title">{c.title}
                    </span>
                    <span className="vc-job-reward">{formatTaka(c.reward_per_task ?? 0)}</span>
                    <span className="vc-job-meta">{c.platform} · {c.proof_images} proof {c.proof_images === 1 ? 'image' : 'images'}</span>
                  </span>
                  <span className="vc-job-side">
                    <span className="vc-platform-tag"><PlatformIcon platform={c.platform} size="sm" /> {c.platform}</span>
                    {mine ? statusBadge(mine.status) : remaining <= 0 ? <span className="small muted">Full</span> : null}
                  </span>
                </span>
                <span className="vc-job-chips">
                  <VpnBadge required={c.vpn_required} note={c.vpn_note} />
                  <DeviceBadge row={c} />
                  <WatchBadge row={c} />
                  <ActionBadges actions={c.required_actions} />
                </span>
                <span className="vc-job-progress">
                  <span>{done} OF {qty} completed</span>
                  <span className="job-progress-bar"><span className="job-progress-fill" style={{ width: `${pct}%` }} /></span>
                  <span>{remaining} slots left</span>
                </span>
              </button>
            )
          })
        )}
      </Card>
      {platformPickerOpen ? (
        <div className="sheet-overlay vc-platform-overlay" role="presentation" onClick={() => setPlatformPickerOpen(false)}>
          <div
            className="sheet vc-platform-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Select platform"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sheet-head">
              <h3>Select platform</h3>
              <button type="button" className="sheet-close" aria-label="Close" onClick={() => setPlatformPickerOpen(false)}>
                <X size={17} strokeWidth={2.6} />
              </button>
            </div>
            <div className="vc-platform-grid">
              <button
                type="button"
                className={`vc-platform-tile${platformFilter === 'All' ? ' selected' : ''}`}
                aria-pressed={platformFilter === 'All'}
                onClick={() => { setPlatformFilter('All'); setPlatformPickerOpen(false) }}
              >
                <span className="vc-platform-tile-icon vc-platform-tile-all"><Globe size={24} strokeWidth={2.3} /></span>
                <span className="vc-platform-tile-name">All platforms</span>
                <span className="vc-platform-tile-count">{campaigns.length} {campaigns.length === 1 ? 'task' : 'tasks'}</span>
                {platformFilter === 'All' ? <span className="vc-platform-tile-check"><Check size={13} strokeWidth={3.2} /></span> : null}
              </button>
              {CAMPAIGN_PLATFORMS.map((p) => {
                const count = campaigns.filter((c) => c.platform === p.name).length
                const selected = platformFilter === p.name
                return (
                  <button
                    key={p.name}
                    type="button"
                    className={`vc-platform-tile${selected ? ' selected' : ''}`}
                    aria-pressed={selected}
                    onClick={() => { setPlatformFilter(p.name); setPlatformPickerOpen(false) }}
                  >
                    <span className="vc-platform-tile-icon"><PlatformIcon platform={p.name} size="lg" /></span>
                    <span className="vc-platform-tile-name">{p.name}</span>
                    <span className="vc-platform-tile-count">{count} {count === 1 ? 'task' : 'tasks'}</span>
                    {selected ? <span className="vc-platform-tile-check"><Check size={13} strokeWidth={3.2} /></span> : null}
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      ) : null}
      {sortOpen ? (
        <div className="sheet-overlay vc-platform-overlay" role="presentation" onClick={() => setSortOpen(false)}>
          <div className="sheet vc-platform-sheet vc-sort-sheet" role="dialog" aria-modal="true" aria-label="Sort tasks" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head"><h3>Sort tasks</h3>
              <button type="button" className="sheet-close" aria-label="Close" onClick={() => setSortOpen(false)}><X size={17} strokeWidth={2.6} /></button>
            </div>
            <div className="vc-sort-list">
              {([
                { value: 'reward-high', label: 'Reward: high to low', hint: 'Biggest reward first', icon: ArrowDownNarrowWide, tone: 'green' },
                { value: 'reward-low', label: 'Reward: low to high', hint: 'Smallest reward first', icon: ArrowUpNarrowWide, tone: 'amber' },
                { value: 'new', label: 'Newest first', hint: 'Latest tasks on top', icon: Clock3, tone: 'blue' },
              ] as const).map((o) => (
                <button key={o.value} type="button" aria-pressed={sort === o.value}
                  className={`vc-sort-option${sort === o.value ? ' selected' : ''}`}
                  onClick={() => { setSort(o.value); setSortOpen(false) }}>
                  <Icon3D icon={o.icon} tone={o.tone} size="md" />
                  <span className="vc-sort-option-text"><b>{o.label}</b><small>{o.hint}</small></span>
                  {sort === o.value ? <span className="vc-platform-tile-check vc-sort-check"><Check size={13} strokeWidth={3.2} /></span> : null}
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}
      {historyOpen ? (
        <div className="sheet-overlay vc-platform-overlay" role="presentation" onClick={() => setHistoryOpen(false)}>
          <div className="sheet vc-platform-sheet vc-history-sheet" role="dialog" aria-modal="true" aria-label="My task history" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head"><h3>My history</h3>
              <button type="button" className="sheet-close" aria-label="Close" onClick={() => setHistoryOpen(false)}><X size={17} strokeWidth={2.6} /></button>
            </div>
            <div className="vc-history-summary">
              <span className="vc-history-chip paid"><Check size={13} strokeWidth={3} /> Paid {formatTaka(history.filter((h) => h.status === 'approved').reduce((a, h) => a + h.reward, 0))}</span>
              <span className="vc-history-chip pending"><Clock3 size={13} strokeWidth={2.8} /> Pending {formatTaka(history.filter((h) => h.status === 'pending').reduce((a, h) => a + h.reward, 0))}</span>
              <span className="vc-history-chip"><History size={13} strokeWidth={2.8} /> {history.length} tasks</span>
            </div>
            {history.length === 0 ? (
              <EmptyState title="No history yet" body="Complete a task and it will show here — paid and pending." />
            ) : (
              <div className="vc-history-list">
                {history.map((h) => (
                  <div key={h.id} className="vc-history-row">
                    <span className="vc-history-logo"><PlatformIcon platform={h.platform} size="md" /></span>
                    <span className="vc-history-main">
                      <b>{h.title}</b>
                      <small>{h.platform} · {formatDate(h.created_at)}</small>
                    </span>
                    <span className="vc-history-side">
                      <b className={h.status === 'approved' ? 'vc-history-paid' : ''}>{h.status === 'approved' ? '+' : ''}{formatTaka(h.reward)}</b>
                      {statusBadge(h.status === 'approved' ? 'paid' : h.status)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </>
  )
}

