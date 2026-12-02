// Run with `npm test`. Reading currencies the way stores write them, converting, and caching rates for a day.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { getRates, readCurrency, toHome } from '../netlify/lib/currency.ts'
import { asServer } from '../netlify/lib/db.ts'
import { startDb } from './helpers.ts'

let stop: () => Promise<void>
before(async () => ({ stop } = await startDb()))
after(() => stop())

test('codes and symbols become currencies; anything unclear stays unknown', () => {
  for (const [value, code] of [['eur', 'EUR'], [' GBP ', 'GBP'], ['€', 'EUR'], ['£40', 'GBP'], ['US$ 12', 'USD'], ['C$30', 'CAD'], ['A$', 'AUD'], ['$5', 'USD'], ['5$', 'USD'], ['40 zł', 'PLN'], ['jpy', 'JPY']] as const) {
    assert.equal(readCurrency(value), code, value)
  }
  // Shared symbols ("kr" is Swedish, Danish, Norwegian and Icelandic; "¥" is yen and yuan) are never guessed.
  for (const value of ['XX', 'dollars?', '', 'kr 499', '¥1200', 40, undefined]) assert.equal(readCurrency(value), null, String(value))
})

test('conversion uses units per dollar and gives up when it can’t', () => {
  const rates = { USD: 1, EUR: 0.8, JPY: 150 }
  assert.equal(toHome(4000, 'EUR', rates), 5000)
  assert.equal(toHome(150000, 'JPY', rates), 1000, '¥1,500 at 150 per dollar is $10')
  assert.equal(toHome(1234, 'USD', null), 1234, 'dollars need no rates')
  assert.equal(toHome(1000, 'EUR', null), null)
  assert.equal(toHome(1000, 'CHF', rates), null, 'no rate for it')
  assert.equal(toHome(1000, null, rates), null)
  assert.equal(toHome(null, 'EUR', rates), null)
})

test('rates are fetched at most once a day, and yesterday’s are used if a fetch fails', async () => {
  let calls = 0
  const fetchRates = async () => (calls++, { USD: 1, EUR: 0.9 })
  assert.deepEqual(await getRates(fetchRates), { USD: 1, EUR: 0.9 })
  await getRates(fetchRates)
  assert.equal(calls, 1, 'cached for the day')

  await asServer((q) => q("UPDATE exchange_rates SET fetched_at = now() - interval '2 days'"))
  const broken = async () => {
    throw new Error('offline')
  }
  const quiet = console.error
  console.error = () => {}
  try {
    assert.deepEqual(await getRates(broken), { USD: 1, EUR: 0.9 }, 'old rates beat no rates')
  } finally {
    console.error = quiet
  }
})
