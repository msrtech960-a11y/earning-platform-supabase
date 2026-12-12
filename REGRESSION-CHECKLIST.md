# REGRESSION CHECKLIST — Deposit Verification (PERMANENT)

**Run this list before EVERY deploy. A rule that was fixed once must
never break again in a later update. If any item fails, do not deploy
until it passes.**

Owner's flow (William, FINAL RULE 2026-12-12 19:50 —
**DB-VERIFY-FIRST**, overrides the 19:11 reader-first rule):
**NOTHING is sent to the Reader app until verification succeeds
here.** Wrong transaction/number must never reach the Reader (it
was showing verified for wrong transactions because query rows
reached it). User gives TrxID + number → website verifies HERE
from the ingested payment SMS (`reader_payments` / `payments`),
matching the sender itself → match + unused: verify + credit Taka
→ **only then** a `reader_requests` row is created with status
`verified`, `found=true`, `used=true` as the accept signal to the
Reader, and the payment row is marked used. Sender mismatch →
"wrong", no reader row ever. SMS not ingested yet → pending
while the website polls (90s); still nothing after 90 seconds →
"wrong". QR: same, newest unused payment by phone from the DB,
signed poll token instead of any DB row; spent never re-verifies.

## Auto payment (TrxID + number)

- [ ] Correct TrxID + correct number → verified, exact amount credited
      to wallet, Reader shows tick/approve (`used=true`) **after** credit.
- [ ] Correct TrxID + **wrong number** → shows only "wrong". No credit,
      no deposit approval, **no approve/tick in the Reader app**
      (`used` stays false). Never shows "verified" or "already used".
- [ ] **Nothing to Reader before verify+credit** (William, FINAL
      RULE 2026-12-12 19:50): Verify creates NO reader_requests
      row and sends nothing to the Reader app. The ONLY reader row
      ever created is the accept signal (`verified`/`found`/
      `used=true`) **after** match + credit. Wrong transaction or
      wrong number → Reader app/database shows **nothing at all**.
      Same for QR (signed poll token, no placeholder deposit).
- [ ] Retry Verify on an existing pending deposit → entered
      number updated, 90s window restarts, DB verify re-runs —
      still no reader row unless it credits.
- [ ] Wrong/fake TrxID + any number → "wrong", no credit, no tick.
- [ ] Repeat the same TrxID with the **correct** number after credit →
      "already used", no second credit.
- [ ] Repeat the same TrxID with a **wrong** number after credit →
      still only "wrong" (never "already used").
- [ ] Late SMS: press Verify before the payment SMS reaches the
      server → spinner keeps polling up to 90s; when the SMS lands
      and the number matches → auto-verified + credited without
      pressing Verify again. No SMS within 90s → "wrong".
- [ ] Late SMS with wrong number → "wrong", no credit, no tick.
- [ ] Small amounts (0.10 Tk, 1.00 Tk) credit the exact amount.

## QR payment (number only, no TrxID)

- [ ] New QR payment + full correct 11-digit number → verified,
      credited, tick in Reader after credit.
- [ ] Verify again with the same number but **no new payment** → no
      second credit (already used / wrong). A credited payment never
      verifies again.
- [ ] Second **new** QR payment from the same number → verifies and
      credits the new amount (never blocked as "already used").
- [ ] QR with a wrong number → "wrong", no credit, no tick.
- [ ] QR late SMS (verify pressed before SMS arrives) → auto-credit
      when it lands and matches.

## Standing rules

- [ ] Auto payment ON: verified deposits credit automatically, no
      admin Accept, no manual deposit option anywhere.
- [ ] `used=true` / Reader accept signal is created **only after**
      credit succeeds (or verified-marking when auto payment is
      OFF). No reader row of any kind exists before that moment.
- [ ] Deposit-verify health checked before and after every frontend
      deploy (OPTIONS 200) and reported to William.
- [ ] Frontend/design updates never edit DepositPage logic, Edge
      Functions, the reader flow, or money paths.
