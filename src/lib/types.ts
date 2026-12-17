// ---------------------------------------------------------------------------
// Types — mirror the Supabase schema exactly
// (supabase/migrations/0001_initial_schema.sql). Money is Taka, numeric(12,2).
// ---------------------------------------------------------------------------

export type Role = 'user' | 'moderator' | 'admin' | 'super_admin'
/** Worker = earn & withdraw. Publisher = deposit & boost. */
export type AccountMode = 'worker' | 'publisher'
export type UserStatus = 'active' | 'suspended' | 'pending' | 'banned'
export type TaskStatus = 'draft' | 'active' | 'paused' | 'completed' | 'deleted'
export type SubmissionStatus = 'pending' | 'approved' | 'rejected'
export type WithdrawalStatus = 'pending' | 'approved' | 'rejected' | 'paid'
export type DepositStatus = 'pending' | 'approved' | 'rejected'
export type DepositKind = 'auto' | 'qr' | 'manual' | 'binance'
export type BoostStatus = 'pending' | 'active' | 'paused' | 'completed' | 'cancelled'
export type TransactionType =
  | 'earn'
  | 'withdrawal'
  | 'deposit'
  | 'refund'
  | 'adjustment'
  | 'boost_fund'
  | 'boost_claim'
  | 'boost_refund'
  | 'video_post_fee'
  | 'verification_fee'
  | 'referral_commission'
export type TicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed'

export interface Profile {
  id: string
  email: string
  name: string
  display_name: string | null
  avatar_url: string | null
  /** Emoji chosen as profile avatar (migration 0007; may be absent). */
  avatar_emoji?: string | null
  /** Admin-granted verified badge (migration 0007; may be absent). */
  is_verified?: boolean
  /** Worker/Publisher mode (migration 0008; may be absent → 'worker'). */
  account_mode?: AccountMode | string | null
  bio: string | null
  country: string | null
  role: Role
  status: UserStatus
  referral_code: string
  referred_by: string | null
  created_at: string
  last_login_at: string | null
  updated_at: string
}

export interface Wallet {
  user_id: string
  balance: number
  /** Publisher balance (migration 0013; may be absent before it runs). */
  publisher_balance?: number
  total_earned: number
  total_withdrawn: number
  updated_at: string
}

export interface WalletTransaction {
  id: string
  user_id: string
  type: TransactionType
  amount: number
  status: string
  reference_id: string | null
  idempotency_key: string
  created_at: string
}

export interface Task {
  id: string
  title: string
  description: string
  platform: string
  reward: number
  required_watch_seconds: number | null
  url: string | null
  /** Publisher thumbnail image (migration 0028; may be absent). */
  image_url?: string | null
  type: string | null
  country: string | null
  proxy: boolean
  /** Professional task system (migration 0042; may be absent). */
  required_actions?: string[] | null
  proof_images?: number | null
  quantity?: number | null
  completed_count?: number | null
  vpn_required?: boolean | null
  vpn_note?: string | null
  /** Device target (migration 0044; null/absent = mobile + computer). */
  device_target?: string | null
  status: TaskStatus
  created_by: string
  created_at: string
  updated_at: string
}

export interface TaskSubmission {
  id: string
  task_id: string
  user_id: string
  status: SubmissionStatus
  proof_url: string | null
  /** Proof screenshots (migration 0042; cleared on approval). */
  proof_urls?: string[] | null
  reviewed_by: string | null
  reviewed_at: string | null
  created_at: string
  updated_at: string
}

export interface Deposit {
  id: string
  user_id: string
  user_email: string | null
  trx_id: string
  amount: number
  method_name: string
  currency: string
  method_number: string
  sender_number: string
  status: DepositStatus
  kind: DepositKind
  verified: boolean
  verified_at: string | null
  verified_method: string | null
  reviewed_by: string | null
  reviewed_at: string | null
  created_at: string
  updated_at: string
}

export interface Withdrawal {
  id: string
  user_id: string
  amount: number
  method: string
  account_details: string
  // Binance USD withdrawals (0031): amount stays Tk deducted,
  // usd_amount is what admin pays out, rate = Tk per USD at request.
  currency?: string | null
  usd_amount?: number | null
  rate?: number | null
  status: WithdrawalStatus
  reviewed_by: string | null
  reviewed_at: string | null
  created_at: string
  updated_at: string
}

export interface PublicWithdrawal {
  id: string
  user_name: string
  amount: number
  method: string
  paid_at: string
}

export interface Boost {
  id: string
  user_id: string
  user_email: string | null
  title: string
  /** Optional (0026): null = workers search it themselves. */
  link: string | null
  /** Publisher description / search guideline (0026). */
  description?: string | null
  platform: 'YouTube' | 'Facebook' | 'TikTok' | 'Other'
  reward_per_view: number
  required_watch_seconds: number
  total_views: number
  total_cost: number
  completed_views: number
  spent: number
  status: BoostStatus
  reviewed_by: string | null
  reviewed_at: string | null
  created_at: string
  updated_at: string
}

export interface BoostClaim {
  id: string
  boost_id: string
  user_id: string
  user_email: string | null
  reward: number
  status: SubmissionStatus
  reviewed_by: string | null
  reviewed_at: string | null
  created_at: string
  updated_at: string
}

export interface UserVideo {
  id: string
  user_id: string
  user_email: string | null
  title: string
  /** Optional (0026): null = workers search it themselves. */
  link: string | null
  /** Publisher description / search guideline (0026). */
  description?: string | null
  fee: number
  status: 'pending' | 'active' | 'rejected'
  reviewed_by: string | null
  reviewed_at: string | null
  created_at: string
  updated_at: string
}

export interface AdminVideo {
  id: string
  title: string
  description: string
  url: string
  duration_seconds: number
  reward: number
  status: 'active' | 'paused' | 'draft'
  created_at: string
  updated_at: string
}

export interface PaymentMethod {
  id: string
  name: string
  currency: string
  number: string | null
  link: string | null
  image_url: string | null
  kind: 'auto' | 'qr' | 'binance'
  description?: string | null
  created_at: string
  updated_at: string
}

export interface WithdrawalMethod {
  id: string
  name: string
  currency?: string | null
  image_url: string | null
  is_active: boolean
  sort_order: number
  created_at: string
  updated_at: string
}

export interface ReaderPayment {
  trx_id: string
  amount: number
  sender: string | null
  method: string | null
  source: string | null
  sim_slot: number | null
  auth_kind: string
  device_id: string | null
  writer_uid: string | null
  received_at: string | null
  used: boolean
  status: string | null
  raw_text: string | null
  created_at: string
  updated_at: string
}

export interface GatewayDevice {
  device_id: string
  gateway_key_hash: string
  active: boolean
  app_version: string | null
  activated_at: string
  last_seen_at: string | null
  created_at: string
  updated_at: string
}

export interface GatewayConfig {
  id: string
  key_hash: string | null
  active: boolean
  generated_at: string | null
  generated_by: string | null
  updated_at: string
}

export interface ReaderRequest {
  id: string
  user_id: string | null
  trx_id: string | null
  phone: string | null
  last4: string | null
  amount: number | null
  sender: string | null
  method: string | null
  sim_slot: number | null
  reader_key: string | null
  status: 'pending' | 'verified' | 'not_found' | 'already_used' | 'not_matched' | 'invalid_key'
  found: boolean
  used: boolean
  claimed_by: string | null
  message: string | null
  deposit_id: string | null
  created_at: string
  updated_at: string
}

export type DepositVerifyStatus = 'pending' | 'verified' | 'already_used' | 'wrong' | 'below_minimum'

export interface DepositVerifyResult {
  ok: boolean
  status?: DepositVerifyStatus
  amount?: number | null
  deposit_id?: string | null
  request_id?: string | null
  credited?: boolean
  min_deposit?: number
  message?: string
  error?: string
}

export interface Notification {
  id: string
  user_id: string
  title: string
  body: string
  read: boolean
  created_at: string
}

export interface SupportTicket {
  id: string
  user_id: string
  subject: string
  message: string
  status: TicketStatus
  priority: 'low' | 'normal' | 'high'
  admin_reply: string | null
  resolved_by: string | null
  resolved_at: string | null
  created_at: string
  updated_at: string
}

export interface SupportTicketMessage {
  id: string
  ticket_id: string
  sender_id: string
  body: string
  created_at: string
}

export interface PlatformSetting {
  key: string
  value: unknown
  updated_by: string | null
  updated_at: string
}

export interface AuditLog {
  id: string
  actor_id: string
  actor_role: Role
  action: string
  entity_type: string
  entity_id: string | null
  details: string
  ip_hash: string | null
  created_at: string
}

export interface Referral {
  id: string
  referrer_id: string
  referred_user_id: string
  status: string
  reward_paid: number
  created_at: string
}

// ---------------------------------------------------------------------------
// Publisher Video Campaigns (migrations 0009 + 0010 v2)
// v2 model: ONE combined task — worker does ALL required_actions together,
// ONE reward_per_task, ONE quantity, proof_images 1-5. The proof charge is
// a hidden platform fee included in total_cost; it is never shown to
// publisher/worker users (admin records only).
// ---------------------------------------------------------------------------

export type VideoCampaignPlatform =
  | 'YouTube'
  | 'Facebook'
  | 'TikTok'
  | 'Instagram'
  | 'X (Twitter)'
  | 'Telegram'
  | 'WhatsApp'
  | 'Snapchat'
  | 'LinkedIn'
  | 'Pinterest'
  | 'Reddit'
  | 'Threads'
  | 'Discord'
  | 'Twitch'
  | 'Bluesky'
  | 'Website'
  | 'Other'

export type VideoCampaignActionType =
  | 'view' | 'like' | 'comment' | 'share' | 'subscribe' | 'follow'
  | 'repost' | 'join' | 'save' | 'click'
  | 'visit' | 'signup' | 'download' | 'install' | 'rate' | 'review'
  | 'stay' | 'boost' | 'ad' | 'search' | 'form'
  | 'test' | 'feedback' | 'wishlist' | 'cart' | 'claim' | 'quiz'
  | 'read' | 'trial' | 'attend' | 'verify' | 'compare' | 'watch_ads'

export type VideoCampaignStatus = 'active' | 'paused' | 'completed' | 'cancelled'

export interface VideoCampaign {
  id: string
  publisher_id: string
  platform: VideoCampaignPlatform | string
  title: string
  /** Optional (0026): null = workers search it themselves. */
  link: string | null
  /** Publisher description / search guideline (0026). */
  description?: string | null
  /** Publisher thumbnail image (migration 0028; may be absent). */
  image_url?: string | null
  /** v2: actions the worker does together in one task. */
  required_actions: VideoCampaignActionType[] | null
  /** Tk paid to the worker per approved task. */
  reward_per_task: number | null
  quantity: number | null
  completed_count: number
  /** 1-5, typed by publisher. */
  proof_images: number
  /** Publisher: worker must use VPN (migration 0024; absent = no). */
  vpn_required?: boolean | null
  /** VPN country / note from publisher (migration 0024). */
  vpn_note?: string | null
  /** Device target (migration 0044; null/absent = mobile + computer). */
  device_target?: string | null
  /** Watch duration minutes (0058): 0 = full video, null = not set. */
  watch_minutes?: number | null
  /** Admin record only — never display to users. */
  proof_price: number
  /** Admin record only — never display to users. */
  proof_charge: number
  total_cost: number
  status: VideoCampaignStatus
  created_at: string
  updated_at: string
}

export interface VideoCampaignSubmission {
  id: string
  campaign_id: string
  worker_id: string
  worker_email: string | null
  /** v2 submissions cover all actions: 'all' (legacy rows keep their type). */
  action_type: VideoCampaignActionType | 'all' | null
  reward: number
  /** Cleared to [] when approved (images deleted from storage). */
  proof_urls: string[]
  status: SubmissionStatus
  reviewed_by: string | null
  reviewed_at: string | null
  created_at: string
  updated_at: string
}
