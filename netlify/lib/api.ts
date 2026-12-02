// The /api/* routes. Kept free of Netlify specifics (services come in through `deps`) so tests can call it directly.
import * as auth from './auth.ts'
import * as items from './items.ts'
import { parseProductPage, toCents, type ProductDetails } from './links.ts'

export interface Deps {
  sendCode: auth.SendCode
  /** Best-effort read of a product page from the server (most big stores block this; see ROADMAP). */
  fetchDetails(url: string): Promise<ProductDetails>
  /** Copies an item's image into storage so it keeps working if the store changes its page. */
  saveImage(userId: string, itemId: string, imageUrl: string): Promise<string | null>
  readImage(key: string): Promise<{ body: ArrayBuffer; contentType: string } | null>
  deleteImage(key: string): Promise<void>
  /** Runs work after the response is sent when the platform allows it. */
  waitUntil(promise: Promise<unknown>): void
}

const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } })
const fail = (status: number, error: string) => json({ error }, status)

function cookie(request: Request, name: string): string | undefined {
  const header = request.headers.get('cookie') ?? ''
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=')
    if (key === name) return decodeURIComponent(rest.join('='))
  }
  return undefined
}

const sessionCookie = (token: string, maxAge: number) =>
  `${auth.COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`

async function body(request: Request, limit = 20_000): Promise<Record<string, unknown>> {
  const text = await request.text()
  if (text.length > limit) throw new items.InputError('That’s too much to send at once')
  if (!text) return {}
  const data = JSON.parse(text)
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new items.InputError('Expected an object')
  return data
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Details sent with a save (from the app's form or the Shortcut), merged with anything the page itself says. */
function detailsFrom(data: Record<string, unknown>): ProductDetails {
  const fromPage = typeof data.page === 'string' ? parseProductPage(data.page.slice(0, 400_000), String(data.url ?? '')) : {}
  const price = data.price === undefined || data.price === '' ? undefined : toCents(data.price)
  return {
    title: typeof data.title === 'string' && data.title.trim() ? data.title : fromPage.title,
    priceCents: price ?? fromPage.priceCents,
    currency: typeof data.currency === 'string' ? data.currency : fromPage.currency,
    image: typeof data.image === 'string' ? data.image : fromPage.image,
    store: typeof data.store === 'string' && data.store.trim() ? data.store : fromPage.store,
  }
}

export function createApi(deps: Deps) {
  async function save(userId: string, data: Record<string, unknown>) {
    let details = detailsFrom(data)
    if (!details.title && typeof data.url === 'string') details = { ...(await deps.fetchDetails(data.url).catch(() => ({}))), ...stripEmpty(details) }
    const { item, created } = await items.saveItem(userId, {
      ...details,
      url: String(data.url ?? ''),
      rating: data.rating === undefined || data.rating === null ? undefined : Number(data.rating),
      kind: data.kind === 'gift' ? 'gift' : 'mine',
      giftFor: typeof data.giftFor === 'string' ? data.giftFor : undefined,
      note: typeof data.note === 'string' ? data.note : undefined,
    })
    if (!item.imageKey && item.imageUrl) {
      deps.waitUntil(
        deps.saveImage(userId, item.id, item.imageUrl).then((key) => (key ? items.setImageKey(userId, item.id, key) : undefined)).catch(() => {}),
      )
    }
    return json({ item, created }, created ? 201 : 200)
  }

  return async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const path = url.pathname.replace(/\/+$/, '')
    const method = request.method

    // Cookie-authenticated writes must come from this site (a CSRF guard on top of SameSite cookies).
    if (method !== 'GET' && !path.startsWith('/api/shortcut/save')) {
      const origin = request.headers.get('origin')
      if (origin && new URL(origin).host !== url.host) return fail(403, 'Wrong origin')
      if (!(request.headers.get('content-type') ?? '').includes('application/json') && method !== 'DELETE') return fail(415, 'Send JSON')
    }

    try {
      // ---- sign-in ----
      if (path === '/api/auth/code' && method === 'POST') {
        const { email } = await body(request)
        await auth.requestCode(String(email ?? ''), deps.sendCode)
        return json({ ok: true })
      }
      if (path === '/api/auth/verify' && method === 'POST') {
        const { email, code } = await body(request)
        const token = await auth.verifyCode(String(email ?? ''), String(code ?? ''))
        if (!token) return fail(401, 'That code didn’t work. Check it, or ask for a new one.')
        return json({ ok: true }, 200, { 'set-cookie': sessionCookie(token, auth.SESSION_DAYS * 86_400) })
      }
      if (path === '/api/auth/logout' && method === 'POST') {
        await auth.endSession(cookie(request, auth.COOKIE))
        return json({ ok: true }, 200, { 'set-cookie': sessionCookie('', 0) })
      }

      // ---- the Shortcut: signed with its own key, not the cookie ----
      if (path === '/api/shortcut/save' && method === 'POST') {
        const key = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
        const userId = await auth.userForShortcutKey(key)
        if (!userId) return fail(401, 'This Shortcut’s key isn’t valid anymore. Make a new one in Shopaholic.')
        return await save(userId, await body(request, 450_000))
      }

      // ---- everything else needs a signed-in user ----
      const user = await auth.userForSession(cookie(request, auth.COOKIE))
      if (!user) return fail(401, 'Please sign in')

      if (path === '/api/me' && method === 'GET') return json({ email: user.email, hasShortcutKey: await auth.hasShortcutKey(user.id) })
      if (path === '/api/shortcut/key' && method === 'POST') return json({ key: await auth.newShortcutKey(user.id) })
      if (path === '/api/shortcut/key' && method === 'DELETE') {
        await auth.revokeShortcutKeys(user.id)
        return json({ ok: true })
      }

      if (path === '/api/items' && method === 'GET') return json({ items: await items.listItems(user.id) })
      if (path === '/api/items' && method === 'POST') return await save(user.id, await body(request))

      const match = path.match(/^\/api\/items\/([^/]+)(\/image)?$/)
      if (match) {
        const [, id, image] = match
        if (!UUID.test(id)) return fail(404, 'Not found')
        if (image && method === 'GET') {
          const item = await items.getItem(user.id, id)
          const file = item?.imageKey ? await deps.readImage(item.imageKey) : null
          if (!file) return fail(404, 'No image')
          return new Response(file.body, { headers: { 'content-type': file.contentType, 'cache-control': 'private, max-age=86400' } })
        }
        if (method === 'GET') {
          const item = await items.getItem(user.id, id)
          return item ? json({ item }) : fail(404, 'Not found')
        }
        if (method === 'PATCH') {
          const item = await items.updateItem(user.id, id, await body(request))
          return item ? json({ item }) : fail(404, 'Not found')
        }
        if (method === 'DELETE') {
          const removed = await items.deleteItem(user.id, id)
          if (!removed) return fail(404, 'Not found')
          if (removed.imageKey) deps.waitUntil(deps.deleteImage(removed.imageKey).catch(() => {}))
          return json({ ok: true })
        }
      }
      return fail(404, 'Not found')
    } catch (error) {
      if (error instanceof items.InputError || error instanceof SyntaxError) return fail(400, error.message)
      console.error(error)
      return fail(500, 'Something went wrong. Try again in a minute.')
    }
  }
}

function stripEmpty<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined && v !== null && v !== '')) as Partial<T>
}
