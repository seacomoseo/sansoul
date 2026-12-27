import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getPlatformProxy } from 'wrangler'
import { POSTAL_CODE_FORMATS, postalCodeSql } from '../../totals.js'
import { handleCheckout } from '../../checkout.js'
import { handleQuote } from '../../quote.js'
import { handleWebhook } from '../../webhook.js'
import { makeStripeSignature } from '../../signature.js'
import { SYNTHETIC_TEST_FIXTURE } from '../../approval.js'
import { MIGRATIONS } from '../migrations.js'

// D1 refuses LIKE/GLOB patterns over 50 bytes and node:sqlite does not, so these run
// against the local D1 of wrangler. Synthetic data only.
const ORIGIN = 'https://shop.example'
const WEBHOOK_SECRET = 'whsec_postal_fixture'
const PRODUCT = '11111111-1111-4111-8111-111111111111'
const CODES = {
  AT: '1010', BE: '1000', BG: '1000', CY: '1010', CZ: '11000', DE: '01067', DK: '1050', EE: '10111', ES: '28001', FI: '00100',
  FR: '75001', GR: '10431', HR: '10000', HU: '1011', IE: 'D02X285', IT: '00118', LT: '01100', LU: '1009', LV: '1050', MT: 'VLT1117',
  NL: '1012AB', PL: '00001', PT: '1000001', RO: '010011', SE: '11120', SI: '1000', SK: '81101'
}

async function withD1 (run) {
  const root = mkdtempSync(join(tmpdir(), 'commerce-d1-postal-'))
  const configPath = join(root, 'wrangler.json')
  writeFileSync(configPath, JSON.stringify({ name: 'postal-test', compatibility_date: '2025-12-10', d1_databases: [{ binding: 'DB', database_name: 'postal-test', database_id: 'local-postal-test' }] }))
  let proxy
  try {
    proxy = await getPlatformProxy({ configPath, persist: false, remoteBindings: false })
    return await run(proxy.env.DB)
  } finally {
    await proxy?.dispose()
    rmSync(root, { recursive: true, force: true })
  }
}

test('no postal code pattern exceeds the 50 bytes D1 admits', () => {
  assert.deepEqual(Object.keys(CODES).sort(), Object.keys(POSTAL_CODE_FORMATS).sort())
  for (const country of Object.keys(CODES)) {
    for (const [, glob] of postalCodeSql(country, 'x').matchAll(/GLOB '([^']*)'/g)) assert.ok(glob.length <= 50, `${country}: ${glob.length}`)
  }
})

test('D1 evaluates the postal code of the 27 EU countries like the regex', () => withD1(async db => {
  const extra = { IE: ['A65F4E2', 'D6WX285', 'D6WXY00', 'B02X285', 'D02X28', 'D02X2855', 'D02X28B', 'D2X2855', 'D6WX28', 'D6WX2855', 'D02', ''] }
  for (const [country, code] of Object.entries(CODES)) {
    for (const value of [code, `${code}0`, code.slice(0, -1), `*${code.slice(1)}`, ...(extra[country] || [])]) {
      const { ok } = await db.prepare(`SELECT ${postalCodeSql(country, '?1')} AS ok`).bind(value).first()
      assert.equal(ok === 1, POSTAL_CODE_FORMATS[country].test(value), `${country} «${value}»`)
    }
  }
}))

test('a paid Irish order leaves awaiting_payment; one with a malformed code is held for review', () => withD1(async db => {
  for (const name of MIGRATIONS) {
    const sql = readFileSync(new URL(`../../migrations/${name}`, import.meta.url), 'utf8').replace(/--.*$/gm, '')
    // Triggers carry semicolons of their own and end with `END;` on its own line.
    const statements = sql.match(/\s*CREATE TRIGGER[\s\S]*?\nEND;|[^;]+;/g)
    await db.batch(statements.map(statement => db.prepare(statement)))
  }
  const tax = { mode: 'inclusive', rateBps: 2100 }
  const catalog = {
    schemaVersion: 2,
    enabled: true,
    functionsEnabled: true,
    checkout: {
      approved: false,
      legalVersion: null,
      destinationCountries: ['IE'],
      taxPolicy: 'included',
      shippingPolicy: 'flat_rate',
      totalsPolicy: { schemaVersion: 2, version: 'ie-v1', currency: 'eur', minorUnit: 2, destinations: { IE: { tax, shipping: { amountMinor: 1300, tax }, excludedPostalPrefixes: [] } } }
    },
    release: 'e'.repeat(64),
    origin: ORIGIN,
    currency: 'eur',
    minorUnit: 2,
    stockMode: 'made_to_order',
    products: [{ id: PRODUCT, sku: 'KIT-001', active: true, quote: false, priceMinor: 12000, names: { es: 'Kit' } }]
  }
  const env = { COMMERCE_ENV: 'test', COMMERCE_PROVIDER: 'fake', COMMERCE_TEST_FIXTURE: SYNTHETIC_TEST_FIXTURE, COMMERCE_TEST_ORIGIN: ORIGIN, COMMERCE_RATE_LIMIT_SALT: 's'.repeat(32), FAKE_WEBHOOK_SECRET: WEBHOOK_SECRET, COMMERCE_DB: db }
  const post = (path, body, headers = {}) => new Request(`${ORIGIN}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN, ...headers }, body })
  const items = [{ id: PRODUCT, quantity: 1 }]
  const destination = { country: 'IE', postalCode: 'D02 X285' }
  for (const [index, [postalCode, fulfillment]] of [['d02 x285', 'ready'], ['B02 X285', 'inventory_exception']].entries()) {
    const { quote } = await (await handleQuote(post('/api/commerce/quote', JSON.stringify({ items, destination })), env, catalog)).json()
    const checkout = await handleCheckout(post('/api/commerce/checkout', JSON.stringify({ items, destination, quote: { policy_version: quote.policy_version, total_minor: quote.total_minor } }), { 'idempotency-key': `irish-key-000${index}` }), env, catalog)
    assert.equal(checkout.status, 201)
    const order = await db.prepare('SELECT * FROM orders WHERE id = ?').bind((await checkout.json()).order_id).first()
    const raw = JSON.stringify({
      id: `evt_irish${index}`,
      type: 'checkout.session.completed',
      created: Math.floor(Date.now() / 1000),
      livemode: false,
      data: {
        object: {
          object: 'checkout.session',
          id: order.session_id,
          client_reference_id: order.id,
          metadata: { commerce_order_id: order.id },
          payment_status: 'paid',
          payment_intent: `pi_irish${index}`,
          amount_total: order.amount_total_minor,
          currency: 'eur',
          customer_details: { email: 'cliente@example.invalid', name: 'Cliente Prueba' },
          collected_information: { shipping_details: { name: 'Cliente Prueba', address: { line1: '1 Synthetic Street', city: 'Dublin', country: 'IE', postal_code: postalCode } } }
        }
      }
    })
    const response = await handleWebhook(post('/api/commerce/webhook', raw, { 'stripe-signature': await makeStripeSignature(raw, WEBHOOK_SECRET) }), env)
    const after = await db.prepare('SELECT payment_status, fulfillment_status FROM orders WHERE id = ?').bind(order.id).first()
    assert.deepEqual([response.status, after.payment_status, after.fulfillment_status], [200, 'paid', fulfillment], postalCode)
  }
}))
