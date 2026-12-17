// ---------------------------------------------------------------------------
// CreateTaskPage — Publisher creates a LINK-BASED general task
// (William 2026-12-15): NO social platforms here (YouTube/Facebook/
// Instagram live in Videos). Categories are link work only: Website
// visit, Stay on website, App download/install, Link boost, Ad network
// link, Sign up, Link click, Search & click, Fill form, Rate/review,
// Google Map rating, Google review, Survey, Website comment, Vote,
// Share link, app/website testing, store ratings, Trustpilot/business
// reviews, extension/software download, free trial, webinar/course,
// lead/quote forms, wishlist/cart, coupon/giveaway, quiz, article
// reading, price comparison, store visit, verification/activation,
// data entry, feedback and bug report — each with a professional icon tile,
// shown the same to workers on the Tasks button. Category name is
// stored in tasks.platform, slug in tasks.type, actions in
// required_actions (no migration needed). Money: pay on approval only.
// ---------------------------------------------------------------------------
import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { BadgeCheck, BookOpen, Bookmark, Bug, Check, ClipboardCheck, ClipboardList, Database, Download, FileSearch, FlaskConical, Gift, GraduationCap, Heart, LayoutTemplate, MailCheck, MonitorDown, MonitorSmartphone, Newspaper, Presentation, Puzzle, Scale, ShoppingCart, Sparkles, Store, TicketPercent, CircleHelp, Globe, ImagePlus, Link2, Gamepad2, ListChecks, MailPlus, MessagesSquare, MapPin, Megaphone, MessageSquareText, Minus, MousePointerClick, PenLine, Plus, ReceiptText, Rocket, Search, Share2, ShoppingBag, Smartphone, SquarePlay, Star, Target, Timer, TriangleAlert, UserRoundCheck, UserRoundPlus, Vote, Zap, Wallet } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useLiveTick } from '../lib/liveSync'
import { applySpendFee, fetchSpendFeePercent, fetchWallet } from '../lib/data'
import type { VideoCampaignActionType } from '../lib/types'
import { Button, Card, Field, Icon3D, Notice, TextInput, formatTaka } from '../components/ui'
import { CampaignImagePicker } from '../components/CampaignImagePicker'
import type { CampaignImageState } from '../components/CampaignImagePicker'
import { deleteCampaignImage, uploadCampaignImage } from '../lib/campaignImage'
import { CAMPAIGN_ACTIONS } from '../components/VideoCampaigns'
import { ConnectionModePicker, connectionColumns } from '../components/ConnectionMode'
import type { ConnectionMode } from '../components/ConnectionMode'
import { DeviceTargetPicker } from '../components/DeviceTarget'
import type { DeviceTarget } from '../components/DeviceTarget'

export interface TaskCategory {
  /** Stored in tasks.platform — shown to workers. */
  name: string
  /** Stored in tasks.type. */
  slug: string
  icon: LucideIcon
  tone: 'violet' | 'rose' | 'teal' | 'amber' | 'red' | 'blue' | 'green' | 'navy'
  hint: string
  linkLabel: string
  actions: VideoCampaignActionType[]
}

/** Link-based task categories ONLY — no social platforms (William
 *  2026-12-15). Social/video work belongs to the Videos button. */
export const TASK_CATEGORIES: TaskCategory[] = [
  { name: 'Website Visit', slug: 'website_visit', icon: Globe, tone: 'teal', hint: 'Open & visit a website', linkLabel: 'Website link', actions: ['visit', 'stay', 'click'] },
  { name: 'Stay on Website', slug: 'website_stay', icon: Timer, tone: 'amber', hint: 'Visit & stay some seconds', linkLabel: 'Website link', actions: ['visit', 'stay', 'click'] },
  { name: 'App Download', slug: 'app_download', icon: Download, tone: 'blue', hint: 'Download an app from a link', linkLabel: 'App download link', actions: ['download', 'install', 'signup'] },
  { name: 'App Install', slug: 'app_install', icon: Smartphone, tone: 'violet', hint: 'Install & open an app', linkLabel: 'App install link', actions: ['install', 'download', 'signup', 'rate'] },
  { name: 'Link Boost', slug: 'link_boost', icon: Rocket, tone: 'violet', hint: 'Boost / promote a link', linkLabel: 'Link to boost', actions: ['boost', 'click', 'visit', 'share'] },
  { name: 'Ad Network Link', slug: 'ad_link', icon: Megaphone, tone: 'rose', hint: 'Open an ad network link', linkLabel: 'Ad link', actions: ['ad', 'click', 'visit', 'stay'] },
  { name: 'Sign Up', slug: 'link_signup', icon: UserRoundCheck, tone: 'green', hint: 'Sign up / register on a link', linkLabel: 'Sign up link', actions: ['signup', 'form', 'visit'] },
  { name: 'Link Click', slug: 'link_click', icon: MousePointerClick, tone: 'blue', hint: 'Click / open a link', linkLabel: 'Link to click', actions: ['click', 'visit', 'stay'] },
  { name: 'Search & Click', slug: 'search_click', icon: Search, tone: 'navy', hint: 'Search, then click the result', linkLabel: 'Website / search link', actions: ['search', 'click', 'visit', 'stay'] },
  { name: 'Fill Form', slug: 'fill_form', icon: ClipboardList, tone: 'teal', hint: 'Fill & submit a form', linkLabel: 'Form link', actions: ['form', 'signup', 'visit'] },
  { name: 'Rate & Review', slug: 'app_rate_review', icon: Star, tone: 'amber', hint: 'Rate / review an app or site', linkLabel: 'App / website link', actions: ['rate', 'review', 'install'] },
  { name: 'Google Map Rating', slug: 'google_map_rating', icon: MapPin, tone: 'red', hint: 'Rate a place on Google Maps', linkLabel: 'Google Maps link', actions: ['rate', 'review', 'visit'] },
  { name: 'Google Review', slug: 'google_review', icon: PenLine, tone: 'amber', hint: 'Write a Google review', linkLabel: 'Google review link', actions: ['review', 'rate', 'visit'] },
  { name: 'Survey & Poll', slug: 'survey_poll', icon: ListChecks, tone: 'teal', hint: 'Answer a survey / poll', linkLabel: 'Survey link', actions: ['form', 'click', 'visit'] },
  { name: 'Website Comment', slug: 'website_comment', icon: MessageSquareText, tone: 'blue', hint: 'Comment on a website / blog', linkLabel: 'Website / blog link', actions: ['comment', 'visit', 'signup'] },
  { name: 'Vote', slug: 'vote', icon: Vote, tone: 'violet', hint: 'Vote on a link / contest', linkLabel: 'Voting link', actions: ['click', 'visit', 'signup'] },
  { name: 'Email Subscribe', slug: 'email_subscribe', icon: MailPlus, tone: 'rose', hint: 'Subscribe with email', linkLabel: 'Subscribe link', actions: ['signup', 'form', 'visit'] },
  { name: 'Bookmark Website', slug: 'bookmark_website', icon: Bookmark, tone: 'navy', hint: 'Bookmark / save a website', linkLabel: 'Website link', actions: ['save', 'visit', 'click'] },
  { name: 'Game Play', slug: 'game_play', icon: Gamepad2, tone: 'violet', hint: 'Play a game / reach a level', linkLabel: 'Game link', actions: ['install', 'visit', 'signup'] },
  { name: 'Referral Join', slug: 'referral_join', icon: UserRoundPlus, tone: 'green', hint: 'Join through a referral link', linkLabel: 'Referral link', actions: ['join', 'signup', 'visit'] },
  { name: 'Product Review', slug: 'product_review', icon: ShoppingBag, tone: 'rose', hint: 'Review a product', linkLabel: 'Product link', actions: ['review', 'rate', 'visit'] },
  { name: 'Forum Post', slug: 'forum_post', icon: MessagesSquare, tone: 'teal', hint: 'Post / reply on a forum', linkLabel: 'Forum link', actions: ['comment', 'signup', 'visit'] },
  { name: 'Short Link Click', slug: 'short_link_click', icon: Zap, tone: 'amber', hint: 'Open a short link', linkLabel: 'Short link', actions: ['click', 'visit', 'stay'] },
  { name: 'Watch Ad', slug: 'watch_ad', icon: SquarePlay, tone: 'red', hint: 'Watch an ad on a link', linkLabel: 'Ad link', actions: ['ad', 'visit', 'stay'] },
  { name: 'Share Link', slug: 'share_link', icon: Share2, tone: 'amber', hint: 'Share a link', linkLabel: 'Link to share', actions: ['share', 'click'] },
  { name: 'App Testing', slug: 'app_testing', icon: MonitorSmartphone, tone: 'violet', hint: 'Install, test & give feedback', linkLabel: 'App testing link', actions: ['install', 'test', 'feedback', 'signup'] },
  { name: 'Beta Testing', slug: 'beta_testing', icon: FlaskConical, tone: 'teal', hint: 'Test a beta app / website', linkLabel: 'Beta testing link', actions: ['install', 'test', 'feedback'] },
  { name: 'Website Testing', slug: 'website_testing', icon: Bug, tone: 'blue', hint: 'Test a website & report', linkLabel: 'Website testing link', actions: ['visit', 'test', 'feedback', 'click'] },
  { name: 'Landing Page Feedback', slug: 'landing_page_feedback', icon: LayoutTemplate, tone: 'amber', hint: 'Visit a landing page & feedback', linkLabel: 'Landing page link', actions: ['visit', 'feedback', 'stay', 'click'] },
  { name: 'Play Store Rating', slug: 'play_store_rating', icon: Store, tone: 'green', hint: 'Rate an app on Play Store', linkLabel: 'Play Store app link', actions: ['install', 'rate', 'review'] },
  { name: 'App Store Rating', slug: 'app_store_rating', icon: Store, tone: 'navy', hint: 'Rate an app on App Store', linkLabel: 'App Store app link', actions: ['install', 'rate', 'review'] },
  { name: 'Trustpilot Review', slug: 'trustpilot_review', icon: Star, tone: 'green', hint: 'Write a Trustpilot review', linkLabel: 'Trustpilot review link', actions: ['review', 'rate', 'visit'] },
  { name: 'Business Review', slug: 'business_review', icon: ShoppingBag, tone: 'blue', hint: 'Review a business / service', linkLabel: 'Business review link', actions: ['review', 'rate', 'visit'] },
  { name: 'Browser Extension', slug: 'browser_extension', icon: Puzzle, tone: 'violet', hint: 'Install a browser extension', linkLabel: 'Extension link', actions: ['download', 'install', 'visit'] },
  { name: 'Software Download', slug: 'software_download', icon: MonitorDown, tone: 'blue', hint: 'Download software / file', linkLabel: 'Software download link', actions: ['download', 'install', 'visit'] },
  { name: 'Free Trial', slug: 'free_trial', icon: Sparkles, tone: 'amber', hint: 'Start a free trial', linkLabel: 'Free trial link', actions: ['trial', 'signup', 'verify', 'form'] },
  { name: 'Webinar Registration', slug: 'webinar_registration', icon: Presentation, tone: 'rose', hint: 'Register / attend a webinar', linkLabel: 'Webinar link', actions: ['attend', 'signup', 'form', 'visit'] },
  { name: 'Online Course Join', slug: 'online_course_join', icon: GraduationCap, tone: 'teal', hint: 'Join an online course', linkLabel: 'Course link', actions: ['attend', 'join', 'signup', 'visit'] },
  { name: 'Lead Form', slug: 'lead_form', icon: ClipboardCheck, tone: 'green', hint: 'Submit a lead form', linkLabel: 'Lead form link', actions: ['form', 'signup', 'visit'] },
  { name: 'Get a Quote', slug: 'get_quote', icon: FileSearch, tone: 'navy', hint: 'Request a price quote', linkLabel: 'Quote link', actions: ['form', 'compare', 'visit'] },
  { name: 'Product Wishlist', slug: 'product_wishlist', icon: Heart, tone: 'rose', hint: 'Add a product to wishlist', linkLabel: 'Product link', actions: ['wishlist', 'visit', 'click'] },
  { name: 'Add to Cart', slug: 'add_to_cart', icon: ShoppingCart, tone: 'amber', hint: 'Add a product to cart', linkLabel: 'Product link', actions: ['cart', 'visit', 'click'] },
  { name: 'Coupon / Offer Claim', slug: 'coupon_offer_claim', icon: TicketPercent, tone: 'green', hint: 'Claim a coupon / offer', linkLabel: 'Offer link', actions: ['claim', 'click', 'visit', 'signup'] },
  { name: 'Giveaway Entry', slug: 'giveaway_entry', icon: Gift, tone: 'violet', hint: 'Enter a giveaway / contest', linkLabel: 'Giveaway link', actions: ['claim', 'form', 'signup', 'visit'] },
  { name: 'Quiz Task', slug: 'quiz_task', icon: CircleHelp, tone: 'blue', hint: 'Answer quiz questions', linkLabel: 'Quiz link', actions: ['quiz', 'visit', 'signup'] },
  { name: 'Read Article', slug: 'read_article', icon: Newspaper, tone: 'teal', hint: 'Read an article / news', linkLabel: 'Article link', actions: ['read', 'stay', 'visit'] },
  { name: 'Blog Read & Comment', slug: 'blog_read_comment', icon: BookOpen, tone: 'amber', hint: 'Read a blog & comment', linkLabel: 'Blog link', actions: ['read', 'comment', 'visit'] },
  { name: 'Price Comparison', slug: 'price_comparison', icon: Scale, tone: 'blue', hint: 'Compare product prices', linkLabel: 'Product / price link', actions: ['compare', 'search', 'visit', 'click'] },
  { name: 'Online Store Visit', slug: 'online_store_visit', icon: Store, tone: 'rose', hint: 'Visit an online store', linkLabel: 'Store link', actions: ['visit', 'click', 'stay', 'compare'] },
  { name: 'Email Verification', slug: 'email_verification', icon: MailCheck, tone: 'green', hint: 'Verify an email account', linkLabel: 'Verification link', actions: ['verify', 'signup', 'form'] },
  { name: 'Account Activation', slug: 'account_activation', icon: BadgeCheck, tone: 'navy', hint: 'Activate a new account', linkLabel: 'Activation link', actions: ['verify', 'signup', 'install'] },
  { name: 'Data Entry', slug: 'data_entry', icon: Database, tone: 'teal', hint: 'Enter / check online data', linkLabel: 'Data entry link', actions: ['form', 'visit', 'click'] },
  { name: 'Bug Report', slug: 'bug_report', icon: Bug, tone: 'red', hint: 'Find & report a bug', linkLabel: 'App / website link', actions: ['test', 'feedback', 'form'] },
  { name: 'Other Link Task', slug: 'other_link', icon: Link2, tone: 'navy', hint: 'Any other link work', linkLabel: 'Task link', actions: ['click', 'visit', 'signup', 'download', 'form', 'share'] },
]

export const TASK_TYPES: { value: string; label: string }[] =
  TASK_CATEGORIES.map((c) => ({ value: c.slug, label: c.name }))

export function taskCategory(nameOrSlug: string | null | undefined): TaskCategory {
  return (
    TASK_CATEGORIES.find((c) => c.name === nameOrSlug || c.slug === nameOrSlug) ??
    TASK_CATEGORIES[TASK_CATEGORIES.length - 1]
  )
}

const EMPTY_SELECTED: Record<VideoCampaignActionType, boolean> = {
  view: false, like: false, comment: false, share: false, subscribe: false,
  follow: false, repost: false, join: false, save: false, click: false,
  visit: true, signup: false, download: false, install: false, rate: false, review: false,
  stay: false, boost: false, ad: false, search: false, form: false,
  test: false, feedback: false, wishlist: false, cart: false, claim: false, quiz: false,
  read: false, trial: false, attend: false, verify: false, compare: false, watch_ads: false,
}

export function CreateTaskForm({ onCreated }: { onCreated?: () => void }) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [category, setCategory] = useState<TaskCategory>(TASK_CATEGORIES[0])
  const [selected, setSelected] = useState<Record<VideoCampaignActionType, boolean>>({ ...EMPTY_SELECTED })
  const [title, setTitle] = useState('')
  const [link, setLink] = useState('')
  const [addLink, setAddLink] = useState(true)
  const [description, setDescription] = useState('')
  const [reward, setReward] = useState('')
  const [quantity, setQuantity] = useState('')
  const [proofImages, setProofImages] = useState(1)
  const [connMode, setConnMode] = useState<ConnectionMode>('none')
  const [connNote, setConnNote] = useState('')
  const [deviceTarget, setDeviceTarget] = useState<DeviceTarget>('both')
  const [imageState, setImageState] = useState<CampaignImageState>({ file: null, removed: false })
  const [balance, setBalance] = useState(0)
  const [spendFee, setSpendFee] = useState(0)
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  const rewardNum = Math.round((Number(reward) || 0) * 1000) / 1000
  const quantityNum = Math.floor(Number(quantity) || 0)
  const availableActions = useMemo(() => CAMPAIGN_ACTIONS.filter((a) => category.actions.includes(a.type)), [category])
  const selectedActions = useMemo(
    () => availableActions.filter((a) => selected[a.type]).map((a) => a.type),
    [availableActions, selected],
  )
  const totalCost = rewardNum > 0 && quantityNum >= 1
    ? applySpendFee(rewardNum * quantityNum, spendFee)
    : null
  const insufficient = totalCost !== null && totalCost > balance

  const liveTick = useLiveTick(5000)
  useEffect(() => {
    if (!user) return
    void fetchSpendFeePercent().then(setSpendFee)
    void fetchWallet(user.id).then((w) => {
      setBalance(Number(w?.publisher_balance ?? 0))
    })
  }, [user?.id, liveTick])

  const pickCategory = (cat: TaskCategory) => {
    setCategory(cat)
    setSelected((prev) => {
      const next = { ...prev }
      for (const a of CAMPAIGN_ACTIONS) if (!cat.actions.includes(a.type)) next[a.type] = false
      if (!cat.actions.some((t) => next[t])) next[cat.actions[0]] = true
      return next
    })
  }

  const createTask = async (e: FormEvent) => {
    e.preventDefault()
    if (!user) return
    setError('')
    setMsg('')
    if (selectedActions.length === 0) return setError(`Select at least one ${category.name} action.`)
    if (!title.trim()) return setError('Enter the title.')
    if (addLink && !link.trim().startsWith('http')) {
      return setError(`${category.linkLabel} must start with http:// or https:// — or turn off Add link.`)
    }
    if (!addLink && !description.trim()) {
      return setError('Without a link, write a description so workers can search and find it themselves.')
    }
    if (!(rewardNum > 0) || rewardNum > 100000) return setError('Enter the reward per task (Tk).')
    if (quantityNum < 1) return setError('Enter how many tasks you want.')
    if (proofImages < 1 || proofImages > 5) return setError('Proof images must be between 1 and 5.')

    setBusy(true)
    let imageUrl: string | null = null
    if (imageState.file) {
      try {
        imageUrl = await uploadCampaignImage(user.id, imageState.file)
      } catch (err) {
        setBusy(false)
        return setError(err instanceof Error ? err.message : 'Image upload failed.')
      }
    }
    const base = {
      title: title.trim(),
      description: description.trim(),
      type: category.slug,
      platform: category.name,
      url: addLink ? link.trim() : null,
      ...(imageUrl ? { image_url: imageUrl } : {}),
      reward: rewardNum,
      country: null,
      proxy: connMode === 'proxy',
      status: 'draft',
      created_by: user.id,
    }
    let ins = await supabase
      .from('tasks')
      .insert({
        ...base,
        required_actions: selectedActions,
        proof_images: proofImages,
        quantity: quantityNum,
        device_target: deviceTarget,
        ...connectionColumns(connMode, connNote),
      })
      .select('id')
      .single()
    // Before migration 0042 the professional columns do not exist yet:
    // retry without them so creating still works (full system activates
    // the moment 0042 is run).
    // Before migration 0044 the device_target column does not exist
    // yet: retry the same insert without it (badge reads as Both).
    if (ins.error && /device_target/i.test(ins.error.message)) {
      ins = await supabase
        .from('tasks')
        .insert({
          ...base,
          required_actions: selectedActions,
          proof_images: proofImages,
          quantity: quantityNum,
          ...connectionColumns(connMode, connNote),
        })
        .select('id')
        .single()
    }
    if (ins.error && /required_actions|proof_images|quantity|vpn_|schema cache|column/i.test(ins.error.message)) {
      ins = await supabase.from('tasks').insert(base).select('id').single()
    }
    if (ins.error || !ins.data) {
      if (imageUrl) await deleteCampaignImage(imageUrl)
      setBusy(false)
      return setError(ins.error?.message ?? 'Could not create the task.')
    }
    const { error: pubErr } = await supabase
      .from('tasks')
      .update({ status: 'active' })
      .eq('id', ins.data.id)
    setBusy(false)
    if (pubErr) return setError(`Saved as draft, but publishing failed: ${pubErr.message}`)
    setMsg('Task created and live for workers! You pay only when you approve proof.')
    setTitle('')
    setLink('')
    setDescription('')
    setReward('')
    setQuantity('')
    setConnMode('none')
    setConnNote('')
    setDeviceTarget('both')
    setImageState({ file: null, removed: false })
    if (onCreated) onCreated()
    else navigate('/tasks')
  }

  return (
    <>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {msg ? <Notice tone="ok">{msg}</Notice> : null}
      <Card className="mt vc-create-card">
        <form onSubmit={createTask}>
          <div className="vc-step">
            <span className="vc-step-num">1</span>
            <span className="vc-step-title">Task category</span>
            <span className="vc-step-hint">link work only — select one</span>
          </div>
          <div className="vc-action-grid task-compact-grid" role="radiogroup" aria-label="Task category">
            {TASK_CATEGORIES.map((c) => (
              <button
                key={c.slug}
                type="button"
                role="radio"
                aria-checked={category.slug === c.slug}
                className={`vc-action-card${category.slug === c.slug ? ' vc-action-card-active' : ''}`}
                onClick={() => pickCategory(c)}
              >
                <Icon3D icon={c.icon} tone={c.tone} size="md" className="vc-action-icon-tile" />
                <span className="vc-action-card-label">{c.name}</span>
                <span className="vc-action-card-hint">{c.hint}</span>
                {category.slug === c.slug ? <span className="vc-action-card-check" aria-hidden="true"><Check size={14} strokeWidth={3.2} /></span> : null}
              </button>
            ))}
          </div>

          <div className="vc-step">
            <span className="vc-step-num">2</span>
            <span className="vc-step-title">Actions</span>
            <span className="vc-step-hint">one or all — done together in one task</span>
          </div>
          <div className="vc-action-grid task-compact-grid">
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
              placeholder='Website / app / link name'
              maxLength={200}
            />
          </Field>
          <div className="vc-vpn-box">
            <button type="button" role="switch" aria-checked={addLink}
              className={`vc-vpn-toggle${addLink ? ' vc-vpn-on' : ''}`}
              onClick={() => setAddLink((v) => !v)}>
              <span className="vc-vpn-toggle-text">
                <Icon3D icon={Link2} tone={addLink ? 'blue' : 'grey'} size="sm" />
                <span><strong>Add link</strong><small>{addLink ? category.linkLabel : 'No link — workers search it themselves'}</small></span>
              </span>
              <span className="vc-switch" aria-hidden="true"><span /></span>
            </button>
            {addLink ? (
              <Field label={category.linkLabel}>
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
                ? 'Guideline for workers — e.g. stay 30 seconds, sign up, screenshot the home screen…'
                : 'e.g. Search the app name on Play Store, install it, sign up and screenshot…'}
              maxLength={2000}
              rows={3}
            />
          </Field>

          <CampaignImagePicker state={imageState} onChange={setImageState} label="Task image (optional)" />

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
            <span className="vc-step-title">VPN / Proxy</span>
            <span className="vc-step-hint">select one — worker sees it on the task</span>
          </div>
          <ConnectionModePicker mode={connMode} note={connNote} onMode={setConnMode} onNote={setConnNote} />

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
              <span>{totalCost !== null ? formatTaka(totalCost) : 'Enter reward & quantity'}</span>
            </div>
            <div className="vc-summary-row vc-summary-balance">
              <span className="vc-sum-label"><Icon3D icon={Wallet} tone="green" size="sm" /> Deposit balance</span>
              <span>{formatTaka(balance)}</span>
            </div>
          </div>

          {insufficient && totalCost !== null ? (
            <Notice tone="warn">
              <TriangleAlert size={16} className="inline-ico" /> Total is more than your Deposit balance — you pay per approval, deposit {formatTaka(totalCost - balance)} more to approve all.{' '}
              <Link to="/wallet">Deposit from Wallet →</Link>
            </Notice>
          ) : null}

          <Button tone="gold" block type="submit" disabled={busy || totalCost === null}>
            <Rocket size={18} className="inline-ico" />{' '}
            {busy ? 'Creating…' : totalCost !== null ? `Create task (${formatTaka(totalCost)})` : 'Create task'}
          </Button>
        </form>
      </Card>
    </>
  )
}

export function CreateTaskPage() {
  const { mode } = useAuth()
  if (mode !== 'publisher') {
    return (
      <div className="page">
        <Card>
          <Notice tone="warn">
            Switch to Publisher mode in Account to create tasks.
          </Notice>
          <Link to="/account">
            <Button tone="gold" block>
              Go to Account → switch to Publisher
            </Button>
          </Link>
        </Card>
      </div>
    )
  }
  return (
    <div className="page">
      <CreateTaskForm />
    </div>
  )
}
