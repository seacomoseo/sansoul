import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { POSTAL_CODE_FORMATS, assertTotalsPolicy, calculateOrderTotals, normalizePostalCode, orderWeightGrams, postalCodeSql, publicQuote } from '../../totals.js'
import { buildCatalog } from '../../scripts/build-catalog.js'
import { handleCheckout } from '../../checkout.js'
import { handleQuote } from '../../quote.js'
import { handleWebhook } from '../../webhook.js'
import { createPaymentProvider } from '../../provider.js'
import { makeStripeSignature } from '../../signature.js'
import { SYNTHETIC_TEST_FIXTURE } from '../../approval.js'
import { MIGRATIONS } from '../migrations.js'
import { createQuoteRequestEnricher } from '../../quote-request.js'

// 14.39: weight tiers for shipping and the 27 EU countries. Synthetic prices and rules,
// shaped like a shop whose catalog prices include 21 % VAT, whose Canarias, Ceuta and
// Melilla buyers pay without VAT by packed weight, and whose EU buyers pay 13 € flat.
const ORIGIN = 'https://shop.example'
const WEBHOOK_SECRET = 'whsec_tiers_fixture'
const kit = '11111111-1111-4111-8111-111111111111'
const pack = '22222222-2222-4222-8222-222222222222'
const loose = '33333333-3333-4333-8333-333333333333'
const inclusive = { mode: 'inclusive', rateBps: 2100 }
const exempt = { mode: 'exempt', rateBps: 0 }
const TIERS = [{ maxWeightGrams: 2000, amountMinor: 1300 }, { maxWeightGrams: 5000, amountMinor: 3700 }, { maxWeightGrams: 10000, amountMinor: 4600 }]
const EU = ['AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'FI', 'FR', 'GR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK']

function policy () {
  const europe = { tax: inclusive, shipping: { amountMinor: 1300, tax: inclusive }, excludedPostalPrefixes: [] }
  return {
    schemaVersion: 2,
    version: 'tiers-v1',
    currency: 'eur',
    minorUnit: 2,
    destinations: {
      ES: {
        tax: inclusive,
        shipping: { amountMinor: 600, tax: inclusive },
        excludedPostalPrefixes: [],
        zones: [{ name: 'canarias-ceuta-melilla', postalPrefixes: ['35', '38', '51', '52'], tax: { ...exempt, removeIncludedBps: 2100 }, shipping: { weightTiers: TIERS, tax: exempt } }]
      },
      ...Object.fromEntries(EU.map(country => [country, structuredClone(europe)]))
    }
  }
}

// One product line of `grams` per unit (null = no weight recorded).
function snapshot (grams, quantity = 1, amount = 12000) {
  return {
    currency: 'eur',
    minorUnit: 2,
    subtotalMinor: amount * quantity,
    items: [{ productId: kit, sku: 'KIT-001', quantity, unitAmountMinor: amount, lineTotalMinor: amount * quantity, weightGrams: grams }]
  }
}

const quote = (grams, postalCode, quantity, country = 'ES') => calculateOrderTotals(snapshot(grams, quantity), policy(), { country, postalCode })

test('weight tiers: 1,5 kg → 13 €, 3 kg → 37 €, 7 kg → 46 €, more than 10 kg → quote; limits are inclusive', () => {
  for (const [grams, quantity, shipping] of [[1500, 1, 1300], [2000, 1, 1300], [2001, 1, 3700], [1500, 2, 3700], [5000, 1, 3700], [3500, 2, 4600], [10000, 1, 4600]]) {
    const totals = quote(grams, '35001', quantity)
    assert.equal(totals.shippingTotalMinor, shipping, `${grams} g × ${quantity}`)
    assert.equal(totals.shippingTaxMinor, 0)
    // Products without the 21 % (120 € → 99,17 €) and shipping exempt.
    assert.equal(totals.subtotalMinor, 9917 * quantity)
    assert.equal(totals.totalMinor, 9917 * quantity + shipping)
    assert.equal(totals.destination.zone, 'canarias-ceuta-melilla')
    assert.equal(publicQuote(totals).shipping_minor, shipping, 'the cart shows the tier amount')
  }
  for (const [grams, quantity] of [[10001, 1], [6000, 2], [null, 1]]) {
    assert.throws(() => quote(grams, '52001', quantity), error => error.code === 'shipping_quote_required', `${grams} g × ${quantity}`)
  }
  // The mainland keeps its flat 6 € whatever the weight.
  assert.equal(quote(12000, '30140', 1).shippingTotalMinor, 600)
  assert.equal(quote(null, '28001', 1).totalMinor, 12600)
})

test('the weight of every line counts, and one line without weight sends the order to quote', () => {
  assert.equal(orderWeightGrams([{ weightGrams: 1100, quantity: 2 }, { weightGrams: 2500, quantity: 1 }]), 4700)
  assert.equal(orderWeightGrams([{ weightGrams: 1100, quantity: 1 }, { weightGrams: null, quantity: 1 }]), null)
  const two = { ...snapshot(1100, 1), subtotalMinor: 24000, items: [snapshot(1100, 1).items[0], { productId: pack, sku: 'PACK-01', quantity: 1, unitAmountMinor: 12000, lineTotalMinor: 12000, weightGrams: 2500 }] }
  assert.equal(calculateOrderTotals(two, policy(), { country: 'ES', postalCode: '38001' }).shippingTotalMinor, 3700)
  two.items[1].weightGrams = null
  assert.throws(() => calculateOrderTotals(two, policy(), { country: 'ES', postalCode: '38001' }), error => error.code === 'shipping_quote_required')
})

test('weight tiers are validated strictly and stay compatible with flat shipping', () => {
  const withShipping = shipping => {
    const value = policy()
    value.destinations.ES.zones[0].shipping = shipping
    return value
  }
  assert.doesNotThrow(() => assertTotalsPolicy(withShipping({ weightTiers: TIERS, tax: exempt, maxUnits: 50 })))
  assert.doesNotThrow(() => assertTotalsPolicy(withShipping({ amountMinor: 600, tax: exempt, maxWeightGrams: 2000 })))
  for (const bad of [
    { weightTiers: TIERS, amountMinor: 600, tax: exempt },
    { weightTiers: TIERS, maxWeightGrams: 10000, tax: exempt },
    { weightTiers: [], tax: exempt },
    { weightTiers: [TIERS[1], TIERS[0]], tax: exempt },
    { weightTiers: [TIERS[0], TIERS[0]], tax: exempt },
    { weightTiers: [{ maxWeightGrams: 0, amountMinor: 100 }], tax: exempt },
    { weightTiers: [{ maxWeightGrams: 2000, amountMinor: -1 }], tax: exempt },
    { weightTiers: [{ maxWeightGrams: 2000, amountMinor: 100, label: 'x' }], tax: exempt },
    { weightTiers: Array.from({ length: 21 }, (_, index) => ({ maxWeightGrams: (index + 1) * 1000, amountMinor: 100 })), tax: exempt },
    { tax: exempt }
  ]) assert.throws(() => assertTotalsPolicy(withShipping(bad)), error => error.code === 'invalid_totals_policy', JSON.stringify(bad))
})

test('EU countries: Spanish VAT included in prices and in the 13 € shipping, no weight limit', () => {
  const totals = quote(25000, '75001', 3, 'FR')
  assert.equal(totals.destination.country, 'FR')
  assert.equal(totals.subtotalMinor, 36000)
  assert.equal(totals.shippingTotalMinor, 1300)
  assert.equal(totals.shippingTaxMinor, 226)
  assert.equal(totals.totalMinor, 37300)
  assert.equal(totals.addedTaxMinor, 0)
  assert.equal(totals.taxMinor, Math.round(36000 * 2100 / 12100) + 226)
  assert.equal(quote(null, 'D02 X285', 1, 'IE').totalMinor, 13300, 'a product without weight still has flat EU shipping')
  // Unknown countries and malformed codes are refused before any pricing.
  assert.throws(() => quote(1000, '8001', 1, 'CH'), error => error.code === 'destination_not_supported')
  assert.throws(() => quote(1000, '7500', 1, 'FR'), error => error.code === 'invalid_postal_code')
})

test('postal codes of the 27 EU countries: normalized forms, rejects, and the SQL predicate agrees with the regex', () => {
  const samples = {
    AT: ['1010', 'A-1010'], BE: ['1000'], BG: ['1000'], CY: ['1010'], CZ: ['110 00'], DE: ['10115', 'D-10115'], DK: ['1050'], EE: ['10111'],
    ES: ['28001', '35001', '52001'], FI: ['00100'], FR: ['75001', '97100'], GR: ['104 31'], HR: ['10000'], HU: ['1051'], IE: ['D02 X285', 'D6W XY12', 'A65 F4E2'],
    IT: ['00184'], LT: ['LT-01100'], LU: ['L-1111', '1111'], LV: ['LV-1050'], MT: ['VLT 1117'], NL: ['1012 ab'], PL: ['00-950'], PT: ['1000-001'],
    RO: ['010011'], SE: ['111 20'], SI: ['1000'], SK: ['811 01']
  }
  const rejects = { AT: ['0100', '10100'], CZ: ['01000'], DE: ['1011'], ES: ['53001', '00001'], GR: ['90431'], IE: ['B02X285', 'D02 X28'], LV: ['6050'], MT: ['VL1117'], NL: ['0123AB', '1012'], PT: ['0100001'], SK: ['71101'] }
  assert.deepEqual(Object.keys(POSTAL_CODE_FORMATS).sort(), [...EU, 'ES'].sort())
  const sqlite = new DatabaseSync(':memory:')
  const matches = (country, code) => sqlite.prepare(`SELECT ${postalCodeSql(country, '?1')} AS ok`).get(code).ok === 1
  for (const [country, codes] of Object.entries(samples)) {
    for (const code of codes) {
      const normalized = normalizePostalCode(country, code)
      assert.ok(normalized, `${country} ${code}`)
      assert.ok(matches(country, normalized), `SQL ${country} ${normalized}`)
    }
  }
  for (const [country, codes] of Object.entries(rejects)) {
    for (const code of codes) {
      assert.equal(normalizePostalCode(country, code), null, `${country} ${code}`)
      assert.ok(!matches(country, code.replace(/[\s-]/g, '').toUpperCase()), `SQL ${country} ${code}`)
    }
  }
  assert.equal(normalizePostalCode('LV', 'lv-1050'), '1050')
  assert.equal(normalizePostalCode('IE', 'd02 x285'), 'D02X285')
  assert.equal(postalCodeSql('CH', 'x'), '0')
  sqlite.close()
})

function buildFixture (destinations, extra = '') {
  const root = mkdtempSync(join(process.env.TMPDIR || tmpdir(), 'commerce-tiers-'))
  try {
    mkdirSync(join(root, 'functions/api/commerce'), { recursive: true })
    mkdirSync(join(root, 'core'), { recursive: true })
    mkdirSync(join(root, 'content/product'), { recursive: true })
    mkdirSync(join(root, 'data'), { recursive: true })
    writeFileSync(join(root, 'functions/api/commerce/checkout.js'), '')
    writeFileSync(join(root, 'core/package.json'), JSON.stringify({ version: '14.39.0' }))
    writeFileSync(join(root, 'content/product/test.es.md'), '---\ntitle: Fixture\ncommerce_id: 11111111-1111-4111-8111-111111111111\nsku: TEST-001\ncommerce_active: true\nprice: 120\ncommerce_weight_kg: 1.1\ncommerce_notice: "Para institutos, el [pack de 3](/producto/pack/)."\n---\n')
    writeFileSync(join(root, 'data/commerce.yml'), 'enabled: true\norigin: "https://shop.example"\ncurrency: eur\nstock_mode: made_to_order\ntotals_policy:\n  version: tiers-v1\n' + extra + '  destinations:\n' + destinations)
    return buildCatalog(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

const SPAIN = "    ES:\n      tax: { mode: inclusive, rate_percent: 21 }\n      shipping: { amount: 6, tax: { mode: inclusive, rate_percent: 21 } }\n"
const zone = shipping => SPAIN + "      zones:\n        - name: canarias-ceuta-melilla\n          postal_prefixes: ['35', '38', '51', '52']\n          tax: { mode: exempt, remove_included_percent: 21 }\n          shipping:\n" + shipping

test('data/commerce.yml compiles weight_tiers (kg and decimal amounts), YAML anchors for many countries and default_country', () => {
  const tiers = '            tax: { mode: exempt }\n            weight_tiers:\n              - { up_to_kg: 2, amount: 13 }\n              - { up_to_kg: 5, amount: 37 }\n              - { up_to_kg: 10, amount: 46.5 }\n'
  const europe = '    FR: &eu\n      tax: { mode: inclusive, rate_percent: 21 }\n      shipping: { amount: 13, tax: { mode: inclusive, rate_percent: 21 } }\n    DE: *eu\n    NL: *eu\n'
  const catalog = buildFixture(zone(tiers) + europe, '  default_country: ES\n')
  const destinations = catalog.checkout.totalsPolicy.destinations
  assert.deepEqual(destinations.ES.zones[0].shipping, { tax: exempt, weightTiers: [{ maxWeightGrams: 2000, amountMinor: 1300 }, { maxWeightGrams: 5000, amountMinor: 3700 }, { maxWeightGrams: 10000, amountMinor: 4650 }] })
  assert.deepEqual(destinations.DE, destinations.FR)
  assert.deepEqual(catalog.checkout.destinationCountries, ['DE', 'ES', 'FR', 'NL'])
  assert.equal(catalog.checkout.totalsPolicy.default_country, undefined, 'default_country only feeds the storefront')
  assert.equal(JSON.stringify(catalog).includes('pack de 3'), false, 'the notice is page text, not catalog data')
  // An empty list (the CMS can save one) means flat shipping.
  assert.equal(buildFixture(zone('            amount: 6\n            tax: { mode: exempt }\n            weight_tiers: []\n')).checkout.totalsPolicy.destinations.ES.zones[0].shipping.amountMinor, 600)
  for (const [bad, error] of [
    [zone('            amount: 6\n' + tiers), /weight_tiers_replace_amount/],
    [zone(tiers + '            max_weight_kg: 10\n'), /weight_tiers_replace_amount/],
    [zone('            tax: { mode: exempt }\n            weight_tiers:\n              - { up_to_kg: 5, amount: 37 }\n              - { up_to_kg: 2, amount: 13 }\n'), /weight_tiers_order/],
    [zone('            tax: { mode: exempt }\n            weight_tiers:\n              - { hasta: 5, amount: 37 }\n'), /weight_tiers/],
    [zone('            tax: { mode: exempt }\n            weight_tiers:\n              - { up_to_kg: dos, amount: 13 }\n'), /weight_tiers/],
    [SPAIN + '    CH:\n      tax: { mode: inclusive, rate_percent: 21 }\n      shipping: { amount: 13, tax: { mode: inclusive, rate_percent: 21 } }\n', /country_not_supported_CH/]
  ]) assert.throws(() => buildFixture(bad), error, bad)
  assert.throws(() => buildFixture(SPAIN, '  default_country: FR\n'), /default_country/)
})

// Real SQLite + migrations: quote, checkout, Stripe parameters and the webhook gate.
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
  const totalsPolicy = policy()
  return {
    schemaVersion: 2,
    enabled: true,
    functionsEnabled: true,
    checkout: { approved: false, legalVersion: null, destinationCountries: Object.keys(totalsPolicy.destinations), taxPolicy: 'included', shippingPolicy: 'flat_rate', totalsPolicy },
    release: 'd'.repeat(64),
    origin: ORIGIN,
    currency: 'eur',
    minorUnit: 2,
    stockMode: 'made_to_order',
    products: [
      { id: kit, sku: 'KIT-001', active: true, quote: false, priceMinor: 12000, weightGrams: 1100, names: { es: 'Kit' } },
      { id: pack, sku: 'PACK-01', active: true, quote: false, priceMinor: 29500, weightGrams: 2500, names: { es: 'Pack de 3' } },
      { id: loose, sku: 'LOOSE-1', active: true, quote: false, priceMinor: 1000, weightGrams: null, names: { es: 'Sin peso' } }
    ]
  }
}

function environment (db) {
  return { COMMERCE_ENV: 'test', COMMERCE_PROVIDER: 'fake', COMMERCE_TEST_FIXTURE: SYNTHETIC_TEST_FIXTURE, COMMERCE_TEST_ORIGIN: ORIGIN, COMMERCE_RATE_LIMIT_SALT: 's'.repeat(32), FAKE_WEBHOOK_SECRET: WEBHOOK_SECRET, COMMERCE_DB: db }
}

function post (path, body, key) {
  return new Request(`${ORIGIN}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN, ...(key ? { 'idempotency-key': key } : {}) }, body: JSON.stringify(body) })
}

async function quoted (env, cat, items, destination) {
  const response = await handleQuote(post('/api/commerce/quote', { items, destination }), env, cat)
  return { status: response.status, body: await response.json() }
}

let eventCounter = 0
async function completed (env, order, country, postalCode) {
  const object = {
    object: 'checkout.session',
    id: order.session_id,
    client_reference_id: order.id,
    metadata: { commerce_order_id: order.id },
    payment_status: 'paid',
    payment_intent: `pi_tiers${order.id.slice(0, 8)}`,
    amount_total: order.amount_total_minor,
    currency: 'eur',
    customer_details: { email: 'cliente@example.invalid', name: 'Cliente Prueba' },
    collected_information: { shipping_details: { name: 'Cliente Prueba', address: { line1: 'Rue Fausse 1', city: 'Ville', country, postal_code: postalCode } } }
  }
  const raw = JSON.stringify({ id: `evt_tiers${++eventCounter}`, type: 'checkout.session.completed', created: Math.floor(Date.now() / 1000), livemode: false, data: { object } })
  const response = await handleWebhook(new Request(`${ORIGIN}/api/commerce/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': await makeStripeSignature(raw, WEBHOOK_SECRET) }, body: raw }), env)
  assert.equal(response.status, 200)
  return env.COMMERCE_DB.sqlite.prepare('SELECT fulfillment_status FROM orders WHERE id = ?').get(order.id).fulfillment_status
}

async function paidOrder (env, cat, key, items, destination) {
  const { body } = await quoted(env, cat, items, destination)
  const response = await handleCheckout(post('/api/commerce/checkout', { items, destination, quote: { policy_version: body.quote.policy_version, total_minor: body.quote.total_minor } }, key), env, cat)
  assert.equal(response.status, 201)
  return { quote: body.quote, order: env.COMMERCE_DB.sqlite.prepare('SELECT * FROM orders WHERE id = ?').get((await response.json()).order_id) }
}

test('API quote by weight for 35001 and 52001, quote above 10 kg or without weight, mainland unchanged', async () => {
  const env = environment(database())
  const cat = catalog()
  const cases = [
    [[{ id: kit, quantity: 1 }], 1300], // 1,1 kg
    [[{ id: pack, quantity: 1 }], 3700], // 2,5 kg
    [[{ id: pack, quantity: 2 }, { id: kit, quantity: 1 }], 4600], // 6,1 kg
    [[{ id: pack, quantity: 4 }], null], // 10 kg + 0 → exactly 10 kg is the last tier
    [[{ id: pack, quantity: 4 }, { id: kit, quantity: 1 }], 'quote'], // 11,1 kg
    [[{ id: kit, quantity: 1 }, { id: loose, quantity: 1 }], 'quote']
  ]
  for (const postalCode of ['35001', '52001']) {
    for (const [items, shipping] of cases) {
      const { status, body } = await quoted(env, cat, items, { country: 'ES', postalCode })
      if (shipping === 'quote') {
        assert.equal(status, 409, JSON.stringify(items))
        assert.equal(body.error, 'shipping_quote_required')
      } else {
        assert.equal(status, 200, JSON.stringify(items))
        assert.equal(body.quote.shipping_minor, shipping ?? 4600)
        assert.equal(body.quote.tax_minor, 0)
      }
    }
  }
  const mainland = await quoted(env, cat, [{ id: pack, quantity: 4 }, { id: kit, quantity: 1 }], { country: 'ES', postalCode: '30140' })
  assert.equal(mainland.status, 200)
  assert.equal(mainland.body.quote.shipping_minor, 600)
  assert.equal(mainland.body.quote.total_minor, 4 * 29500 + 12000 + 600)
})

test('EU order end to end: Stripe asks for an address in the quoted country and the webhook checks country and code', async () => {
  const env = environment(database())
  const cat = catalog()
  const items = [{ id: kit, quantity: 1 }, { id: loose, quantity: 2 }]
  const { quote: priced, order } = await paidOrder(env, cat, 'tiers-key-0001', items, { country: 'FR', postalCode: '75001' })
  assert.deepEqual(priced, { policy_version: 'tiers-v1', country: 'FR', currency: 'eur', subtotal_minor: 14000, shipping_minor: 1300, tax_minor: Math.round(12000 * 2100 / 12100) + Math.round(2000 * 2100 / 12100) + 226, added_tax_minor: 0, total_minor: 15300 })
  const snapshot = JSON.parse(order.snapshot_json)
  assert.equal(snapshot.totals.destination.country, 'FR')

  const sent = []
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    sent.push(new URLSearchParams(String(init.body)))
    return new Response(JSON.stringify({ id: 'cs_test_tiers', object: 'checkout.session', url: 'https://checkout.stripe.com/c/pay/cs_test_tiers', status: 'open', payment_status: 'unpaid', amount_total: 15300, currency: 'eur', livemode: false, client_reference_id: snapshot.orderId, metadata: { commerce_order_id: snapshot.orderId }, created: Math.floor(Date.now() / 1000), expires_at: Math.floor(Date.now() / 1000) + 86400 }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  try {
    const provider = createPaymentProvider({ COMMERCE_ENV: 'test', COMMERCE_PROVIDER: 'stripe', STRIPE_SECRET_KEY: 'rk_test_tiers_fixture', STRIPE_WEBHOOK_SECRET: 'whsec_tiers' })
    await provider.createCheckoutSession({ snapshot, providerIdempotencyKey: snapshot.orderId, catalog: cat })
  } finally {
    globalThis.fetch = originalFetch
  }
  assert.equal(sent[0].get('shipping_address_collection[allowed_countries][0]'), 'FR')
  assert.equal(sent[0].get('shipping_options[0][shipping_rate_data][fixed_amount][amount]'), '1300')
  assert.equal(await completed(env, order, 'FR', '75 001'), 'ready')

  // Another country or a malformed code is held for review.
  const other = await paidOrder(env, cat, 'tiers-key-0002', items, { country: 'FR', postalCode: '69001' })
  assert.equal(await completed(env, other.order, 'DE', '10115'), 'inventory_exception')
  const third = await paidOrder(env, cat, 'tiers-key-0003', items, { country: 'NL', postalCode: '1012 AB' })
  assert.equal(await completed(env, third.order, 'NL', '1012'), 'inventory_exception')
  const irish = await paidOrder(env, cat, 'tiers-key-0004', items, { country: 'IE', postalCode: 'D02X285' })
  assert.equal(await completed(env, irish.order, 'IE', 'd02 x285'), 'ready')

  // An island order priced by weight passes only with an island address.
  const island = await paidOrder(env, cat, 'tiers-key-0005', [{ id: pack, quantity: 1 }], { country: 'ES', postalCode: '35001' })
  assert.equal(island.quote.shipping_minor, 3700)
  assert.equal(island.order.amount_total_minor, Math.round(29500 * 10000 / 12100) + 3700)
  assert.equal(await completed(env, island.order, 'ES', '28001'), 'inventory_exception')
})

test('a cart quote request above the last tier says the weight and how far the rates go', () => {
  const enrich = createQuoteRequestEnricher(catalog())
  const reasons = cart => {
    const result = enrich({ spec: { lang: 'es', enrich: { cart: 'Carrito' } }, fields: [['Carrito', JSON.stringify(cart)]], site: 'shop.example', submissionId: 'x' })
    return new Map(result.fields).get('Motivo del presupuesto')
  }
  assert.equal(reasons({ items: [{ id: pack, quantity: 4 }, { id: kit, quantity: 1 }], country: 'ES', postalCode: '35001' }), 'Peso total 11,1 kg (la tarifa de envío por peso llega hasta 10 kg)')
  assert.match(reasons({ items: [{ id: kit, quantity: 1 }, { id: loose, quantity: 1 }], country: 'ES', postalCode: '35001' }), /Sin peso registrado: Sin peso/)
  assert.match(reasons({ items: [{ id: kit, quantity: 1 }], country: 'ES', postalCode: '35001' }), /Ninguno según la tarifa/)
})
