// Fetching a URL someone pasted, without letting it reach private networks (an attack called SSRF).
// Only public http(s) addresses, every redirect re-checked, short timeout, capped size.
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'

const MAX_REDIRECTS = 3

/** Whether an IP address is private, loopback, link-local or otherwise not on the public internet. */
export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number)
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224
  }
  const v6 = ip.toLowerCase()
  if (v6.startsWith('::ffff:')) return isPrivateAddress(v6.slice(7))
  return v6 === '::' || v6 === '::1' || v6.startsWith('fc') || v6.startsWith('fd') || v6.startsWith('fe8') || v6.startsWith('fe9') ||
    v6.startsWith('fea') || v6.startsWith('feb') || v6.startsWith('ff')
}

async function checkHost(url: URL) {
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Only web links can be fetched')
  if (url.port && !['80', '443'].includes(url.port)) throw new Error('Unusual port')
  const host = url.hostname.replace(/^\[|\]$/g, '')
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true })
  if (!addresses.length || addresses.some((a) => isPrivateAddress(a.address))) throw new Error('That address isn’t public')
}

/** Fetches a public URL. Resolves to the final response with its body read (up to maxBytes), or throws. */
export async function safeFetch(raw: string, { maxBytes = 2_000_000, timeoutMs = 8000, accept = '*/*' } = {}) {
  let url = new URL(raw)
  const signal = AbortSignal.timeout(timeoutMs)
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await checkHost(url)
    const response = await fetch(url, {
      redirect: 'manual',
      signal,
      headers: { accept, 'user-agent': 'Mozilla/5.0 (compatible; Shopaholic/1.0; personal wishlist)' },
    })
    const next = response.headers.get('location')
    if (response.status >= 300 && response.status < 400 && next) {
      url = new URL(next, url)
      continue
    }
    const reader = response.body?.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    while (reader) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maxBytes) {
        await reader.cancel()
        throw new Error('Too large')
      }
      chunks.push(value)
    }
    return { status: response.status, url: url.toString(), contentType: response.headers.get('content-type') ?? '', body: Buffer.concat(chunks) }
  }
  throw new Error('Too many redirects')
}
