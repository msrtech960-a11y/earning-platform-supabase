// Default policy texts (written by Muse, editable in Admin → Policies).
// Stored override keys in platform_settings: policy_privacy / policy_terms /
// policy_refund. Format: "## Heading" lines start a section.
export type PolicyKind = 'privacy' | 'terms' | 'refund'

export const POLICY_KEYS: Record<PolicyKind, string> = {
  privacy: 'policy_privacy',
  terms: 'policy_terms',
  refund: 'policy_refund',
}

export const DEFAULT_POLICIES: Record<PolicyKind, string> = {
  privacy: `## What we collect
Account details (name and email), wallet balances and your transaction ledger, deposit and withdrawal records (payment method, masked sender number — first 3 and last 4 digits only — and transaction ID), task and video submissions with proof images, referral activity, and support tickets.

## How it is used
To run your account, verify payments automatically, credit earnings after publisher approval, process withdrawals, prevent fraud and abuse, and improve the service. We never sell your personal data.

## Proof images
Proof screenshots are compressed before upload, shown only to the publisher of that task or campaign, and deleted after approval. Rejected proof is kept so the publisher can review it.

## Payments
Deposit verification matches your transaction ID and number against the payment record received by our reader system. Binance deposits are matched by transaction ID only. Your full payment number is never shown publicly.

## Security
Passwords are stored securely by the authentication service and are never visible to the platform. Balances can only move on the server — no user can edit a balance from the app or website.

## Ads
The Android app may show ads from advertising partners (such as Unity Ads or Google AdMob). Ad partners may collect device identifiers as described in their own privacy policies.

## Your choices
You can update your profile and avatar in Account. Contact support to ask about your data or to close your account.`,
  terms: `## Using TazUp
TazUp lets workers earn Taka by completing tasks and video campaigns, and lets publishers promote their content. You must provide accurate account information and keep your login safe. One person, one account.

## Earning rules
A worker is paid only after the publisher approves the submitted proof. You can never complete or earn from your own task or campaign. Fake, copied or misleading proof can be rejected and may lead to account suspension.

## Balances
Deposits go to your Deposit balance and are used for campaigns, tasks and verification. Earnings go to your Earning balance and can be withdrawn. The two balances cannot be mixed, and Deposit balance cannot be withdrawn as earnings.

## Publishers
Campaign and task rewards are paid from the publisher Deposit balance when a submission is approved. Publishers must give clear, honest instructions and review submissions fairly and on time.

## Referrals
Referral commission is paid by the platform on verified deposits of people you invite. Abusing referrals with fake accounts will result in suspension and loss of commission.

## Abuse
Multiple accounts, automated fake activity, VPN misuse against a campaign's stated rules, or attempts to manipulate balances will result in suspension and loss of earnings.

## Changes
We may update these terms and the app features over time. Continued use of TazUp means you accept the current terms.`,
  refund: `## Deposits
A deposit is credited automatically when the payment record matches your transaction ID and number (Binance: transaction ID only). If you sent a payment but it was not credited, contact support with the transaction ID and we will check it.

## Refunds
Unused Deposit balance may be reviewed for refund to the original payment method on request, after checking for abuse. Amounts already spent on campaigns, tasks or verification are not refundable.

## Withdrawals
Withdrawals are paid from your Earning balance to your chosen method (bKash, Nagad or Binance). Make sure your number or Binance UID is correct — payments sent to a wrong number or UID cannot be recovered.

## Processing
Withdrawal requests are reviewed before payment. Requests above your balance, or from suspended accounts, will not be paid. Processing time may vary depending on the payment method.

## Wrong payments
If you deposit to a wrong number or UID that does not belong to TazUp, we cannot recover that payment. Always copy the number or UID from the payment page before sending.`,
}

export function parsePolicy(text: string): { h: string; p: string }[] {
  const sections: { h: string; p: string }[] = []
  let current: { h: string; p: string } | null = null
  for (const line of text.split('\n')) {
    if (line.startsWith('## ')) {
      if (current) sections.push(current)
      current = { h: line.slice(3).trim(), p: '' }
    } else if (current) {
      current.p += (current.p ? '\n' : '') + line
    } else if (line.trim()) {
      current = { h: '', p: line }
    }
  }
  if (current) sections.push(current)
  return sections.map((s) => ({ h: s.h, p: s.p.trim() })).filter((s) => s.h || s.p)
}
