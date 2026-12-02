// Checking what people send. Each helper returns a clean value or throws an InputError with a plain-language
// message, which the API turns into a 400 response.

export class InputError extends Error {}

/**
 * The most a price can be, in the currency's smallest units. Set by the database column's size, not by any one
 * currency, since ₩150,000 or ¥120,000 are ordinary prices.
 */
export const MAX_PRICE_UNITS = 2_000_000_000

/**
 * A price as written anywhere, in hundredths: "1,234.50", "1.234,50", "40,00", "€40", 40.5. The last "." or "," is
 * the decimal point when one or two digits follow it; otherwise "." and "," group thousands. Undefined when there's
 * no number.
 */
export function toCents(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? Math.round(value * 100) : undefined
  if (typeof value !== 'string') return undefined
  const number = value.match(/\d[\d.,\s']*/)?.[0].replace(/[\s']/g, '').replace(/[.,]+$/, '')
  if (!number) return undefined
  const point = Math.max(number.lastIndexOf('.'), number.lastIndexOf(','))
  const decimals = point >= 0 && number.length - point - 1 <= 2 ? number.slice(point + 1) : ''
  const whole = (decimals ? number.slice(0, point) : number).replace(/[.,]/g, '')
  return Number(whole) * 100 + Number(decimals.padEnd(2, '0'))
}

/** Trimmed text up to `max` characters; blank becomes null. */
export function text(value: unknown, max: number): string | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') throw new InputError('Expected text')
  const trimmed = value.trim()
  if (trimmed.length > max) throw new InputError(`That’s too long (over ${max} characters)`)
  return trimmed || null
}

/** A checked price in hundredths (see toCents), or already in hundredths when `isCents`. Blank becomes null. */
export function cents(value: unknown, { isCents = false } = {}): number | null {
  if (value === undefined || value === null || value === '') return null
  const result = isCents && typeof value === 'number' ? value : toCents(value)
  if (result === undefined || !Number.isInteger(result) || result < 0 || result > MAX_PRICE_UNITS) throw new InputError('That price looks off')
  return result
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
