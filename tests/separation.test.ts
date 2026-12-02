// Run with `npm test`. Proves one user can never see or change another user's wishlist, at the database level.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { asServer, asUser } from '../netlify/lib/db.ts'
import { startDb } from './helpers.ts'

let stop: () => Promise<void>
let alice: string
let bob: string
let aliceItem: string

before(async () => {
  ;({ stop } = await startDb())
  ;[alice, bob] = await asServer(async (q) => {
    const a = await q<{ id: string }>("INSERT INTO users (email) VALUES ('alice@example.com') RETURNING id")
    const b = await q<{ id: string }>("INSERT INTO users (email) VALUES ('bob@example.com') RETURNING id")
    return [a[0].id, b[0].id]
  })
  aliceItem = await asUser(alice, async (q) => {
    const [row] = await q<{ id: string }>("INSERT INTO items (url, title, price_cents) VALUES ('https://shop.test/a', 'Arlo Jean', 19800) RETURNING id")
    await q('INSERT INTO price_history (item_id, price_cents) VALUES ($1, 19800)', [row.id])
    return row.id
  })
})
after(() => stop())

test('a user sees their own items', async () => {
  const rows = await asUser(alice, (q) => q('SELECT title FROM items'))
  assert.deepEqual(rows, [{ title: 'Arlo Jean' }])
})

test('another user sees nothing, even with no WHERE clause', async () => {
  assert.deepEqual(await asUser(bob, (q) => q('SELECT * FROM items')), [])
  assert.deepEqual(await asUser(bob, (q) => q('SELECT * FROM price_history')), [])
})

test('another user cannot change or delete the item', async () => {
  const updated = await asUser(bob, (q) => q("UPDATE items SET title = 'mine now' WHERE id = $1 RETURNING id", [aliceItem]))
  const deleted = await asUser(bob, (q) => q('DELETE FROM items WHERE id = $1 RETURNING id', [aliceItem]))
  assert.deepEqual(updated, [])
  assert.deepEqual(deleted, [])
  const [row] = await asUser(alice, (q) => q<{ title: string }>('SELECT title FROM items WHERE id = $1', [aliceItem]))
  assert.equal(row.title, 'Arlo Jean')
})

test('a user cannot create rows for someone else, or add price history to their item', async () => {
  await assert.rejects(asUser(bob, (q) => q("INSERT INTO items (user_id, url, title) VALUES ($1, 'https://x.test', 'sneaky')", [alice])))
  await assert.rejects(asUser(bob, (q) => q('INSERT INTO price_history (item_id, price_cents) VALUES ($1, 1)', [aliceItem])))
  await assert.rejects(asUser(bob, (q) => q('UPDATE items SET user_id = $1', [bob])).then(() => asUser(alice, (q) => q("UPDATE items SET user_id = $1 WHERE id = $2", [bob, aliceItem]))))
})

test('the app role cannot read sign-in tables at all', async () => {
  for (const table of ['users', 'login_codes', 'sessions', 'shortcut_keys']) {
    await assert.rejects(asUser(alice, (q) => q(`SELECT * FROM ${table}`)), table)
  }
})

test('without a signed-in user, nothing is visible', async () => {
  const rows = await asServer(async (q) => {
    await q('SET LOCAL ROLE shopper')
    return q('SELECT * FROM items')
  })
  assert.deepEqual(rows, [])
})

// The server's own connection is not checked here: the local test database runs as a Postgres superuser, and
// superusers skip Row Level Security by design. Wishlist code only ever uses asUser(), which switches to `shopper`.
