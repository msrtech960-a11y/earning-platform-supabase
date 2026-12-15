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

/**
 * Pending Balance: rewards from the worker's real pending submissions.
 * General tasks pay the task reward on approval; video campaigns pay the
 * submission reward snapshot on approval. Approved rows are excluded here
 * because approval already credits the Main (Earning) balance.
 */
export async function fetchPendingBalance(userId: string): Promise<number> {
  const [taskRes, videoRes] = await Promise.all([
    supabase
      .from('task_submissions')
      .select('task_id')
      .eq('user_id', userId)
      .eq('status', 'pending'),
    supabase
      .from('video_campaign_submissions')
      .select('reward')
      .eq('worker_id', userId)
      .eq('status', 'pending'),
  ])

  let totalCents = 0
  for (const row of (videoRes.data ?? []) as { reward: number | string }[]) {
    totalCents += Math.round(Number(row.reward ?? 0) * 100)
  }

  const taskIds = ((taskRes.data ?? []) as { task_id: string }[]).map((row) => row.task_id)
  if (taskIds.length > 0) {
    const { data: tasks } = await supabase
      .from('tasks')
      .select('id, reward')
      .in('id', [...new Set(taskIds)])
    const rewardByTask = new Map(
      ((tasks ?? []) as { id: string; reward: number | string }[]).map((task) => [
        task.id,
        Math.round(Number(task.reward ?? 0) * 100),
      ]),
    )
    for (const taskId of taskIds) totalCents += rewardByTask.get(taskId) ?? 0
  }

  return totalCents / 100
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

/** Referral stats for a referrer: people joined + total commission paid.
 *  Counted from referrals (readable by the referrer) — profiles RLS is
 *  own-or-admin, so counting profiles.referred_by would always read 0. */
export async function fetchReferralStats(profile: Profile): Promise<{ count: number; totalCommission: number }> {
  const { data } = await supabase
    .from('referrals')
    .select('reward_paid')
    .eq('referrer_id', profile.id)
  const rows = (data ?? []) as { reward_paid: number }[]
  let totalCommission = 0
  for (const row of rows) totalCommission += Number(row.reward_paid ?? 0)
  return { count: rows.length, totalCommission }
}

export interface MyReferral {
  id: string
  memberName: string
  status: string
  rewardPaid: number
  joinedAt: string
}

/** Referred members for the Share & Earn page. Names come masked from the
 *  my_referrals() RPC (0019); before that migration runs, falls back to the
 *  referrals rows the referrer can already read (no names). */
export async function fetchMyReferrals(profile: Profile): Promise<MyReferral[]> {
  const { data, error } = await supabase.rpc('my_referrals')
  if (!error && Array.isArray(data)) {
    return (data as Record<string, unknown>[]).map((r) => ({
      id: String(r.id),
      memberName: String(r.member_name ?? 'TazUp member'),
      status: String(r.status ?? 'pending'),
      rewardPaid: Number(r.reward_paid ?? 0),
      joinedAt: String(r.joined_at ?? ''),
    }))
  }
  const { data: rows } = await supabase
    .from('referrals')
    .select('id, status, reward_paid, created_at')
    .eq('referrer_id', profile.id)
    .order('created_at', { ascending: false })
  return ((rows ?? []) as Record<string, unknown>[]).map((r) => ({
    id: String(r.id),
    memberName: 'TazUp member',
    status: String(r.status ?? 'pending'),
    rewardPaid: Number(r.reward_paid ?? 0),
    joinedAt: String(r.created_at ?? ''),
  }))
}

/** Full referral link for sharing: the website register page + ?ref=CODE. */
export function referralLink(code: string): string {
  return `${window.location.origin}/#/register?ref=${encodeURIComponent(code)}`
}

/** Publisher spend total incl. admin percent — UI shows final total only. */
export function applySpendFee(amount: number, percent: number): number {
  const pct = Math.min(Math.max(Number(percent) || 0, 0), 100)
  return Math.round(amount * (1 + pct / 100) * 1000) / 1000
}
export async function fetchSpendFeePercent(): Promise<number> {
  const settings = await fetchSettings()
  return Math.min(Math.max(settingNum(settings, 'publisher_spend_fee_percent', 0), 0), 100)
}
