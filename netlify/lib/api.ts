// The /api/* routes. Kept free of Netlify specifics (outside services come in through `deps`) so tests can call it
// directly. Reading order: helpers, then createApi() with its routes grouped by who may call them.
import * as auth from './auth.ts'
import { getRates, HOME, readCurrency, toHome, type Rates } from './currency.ts'
import { checkDatabase } from './db.ts'
import { IMAGE_HEADERS } from './images.ts'
import * as items from './items.ts'
import { parseProductPage, type ProductDetails } from './links.ts'
import { InputError, toCents } from './validate.ts'

export interface Deps {
  sendCode(email: string, code: string): Promise<void>
  /** Best-effort read of a product page from the server (most big stores block this; see ROADMAP). */
  fetchDetails(url: string): Promise<ProductDetails>
  /** Copies a photo into storage at `key` so it keeps working if the store changes its page. False if it isn't one. */
  saveImage(key: string, imageUrl: string): Promise<boolean>
  readImage(key: string): Promise<{ body: ArrayBuffer; contentType: string } | null>
  /** Deletes every stored photo whose key starts with `prefix` (one item's, or a whole account's). */
  deleteImages(prefix: string): Promise<void>
  /** Today's exchange rates, as units of each currency per US dollar. */
  fetchRates(): Promise<Rates>
  /** Runs work after the response is sent. */
  waitUntil(promise: Promise<unknown>): void
}

/** Per-request facts the platform knows. `ip` is only used, hashed, to limit sign-in codes per network. */
export interface RequestInfo {
  ip: string
}

// ---------- helpers ----------

const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } })
const fail = (status: number, error: string) => json({ error }, status)

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function cookie(request: Request, name: string): string | undefined {
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const [key, ...rest] = part.trim().split('=')
    if (key === name) return decodeURIComponent(rest.join('='))
  }
  return undefined
}

const sessionCookie = (token: string, maxAge: number) => `${auth.COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`

async function body(request: Request, limit = 20_000): Promise<Record<string, unknown>> {
  const text = await request.text()
  if (text.length > limit) throw new InputError('That’s too much to send at once')
  if (!text) return {}
  const data = JSON.parse(text)
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new InputError('Expected an object')
  return data
}

/** Cookie-signed writes must come from this site with JSON: a CSRF guard on top of SameSite cookies. */
function sameSiteWrite(request: Request, url: URL): boolean {
  if (request.method === 'GET') return true
  let origin: URL
  try {
    origin = new URL(request.headers.get('origin') ?? '')
  } catch {
    return false
  }
  const jsonBody = (request.headers.get('content-type') ?? '').includes('application/json')
  return origin.host === url.host && (jsonBody || request.method === 'DELETE')
}

/** Details sent with a save (from the app's form or the Shortcut), merged with anything the page itself says. */
function detailsFrom(data: Record<string, unknown>): ProductDetails {
  const page = typeof data.page === 'string' ? parseProductPage(data.page.slice(0, 400_000), String(data.url ?? '')) : {}
  const given = (key: string) => (typeof data[key] === 'string' && (data[key] as string).trim() ? (data[key] as string) : undefined)
  const typed = data.price !== undefined && data.price !== ''
  return {
    title: given('title') ?? page.title,
    // "€40" typed or shared as the price says the currency too.
    priceCents: (typed ? toCents(data.price) : undefined) ?? page.priceCents,
    currency: typed ? given('currency') ?? (typeof data.price === 'string' ? readCurrency(data.price) : null) ?? HOME : given('currency') ?? page.currency,
    image: given('image') ?? page.image,
    store: given('store') ?? page.store,
    inStock: page.inStock,
  }
}

// ---------- the routes ----------

export function createApi(deps: Deps) {
  /** Copies an item's photo after the response; if the item was deleted in the meantime, the copy goes too. */
  const copyImage = (userId: string, item: items.Item) => {
    const key = items.photoKey(userId, item.id)
    deps.waitUntil(
      (async () => {
        if (!(await deps.saveImage(key, item.imageUrl!))) return
        if (!(await items.setImageKey(userId, item.id, key))) await deps.deleteImages(key)
      })().catch((error) => console.error('photo copy failed', error)),
    )
  }

  /** Adds each item's price in the home currency, using today's rates. */
  async function withHomePrices<T extends items.Item>(list: T[]): Promise<T[]> {
    const needsRates = list.some((item) => item.currency && item.currency !== 'USD')
    const rates = needsRates ? await getRates(deps.fetchRates) : null
    return list.map((item) => ({ ...item, homeCents: toHome(item.priceCents, item.currency, rates) }))
  }

  async function save(userId: string, data: Record<string, unknown>) {
    let details = detailsFrom(data)
    if (!details.title && typeof data.url === 'string') details = { ...(await deps.fetchDetails(data.url).catch(() => ({}))), ...defined(details) }
    const { item, created } = await items.saveItem(userId, { ...details, url: String(data.url ?? ''), rating: data.rating, kind: data.kind, giftFor: data.giftFor, note: data.note })
    if (!item.imageKey && item.imageUrl) copyImage(userId, item)
    const [shown] = await withHomePrices([item])
    return json({ item: shown, created }, created ? 201 : 200)
  }

  async function route(request: Request, path: string, info: RequestInfo): Promise<Response> {
    const { method } = request

    // ---- open to anyone ----
    if (path === '/api/health' && method === 'GET') {
      await checkDatabase()
      return json({ ok: true })
    }
    if (path === '/api/auth/code' && method === 'POST') {
      const { email } = await body(request)
      const sent = await auth.requestCode(String(email ?? ''), info.ip)
      // Emailing happens after the answer, so invited and uninvited emails answer alike, in the same time.
      if (sent) deps.waitUntil(deps.sendCode(sent.email, sent.code).catch((error) => console.error('sign-in email failed', error)))
      return json({ ok: true })
    }
    if (path === '/api/auth/verify' && method === 'POST') {
      const { email, code } = await body(request)
      const token = await auth.verifyCode(String(email ?? ''), String(code ?? ''), info.ip)
      if (!token) return fail(401, 'That code didn’t work. Check it, or ask for a new one.')
      return json({ ok: true }, 200, { 'set-cookie': sessionCookie(token, auth.SESSION_DAYS * 86_400) })
    }
    if (path === '/api/auth/logout' && method === 'POST') {
      await auth.endSession(cookie(request, auth.COOKIE))
      return json({ ok: true }, 200, { 'set-cookie': sessionCookie('', 0) })
    }

    // ---- the Shortcut: signed with its own key, not the cookie ----
    if (path === '/api/shortcut/save' && method === 'POST') {
      const userId = await auth.userForShortcutKey(request.headers.get('authorization')?.replace(/^Bearer\s+/i, ''))
      if (!userId) return fail(401, 'This Shortcut’s key isn’t valid anymore. Make a new one in Shopaholic.')
      return save(userId, await body(request, 450_000))
    }

    // ---- signed in ----
    const user = await auth.userForSession(cookie(request, auth.COOKIE))
    if (!user) return fail(401, 'Please sign in')

    if (path === '/api/me' && method === 'GET') return json({ email: user.email, hasShortcutKey: await auth.hasShortcutKey(user.id) })
    if (path === '/api/me/export' && method === 'GET') {
      return json({ email: user.email, exportedAt: new Date().toISOString(), items: await items.exportItems(user.id) }, 200, {
        'content-disposition': 'attachment; filename="shopaholic.json"',
      })
    }
    if (path === '/api/me' && method === 'DELETE') {
      const { confirm } = await body(request)
      if (String(confirm ?? '').trim().toLowerCase() !== user.email) return fail(400, 'Type your email to confirm')
      await auth.deleteAccount(user.id)
      deps.waitUntil(deps.deleteImages(`${user.id}/`).catch((error) => console.error('photo cleanup failed', error)))
      return json({ ok: true }, 200, { 'set-cookie': sessionCookie('', 0) })
    }
    if (path === '/api/shortcut/key' && method === 'POST') return json({ key: await auth.newShortcutKey(user.id) })
    if (path === '/api/shortcut/key' && method === 'DELETE') {
      await auth.revokeShortcutKeys(user.id)
      return json({ ok: true })
    }

    if (path === '/api/items' && method === 'GET') return json({ items: await withHomePrices(await items.listItems(user.id)) })
    if (path === '/api/items' && method === 'POST') return save(user.id, await body(request))

    const match = path.match(/^\/api\/items\/([^/]+)(\/image)?$/)
    if (!match || !UUID.test(match[1])) return fail(404, 'Not found')
    const [, id, image] = match
    if (image && method === 'GET') {
      const item = await items.getItem(user.id, id)
      const file = item?.imageKey ? await deps.readImage(item.imageKey) : null
      if (!file) return fail(404, 'No image')
      return new Response(file.body, { headers: { 'content-type': file.contentType, ...IMAGE_HEADERS } })
    }
    if (image) return fail(404, 'Not found')
    if (method === 'GET') {
      const item = await items.getItem(user.id, id)
      return item ? json({ item: (await withHomePrices([item]))[0] }) : fail(404, 'Not found')
    }
    if (method === 'PATCH') {
      const result = await items.updateItem(user.id, id, await body(request))
      if (!result) return fail(404, 'Not found')
      if (result.newImage) copyImage(user.id, result.item)
      return json({ item: (await withHomePrices([result.item]))[0] })
    }
    if (method === 'DELETE') {
      if (!(await items.deleteItem(user.id, id))) return fail(404, 'Not found')
      deps.waitUntil(deps.deleteImages(items.photoKey(user.id, id)).catch((error) => console.error('photo cleanup failed', error)))
      return json({ ok: true })
    }
    return fail(404, 'Not found')
  }

  return async function handle(request: Request, info: RequestInfo = { ip: 'unknown' }): Promise<Response> {
    const url = new URL(request.url)
    const path = url.pathname.replace(/\/+$/, '')
    if (path !== '/api/shortcut/save' && !sameSiteWrite(request, url)) return fail(403, 'Wrong origin')
    try {
      return await route(request, path, info)
    } catch (error) {
      if (error instanceof InputError || error instanceof SyntaxError) return fail(400, error.message)
      console.error(error)
      return fail(500, 'Something went wrong. Try again in a minute.')
    }
  }
}

function defined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined && v !== null && v !== '')) as Partial<T>
}
