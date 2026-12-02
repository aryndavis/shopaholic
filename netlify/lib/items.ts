// Wishlist items. Every function here runs through asUser(), so Postgres only ever shows the caller's own rows.
import { asUser } from './db.ts'
import { cleanUrl, storeFromUrl, toCents, type ProductDetails } from './links.ts'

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
  rating: number | null
  kind: 'mine' | 'gift'
  giftFor: string | null
  note: string | null
  status: 'wanted' | 'bought' | 'archived'
  createdAt: string
  highCents?: number | null
  history?: { priceCents: number; checkedAt: string }[]
}

const COLUMNS = `id, url, title, store, image_key AS "imageKey", image_url AS "imageUrl", price_cents AS "priceCents", currency,
  price_checked_at AS "priceCheckedAt", rating, kind, gift_for AS "giftFor", note, status, created_at AS "createdAt"`

export class InputError extends Error {}

const text = (value: unknown, max: number): string | null => {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') throw new InputError('Expected text')
  const trimmed = value.trim()
  if (trimmed.length > max) throw new InputError(`That's too long (over ${max} characters)`)
  return trimmed || null
}

export interface SaveInput extends ProductDetails {
  url: string
  rating?: number
  kind?: 'mine' | 'gift'
  giftFor?: string
  note?: string
}

/**
 * Saves a link, or updates it if it's already on the list (same cleaned link). A price that comes with it is a
 * price check: it's recorded in the item's price history.
 */
export async function saveItem(userId: string, input: SaveInput): Promise<{ item: Item; created: boolean }> {
  const url = cleanUrl(String(input.url ?? ''))
  if (!url) throw new InputError('That doesn’t look like a web link')
  const title = text(input.title, 200) ?? storeFromUrl(url)
  const store = text(input.store, 80) ?? storeFromUrl(url)
  const priceCents = input.priceCents ?? null
  if (priceCents !== null && (!Number.isInteger(priceCents) || priceCents < 0 || priceCents > 10_000_000)) throw new InputError('That price looks off')
  const currency = (text(input.currency, 3) ?? 'USD').toUpperCase()
  const image = input.image && /^https?:\/\//.test(input.image) ? input.image.slice(0, 1000) : null
  const rating = input.rating ?? null
  if (rating !== null && (!Number.isInteger(rating) || rating < 1 || rating > 5)) throw new InputError('Rating must be 1 to 5')
  const kind = input.kind === 'gift' ? 'gift' : 'mine'
  const giftFor = kind === 'gift' ? text(input.giftFor, 80) : null
  const note = text(input.note, 2000)

  return asUser(userId, async (q) => {
    const [existing] = await q<{ id: string }>('SELECT id FROM items WHERE url = $1', [url])
    let row: Item
    if (existing) {
      ;[row] = await q<Item>(
        `UPDATE items SET
           price_cents = COALESCE($2, price_cents), currency = CASE WHEN $2::int IS NULL THEN currency ELSE $3 END,
           price_checked_at = CASE WHEN $2::int IS NULL THEN price_checked_at ELSE now() END,
           image_url = COALESCE(image_url, $4), updated_at = now()
         WHERE id = $1 RETURNING ${COLUMNS}`,
        [existing.id, priceCents, currency, image],
      )
    } else {
      ;[row] = await q<Item>(
        `INSERT INTO items (url, title, store, price_cents, currency, price_checked_at, image_url, rating, kind, gift_for, note)
         VALUES ($1, $2, $3, $4, $5, CASE WHEN $4::int IS NULL THEN NULL ELSE now() END, $6, $7, $8, $9, $10) RETURNING ${COLUMNS}`,
        [url, title, store, priceCents, currency, image, rating, kind, giftFor, note],
      )
    }
    if (priceCents !== null) await q('INSERT INTO price_history (item_id, price_cents) VALUES ($1, $2)', [row.id, priceCents])
    return { item: row, created: !existing }
  })
}

export async function listItems(userId: string): Promise<Item[]> {
  // highCents: the highest price seen, so the list can show "−15%" when the price has dropped.
  return asUser(userId, (q) =>
    q<Item>(`SELECT ${COLUMNS}, (SELECT max(h.price_cents) FROM price_history h WHERE h.item_id = items.id) AS "highCents"
             FROM items WHERE status <> 'archived' ORDER BY (status = 'bought'), rating DESC NULLS LAST, created_at DESC`),
  )
}

export async function getItem(userId: string, id: string): Promise<Item | null> {
  return asUser(userId, async (q) => {
    const [item] = await q<Item>(`SELECT ${COLUMNS} FROM items WHERE id = $1`, [id])
    if (!item) return null
    item.history = await q('SELECT price_cents AS "priceCents", checked_at AS "checkedAt" FROM price_history WHERE item_id = $1 ORDER BY checked_at', [id])
    return item
  })
}

/** Edits the fields a person can change by hand. Unknown fields are ignored. */
export async function updateItem(userId: string, id: string, changes: Record<string, unknown>): Promise<Item | null> {
  const sets: string[] = []
  const values: unknown[] = [id]
  const set = (column: string, value: unknown) => {
    values.push(value)
    sets.push(`${column} = $${values.length}`)
  }
  if ('title' in changes) {
    const title = text(changes.title, 200)
    if (!title) throw new InputError('The name can’t be blank')
    set('title', title)
  }
  if ('store' in changes) set('store', text(changes.store, 80))
  if ('note' in changes) set('note', text(changes.note, 2000))
  if ('rating' in changes) {
    const rating = changes.rating === null ? null : Number(changes.rating)
    if (rating !== null && (!Number.isInteger(rating) || rating < 1 || rating > 5)) throw new InputError('Rating must be 1 to 5')
    set('rating', rating)
  }
  if ('kind' in changes) {
    if (changes.kind !== 'mine' && changes.kind !== 'gift') throw new InputError('Pick "for me" or "gift"')
    set('kind', changes.kind)
    if (changes.kind === 'mine') set('gift_for', null)
  }
  if ('giftFor' in changes) set('gift_for', text(changes.giftFor, 80))
  if ('status' in changes) {
    if (!['wanted', 'bought', 'archived'].includes(String(changes.status))) throw new InputError('Unknown status')
    set('status', changes.status)
  }
  let price: number | null | undefined
  if ('price' in changes) {
    price = changes.price === null || changes.price === '' ? null : toCents(changes.price)
    if (price === undefined) throw new InputError('That price looks off')
    set('price_cents', price)
    if (price !== null) sets.push('price_checked_at = now()')
  }
  if (!sets.length) return getItem(userId, id)
  sets.push('updated_at = now()')
  return asUser(userId, async (q) => {
    const [item] = await q<Item>(`UPDATE items SET ${sets.join(', ')} WHERE id = $1 RETURNING ${COLUMNS}`, values)
    if (item && price != null) await q('INSERT INTO price_history (item_id, price_cents) VALUES ($1, $2)', [id, price])
    return item ?? null
  })
}

export async function setImageKey(userId: string, id: string, key: string) {
  await asUser(userId, (q) => q('UPDATE items SET image_key = $2 WHERE id = $1', [id, key]))
}

export async function deleteItem(userId: string, id: string): Promise<{ imageKey: string | null } | null> {
  const [row] = await asUser(userId, (q) => q<{ imageKey: string | null }>('DELETE FROM items WHERE id = $1 RETURNING image_key AS "imageKey"', [id]))
  return row ?? null
}
