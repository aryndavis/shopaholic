// Netlify entry point for /api/*: wires the real email, page fetching and image storage into the API.
import type { Context } from '@netlify/functions'
import { getStore } from '@netlify/blobs'
import { createApi } from '../lib/api.ts'
import { sendLoginCode } from '../lib/email.ts'
import { parseProductPage } from '../lib/links.ts'
import { safeFetch } from '../lib/safe-fetch.ts'

const images = () => getStore({ name: 'item-images', consistency: 'strong' })
let waitUntil: (promise: Promise<unknown>) => void = () => {}

const handle = createApi({
  sendCode: sendLoginCode,
  async fetchDetails(url) {
    const page = await safeFetch(url, { accept: 'text/html' })
    if (page.status !== 200 || !page.contentType.includes('html')) return {}
    return parseProductPage(page.body.toString('utf8'), page.url)
  },
  async saveImage(userId, itemId, imageUrl) {
    const file = await safeFetch(imageUrl, { maxBytes: 5_000_000, accept: 'image/*' })
    if (file.status !== 200 || !/^image\/(jpeg|png|webp|gif|avif)/.test(file.contentType)) return null
    const key = `${userId}/${itemId}`
    await images().set(key, new Uint8Array(file.body).buffer as ArrayBuffer, { metadata: { contentType: file.contentType.split(';')[0] } })
    return key
  },
  async readImage(key) {
    const result = await images().getWithMetadata(key, { type: 'arrayBuffer' })
    if (!result) return null
    return { body: result.data, contentType: String(result.metadata.contentType ?? 'image/jpeg') }
  },
  async deleteImage(key) {
    await images().delete(key)
  },
  waitUntil: (promise) => waitUntil(promise),
})

export default async (request: Request, context: Context) => {
  waitUntil = (promise) => context.waitUntil(promise)
  return handle(request)
}

export const config = { path: '/api/*' }
