// ---------------------------------------------------------------------------
// LivePaymentPage — secure checkout (William 2026-12-17): Wallet "Live
// Payment" opens this standalone checkout (no dashboard/nav, like /pay).
// TazUp logo + name, a per-user invoice id, Admin payment methods in a
// grid; tapping a method goes to the EXISTING standalone pay page
// (/pay/:methodId). Payment/verify logic is untouched — this page only
// chooses the method and shows the amount/balance summary.
// ---------------------------------------------------------------------------
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Check, Headphones, Lock, QrCode, ShieldCheck, Wallet } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { fetchPaymentMethods, fetchSettings, fetchWallet, settingNum } from '../lib/data'
import { useLiveTick } from '../lib/liveSync'
import { BINANCE_ICON_URL } from '../lib/paymentGuide'
import type { PaymentMethod, Wallet as WalletType } from '../lib/types'
import { EmptyState, formatTaka, Icon3D, Spinner } from '../components/ui'

const LOGO_URL =
  'https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/tazup-icon.png'

type Lang = 'en' | 'bn'

const T = {
  en: {
    checkout: 'Secure checkout',
    invoice: 'Invoice',
    choose: 'Choose payment method',
    amount: 'Amount to add',
    min: 'Minimum deposit',
    total: 'Order total',
    balance: 'Deposit balance',
    continueWith: 'Continue with',
    terms: 'By continuing, you agree to our',
    termsLink: 'Terms and Conditions',
    auto: 'Auto · TrxID verify',
    qr: 'QR · number verify',
    binance: '$ USD · Transaction ID',
    secure: '256-bit secure · instant verify',
    noMethods: 'No payment methods yet',
    noMethodsBody: 'The admin has not set up a payment method. Please check back later.',
    back: 'Back',
  },
  bn: {
    checkout: 'নিরাপদ চেকআউট',
    invoice: 'ইনভয়েস',
    choose: 'পেমেন্ট মাধ্যম বেছে নিন',
    amount: 'যোগ করার পরিমাণ',
    min: 'সর্বনিম্ন ডিপোজিট',
    total: 'মোট পরিমাণ',
    balance: 'ডিপোজিট ব্যালান্স',
    continueWith: 'এগিয়ে যান',
    terms: 'এগিয়ে গেলে আপনি আমাদের',
    termsLink: 'শর্তাবলীতে সম্মত হচ্ছেন',
    auto: 'অটো · TrxID যাচাই',
    qr: 'QR · নম্বর যাচাই',
    binance: '$ USD · Transaction ID',
    secure: 'নিরাপদ · সাথে সাথে যাচাই',
    noMethods: 'এখনো কোনো পেমেন্ট মাধ্যম নেই',
    noMethodsBody: 'অ্যাডমিন এখনো পেমেন্ট মাধ্যম সেট করেননি। পরে আবার দেখুন।',
    back: 'ফিরে যান',
  },
} as const

/** Per-user invoice id: TZ + user segment + unique suffix, stable for the
 *  checkout session so it does not change while the user is paying. */
function makeInvoice(userId: string): string {
  const key = `tazup-invoice-${userId}`
  try {
    const saved = sessionStorage.getItem(key)
    if (saved) return saved
  } catch { /* session storage unavailable */ }
  const userPart = userId.replace(/-/g, '').slice(0, 4).toUpperCase()
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase()
  const stamp = Date.now().toString(36).slice(-4).toUpperCase()
  const invoice = `TZ${userPart}-${stamp}${suffix}`
  try { sessionStorage.setItem(key, invoice) } catch { /* ignore */ }
  return invoice
}

export function LivePaymentPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [lang, setLang] = useState<Lang>('en')
  const t = T[lang]
  const [methods, setMethods] = useState<PaymentMethod[]>([])
  const [wallet, setWallet] = useState<WalletType | null>(null)
  const [minDeposit, setMinDeposit] = useState(0)
  const [amount, setAmount] = useState('')
  const [selectedId, setSelectedId] = useState('')
  const [loading, setLoading] = useState(true)
  const liveTick = useLiveTick()

  const invoice = useMemo(() => (user ? makeInvoice(user.id) : ''), [user?.id])

  useEffect(() => {
    if (!user) return
    let cancelled = false
    ;(async () => {
      const [m, w, st] = await Promise.all([
        fetchPaymentMethods(),
        fetchWallet(user.id),
        fetchSettings(),
      ])
      if (cancelled) return
      setMethods(m)
      setWallet(w)
      const min = settingNum(st, 'min_deposit', 0)
      setMinDeposit(min)
      setAmount((prev) => prev || String(min > 0 ? min : 100))
      setSelectedId((prev) => (m.some((x) => x.id === prev) ? prev : (m[0]?.id ?? '')))
      setLoading(false)
    })()
    return () => { cancelled = true }
  }, [user?.id, liveTick])

  if (loading) return <Spinner />

  const selected = methods.find((m) => m.id === selectedId) ?? null
  const amountNum = Number(amount) || 0
  const belowMin = minDeposit > 0 && amountNum < minDeposit
  const goPay = (m: PaymentMethod) => navigate(`/pay/${m.id}`)

  return (
    <div className="live-pay">
      <div className="live-pay-shell">
        <div className="live-pay-top">
          <button type="button" className="live-pay-back" onClick={() => navigate('/wallet?tab=deposit')} aria-label={t.back}>
            <ArrowLeft size={18} />
          </button>
          <h1 className="live-pay-title"><Lock size={19} strokeWidth={2.6} /> {t.checkout}</h1>
          <div className="live-pay-lang" role="group" aria-label="Language">
            <button type="button" className={lang === 'bn' ? 'is-on' : ''} onClick={() => setLang('bn')}>বাংলা</button>
            <button type="button" className={lang === 'en' ? 'is-on' : ''} onClick={() => setLang('en')}>EN</button>
          </div>
        </div>

        <div className="live-pay-brand">
          <span className="live-pay-logo"><img src={LOGO_URL} alt="TazUp logo" /></span>
          <span className="live-pay-brand-main">
            <span className="live-pay-brand-name">Taz<span>Up</span></span>
            <span className="live-pay-invoice">{t.invoice}: <strong>{invoice}</strong></span>
          </span>
          <span className="live-pay-live"><span className="live-dot" aria-hidden="true" /> LIVE</span>
          <Link to="/support" className="live-pay-support" aria-label="Support"><Headphones size={19} /></Link>
        </div>

        {methods.length === 0 ? (
          <EmptyState title={t.noMethods} body={t.noMethodsBody} />
        ) : (
          <>
            <p className="live-pay-choose">{t.choose}</p>
            <div className="live-pay-grid">
              {methods.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={`live-pay-method${m.id === selectedId ? ' is-selected' : ''}`}
                  onClick={() => { setSelectedId(m.id); goPay(m) }}
                  aria-pressed={m.id === selectedId}
                >
                  {m.id === selectedId ? <span className="live-pay-check"><Check size={13} strokeWidth={3.4} /></span> : null}
                  <span className="live-pay-method-ico">
                    {m.image_url || m.kind === 'binance' ? (
                      <img src={m.image_url ?? BINANCE_ICON_URL} alt={`${m.name} icon`} />
                    ) : (
                      <Icon3D icon={m.kind === 'qr' ? QrCode : Wallet} tone="navy" size="md" />
                    )}
                  </span>
                  <span className="live-pay-method-name">{m.name}</span>
                  <span className="live-pay-method-sub">
                    {m.kind === 'auto' ? t.auto : m.kind === 'binance' ? t.binance : t.qr}
                  </span>
                </button>
              ))}
            </div>

            <label className="live-pay-amount">
              <span>{t.amount}{minDeposit > 0 ? ` · ${t.min} ${formatTaka(minDeposit)}` : ''}</span>
              <span className="live-pay-amount-box">
                <span aria-hidden="true">৳</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min={minDeposit || 0}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  aria-label={t.amount}
                />
              </span>
            </label>

            <div className="live-pay-summary">
              <div className="live-pay-row">
                <span>{t.balance}</span>
                <strong>{formatTaka(wallet?.publisher_balance ?? 0)}</strong>
              </div>
              <div className="live-pay-row live-pay-total">
                <span>{t.total}</span>
                <strong>BDT {amountNum.toFixed(2)}</strong>
              </div>
            </div>

            <button
              type="button"
              className="live-pay-continue"
              disabled={!selected || belowMin || amountNum <= 0}
              onClick={() => selected && goPay(selected)}
            >
              {t.continueWith} {selected?.name ?? ''} <ArrowRight size={19} strokeWidth={2.6} />
            </button>

            <p className="live-pay-secure"><ShieldCheck size={15} /> {t.secure}</p>
            <p className="live-pay-terms">
              {t.terms} <Link to="/policy/terms">{t.termsLink}</Link>
            </p>
          </>
        )}
      </div>
    </div>
  )
}
