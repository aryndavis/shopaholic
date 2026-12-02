// Run with `npm test`. Photos are only kept when their bytes prove they're an image.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { IMAGE_HEADERS, imageType } from '../netlify/lib/images.ts'

test('image types come from the file itself, not the store’s label', () => {
  assert.equal(imageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0])), 'image/jpeg')
  assert.equal(imageType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])), 'image/png')
  assert.equal(imageType(Buffer.from('GIF89a....')), 'image/gif')
  assert.equal(imageType(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')])), 'image/webp')
  assert.equal(imageType(Buffer.from('<html><script>alert(1)</script>')), null)
  assert.equal(imageType(Buffer.from('<svg onload="alert(1)">')), null, 'SVG can carry scripts, so it is never kept')
})

test('stored photos are served so they can never run as a page', () => {
  assert.equal(IMAGE_HEADERS['x-content-type-options'], 'nosniff')
  assert.match(IMAGE_HEADERS['content-security-policy'], /sandbox/)
})
