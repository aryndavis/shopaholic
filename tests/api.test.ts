// Run with `npm test`. Sign-in, saving, the Shortcut and editing, through the real API against a local database.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createApi } from '../netlify/lib/api.ts'
import { invite } from '../netlify/lib/auth.ts'
import { asServer } from '../netlify/lib/db.ts'
import { startDb } from './helpers.ts'

let stop: () => Promise<void>
const sent: { email: string; code: string }[] = []
const saved: string[] = []
const deleted: string[] = []
const api = createApi({
  sendCode: async (email, code) => void sent.push({ email, code }),
  // Pretend the server could read this one page, which is in euros.
  fetchDetails: async (url) => (url.includes('euro-page') ? { title: 'Euro thing', priceCents: 4500, currency: 'EUR' } : {}),
  saveImage: async (key) => {
    saved.push(key.split('/')[1])
    return true
  },
  readImage: async () => ({ body: new TextEncoder().encode('img').buffer as ArrayBuffer, contentType: 'image/png' }),
  deleteImages: async (prefix) => void deleted.push(prefix),
  fetchRates: async () => ({ USD: 1, EUR: 0.8, GBP: 0.5 }),
  waitUntil: (p) => void p,
})

const ORIGIN = 'https://shopaholic.test'
function call(path: string, { method = 'GET', body, cookie, headers = {}, ip = '203.0.113.1' }: { method?: string; body?: unknown; cookie?: string; headers?: Record<string, string>; ip?: string } = {}) {
  return api(new Request(ORIGIN + path, {
    method,
    headers: { origin: ORIGIN, ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  }), { ip })
}

// One session per person: codes are limited to 5 an hour, so the tests don't ask for a new one every time.
const sessions = new Map<string, string>()
async function signIn(email: string, fresh = false): Promise<string> {
  if (!fresh && sessions.has(email)) return sessions.get(email)!
  await call('/api/auth/code', { method: 'POST', body: { email } })
  const code = sent.filter((s) => s.email === email).at(-1)!.code
  const response = await call('/api/auth/verify', { method: 'POST', body: { email, code } })
  assert.equal(response.status, 200)
  const cookie = response.headers.get('set-cookie')!.split(';')[0]
  sessions.set(email, cookie)
  return cookie
}

before(async () => {
  ;({ stop } = await startDb())
  await invite('Aryn@Example.com')
  await invite('friend@example.com')
})
after(() => stop())

test('only invited emails get a code, and the answer is the same either way', async () => {
  const a = await call('/api/auth/code', { method: 'POST', body: { email: 'stranger@example.com' } })
  const b = await call('/api/auth/code', { method: 'POST', body: { email: 'aryn@example.com' } })
  assert.equal(a.status, 200)
  assert.deepEqual(await a.json(), await b.json())
  assert.deepEqual(sent.map((s) => s.email), ['aryn@example.com'])
  assert.match(sent[0].code, /^\d{6}$/)
})

test('a wrong code fails, a code works once, and 25 wrong guesses from a network lock that network out', async () => {
  await signIn('friend@example.com')
  await call('/api/auth/code', { method: 'POST', body: { email: 'friend@example.com' } })
  const { code } = sent.at(-1)!
  const wrong = code === '000000' ? '111111' : '000000'
  assert.equal((await call('/api/auth/verify', { method: 'POST', body: { email: 'friend@example.com', code: wrong } })).status, 401)
  const ok = await call('/api/auth/verify', { method: 'POST', body: { email: 'friend@example.com', code } })
  assert.equal(ok.status, 200)
  assert.match(ok.headers.get('set-cookie')!, /HttpOnly; Secure; SameSite=Lax/)
  assert.equal((await call('/api/auth/verify', { method: 'POST', body: { email: 'friend@example.com', code } })).status, 401, 'used once')

  await call('/api/auth/code', { method: 'POST', body: { email: 'friend@example.com' } })
  const next = sent.at(-1)!.code
  for (let i = 0; i < 25; i++) await call('/api/auth/verify', { method: 'POST', body: { email: 'friend@example.com', code: next === '000000' ? '222222' : '000000' } })
  assert.equal((await call('/api/auth/verify', { method: 'POST', body: { email: 'friend@example.com', code: next } })).status, 401, 'locked after 25 misses')
})

test('codes are stored hashed, never in plain text', async () => {
  const rows = await asServer((q) => q<{ code_hash: string }>('SELECT code_hash FROM login_codes'))
  for (const { code_hash } of rows) assert.match(code_hash, /^[0-9a-f]{64}$/)
  const codes = new Set(sent.map((s) => s.code))
  assert.ok(!rows.some((r) => codes.has(r.code_hash)))
})

test('without a session, the wishlist is off limits', async () => {
  assert.equal((await call('/api/items')).status, 401)
  assert.equal((await call('/api/items', { cookie: 'shopaholic_session=made-up' })).status, 401)
})

test('saving a link cleans it, and saving it again is a price check, not a duplicate', async () => {
  const cookie = await signIn('aryn@example.com')
  const first = await call('/api/items', {
    method: 'POST', cookie,
    body: { url: 'https://www.etsy.com/listing/1265410048/crystal-ring?ref=sr_gallery-1-10&ga_order=most_relevant&fbclid=abc', title: 'Crystal ring', price: '34', image: 'https://img.test/ring.jpg', kind: 'gift', giftFor: 'Mom', rating: 3 },
  })
  assert.equal(first.status, 201)
  const { item } = await first.json()
  assert.equal(item.url, 'https://www.etsy.com/listing/1265410048/crystal-ring')
  assert.equal(item.priceCents, 3400)
  assert.equal(item.giftFor, 'Mom')
  assert.deepEqual(saved, [item.id], 'image copied')

  const again = await call('/api/items', { method: 'POST', cookie, body: { url: 'https://www.etsy.com/listing/1265410048/crystal-ring?utm_source=ig', price: '29.50' } })
  assert.equal(again.status, 200)
  const detail = await (await call(`/api/items/${item.id}`, { cookie })).json()
  assert.equal(detail.item.priceCents, 2950)
  assert.deepEqual(detail.item.history.map((h: { priceCents: number }) => h.priceCents), [3400, 2950])
  assert.equal((await (await call('/api/items', { cookie })).json()).items.length, 1)
})

test('another user can neither see nor touch it through the API', async () => {
  const mine = await signIn('aryn@example.com')
  const [{ id }] = (await (await call('/api/items', { cookie: mine })).json()).items
  const theirs = await signIn('friend@example.com')
  assert.deepEqual((await (await call('/api/items', { cookie: theirs })).json()).items, [])
  assert.equal((await call(`/api/items/${id}`, { cookie: theirs })).status, 404)
  assert.equal((await call(`/api/items/${id}`, { method: 'PATCH', cookie: theirs, body: { title: 'x' } })).status, 404)
  assert.equal((await call(`/api/items/${id}`, { method: 'DELETE', cookie: theirs })).status, 404)
  assert.equal((await call(`/api/items/${id}/image`, { cookie: theirs })).status, 404)
})

test('editing: rating, note, price and gift fields, with bad values explained', async () => {
  const cookie = await signIn('aryn@example.com')
  const [{ id }] = (await (await call('/api/items', { cookie })).json()).items
  const edited = await (await call(`/api/items/${id}`, { method: 'PATCH', cookie, body: { rating: 5, note: 'Lighter wash!', price: '$25' } })).json()
  assert.equal(edited.item.rating, 5)
  assert.equal(edited.item.note, 'Lighter wash!')
  assert.equal(edited.item.priceCents, 2500)
  const bad = await call(`/api/items/${id}`, { method: 'PATCH', cookie, body: { rating: 9 } })
  assert.equal(bad.status, 400)
  assert.match((await bad.json()).error, /1 to 5/)
  const mine = await (await call(`/api/items/${id}`, { method: 'PATCH', cookie, body: { kind: 'mine' } })).json()
  assert.equal(mine.item.giftFor, null)
})

test('the Shortcut saves with its own key; a revoked key stops working', async () => {
  const cookie = await signIn('aryn@example.com')
  const { key } = await (await call('/api/shortcut/key', { method: 'POST', cookie, body: {} })).json()
  assert.match(key, /^shk_/)
  const page = '<script type="application/ld+json">{"@type":"Product","name":"Arlo Jean","offers":{"@type":"Offer","price":"198.00","priceCurrency":"USD"}}</script>'
  const saveIt = () =>
    api(new Request(`${ORIGIN}/api/shortcut/save`, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'https://www.tylermcgillivary.com/products/arlo-jean?variant=6761', page }),
    }))
  const response = await saveIt()
  assert.equal(response.status, 201)
  const { item } = await response.json()
  assert.equal(item.title, 'Arlo Jean')
  assert.equal(item.priceCents, 19800)
  assert.equal(item.url, 'https://www.tylermcgillivary.com/products/arlo-jean?variant=6761', 'the size variant is kept')
  assert.equal((await (await call('/api/me', { cookie })).json()).hasShortcutKey, true)

  await call('/api/shortcut/key', { method: 'DELETE', cookie })
  assert.equal((await saveIt()).status, 401)
})

test('writes from another site are refused', async () => {
  const cookie = await signIn('aryn@example.com')
  const response = await call('/api/items', { method: 'POST', cookie, body: { url: 'https://x.test' }, headers: { origin: 'https://evil.test' } })
  assert.equal(response.status, 403)
})

test('signing out ends the session', async () => {
  const cookie = await signIn('aryn@example.com')
  sessions.delete('aryn@example.com')
  await call('/api/auth/logout', { method: 'POST', cookie, body: {} })
  assert.equal((await call('/api/items', { cookie })).status, 401)
})

test('someone flooding code requests from their network can’t lock you out', async () => {
  await invite('target@example.com')
  for (let i = 0; i < 8; i++) await call('/api/auth/code', { method: 'POST', body: { email: 'target@example.com' }, ip: '198.51.100.9' })
  const fromAttacker = sent.filter((s) => s.email === 'target@example.com').length
  assert.equal(fromAttacker, 5, 'capped per network')
  await call('/api/auth/code', { method: 'POST', body: { email: 'target@example.com' }, ip: '203.0.113.50' })
  const mine = sent.filter((s) => s.email === 'target@example.com').at(-1)!.code
  const ok = await call('/api/auth/verify', { method: 'POST', body: { email: 'target@example.com', code: mine } })
  assert.equal(ok.status, 200, 'the real person still gets in from their own network')
})

test('an earlier code still works after a newer one is requested', async () => {
  await invite('two@example.com')
  await call('/api/auth/code', { method: 'POST', body: { email: 'two@example.com' } })
  const first = sent.at(-1)!.code
  await call('/api/auth/code', { method: 'POST', body: { email: 'two@example.com' } })
  assert.equal((await call('/api/auth/verify', { method: 'POST', body: { email: 'two@example.com', code: first } })).status, 200)
})

test('foreign prices keep their currency and come with a converted price', async () => {
  const cookie = await signIn('aryn@example.com')
  const { item } = await (await call('/api/items', { method: 'POST', cookie, body: { url: 'https://shop.test/euro', title: 'Scarf', price: '40', currency: '€' } })).json()
  assert.equal(item.currency, 'EUR')
  assert.equal(item.priceCents, 4000)
  assert.equal(item.homeCents, 5000, '€40 at 0.8 per dollar is $50')
  const page = '<script type="application/ld+json">{"@type":"Product","name":"Bag","offers":{"@type":"Offer","price":"90","priceCurrency":"gbp"}}</script>'
  const { item: bag } = await (await call('/api/items', { method: 'POST', cookie, body: { url: 'https://shop.test/bag', page } })).json()
  assert.equal(bag.currency, 'GBP')
  assert.equal(bag.homeCents, 18000)
  const { item: typed } = await (await call('/api/items', { method: 'POST', cookie, body: { url: 'https://shop.test/pounds', title: 'Hat', price: '£25' } })).json()
  assert.equal(typed.currency, 'GBP', 'the symbol in a typed price counts')
  const { item: odd } = await (await call('/api/items', { method: 'POST', cookie, body: { url: 'https://shop.test/odd', title: 'Odd', price: '10', currency: 'XX' } })).json()
  assert.equal(odd.currency, null, 'an unreadable currency is unknown, never guessed')
  assert.equal(odd.homeCents, null)
  const listed = (await (await call('/api/items', { cookie })).json()).items.find((i: { id: string }) => i.id === item.id)
  assert.equal(listed.homeCents, 5000)
})

test('edits are checked: huge prices, gift fields, statuses and photo links', async () => {
  const cookie = await signIn('aryn@example.com')
  const { item } = await (await call('/api/items', { method: 'POST', cookie, body: { url: 'https://shop.test/edit-me', title: 'Edit me', kind: 'gift', giftFor: 'Mom' } })).json()
  const patch = (body: unknown) => call(`/api/items/${item.id}`, { method: 'PATCH', cookie, body })
  assert.equal((await patch({ price: '99999999999' })).status, 400)
  assert.equal((await patch({ status: ['bought'] })).status, 400)
  assert.equal((await patch({ imageUrl: 'javascript:alert(1)' })).status, 400)
  const mine = await (await patch({ kind: 'mine', giftFor: 'Mom' })).json()
  assert.equal(mine.item.giftFor, null)
  const edited = await (await patch({ title: 'Better name', store: 'Shop', target: '25', price: '30', imageUrl: 'https://img.test/new.jpg' })).json()
  assert.equal(edited.item.title, 'Better name')
  assert.equal(edited.item.targetCents, 2500)
  assert.equal(edited.item.priceCents, 3000)
  assert.ok(saved.includes(item.id), 'a new photo link is copied')
})

test('stock status from the page is kept', async () => {
  const cookie = await signIn('aryn@example.com')
  const page = '<script type="application/ld+json">{"@type":"Product","name":"Coat","offers":{"@type":"Offer","price":"500","availability":"https://schema.org/OutOfStock"}}</script>'
  const { item } = await (await call('/api/items', { method: 'POST', cookie, body: { url: 'https://shop.test/coat', page } })).json()
  assert.equal(item.inStock, false)
})

test('writes without a same-site origin are refused, including opaque ones', async () => {
  const cookie = await signIn('aryn@example.com')
  for (const origin of ['null', 'garbage']) {
    const response = await call('/api/items', { method: 'POST', cookie, body: { url: 'https://x.test' }, headers: { origin } })
    assert.equal(response.status, 403, origin)
  }
  const none = await api(new Request(`${ORIGIN}/api/items`, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: '{}' }))
  assert.equal(none.status, 403, 'no origin at all')
})

test('photos are served locked down', async () => {
  const cookie = await signIn('aryn@example.com')
  const { item } = await (await call('/api/items', { method: 'POST', cookie, body: { url: 'https://shop.test/pic', title: 'Pic', image: 'https://img.test/p.png' } })).json()
  await new Promise((r) => setTimeout(r, 20))
  const response = await call(`/api/items/${item.id}/image`, { cookie })
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
  assert.match(response.headers.get('content-security-policy')!, /sandbox/)
})

test('the database check confirms wishlists are read through the limited role', async () => {
  assert.equal((await call('/api/health')).status, 200)
})

test('people can download their data and delete their account', async () => {
  await invite('leaving@example.com')
  const cookie = await signIn('leaving@example.com')
  await call('/api/items', { method: 'POST', cookie, body: { url: 'https://shop.test/x', title: 'X', price: '10' } })
  const data = await (await call('/api/me/export', { cookie })).json()
  assert.equal(data.items.length, 1)
  assert.equal(data.items[0].history.length, 1)
  assert.equal((await call('/api/me', { method: 'DELETE', cookie, body: { confirm: 'wrong@example.com' } })).status, 400)
  assert.equal((await call('/api/me', { method: 'DELETE', cookie, body: { confirm: 'leaving@example.com' } })).status, 200)
  assert.equal((await call('/api/items', { cookie })).status, 401)
  const left = await asServer((q) => q("SELECT * FROM users WHERE email = 'leaving@example.com'"))
  assert.deepEqual(left, [])
})

test('guessing from one network can’t block the right code from another', async () => {
  await invite('guarded@example.com')
  await call('/api/auth/code', { method: 'POST', body: { email: 'guarded@example.com' }, ip: '198.51.100.77' })
  for (let i = 0; i < 30; i++) await call('/api/auth/verify', { method: 'POST', body: { email: 'guarded@example.com', code: '000001' }, ip: '198.51.100.77' })
  await call('/api/auth/code', { method: 'POST', body: { email: 'guarded@example.com' }, ip: '203.0.113.88' })
  const code = sent.filter((s) => s.email === 'guarded@example.com').at(-1)!.code
  assert.equal((await call('/api/auth/verify', { method: 'POST', body: { email: 'guarded@example.com', code }, ip: '198.51.100.77' })).status, 401, 'the guessing network is capped')
  assert.equal((await call('/api/auth/verify', { method: 'POST', body: { email: 'guarded@example.com', code }, ip: '203.0.113.88' })).status, 200, 'the real person gets in')
})

test('decimal commas and big-number currencies save correctly', async () => {
  const cookie = await signIn('aryn@example.com')
  const save = async (body: Record<string, unknown>) => (await (await call('/api/items', { method: 'POST', cookie, body })).json()).item
  assert.equal((await save({ url: 'https://shop.test/comma', title: 'Comma', price: '€40,00' })).priceCents, 4000)
  assert.equal((await save({ url: 'https://shop.test/grouped', title: 'Grouped', price: '€1.234,50' })).priceCents, 123450)
  const won = await save({ url: 'https://shop.test/won', title: 'Won', price: '₩150,000' })
  assert.equal(won.priceCents, 15000000)
  assert.equal(won.currency, 'KRW')
})

test('a typed price keeps the currency typed, not the page’s', async () => {
  const cookie = await signIn('aryn@example.com')
  const { item } = await (await call('/api/items', { method: 'POST', cookie, body: { url: 'https://shop.test/euro-page', price: '40' } })).json()
  assert.equal(item.title, 'Euro thing', 'details still come from the page')
  assert.equal(item.priceCents, 4000)
  assert.equal(item.currency, 'USD')
})

test('switching currency doesn’t fake a price drop', async () => {
  const cookie = await signIn('aryn@example.com')
  const { item } = await (await call('/api/items', { method: 'POST', cookie, body: { url: 'https://shop.test/yen', title: 'Yen', price: '15000', currency: 'JPY' } })).json()
  await call(`/api/items/${item.id}`, { method: 'PATCH', cookie, body: { price: '100' } })
  const listed = (await (await call('/api/items', { cookie })).json()).items.find((i: { id: string }) => i.id === item.id)
  assert.equal(listed.currency, 'USD')
  assert.equal(listed.highCents, 10000, 'only dollar prices count toward the high')
})

test('deleting an item or an account removes its photos by their fixed place', async () => {
  await invite('photos@example.com')
  const cookie = await signIn('photos@example.com')
  const { item } = await (await call('/api/items', { method: 'POST', cookie, body: { url: 'https://shop.test/photo', title: 'P', image: 'https://img.test/a.png' } })).json()
  await call(`/api/items/${item.id}`, { method: 'DELETE', cookie })
  assert.ok(deleted.some((key) => key.endsWith(`/${item.id}`)))
  await call('/api/me', { method: 'DELETE', cookie, body: { confirm: 'photos@example.com' } })
  assert.ok(deleted.some((key) => key.endsWith('/') && item.id), 'the whole account folder')
})
