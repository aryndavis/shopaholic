// Checking what people send. Each helper returns a clean value or throws an InputError with a plain-language
// message, which the API turns into a 400 response.

export class InputError extends Error {}

/** The most a price can be: $100,000. Keeps typos (and overflow) out of the database. */
export const MAX_PRICE_CENTS = 10_000_000

const CURRENCIES = new Set(Intl.supportedValuesOf('currency'))

/** Trimmed text up to `max` characters; blank becomes null. */
export function text(value: unknown, max: number): string | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') throw new InputError('Expected text')
  const trimmed = value.trim()
  if (trimmed.length > max) throw new InputError(`That’s too long (over ${max} characters)`)
  return trimmed || null
}

/** A price in cents: "$1,234.50", "1234.5" or 123450 (already cents when `isCents`). Blank becomes null. */
export function cents(value: unknown, { isCents = false } = {}): number | null {
  if (value === undefined || value === null || value === '') return null
  let result: number | undefined
  if (typeof value === 'number') result = isCents ? value : Math.round(value * 100)
  else if (typeof value === 'string') {
    const match = value.replace(/,/g, '').match(/\d+(?:\.\d{1,2})?/)
    result = match ? Math.round(Number(match[0]) * 100) : undefined
  }
  if (result === undefined || !Number.isInteger(result) || result < 0 || result > MAX_PRICE_CENTS) throw new InputError('That price looks off')
  return result
}

/** A 3-letter currency code that browsers can format; anything else falls back to US dollars. */
export function currency(value: unknown): string {
  const code = typeof value === 'string' ? value.trim().toUpperCase() : ''
  return CURRENCIES.has(code) ? code : 'USD'
}

export function rating(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return null
  const n = Number(value)
  if (!Number.isInteger(n) || n < 1 || n > 5) throw new InputError('Want level must be 1 to 5')
  return n
}

export function oneOf<T extends string>(value: unknown, allowed: readonly T[], message: string): T {
  if (typeof value !== 'string' || !allowed.includes(value as T)) throw new InputError(message)
  return value as T
}

/** An http(s) link, or null. Used for product photos. */
export function webUrl(value: unknown): string | null {
  const raw = text(value, 1000)
  if (!raw) return null
  try {
    const url = new URL(raw)
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.toString()
  } catch {
    // fall through
  }
  throw new InputError('That photo link doesn’t look right')
}
