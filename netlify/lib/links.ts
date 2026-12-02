// Cleaning shared product links, and reading product details from a page.
// Store pages usually block servers (see ROADMAP: Phase 0), so details normally come from the Safari Shortcut,
// which reads the page the user already has open. parseProductPage is shared by both paths.

// Tracking parameters to drop. Product-defining ones (variant, color, size) are kept.
const TRACKING = /^(utm_.*|fbclid|gclid|dclid|msclkid|mc_.*|igshid|ref|ref_|ref_src|ls|ga_.*|pro|bes|sts|content_source|organic_search_click|logging_key|_su_rec.*|_skw|itmmeta|hash|itmprp|srsltid|_pos|_sid|_ss|_psq|_v|epik|si|spm|scm|share_.*|campaign.*|click_.*|affiliate.*|aff.*|irclickid|irgwc|ranmid|ransiteid|cjevent|wickedid)$/i

/** A product link without tracking junk, or null if it isn't a web link. */
export function cleanUrl(raw: string): string | null {
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  if (url.username || url.password) return null
  for (const key of [...url.searchParams.keys()]) if (TRACKING.test(key)) url.searchParams.delete(key)
  url.hash = ''
  url.hostname = url.hostname.toLowerCase()
  return url.toString()
}

/** A readable store name from a link: "www.tylermcgillivary.com" → "tylermcgillivary.com". */
export function storeFromUrl(url: string): string {
  return new URL(url).hostname.replace(/^www\./, '')
}

export interface ProductDetails {
  title?: string
  priceCents?: number
  currency?: string
  image?: string
  store?: string
  inStock?: boolean
}

const decode = (text: string) =>
  text
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .trim()

/** "$1,234.50", "1234.5", 1234.5 → 123450 cents. */
export function toCents(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return Math.round(value * 100)
  if (typeof value !== 'string') return undefined
  const match = value.replace(/,/g, '').match(/\d+(?:\.\d{1,2})?/)
  return match ? Math.round(Number(match[0]) * 100) : undefined
}

function* walk(node: unknown): Generator<Record<string, unknown>> {
  if (Array.isArray(node)) for (const child of node) yield* walk(child)
  else if (node && typeof node === 'object') {
    yield node as Record<string, unknown>
    for (const value of Object.values(node)) yield* walk(value)
  }
}

const types = (node: Record<string, unknown>) => (Array.isArray(node['@type']) ? node['@type'] : [node['@type']]) as unknown[]
const firstImage = (image: unknown): string | undefined =>
  typeof image === 'string' ? image : Array.isArray(image) ? firstImage(image[0]) : image && typeof image === 'object' ? firstImage((image as { url?: unknown }).url) : undefined

/** Reads the product's name, price, image and stock from a page's structured data and meta tags. */
export function parseProductPage(html: string, pageUrl?: string): ProductDetails {
  const found: ProductDetails = {}
  for (const block of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let data: unknown
    try {
      data = JSON.parse(block[1].trim())
    } catch {
      continue
    }
    for (const node of walk(data)) {
      const t = types(node)
      if (t.includes('Product') || t.includes('ProductGroup')) {
        if (!found.title && typeof node.name === 'string') found.title = decode(node.name)
        if (!found.image) found.image = firstImage(node.image)
      }
      if ((t.includes('Offer') || t.includes('AggregateOffer')) && found.priceCents === undefined) {
        const cents = toCents(node.price ?? node.lowPrice)
        if (cents !== undefined) {
          found.priceCents = cents
          if (typeof node.priceCurrency === 'string') found.currency = node.priceCurrency.toUpperCase()
          if (typeof node.availability === 'string') found.inStock = /InStock|LimitedAvailability|PreOrder/i.test(node.availability)
        }
      }
    }
  }
  const meta = (name: string) => {
    const tag = html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${name.replace(/[:.]/g, '\\$&')}["'][^>]*>`, 'i'))?.[0]
    const content = tag?.match(/content=["']([^"']*)["']/i)?.[1]
    return content ? decode(content) : undefined
  }
  found.title ??= meta('og:title') ?? (html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] ? decode(html.match(/<title[^>]*>([^<]*)<\/title>/i)![1]) : undefined)
  found.image ??= meta('og:image')
  if (found.priceCents === undefined) {
    const cents = toCents(meta('og:price:amount') ?? meta('product:price:amount'))
    if (cents !== undefined) {
      found.priceCents = cents
      found.currency = (meta('og:price:currency') ?? meta('product:price:currency'))?.toUpperCase()
    }
  }
  found.store = meta('og:site_name') ?? (pageUrl ? storeFromUrl(pageUrl) : undefined)
  if (found.image && pageUrl) {
    try {
      found.image = new URL(found.image, pageUrl).toString()
    } catch {
      delete found.image
    }
  }
  if (found.title) found.title = found.title.slice(0, 200)
  return Object.fromEntries(Object.entries(found).filter(([, v]) => v !== undefined)) as ProductDetails
}
