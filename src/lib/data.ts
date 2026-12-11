// ---------------------------------------------------------------------------
// Shared data helpers — every query here goes through Supabase with RLS.
// The client NEVER writes wallets or wallet_transactions (no client write
// policies exist on those tables). Balance changes happen only in Edge
// Functions (later phase). Admin approve/reject actions in this app update
// statuses only and are labelled as pending the money Edge Function.
// ---------------------------------------------------------------------------
import { supabase } from './supabase'
import type {
  Notification,
  PaymentMethod,
  PlatformSetting,
  Profile,
  Wallet,
  WithdrawalMethod,
} from './types'

export async function fetchWallet(userId: string): Promise<Wallet | null> {
  const { data, error } = await supabase
    .from('wallets')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle()
  if (error || !data) return null
  return data as Wallet
}

export async function fetchSettings(): Promise<Record<string, unknown>> {
  const { data, error } = await supabase.from('platform_settings').select('key, value')
  if (error || !data) return {}
  const out: Record<string, unknown> = {}
  for (const row of data as PlatformSetting[]) out[row.key] = row.value
  return out
}

export function settingNum(settings: Record<string, unknown>, key: string, fallback: number): number {
  const v = settings[key]
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : fallback
}

export function settingBool(settings: Record<string, unknown>, key: string, fallback: boolean): boolean {
  const v = settings[key]
  if (typeof v === 'boolean') return v
  if (typeof v === 'string') return v === 'true'
  return fallback
}

export async function fetchPaymentMethods(): Promise<PaymentMethod[]> {
  const { data, error } = await supabase
    .from('payment_methods')
    .select('*')
    .order('created_at', { ascending: true })
  if (error || !data) return []
  return data as PaymentMethod[]
}

export async function fetchWithdrawalMethods(): Promise<WithdrawalMethod[]> {
  const { data, error } = await supabase
    .from('withdrawal_methods')
    .select('*')
    .eq('is_active', true)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true })
  if (error || !data) return []
  return data as WithdrawalMethod[]
}

export async function fetchMyNotifications(userId: string): Promise<Notification[]> {
  const { data, error } = await supabase
    .from('notifications')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(20)
  if (error || !data) return []
  return data as Notification[]
}

/** Mask a name for public display: first name + last initial, or first-3 + ***. */
export function publicName(name: string | null | undefined, email?: string | null): string {
  const n = (name || '').trim()
  if (n) {
    const parts = n.split(/\s+/)
    if (parts.length > 1) return `${parts[0]} ${parts[parts.length - 1][0]}.`
    return parts[0].length > 3 ? `${parts[0].slice(0, 3)}***` : parts[0]
  }
  const e = (email || '').split('@')[0]
  if (e) return e.length > 3 ? `${e.slice(0, 3)}***` : e
  return 'User'
}

/** Live count of users who joined with this profile's referral code. */
export async function fetchReferralCount(profile: Profile): Promise<number> {
  const { count, error } = await supabase
    .from('profiles')
    .select('id', { count: 'exact', head: true })
    .eq('referred_by', profile.id)
  if (error) return 0
  return count ?? 0
}

/** Referral stats for a referrer: people joined + total commission paid. */
export async function fetchReferralStats(profile: Profile): Promise<{ count: number; totalCommission: number }> {
  const [countRes, commRes] = await Promise.all([
    supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('referred_by', profile.id),
    supabase.from('referrals').select('reward_paid').eq('referrer_id', profile.id),
  ])
  const count = countRes.count ?? 0
  let totalCommission = 0
  for (const row of (commRes.data ?? []) as { reward_paid: number }[]) {
    totalCommission += Number(row.reward_paid ?? 0)
  }
  return { count, totalCommission }
}

/** Full referral link for sharing: the website register page + ?ref=CODE. */
export function referralLink(code: string): string {
  return `${window.location.origin}/#/register?ref=${encodeURIComponent(code)}`
}
