// Fetching a URL someone pasted, without letting it reach private networks (an attack called SSRF).
// - Only http(s) on the usual ports.
// - The address is checked at connection time, inside the DNS lookup the socket actually uses, so a domain can't
//   pass the check and then switch to an internal address (DNS rebinding).
// - Every redirect goes through the same check; short timeout; capped size.
import { lookup as dnsLookup, type LookupAddress } from 'node:dns'
import http from 'node:http'
import https from 'node:https'
import { BlockList, isIP, type LookupFunction } from 'node:net'

const MAX_REDIRECTS = 3

// Addresses that aren't on the public internet.
const blocked = new BlockList()
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3],
] as const) blocked.addSubnet(net, bits, 'ipv4')
for (const [net, bits] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) blocked.addSubnet(net, bits, 'ipv6')

/** The 16 bytes of an IPv6 address (assumes isIP(ip) === 6). */
function ipv6Bytes(ip: string): number[] {
  let text = ip.toLowerCase()
  const v4 = text.match(/(\d+\.\d+\.\d+\.\d+)$/)
  if (v4) {
    const [a, b, c, d] = v4[1].split('.').map(Number)
    text = text.slice(0, -v4[1].length) + `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`
  }
  const [head, tail = ''] = text.split('::')
  const left = head ? head.split(':') : []
  const right = text.includes('::') && tail ? tail.split(':') : []
  const groups = [...left, ...Array(8 - left.length - right.length).fill('0'), ...right].map((g) => parseInt(g || '0', 16))
  return groups.flatMap((g) => [g >> 8, g & 255])
}

/**
 * Whether an address is private, loopback, link-local or otherwise not public. IPv6 forms that carry an IPv4
 * address inside them (mapped ::ffff:, compatible ::, NAT64 64:ff9b::, 6to4 2002::) are judged by that IPv4 address.
 */
export function isPrivateAddress(ip: string): boolean {
  const version = isIP(ip)
  if (version === 4) return blocked.check(ip, 'ipv4')
  if (version !== 6) return true
  const b = ipv6Bytes(ip)
  const zeros = (from: number, to: number) => b.slice(from, to).every((x) => x === 0)
  let embedded: number[] | undefined
  if (zeros(0, 10) && ((b[10] === 0xff && b[11] === 0xff) || (b[10] === 0 && b[11] === 0))) embedded = b.slice(12)
  else if (b[0] === 0x00 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b && zeros(4, 12)) embedded = b.slice(12)
  else if (b[0] === 0x20 && b[1] === 0x02) embedded = b.slice(2, 6)
  if (embedded) return blocked.check(embedded.join('.'), 'ipv4')
  return blocked.check(ip, 'ipv6')
}

/** A DNS lookup for sockets that refuses private answers, so the check and the connection can't disagree. */
const publicLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, '', 0)
    const list = addresses as LookupAddress[]
    const bad = list.find((a) => isPrivateAddress(a.address))
    if (!list.length || bad) return callback(new Error('That address isn’t public'), '', 0)
    if (options.all) return (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, list)
    callback(null, list[0].address, list[0].family)
  })
}

function checkUrl(url: URL) {
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Only web links can be fetched')
  if (url.port && !['80', '443'].includes(url.port)) throw new Error('Unusual port')
  if (url.username || url.password) throw new Error('Links with passwords aren’t allowed')
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (isIP(host) && isPrivateAddress(host)) throw new Error('That address isn’t public')
}

export interface Fetched {
  status: number
  url: string
  contentType: string
  body: Buffer
}

function getOnce(url: URL, accept: string, maxBytes: number, signal: AbortSignal): Promise<Fetched & { location?: string }> {
  const client = url.protocol === 'https:' ? https : http
  return new Promise((resolve, reject) => {
    const request = client.get(url, {
      lookup: publicLookup,
      signal,
      headers: { accept, 'accept-encoding': 'identity', 'user-agent': 'Mozilla/5.0 (compatible; Shopaholic/1.0; personal wishlist)' },
    }, (response) => {
      const chunks: Buffer[] = []
      let size = 0
      response.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > maxBytes) return request.destroy(new Error('Too large'))
        chunks.push(chunk)
      })
      response.on('end', () =>
        resolve({
          status: response.statusCode ?? 0,
          url: url.toString(),
          contentType: String(response.headers['content-type'] ?? ''),
          body: Buffer.concat(chunks),
          location: response.headers.location,
        }),
      )
      response.on('error', reject)
    })
    request.on('error', reject)
  })
}

/** Fetches a public URL, following up to 3 redirects. Resolves with the final response's body, or throws. */
export async function safeFetch(raw: string, { maxBytes = 2_000_000, timeoutMs = 8000, accept = '*/*' } = {}): Promise<Fetched> {
  let url = new URL(raw)
  const signal = AbortSignal.timeout(timeoutMs)
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    checkUrl(url)
    const { location, ...response } = await getOnce(url, accept, maxBytes, signal)
    if (response.status >= 300 && response.status < 400 && location) {
      url = new URL(location, url)
      continue
    }
    return response
  }
  throw new Error('Too many redirects')
}
