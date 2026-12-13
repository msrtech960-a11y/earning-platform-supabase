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
import type { CSSProperties, FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowDownToLine,
  Bell,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Lock,
  LogOut,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useAppConfig } from '../lib/appConfig'
import { useLiveTick } from '../lib/liveSync'
import { fetchMyNotifications, fetchReferralStats, fetchWallet, referralLink } from '../lib/data'
import type { AccountMode, Notification, Wallet as WalletData } from '../lib/types'
import { VerifyBadgeButton } from '../components/VerifyCard'
import {
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  formatDate,
  formatDateOnly,
  formatTaka,
  Icon3D,
  isVerifiedProfile,
  LevelChip,
  memberLevel,
  Notice,
  PageHead,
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
  { title: '⭐ Featured', label: 'featured', pictures: ['/img/3d-avatar.png'] },
  { title: '👦 Boys', label: 'boy', pictures: avatarPics('boy') },
  { title: '👧 Girls', label: 'girl', pictures: avatarPics('girl') },
  { title: '👨 Men', label: 'man', pictures: avatarPics('men') },
  { title: '👩 Women', label: 'woman', pictures: avatarPics('women') },
  { title: '👴👵 Elderly', label: 'elderly', pictures: avatarPics('elderly') },
]

const MODE_META: Record<
  AccountMode,
  { emoji: string; title: string; sub: string; features: string[] }
> = {
  worker: {
    emoji: '👷',
    title: 'Worker',
    sub: 'Earn by tasks & videos',
    features: ['🎯 Complete tasks & earn', '🎬 Watch videos & earn', '💸 Withdraw your money'],
  },
  publisher: {
    emoji: '📢',
    title: 'Publisher',
    sub: 'Boost links & videos',
    features: ['🚀 Boost links & videos', '📊 Analytics on Home', '💳 Deposit for boosting'],
  },
}

// Deterministic CSS-confetti pieces for the mode-switch celebration.
const CONFETTI = Array.from({ length: 16 }, (_, i) => {
  const angle = (i / 16) * Math.PI * 2
  const dist = 74 + (i % 4) * 22
  return {
    x: Math.round(Math.cos(angle) * dist),
    y: Math.round(Math.sin(angle) * dist - 26),
    r: (i * 67) % 360,
    d: (i % 5) * 36,
  }
})

export function AccountPage() {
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
  const [notifications, setNotifications] = useState<Notification[]>([])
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
  const [copiedCode, setCopiedCode] = useState(false)
  const [busy, setBusy] = useState(false)
  const [savedAvatar, setSavedAvatar] = useState<string | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [selectedImage, setSelectedImage] = useState<string | null>(null)
  const [avatarMsg, setAvatarMsg] = useState('')
  const [savingAvatar, setSavingAvatar] = useState(false)
  const [modeMsg, setModeMsg] = useState('')
  const [modePopupOpen, setModePopupOpen] = useState(false)
  const [selectedMode, setSelectedMode] = useState<AccountMode>('worker')
  const [modeSuccess, setModeSuccess] = useState<AccountMode | null>(null)
  const [modeBusy, setModeBusy] = useState(false)
  const successTimer = useRef<number | null>(null)

  // Tapping a tile only opens the popup (preselecting the current mode);
  // the mode changes after the user selects + confirms inside it.
  const openModePopup = () => {
    setSelectedMode(mode)
    setModeSuccess(null)
    setModePopupOpen(true)
  }

  const closeModePopup = () => {
    if (successTimer.current) window.clearTimeout(successTimer.current)
    successTimer.current = null
    setModePopupOpen(false)
    setModeSuccess(null)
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
    setModeMsg(
      selectedMode === 'publisher'
        ? '📢 Publisher mode on — deposit money and boost your links & videos.'
        : '👷 Worker mode on — complete tasks & watch videos to earn.',
    )
    setModeSuccess(selectedMode)
    successTimer.current = window.setTimeout(closeModePopup, 1600)
  }

  useEffect(() => {
    if (!modePopupOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeModePopup()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modePopupOpen])

  const liveTick = useLiveTick()
  useEffect(() => {
    if (!user) return
    let cancelled = false
    ;(async () => {
      const [w, notes] = await Promise.all([fetchWallet(user.id), fetchMyNotifications(user.id)])
      if (cancelled) return
      setWallet(w)
      setNotifications(notes)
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

  const markRead = async (n: Notification) => {
    if (n.read) return
    setNotifications((prev) => prev.map((x) => (x.id === n.id ? { ...x, read: true } : x)))
    await supabase.from('notifications').update({ read: true }).eq('id', n.id)
  }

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
    setAvatarMsg('Avatar saved ✅')
  }

  const link = profile?.referral_code ? referralLink(profile.referral_code) : ''

  return (
    <div className="page">
      <PageHead title="My Account" sub="Your profile, earnings and settings." />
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
            <span className="avatar-tap-cam" aria-hidden="true">📸</span>
          </button>
          <div className="profile-hero-info">
            <h2 className="profile-hero-name">
              {profile?.name ?? 'User'}
              <VerifyBadgeButton />
            </h2>
            <p className="profile-email">{profile?.email ?? user?.email ?? ''}</p>
            <p className="profile-joined">📅 Member since {formatDateOnly(profile?.created_at)}</p>
            <div className="profile-hero-level">
              <LevelChip totalEarned={Number(wallet?.total_earned ?? 0)} />
            </div>
          </div>
        </div>
        <div className="profile-hero-foot">
          <Badge tone={isAdmin ? 'gold' : 'navy'}>{isAdmin ? '👑 Admin' : '⭐ Member'}</Badge>
          <span className="profile-balance">
            <Wallet size={15} /> {formatTaka(mode === 'publisher' ? (wallet?.publisher_balance ?? 0) : (wallet?.balance ?? 0))}
          </span>
        </div>
      </div>

      {avatarMsg ? <Notice tone="ok">{avatarMsg}</Notice> : null}

      {/* ---- Member status (moved from Home, William 2026-12-13) ---- */}
      {(() => {
        const totalEarned = Number(wallet?.total_earned ?? 0)
        const level = memberLevel(totalEarned)
        return (
          <Card className="mt">
            <div className="level-progress-head">
              <span className="png-tile png-tile-sm">
                <img src="https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/3d-trophy.png" alt="Gold trophy" />
              </span>
              <div>
                <h3>
                  {level.emoji} {level.name} member
                </h3>
                <p className="small muted">
                  {level.next
                    ? `Earn ${formatTaka(Math.max(0, level.next.min - totalEarned))} more to reach ${level.next.emoji} ${level.next.name}`
                    : '👑 You reached the highest level — Legend!'}
                </p>
              </div>
            </div>
            <div
              className="level-progress"
              role="progressbar"
              aria-valuenow={Math.round(level.progress * 100)}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Progress to next level"
            >
              <div className="level-progress-bar" style={{ width: `${Math.round(level.progress * 100)}%` }} />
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
            <span className="mode-option-emoji">{MODE_META[mode].emoji}</span>
          </span>
          <span className="account-type-text">
            <span className="account-type-label">🔀 Account type</span>
            <span className="account-type-value">
              {MODE_META[mode].title} · {MODE_META[mode].sub}
            </span>
          </span>
          <span className="account-type-change">
            Change <span aria-hidden="true">›</span>
          </span>
        </button>
        {modeMsg ? <Notice tone="ok">{modeMsg}</Notice> : null}
      </Card>

        </>
      ) : null}

      {/* ---- Earnings stats ---- */}
      <div className="stat-grid mt">
        <StatCard
          label={mode === 'publisher' ? '📣 Publisher balance' : '💰 Worker balance'}
          value={formatTaka(mode === 'publisher' ? (wallet?.publisher_balance ?? 0) : (wallet?.balance ?? 0))}
          icon={<Icon3D icon={Wallet} tone="gold" size="sm" />}
        />
        <StatCard
          label="📈 Total earned"
          value={formatTaka(wallet?.total_earned ?? 0)}
          icon={<Icon3D icon={TrendingUp} tone="green" size="sm" />}
        />
        <StatCard
          label="💸 Total withdrawn"
          value={formatTaka(wallet?.total_withdrawn ?? 0)}
          icon={<Icon3D icon={ArrowDownToLine} tone="blue" size="sm" />}
        />
      </div>

      {appConfig.features.referrals ? (
        <>
      {/* ---- Refer & earn ---- */}
      <Card className="mt">
        <div className="account-section-head">
          <img className="account-section-img" src="https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/3d-gift-coins.png" alt="Referral gift with gold coins" />
          <div>
            <h3>🎁 Refer &amp; earn</h3>
            <p>Share your link — you earn a commission on every verified deposit your referrals make.</p>
          </div>
        </div>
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
      </Card>

        </>
      ) : null}

      {/* ---- Change password ---- */}
      <Card className="mt">
        <div className="account-section-head">
          <img className="account-section-img" src="https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/3d-shield-lock.png" alt="Shield with a gold padlock" />
          <div>
            <h3>🔐 Change password</h3>
            <p>Your old password is checked first — only then is the new one saved.</p>
          </div>
        </div>
        {!showPwForm ? (
          <Button tone="navy" block onClick={() => setShowPwForm(true)}>
            <KeyRound size={18} /> Change password
          </Button>
        ) : (
          <form onSubmit={changePassword}>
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
                autoComplete="current-password"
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
                autoComplete="new-password"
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
                autoComplete="new-password"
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

      {/* ---- Notifications ---- */}
      <Card className="mt">
        <div className="account-section-head">
          <Icon3D icon={Bell} tone="navy" size="md" />
          <div>
            <h3>🔔 Notifications</h3>
            <p>Updates about your tasks, deposits and withdrawals.</p>
          </div>
        </div>
        {notifications.length === 0 ? (
          <EmptyState title="🔕 No notifications" body="Updates about your tasks, deposits and withdrawals will appear here." />
        ) : (
          notifications.map((n) => (
            <div
              key={n.id}
              className="list-row"
              onClick={() => void markRead(n)}
              style={{ cursor: n.read ? 'default' : 'pointer' }}
            >
              <div className="list-row-main">
                <div className="list-row-title">
                  {n.title} {!n.read ? '•' : ''}
                </div>
                <div className="list-row-sub">{n.body}</div>
                <div className="list-row-sub">{formatDate(n.created_at)}</div>
              </div>
            </div>
          ))
        )}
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
              <h3>📸 Choose your avatar</h3>
              <button
                type="button"
                className="sheet-close"
                onClick={() => setPickerOpen(false)}
                aria-label="Close"
              >
                ✕
              </button>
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
                {savingAvatar ? 'Saving…' : 'Save 💾'}
              </Button>
              <Button tone="ghost" block onClick={() => setPickerOpen(false)} disabled={savingAvatar}>
                Cancel
              </Button>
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
          onClick={modeSuccess ? closeModePopup : undefined}
        >
          <div className="mode-popup" onClick={(e) => e.stopPropagation()}>
            {modeSuccess ? (
              <div className="mode-success" onClick={closeModePopup}>
                <div className="mode-success-stage" aria-hidden="true">
                  <span className="mode-success-ring" />
                  <span className="mode-success-icon">{MODE_META[modeSuccess].emoji}</span>
                  {CONFETTI.map((c, i) => (
                    <span
                      key={i}
                      className="mode-confetti"
                      style={
                        {
                          '--cx': `${c.x}px`,
                          '--cy': `${c.y}px`,
                          '--cr': `${c.r}deg`,
                          animationDelay: `${c.d}ms`,
                        } as CSSProperties
                      }
                    />
                  ))}
                </div>
                <h3 className="mode-success-title">
                  You are now a {MODE_META[modeSuccess].title} {MODE_META[modeSuccess].emoji}
                </h3>
                <p className="small muted">{MODE_META[modeSuccess].sub} — enjoy!</p>
              </div>
            ) : (
              <>
                <div className="mode-popup-head">
                  <h3>🔀 Switch account mode</h3>
                  <button
                    type="button"
                    className="sheet-close"
                    onClick={closeModePopup}
                    aria-label="Close"
                  >
                    ✕
                  </button>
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
                      <span className="mode-popup-option-icon" aria-hidden="true">
                        {MODE_META[m].emoji}
                      </span>
                      <span className="mode-popup-option-main">
                        <span className="mode-popup-option-title">
                          {MODE_META[m].title}
                          {mode === m ? <span className="mode-current-badge">Current</span> : null}
                        </span>
                        {MODE_META[m].features.map((f) => (
                          <span key={f} className="mode-popup-feature">{f}</span>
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
                        ? `Already ${MODE_META[mode].title} ✓`
                        : `Confirm — become ${MODE_META[selectedMode].title} ${MODE_META[selectedMode].emoji}`}
                  </Button>
                </div>
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  )
}
