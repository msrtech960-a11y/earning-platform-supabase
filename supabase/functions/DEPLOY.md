# Deploy — Supabase Edge Functions (automatic payment verification)

Deploy these functions to the Supabase project **earning-platform**
(ref `tqcglkcnmusjdrtwkjvo`) AFTER applying the SQL migrations in the
SQL Editor:
- `supabase/migrations/0003_reader_requests.sql` — creates the
  `reader_requests` table and the `credit_deposit` RPC (reader-poll,
  reader-verify, reader-ingest, reader-presence and deposit-verify
  fail without it).
- `supabase/migrations/0004_reader_settings.sql` — creates the
  `reader_settings` table (Strict Verify key registry, hash only) and
  seeds it from the current `gateway_config` hash. The
  `reader-verify-site` function fails without it.
- `supabase/migrations/0005_payments_table.sql` — creates the guide's
  `payments` table (the author's Earning Reader app does direct REST
  and its Strict Verify checks for a table literally named
  `payments` — without it the app fails with HTTP 404), adds the
  guide's open RLS policies on `payments` / `reader_requests` /
  `reader_settings`, and adds the payments → reader_payments sync
  trigger. Apply it before the author's app can Verify. The
  deposit-verify fallback (reading `payments` when reader_payments
  has no row) also needs this table to exist.

No key is needed for these steps. Supabase injects `SUPABASE_URL`,
`SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` into every Edge
Function automatically. Never paste a key into a function file.

## Order

Apply the SQL first, then create the functions in this order (each is
independent, so any order works):

1. `reader-poll`
2. `reader-verify`
3. `reader-ingest`
4. `reader-presence`
5. `deposit-verify`
6. `reader-verify-site`

## Dashboard steps (per function)

1. Open the Supabase dashboard for the project:
   `https://supabase.com/dashboard/project/tqcglkcnmusjdrtwkjvo/functions`
2. Click **Create a new function** (or **Deploy a new function**).
3. Name it exactly (lowercase, hyphens): e.g. `reader-poll`.
4. Open the matching file in this repo and copy its WHOLE contents:
   - `supabase/functions/reader-poll/index.ts`
   - `supabase/functions/reader-verify/index.ts`
   - `supabase/functions/reader-ingest/index.ts`
   - `supabase/functions/reader-presence/index.ts`
   - `supabase/functions/deposit-verify/index.ts`
   - `supabase/functions/reader-verify-site/index.ts`
5. Paste the whole file into the dashboard editor (replacing the
   template). Each file is self-contained — it inlines the helpers it
   needs (the same code as `supabase/functions/_shared/verify.ts`) so
   there is no `_shared` import for the dashboard to resolve.
6. Click **Deploy function** and wait for it to succeed.
7. Repeat for the next function.

## Verify each function (after deploy)

Use the dashboard **Edge Functions → function → Logs** tab, or call
the endpoint and check the response. The base URL is:

```
https://tqcglkcnmusjdrtwkjvo.supabase.co/functions/v1/
```

### reader-poll (reader key required — use a WRONG key first to prove the 403)

```bash
# Wrong key → expect 403 {"ok":false,"error":"invalid_key"}
curl -s -X POST https://tqcglkcnmusjdrtwkjvo.supabase.co/functions/v1/reader-poll \
  -H "Content-Type: application/json" \
  -d '{"reader_key":"wrong-key"}'
```

With the real gateway key (from the admin Gateway page) it returns
`{"requests":[]}` when nothing is pending.

### reader-presence (proves the gateway + device upsert)

```bash
curl -s -X POST https://tqcglkcnmusjdrtwkjvo.supabase.co/functions/v1/reader-presence \
  -H "Content-Type: application/json" \
  -d '{"reader_key":"<real key>","device_id":"test-device-1","app_version":"2.9","project_name":"Earning Platform"}'
```

Expect `{"ok":true}`. Then check the admin Gateway page: the device
`test-device-1` appears with status Online (last_seen_at within
~5 minutes). Delete that test row from `gateway_devices` afterwards.

### deposit-verify (needs a signed-in user JWT)

Call it from the website Deposit page (it sends the user's session
token automatically).

GATE (2026-12-11, William's rule, hybrid): if the TrxID IS in
`reader_payments` but its sender does not match the user's number,
the call is rejected as `wrong` and NO deposit and NO reader request
are created — the TrxID is never shown as correct and the status
never shows Accept for a wrong number. But if the TrxID is NOT in
the database yet, the payment may still be only in the reader app (a
test message, or an SMS not yet ingested) — so the deposit + request
ARE created and the reader app is asked, which checks its own local
store. The deposit stays pending and nothing shows as correct/Accept
until the app confirms the match. (The first version of the gate
rejected "not in the database" too, which blocked correct test
messages that live only in the app; the hybrid fixes that.) A wrong
number therefore returns `{"ok":true,"status":"wrong",...}`
immediately (no deposit, no request) when the payment is already
known, and a payment that has not arrived yet is asked of the reader
app instead of being rejected outright.

Submitting a TrxID that matches returns
`{"ok":true,"status":"pending","deposit_id":"dep-<trxId>","request_id":"..."}`.
Polling the same endpoint with `{"deposit_id":"dep-<trxId>"}` returns
the current status.

QR second-payment rule (2026-12-11, William's rule): the same number
paying again via QR must NEVER show "already used" for the new
payment. A payment whose deposit is already approved + verified is
spent — deposit-verify skips it and asks the reader app, which
answers with the newest payment from that number (verified) when one
arrived. It DOES show already_used when the same number did NOT pay
again. Auto keeps its TrxID rule: the same TrxID twice always shows
already_used. The deployed credit_deposit MUST flip
reader_payments.used=true — if credited payments still show
used=false, re-run the 0005b migration in the SQL Editor (it
re-applies credit_deposit with the flip). Six credited rows were
repaired by hand on 2026-12-11 (BK500205T, BK660902T, BK167801T,
BK483941T, BK842347T, BK430935T).

### reader-verify-site (Strict Verify — reader key required)

Edge Functions require the anon key in the `apikey` + `Authorization:
Bearer` headers (Supabase JWT check). Replace `<anon key>` with the
project's anon/publishable key and `<real key>` with the gateway key
from the admin Gateway page.

```bash
# Wrong key → expect 403 {"ok":false,"error":"invalid_key"}
curl -s -X POST https://tqcglkcnmusjdrtwkjvo.supabase.co/functions/v1/reader-verify-site \
  -H "Content-Type: application/json" \
  -H "apikey: <anon key>" \
  -H "Authorization: Bearer <anon key>" \
  -d '{"reader_key":"wrong-key"}'

# Correct key → expect ok:true, key_valid:true, site_name and the tables object
curl -s -X POST https://tqcglkcnmusjdrtwkjvo.supabase.co/functions/v1/reader-verify-site \
  -H "Content-Type: application/json" \
  -H "apikey: <anon key>" \
  -H "Authorization: Bearer <anon key>" \
  -d '{"reader_key":"<real key>"}'
# {"ok":true,"key_valid":true,"site_name":"Earning Platform","active":true,
#  "tables":{"reader_requests":true,"reader_payments":true,"reader_settings":true}}
```

If the correct key returns `reader_settings_missing`, the 0004 SQL
was not applied or the admin Gateway page has not synced the key yet
(generate/regenerate a key on the Gateway page, which upserts the
hash into `reader_settings`).

## What each function does

- **reader-poll** — reader app polls pending `reader_requests` (valid
  reader key only, 403 otherwise). Returns up to 20 pending requests.
- **reader-verify** — reader app answers a request (verified /
  not_found / already_used / not_matched). On verified it marks the
  reader payment used and credits the wallet through the
  `credit_deposit` RPC when `platform_settings.auto_payment` is true.
  When auto_payment is false it marks the deposit verified and leaves
  it pending for admin approval.
- **reader-ingest** — reader app sends a payment it caught. Inserts
  into `reader_payments` (sender masked, raw_text as-is). Never
  overwrites a used record.
- **reader-presence** — reader app heartbeat. Upserts
  `gateway_devices` (last_seen_at = now). This is what makes the admin
  Gateway page show the reader as Online.
- **deposit-verify** — website endpoint (user JWT required). Creates
  the deposit + `reader_requests` row on submit, polls the
  verification state, and credits the wallet atomically when the
  payment is verified (same `credit_deposit` RPC as reader-verify).
  It credits a request the author's app PATCHed directly to verified
  (it reads `reader_requests` via the service role — no trigger is
  needed for that path). Payment lookups read `reader_payments`
  first and fall back to the guide's `payments` table (the author's
  app writes there via REST; the payments → reader_payments trigger
  normally mirrors it). **Redeploy this function after 0005** so the
  fallback is live.
- **reader-verify-site** — the reader app's "Verify Site & Key"
  (guide Rule 3 Strict Verify). Validates the reader key by SHA-256
  against `gateway_config` + `reader_settings` (hash only, never
  plaintext) and reports whether `reader_requests`, `reader_payments`
  and `reader_settings` exist and are readable. Wrong key → 403
  `invalid_key`; no `reader_settings` row → 403
  `reader_settings_missing`.

## Troubleshooting

- `payments` table not found (HTTP 404) in the author's reader app —
  the 0005 SQL migration was not applied yet. The author's app does
  direct REST and its Strict Verify checks for a table literally named
  `payments`. Apply 0005 first, then tap Verify again in the app.
  (Our own Kotlin reader app does not need this table — it uses the
  Edge Functions — but the author's app does.)
- `deposit_not_found` / `function credit_deposit does not exist` —
  the 0003 SQL migration was not applied yet. Apply it first.
- `invalid_key` / `gateway_inactive` — the gateway key is wrong or
  the gateway is revoked. Generate a new key on the admin Gateway
  page and use that key in the reader app.
- `reader_settings_missing` from reader-verify-site — the 0004 SQL
  migration was not applied yet, or the admin Gateway page has not
  synced the key hash into `reader_settings`. Apply 0004 first; if it
  is applied, generate/regenerate a key on the Gateway page (it
  upserts the hash into `reader_settings`).
- `unauthorized` from deposit-verify — the website did not send a
  user session token. The user must be signed in.
- A deposit stays `pending` after the reader verified it — check
  `platform_settings.auto_payment`. When it is `false`, verified
  deposits wait for an admin approval (admin money approval is a
  separate Edge Function, not part of this deploy).

## Redeploying after a code change

Edit the file in this repo, then repeat the dashboard steps for that
function only (paste the new file contents and deploy). No SQL change
is needed unless the migration file changed.
