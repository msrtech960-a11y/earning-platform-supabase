-- =============================================================================
-- 0001_initial_schema.sql — Earning Platform (Firebase -> Supabase)
-- =============================================================================
-- DRAFT ONLY. Do NOT apply this file to any live project yet. It is a
-- schema draft for review and approval before any migration runs.
--
-- Source system (live, untouched by this file):
--   Firebase project "mustafa3011adnova" — Firestore + Realtime Database
--   + Firebase Auth. Vite/React/TypeScript app in
--   ~/workspace/earning-platform/ (see src/types/index.ts,
--   src/services/*.ts, firestore.rules, database.rules.json).
--
-- Target system:
--   Supabase project "earning-platform" (ref tqcglkcnmusjdrtwkjvo,
--   region ap-southeast-1). Postgres + Supabase Auth + RLS + Edge
--   Functions (Edge Functions are a LATER migration, not this file).
--
-- Mapping notes (read before reviewing):
--   * profiles.id is the Supabase Auth user id (auth.users.id). During
--     the data migration, Auth users are created first, then profiles.
--     Firebase Auth passwords CANNOT be migrated (scrypt hashes) — users
--     reset their password by email on first Supabase login.
--   * Money is numeric(12,2) Taka everywhere. Wallets can never go
--     negative (CHECK constraint + server-side functions later).
--   * Every balance change is a wallet_transactions row. The row id IS
--     the idempotency key (dep-{trxId}, wd-{id}, task-earn-{id},
--     boost-fund-{id}, boost-claim-{id}, boost-refund-{id},
--     video-post-{id}, adj-{id}); idempotency_key is UNIQUE so a reward
--     can never be recorded twice.
--   * Sender numbers are stored MASKED (first 3 + last 4, e.g.
--     "016***7908") — the reader app masks before sending (reader v2.8).
--     There is intentionally NO full-sender column.
--   * The gateway PLAINTEXT key is NEVER stored in this database. Only
--     its SHA-256 hash lives in gateway_config.key_hash. (Firebase kept
--     a plaintext copy in gateway/key; the Supabase version deliberately
--     does not — the key is shown once at generation time.)
--   * Reader payments are NOT directly readable by users. In Firebase a
--     signed-in user could point-read one payments/{trxId} record; in
--     Supabase, TrxID verification goes through an Edge Function (service
--     role) that returns match/no-match only. Admins read the table.
--   * The reader app has no Supabase Auth login, so it writes
--     gateway_devices / reader_payments through Edge Functions (service
--     role), never directly. No client INSERT policy exists on those
--     tables.
--   * Tables marked "NEW — no Firebase equivalent" are required by the
--     migration spec (support_tickets) or needed to preserve a live
--     Firebase feature the required list did not name (task_starts,
--     videos, video_progress, payment_logs, fraud_flags).
--   * No keys, secrets, or credentials appear in this file.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Enums (fixed value sets taken from src/types/index.ts + the services)
-- ---------------------------------------------------------------------------

-- NOTE: transaction_type has EIGHT values, not five. types/index.ts lists
-- only earn/withdrawal/deposit/refund/adjustment, but admin.service.ts
-- actually writes boost_fund, boost_claim, boost_refund and
-- video_post_fee as transaction types too. The enum keeps the real set.
create type public.user_role as enum ('user', 'moderator', 'admin', 'super_admin');
create type public.admin_role as enum ('viewer', 'moderator', 'admin', 'super_admin');
create type public.user_status as enum ('active', 'suspended', 'pending', 'banned');
create type public.task_status as enum ('draft', 'active', 'paused', 'completed');
create type public.submission_status as enum ('pending', 'approved', 'rejected');
create type public.admin_video_status as enum ('active', 'paused', 'draft');
create type public.user_video_status as enum ('pending', 'active', 'rejected');
create type public.withdrawal_status as enum ('pending', 'approved', 'rejected', 'paid');
create type public.transaction_type as enum (
  'earn', 'withdrawal', 'deposit', 'refund', 'adjustment',
  'boost_fund', 'boost_claim', 'boost_refund', 'video_post_fee'
);
create type public.transaction_status as enum ('pending', 'completed', 'failed', 'cancelled');
create type public.deposit_status as enum ('pending', 'approved', 'rejected');
create type public.deposit_kind as enum ('auto', 'qr', 'manual');
create type public.boost_status as enum ('pending', 'active', 'paused', 'completed', 'cancelled');
create type public.payment_method_kind as enum ('auto', 'qr');
create type public.referral_status as enum ('active', 'pending', 'inactive');
create type public.ticket_status as enum ('open', 'in_progress', 'resolved', 'closed');
create type public.fraud_severity as enum ('low', 'medium', 'high');
create type public.fraud_status as enum ('open', 'reviewed', 'cleared');

-- ---------------------------------------------------------------------------
-- profiles — Firebase `users` + `profiles` collections merged.
-- One row per Supabase Auth user. role/status are admin-guarded (see the
-- trigger at the end of this file): a user can edit their own display
-- fields but can never promote themselves.
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  name text not null,
  -- Display-profile fields (Firebase `profiles/{userId}`).
  display_name text,
  avatar_url text,
  bio text,
  country text,
  role public.user_role not null default 'user',
  status public.user_status not null default 'active',
  -- Referral code is unique per user; referred_by points at the referrer.
  -- (Firebase referral rewards are not wired yet — referred_by is
  -- recorded but no reward is paid until the referral Edge Function
  -- exists. See referrals.)
  referral_code text not null unique
    default upper(substr(md5(random()::text), 1, 8)),
  referred_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  last_login_at timestamptz,
  updated_at timestamptz not null default now()
);
comment on table public.profiles is 'Users: Firebase users + profiles collections merged. id = Supabase Auth user id.';
comment on column public.profiles.referral_code is 'Unique per user; generated at registration. A user cannot pick someone else''s code.';

-- ---------------------------------------------------------------------------
-- user_roles — Firebase `admins/{uid}` registry + AdminUser type.
-- One row per user who holds an elevated role. Regular users have NO row
-- here (their role lives in profiles.role = ''user''). The is_admin()
-- helper below reads this table (and profiles.role) — admin powers come
-- from a row here, never from a value the user can set themselves.
-- ---------------------------------------------------------------------------
create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles (id) on delete cascade,
  role public.admin_role not null,
  granted_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
comment on table public.user_roles is 'Elevated roles (Firebase admins collection). Admin powers are granted here, never by the user.';

-- ---------------------------------------------------------------------------
-- tasks — Firebase `tasks`. A user creates their OWN task as a draft,
-- publishes it themselves; once active only an admin manages it.
-- ---------------------------------------------------------------------------
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) > 0 and char_length(title) <= 200),
  description text not null default '',
  -- Platform is stored as a column (Firebase stores it too) although the
  -- UI derives it from `type` when present.
  platform text not null default 'General',
  reward numeric(12,2) not null check (reward > 0 and reward <= 100000),
  required_watch_seconds integer check (required_watch_seconds is null or required_watch_seconds >= 0),
  url text,
  -- What the completer must do: youtube_watch, youtube_subscribe,
  -- facebook_follow, tiktok_like, telegram_join, website_visit, ...
  -- (see TASK_TYPES in task.service.ts — 17 values). Kept as free text
  -- on purpose: new task types must not need a migration.
  type text,
  -- NULL means "Any country" (the Firebase default).
  country text,
  proxy boolean not null default false,
  status public.task_status not null default 'draft',
  created_by uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.tasks is 'Tasks: Firebase tasks. Creator cannot complete their own task (enforced in task_submissions policy).';

-- ---------------------------------------------------------------------------
-- task_starts — Firebase `taskStarts`. A user must START a task before
-- submitting proof (submitTask requires hasStarted). No Firebase
-- equivalent was in the required table list, but dropping it would break
-- the live start-then-submit flow.
-- ---------------------------------------------------------------------------
create table public.task_starts (
  user_id uuid not null references public.profiles (id) on delete cascade,
  task_id uuid not null references public.tasks (id) on delete cascade,
  started_at timestamptz not null default now(),
  primary key (user_id, task_id)
);

-- ---------------------------------------------------------------------------
-- task_submissions — Firebase `taskSubmissions`. One row per (task, user):
-- resubmission after a rejection updates the same row; an approved
-- submission can never be submitted again (service layer + UNIQUE).
-- ---------------------------------------------------------------------------
create table public.task_submissions (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  status public.submission_status not null default 'pending',
  proof_url text,
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (task_id, user_id)
);
comment on table public.task_submissions is 'Task proof submissions. UNIQUE(task_id, user_id): one submission row per user per task.';

-- ---------------------------------------------------------------------------
-- wallets — Firebase `wallets`. One wallet per user. Balances are NEVER
-- written by clients (no client INSERT/UPDATE policy below) — only
-- Edge Functions / the service role move money, always together with a
-- wallet_transactions row.
-- ---------------------------------------------------------------------------
create table public.wallets (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  balance numeric(12,2) not null default 0 check (balance >= 0),
  total_earned numeric(12,2) not null default 0 check (total_earned >= 0),
  total_withdrawn numeric(12,2) not null default 0 check (total_withdrawn >= 0),
  updated_at timestamptz not null default now()
);
comment on table public.wallets is 'Wallets. balance/total_earned/total_withdrawn can never go negative (CHECK). Clients cannot write this table.';

-- ---------------------------------------------------------------------------
-- wallet_transactions — Firebase `transactions`. The ledger. Every balance
-- change is one row here. id IS the idempotency key (dep-{trxId},
-- wd-{id}, task-earn-{submissionId}, boost-fund-{boostId},
-- boost-claim-{claimId}, boost-refund-{boostId}, video-post-{videoId},
-- adj-{id}); idempotency_key is UNIQUE so a reward can never be
-- recorded twice, even if an approval is retried.
-- ---------------------------------------------------------------------------
create table public.wallet_transactions (
  id text primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  type public.transaction_type not null,
  -- Signed: +earn/deposit/refund, -withdrawal/boost_fund/video_post_fee.
  amount numeric(12,2) not null,
  status public.transaction_status not null default 'completed',
  reference_id text,
  idempotency_key text not null unique,
  created_at timestamptz not null default now()
);
comment on table public.wallet_transactions is 'Ledger: every balance change is one row. idempotency_key UNIQUE = duplicate-payment protection.';
comment on column public.wallet_transactions.id is 'Same value as idempotency_key by convention (dep-{trxId}, wd-{id}, task-earn-{id}, boost-fund-{id}, boost-claim-{id}, boost-refund-{id}, video-post-{id}, adj-{id}).';

-- ---------------------------------------------------------------------------
-- deposits — Firebase `deposits`. One deposit per TrxID, globally
-- (id = ''dep-{trxId}'' and trx_id UNIQUE). Amount comes from the reader
-- record, never typed by the user — except manual deposits, where the
-- user types it and the admin checks the real payment (kind=''manual'').
-- verified is DISPLAY-ONLY: only an admin / Edge Function may set it;
-- the RLS INSERT policy forces verified = false on client creates.
-- ---------------------------------------------------------------------------
create table public.deposits (
  id text primary key check (id = 'dep-' || trx_id),
  user_id uuid not null references public.profiles (id) on delete cascade,
  user_email text,
  trx_id text not null unique check (trx_id ~ '^[A-Z0-9]{6,20}$'),
  amount numeric(12,2) not null check (amount > 0 and amount <= 100000),
  method_name text not null,
  currency text not null default 'BDT',
  method_number text not null default '',
  -- MASKED sender (first 3 + last 4, e.g. "016***7908"). The reader app
  -- masks before sending (reader v2.8). Empty string = last-4-only QR
  -- verification, where the full number was never given.
  sender_number text not null default '',
  status public.deposit_status not null default 'pending',
  -- 'auto' = TrxID verify, 'qr' = Bangla QR phone verify, 'manual' =
  -- user-typed amount, admin checks the real payment. Firebase stores
  -- this implicitly (method kind lookup / no reader record); it is made
  -- an explicit column here so the auto-credit Edge Function does not
  -- have to guess from the method name.
  kind public.deposit_kind not null default 'auto',
  verified boolean not null default false,
  verified_at timestamptz,
  verified_method text,
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.deposits is 'Deposits. One per TrxID globally (id = dep-{trxId}, trx_id UNIQUE). verified is display-only until an admin / Edge Function credits.';
comment on column public.deposits.sender_number is 'MASKED sender (first 3 + last 4). Never store the full payer number here.';

-- ---------------------------------------------------------------------------
-- deposit_attempts — Firebase `depositAttempts/{trxId}`. Failed
-- auto-verification tries per TrxID (3 tries, then the deposit goes to
-- pending once, only when a reader record exists). The +1-per-update
-- rule is enforced by the app / Edge Function, not by RLS (RLS cannot
-- compare old vs new values in WITH CHECK).
-- ---------------------------------------------------------------------------
create table public.deposit_attempts (
  trx_id text primary key check (trx_id ~ '^[A-Z0-9]{6,20}$'),
  user_id uuid not null references public.profiles (id) on delete cascade,
  attempts integer not null default 1 check (attempts >= 1),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- withdrawals — Firebase `withdrawals`. A request only: nothing is
-- debited until the admin approves (status -> ''paid''). account_details
-- is sensitive — only the owner and admins can read the row at all.
-- ---------------------------------------------------------------------------
create table public.withdrawals (
  id text primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  method text not null,
  account_details text not null,
  status public.withdrawal_status not null default 'pending',
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on column public.withdrawals.account_details is 'Sensitive payout account. Only the owner and admins ever read this row (RLS).';

-- ---------------------------------------------------------------------------
-- public_withdrawals — Firebase `publicWithdrawals`. The landing-page
-- proof list. PUBLIC READ (the only public table). Contains ONLY a
-- masked name + amount + method + paid time. Account details are NEVER
-- written here. id is the withdrawal id.
-- ---------------------------------------------------------------------------
create table public.public_withdrawals (
  id text primary key,
  user_name text not null,
  amount numeric(12,2) not null check (amount > 0),
  method text not null,
  paid_at timestamptz not null default now()
);
comment on table public.public_withdrawals is 'PUBLIC proof list (landing page). Masked name + amount + method only. NEVER put account details here.';

-- ---------------------------------------------------------------------------
-- boosts — Firebase `boosts`. A user promotes a link: reward per view x
-- total views = total_cost, debited from the creator on admin funding.
-- ---------------------------------------------------------------------------
create table public.boosts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  user_email text,
  title text not null check (char_length(title) > 0 and char_length(title) <= 80),
  link text not null check (link ~ '^https?://'),
  platform text not null check (platform in ('YouTube', 'Facebook', 'TikTok', 'Other')),
  reward_per_view numeric(12,2) not null check (reward_per_view > 0 and reward_per_view <= 100),
  required_watch_seconds integer not null check (required_watch_seconds >= 5 and required_watch_seconds <= 180),
  total_views integer not null check (total_views >= 1 and total_views <= 1000),
  total_cost numeric(12,2) not null check (total_cost = reward_per_view * total_views),
  completed_views integer not null default 0 check (completed_views >= 0),
  spent numeric(12,2) not null default 0 check (spent >= 0),
  status public.boost_status not null default 'pending',
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.boosts is 'Link-boost campaigns. total_cost must equal reward_per_view * total_views (CHECK).';

-- ---------------------------------------------------------------------------
-- boost_claims — Firebase `boostClaims`. One claim per user per campaign
-- (id = ''claim-{boostId}-{userId}'' and UNIQUE(boost_id, user_id)).
-- ---------------------------------------------------------------------------
create table public.boost_claims (
  id text primary key,
  boost_id uuid not null references public.boosts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  user_email text,
  reward numeric(12,2) not null check (reward > 0),
  status public.submission_status not null default 'pending',
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (boost_id, user_id)
);
comment on table public.boost_claims is 'Boost view claims. UNIQUE(boost_id, user_id): one claim per user per campaign.';

-- ---------------------------------------------------------------------------
-- user_videos — Firebase `userVideos`. A user pays the admin-set fee to
-- post a video; the fee is debited only on admin approval.
-- ---------------------------------------------------------------------------
create table public.user_videos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  user_email text,
  title text not null check (char_length(title) > 0 and char_length(title) <= 80),
  link text not null check (link ~ '^https?://'),
  fee numeric(12,2) not null check (fee > 0),
  status public.user_video_status not null default 'pending',
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- videos + video_progress — Firebase `videos` + `videoProgress`
-- (admin-posted watch-to-earn videos). Not in the required table list,
-- but the live Videos section depends on them, so they are kept.
-- ---------------------------------------------------------------------------
create table public.videos (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  url text not null,
  duration_seconds integer not null check (duration_seconds > 0),
  reward numeric(12,2) not null check (reward >= 0),
  status public.admin_video_status not null default 'draft',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.video_progress (
  id uuid primary key default gen_random_uuid(),
  video_id uuid not null references public.videos (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  watched_seconds integer not null default 0 check (watched_seconds >= 0),
  completed boolean not null default false,
  claimed boolean not null default false,
  updated_at timestamptz not null default now(),
  unique (video_id, user_id)
);

-- ---------------------------------------------------------------------------
-- referrals — Firebase `referrals`. Recorded server-side only. A user can
-- be referred only once (UNIQUE referred_user_id). Reward payment is NOT
-- wired yet in Firebase (referred_by stays empty in the app) — this
-- table preserves the model for the referral Edge Function.
-- ---------------------------------------------------------------------------
create table public.referrals (
  id uuid primary key default gen_random_uuid(),
  referrer_id uuid not null references public.profiles (id) on delete cascade,
  referred_user_id uuid not null unique references public.profiles (id) on delete cascade,
  status public.referral_status not null default 'pending',
  reward_paid numeric(12,2) not null default 0 check (reward_paid >= 0),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- payment_methods — Firebase `settings/app.paymentMethods` (PaymentMethod).
-- Promoted to its own table: the admin manages deposit methods here
-- (name + currency + number, or QR picture/link). Shown on the Deposit
-- page exactly as the admin set them — never invented.
-- ---------------------------------------------------------------------------
create table public.payment_methods (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  currency text not null default 'BDT',
  -- 11-digit Bangladeshi mobile starting 01. NULL for QR methods, which
  -- pay by picture/link instead (a QR method needs a picture OR a link
  -- OR a number — enforced by the admin UI / Edge Function).
  number text check (number is null or number ~ '^01[3-9][0-9]{8}$'),
  link text,
  image_url text,
  kind public.payment_method_kind not null default 'auto',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.payment_methods is 'Admin-managed deposit methods. Auto = TrxID verify (number required); QR = picture/link verify (number optional).';

-- ---------------------------------------------------------------------------
-- gateway_config — Firebase `gateway/config` (+ the hash part of
-- `gateway/key`). SINGLE ROW (id = ''default''). Holds ONLY the SHA-256
-- hash of the gateway key + active flag. The plaintext key is NEVER
-- stored — see the file header.
-- ---------------------------------------------------------------------------
create table public.gateway_config (
  id text primary key default 'default' check (id = 'default'),
  key_hash text,
  active boolean not null default false,
  generated_at timestamptz,
  generated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
comment on column public.gateway_config.key_hash is 'SHA-256 hex of the gateway key. The PLAINTEXT key is NEVER stored in this database.';

-- ---------------------------------------------------------------------------
-- gateway_devices — Firebase RTDB `gateway/devices/{deviceId}`. Reader
-- phones that proved the gateway key (hash match) and are activated.
-- Written only by Edge Functions (service role) — the reader app has no
-- Supabase Auth login, so there is no client INSERT policy.
-- ---------------------------------------------------------------------------
create table public.gateway_devices (
  device_id text primary key,
  gateway_key_hash text not null,
  active boolean not null default true,
  app_version text,
  activated_at timestamptz not null default now(),
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.gateway_devices is 'Activated reader phones. "Online" = last_seen_at within ~5 minutes (computed in the app, not stored).';

-- ---------------------------------------------------------------------------
-- reader_payments — Firebase RTDB `payments/{trxId}`. Every payment the
-- reader app catches (bKash/Nagad SMS). The deposit flow verifies
-- against this table; approval flips used = true + status = ''verified''.
-- ---------------------------------------------------------------------------
create table public.reader_payments (
  trx_id text primary key check (trx_id ~ '^[A-Z0-9]{6,20}$'),
  amount numeric(12,2) not null check (amount > 0 and amount <= 100000),
  -- MASKED sender (first 3 + last 4). Never the full number.
  sender text,
  -- Method the reader detected (bkash/nagad/rocket/upay/bank/binance,
  -- or e.g. tallykhata for QR payments). NULL = not detected.
  method text,
  -- sms | notification | test. Test records verify like real ones.
  source text,
  sim_slot integer check (sim_slot is null or sim_slot in (1, 2)),
  -- How this record proved itself: ''device'' (device_id active) or
  -- ''key'' (legacy key-path record). The PLAINTEXT reader key is NEVER
  -- stored here — key-path records are validated by hash server-side.
  auth_kind text not null default 'unknown'
    check (auth_kind in ('device', 'key', 'unknown')),
  device_id text references public.gateway_devices (device_id) on delete set null,
  -- Legacy key-path records only: the writer UID. NULL for device-path.
  writer_uid text,
  -- Milliseconds-since-epoch in RTDB; converted to timestamptz on import.
  received_at timestamptz,
  used boolean not null default false,
  -- Display-only flag: ''verified'' once a deposit for this TrxID was
  -- verified / approved. Never moves money by itself.
  status text check (status is null or status = 'verified'),
  -- Full SMS text as received. MAY contain the full sender number —
  -- admin-only, never exposed to users. Drop this column if raw text
  -- turns out not to be needed for disputes.
  raw_text text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.reader_payments is 'Reader payment records (RTDB payments/). Admins read; users verify via an Edge Function, never by direct read.';
comment on column public.reader_payments.sender is 'MASKED sender (first 3 + last 4). Never store the full payer number.';
comment on column public.reader_payments.raw_text is 'Full SMS text; may contain the full sender number. Admin-only.';

-- ---------------------------------------------------------------------------
-- notifications — Firebase `notifications`. Written server-side only
-- (Edge Functions). Users read their own; admins read all.
-- ---------------------------------------------------------------------------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text not null,
  body text not null,
  read boolean not null default false,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- support_tickets (+ messages) — NEW, no Firebase equivalent. Required by
-- the migration spec (Contact/Support + admin ticket management).
-- ---------------------------------------------------------------------------
create table public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  subject text not null,
  message text not null,
  status public.ticket_status not null default 'open',
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high')),
  admin_reply text,
  resolved_by uuid references public.profiles (id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.support_ticket_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- platform_settings — Firebase `settings/app` (DemoSettings) as key/value
-- rows. value is jsonb so numbers, strings and booleans all fit.
-- ---------------------------------------------------------------------------
create table public.platform_settings (
  key text primary key,
  value jsonb not null,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
comment on table public.platform_settings is 'Admin settings as key/value rows (Firebase settings/app). Seeds below mirror the Firebase DEFAULT_SETTINGS.';

-- ---------------------------------------------------------------------------
-- audit_logs — Firebase `auditLogs`. Admin read-only history of who did
-- what. Written by admins / Edge Functions; never updated or deleted.
-- ---------------------------------------------------------------------------
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references public.profiles (id) on delete cascade,
  actor_role public.user_role not null,
  action text not null,
  entity_type text not null,
  entity_id text,
  details text not null default '',
  -- Hashed IP only, never a raw IP.
  ip_hash text,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- payment_logs — Firebase `paymentLogs`. Append-only outcome lines from
-- provider calls (deposit / verification / webhook). Admins read; any
-- signed-in user may append their own line; nobody edits or deletes.
-- ---------------------------------------------------------------------------
create table public.payment_logs (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  kind text not null check (kind in ('deposit', 'withdrawal', 'verification', 'webhook')),
  reference_id text not null,
  status text not null check (status in ('simulated_success', 'simulated_failed', 'success', 'failed')),
  message text not null default '',
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- fraud_flags — Firebase `fraudFlags` (FraudFlag type). Admin-only.
-- ---------------------------------------------------------------------------
create table public.fraud_flags (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  reason text not null,
  event_id text,
  severity public.fraud_severity not null default 'low',
  status public.fraud_status not null default 'open',
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Helper functions
-- ---------------------------------------------------------------------------

-- is_admin(): true when the caller is an admin / super_admin, from any of
-- the three sources the migration keeps in sync: a user_roles row, the
-- profiles.role copy, or the Supabase Auth JWT app_metadata claim.
-- SECURITY DEFINER so it bypasses RLS (policies that call it must not
-- recurse). Used by almost every policy below.
create or replace function public.is_admin()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.user_roles
    where user_id = auth.uid()
      and role in ('admin', 'super_admin')
  )
  or exists (
    select 1 from public.profiles
    where id = auth.uid()
      and role in ('admin', 'super_admin')
  )
  or coalesce((auth.jwt() -> 'app_metadata' ->> 'role'), '') in ('admin', 'super_admin');
$$;

-- set_updated_at(): generic updated_at maintenance.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- prevent_privilege_escalation(): a signed-in non-admin can never change
-- their own role or status (or anyone else's — the RLS policy already
-- limits UPDATE to own row / admin). Service-role work (auth.uid() IS
-- NULL, e.g. the data migration) is allowed through.
create or replace function public.prevent_privilege_escalation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null
     and not public.is_admin()
     and (old.role is distinct from new.role
          or old.status is distinct from new.status) then
    raise exception 'Only an admin can change role or status.';
  end if;
  return new;
end;
$$;

create trigger profiles_no_escalation
  before update on public.profiles
  for each row execute function public.prevent_privilege_escalation();

-- updated_at triggers.
create trigger set_updated_at_profiles
  before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger set_updated_at_tasks
  before update on public.tasks
  for each row execute function public.set_updated_at();
create trigger set_updated_at_task_submissions
  before update on public.task_submissions
  for each row execute function public.set_updated_at();
create trigger set_updated_at_wallets
  before update on public.wallets
  for each row execute function public.set_updated_at();
create trigger set_updated_at_deposits
  before update on public.deposits
  for each row execute function public.set_updated_at();
create trigger set_updated_at_deposit_attempts
  before update on public.deposit_attempts
  for each row execute function public.set_updated_at();
create trigger set_updated_at_withdrawals
  before update on public.withdrawals
  for each row execute function public.set_updated_at();
create trigger set_updated_at_boosts
  before update on public.boosts
  for each row execute function public.set_updated_at();
create trigger set_updated_at_boost_claims
  before update on public.boost_claims
  for each row execute function public.set_updated_at();
create trigger set_updated_at_user_videos
  before update on public.user_videos
  for each row execute function public.set_updated_at();
create trigger set_updated_at_videos
  before update on public.videos
  for each row execute function public.set_updated_at();
create trigger set_updated_at_video_progress
  before update on public.video_progress
  for each row execute function public.set_updated_at();
create trigger set_updated_at_payment_methods
  before update on public.payment_methods
  for each row execute function public.set_updated_at();
create trigger set_updated_at_gateway_config
  before update on public.gateway_config
  for each row execute function public.set_updated_at();
create trigger set_updated_at_gateway_devices
  before update on public.gateway_devices
  for each row execute function public.set_updated_at();
create trigger set_updated_at_reader_payments
  before update on public.reader_payments
  for each row execute function public.set_updated_at();
create trigger set_updated_at_support_tickets
  before update on public.support_tickets
  for each row execute function public.set_updated_at();
create trigger set_updated_at_platform_settings
  before update on public.platform_settings
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Indexes — every lookup column (user_id, status, created_at, trx_id).
-- ---------------------------------------------------------------------------
create index idx_profiles_referred_by on public.profiles (referred_by);
create index idx_profiles_status on public.profiles (status);
create index idx_profiles_created_at on public.profiles (created_at desc);

create index idx_tasks_created_by on public.tasks (created_by);
create index idx_tasks_status on public.tasks (status);
create index idx_tasks_created_at on public.tasks (created_at desc);
create index idx_tasks_type on public.tasks (type);
create index idx_tasks_country on public.tasks (country);

create index idx_task_submissions_task on public.task_submissions (task_id);
create index idx_task_submissions_user on public.task_submissions (user_id);
create index idx_task_submissions_status on public.task_submissions (status);
create index idx_task_submissions_created_at on public.task_submissions (created_at desc);

create index idx_wallet_tx_user on public.wallet_transactions (user_id);
create index idx_wallet_tx_type on public.wallet_transactions (type);
create index idx_wallet_tx_status on public.wallet_transactions (status);
create index idx_wallet_tx_reference on public.wallet_transactions (reference_id);
create index idx_wallet_tx_created_at on public.wallet_transactions (created_at desc);

create index idx_deposits_user on public.deposits (user_id);
create index idx_deposits_status on public.deposits (status);
create index idx_deposits_verified on public.deposits (verified);
create index idx_deposits_method on public.deposits (method_name);
create index idx_deposits_created_at on public.deposits (created_at desc);

create index idx_deposit_attempts_user on public.deposit_attempts (user_id);

create index idx_withdrawals_user on public.withdrawals (user_id);
create index idx_withdrawals_status on public.withdrawals (status);
create index idx_withdrawals_created_at on public.withdrawals (created_at desc);

create index idx_public_withdrawals_paid_at on public.public_withdrawals (paid_at desc);

create index idx_boosts_user on public.boosts (user_id);
create index idx_boosts_status on public.boosts (status);
create index idx_boosts_platform on public.boosts (platform);
create index idx_boosts_created_at on public.boosts (created_at desc);

create index idx_boost_claims_boost on public.boost_claims (boost_id);
create index idx_boost_claims_user on public.boost_claims (user_id);
create index idx_boost_claims_status on public.boost_claims (status);
create index idx_boost_claims_created_at on public.boost_claims (created_at desc);

create index idx_user_videos_user on public.user_videos (user_id);
create index idx_user_videos_status on public.user_videos (status);
create index idx_user_videos_created_at on public.user_videos (created_at desc);

create index idx_videos_status on public.videos (status);
create index idx_video_progress_video on public.video_progress (video_id);
create index idx_video_progress_user on public.video_progress (user_id);

create index idx_referrals_referrer on public.referrals (referrer_id);
create index idx_referrals_status on public.referrals (status);

create index idx_gateway_devices_active on public.gateway_devices (active);
create index idx_gateway_devices_last_seen on public.gateway_devices (last_seen_at desc);

create index idx_reader_payments_received_at on public.reader_payments (received_at desc);
create index idx_reader_payments_used on public.reader_payments (used);
create index idx_reader_payments_status on public.reader_payments (status);
create index idx_reader_payments_device on public.reader_payments (device_id);
create index idx_reader_payments_method on public.reader_payments (method);
create index idx_reader_payments_sender on public.reader_payments (sender);

create index idx_notifications_user on public.notifications (user_id);
create index idx_notifications_read on public.notifications (user_id, read);
create index idx_notifications_created_at on public.notifications (created_at desc);

create index idx_support_tickets_user on public.support_tickets (user_id);
create index idx_support_tickets_status on public.support_tickets (status);
create index idx_support_tickets_created_at on public.support_tickets (created_at desc);
create index idx_support_ticket_messages_ticket on public.support_ticket_messages (ticket_id);

create index idx_audit_logs_actor on public.audit_logs (actor_id);
create index idx_audit_logs_entity on public.audit_logs (entity_type, entity_id);
create index idx_audit_logs_action on public.audit_logs (action);
create index idx_audit_logs_created_at on public.audit_logs (created_at desc);

create index idx_payment_logs_reference on public.payment_logs (reference_id);
create index idx_payment_logs_created_at on public.payment_logs (created_at desc);

create index idx_fraud_flags_user on public.fraud_flags (user_id);
create index idx_fraud_flags_status on public.fraud_flags (status);

-- ---------------------------------------------------------------------------
-- Row Level Security — enabled on EVERY table. Default deny: a table with
-- no policy for an operation denies that operation to every client role.
-- The service role (Edge Functions / migration) bypasses RLS entirely.
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.tasks enable row level security;
alter table public.task_starts enable row level security;
alter table public.task_submissions enable row level security;
alter table public.wallets enable row level security;
alter table public.wallet_transactions enable row level security;
alter table public.deposits enable row level security;
alter table public.deposit_attempts enable row level security;
alter table public.withdrawals enable row level security;
alter table public.public_withdrawals enable row level security;
alter table public.boosts enable row level security;
alter table public.boost_claims enable row level security;
alter table public.user_videos enable row level security;
alter table public.videos enable row level security;
alter table public.video_progress enable row level security;
alter table public.referrals enable row level security;
alter table public.payment_methods enable row level security;
alter table public.gateway_config enable row level security;
alter table public.gateway_devices enable row level security;
alter table public.reader_payments enable row level security;
alter table public.notifications enable row level security;
alter table public.support_tickets enable row level security;
alter table public.support_ticket_messages enable row level security;
alter table public.platform_settings enable row level security;
alter table public.audit_logs enable row level security;
alter table public.payment_logs enable row level security;
alter table public.fraud_flags enable row level security;

-- --- profiles: own row or admin; create only as role 'user'; never delete.
create policy "profiles_select_own_or_admin"
  on public.profiles for select
  using (id = auth.uid() or public.is_admin());
create policy "profiles_insert_own_as_user"
  on public.profiles for insert
  with check (id = auth.uid() and role = 'user');
create policy "profiles_update_own_or_admin"
  on public.profiles for update
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());
-- (role/status changes by a non-admin are also blocked by the
-- prevent_privilege_escalation trigger.)

-- --- user_roles: own row or admin to read; admin only to change.
create policy "user_roles_select_own_or_admin"
  on public.user_roles for select
  using (user_id = auth.uid() or public.is_admin());
create policy "user_roles_admin_write"
  on public.user_roles for all
  using (public.is_admin())
  with check (public.is_admin());

-- --- tasks: every signed-in user reads (listings); create own draft;
-- owner edits/deletes only while draft; admin manages all.
create policy "tasks_select_signed_in"
  on public.tasks for select
  using (auth.role() = 'authenticated');
create policy "tasks_insert_own_draft_or_admin"
  on public.tasks for insert
  with check (
    public.is_admin()
    or (created_by = auth.uid()
        and status = 'draft'
        and char_length(title) > 0
        and reward > 0 and reward <= 100000)
  );
create policy "tasks_update_owner_draft_or_admin"
  on public.tasks for update
  using (public.is_admin() or (created_by = auth.uid() and status = 'draft'))
  with check (
    public.is_admin()
    or (created_by = auth.uid() and status in ('draft', 'active'))
  );
create policy "tasks_delete_owner_draft_or_admin"
  on public.tasks for delete
  using (public.is_admin() or (created_by = auth.uid() and status = 'draft'));

-- --- task_starts: own rows only; never updated or deleted.
create policy "task_starts_select_own_or_admin"
  on public.task_starts for select
  using (user_id = auth.uid() or public.is_admin());
create policy "task_starts_insert_own"
  on public.task_starts for insert
  with check (user_id = auth.uid());

-- --- task_submissions: own or admin to read; create only for an ACTIVE
-- task the user did NOT create (creator can never earn from own task);
-- admin reviews; never deleted.
create policy "task_submissions_select_own_or_admin"
  on public.task_submissions for select
  using (user_id = auth.uid() or public.is_admin());
create policy "task_submissions_insert_active_not_own"
  on public.task_submissions for insert
  with check (
    user_id = auth.uid()
    and status = 'pending'
    and exists (
      select 1 from public.tasks t
      where t.id = task_id
        and t.status = 'active'
        and t.created_by <> auth.uid()
    )
  );
create policy "task_submissions_update_admin"
  on public.task_submissions for update
  using (public.is_admin())
  with check (public.is_admin());

-- --- wallets: own or admin to read; NO client writes (server-side only).
create policy "wallets_select_own_or_admin"
  on public.wallets for select
  using (user_id = auth.uid() or public.is_admin());

-- --- wallet_transactions: own or admin to read; NO client writes.
create policy "wallet_transactions_select_own_or_admin"
  on public.wallet_transactions for select
  using (user_id = auth.uid() or public.is_admin());

-- --- deposits: own or admin to read; create own PENDING deposit with
-- verified = false (verification is set server-side); admin reviews;
-- owner may cancel while pending, admin may delete while pending.
create policy "deposits_select_own_or_admin"
  on public.deposits for select
  using (user_id = auth.uid() or public.is_admin());
create policy "deposits_insert_own_pending_unverified"
  on public.deposits for insert
  with check (
    user_id = auth.uid()
    and status = 'pending'
    and (verified = false or verified is null)
    and amount > 0 and amount <= 100000
    and trx_id ~ '^[A-Z0-9]{6,20}$'
    and id = 'dep-' || trx_id
  );
create policy "deposits_update_admin"
  on public.deposits for update
  using (public.is_admin())
  with check (public.is_admin());
create policy "deposits_delete_owner_pending_or_admin"
  on public.deposits for delete
  using (
    public.is_admin()
    or (user_id = auth.uid() and status = 'pending')
  );

-- --- deposit_attempts: own or admin to read; owner counts their own
-- tries (attempts starts at 1; the +1 rule lives in the app/Edge Fn).
create policy "deposit_attempts_select_own_or_admin"
  on public.deposit_attempts for select
  using (user_id = auth.uid() or public.is_admin());
create policy "deposit_attempts_insert_own"
  on public.deposit_attempts for insert
  with check (user_id = auth.uid() and attempts = 1);
create policy "deposit_attempts_update_own"
  on public.deposit_attempts for update
  using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());

-- --- withdrawals: own or admin to read; create own pending request;
-- admin reviews; never deleted.
create policy "withdrawals_select_own_or_admin"
  on public.withdrawals for select
  using (user_id = auth.uid() or public.is_admin());
create policy "withdrawals_insert_own_pending"
  on public.withdrawals for insert
  with check (user_id = auth.uid() and status = 'pending' and amount > 0);
create policy "withdrawals_update_admin"
  on public.withdrawals for update
  using (public.is_admin())
  with check (public.is_admin());

-- --- public_withdrawals: PUBLIC read (anon + signed-in); admin writes.
-- This is the only public table, and it holds no account details.
create policy "public_withdrawals_select_public"
  on public.public_withdrawals for select
  to anon, authenticated
  using (true);
create policy "public_withdrawals_admin_write"
  on public.public_withdrawals for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- --- boosts: every signed-in user reads; create own pending campaign;
-- admin manages; owner cancels only while pending.
create policy "boosts_select_signed_in"
  on public.boosts for select
  using (auth.role() = 'authenticated');
create policy "boosts_insert_own_pending"
  on public.boosts for insert
  with check (
    user_id = auth.uid()
    and status = 'pending'
    and reward_per_view > 0 and reward_per_view <= 100
    and total_views >= 1 and total_views <= 1000
    and required_watch_seconds >= 5 and required_watch_seconds <= 180
    and total_cost = reward_per_view * total_views
    and (completed_views = 0 or completed_views is null)
    and (spent = 0 or spent is null)
  );
create policy "boosts_update_admin"
  on public.boosts for update
  using (public.is_admin())
  with check (public.is_admin());
create policy "boosts_delete_owner_pending_or_admin"
  on public.boosts for delete
  using (public.is_admin() or (user_id = auth.uid() and status = 'pending'));

-- --- boost_claims: own or admin to read; create own pending claim for an
-- ACTIVE boost the user did not create and that still has views left;
-- admin reviews; never deleted.
create policy "boost_claims_select_own_or_admin"
  on public.boost_claims for select
  using (user_id = auth.uid() or public.is_admin());
create policy "boost_claims_insert_active_not_own"
  on public.boost_claims for insert
  with check (
    user_id = auth.uid()
    and status = 'pending'
    and id = 'claim-' || boost_id::text || '-' || auth.uid()::text
    and exists (
      select 1 from public.boosts b
      where b.id = boost_id
        and b.status = 'active'
        and b.user_id <> auth.uid()
        and b.completed_views < b.total_views
    )
  );
create policy "boost_claims_update_admin"
  on public.boost_claims for update
  using (public.is_admin())
  with check (public.is_admin());

-- --- user_videos: every signed-in user reads; create own pending post;
-- admin reviews; owner cancels only while pending.
create policy "user_videos_select_signed_in"
  on public.user_videos for select
  using (auth.role() = 'authenticated');
create policy "user_videos_insert_own_pending"
  on public.user_videos for insert
  with check (user_id = auth.uid() and status = 'pending' and fee > 0);
create policy "user_videos_update_admin"
  on public.user_videos for update
  using (public.is_admin())
  with check (public.is_admin());
create policy "user_videos_delete_owner_pending_or_admin"
  on public.user_videos for delete
  using (public.is_admin() or (user_id = auth.uid() and status = 'pending'));

-- --- videos (admin watch-to-earn): signed-in read; admin writes.
create policy "videos_select_signed_in"
  on public.videos for select
  using (auth.role() = 'authenticated');
create policy "videos_admin_write"
  on public.videos for all
  using (public.is_admin())
  with check (public.is_admin());

-- --- video_progress: own or admin; user records their own progress.
create policy "video_progress_select_own_or_admin"
  on public.video_progress for select
  using (user_id = auth.uid() or public.is_admin());
create policy "video_progress_insert_own"
  on public.video_progress for insert
  with check (user_id = auth.uid());
create policy "video_progress_update_own"
  on public.video_progress for update
  using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());

-- --- referrals: referrer or admin to read; server-side writes only.
create policy "referrals_select_referrer_or_admin"
  on public.referrals for select
  using (referrer_id = auth.uid() or public.is_admin());

-- --- payment_methods: every signed-in user reads (Deposit page needs
-- them); admin manages.
create policy "payment_methods_select_signed_in"
  on public.payment_methods for select
  using (auth.role() = 'authenticated');
create policy "payment_methods_admin_write"
  on public.payment_methods for all
  using (public.is_admin())
  with check (public.is_admin());

-- --- gateway_config: admin only. (The key hash lives here; the plaintext
-- key is never stored anywhere in this database.)
create policy "gateway_config_admin_only"
  on public.gateway_config for all
  using (public.is_admin())
  with check (public.is_admin());

-- --- gateway_devices: admin reads; NO client writes (reader activates
-- through an Edge Function with the service role).
create policy "gateway_devices_select_admin"
  on public.gateway_devices for select
  using (public.is_admin());

-- --- reader_payments: admin reads; NO client reads or writes. Users
-- verify a TrxID through an Edge Function (service role) that answers
-- match/no-match only — the Firebase point-read is deliberately NOT
-- reproduced here, because a direct read would expose every payment
-- record to anyone who guesses a TrxID.
create policy "reader_payments_select_admin"
  on public.reader_payments for select
  using (public.is_admin());

-- --- notifications: own or admin to read; server writes; owner may mark
-- their own as read (update limited to own rows).
create policy "notifications_select_own_or_admin"
  on public.notifications for select
  using (user_id = auth.uid() or public.is_admin());
create policy "notifications_update_own"
  on public.notifications for update
  using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());

-- --- support_tickets: own or admin; user opens their own; admin manages.
create policy "support_tickets_select_own_or_admin"
  on public.support_tickets for select
  using (user_id = auth.uid() or public.is_admin());
create policy "support_tickets_insert_own"
  on public.support_tickets for insert
  with check (user_id = auth.uid() and status = 'open');
create policy "support_tickets_update_admin"
  on public.support_tickets for update
  using (public.is_admin())
  with check (public.is_admin());

-- --- support_ticket_messages: only the ticket owner and admins.
create policy "support_ticket_messages_select_own_or_admin"
  on public.support_ticket_messages for select
  using (
    exists (
      select 1 from public.support_tickets t
      where t.id = ticket_id
        and (t.user_id = auth.uid() or public.is_admin())
    )
  );
create policy "support_ticket_messages_insert_own_or_admin"
  on public.support_ticket_messages for insert
  with check (
    sender_id = auth.uid()
    and exists (
      select 1 from public.support_tickets t
      where t.id = ticket_id
        and (t.user_id = auth.uid() or public.is_admin())
    )
  );

-- --- platform_settings: every signed-in user reads; admin writes.
create policy "platform_settings_select_signed_in"
  on public.platform_settings for select
  using (auth.role() = 'authenticated');
create policy "platform_settings_admin_write"
  on public.platform_settings for all
  using (public.is_admin())
  with check (public.is_admin());

-- --- audit_logs: admin reads and writes (Edge Functions use the service
-- role); never updated or deleted.
create policy "audit_logs_select_admin"
  on public.audit_logs for select
  using (public.is_admin());
create policy "audit_logs_insert_admin"
  on public.audit_logs for insert
  with check (public.is_admin());

-- --- payment_logs: admin reads; any signed-in user may APPEND a line;
-- nobody edits or deletes.
create policy "payment_logs_select_admin"
  on public.payment_logs for select
  using (public.is_admin());
create policy "payment_logs_insert_signed_in"
  on public.payment_logs for insert
  to authenticated
  with check (true);

-- --- fraud_flags: admin only to read; no client writes.
create policy "fraud_flags_select_admin"
  on public.fraud_flags for select
  using (public.is_admin());

-- ---------------------------------------------------------------------------
-- Seed: platform settings. Values mirror the Firebase DEFAULT_SETTINGS
-- seed (src/mock-data/seed.ts). The data migration will overwrite these
-- with the LIVE settings/app values; the seeds only keep a fresh project
-- usable before that runs. welcome_bonus is seeded but NOT wired — new
-- users start at 0 Tk until a signup Edge Function exists.
-- ---------------------------------------------------------------------------
insert into public.platform_settings (key, value) values
  ('app_name', '"Earning Platform"'),
  ('welcome_bonus', '100'),
  ('min_withdrawal', '100'),
  ('coin_rate', '100'),
  ('referral_reward', '50'),
  ('video_post_fee', '10'),
  ('auto_payment', 'false'),
  ('legacy_payment_number', '""')
on conflict (key) do nothing;

-- =============================================================================
-- END OF DRAFT. Not applied to any project.
-- Next steps (separate work, not this file):
--   1. Review this schema with William and get approval.
--   2. Data-migration script (Firebase Admin SDK read -> Supabase service
--      role write): auth users (password reset by email), profiles,
--      wallets, transactions, deposits, withdrawals, tasks, boosts,
--      reader payments (RTDB -> reader_payments), settings, audit logs.
--   3. Edge Functions: deposit verify / auto-credit, reader activation,
--      reader payment ingest, admin money operations (all with the
--      service role key — never in the frontend or APK).
--   4. Website data-layer rewrite to Supabase + Cloudflare Pages.
--   5. Reader app rewrite to Supabase REST / Edge Functions.
-- =============================================================================
