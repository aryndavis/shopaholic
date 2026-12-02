// A local demo without any Netlify account: `npm run build && npm run demo`, then open http://localhost:8888.
// Starts an in-memory database with the real migrations, invites demo@example.com with a few sample items, and serves
// the built app plus the real API. Sign-in codes print here instead of being emailed.
import { NetlifyDB } from '@netlify/database-dev'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApi } from '../netlify/lib/api.ts'
import { invite } from '../netlify/lib/auth.ts'
import { asServer, setConnectionString } from '../netlify/lib/db.ts'
import { listItems, saveItem, updateItem } from '../netlify/lib/items.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
const db = new NetlifyDB({ logger: () => {} })
setConnectionString(await db.start(), 1)
await db.applyMigrations(join(root, 'netlify/database/migrations'))

await invite('demo@example.com', 'Demo')
const [{ id: demo }] = await asServer((q) => q<{ id: string }>("SELECT id FROM users WHERE email = 'demo@example.com'"))
const samples = [
  { url: 'https://shop.example/arlo-jean', title: 'Arlo Jean', store: 'Tyler McGillivary', priceCents: 19800, rating: 5, note: 'Wait for a sale, and get the lighter wash.' },
  { url: 'https://shop.example/harlem-poster', title: 'Harlem Poster', store: 'Posteritati', priceCents: 15000, rating: 4 },
  { url: 'https://shop.example/big-short', title: 'Big Short, Moss', store: 'Babes', priceCents: 7800, rating: 4 },
  { url: 'https://shop.example/crystal-ring', title: 'Crystal Ring', store: 'Etsy', priceCents: 3400, rating: 3, kind: 'gift' as const, giftFor: 'Mom' },
]
for (const sample of samples) await saveItem(demo, sample)
// A price drop, so the sale chip shows.
// A price drop, a target price that's been reached, something sold out, and something already bought.
const byTitle = async (title: string) => (await listItems(demo)).find((item) => item.title === title)!.id
await updateItem(demo, await byTitle('Big Short, Moss'), { price: '66' })
await updateItem(demo, await byTitle('Harlem Poster'), { target: '150' })
await saveItem(demo, { url: 'https://shop.example/chore-coat', title: 'Chore Coat', store: 'KidSuper', priceCents: 42000, rating: 4, inStock: false })
await saveItem(demo, { url: 'https://shop.example/scarf', title: 'Linen Scarf', store: 'Paris shop', priceCents: 4000, currency: 'EUR', rating: 4 })
await saveItem(demo, { url: 'https://shop.example/bag', title: 'Leather Bag', store: 'Lacoste', priceCents: 29500, rating: 3 })
await updateItem(demo, await byTitle('Leather Bag'), { status: 'bought' })

const images = new Map<string, { body: ArrayBuffer; contentType: string }>()
const api = createApi({
  sendCode: async (email, code) => console.log(`\n  Sign-in code for ${email}: ${code}\n`),
  fetchDetails: async () => ({}),
  saveImage: async () => false,
  readImage: async (key) => images.get(key) ?? null,
  deleteImages: async (prefix) => [...images.keys()].filter((key) => key.startsWith(prefix)).forEach((key) => images.delete(key)),
  fetchRates: async () => ({ USD: 1, EUR: 0.92, GBP: 0.79, JPY: 155, CAD: 1.37 }),
  waitUntil: (p) => void p.catch(() => {}),
})

const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff', '.webmanifest': 'application/manifest+json' }
createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost:8888')
  if (url.pathname.startsWith('/api/')) {
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(chunk as Buffer)
    const body = chunks.length ? Buffer.concat(chunks) : undefined
    const response = await api(new Request(url, { method: req.method, headers: req.headers as Record<string, string>, body: req.method === 'GET' ? undefined : body }))
    const headers: Record<string, string> = {}
    response.headers.forEach((v, k) => (headers[k] = k === 'set-cookie' ? v.replace('; Secure', '') : v))
    res.writeHead(response.status, headers).end(Buffer.from(await response.arrayBuffer()))
    return
  }
  const file = join(root, 'dist', url.pathname === '/' || !extname(url.pathname) ? 'index.html' : url.pathname)
  try {
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(await readFile(file))
  } catch {
    res.writeHead(404).end('Not found')
  }
}).listen(8888, () => console.log('Shopaholic demo: http://localhost:8888  (sign in as demo@example.com)'))
