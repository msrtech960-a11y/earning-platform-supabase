// ---------------------------------------------------------------------------
// AccountPage — profile, earnings, referral, notifications, password.
// Professional 3D design: navy profile hero with a 3D avatar PNG, each
// section in its own 3D card with a 3D PNG header image, arranged in one
// clean column. Change password is behind a Change button: the form asks
// for the OLD password (verified by re-signing in), then the NEW password
// + confirmation. The referral link box is click-to-copy — tap anywhere
// on it and the link is copied.
// ---------------------------------------------------------------------------
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowDownToLine,
  Check,
  Copy,
  Eye,
  EyeOff,
  Link2,
  Lock,
  LogOut,
  TrendingUp,
  Users,
  Wallet,
  ArrowLeftRight, Banknote, CalendarDays, DollarSign, Camera, ChevronRight, Crown, FileText, Gift, HardHat, Hourglass, ImagePlus, KeyRound, LifeBuoy, Megaphone, Receipt, RotateCcw, Save, ShieldCheck, Star, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { isNativeApp } from '../services/admob.service'
import { useAppConfig } from '../lib/appConfig'
import { useLiveTick } from '../lib/liveSync'
import { fetchPendingBalance, fetchReferralStats, fetchSettings, fetchWallet, referralLink, settingBool } from '../lib/data'
import { fetchClaimedLevelIds, fetchLevels, type LevelRow } from '../lib/levels'
import type { AccountMode, Wallet as WalletData } from '../lib/types'
import { VerifyBadgeButton } from '../components/VerifyCard'
import {
  getDisplayCurrency,
  setDisplayCurrency,
  type DisplayCurrency,
} from '../lib/currency'
import { LevelIcon } from '../components/LevelIcon'
import {
  Avatar,
  Badge,
  Button,
  Card,
  formatDateOnly,
  formatTaka,
  Icon3D,
  isVerifiedProfile,
  LevelChip,
  memberLevel,
  Notice,
  Spinner,
  StatCard,
  TextInput,
} from '../components/ui'

// Generated avatar pictures (public storage, site-images bucket).
// Avatar is a picture only — no emoji avatars (owner request).
const AVATAR_IMAGE_BASE =
  'https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/avatars'
const avatarPics = (kind: string) =>
  [1, 2, 3, 4].map((n) => `${AVATAR_IMAGE_BASE}/avatar-${kind}-${n}.png`)
const AVATAR_CATEGORIES: { title: string; label: string; pictures: string[] }[] = [
  { title: 'Featured', label: 'featured', pictures: ['/img/3d-avatar.png'] },
  { title: 'Boys', label: 'boy', pictures: avatarPics('boy') },
  { title: 'Girls', label: 'girl', pictures: avatarPics('girl') },
  { title: 'Men', label: 'man', pictures: avatarPics('men') },
  { title: 'Women', label: 'woman', pictures: avatarPics('women') },
  { title: 'Elderly', label: 'elderly', pictures: avatarPics('elderly') },
]

const MODE_META: Record<
  AccountMode,
  { icon: typeof HardHat; tone: 'violet' | 'amber'; title: string; sub: string; features: string[] }
> = {
  worker: {
    icon: HardHat,
    tone: 'violet',
    title: 'Worker',
    sub: 'Earn by tasks & videos',
    features: ['Complete tasks & earn', 'Watch videos & earn', 'Withdraw your money'],
  },
  publisher: {
    icon: Megaphone,
    tone: 'amber',
    title: 'Publisher',
    sub: 'Boost links & videos',
    features: ['Boost links & videos', 'Analytics on Home', 'Deposit for boosting'],
  },
}

export function AccountPage() {
  const nativeApp = isNativeApp()
  const credentialAutoComplete = nativeApp ? 'off' : undefined
  const { user, profile, isAdmin, signOut, mode, setMode } = useAuth()
  const appConfig = useAppConfig()
  const navigate = useNavigate()

  // Publisher mode can be switched off from GitHub app-config.json —
  // then everyone is forced back to Worker.
  useEffect(() => {
    if (!appConfig.features.publisherMode && mode === 'publisher') {
      void setMode('worker')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appConfig.features.publisherMode, mode])
  const [wallet, setWallet] = useState<WalletData | null>(null)
  const [pendingBalance, setPendingBalance] = useState(0)
  const [levels, setLevels] = useState<LevelRow[]>([])
  const [claimedLevelIds, setClaimedLevelIds] = useState<string[]>([])
  const [referralCount, setReferralCount] = useState(0)
  const [referralCommission, setReferralCommission] = useState(0)
  const [oldPassword, setOldPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPwForm, setShowPwForm] = useState(false)
  const [showOld, setShowOld] = useState(false)
  const [showNew, setShowNew] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')
  const [copiedLink, setCopiedLink] = useState(false)
  const [refLinkEnabled, setRefLinkEnabled] = useState(true)
  const [copiedCode, setCopiedCode] = useState(false)
  const [busy, setBusy] = useState(false)
  const [savedAvatar, setSavedAvatar] = useState<string | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [selectedImage, setSelectedImage] = useState<string | null>(null)
  const [avatarMsg, setAvatarMsg] = useState('')
  const [savingAvatar, setSavingAvatar] = useState(false)
  const [modePopupOpen, setModePopupOpen] = useState(false)
  const [selectedMode, setSelectedMode] = useState<AccountMode>('worker')
  const [modeBusy, setModeBusy] = useState(false)
  const [currency, setCurrency] = useState<DisplayCurrency>(getDisplayCurrency())
  const [currencyPopupOpen, setCurrencyPopupOpen] = useState(false)
  useEffect(() => {
    const onCurrency = () => {
      setCurrency(getDisplayCurrency())
    }
    window.addEventListener('tazup-currency', onCurrency)
    return () => window.removeEventListener('tazup-currency', onCurrency)
  }, [])
  const successTimer = useRef<number | null>(null)

  // Tapping a tile only opens the popup (preselecting the current mode);
  // the mode changes after the user selects + confirms inside it.
  const openModePopup = () => {
    setSelectedMode(mode)
    setModePopupOpen(true)
  }

  const closeModePopup = () => {
    if (successTimer.current) window.clearTimeout(successTimer.current)
    successTimer.current = null
    setModePopupOpen(false)
  }

  const confirmMode = async () => {
    if (modeBusy) return
    if (selectedMode === mode) {
      closeModePopup()
      return
    }
    setModeBusy(true)
    await setMode(selectedMode)
    setModeBusy(false)
    closeModePopup()
  }

  useEffect(() => {
    if (!modePopupOpen && !currencyPopupOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeModePopup()
        setCurrencyPopupOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modePopupOpen, currencyPopupOpen])

  const liveTick = useLiveTick()
  useEffect(() => {
    if (!user) return
    let cancelled = false
    ;(async () => {
      const [w, pending, lv, claimedIds, settings] = await Promise.all([
        fetchWallet(user.id),
        fetchPendingBalance(user.id),
        fetchLevels(),
        fetchClaimedLevelIds(user.id),
        fetchSettings(),
      ])
      if (!cancelled) setRefLinkEnabled(settingBool(settings, 'referral_link_enabled', true))
      if (cancelled) return
      setWallet(w)
      setPendingBalance(pending)
      setLevels(lv)
      setClaimedLevelIds(claimedIds)
      if (profile) {
        const stats = await fetchReferralStats(profile)
        if (cancelled) return
        setReferralCount(stats.count)
        setReferralCommission(stats.totalCommission)
      }
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, profile?.id, liveTick])

  if (loading) return <Spinner />

  const copyCode = async () => {
    if (!profile?.referral_code) return
    try {
      await navigator.clipboard.writeText(profile.referral_code)
      setCopiedCode(true)
      window.setTimeout(() => setCopiedCode(false), 2000)
    } catch {
      // Clipboard unavailable — the code is shown in full above.
    }
  }

  const copyLink = async () => {
    if (!profile?.referral_code) return
    try {
      await navigator.clipboard.writeText(referralLink(profile.referral_code))
      setCopiedLink(true)
      window.setTimeout(() => setCopiedLink(false), 2000)
    } catch {
      // Clipboard unavailable — the link is shown in full above.
    }
  }

  const changePassword = async (e: FormEvent) => {
    e.preventDefault()
    if (newPassword.length < 6) {
      setError('New password must be at least 6 characters.')
      return
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }
    if (!user?.email) {
      setError('Could not verify your account.')
      return
    }
    setError('')
    setMsg('')
    setBusy(true)
    // The old password must be correct first: re-sign in with it. If it
    // is wrong, nothing changes and the user is told so plainly.
    const { error: authErr } = await supabase.auth.signInWithPassword({
      email: user.email,
      password: oldPassword,
    })
    if (authErr) {
      setBusy(false)
      setError('Old password is wrong.')
      return
    }
    const { error: err } = await supabase.auth.updateUser({ password: newPassword })
    setBusy(false)
    if (err) {
      setError(err.message)
      return
    }
    setOldPassword('')
    setNewPassword('')
    setConfirmPassword('')
    setShowPwForm(false)
    setMsg('Password changed.')
  }

  const logOut = async () => {
    await signOut()
    navigate('/login')
  }

  // Current avatar picture: just-saved value wins, then the profile row,
  // then the auth metadata mirror. Avatar shows the default picture when
  // none of these is set.
  const currentImage =
    savedAvatar ??
    profile?.avatar_url ??
    (user?.user_metadata?.avatar_url as string | undefined) ??
    null
  const verified = isVerifiedProfile(profile)

  const openPicker = () => {
    setSelectedImage(currentImage ?? '/img/3d-avatar.png')
    setAvatarMsg('')
    setPickerOpen(true)
  }

  const saveAvatar = async () => {
    if (!user || savingAvatar || !selectedImage) return
    setSavingAvatar(true)
    setAvatarMsg('')
    // Picture only: saving a picture clears any old emoji avatar.
    // Profile row first; auth metadata mirror as fallback so the
    // choice sticks either way.
    const patch = { avatar_url: selectedImage, avatar_emoji: null }
    const { error: profileErr } = await supabase
      .from('profiles')
      .update(patch)
      .eq('id', user.id)
    const { error: metaErr } = await supabase.auth.updateUser({ data: patch })
    setSavingAvatar(false)
    if (profileErr && metaErr) {
      setAvatarMsg('Could not save your avatar. Please try again.')
      return
    }
    setSavedAvatar(selectedImage)
    setPickerOpen(false)
  }

  const link = profile?.referral_code ? referralLink(profile.referral_code) : ''

  return (
    <div className="page account-page">
      {error ? <Notice tone="error">{error}</Notice> : null}
      {msg ? <Notice tone="ok">{msg}</Notice> : null}

      {/* ---- Profile hero ---- */}
      <div className="profile-hero">
        <div className="profile-hero-main">
          <button
            type="button"
            className="avatar-tap"
            onClick={openPicker}
            aria-label="Change avatar"
            title="Tap to change avatar"
          >
            <Avatar name={profile?.name} imageUrl={currentImage} size="xl" verified={verified} />
            <span className="avatar-tap-cam" aria-hidden="true"><Camera size={16} strokeWidth={2.4} /></span>
          </button>
          <div className="profile-hero-info">
            <h2 className="profile-hero-name">
              {profile?.name ?? 'User'}
              <VerifyBadgeButton />
            </h2>
            <p className="profile-email">{profile?.email ?? user?.email ?? ''}</p>
            <p className="profile-joined"><CalendarDays size={14} className="inline-ico" /> Member since {formatDateOnly(profile?.created_at)}</p>
            <div className="profile-hero-level">
              <LevelChip totalEarned={Number(wallet?.total_earned ?? 0)} levels={levels} claimedIds={claimedLevelIds} />
            </div>
          </div>
        </div>
        <div className="profile-hero-foot">
          <Badge tone={isAdmin ? 'gold' : 'navy'}>{isAdmin ? <><Crown size={13} className="inline-ico" /> Admin</> : <><Star size={13} className="inline-ico" /> Member</>}</Badge>
          <span className="profile-balance">
            <Wallet size={15} /> {formatTaka(mode === 'publisher' ? (wallet?.publisher_balance ?? 0) : (wallet?.balance ?? 0))}
          </span>
        </div>
      </div>

      {avatarMsg ? <Notice tone="ok">{avatarMsg}</Notice> : null}

      {/* ---- Member status (moved from Home, William 2026-12-13) ---- */}
      {(() => {
        const totalEarned = Number(wallet?.total_earned ?? 0)
        const level = memberLevel(totalEarned, levels, claimedLevelIds)
        const target = level.target
        return (
          <Card className="mt">
            <div className="level-progress-head">
              <span className="level-icon-tile">
                <LevelIcon value={target?.emoji ?? level.emoji} size={52} />
              </span>
              <div>
                <h3 className="level-card-title">
                  {level.completed
                    ? `${level.completed.name} member`
                    : target
                      ? `Level ${level.targetIndex + 1} · ${target.name}`
                      : `${level.name} member`}
                  {level.completed && target ? <LevelIcon value={target.emoji} size={26} /> : null}
                </h3>
                <p className="small muted">
                  {level.allDone
                    ? 'You reached the highest level!'
                    : target && level.remaining > 0
                      ? `Earn ${formatTaka(level.remaining)} more to complete ${target.name}`
                      : target
                        ? `${target.name} complete — reward on the way!`
                        : ''}
                  {target && target.reward > 0 ? ` · Reward ${formatTaka(target.reward)}` : ''}
                </p>
              </div>
            </div>
            <div
              className="level-progress"
              role="progressbar"
              aria-valuenow={Math.round(level.progress * 100)}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Progress to complete this level"
            >
              <div className="level-progress-fill" style={{ width: `${Math.round(level.progress * 100)}%` }} />
            </div>
          </Card>
        )
      })()}



      {appConfig.features.publisherMode ? (
        <>
      {/* ---- Account type (Worker / Publisher) ---- */}
      <Card className="mt">
        <button
          type="button"
          className="account-type-row"
          onClick={openModePopup}
          aria-haspopup="dialog"
          aria-label={`Account type: ${MODE_META[mode].title}. Tap to change.`}
        >
          <span className="account-type-icon" aria-hidden="true">
            <Icon3D icon={MODE_META[mode].icon} tone={MODE_META[mode].tone} size="md" />
          </span>
          <span className="account-type-text">
            <span className="account-type-label"><ArrowLeftRight size={15} className="inline-ico" /> Account type</span>
            <span className="account-type-value">
              {MODE_META[mode].title} · {MODE_META[mode].sub}
            </span>
          </span>
          <span className="account-type-change">
            Change <span aria-hidden="true">›</span>
          </span>
        </button>
      </Card>

        </>
      ) : null}

      {/* ---- Display currency (Tk / USD) ---- */}
      <Card className="mt currency-card">
        <button
          type="button"
          className="currency-row currency-row-btn"
          onClick={() => setCurrencyPopupOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={currencyPopupOpen}
          aria-label={`Currency: ${currency === 'Tk' ? 'Taka' : 'US Dollar'}. Tap to change.`}
        >
          <span className="currency-label">
            <Icon3D icon={ArrowLeftRight} tone="teal" size="sm" />
            <b>Currency</b>
          </span>
          <span className="currency-current">
            <Icon3D icon={currency === 'Tk' ? Banknote : DollarSign} tone={currency === 'Tk' ? 'green' : 'gold'} size="sm" />
            <b>{currency === 'Tk' ? '৳ Tk' : '$ USD'}</b>
            <ChevronRight size={17} />
          </span>
        </button>
      </Card>

      {/* ---- Earnings stats ---- */}
      <div className="stat-grid account-stats-grid mt">
        <StatCard
          label="Main Balance"
          value={formatTaka(wallet?.balance ?? 0)}
          icon={<Icon3D icon={Wallet} tone="gold" size="sm" />}
        />
        <StatCard
          label="Pending Balance"
          value={formatTaka(pendingBalance)}
          icon={<Icon3D icon={Hourglass} tone="amber" size="sm" />}
        />
        <StatCard
          label="Total earned"
          value={formatTaka(wallet?.total_earned ?? 0)}
          icon={<Icon3D icon={TrendingUp} tone="green" size="sm" />}
        />
        <StatCard
          label="Total withdrawn"
          value={formatTaka(wallet?.total_withdrawn ?? 0)}
          icon={<Icon3D icon={ArrowDownToLine} tone="blue" size="sm" />}
        />
      </div>

      {/* ---- Quick actions: transactions (+ support for publishers) ---- */}
      <div className="account-quick-actions mt">
        <button type="button" className="account-quick-btn" onClick={() => navigate('/transactions')}>
          <Icon3D icon={Receipt} tone="blue" size="md" />
          <span className="account-quick-text">
            <b>Transaction history</b>
            <small>All deposits, earnings &amp; boosts</small>
          </span>
          <ChevronRight size={18} className="account-quick-chev" />
        </button>
        {mode === 'publisher' ? (
          <button type="button" className="account-quick-btn" onClick={() => navigate('/support')}>
            <Icon3D icon={LifeBuoy} tone="rose" size="md" />
            <span className="account-quick-text">
              <b>Support ticket</b>
              <small>Open a ticket, get admin reply</small>
            </span>
            <ChevronRight size={18} className="account-quick-chev" />
          </button>
        ) : null}
      </div>

      {appConfig.features.referrals ? (
        <>
      {/* ---- Refer & earn ---- */}
      <Card className="mt">
        <div className="account-section-head">
          <img className="account-section-img" src="https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/3d-gift-coins.png" alt="Referral gift with gold coins" />
          <div>
            <h3 className="h-ico"><Icon3D icon={Gift} tone="rose" size="sm" /> Refer &amp; earn</h3>
            <p>{refLinkEnabled ? 'Share your link' : 'Share your code'} — you earn a commission on every verified deposit your referrals make.</p>
          </div>
        </div>
        {refLinkEnabled ? (
        <>
        <button
          type="button"
          className={`ref-link-box${copiedLink ? ' copied' : ''}`}
          onClick={() => void copyLink()}
          title="Tap to copy your referral link"
        >
          <Link2 size={18} className="ref-link-ico" />
          <span className="ref-link-text">{link || '—'}</span>
          {copiedLink ? <Check size={18} className="ref-link-check" /> : <Copy size={18} className="ref-link-copy" />}
        </button>
        <p className="ref-link-hint">{copiedLink ? 'Copied! Share it anywhere.' : 'Tap the link to copy it.'}</p>
        </>
        ) : null}
        <div className="ref-code-row">
          <span className="ref-code-label">Your code</span>
          <span className="mono ref-code">{profile?.referral_code ?? '—'}</span>
          <Button tone="ghost" className="btn-sm" onClick={copyCode}>
            {copiedCode ? <Check size={14} /> : <Copy size={14} />} {copiedCode ? 'Copied!' : 'Copy code'}
          </Button>
        </div>
        <div className="ref-stats">
          <div className="ref-stat">
            <Icon3D icon={Users} tone="blue" size="sm" />
            <b>{referralCount}</b>
            <span>People joined</span>
          </div>
          <div className="ref-stat">
            <Icon3D icon={Wallet} tone="gold" size="sm" />
            <b>{formatTaka(referralCommission)}</b>
            <span>Commission earned</span>
          </div>
        </div>
        <Button tone="navy" block className="mt" onClick={() => navigate('/share-earn')}>
          Open Share &amp; Earn
        </Button>
      </Card>

        </>
      ) : null}

      {/* ---- Change password ---- */}
      <Card className="mt">
        <div className="account-section-head">
          <img className="account-section-img" src="https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/3d-shield-lock.png" alt="Shield with a gold padlock" />
          <div>
            <h3 className="h-ico"><Icon3D icon={KeyRound} tone="blue" size="sm" /> Change password</h3>
            <p>Your old password is checked first — only then is the new one saved.</p>
          </div>
        </div>
        {!showPwForm ? (
          <Button tone="navy" block onClick={() => setShowPwForm(true)}>
            <KeyRound size={18} /> Change password
          </Button>
        ) : (
          <form onSubmit={changePassword} autoComplete={nativeApp ? 'off' : undefined}>
            <span className="auth-field-label">Old password</span>
            <div className="auth-field has-eye">
              <span className="auth-field-ico" aria-hidden="true">
                <Lock size={18} />
              </span>
              <TextInput
                type={showOld ? 'text' : 'password'}
                required
                value={oldPassword}
                onChange={(e) => setOldPassword(e.target.value)}
                placeholder="Your current password"
                autoComplete={credentialAutoComplete ?? 'current-password'}
              />
              <button
                type="button"
                className="auth-eye"
                onClick={() => setShowOld((v) => !v)}
                aria-label={showOld ? 'Hide old password' : 'Show old password'}
              >
                {showOld ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            <span className="auth-field-label">New password</span>
            <div className="auth-field has-eye">
              <span className="auth-field-ico" aria-hidden="true">
                <KeyRound size={18} />
              </span>
              <TextInput
                type={showNew ? 'text' : 'password'}
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="New password"
                autoComplete={credentialAutoComplete ?? 'new-password'}
              />
              <button
                type="button"
                className="auth-eye"
                onClick={() => setShowNew((v) => !v)}
                aria-label={showNew ? 'Hide new password' : 'Show new password'}
              >
                {showNew ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            <span className="auth-field-label">Confirm new password</span>
            <div className="auth-field has-eye">
              <span className="auth-field-ico" aria-hidden="true">
                <Check size={18} />
              </span>
              <TextInput
                type={showConfirm ? 'text' : 'password'}
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repeat new password"
                autoComplete={credentialAutoComplete ?? 'new-password'}
              />
              <button
                type="button"
                className="auth-eye"
                onClick={() => setShowConfirm((v) => !v)}
                aria-label={showConfirm ? 'Hide confirmation' : 'Show confirmation'}
              >
                {showConfirm ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            <p className="small muted">At least 6 characters.</p>
            <div className="pw-actions">
              <Button tone="gold" block type="submit" disabled={busy}>
                {busy ? 'Changing…' : 'Save new password'}
              </Button>
              <Button
                tone="ghost"
                block
                type="button"
                onClick={() => {
                  setShowPwForm(false)
                  setOldPassword('')
                  setNewPassword('')
                  setConfirmPassword('')
                  setError('')
                }}
              >
                Cancel
              </Button>
            </div>
          </form>
        )}
      </Card>


      {/* ---- Policies (in-app, William 2026-12-14) ---- */}
      <Card className="mt policies-card">
        <h3 className="h-ico"><Icon3D icon={ShieldCheck} tone="blue" size="sm" /> Policies</h3>
        {([
          { to: '/policy/privacy', label: 'Privacy Policy', icon: ShieldCheck, tone: 'blue' },
          { to: '/policy/terms', label: 'Terms of Service', icon: FileText, tone: 'violet' },
          { to: '/policy/refund', label: 'Refund & Withdrawal Policy', icon: RotateCcw, tone: 'gold' },
        ] as const).map((row) => (
          <button key={row.to} type="button" className="list-row" style={{ width: '100%', background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left' }} onClick={() => navigate(row.to)}>
            <span className="list-row-ico"><Icon3D icon={row.icon} tone={row.tone} size="sm" /></span>
            <span className="list-row-main"><span className="list-row-title">{row.label}</span></span>
            <ChevronRight size={18} />
          </button>
        ))}
      </Card>

      <div className="mt">
        <Button tone="danger" block onClick={logOut}>
          <LogOut size={18} /> Log out
        </Button>
      </div>

      <p className="app-version-footer">TazUp v{appConfig.appVersion}</p>

      {/* ---- Avatar picker sheet ---- */}
      {pickerOpen ? (
        <div className="sheet-overlay" role="dialog" aria-modal="true" aria-label="Choose your avatar">
          <div className="sheet">
            <div className="sheet-head">
              <h3 className="h-ico"><Icon3D icon={ImagePlus} tone="violet" size="sm" /> Choose your avatar</h3>
              <button
                type="button"
                className="sheet-close"
                onClick={() => setPickerOpen(false)}
                aria-label="Close"
              >
                
              <X size={17} strokeWidth={2.6} /></button>
            </div>
            <div className="sheet-preview">
              <Avatar
                name={profile?.name}
                imageUrl={selectedImage}
                size="xl"
                verified={verified}
              />
              <p className="small muted">Preview — tap Save to use this avatar.</p>
            </div>
            {AVATAR_CATEGORIES.map((cat) => (
              <div key={cat.title}>
                <h4 className="sheet-section">{cat.title}</h4>
                <div className="avatar-img-grid">
                  {cat.pictures.map((url) => (
                    <button
                      key={url}
                      type="button"
                      className={`avatar-img-btn${selectedImage === url ? ' selected' : ''}`}
                      onClick={() => setSelectedImage(url)}
                      aria-label={`Choose this ${cat.label} avatar`}
                      aria-pressed={selectedImage === url}
                    >
                      <img src={url} alt="" loading="lazy" />
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <div className="sheet-actions">
              <Button
                tone="gold"
                block
                onClick={() => void saveAvatar()}
                disabled={savingAvatar || !selectedImage}
              >
                {savingAvatar ? 'Saving…' : <><Save size={15} className="inline-ico" /> Save</>}
              </Button>
              <Button tone="ghost" block onClick={() => setPickerOpen(false)} disabled={savingAvatar}>
                Cancel
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {/* ---- Currency select popup ---- */}
      {currencyPopupOpen ? (
        <div
          className="mode-popup-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Select currency"
          onClick={() => setCurrencyPopupOpen(false)}
        >
          <div className="mode-popup currency-popup" onClick={(e) => e.stopPropagation()}>
            <div className="mode-popup-head">
              <h3 className="h-ico"><Icon3D icon={ArrowLeftRight} tone="teal" size="sm" /> Select currency</h3>
              <button type="button" className="sheet-close" onClick={() => setCurrencyPopupOpen(false)} aria-label="Close">
                <X size={17} strokeWidth={2.6} />
              </button>
            </div>
            <div className="currency-popup-options" role="radiogroup" aria-label="Display currency">
              <button
                type="button"
                role="radio"
                aria-checked={currency === 'Tk'}
                className={`currency-popup-option${currency === 'Tk' ? ' selected' : ''}`}
                onClick={() => { setDisplayCurrency('Tk'); setCurrencyPopupOpen(false) }}
              >
                <Icon3D icon={Banknote} tone="green" size="md" />
                <span className="currency-popup-main"><b>৳ Tk</b><small>Taka</small></span>
                {currency === 'Tk' ? <Check size={18} strokeWidth={3} className="currency-tick" /> : null}
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={currency === 'USD'}
                className={`currency-popup-option${currency === 'USD' ? ' selected' : ''}`}
                onClick={() => { setDisplayCurrency('USD'); setCurrencyPopupOpen(false) }}
              >
                <Icon3D icon={DollarSign} tone="gold" size="md" />
                <span className="currency-popup-main"><b>$ USD</b><small>Dollar</small></span>
                {currency === 'USD' ? <Check size={18} strokeWidth={3} className="currency-tick" /> : null}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* ---- Worker / Publisher switch popup ---- */}
      {modePopupOpen ? (
        <div
          className="mode-popup-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Switch account mode"
        >
          <div className="mode-popup" onClick={(e) => e.stopPropagation()}>
            <>
                <div className="mode-popup-head">
                  <h3 className="h-ico"><Icon3D icon={ArrowLeftRight} tone="teal" size="sm" /> Switch account mode</h3>
                  <button
                    type="button"
                    className="sheet-close"
                    onClick={closeModePopup}
                    aria-label="Close"
                  >
                    
                  <X size={17} strokeWidth={2.6} /></button>
                </div>
                <p className="small muted mode-popup-sub">
                  Choose how you want to use your account. Your balance stays the same.
                </p>
                <div className="mode-popup-options" role="radiogroup" aria-label="Account mode">
                  {(['worker', 'publisher'] as AccountMode[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      role="radio"
                      aria-checked={selectedMode === m}
                      className={`mode-popup-option mode-popup-option-${m}${
                        selectedMode === m ? ' selected' : ''
                      }`}
                      onClick={() => setSelectedMode(m)}
                    >
                      <Icon3D icon={MODE_META[m].icon} tone={MODE_META[m].tone} size="lg" />
                      <span className="mode-popup-option-main">
                        <span className="mode-popup-option-title">
                          {MODE_META[m].title}
                          {mode === m ? <span className="mode-current-badge">Current</span> : null}
                        </span>
                        {MODE_META[m].features.map((f) => (
                          <span key={f} className="mode-popup-feature">{f.trim()}</span>
                        ))}
                      </span>
                      <span
                        className={`mode-radio${selectedMode === m ? ' on' : ''}`}
                        aria-hidden="true"
                      />
                    </button>
                  ))}
                </div>
                <div className="mode-popup-actions">
                  <Button tone="ghost" block onClick={closeModePopup} disabled={modeBusy}>
                    Cancel
                  </Button>
                  <Button
                    tone="gold"
                    block
                    onClick={() => void confirmMode()}
                    disabled={modeBusy || selectedMode === mode}
                  >
                    {modeBusy
                      ? 'Switching…'
                      : selectedMode === mode
                        ? `Already ${MODE_META[mode].title} `
                        : `Confirm — become ${MODE_META[selectedMode].title}`}
                  </Button>
                </div>
            </>
          </div>
        </div>
      ) : null}
    </div>
  )
}
