import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { applyChargedPrices, calculateOrderTotals, isEligibleDestination, publicQuote } from '../../totals.js'
import { buildOrderSnapshot } from '../../catalog.js'
import { buildCatalog } from '../../scripts/build-catalog.js'
import { handleCheckout } from '../../checkout.js'
import { handleQuote } from '../../quote.js'
import { handleWebhook } from '../../webhook.js'
import { buildInvoiceData } from '../../invoice.js'
import { createPaymentProvider } from '../../provider.js'
import { makeStripeSignature } from '../../signature.js'
import { SYNTHETIC_TEST_FIXTURE } from '../../approval.js'
import { MIGRATIONS } from '../migrations.js'

// Postal zones (14.35). Synthetic prices and rules, shaped like a shop whose catalog
// prices include 21 % VAT and whose Canarias, Ceuta and Melilla buyers pay without it.
const ORIGIN = 'https://shop.example'
const firstId = '11111111-1111-4111-8111-111111111111'
const secondId = '22222222-2222-4222-8222-222222222222'
const WEBHOOK_SECRET = 'whsec_zones_fixture'
const ISLANDS = ['35', '38', '51', '52']
const inclusive = { mode: 'inclusive', rateBps: 2100 }
const copy = value => JSON.parse(JSON.stringify(value))

function policy ({ shippingTax = { mode: 'exempt', rateBps: 0 }, zoneExtra = {} } = {}) {
  return {
    schemaVersion: 2,
    version: 'zones-v1',
    currency: 'eur',
    minorUnit: 2,
    destinations: {
      ES: {
        tax: inclusive,
        shipping: { amountMinor: 600, tax: inclusive },
        excludedPostalPrefixes: [],
        zones: [{
          name: 'canarias-ceuta-melilla',
          postalPrefixes: ISLANDS,
          tax: { mode: 'exempt', rateBps: 0, removeIncludedBps: 2100 },
          shipping: { amountMinor: 600, tax: shippingTax },
          ...zoneExtra
        }]
      }
    }
  }
}

function snapshot (quantity = 1, amount = 2290) {
  return {
    currency: 'eur',
    minorUnit: 2,
    subtotalMinor: amount * quantity,
    items: [{ productId: firstId, sku: 'SKU-001', name: 'Modelo A', quantity, unitAmountMinor: amount, lineTotalMinor: amount * quantity, weightGrams: 500 }]
  }
}

test('a zone without VAT takes the included 21 % out of the price: 22,90 € → 18,93 €, shipping 6 € exempt', () => {
  const result = calculateOrderTotals(snapshot(), policy(), { country: 'ES', postalCode: '35001' })
  assert.deepEqual(result.destination, { country: 'ES', zone: 'canarias-ceuta-melilla', excludedPostalPrefixes: [], includedPostalPrefixes: ISLANDS })
  assert.equal(result.subtotalMinor, 1893)
  assert.equal(result.catalogSubtotalMinor, 2290)
  assert.equal(result.removedTaxMinor, 397)
  assert.equal(result.taxMinor, 0)
  assert.equal(result.addedTaxMinor, 0)
  assert.equal(result.shippingBaseMinor, 600)
  assert.deepEqual(result.shippingTax, { mode: 'exempt', rateBps: 0 })
  assert.equal(result.totalMinor, 2493)
  assert.deepEqual(result.lines[0], { productId: firstId, sku: 'SKU-001', quantity: 1, unitAmountMinor: 1893, lineTotalMinor: 1893, taxMode: 'exempt', taxRateBps: 0, netMinor: 1893, taxMinor: 0, totalMinor: 1893 })
  assert.deepEqual(publicQuote(result), { policy_version: 'zones-v1', country: 'ES', currency: 'eur', subtotal_minor: 2290, shipping_minor: 600, tax_minor: 0, added_tax_minor: 0, removed_tax_minor: 397, total_minor: 2493 })
})

test('the deduction is per unit, so unit × quantity stays exact for the provider', () => {
  const s = snapshot(3)
  const result = calculateOrderTotals(s, policy(), { country: 'ES', postalCode: '38400' })
  assert.equal(result.subtotalMinor, 1893 * 3)
  assert.equal(result.totalMinor, 1893 * 3 + 600)
  const charged = applyChargedPrices(s, result)
  assert.deepEqual(charged.items[0], { ...s.items[0], catalogUnitAmountMinor: 2290, unitAmountMinor: 1893, lineTotalMinor: 5679 })
  assert.equal(charged.subtotalMinor, 5679)
  assert.equal(charged.items.reduce((sum, item) => sum + item.lineTotalMinor, 0) + result.shippingBaseMinor + result.addedTaxMinor, result.totalMinor)
  // The catalog snapshot is not mutated.
  assert.equal(s.items[0].unitAmountMinor, 2290)
})

test('shipping can also drop its included VAT, and an exclusive zone rate applies on the price without VAT', () => {
  const both = calculateOrderTotals(snapshot(), policy({ shippingTax: { mode: 'exempt', rateBps: 0, removeIncludedBps: 2100 } }), { country: 'ES', postalCode: '51001' })
  assert.equal(both.shippingBaseMinor, 496)
  assert.equal(both.removedTaxMinor, 397 + 104)
  assert.equal(both.totalMinor, 1893 + 496)
  assert.deepEqual(publicQuote(both), { policy_version: 'zones-v1', country: 'ES', currency: 'eur', subtotal_minor: 2290, shipping_minor: 600, tax_minor: 0, added_tax_minor: 0, removed_tax_minor: 501, total_minor: 2389 })
  const p = policy()
  p.destinations.ES.zones[0].tax = { mode: 'exclusive', rateBps: 700, removeIncludedBps: 2100 }
  const igic = calculateOrderTotals(snapshot(), p, { country: 'ES', postalCode: '35001' })
  assert.equal(igic.subtotalMinor, 1893)
  assert.equal(igic.addedTaxMinor, 133)
  assert.equal(igic.totalMinor, 1893 + 133 + 600)
})

test('outside the zones nothing changes, and the stored destination excludes every zone prefix', () => {
  const result = calculateOrderTotals(snapshot(), policy(), { country: 'ES', postalCode: '28001' })
  assert.deepEqual(result.destination, { country: 'ES', excludedPostalPrefixes: ISLANDS })
  assert.equal(result.subtotalMinor, 2290)
  assert.equal(result.removedTaxMinor, undefined)
  assert.equal(result.catalogSubtotalMinor, undefined)
  assert.equal(result.totalMinor, 2890)
  assert.equal(result.lines[0].unitAmountMinor, undefined)
  assert.equal(applyChargedPrices(snapshot(), result).items[0].catalogUnitAmountMinor, undefined)
  assert.equal(publicQuote(result).removed_tax_minor, undefined)
  // Excluded prefixes still send a postal area to quote, inside or outside zones.
  const p = policy()
  p.destinations.ES.excludedPostalPrefixes = ['07']
  assert.throws(() => calculateOrderTotals(snapshot(), p, { country: 'ES', postalCode: '07001' }), error => error.code === 'destination_quote_required')
})

test('the address collected later must fall where the quote was priced', () => {
  const island = calculateOrderTotals(snapshot(), policy(), { country: 'ES', postalCode: '35001' }).destination
  const mainland = calculateOrderTotals(snapshot(), policy(), { country: 'ES', postalCode: '28001' }).destination
  assert.equal(isEligibleDestination(island, 'ES', '38 400'), true)
  assert.equal(isEligibleDestination(island, 'ES', '52001'), true)
  assert.equal(isEligibleDestination(island, 'ES', '28001'), false)
  assert.equal(isEligibleDestination(mainland, 'ES', '28001'), true)
  assert.equal(isEligibleDestination(mainland, 'ES', '35001'), false)
  assert.equal(isEligibleDestination({ ...island, includedPostalPrefixes: 'bad' }, 'ES', '35001'), false)
})

test('zone and deduction settings are validated strictly', () => {
  const bad = change => {
    const p = policy()
    change(p)
    assert.throws(() => calculateOrderTotals(snapshot(), p, { country: 'ES', postalCode: '28001' }), error => error.code === 'invalid_totals_policy')
  }
  bad(p => { p.destinations.ES.zones = [] })
  bad(p => { p.destinations.ES.zones[0].postalPrefixes = [] })
  bad(p => { p.destinations.ES.zones[0].name = 'Canarias' })
  bad(p => { p.destinations.ES.zones.push({ ...copy(p.destinations.ES.zones[0]), name: 'other', postalPrefixes: ['350'] }) })
  bad(p => { p.destinations.ES.zones.push({ ...copy(p.destinations.ES.zones[0]), postalPrefixes: ['07'] }) })
  bad(p => { p.destinations.ES.excludedPostalPrefixes = ['3'] })
  bad(p => { p.destinations.ES.zones[0].tax = { mode: 'inclusive', rateBps: 2100, removeIncludedBps: 2100 } })
  bad(p => { p.destinations.ES.zones[0].tax.removeIncludedBps = 0 })
  bad(p => { p.destinations.ES.zones[0].unknown = true })
  // A carve-out inside a zone (excluded prefix longer than the zone one) is allowed.
  const p = policy()
  p.destinations.ES.excludedPostalPrefixes = ['3500']
  assert.throws(() => calculateOrderTotals(snapshot(), p, { country: 'ES', postalCode: '35001' }), error => error.code === 'destination_quote_required')
  assert.equal(calculateOrderTotals(snapshot(), p, { country: 'ES', postalCode: '35100' }).totalMinor, 2493)
})

function buildFixture (zones, extra = {}) {
  const root = mkdtempSync(join(process.env.TMPDIR || tmpdir(), 'commerce-zones-'))
  try {
    mkdirSync(join(root, 'functions/api/commerce'), { recursive: true })
    mkdirSync(join(root, 'core'), { recursive: true })
    mkdirSync(join(root, 'content/product'), { recursive: true })
    mkdirSync(join(root, 'data'), { recursive: true })
    writeFileSync(join(root, 'functions/api/commerce/checkout.js'), '')
    writeFileSync(join(root, 'core/package.json'), JSON.stringify({ version: '14.35.0' }))
    writeFileSync(join(root, 'content/product/test.es.md'), '---\ntitle: Fixture\ncommerce_id: 11111111-1111-4111-8111-111111111111\nsku: TEST-001\ncommerce_active: true\nprice: 22.90\n---\n')
    writeFileSync(join(root, 'data/commerce.yml'), 'enabled: true\norigin: "https://shop.example"\ncurrency: eur\nstock_mode: made_to_order\ntotals_policy:\n  version: zones-v1\n  destinations:\n    ES:\n      tax: { mode: inclusive, rate_percent: 21 }\n      shipping: { amount: 6, tax: { mode: inclusive, rate_percent: 21 } }\n' + zones)
    for (const [file, text] of Object.entries(extra)) writeFileSync(join(root, file), text)
    return buildCatalog(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

test('data/commerce.yml compiles zones with remove_included_percent; an empty list means no zones', () => {
  const catalog = buildFixture("      zones:\n        - name: canarias-ceuta-melilla\n          postal_prefixes: ['35', '38', '51', '52']\n          tax: { mode: exempt, remove_included_percent: 21 }\n          shipping: { amount: 6, tax: { mode: exempt } }\n")
  assert.deepEqual(catalog.checkout.totalsPolicy.destinations.ES.zones, [{
    name: 'canarias-ceuta-melilla',
    postalPrefixes: ISLANDS,
    tax: { mode: 'exempt', rateBps: 0, removeIncludedBps: 2100 },
    shipping: { amountMinor: 600, tax: { mode: 'exempt', rateBps: 0 } }
  }])
  assert.equal(buildFixture('      zones: []\n').checkout.totalsPolicy.destinations.ES.zones, undefined)
  assert.throws(() => buildFixture('      zones:\n        - name: x\n          postal_prefixes: [35]\n          tax: { mode: exempt }\n          shipping: { amount: 6, tax: { mode: exempt } }\n'), /invalid_totals_policy/)
  assert.throws(() => buildFixture("      zones:\n        - name: x\n          prefixes: ['35']\n          tax: { mode: exempt }\n          shipping: { amount: 6, tax: { mode: exempt } }\n"), /invalid_totals_policy/)
  assert.throws(() => buildFixture("      zones:\n        - name: x\n          postal_prefixes: ['35']\n          tax: { mode: inclusive, rate_percent: 21, remove_included_percent: 21 }\n          shipping: { amount: 6, tax: { mode: exempt } }\n"), /invalid_totals_policy/)
})

test('data/commerce_quote.yml is validated and drives the cart quote flag of the proformas', () => {
  const invoice = 'invoice:\n  enabled: true\n  seller:\n    name: Titular\n    tax_id: 00000000T\n    address: [Calle 1]\n'
  assert.equal(buildFixture(invoice).quotes, undefined)
  assert.ok(buildFixture(invoice, { 'data/commerce_quote.yml': 'enabled: true\nwhen:\n  units_over: 10\n  postal_prefixes: [\'35\']\nfields:\n  phone: required\n  comments: hidden\n' }).quotes)
  assert.equal(buildFixture(invoice + 'cart_quote: true\n', { 'data/commerce_quote.yml': 'enabled: false\n' }).quotes, undefined)
  assert.ok(buildFixture(invoice + 'cart_quote: true\n', { 'data/commerce_quote.yml': '# only comments\n' }).quotes)
  for (const [bad, error] of [
    ['enabled: yes please\n', /enabled_must_be_boolean/],
    ['other: 1\n', /unknown_key/],
    ['when:\n  units_over: -1\n', /invalid_when_units_over/],
    ['when:\n  postal_prefixes: [35]\n', /invalid_when_postal_prefixes/],
    ['fields:\n  phone: maybe\n', /invalid_fields/],
    ['contact_url: javascript:alert(1)\n', /invalid_contact_url/]
  ]) assert.throws(() => buildFixture('', { 'data/commerce_quote.yml': bad }), error, bad)
})

// Real SQLite + migrations: quote, checkout, Stripe parameters, webhook gate and invoice.
function database () {
  const sqlite = new DatabaseSync(':memory:')
  sqlite.exec('PRAGMA foreign_keys = ON')
  for (const name of MIGRATIONS) sqlite.exec(readFileSync(new URL(`../../migrations/${name}`, import.meta.url), 'utf8'))
  return {
    sqlite,
    prepare (sql) {
      const statement = sqlite.prepare(sql)
      let args = []
      return {
        bind (...values) { args = values; return this },
        async first () { return statement.get(...args) || null },
        async all () { return { results: statement.all(...args) } },
        async run () { return { meta: statement.run(...args) } }
      }
    },
    async batch (statements) {
      sqlite.exec('BEGIN')
      try {
        const result = []
        for (const statement of statements) result.push(await statement.run())
        sqlite.exec('COMMIT')
        return result
      } catch (error) { sqlite.exec('ROLLBACK'); throw error }
    }
  }
}

function catalog () {
  return {
    schemaVersion: 2,
    enabled: true,
    functionsEnabled: true,
    checkout: { approved: false, legalVersion: null, destinationCountries: ['ES'], taxPolicy: 'included', shippingPolicy: 'flat_rate', totalsPolicy: policy() },
    release: 'c'.repeat(64),
    origin: ORIGIN,
    currency: 'eur',
    minorUnit: 2,
    stockMode: 'made_to_order',
    products: [
      { id: firstId, sku: 'SKU-001', active: true, quote: false, priceMinor: 2290, weightGrams: 500, names: { es: 'Modelo A' } },
      { id: secondId, sku: 'SKU-002', active: true, quote: false, priceMinor: 1050, weightGrams: 200, names: { es: 'Modelo B' } }
    ]
  }
}

function environment (db) {
  return { COMMERCE_ENV: 'test', COMMERCE_PROVIDER: 'fake', COMMERCE_TEST_FIXTURE: SYNTHETIC_TEST_FIXTURE, COMMERCE_TEST_ORIGIN: ORIGIN, COMMERCE_RATE_LIMIT_SALT: 's'.repeat(32), FAKE_WEBHOOK_SECRET: WEBHOOK_SECRET, COMMERCE_DB: db }
}

function post (path, body, key) {
  return new Request(`${ORIGIN}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN, ...(key ? { 'idempotency-key': key } : {}) }, body: JSON.stringify(body) })
}

const items = [{ id: firstId, quantity: 2 }, { id: secondId, quantity: 1 }]

async function paidOrder (env, cat, key, destination) {
  const quoted = await (await handleQuote(post('/api/commerce/quote', { items, destination }), env, cat)).json()
  const response = await handleCheckout(post('/api/commerce/checkout', { items, destination, quote: { policy_version: quoted.quote.policy_version, total_minor: quoted.quote.total_minor } }, key), env, cat)
  assert.equal(response.status, 201)
  return { quote: quoted.quote, order: env.COMMERCE_DB.sqlite.prepare('SELECT * FROM orders WHERE id = ?').get((await response.json()).order_id) }
}

let eventCounter = 0
async function completed (env, order, postalCode) {
  const object = {
    object: 'checkout.session',
    id: order.session_id,
    client_reference_id: order.id,
    metadata: { commerce_order_id: order.id },
    payment_status: 'paid',
    payment_intent: `pi_zones${order.id.slice(0, 8)}`,
    amount_total: order.amount_total_minor,
    currency: 'eur',
    customer_details: { email: 'cliente@example.invalid', name: 'Cliente Prueba' },
    collected_information: { shipping_details: { name: 'Cliente Prueba', address: { line1: 'Calle Falsa 1', city: 'Ciudad', country: 'ES', postal_code: postalCode } } }
  }
  const raw = JSON.stringify({ id: `evt_zones${++eventCounter}`, type: 'checkout.session.completed', created: Math.floor(Date.now() / 1000), livemode: false, data: { object } })
  const response = await handleWebhook(new Request(`${ORIGIN}/api/commerce/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': await makeStripeSignature(raw, WEBHOOK_SECRET) }, body: raw }), env)
  assert.equal(response.status, 200)
  return env.COMMERCE_DB.sqlite.prepare('SELECT fulfillment_status FROM orders WHERE id = ?').get(order.id).fulfillment_status
}

test('island order end to end: quote, snapshot, Stripe lines, webhook gate and exempt invoice agree', async () => {
  const db = database()
  const env = environment(db)
  const cat = catalog()
  const { quote, order } = await paidOrder(env, cat, 'zones-key-0001', { country: 'ES', postalCode: '35001' })
  // 2 × 18,93 + 8,68 (10,50 without 21 %) + 6 € shipping.
  assert.deepEqual(quote, { policy_version: 'zones-v1', country: 'ES', currency: 'eur', subtotal_minor: 5630, shipping_minor: 600, tax_minor: 0, added_tax_minor: 0, removed_tax_minor: 976, total_minor: 5254 })
  assert.equal(order.amount_total_minor, 5254)
  const snapshot = JSON.parse(order.snapshot_json)
  assert.deepEqual(snapshot.items.map(item => [item.sku, item.catalogUnitAmountMinor, item.unitAmountMinor, item.lineTotalMinor]), [['SKU-001', 2290, 1893, 3786], ['SKU-002', 1050, 868, 868]])
  assert.equal(snapshot.subtotalMinor, 4654)
  assert.equal(snapshot.totals.destination.zone, 'canarias-ceuta-melilla')
  assert.doesNotMatch(order.snapshot_json, /35001/, 'postal code is not stored before payment')

  // Stripe receives the charged unit prices and the 6 € shipping; the total matches.
  const sent = []
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    sent.push(new URLSearchParams(String(init.body)))
    return new Response(JSON.stringify({ id: 'cs_test_zones', object: 'checkout.session', url: 'https://checkout.stripe.com/c/pay/cs_test_zones', status: 'open', payment_status: 'unpaid', amount_total: 5254, currency: 'eur', livemode: false, client_reference_id: snapshot.orderId, metadata: { commerce_order_id: snapshot.orderId }, created: Math.floor(Date.now() / 1000), expires_at: Math.floor(Date.now() / 1000) + 86400 }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  try {
    const provider = createPaymentProvider({ COMMERCE_ENV: 'test', COMMERCE_PROVIDER: 'stripe', STRIPE_SECRET_KEY: 'rk_test_zones_fixture', STRIPE_WEBHOOK_SECRET: 'whsec_zones' })
    await provider.createCheckoutSession({ snapshot, providerIdempotencyKey: snapshot.orderId, catalog: cat })
  } finally {
    globalThis.fetch = originalFetch
  }
  const form = sent[0]
  assert.equal(form.get('line_items[0][price_data][unit_amount]'), '1893')
  assert.equal(form.get('line_items[0][quantity]'), '2')
  assert.equal(form.get('line_items[1][price_data][unit_amount]'), '868')
  assert.equal(form.get('line_items[2][price_data][unit_amount]'), null, 'no tax line: nothing is added')
  assert.equal(form.get('shipping_options[0][shipping_rate_data][fixed_amount][amount]'), '600')
  assert.equal(form.get('shipping_address_collection[allowed_countries][0]'), 'ES')

  // A Canarias/Ceuta/Melilla address passes; a mainland one is held for review.
  assert.equal(await completed(env, order, '38 400'), 'ready')
  const invoice = buildInvoiceData({
    order: db.sqlite.prepare('SELECT * FROM orders WHERE id = ?').get(order.id),
    details: { buyer_name: 'Cliente Prueba', address_line1: 'Calle Falsa 1', postal_code: '38400', locality: 'Ciudad', country_code: 'ES' },
    config: { language: 'es', timezone: 'Europe/Madrid', seller: { name: 'Titular Ficticia', taxId: '00000000T', address: ['Calle Inventada 4'] }, series: { prefix: 'WEB', digits: 4 }, itemLabel: '{name}', exemptNote: 'Operación exenta de IVA (art. 21 Ley 37/1992)' },
    issuedAt: Math.floor(Date.now() / 1000)
  })
  assert.deepEqual(invoice.lines.map(line => [line.unitMinor, line.totalMinor, line.taxMode]), [[1893, 3786, 'exempt'], [868, 868, 'exempt']])
  assert.deepEqual(invoice.shipping && [invoice.shipping.totalMinor, invoice.shipping.taxMode], [600, 'exempt'])
  assert.deepEqual(invoice.taxes, [{ mode: 'exempt', rateBps: 0, baseMinor: 5254, taxMinor: 0 }])
  assert.equal(invoice.totalMinor, 5254)
  assert.equal(invoice.exemptNote, 'Operación exenta de IVA (art. 21 Ley 37/1992)')

  const other = await paidOrder(env, cat, 'zones-key-0002', { country: 'ES', postalCode: '52001' })
  assert.equal(await completed(env, other.order, '28001'), 'inventory_exception')
})

test('a mainland order paid with an island address is held: zone prefixes are excluded outside the zone', async () => {
  const db = database()
  const env = environment(db)
  const { quote, order } = await paidOrder(env, catalog(), 'zones-key-0003', { country: 'ES', postalCode: '28001' })
  assert.equal(quote.total_minor, 2 * 2290 + 1050 + 600)
  assert.equal(quote.removed_tax_minor, undefined)
  assert.equal(JSON.parse(order.snapshot_json).items[0].catalogUnitAmountMinor, undefined)
  assert.equal(await completed(env, order, '35001'), 'inventory_exception')
  const ok = await paidOrder(env, catalog(), 'zones-key-0004', { country: 'ES', postalCode: '28001' })
  assert.equal(await completed(env, ok.order, '08001'), 'ready')
})

test('buildOrderSnapshot stays catalog-priced: only quoteOrder applies the zone price', () => {
  const s = buildOrderSnapshot(catalog(), [{ id: firstId, quantity: 1 }], '33333333-3333-4333-8333-333333333333')
  assert.equal(s.items[0].unitAmountMinor, 2290)
})
