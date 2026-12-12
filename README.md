# Earning Platform — Supabase Version

A professional task-boosting and user-earning platform: users create tasks,
complete other users' tasks, boost links, post videos, deposit with bKash /
Nagad, and withdraw real Taka. Admins manage everything from a secure panel.

**Stack:** Vite + React 19 + TypeScript · Supabase (PostgreSQL + Auth + RLS) ·
Cloudflare Pages hosting. This is the Supabase rebuild of the platform — the
live Firebase version is a separate codebase and keeps running until cutover.

## Status (2026-12-11)

- **Live:** https://earning-platform.pages.dev (Cloudflare Pages).
- **Database:** Supabase, schema applied (28 tables, RLS on all).
- **Data migration:** COMPLETE — Firebase data is live in Supabase. Users must
  reset their password by email on first Supabase login (Firebase passwords
  cannot migrate).
- **Edge Functions:** deployed — deposit verify / auto-credit, reader ingest,
  reader verify, admin money ops. QR repeat-payment fix deployed 2026-12-11.
- **Auto-deploy:** pushing to `main` here rebuilds and redeploys the live site
  on Cloudflare Pages (Git-connected project `earning-platform-git`, swapped
  to the `earning-platform` name).

## Quick start

```bash
npm install
cp .env.example .env   # fill in VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY
npm run dev            # http://localhost:5173
npm run typecheck      # tsc --noEmit
npm run build          # production build -> dist/
```

## Environment variables

| Variable | Where | Notes |
|---|---|---|
| `VITE_SUPABASE_URL` | `.env` | Supabase Dashboard → Project Settings → API → Project URL |
| `VITE_SUPABASE_ANON_KEY` | `.env` | Same page → anon / publishable key |

Only the **anon (publishable) key** is used by the frontend. The **service role
key is never in this codebase** — it belongs only in Edge Functions and the
data-migration scripts, which read it from `.env` (gitignored) on this machine.

## Database

Schema: `supabase/migrations/0001_initial_schema.sql` — 28 tables, RLS enabled
on all of them, 64 policies, 66 indexes. Apply new migrations in the Supabase
dashboard SQL Editor (the project has no direct `psql` access from here).

- `0002_auth_trigger.sql` — auto-creates a `profiles` + `wallets` row when a
  Supabase Auth user signs up. **Apply this before cutover.** Until it is
  applied, the app creates the profile on first sign-in and treats a missing
  wallet as balance 0.

Seed settings live in `platform_settings` (app_name, welcome_bonus,
min_withdrawal, coin_rate, referral_reward, video_post_fee, auto_payment).

## Money safety

- The client **never** writes `wallets` or `wallet_transactions` (no client
  write policies exist). All balance changes go through Edge Functions.
- Admin approve/reject actions update **statuses only** and are labelled in
  the UI as pending the money Edge Function. Withdrawal approval also writes
  the `public_withdrawals` proof row — approve only after actually sending
  the money.
- Deposits are one per TrxID (`dep-{trxId}`, `trx_id` UNIQUE). Rewards are
  idempotent (`wallet_transactions.idempotency_key` UNIQUE). Balances can
  never go negative (CHECK constraints).
- Sender numbers are stored **masked** (first 3 + last 4). The gateway
  plaintext key is **never stored** — only its SHA-256 hash.

## Deploy (Cloudflare Pages)

The live site deploys automatically: push to `main` and Cloudflare Pages
builds (`npm run build` → `dist/`) and deploys it. Project:
`earning-platform` on Cloudflare Pages, connected to this repo.

Environment variables (Production + Preview, set in the Cloudflare dashboard):
`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (anon key only), `NODE_VERSION=22`.

GitHub Pages is NOT used for this project.

## Project layout

```
src/
  lib/        supabase client, auth provider, types, shared data helpers
  components/ shared UI primitives + user/admin layouts
  pages/      public + user pages (landing, auth, dashboard, tasks, wallet…)
  admin/      admin dashboard pages
supabase/
  migrations/ 0001_initial_schema.sql (applied), 0002_auth_trigger.sql (apply before cutover)
migration/    Firebase → Supabase data-migration scripts (separate work)
```

## Edge Functions (deployed)

Deposit verification + auto-credit, reader activation + payment ingest,
reader verification, admin money operations, signup welcome bonus and
referral reward — all live as Supabase Edge Functions. They are deployed
from the Supabase dashboard (Edge Functions editor); the source lives in
`supabase/functions/` in this repo.

## Routes

Public: `/` (landing + recent withdrawals), `/about`, `/how-it-works`,
`/terms`, `/privacy`, `/login`, `/register`.
User (login required, admins bounced): `/home`, `/tasks`, `/tasks/:id`,
`/create-task`, `/videos`, `/wallet`, `/transactions`, `/withdraw`,
`/deposit`, `/manual-deposit`, `/account`, `/support`.
Admin: `/admin` (+ users, tasks, boosts, videos, deposits, reader-payments,
withdrawals, transactions, gateway, tickets, settings, audit-logs).
