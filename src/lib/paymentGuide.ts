// Bengali payment guideline templates (William 2026-12-13).
// Admin picks a method type -> description auto-generates (editable).
// User detail page shows the stored description, else this built-in guide.
export type MethodType = 'bKash' | 'Nagad' | 'Rocket' | 'Upay' | 'Binance' | 'QR'

export const METHOD_TYPES: { type: MethodType; kind: 'auto' | 'qr' | 'binance'; currency: string }[] = [
  { type: 'bKash', kind: 'auto', currency: 'BDT' },
  { type: 'Nagad', kind: 'auto', currency: 'BDT' },
  { type: 'Rocket', kind: 'auto', currency: 'BDT' },
  { type: 'Upay', kind: 'auto', currency: 'BDT' },
  { type: 'Binance', kind: 'binance', currency: 'USDT' },
  { type: 'QR', kind: 'qr', currency: 'BDT' },
]

export function isBinance(name: string): boolean {
  return /binance/i.test(name)
}

/** Display currency for a gateway method: Binance / USD / USDT -> USD, else BDT. */
export function methodCurrency(name: string, currency?: string | null): 'BDT' | 'USD' {
  const c = (currency ?? '').trim().toUpperCase()
  return isBinance(name) || c === 'USD' || c === 'USDT' || c === '$' ? 'USD' : 'BDT'
}

// Binance-style gold icon in payment-icons storage (William 2026-12-14).
// Used as fallback whenever a Binance method has no icon set yet.
export const BINANCE_ICON_URL =
  'https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/payment-icons/icons/binance.png'

export function bengaliGuide(type: string, number?: string | null): string {
  const num = number?.trim() ? ` (${number.trim()})` : ''
  if (isBinance(type)) {
    return [
      'Binance অ্যাপ খুলুন এবং Wallet থেকে Send / Pay অপশনে যান।',
      `উপরে দেওয়া Binance UID${num}-তে আপনার পছন্দের পরিমাণ USDT পাঠান।`,
      'পেমেন্ট সম্পন্ন হলে Transaction ID (TxID) কপি করুন।',
      'এই পেজে শুধু Transaction ID বসিয়ে Verify চাপুন — নম্বর লাগবে না, টাকা স্বয়ংক্রিয়ভাবে যোগ হয়ে যাবে।',
    ].join('\n')
  }
  if (/qr/i.test(type)) {
    return [
      'যেকোনো পেমেন্ট অ্যাপ (bKash / Nagad / ব্যাংক অ্যাপ) খুলে Scan QR অপশনে যান।',
      'উপরে দেওয়া QR কোডটি স্ক্যান করে পেমেন্ট সম্পন্ন করুন।',
      'এই পেজে ফিরে এসে যে নম্বর থেকে পেমেন্ট করেছেন, সেই নম্বরটি বসান।',
      'Verify চাপুন — টাকা স্বয়ংক্রিয়ভাবে আপনার ব্যালেন্সে যোগ হয়ে যাবে।',
    ].join('\n')
  }
  return [
    `${type} অ্যাপ খুলুন এবং Send Money অপশনে যান।`,
    `উপরে দেওয়া নম্বরে${num} আপনার পছন্দের পরিমাণ টাকা পাঠান।`,
    'পেমেন্ট সম্পন্ন হলে কনফার্মেশন মেসেজ থেকে TrxID কপি করুন।',
    'এই পেজে TrxID এবং আপনার নিজের নম্বর বসিয়ে Verify চাপুন — টাকা স্বয়ংক্রিয়ভাবে যোগ হয়ে যাবে।',
  ].join('\n')
}
