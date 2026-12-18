// ---------------------------------------------------------------------------
// Display currency (William 2026-12-15): Account page has a Tk / USD
// switch. Balances and rewards are DISPLAYED converted at the admin
// rate (platform_settings 'usd_display_rate', e.g. 1 USD = 127 Tk).
// The real balance always stays in Taka — this never moves money,
// changes a reward, or touches deposit/withdraw amounts. The choice
// is remembered on this device.
// ---------------------------------------------------------------------------
import { supabase } from './supabase'

export type DisplayCurrency = 'Tk' | 'USD'

const CURRENCY_KEY = 'tazup_currency'
const RATE_KEY = 'tazup_usd_display_rate'
export const DEFAULT_USD_RATE = 127

function readCurrency(): DisplayCurrency {
  try {
    return localStorage.getItem(CURRENCY_KEY) === 'USD' ? 'USD' : 'Tk'
  } catch {
    return 'Tk'
  }
}

function readRate(): number {
  try {
    const v = Number(localStorage.getItem(RATE_KEY))
    return Number.isFinite(v) && v > 0 ? v : DEFAULT_USD_RATE
  } catch {
    return DEFAULT_USD_RATE
  }
}

let currency: DisplayCurrency = readCurrency()
let usdRate: number = readRate()

export function getDisplayCurrency(): DisplayCurrency {
  return currency
}

export function getUsdRate(): number {
  return usdRate
}

export function setDisplayCurrency(next: DisplayCurrency) {
  currency = next
  try {
    localStorage.setItem(CURRENCY_KEY, next)
  } catch {
    // storage unavailable — switch still applies for this session
  }
  window.dispatchEvent(new CustomEvent('tazup-currency', { detail: next }))
}

/** Fetch the admin display rate once at startup (cached for next time). */
export async function initCurrencyRate() {
  try {
    const { data } = await supabase
      .from('platform_settings')
      .select('value')
      .eq('key', 'usd_display_rate')
      .maybeSingle()
    const v = Number(data?.value)
    if (Number.isFinite(v) && v > 0 && v !== usdRate) {
      usdRate = v
      try {
        localStorage.setItem(RATE_KEY, String(v))
      } catch {
        // ignore
      }
      window.dispatchEvent(new CustomEvent('tazup-currency', { detail: currency }))
    }
  } catch {
    // offline / not set yet — keep cached or default rate
  }
}

/**
 * Format a Taka amount in the chosen display currency.
 * Tk: always 3 decimals (0.555 Tk, 5.000 Tk).
 * USD: converted at the admin rate; small rewards keep enough
 * decimals to stay visible (0.555 Tk at 127 = $0.00437).
 */
export function formatMoney(taka: number): string {
  if (currency === 'USD' && usdRate > 0) {
    const usd = taka / usdRate
    const abs = Math.abs(usd)
    const digits = abs === 0 || abs >= 0.1 ? 3 : abs >= 0.01 ? 4 : 5
    return `$${usd.toLocaleString('en-US', {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    })}`
  }
  const rounded = Math.round(taka * 1000) / 1000
  return `${rounded.toLocaleString('en-US', {
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
  })} Tk`
}

/**
 * Deposit amounts (William 2026-12-18): never show .000 — trim trailing
 * zeros (500 Tk, 450.5 Tk). Real decimals still show (450.555 Tk).
 * Rewards keep formatMoney's 3 decimals. USD display also trims.
 */
export function formatDepositMoney(taka: number): string {
  if (currency === 'USD' && usdRate > 0) {
    const usd = taka / usdRate
    const abs = Math.abs(usd)
    const digits = abs === 0 || abs >= 0.1 ? 3 : abs >= 0.01 ? 4 : 5
    return `$${usd.toLocaleString('en-US', {
      minimumFractionDigits: 0,
      maximumFractionDigits: digits,
    })}`
  }
  const rounded = Math.round(taka * 1000) / 1000
  return `${rounded.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3,
  })} Tk`
}
