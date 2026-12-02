// Netlify entry point for /api/*: wires the real email, page fetching and photo storage into the API.
import type { Context } from '@netlify/functions'
import { getStore } from '@netlify/blobs'
import { createApi } from '../lib/api.ts'
import { sendLoginCode } from '../lib/email.ts'
import { imageType } from '../lib/images.ts'
import { parseProductPage } from '../lib/links.ts'
import { safeFetch } from '../lib/safe-fetch.ts'

const photos = () => getStore({ name: 'item-images', consistency: 'strong' })
let waitUntil: (promise: Promise<unknown>) => void = () => {}

const handle = createApi({
  sendCode: sendLoginCode,
  async fetchDetails(url) {
    const page = await safeFetch(url, { accept: 'text/html' })
    if (page.status !== 200 || !page.contentType.includes('html')) return {}
    return parseProductPage(page.body.toString('utf8'), page.url)
  },
  async saveImage(key, imageUrl) {
    const file = await safeFetch(imageUrl, { maxBytes: 5_000_000, accept: 'image/*' })
    const type = file.status === 200 ? imageType(file.body) : null
    if (!type) return false
    await photos().set(key, new Uint8Array(file.body).buffer as ArrayBuffer, { metadata: { contentType: type } })
    return true
  },
  async readImage(key) {
    const result = await photos().getWithMetadata(key, { type: 'arrayBuffer' })
    if (!result) return null
    return { body: result.data, contentType: String(result.metadata.contentType) }
  },
  async deleteImages(prefix) {
    const store = photos()
    const { blobs } = await store.list({ prefix })
    await Promise.all(blobs.map((blob) => store.delete(blob.key)))
  },
  async fetchRates() {
    // Free daily rates from open.er-api.com (no account needed); cached for a day by the API.
    const response = await fetch('https://open.er-api.com/v6/latest/USD', { signal: AbortSignal.timeout(5000) })
    const data = await response.json()
    if (data.result !== 'success') throw new Error('Rates unavailable')
    return data.rates
  },
  waitUntil: (promise) => waitUntil(promise),
})

export default async (request: Request, context: Context) => {
  waitUntil = (promise) => context.waitUntil(promise)
  return handle(request, { ip: context.ip })
}

export const config = { path: '/api/*' }
