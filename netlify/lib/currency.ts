// Currencies: reading them from what stores write, and converting prices to the home currency with today's rates.
// Items keep the store's real price and currency; conversion happens when they're shown, so it never goes stale.
import { asServer } from './db.ts'

/** Everyone's prices are shown in this currency (a per-person setting can come later). */
export const HOME = 'USD'

const CODES = new Set(Intl.supportedValuesOf('currency'))

// Symbols that name exactly one currency. Longest first, so "US$" wins over "$". Symbols several currencies share
// ("kr", "¥") aren't here: they stay unknown unless the store also gives a code.
const SYMBOLS: [symbol: string, code: string][] = [
  ['US$', 'USD'], ['CA$', 'CAD'], ['C$', 'CAD'], ['A$', 'AUD'], ['AU$', 'AUD'], ['NZ$', 'NZD'], ['HK$', 'HKD'], ['S$', 'SGD'],
  ['R$', 'BRL'], ['MX$', 'MXN'], ['€', 'EUR'], ['£', 'GBP'], ['₹', 'INR'], ['₩', 'KRW'], ['₺', 'TRY'], ['₽', 'RUB'],
  ['₪', 'ILS'], ['₱', 'PHP'], ['฿', 'THB'], ['₫', 'VND'], ['zł', 'PLN'], ['CHF', 'CHF'],
].sort((a, b) => b[0].length - a[0].length) as [string, string][]

/**
 * The currency a store meant: a 3-letter code ("eur"), or a symbol on its own or in a price ("€", "US$ 40").
 * A bare "$" means the home currency, since that's what it means to the people using this app. Returns null when it
 * can't tell, so a price is never labeled with the wrong currency.
 */
export function readCurrency(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null
  const code = value.trim().toUpperCase()
  if (CODES.has(code)) return code
  const symbol = SYMBOLS.find(([s]) => value.includes(s))
  if (symbol) return symbol[1]
  return /^\s*\$|\$\s*$/.test(value) && !/[A-Z]{1,3}\$/i.test(value) ? HOME : null
}

/** How many of each currency one US dollar buys, e.g. { EUR: 0.92 }. */
export type Rates = Record<string, number>

const DAY_MS = 24 * 60 * 60 * 1000
const RETRY_MS = 10 * 60 * 1000
let lastFailure = 0

/**
 * Today's rates. Fetched at most once a day and kept in the database; if a fresh fetch fails, yesterday's rates
 * are used, and with none at all prices simply show in their own currency.
 */
export async function getRates(fetchRates: () => Promise<Rates>): Promise<Rates | null> {
  const [cached] = await asServer((q) => q<{ per_usd: Rates; fetched_at: Date }>('SELECT per_usd, fetched_at FROM exchange_rates WHERE id = 1'))
  if (cached && Date.now() - new Date(cached.fetched_at).getTime() < DAY_MS) return cached.per_usd
  // After a failed fetch, wait a while before trying again instead of slowing every request.
  if (Date.now() - lastFailure < RETRY_MS) return cached?.per_usd ?? null
  try {
    const rates = await fetchRates()
    if (!rates.USD || !rates.EUR) throw new Error('Unexpected rates')
    await asServer((q) =>
      q('INSERT INTO exchange_rates (id, per_usd, fetched_at) VALUES (1, $1, now()) ON CONFLICT (id) DO UPDATE SET per_usd = $1, fetched_at = now()', [JSON.stringify(rates)]),
    )
    return rates
  } catch (error) {
    console.error('exchange rates unavailable', error)
    lastFailure = Date.now()
    return cached?.per_usd ?? null
  }
}

/** A price in the home currency, or null when it can't be converted (unknown currency, or no rate for it). */
export function toHome(cents: number | null, currency: string | null, rates: Rates | null): number | null {
  if (cents === null || !currency) return null
  if (currency === HOME) return cents
  const perUsd = rates?.[currency]
  const homePerUsd = rates?.[HOME] ?? 1
  return perUsd ? Math.round((cents / perUsd) * homePerUsd) : null
}
