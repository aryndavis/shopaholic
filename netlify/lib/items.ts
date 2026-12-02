// Wishlist items. Every function here runs through asUser(), so Postgres only ever shows the caller's own rows.
import { asUser } from './db.ts'
import { HOME, readCurrency } from './currency.ts'
import { cleanUrl, storeFromUrl, type ProductDetails } from './links.ts'
import * as check from './validate.ts'

export type Kind = 'mine' | 'gift'
export type Status = 'wanted' | 'bought' | 'archived'

export interface Item {
  id: string
  url: string
  title: string
  store: string | null
  imageKey: string | null
  imageUrl: string | null
  priceCents: number | null
  /** The store's currency, or null when it couldn't be told. */
  currency: string | null
  priceCheckedAt: string | null
  targetCents: number | null
  inStock: boolean | null
  rating: number | null
  kind: Kind
  giftFor: string | null
  note: string | null
  status: Status
  createdAt: string
  /** The highest price seen (list only), so the app can show a drop. */
  highCents?: number | null
  /** Every price check, oldest first (single item only). */
  history?: { priceCents: number; checkedAt: string }[]
  /** The price in the home currency with today's rate, added by the API when it can be converted. */
  homeCents?: number | null
}

const COLUMNS = `id, url, title, store, image_key AS "imageKey", image_url AS "imageUrl", price_cents AS "priceCents", currency,
  price_checked_at AS "priceCheckedAt", target_cents AS "targetCents", in_stock AS "inStock", rating, kind,
  gift_for AS "giftFor", note, status, created_at AS "createdAt"`

export interface SaveInput extends ProductDetails {
  url: string
  rating?: unknown
  kind?: unknown
  giftFor?: unknown
  note?: unknown
}

/**
 * Saves a link, or updates it if it's already on the list (same cleaned link). A price that comes with it is a
 * price check: it's recorded in the item's price history, along with whether it's in stock.
 */
export async function saveItem(userId: string, input: SaveInput): Promise<{ item: Item; created: boolean }> {
  const url = cleanUrl(String(input.url ?? ''))
  if (!url) throw new check.InputError('That doesn’t look like a web link')
  const price = check.cents(input.priceCents, { isCents: true })
  const fields = {
    title: check.text(input.title, 200) ?? storeFromUrl(url),
    store: check.text(input.store, 80) ?? storeFromUrl(url),
    // Unstated currency means the home currency; stated but unreadable means unknown, never a guess.
    currency: input.currency === undefined ? HOME : readCurrency(input.currency),
    image: input.image ? safeImageUrl(input.image) : null,
    inStock: typeof input.inStock === 'boolean' ? input.inStock : null,
    rating: check.rating(input.rating),
    kind: input.kind === 'gift' ? 'gift' : 'mine',
    note: check.text(input.note, 2000),
  }
  const giftFor = fields.kind === 'gift' ? check.text(input.giftFor, 80) : null

  return asUser(userId, async (q) => {
    const [existing] = await q<{ id: string }>('SELECT id FROM items WHERE url = $1', [url])
    const [item] = existing
      ? await q<Item>(
          `UPDATE items SET
             price_cents = COALESCE($2, price_cents),
             currency = CASE WHEN $2::int IS NULL THEN currency ELSE $3 END,
             price_checked_at = CASE WHEN $2::int IS NULL THEN price_checked_at ELSE now() END,
             in_stock = COALESCE($4, in_stock),
             image_url = COALESCE(image_url, $5),
             updated_at = now()
           WHERE id = $1 RETURNING ${COLUMNS}`,
          [existing.id, price, fields.currency, fields.inStock, fields.image],
        )
      : await q<Item>(
          `INSERT INTO items (url, title, store, price_cents, currency, price_checked_at, in_stock, image_url, rating, kind, gift_for, note)
           VALUES ($1, $2, $3, $4, $5, CASE WHEN $4::int IS NULL THEN NULL ELSE now() END, $6, $7, $8, $9, $10, $11)
           RETURNING ${COLUMNS}`,
          [url, fields.title, fields.store, price, fields.currency, fields.inStock, fields.image, fields.rating, fields.kind, giftFor, fields.note],
        )
    if (price !== null) await q('INSERT INTO price_history (item_id, price_cents, currency) VALUES ($1, $2, $3)', [item.id, price, item.currency])
    return { item, created: !existing }
  })
}

// The highest price seen in the item's current currency, so a drop is never a currency change in disguise.
const HIGH = `(SELECT max(h.price_cents) FROM price_history h WHERE h.item_id = items.id AND h.currency IS NOT DISTINCT FROM items.currency) AS "highCents"`

/** Everything except removed items, best first; bought items sink to the bottom. */
export async function listItems(userId: string): Promise<Item[]> {
  return asUser(userId, (q) => q<Item>(`SELECT ${COLUMNS}, ${HIGH} FROM items WHERE status <> 'archived' ORDER BY (status = 'bought'), rating DESC NULLS LAST, created_at DESC`))
}

export async function getItem(userId: string, id: string): Promise<Item | null> {
  return asUser(userId, async (q) => {
    const [item] = await q<Item>(`SELECT ${COLUMNS}, ${HIGH} FROM items WHERE id = $1`, [id])
    if (!item) return null
    item.history = await q('SELECT price_cents AS "priceCents", checked_at AS "checkedAt" FROM price_history WHERE item_id = $1 ORDER BY checked_at', [id])
    return item
  })
}

/**
 * The fields a person can edit by hand, each turned into a column and a checked value. Fields that aren't sent are
 * left alone; unknown fields are ignored.
 */
const EDITABLE: Record<string, (value: unknown, all: Record<string, unknown>) => [column: string, value: unknown][]> = {
  title: (v) => {
    const title = check.text(v, 200)
    if (!title) throw new check.InputError('The name can’t be blank')
    return [['title', title]]
  },
  store: (v) => [['store', check.text(v, 80)]],
  note: (v) => [['note', check.text(v, 2000)]],
  rating: (v) => [['rating', check.rating(v)]],
  // A price typed by hand is in the home currency.
  price: (v) => [['price_cents', check.cents(v)], ['currency', HOME]],
  target: (v) => [['target_cents', check.cents(v)]],
  imageUrl: (v) => [['image_url', check.webUrl(v)], ['image_key', null]],
  status: (v) => [['status', check.oneOf<Status>(v, ['wanted', 'bought', 'archived'], 'Unknown status')]],
  kind: (v) => {
    const kind = check.oneOf<Kind>(v, ['mine', 'gift'], 'Pick “for me” or “gift”')
    return kind === 'mine' ? [['kind', kind], ['gift_for', null]] : [['kind', kind]]
  },
  // Ignored when the same edit also makes it "for me", which clears it.
  giftFor: (v, all) => (all.kind === 'mine' ? [] : [['gift_for', check.text(v, 80)]]),
}

export interface UpdateResult {
  item: Item
  /** Set when the photo link changed, so the caller can copy the new photo. */
  newImage: boolean
}

export async function updateItem(userId: string, id: string, changes: Record<string, unknown>): Promise<UpdateResult | null> {
  const sets: [string, unknown][] = Object.keys(changes).filter((key) => key in EDITABLE).flatMap((key) => EDITABLE[key](changes[key], changes))
  const price = sets.find(([column]) => column === 'price_cents')?.[1] as number | null | undefined
  if (!sets.length) {
    const item = await getItem(userId, id)
    return item && { item, newImage: false }
  }

  const assignments = sets.map(([column], i) => `${column} = $${i + 2}`)
  if (price !== undefined && price !== null) assignments.push('price_checked_at = now()')
  assignments.push('updated_at = now()')
  return asUser(userId, async (q) => {
    const [item] = await q<Item>(`UPDATE items SET ${assignments.join(', ')} WHERE id = $1 RETURNING ${COLUMNS}`, [id, ...sets.map(([, value]) => value)])
    if (!item) return null
    if (price !== undefined && price !== null) await q('INSERT INTO price_history (item_id, price_cents, currency) VALUES ($1, $2, $3)', [id, price, item.currency])
    return { item, newImage: 'imageUrl' in changes && Boolean(item.imageUrl) }
  })
}

/** Where an item's photo is stored. Fixed per item, so a photo can always be found and deleted. */
export const photoKey = (userId: string, itemId: string) => `${userId}/${itemId}`

/** Records that the photo was copied. False when the item was deleted meanwhile, so the copy can be removed. */
export async function setImageKey(userId: string, id: string, key: string): Promise<boolean> {
  const rows = await asUser(userId, (q) => q('UPDATE items SET image_key = $2 WHERE id = $1 RETURNING id', [id, key]))
  return rows.length > 0
}

/** Deletes an item. True when it existed. */
export async function deleteItem(userId: string, id: string): Promise<boolean> {
  const rows = await asUser(userId, (q) => q('DELETE FROM items WHERE id = $1 RETURNING id', [id]))
  return rows.length > 0
}

/** Everything a person has saved, for "Download my data". */
export async function exportItems(userId: string) {
  return asUser(userId, async (q) => {
    const items = await q<Item>(`SELECT ${COLUMNS} FROM items ORDER BY created_at`)
    const history = await q<{ itemId: string; priceCents: number; checkedAt: string }>(
      'SELECT item_id AS "itemId", price_cents AS "priceCents", checked_at AS "checkedAt" FROM price_history ORDER BY checked_at',
    )
    return items.map((item) => ({ ...item, imageKey: undefined, history: history.filter((h) => h.itemId === item.id).map(({ itemId: _, ...h }) => h) }))
  })
}

function safeImageUrl(value: unknown): string | null {
  try {
    return check.webUrl(value)
  } catch {
    return null
  }
}
