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
