// Talking to /api. Errors carry the server's plain-language message.
export interface Item {
  id: string
  url: string
  title: string
  store: string | null
  imageKey: string | null
  imageUrl: string | null
  priceCents: number | null
  currency: string
  priceCheckedAt: string | null
  targetCents: number | null
  inStock: boolean | null
  rating: number | null
  kind: 'mine' | 'gift'
  giftFor: string | null
  note: string | null
  status: 'wanted' | 'bought' | 'archived'
  createdAt: string
  highCents?: number | null
  history?: { priceCents: number; checkedAt: string }[]
}

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

/** Fired when the server says the session is over, so the app can show sign-in again. */
export const SIGNED_OUT = 'shopaholic:signed-out'

async function request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  })
  const data = await response.json().catch(() => ({}))
  if (response.status === 401 && !path.startsWith('/api/auth/')) dispatchEvent(new Event(SIGNED_OUT))
  if (!response.ok) throw new ApiError(data.error ?? 'Something went wrong', response.status)
  return data as T
}

export const api = {
  requestCode: (email: string) => request('/api/auth/code', 'POST', { email }),
  verify: (email: string, code: string) => request('/api/auth/verify', 'POST', { email, code }),
  logout: () => request('/api/auth/logout', 'POST', {}),
  me: () => request<{ email: string; hasShortcutKey: boolean }>('/api/me'),
  items: () => request<{ items: Item[] }>('/api/items').then((r) => r.items),
  item: (id: string) => request<{ item: Item }>(`/api/items/${id}`).then((r) => r.item),
  save: (data: Record<string, unknown>) => request<{ item: Item; created: boolean }>('/api/items', 'POST', data),
  update: (id: string, changes: Record<string, unknown>) => request<{ item: Item }>(`/api/items/${id}`, 'PATCH', changes).then((r) => r.item),
  remove: (id: string) => request(`/api/items/${id}`, 'DELETE'),
  newShortcutKey: () => request<{ key: string }>('/api/shortcut/key', 'POST', {}).then((r) => r.key),
  revokeShortcutKey: () => request('/api/shortcut/key', 'DELETE'),
  deleteAccount: (confirm: string) => request('/api/me', 'DELETE', { confirm }),
  exportUrl: '/api/me/export',
}

/** A plain-language message for any error. */
export const messageFor = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong. Try again.')

/** Percent below the highest price seen, when the price has dropped at least 5%. */
export function saleOff(item: Item): number | null {
  if (item.priceCents === null || !item.highCents || item.highCents <= item.priceCents) return null
  const off = Math.round((1 - item.priceCents / item.highCents) * 100)
  return off >= 5 ? off : null
}

/** Whether the price is at or under the target you set. */
export const atTarget = (item: Item) => item.priceCents !== null && item.targetCents !== null && item.priceCents <= item.targetCents

/** A deal worth showing under "On sale": a price drop, or at your target price. */
export const isDeal = (item: Item) => item.status === 'wanted' && (saleOff(item) !== null || atTarget(item))

export const imageFor = (item: Item) => (item.imageKey ? `/api/items/${item.id}/image` : item.imageUrl)

export function money(cents: number | null, currency = 'USD'): string {
  if (cents === null) return ''
  const digits = cents % 100 ? 2 : 0
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(cents / 100)
  } catch {
    return `$${(cents / 100).toFixed(digits)}`
  }
}
