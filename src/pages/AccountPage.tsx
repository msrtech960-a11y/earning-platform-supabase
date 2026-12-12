// ---------------------------------------------------------------------------
// AccountPage — profile, earnings, referral, notifications, password.
// Professional 3D design: navy profile hero with a 3D avatar PNG, each
// section in its own 3D card with a 3D PNG header image, arranged in one
// clean column. Change password is behind a Change button: the form asks
// for the OLD password (verified by re-signing in), then the NEW password
// + confirmation. The referral link box is click-to-copy — tap anywhere
// on it and the link is copied.
// ---------------------------------------------------------------------------
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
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
import { fetchMyNotifications, fetchReferralStats, fetchWallet, referralLink } from '../lib/data'
import type { Notification, Wallet as WalletData } from '../lib/types'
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
  Notice,
  PageHead,
  Spinner,
  StatCard,
  TextInput,
  VerifiedBadge,
} from '../components/ui'

const AVATAR_EMOJIS = [
  '😀', '😎', '🦁', '🐯', '🦅', '🚀', '💎', '👑',
  '🔥', '⭐', '🎯', '🏆', '💰', '🤑', '🤖', '🦸',
  '🧑‍💻', '🎮', '⚽', '🏏', '🌙', '☀️', '🍀', '🦋',
]

export function AccountPage() {
  const { user, profile, isAdmin, signOut } = useAuth()
  const navigate = useNavigate()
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
  const [pickedEmoji, setPickedEmoji] = useState<string | null>(null)
  const [emojiMsg, setEmojiMsg] = useState('')
  const [savingEmoji, setSavingEmoji] = useState(false)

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
  }, [user?.id, profile?.id])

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

  // Current avatar emoji: just-picked value wins, then the profile row
  // (migration 0007), then the auth metadata mirror.
  const currentEmoji =
    pickedEmoji ??
    profile?.avatar_emoji ??
    (user?.user_metadata?.avatar_emoji as string | undefined) ??
    null
  const verified = isVerifiedProfile(profile)

  const pickEmoji = async (emoji: string) => {
    if (!user || savingEmoji) return
    setPickedEmoji(emoji)
    setEmojiMsg('')
    setSavingEmoji(true)
    // Save to the profile row; if migration 0007 has not run yet the
    // column is missing and this fails — the auth metadata mirror below
    // still keeps the choice, so the picker works either way.
    const { error: profileErr } = await supabase
      .from('profiles')
      .update({ avatar_emoji: emoji })
      .eq('id', user.id)
    const { error: metaErr } = await supabase.auth.updateUser({ data: { avatar_emoji: emoji } })
    setSavingEmoji(false)
    if (profileErr && metaErr) {
      setEmojiMsg('Could not save your avatar. Please try again.')
    } else {
      setEmojiMsg(`Avatar updated ${emoji}`)
    }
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
          <Avatar name={profile?.name} emoji={currentEmoji} size="xl" verified={verified} />
          <div className="profile-hero-info">
            <h2 className="profile-hero-name">
              {profile?.name ?? 'User'}
              {verified ? <VerifiedBadge size={20} /> : null}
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
            <Wallet size={15} /> {formatTaka(wallet?.balance ?? 0)}
          </span>
        </div>
      </div>

      {/* ---- Avatar emoji picker ---- */}
      <Card className="mt">
        <div className="account-section-head">
          <span className="png-tile png-tile-sm">
            <img src="/img/3d-avatar.png" alt="Profile avatar" />
          </span>
          <div>
            <h3>😊 Choose your avatar</h3>
            <p>Tap an emoji — it shows on your profile everywhere.</p>
          </div>
        </div>
        {emojiMsg ? <Notice tone="ok">{emojiMsg}</Notice> : null}
        <div className="emoji-picker">
          {AVATAR_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              className={`emoji-picker-btn${currentEmoji === emoji ? ' selected' : ''}`}
              onClick={() => void pickEmoji(emoji)}
              disabled={savingEmoji}
              aria-label={`Use ${emoji} as avatar`}
              aria-pressed={currentEmoji === emoji}
            >
              {emoji}
            </button>
          ))}
        </div>
      </Card>

      {/* ---- Earnings stats ---- */}
      <div className="stat-grid mt">
        <StatCard
          label="💰 Balance"
          value={formatTaka(wallet?.balance ?? 0)}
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

      {/* ---- Refer & earn ---- */}
      <Card className="mt">
        <div className="account-section-head">
          <img className="account-section-img" src="/img/3d-gift-coins.png" alt="Referral gift with gold coins" />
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

      {/* ---- Change password ---- */}
      <Card className="mt">
        <div className="account-section-head">
          <img className="account-section-img" src="/img/3d-shield-lock.png" alt="Shield with a gold padlock" />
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
    </div>
  )
}
