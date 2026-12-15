// ---------------------------------------------------------------------------
// ShareEarnPage — dedicated Share & Earn / referral page (William
// 2026-12-13): referral link + code, joined count, referral earnings,
// commission %, referred members, how it works, social share buttons.
// Real data only (referrals table / my_referrals RPC, platform_settings).
// ---------------------------------------------------------------------------
import { useLiveTick } from '../lib/liveSync'
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Check, Copy, Gift, Link2, Share2, Sparkles, UserPlus, Users, Wallet } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { fetchMyReferrals, fetchReferralStats, fetchSettings, referralLink, settingBool, settingNum } from '../lib/data'
import type { MyReferral } from '../lib/data'
import { Avatar, Badge, Card, EmptyState, formatDateOnly, formatTaka, Spinner } from '../components/ui'

/* Brand glyphs (lucide dropped brand icons) — simple original shapes. */
function BrandIcon({ d, children }: { d?: string; children?: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">
      {d ? <path d={d} /> : children}
    </svg>
  )
}
const ICONS = {
  facebook: <BrandIcon d="M13.5 21v-7h2.4l.4-3h-2.8V9.1c0-.9.3-1.5 1.6-1.5h1.3V4.9c-.6-.1-1.4-.2-2.2-.2-2.2 0-3.7 1.3-3.7 3.8V11H8v3h2.5v7h3Z" />,
  youtube: (
    <BrandIcon>
      <path d="M21.6 7.2a2.5 2.5 0 0 0-1.8-1.8C18.2 5 12 5 12 5s-6.2 0-7.8.4A2.5 2.5 0 0 0 2.4 7.2 26 26 0 0 0 2 12a26 26 0 0 0 .4 4.8 2.5 2.5 0 0 0 1.8 1.8c1.6.4 7.8.4 7.8.4s6.2 0 7.8-.4a2.5 2.5 0 0 0 1.8-1.8A26 26 0 0 0 22 12a26 26 0 0 0-.4-4.8Z" />
      <path d="m10 15.2 5.2-3.2L10 8.8v6.4Z" fill="#fff" />
    </BrandIcon>
  ),
  tiktok: <BrandIcon d="M16.6 3c.4 2 1.7 3.4 3.9 3.6v3c-1.5 0-2.9-.5-3.9-1.3v6.2a5.9 5.9 0 1 1-5.9-5.9c.3 0 .7 0 1 .1v3.1a2.8 2.8 0 1 0 1.9 2.7V3h3Z" />,
  instagram: (
    <BrandIcon>
      <path d="M12 2.2c3.2 0 3.6 0 4.9.1 3.3.1 4.8 1.7 4.9 4.9.1 1.3.1 1.6.1 4.8s0 3.6-.1 4.8c-.1 3.2-1.7 4.8-4.9 4.9-1.3.1-1.6.1-4.9.1s-3.6 0-4.8-.1c-3.3-.1-4.8-1.7-4.9-4.9C2.2 15.6 2.2 15.2 2.2 12s0-3.6.1-4.8C2.4 4 4 2.4 7.2 2.3 8.4 2.2 8.8 2.2 12 2.2Zm0 3.6a6.2 6.2 0 1 0 0 12.4 6.2 6.2 0 0 0 0-12.4Zm0 10.2a4 4 0 1 1 0-8 4 4 0 0 1 0 8Zm6.4-11.8a1.4 1.4 0 1 0 0 2.9 1.4 1.4 0 0 0 0-2.9Z" />
    </BrandIcon>
  ),
  whatsapp: <BrandIcon d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm5.2 14.2c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.4-.7-2.9-1.2-4.7-4.1-4.9-4.3-.1-.2-1.1-1.5-1.1-2.9s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.9 2.1c.1.2.1.4 0 .6l-.4.6-.4.5c-.1.1-.3.3-.1.6.2.3.8 1.4 1.8 2.2 1.2 1.1 2.3 1.5 2.6 1.6.3.1.5.1.7-.1l1-1.2c.2-.3.4-.2.7-.1l2.1 1c.3.2.5.3.6.4 0 .1 0 .7-.2 1.3Z" />,
  telegram: <BrandIcon d="M21.9 4.4 19 19.1c-.2 1-.8 1.2-1.6.8l-4.5-3.3-2.2 2.1c-.2.2-.4.4-.9.4l.3-4.6 8.4-7.6c.4-.3-.1-.5-.6-.2L7.6 13.2 3.1 11.8c-1-.3-1-1 .2-1.4l17.6-6.8c.8-.3 1.5.2 1 1.2Z" />,
  x: <BrandIcon d="M17.8 3h3.1l-6.8 7.8L22 21h-6.3l-4.9-6.4L5.2 21H2.1l7.3-8.3L2 3h6.4l4.4 5.9L17.8 3Zm-1.1 16.1h1.7L7.6 4.8H5.8l10.9 14.3Z" />,
}

export function ShareEarnPage() {
  const { profile } = useAuth()
  const [count, setCount] = useState(0)
  const [commission, setCommission] = useState(0)
  const [percent, setPercent] = useState(5)
  const [earnPercent, setEarnPercent] = useState(1)
  const [linkEnabled, setLinkEnabled] = useState(true)
  const [members, setMembers] = useState<MyReferral[]>([])
  const [loading, setLoading] = useState(true)
  const [copied, setCopied] = useState<'link' | 'code' | string>('')

  const code = profile?.referral_code ?? ''
  const link = code ? referralLink(code) : ''
  const shareText = `Join TazUp and earn Taka from tasks & videos. Use my referral link: ${link}`

  const liveTick = useLiveTick()
  useEffect(() => {
    if (!profile) return
    let alive = true
    void (async () => {
      const [stats, settings, list] = await Promise.all([
        fetchReferralStats(profile),
        fetchSettings(),
        fetchMyReferrals(profile),
      ])
      if (!alive) return
      setCount(stats.count)
      setCommission(stats.totalCommission)
      setPercent(settingNum(settings, 'referral_commission_percent', 5))
      setEarnPercent(settingNum(settings, 'worker_earning_commission_percent', 1))
      setLinkEnabled(settingBool(settings, 'referral_link_enabled', true))
      setMembers(list)
      setLoading(false)
    })()
    return () => { alive = false }
  }, [profile, liveTick])

  async function copy(text: string, key: string) {
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      setCopied(key)
      window.setTimeout(() => setCopied(''), 2200)
    } catch { /* clipboard unavailable */ }
  }

  function openShare(url: string) {
    window.open(url, '_blank', 'noopener,noreferrer')
  }

  const enc = encodeURIComponent
  const shares: { key: string; label: string; icon: ReactNode; cls: string; action: () => void }[] = [
    { key: 'facebook', label: 'Facebook', icon: ICONS.facebook, cls: 'fb', action: () => openShare(`https://www.facebook.com/sharer/sharer.php?u=${enc(link)}`) },
    { key: 'whatsapp', label: 'WhatsApp', icon: ICONS.whatsapp, cls: 'wa', action: () => openShare(`https://wa.me/?text=${enc(shareText)}`) },
    { key: 'telegram', label: 'Telegram', icon: ICONS.telegram, cls: 'tg', action: () => openShare(`https://t.me/share/url?url=${enc(link)}&text=${enc('Join TazUp and earn Taka from tasks & videos')}`) },
    { key: 'x', label: 'X', icon: ICONS.x, cls: 'xx', action: () => openShare(`https://twitter.com/intent/tweet?text=${enc(shareText)}`) },
    { key: 'youtube', label: 'YouTube', icon: ICONS.youtube, cls: 'yt', action: () => void copy(link, 'youtube') },
    { key: 'tiktok', label: 'TikTok', icon: ICONS.tiktok, cls: 'tt', action: () => void copy(link, 'tiktok') },
    { key: 'instagram', label: 'Instagram', icon: ICONS.instagram, cls: 'ig', action: () => void copy(link, 'instagram') },
  ]

  if (loading) return <div className="page"><Spinner /></div>

  return (
    <div className="page se-page">
      {/* Hero */}
      <section className="se-hero">
        <div className="se-hero-glow" aria-hidden="true" />
        <div className="se-hero-text">
          <span className="se-eyebrow"><Sparkles size={14} /> Share &amp; Earn</span>
          <h1>Invite friends.<br />Earn <em>{percent}%</em> deposit commission.</h1>
          <p>Every verified deposit your referrals make pays you {percent}%, and every task/video earning they make pays you {earnPercent}% — straight to your Earning balance, paid by TazUp.</p>
          <div className="se-hero-stats">
            <div><b>{count}</b><span>Friends joined</span></div>
            <div><b>{formatTaka(commission)}</b><span>Referral earnings</span></div>
            <div><b>{percent}%</b><span>Deposit commission</span></div>
            <div><b>{earnPercent}%</b><span>Worker earning commission</span></div>
          </div>
        </div>
        <img
          className="se-hero-img"
          src="https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/3d-gift-coins.png"
          alt="Referral gift with gold coins"
        />
      </section>

      <div className="se-grid">
        <div className="se-col">
          {/* Link + code */}
          <Card className="se-card">
            <h2><Link2 size={18} /> {linkEnabled ? 'Your referral link' : 'Your referral code'}</h2>
            {linkEnabled ? (
            <button type="button" className={`se-link-box${copied === 'link' ? ' copied' : ''}`} onClick={() => void copy(link, 'link')}>
              <span className="se-link-text">{link || '—'}</span>
              <span className="se-copy-btn">{copied === 'link' ? <Check size={16} /> : <Copy size={16} />}{copied === 'link' ? 'Copied' : 'Copy'}</span>
            </button>
            ) : null}
            <div className="se-code-row">
              <span className="se-code-label">Referral code</span>
              <span className="se-code mono">{code || '—'}</span>
              <button type="button" className="se-code-copy" onClick={() => void copy(code, 'code')}>
                {copied === 'code' ? <Check size={14} /> : <Copy size={14} />} {copied === 'code' ? 'Copied' : 'Copy code'}
              </button>
            </div>
            {linkEnabled && typeof navigator !== 'undefined' && 'share' in navigator ? (
              <button
                type="button"
                className="se-native-share"
                onClick={() => void navigator.share({ title: 'TazUp — Share & Earn', text: shareText, url: link }).catch(() => {})}
              >
                <Share2 size={17} /> Share with friends
              </button>
            ) : null}
          </Card>

          {/* Social share (link only — hidden when Admin turns referral link OFF) */}
          {linkEnabled ? (
          <Card className="se-card">
            <h2><Share2 size={18} /> Share on social media</h2>
            <div className="se-share-grid">
              {shares.map((s) => (
                <button key={s.key} type="button" className={`se-share ${s.cls}`} onClick={s.action}>
                  <span className="se-share-ico">{s.icon}</span>
                  <span>{copied === s.key ? 'Link copied!' : s.label}</span>
                </button>
              ))}
            </div>
            <p className="se-share-note">YouTube, TikTok &amp; Instagram: tap to copy your link, then paste it in your video, bio or story.</p>
          </Card>
          ) : null}

          {/* How it works */}
          <Card className="se-card">
            <h2><Gift size={18} /> How it works</h2>
            <ol className="se-steps">
              <li><span className="se-step-n">1</span><div><b>{linkEnabled ? 'Share your link' : 'Share your code'}</b><p>{linkEnabled ? 'Send your referral link or code to friends anywhere.' : 'Send your referral code to friends anywhere.'}</p></div></li>
              <li><span className="se-step-n">2</span><div><b>Friend joins TazUp</b><p>{linkEnabled ? 'They register with your link — your code fills in automatically.' : 'They register and enter your referral code.'}</p></div></li>
              <li><span className="se-step-n">3</span><div><b>You earn {percent}% + {earnPercent}%</b><p>On every verified deposit they make, {percent}% lands in your Earning balance. On every task/video earning they make, {earnPercent}% lands too.</p></div></li>
            </ol>
          </Card>
        </div>

        <div className="se-col">
          {/* Stats */}
          <div className="se-stats">
            <div className="se-stat">
              <span className="se-stat-ico tone-blue"><Users size={20} /></span>
              <b>{count}</b><span>People referred</span>
            </div>
            <div className="se-stat">
              <span className="se-stat-ico tone-gold"><Wallet size={20} /></span>
              <b>{formatTaka(commission)}</b><span>Total referral earnings</span>
            </div>
            <div className="se-stat">
              <span className="se-stat-ico tone-green"><UserPlus size={20} /></span>
              <b>{percent}%</b><span>Deposit refer commission</span>
            </div>
            <div className="se-stat">
              <span className="se-stat-ico tone-gold"><Wallet size={20} /></span>
              <b>{earnPercent}%</b><span>Worker earning commission</span>
            </div>
          </div>

          {/* Referred members */}
          <Card className="se-card">
            <h2><Users size={18} /> Your referrals</h2>
            {members.length === 0 ? (
              <EmptyState
                title="No referrals yet"
                body={linkEnabled ? 'Share your link above — friends who join will appear here with your earnings.' : 'Share your code above — friends who join will appear here with your earnings.'}
              />
            ) : (
              <ul className="se-members">
                {members.map((m) => (
                  <li key={m.id} className="se-member">
                    <Avatar name={m.memberName} size="sm" />
                    <div className="se-member-main">
                      <b>{m.memberName}</b>
                      <span>Joined {formatDateOnly(m.joinedAt)}</span>
                    </div>
                    <div className="se-member-side">
                      <b className="se-member-earn">+{formatTaka(m.rewardPaid)}</b>
                      <Badge tone={m.status === 'active' ? 'green' : 'grey'}>{m.status}</Badge>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  )
}
