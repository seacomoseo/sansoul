import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { handleCheckout } from '../../checkout.js'
import { handleQuote } from '../../quote.js'
import { handleWebhook } from '../../webhook.js'
import { dispatchScheduledNotices, handleAdmin } from '../../admin.js'
import { purgeRecoveryEmails } from '../../maintenance.js'
import { createPaymentProvider, fakeSessionFor } from '../../provider.js'
import { makeStripeSignature } from '../../signature.js'
import { SYNTHETIC_TEST_FIXTURE } from '../../approval.js'
import { buildCatalog } from '../../scripts/build-catalog.js'
import { MIGRATIONS } from '../migrations.js'

// Recovery of unfinished checkouts (14.37) on real SQLite with the original
// migrations, the fake payment provider and a fake Gmail. Synthetic data only.
const ORIGIN = 'https://shop.example'
const productId = '11111111-1111-4111-8111-111111111111'
const MADRID = { country: 'ES', postalCode: '28001' }
const WEBHOOK_SECRET = 'whsec_recovery_fixture'
const SEND = 'https://www.googleapis.com/auth/gmail.send'
const RECOVERY_URL = 'https://buy.stripe.com/r/test_recoveryfixture'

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

function catalog (recovery = { version: 'recovery-v1', expiresAfterSeconds: 3600, delaySeconds: 0, retentionDays: 30 }, overrides = {}) {
  return {
    schemaVersion: 2,
    enabled: true,
    functionsEnabled: true,
    checkout: {
      approved: false,
      legalVersion: null,
      destinationCountries: ['ES'],
      taxPolicy: 'calculated',
      shippingPolicy: 'flat_rate',
      totalsPolicy: {
        schemaVersion: 2,
        version: 'fixture-recovery',
        currency: 'eur',
        minorUnit: 2,
        destinations: { ES: { tax: { mode: 'inclusive', rateBps: 2100 }, shipping: { amountMinor: 600, tax: { mode: 'inclusive', rateBps: 2100 } }, excludedPostalPrefixes: [] } }
      }
    },
    release: 'c'.repeat(64),
    origin: ORIGIN,
    currency: 'eur',
    minorUnit: 2,
    stockMode: 'made_to_order',
    products: [{ id: productId, sku: 'SKU-REC', active: true, quote: false, priceMinor: 2290, weightGrams: 300, names: { es: 'Modelo de prueba' } }],
    ...(recovery ? { recovery } : {}),
    ...overrides
  }
}

function environment (db, overrides = {}) {
  return {
    COMMERCE_ENV: 'test',
    COMMERCE_PROVIDER: 'fake',
    COMMERCE_TEST_FIXTURE: SYNTHETIC_TEST_FIXTURE,
    COMMERCE_TEST_ORIGIN: ORIGIN,
    COMMERCE_RATE_LIMIT_SALT: 's'.repeat(32),
    FAKE_WEBHOOK_SECRET: WEBHOOK_SECRET,
    COMMERCE_DB: db,
    COMMERCE_ADMIN_TOKEN: 'a'.repeat(40),
    COMMERCE_NOTIFY_TO: 'tienda@example.invalid',
    FORMS_GMAIL_DEFAULT: 'sender',
    FORMS_GMAIL_CREDENTIALS: JSON.stringify({ sender: { account: 'sender@example.invalid', client_id: 'cid', client_secret: 'csecret', refresh_token: 'rtoken' } }),
    ...overrides
  }
}

function post (path, body, key) {
  return new Request(`${ORIGIN}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN, ...(key ? { 'idempotency-key': key } : {}) },
    body: JSON.stringify(body)
  })
}

const items = [{ id: productId, quantity: 1 }]

async function checkout (env, cat, key, extra = {}) {
  const quoted = await (await handleQuote(post('/api/commerce/quote', { items, destination: MADRID }), env, cat)).json()
  if (!quoted.quote) throw new Error(`quote failed: ${JSON.stringify(quoted)}`)
  const response = await handleCheckout(post('/api/commerce/checkout', { items, destination: MADRID, quote: { policy_version: quoted.quote.policy_version, total_minor: quoted.quote.total_minor }, locale: 'es', ...extra }, key), env, cat)
  return { status: response.status, body: await response.json() }
}

let eventCounter = 0
async function webhook (env, type, order, object = {}) {
  const event = {
    id: `evt_recovery${++eventCounter}`,
    type,
    created: Math.floor(Date.now() / 1000),
    livemode: false,
    data: {
      object: {
        object: 'checkout.session',
        id: order.session_id,
        client_reference_id: order.id,
        metadata: { commerce_order_id: order.id, purpose: 'order' },
        payment_status: 'unpaid',
        payment_intent: null,
        amount_total: order.amount_total_minor,
        currency: 'eur',
        ...object
      }
    }
  }
  const raw = JSON.stringify(event)
  const response = await handleWebhook(new Request(`${ORIGIN}/api/commerce/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'stripe-signature': await makeStripeSignature(raw, WEBHOOK_SECRET) },
    body: raw
  }), env)
  return { status: response.status, body: await response.json() }
}

const expired = (env, order, extra = {}) => webhook(env, 'checkout.session.expired', order, {
  status: 'expired',
  after_expiration: { recovery: { enabled: true, allow_promotion_codes: false, url: RECOVERY_URL, expires_at: Math.floor(Date.now() / 1000) + 30 * 86400 } },
  ...extra
})

function gmail () {
  const sent = []
  const fetch = async (url, init = {}) => {
    const href = String(url)
    if (href.startsWith('https://oauth2.googleapis.com/tokeninfo')) return new Response(JSON.stringify({ email: 'sender@example.invalid', scope: `${SEND} openid` }))
    if (href.startsWith('https://oauth2.googleapis.com/token')) return new Response(JSON.stringify({ access_token: 'at', expires_in: 3600, scope: SEND }))
    if (href.startsWith('https://gmail.googleapis.com/')) {
      sent.push(Buffer.from(await new Response(init.body).arrayBuffer()).toString('utf8'))
      return new Response(JSON.stringify({ id: `m${sent.length}` }))
    }
    throw new Error(`unexpected ${href}`)
  }
  return { fetch, sent }
}

const decode = mime => mime.split(/\r\n\r\n/).slice(1).map(part => {
  const base64 = part.split('\r\n--')[0].replace(/\r\n/g, '')
  return /^[A-Za-z0-9+/=]+$/.test(base64) ? Buffer.from(base64, 'base64').toString('utf8') : part
}).join('\n')

// The synthetic fixture skips real delivery; the notices run without it, on fake Gmail.
const mailing = env => ({ ...env, COMMERCE_TEST_FIXTURE: undefined })
const orderOf = (db, id) => db.sqlite.prepare('SELECT * FROM orders WHERE id = ?').get(id)
const recoveryOf = (db, id) => db.sqlite.prepare('SELECT * FROM checkout_recoveries WHERE order_id = ?').get(id)
const count = (db, sql, ...args) => db.sqlite.prepare(sql).get(...args).n

test('catalog: abandoned_recovery compiles with defaults and bounds, absent when off', () => {
  const root = mkdtempSync(join(tmpdir(), 'recovery-catalog-'))
  try {
    mkdirSync(join(root, 'functions/api/commerce'), { recursive: true })
    writeFileSync(join(root, 'functions/api/commerce/x.js'), '')
    mkdirSync(join(root, 'data'), { recursive: true })
    mkdirSync(join(root, 'content/product'), { recursive: true })
    const base = 'enabled: true\norigin: https://shop.example.invalid\ncurrency: eur\nstock_mode: made_to_order\n'
    const build = extra => { writeFileSync(join(root, 'data/commerce.yml'), base + extra); return buildCatalog(root) }
    assert.equal(build('').recovery, undefined)
    assert.equal(build('abandoned_recovery:\n  enabled: false\n').recovery, undefined)
    assert.deepEqual(build('abandoned_recovery:\n  enabled: true\n  consent_version: recovery-v1\n').recovery, { version: 'recovery-v1', delaySeconds: 0, retentionDays: 30 })
    assert.deepEqual(build('abandoned_recovery:\n  enabled: true\n  consent_version: recovery-v1\n  consent_text: { es: "Avísame" }\n  expires_after_minutes: 60\n  delay_minutes: 15\n  retention_days: 14\n').recovery,
      { version: 'recovery-v1', expiresAfterSeconds: 3600, delaySeconds: 900, retentionDays: 14 })
    for (const bad of ['  expires_after_minutes: 29\n', '  expires_after_minutes: 1441\n', '  delay_minutes: -1\n', '  retention_days: 3\n', '  allow_promotion_codes: true\n']) {
      assert.throws(() => build(`abandoned_recovery:\n  enabled: true\n  consent_version: recovery-v1\n${bad}`), /invalid_abandoned_recovery/, bad)
    }
    assert.throws(() => build('abandoned_recovery:\n  enabled: true\n'), /invalid_abandoned_recovery_consent_version/)
    assert.equal(build('privacy_retention:\n  recovery: "30 días"\n').recovery, undefined)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('checkout keeps the email only when the buyer types it, out of the snapshot, and shortens the session', async () => {
  const db = database()
  const env = environment(db)
  const cat = catalog()
  const before = Math.floor(Date.now() / 1000)
  const consented = await checkout(env, cat, 'recovery-key-consent-1', { recovery_email: ' Comprador@Example.invalid ' })
  assert.equal(consented.status, 201)
  const order = orderOf(db, consented.body.order_id)
  const row = recoveryOf(db, order.id)
  assert.equal(row.email, 'Comprador@Example.invalid')
  assert.equal(row.status, 'waiting')
  assert.equal(row.consent_version, 'recovery-v1')
  assert.equal(row.locale, 'es')
  assert.ok(!order.snapshot_json.includes('Example.invalid'))
  assert.equal(JSON.parse(order.snapshot_json).recovery.version, 'recovery-v1')
  // The session lasts the configured hour (plus the creation grace); stock and order follow it.
  assert.ok(order.expires_at >= before + 3600 && order.expires_at <= before + 3600 + 180, String(order.expires_at - before))
  const session = fakeSessionFor(order.id)
  assert.equal(session.customerEmail, 'Comprador@Example.invalid')
  assert.equal(session.recoveryEnabled, true)
  // The stored request hash only knows that an email existed.
  const hash = db.sqlite.prepare('SELECT request_hash FROM commerce_idempotency WHERE order_id = ?').get(order.id).request_hash
  assert.match(hash, /^[0-9a-f]{64}$/)

  // A retry of the same request replays the same session.
  const replay = await checkout(env, cat, 'recovery-key-consent-1', { recovery_email: ' Comprador@Example.invalid ' })
  assert.equal(replay.status, 200)
  assert.equal(replay.body.order_id, order.id)
  assert.equal(count(db, 'SELECT COUNT(*) AS n FROM checkout_recoveries'), 1)

  const plain = await checkout(env, cat, 'recovery-key-plain-1')
  assert.equal(plain.status, 201)
  assert.equal(recoveryOf(db, plain.body.order_id), undefined)
  assert.equal(fakeSessionFor(plain.body.order_id).customerEmail, null)
  assert.equal(fakeSessionFor(plain.body.order_id).recoveryEnabled, false)
  assert.equal(JSON.parse(orderOf(db, plain.body.order_id).snapshot_json).recovery, undefined)

  // Shops without the option ignore the email; a malformed one is refused.
  const off = await checkout(env, catalog(null), 'recovery-key-off-1', { recovery_email: 'otra@example.invalid' })
  assert.equal(off.status, 201)
  assert.equal(recoveryOf(db, off.body.order_id), undefined)
  assert.ok(orderOf(db, off.body.order_id).expires_at > before + 23 * 3600)
  const bad = await checkout(env, cat, 'recovery-key-bad-1', { recovery_email: 'no-es-un-correo' })
  assert.equal(bad.status, 400)
  assert.equal(bad.body.error, 'invalid_recovery_email')
})

test('expired with consent: one reminder with Stripe link, Reply-To the shop, never twice', async () => {
  const db = database()
  const env = environment(db)
  const cat = catalog()
  const created = await checkout(env, cat, 'recovery-key-flow-1', { recovery_email: 'comprador@example.invalid' })
  const order = orderOf(db, created.body.order_id)
  const plainCreated = await checkout(env, cat, 'recovery-key-flow-2')
  const plain = orderOf(db, plainCreated.body.order_id)

  assert.equal((await expired(env, order)).status, 200)
  // Without an email in the cart: Stripe sends none; even if one came, nothing personal is stored.
  assert.equal((await expired(env, plain, { customer_details: { email: 'nadie@example.invalid' } })).status, 200)
  assert.equal(orderOf(db, order.id).payment_status, 'expired')
  assert.equal(orderOf(db, plain.id).payment_status, 'expired')
  assert.equal(recoveryOf(db, order.id).status, 'queued')
  assert.equal(recoveryOf(db, order.id).recovery_url, RECOVERY_URL)
  assert.equal(count(db, "SELECT COUNT(*) AS n FROM outbox WHERE event_type = 'buyer.recovery'"), 1)
  assert.equal(count(db, 'SELECT COUNT(*) AS n FROM order_delivery_details'), 0)
  assert.equal(count(db, 'SELECT COUNT(*) AS n FROM checkout_recoveries WHERE order_id = ?', plain.id), 0)

  const { fetch, sent } = gmail()
  const summary = await dispatchScheduledNotices(mailing(env), cat, { fetch })
  assert.equal(sent.length, 1, JSON.stringify({ summary, outbox: db.sqlite.prepare('SELECT event_type, status, last_error, next_attempt_at FROM outbox').all() }))
  assert.match(sent[0], /^To: .*comprador@example\.invalid/m)
  assert.match(sent[0], /^Reply-To: .*tienda@example\.invalid/m)
  const body = decode(sent[0])
  assert.match(body, /Te quedaste a medias/)
  assert.match(body, /Modelo de prueba/)
  assert.ok(body.includes(RECOVERY_URL))
  assert.match(body, /Terminar la compra/)
  assert.equal(recoveryOf(db, order.id).status, 'sent')
  assert.ok(recoveryOf(db, order.id).notified_at > 0)

  // Another expiry event (a recovered session that expired again) queues nothing more.
  await expired(env, order, { id: 'cs_test_recoveredagain', recovered_from: order.session_id })
  await dispatchScheduledNotices(mailing(env), cat, { fetch })
  assert.equal(sent.length, 1)
  assert.equal(count(db, "SELECT COUNT(*) AS n FROM outbox WHERE event_type = 'buyer.recovery'"), 1)

  // Panel «Sin pagar»: email, consent and reminder status; nothing for the other one.
  const response = await handleAdmin(new Request(`${ORIGIN}/api/commerce/admin/orders?scope=unpaid`, { headers: { authorization: `Bearer ${env.COMMERCE_ADMIN_TOKEN}` } }), env, cat)
  const list = await response.json()
  assert.equal(list.recovery, true)
  const listed = Object.fromEntries(list.orders.map(item => [item.id, item.recovery]))
  assert.equal(listed[order.id].email, 'comprador@example.invalid')
  assert.equal(listed[order.id].status, 'sent')
  assert.equal(listed[order.id].consent_version, 'recovery-v1')
  assert.equal(listed[plain.id], null)
  // Without the option the panel field is absent.
  const offList = await (await handleAdmin(new Request(`${ORIGIN}/api/commerce/admin/orders?scope=unpaid`, { headers: { authorization: `Bearer ${env.COMMERCE_ADMIN_TOKEN}` } }), env, catalog(null))).json()
  assert.equal(Object.hasOwn(offList.orders[0], 'recovery'), false)

  // The buyer comes back through the link: Stripe's new session pays the same order.
  const paid = await webhook(env, 'checkout.session.completed', order, {
    id: 'cs_test_recoveredpaid',
    recovered_from: order.session_id,
    status: 'complete',
    payment_status: 'paid',
    payment_intent: 'pi_recoveredpaid',
    customer_details: { email: 'comprador@example.invalid', name: 'Persona Ficticia' },
    collected_information: { shipping_details: { name: 'Persona Ficticia', address: { line1: 'Calle Inventada 1', city: 'Ciudad', country: 'ES', postal_code: '28001' } } }
  })
  assert.equal(paid.status, 200)
  assert.equal(orderOf(db, order.id).payment_status, 'paid')
  assert.equal(orderOf(db, order.id).fulfillment_status, 'ready')
  await dispatchScheduledNotices(mailing(env), cat, { fetch, limit: 5 })
  const merchant = sent.slice(1).map(decode).find(text => /Nuevo pedido pagado/.test(text))
  assert.ok(merchant, 'merchant notice')
  assert.match(merchant, /Pagado tras el aviso de compra a medias/)

  // A foreign session (no recovered_from) is still refused.
  const foreign = await webhook(env, 'checkout.session.completed', plain, { id: 'cs_test_foreign', status: 'complete', payment_status: 'paid' })
  assert.equal(foreign.status, 503)
  assert.equal(foreign.body.error, 'payment_event_mismatch')
})

test('a later paid order of the same email, a recent reminder or the delay stop the reminder', async () => {
  const db = database()
  const env = environment(db)
  const cat = catalog({ version: 'recovery-v1', delaySeconds: 0, retentionDays: 30 })
  const first = orderOf(db, (await checkout(env, cat, 'recovery-key-skip-1', { recovery_email: 'repite@example.invalid' })).body.order_id)
  const second = orderOf(db, (await checkout(env, cat, 'recovery-key-skip-2', { recovery_email: 'REPITE@example.invalid' })).body.order_id)
  await expired(env, first)
  // The buyer paid a second checkout with the same address before the reminder left.
  await webhook(env, 'checkout.session.completed', second, {
    status: 'complete',
    payment_status: 'paid',
    payment_intent: 'pi_secondpaid',
    customer_details: { email: 'repite@example.invalid' }
  })
  const { fetch, sent } = gmail()
  await dispatchScheduledNotices(mailing(env), cat, { fetch, limit: 5 })
  assert.equal(sent.filter(mime => /^To: .*repite@/mi.test(mime)).length, 0)
  assert.equal(recoveryOf(db, first.id).status, 'skipped')
  assert.equal(recoveryOf(db, first.id).skip_reason, 'paid_later')

  // Delay: queued for later, nothing sent now.
  const delayed = catalog({ version: 'recovery-v1', delaySeconds: 3600, retentionDays: 30 })
  const third = orderOf(db, (await checkout(env, delayed, 'recovery-key-skip-3', { recovery_email: 'tarde@example.invalid' })).body.order_id)
  await expired(env, third)
  const queued = db.sqlite.prepare("SELECT next_attempt_at, created_at FROM outbox WHERE event_type = 'buyer.recovery' AND order_id = ?").get(third.id)
  assert.equal(queued.next_attempt_at - queued.created_at, 3600)
  const before = sent.length
  await dispatchScheduledNotices(mailing(env), delayed, { fetch, limit: 5 })
  assert.equal(sent.length, before)
  assert.equal(recoveryOf(db, third.id).status, 'queued')

  // One reminder per address and week: a second abandoned cart is skipped.
  const fourth = orderOf(db, (await checkout(env, cat, 'recovery-key-skip-4', { recovery_email: 'semana@example.invalid' })).body.order_id)
  const fifth = orderOf(db, (await checkout(env, cat, 'recovery-key-skip-5', { recovery_email: 'semana@example.invalid' })).body.order_id)
  await expired(env, fourth)
  await dispatchScheduledNotices(mailing(env), cat, { fetch, limit: 5 })
  await expired(env, fifth)
  await dispatchScheduledNotices(mailing(env), cat, { fetch, limit: 5 })
  assert.equal(sent.filter(mime => /^To: .*semana@/mi.test(mime)).length, 1)
  assert.equal(recoveryOf(db, fifth.id).skip_reason, 'recent_reminder')

  // Switching the option off drops pending reminders.
  const sixth = orderOf(db, (await checkout(env, cat, 'recovery-key-skip-6', { recovery_email: 'apagado@example.invalid' })).body.order_id)
  await expired(env, sixth)
  await dispatchScheduledNotices(mailing(env), catalog(null), { fetch, limit: 5 })
  assert.equal(sent.filter(mime => /^To: .*apagado@/mi.test(mime)).length, 0)
})

test('retention erases the email and link, keeping a reminder that still waits for its delay', async () => {
  const db = database()
  const env = environment(db)
  const cat = catalog()
  const order = orderOf(db, (await checkout(env, cat, 'recovery-key-purge-1', { recovery_email: 'borrar@example.invalid' })).body.order_id)
  await expired(env, order)
  const now = Math.floor(Date.now() / 1000)
  assert.deepEqual(await purgeRecoveryEmails(db, 30, now), { purged: 0 })
  db.sqlite.prepare('UPDATE checkout_recoveries SET updated_at = ?, delay_seconds = ?').run(now - 31 * 86400, 2 * 86400)
  assert.deepEqual(await purgeRecoveryEmails(db, 30, now), { purged: 0 })
  db.sqlite.prepare('UPDATE checkout_recoveries SET delay_seconds = 0').run()
  assert.deepEqual(await purgeRecoveryEmails(db, 30, now), { purged: 1 })
  const row = recoveryOf(db, order.id)
  assert.equal(row.email, null)
  assert.equal(row.recovery_url, null)
  assert.equal(row.status, 'skipped')
  assert.equal(row.skip_reason, 'retention')
  const { fetch, sent } = gmail()
  await dispatchScheduledNotices(mailing(env), cat, { fetch })
  assert.equal(sent.length, 0)
})

test('Stripe adapter: expires_at, recovery and the prefilled email, never the US-only consent', async () => {
  const original = globalThis.fetch
  let form = null
  globalThis.fetch = async (url, init) => {
    form = new URLSearchParams(String(init.body))
    const now = Math.floor(Date.now() / 1000)
    return new Response(JSON.stringify({
      id: 'cs_test_adapter',
      object: 'checkout.session',
      url: 'https://checkout.stripe.com/c/pay/cs_test_adapter',
      status: 'open',
      payment_status: 'unpaid',
      amount_total: 2290,
      currency: 'eur',
      created: now,
      expires_at: Number(form.get('expires_at')) || now + 86400,
      livemode: false,
      client_reference_id: form.get('client_reference_id'),
      metadata: { commerce_order_id: form.get('client_reference_id') }
    }), { status: 200 })
  }
  try {
    const provider = createPaymentProvider({ COMMERCE_ENV: 'test', STRIPE_SECRET_KEY: 'rk_test_fixture', STRIPE_WEBHOOK_SECRET: 'whsec_fixture' })
    const orderId = 'a0000000-0000-4000-8000-000000000123'
    const expiresAt = Math.floor(Date.now() / 1000) + 3720
    const snapshot = {
      orderId,
      currency: 'eur',
      totalMinor: 2290,
      locale: 'es',
      items: [{ sku: 'SKU-REC', name: 'Modelo de prueba', quantity: 1, unitAmountMinor: 2290 }],
      totals: { totalMinor: 2290, currency: 'eur', addedTaxMinor: 0, shippingBaseMinor: 0, destination: { country: 'ES' } },
      sessionExpiresAt: expiresAt,
      recovery: { version: 'recovery-v1', acceptedAt: 1 }
    }
    await provider.createCheckoutSession({ snapshot, providerIdempotencyKey: orderId, catalog: catalog(), customerEmail: 'comprador@example.invalid' })
    assert.equal(form.get('expires_at'), String(expiresAt))
    assert.equal(form.get('after_expiration[recovery][enabled]'), 'true')
    assert.equal(form.get('after_expiration[recovery][allow_promotion_codes]'), null)
    assert.equal(form.get('customer_email'), 'comprador@example.invalid')
    assert.equal([...form.keys()].some(key => key.startsWith('consent_collection')), false)

    const { sessionExpiresAt, recovery, ...plain } = snapshot
    await provider.createCheckoutSession({ snapshot: plain, providerIdempotencyKey: orderId, catalog: catalog(), customerEmail: 'comprador@example.invalid' })
    assert.equal(form.get('expires_at'), null)
    assert.equal(form.get('after_expiration[recovery][enabled]'), null)
    assert.equal(form.get('customer_email'), null)
  } finally {
    globalThis.fetch = original
  }
})

// 14.38: one optional email field, no box. Typing a valid address is the consent; the
// label states the one purpose and links to the privacy section, which has a fixed anchor.
test('cart: one optional email field without a box, privacy link and six languages', () => {
  const read = path => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8')
  const options = read('layouts/partials/commerce/options.html')
  const recoveryBlock = options.slice(options.indexOf('{{- if $recovery }}'))
  assert.equal(/type="checkbox"[^>]*recovery/.test(options), false, 'no recovery box')
  assert.equal(options.includes('data-commerce-recovery-consent'), false)
  const input = recoveryBlock.match(/<input[^>]*data-commerce-recovery-email[^>]*>/)?.[0] || ''
  for (const attribute of ['type="email"', 'autocomplete="email"', 'inputmode="email"', 'maxlength="254"']) assert.ok(input.includes(attribute), attribute)
  assert.equal(/\b(required|checked)\b/.test(input), false, 'optional and empty')
  assert.ok(recoveryBlock.includes('#aviso-compra-a-medias'), 'links to the privacy section')
  assert.ok(read('layouts/shortcodes/commerce-privacy.html').includes('{#aviso-compra-a-medias}'), 'fixed anchor')
  for (const lang of ['es', 'en', 'de', 'fr', 'it', 'pt']) {
    const i18n = read(`i18n/${lang}.yml`)
    for (const key of ['commerce_recovery_consent', 'commerce_recovery_placeholder', 'commerce_recovery_email_invalid', 'commerce_recovery_privacy']) {
      assert.match(i18n, new RegExp(`^${key}: .+`, 'm'), `${lang}: ${key}`)
    }
  }
  const script = read('assets/js/commerce.js')
  assert.equal(script.includes('data-commerce-recovery-consent'), false, 'the cart script no longer needs a box')
  assert.match(script, /recovery_email: email/)
})
