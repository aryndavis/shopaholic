// Run with `npm test`. Link cleaning, reading product details, and keeping fetches off private networks.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cleanUrl, parseProductPage, storeFromUrl } from '../netlify/lib/links.ts'
import { toCents } from '../netlify/lib/validate.ts'
import { isPrivateAddress, safeFetch } from '../netlify/lib/safe-fetch.ts'

test('tracking junk is stripped; size, color and variant are kept', () => {
  // The Phase 0 links (shortened).
  assert.equal(cleanUrl('https://www.etsy.com/listing/1265410048/crystal-ring?ls=s&ga_order=most_relevant&ref=sr_gallery-1-10&pro=1&organic_search_click=1'), 'https://www.etsy.com/listing/1265410048/crystal-ring')
  assert.equal(cleanUrl('https://posteritati.com/poster/63990/harlem?fbclid=PAVERF'), 'https://posteritati.com/poster/63990/harlem')
  assert.equal(cleanUrl('https://www.shopbabes.com/products/the-big-short?_su_rec=qW&_su_rec_id=2c59'), 'https://www.shopbabes.com/products/the-big-short')
  assert.equal(cleanUrl('https://www.ebay.com/itm/287772566322?_skw=mink&itmmeta=01M8&hash=item43#reviews'), 'https://www.ebay.com/itm/287772566322')
  assert.equal(cleanUrl('https://www.tylermcgillivary.com/products/arlo-jean?variant=67616406077736&utm_source=ig'), 'https://www.tylermcgillivary.com/products/arlo-jean?variant=67616406077736')
  assert.equal(cleanUrl('https://www.lacoste.com/us/bags/NU5367DP.html?color=946'), 'https://www.lacoste.com/us/bags/NU5367DP.html?color=946')
  assert.equal(cleanUrl('https://shop.test/p?srsltid=AY6E96'), 'https://shop.test/p')
})

test('only plain web links are accepted', () => {
  for (const bad of ['javascript:alert(1)', 'file:///etc/passwd', 'not a link', 'https://user:pw@shop.test/p', 'data:text/html,hi']) assert.equal(cleanUrl(bad), null, bad)
})

test('store names and prices read the way people write them', () => {
  assert.equal(storeFromUrl('https://www.tylermcgillivary.com/x'), 'tylermcgillivary.com')
  assert.equal(toCents('$1,234.50'), 123450)
  assert.equal(toCents('198'), 19800)
  assert.equal(toCents(29.5), 2950)
  assert.equal(toCents('free?'), undefined)
  assert.equal(toCents('40,00'), 4000, 'a decimal comma')
  assert.equal(toCents('1.234,56'), 123456)
  assert.equal(toCents('1,234'), 123400, 'a thousands comma')
  assert.equal(toCents('₩150,000'), 15000000)
})

test('product details come from structured data, then meta tags', () => {
  const ld = `<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Product","name":"Once Upon a Time in Harlem &amp; Co","image":["/img/p.jpg"],
    "offers":{"@type":"Offer","price":"150.00","priceCurrency":"usd","availability":"https://schema.org/InStock"}}]}</script>`
  assert.deepEqual(parseProductPage(ld, 'https://posteritati.com/poster/63990'), {
    title: 'Once Upon a Time in Harlem & Co', image: 'https://posteritati.com/img/p.jpg', priceCents: 15000, currency: 'usd', inStock: true, store: 'posteritati.com',
  })
  const meta = '<title>Ignored</title><meta property="og:title" content="Big Short"><meta property="og:price:amount" content="78.00"><meta property="og:site_name" content="Babes">'
  assert.deepEqual(parseProductPage(meta), { title: 'Big Short', priceCents: 7800, store: 'Babes' })
  assert.deepEqual(parseProductPage('<script type="application/ld+json">{broken</script><title>Just a title</title>'), { title: 'Just a title' })
  assert.equal(parseProductPage(`<meta property="og:title" content="Levi's 501 Jeans">`).title, "Levi's 501 Jeans", 'apostrophes survive')
})

test('private and internal addresses are recognized', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1']) assert.ok(isPrivateAddress(ip), ip)
  for (const ip of ['8.8.8.8', '151.101.1.1', '2606:4700::1111']) assert.ok(!isPrivateAddress(ip), ip)
})

test('fetching refuses private addresses and odd schemes before connecting', async () => {
  await assert.rejects(safeFetch('http://127.0.0.1/'), /public/)
  await assert.rejects(safeFetch('http://169.254.169.254/latest/meta-data/'), /public/)
  await assert.rejects(safeFetch('http://[::1]/'), /public/)
  await assert.rejects(safeFetch('ftp://example.com/'), /web links/)
  await assert.rejects(safeFetch('http://example.com:6379/'), /port/)
})

test('IPv6 forms that hide a private IPv4 address are caught, including after URL parsing', async () => {
  for (const ip of ['::ffff:7f00:1', '::ffff:a9fe:a9fe', '::7f00:1', '64:ff9b::a00:1', '2002:7f00:1::', '::ffff:192.168.1.1']) assert.ok(isPrivateAddress(ip), ip)
  assert.ok(!isPrivateAddress('::ffff:808:808'), 'mapped public 8.8.8.8 is fine')
  for (const raw of ['http://[::ffff:127.0.0.1]/', 'http://[::ffff:169.254.169.254]/latest/', 'http://[64:ff9b::7f00:1]/', 'http://0x7f000001/', 'http://2130706433/']) {
    await assert.rejects(safeFetch(raw), /public/, raw)
  }
})
