# REGRESSION CHECKLIST — Deposit Verification (PERMANENT)

**Run this list before EVERY deploy. A rule that was fixed once must
never break again in a later update. If any item fails, do not deploy
until it passes.**

Owner's flow (William, 2026-12-12): user gives TrxID + number →
website asks the Reader app for that TrxID's sender number → Reader
returns it → **website matches the numbers itself** → only on a match:
verify + credit Taka → only then the tick/approve (`used=true`) so the
Reader accepts the payment as spent. Wrong number: no verify, no
credit, no approve tick in the Reader — only "wrong".

## Auto payment (TrxID + number)

- [ ] Correct TrxID + correct number → verified, exact amount credited
      to wallet, Reader shows tick/approve (`used=true`) **after** credit.
- [ ] Correct TrxID + **wrong number** → shows only "wrong". No credit,
      no deposit approval, **no approve/tick in the Reader app**
      (`used` stays false). Never shows "verified" or "already used".
- [ ] **No confirmation before verify** (William, 2026-12-12): wrong
      number → the Reader app / database shows NO confirmation at all
      (no reader request created when the payment SMS lands within
      the ~6s wait and the sender mismatches). Confirmation /
      verified / active status appears in the Reader **only after**
      match + credit. Same for QR.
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
