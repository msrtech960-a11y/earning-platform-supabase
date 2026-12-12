# REGRESSION CHECKLIST — Deposit Verification (PERMANENT)

**Run this list before EVERY deploy. A rule that was fixed once must
never break again in a later update. If any item fails, do not deploy
until it passes.**

Owner's flow (William, 2026-12-12, clarified 19:11 — READER-FIRST
QUERY): user gives TrxID + number → website **asks the Reader app**
for that TrxID (the payment does NOT need to be in our database
first; the Reader app is the source we query) → Reader looks it up
and sends back the correct TrxID + sender number + amount →
**website matches the sender against the entered number itself** →
only on a match: verify + credit Taka → only then confirm/tick
(`used=true`) back to the Reader. Wrong number: no verify, no
credit, no confirmation in the Reader — only "wrong". The query
row being visible in the Reader app is expected/correct;
confirmation/verified status appears only after credit.

## Auto payment (TrxID + number)

- [ ] Correct TrxID + correct number → verified, exact amount credited
      to wallet, Reader shows tick/approve (`used=true`) **after** credit.
- [ ] Correct TrxID + **wrong number** → shows only "wrong". No credit,
      no deposit approval, **no approve/tick in the Reader app**
      (`used` stays false). Never shows "verified" or "already used".
- [ ] **Reader-first query** (William, 2026-12-12 19:11): Verify
      immediately creates the pending deposit + reader query row
      (status `pending`, `found=false`, `used=false`) and asks the
      Reader app — no DB-first gate, no wait-for-ingest, payment
      need not be in our DB first. The query being visible in the
      Reader app is expected; **confirmation / verified / active
      status appears in the Reader only after match + credit**.
      Wrong number → Reader shows no confirmation (query closes as
      not_matched, `used` stays false). Same for QR.
- [ ] Retry Verify on an existing pending deposit → a **fresh**
      reader query is sent (re-query), unless a pending query
      <30s old already exists.
- [ ] Wrong/fake TrxID + any number → "wrong", no credit, no tick.
- [ ] Repeat the same TrxID with the **correct** number after credit →
      "already used", no second credit.
- [ ] Repeat the same TrxID with a **wrong** number after credit →
      still only "wrong" (never "already used").
- [ ] Late SMS: press Verify before the payment SMS reaches the
      server → spinner keeps polling; when the SMS lands seconds
      later and the number matches → auto-verified + credited without
      pressing Verify again.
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
- [ ] `used=true` / Reader approve tick is sent **only after** credit
      succeeds (or verified-marking when auto payment is OFF).
- [ ] Deposit-verify health checked before and after every frontend
      deploy (OPTIONS 200) and reported to William.
- [ ] Frontend/design updates never edit DepositPage logic, Edge
      Functions, the reader flow, or money paths.
