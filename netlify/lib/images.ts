// Product photos. A downloaded file is only kept if its first bytes prove it's an image we know, and it's then
// labeled with that type (never the store's own Content-Type), so a "photo" can't turn out to be a web page.

const SIGNATURES: [type: string, matches: (b: Buffer) => boolean][] = [
  ['image/jpeg', (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['image/png', (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))],
  ['image/gif', (b) => b.subarray(0, 4).toString('latin1') === 'GIF8'],
  ['image/webp', (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP'],
  ['image/avif', (b) => b.subarray(4, 12).toString('latin1') === 'ftypavif'],
]

/** The image type from a file's first bytes, or null when it isn't one we serve. */
export function imageType(bytes: Buffer): string | null {
  return SIGNATURES.find(([, matches]) => matches(bytes))?.[0] ?? null
}

/** Headers for serving a stored photo: it can only ever be shown as an image, never run as a page. */
export const IMAGE_HEADERS = {
  'cache-control': 'private, max-age=86400',
  'content-disposition': 'inline',
  'content-security-policy': "default-src 'none'; sandbox",
  'x-content-type-options': 'nosniff',
}
