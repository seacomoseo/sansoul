import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { compileQuotes } from '../../notices-config.js'
import { handleAdmin } from '../../admin.js'
import { createCommerceWorker } from '../../worker.js'
import { applyPaymentState } from '../../orders.js'
import { handleWebhook } from '../../webhook.js'
import { makeStripeSignature } from '../../signature.js'
import { MIGRATIONS } from '../migrations.js'

// A proforma is charged once (14.52.1): real SQLite with every migration, the real
// Stripe adapter against an in-memory Stripe, and a fake Gmail. Synthetic data only.
const ORIGIN = 'https://shop.example.invalid'
const TOKEN = 'x'.repeat(40)
const WEBHOOK_SECRET = 'whsec_local_test_only'
const PRODUCT = '11111111-1111-4111-8111-111111111111'

function catalogFor () {
  const tax = { mode: 'inclusive', rateBps: 2100 }
  return {
    enabled: true,
    functionsEnabled: true,
    origin: ORIGIN,
    currency: 'eur',
    minorUnit: 2,
    release: 'release-test',
    stockMode: 'made_to_order',
    products: [{ id: PRODUCT, sku: 'TEST-001', active: true, quote: false, priceMinor: 14000, names: { es: 'Cuaderno ADN' } }],
    checkout: {
      approved: true,
      legalVersion: 'v1',
      destinationCountries: ['ES'],
      taxPolicy: 'included',
      shippingPolicy: 'flat_rate',
      totalsPolicy: { schemaVersion: 2, version: 'p1', currency: 'eur', minorUnit: 2, destinations: { ES: { tax, shipping: { amountMinor: 600, tax, maxUnits: 1 }, excludedPostalPrefixes: [] } } }
    },
    invoice: { language: 'es', timezone: 'Europe/Madrid', seller: { name: 'Titular Ficticia', taxId: '00000000T', address: ['Calle Inventada 4', '30000 Ciudad'] }, series: { prefix: 'WEB', creditPrefix: 'RWEB', year: true, digits: 4, start: 1 }, itemLabel: '{name}', simplified: true, exemptNote: 'Exenta' },
    notices: { language: 'es', merchant: 'full', merchantLanguage: 'es', merchantInvoice: true, buyer: 'own', buyerInvoice: 'on_request' },
    quotes: compileQuotes({ transfer: { iban: 'ES91 2100 0418 4502 0005 1332' } }, { cartQuote: true })
  }
}

function database () {
  const sqlite = new DatabaseSync(':memory:')
  sqlite.exec('PRAGMA foreign_keys = ON')
  for (const name of MIGRATIONS) sqlite.exec(readFileSync(new URL(`../../migrations/${name}`, import.meta.url), 'utf8'))
  const db = {
    failSql: null,
    afterRead: null,
    // Awaited before each write (and after each read), to interleave requests at an exact point.
    before: null,
    prepare (sql) {
      const statement = sqlite.prepare(sql)
      let args = []
      const execute = run => {
        if (db.failSql?.(sql)) throw new Error('synthetic_d1_failure')
        return run()
      }
      return {
        bind (...values) {
          if (values.length > 100) throw new Error('too many SQL variables')
          args = values
          return this
        },
        sql,
        async first () {
          const row = execute(() => statement.get(...args) || null)
          await db.afterRead?.(sql)
          return row
        },
        async all () { return execute(() => ({ results: statement.all(...args) })) },
        async run () {
          await db.before?.(sql)
          return this.runSync()
        },
        runSync () { return execute(() => ({ meta: statement.run(...args) })) }
      }
    },
    async batch (statements) {
      await db.before?.(statements.map(statement => statement.sql).join(';'))
      sqlite.exec('BEGIN')
      try {
        const results = statements.map(statement => statement.runSync())
        sqlite.exec('COMMIT')
        return results
      } catch (error) {
        sqlite.exec('ROLLBACK')
        throw error
      }
    }
  }
  return { sqlite, db }
}

const json = (value, status = 200) => new Response(JSON.stringify(value), { status })

// Checkout Sessions with idempotent creation, expiry and payment, plus Gmail.
function network () {
  const sessions = new Map()
  const byKey = new Map()
  const net = {
    sessions,
    mails: [],
    intents: new Map(),
    calls: [],
    down: false,
    refuses: null,
    mailFails: false,
    mailAnswerLost: false,
    beforeCreate: null,
    beforeMail: null,
    open: () => [...sessions.values()].filter(session => session.status === 'open'),
    pay (session, { paymentStatus = 'paid', details = true } = {}) {
      assert.equal(session.status, 'open', 'only an open session can be paid')
      Object.assign(session, { status: 'complete', payment_status: paymentStatus, url: null, payment_intent: `pi_${session.id.slice(8)}` })
      if (details) {
        session.customer_details = { name: 'Persona Ficticia', email: 'cliente@example.invalid', phone: null }
        session.collected_information = { shipping_details: { name: 'Persona Ficticia', address: { line1: 'Calle 1', line2: null, city: 'Santomera', state: 'MU', postal_code: '30140', country: 'ES' } } }
      }
    },
    async fetch (url, init = {}) {
      const { hostname, pathname } = new URL(String(url))
      const method = init.method || 'GET'
      if (hostname === 'oauth2.googleapis.com') return pathname === '/tokeninfo' ? json({ email: 'sender@example.invalid', scope: 'https://www.googleapis.com/auth/gmail.send openid' }) : json({ access_token: 'at', expires_in: 3600, scope: 'https://www.googleapis.com/auth/gmail.send' })
      if (hostname === 'gmail.googleapis.com') {
        await net.beforeMail?.()
        if (net.mailFails) return json({ error: { code: 400 } }, 400)
        net.mails.push(Buffer.from(await new Response(init.body).arrayBuffer()).toString('utf8'))
        if (net.mailAnswerLost) throw new Error('synthetic timeout after delivery')
        return json({ id: `m${net.mails.length}` })
      }
      assert.equal(hostname, 'api.stripe.com')
      net.calls.push(`${method} ${pathname}`)
      if (net.down) throw new Error('synthetic network failure')
      if (net.refuses) return json({ error: { type: 'invalid_request_error' } }, net.refuses)
      const intent = pathname.match(/^\/v1\/payment_intents\/(.+)$/)
      if (intent) return net.intents.has(intent[1]) ? json({ id: intent[1], status: net.intents.get(intent[1]) }) : json({ error: { code: 'resource_missing' } }, 404)
      if (pathname === '/v1/checkout/sessions') {
        const hook = net.beforeCreate
        net.beforeCreate = null
        const early = await hook?.()
        if (early) return early
        const key = init.headers['idempotency-key']
        if (!byKey.has(key)) {
          const form = new URLSearchParams(init.body)
          const created = Math.floor(Date.now() / 1000)
          const id = `cs_test_${sessions.size + 1}abc`
          const session = { id, status: 'open', payment_status: 'unpaid', url: `https://checkout.stripe.com/c/pay/${id}`, amount_total: Number(form.get('line_items[0][price_data][unit_amount]')), currency: 'eur', created, expires_at: created + 86400, livemode: false, payment_intent: null, client_reference_id: form.get('client_reference_id'), metadata: { commerce_order_id: form.get('metadata[commerce_order_id]'), purpose: 'order' } }
          sessions.set(id, session)
          byKey.set(key, structuredClone(session))
        }
        return json(byKey.get(key))
      }
      const [, id, action] = pathname.match(/^\/v1\/checkout\/sessions\/([^/]+)(\/expire)?$/)
      const session = sessions.get(id)
      if (!session) return json({ error: { code: 'resource_missing' } }, 404)
      if (action) {
        if (session.status !== 'open') return json({ error: { type: 'invalid_request_error' } }, 400)
        Object.assign(session, { status: 'expired', url: null })
      }
      return json(session)
    }
  }
  return net
}

const INPUT = {
  customer: { name: 'Persona Ficticia', email: 'cliente@example.invalid', phone: '600000000', country: 'ES', postal_code: '30140', line1: 'Calle 1', locality: 'Santomera', region: 'MU' },
  lines: [{ product_id: PRODUCT, description: 'Cuaderno ADN', quantity: 2, unit_minor: 14000 }],
  shipping_minor: 1850,
  tax: 'standard',
  delivery: '7-10 días',
  note: 'Gracias'
}

async function shop (run) {
  const { sqlite, db } = database()
  const net = network()
  const catalog = catalogFor()
  const env = {
    COMMERCE_DB: db,
    COMMERCE_ADMIN_TOKEN: TOKEN,
    COMMERCE_ENV: 'test',
    COMMERCE_PROVIDER: 'stripe',
    COMMERCE_CHECKOUT_APPROVED: 'true',
    STRIPE_SECRET_KEY: 'rk_test_local_only',
    STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
    COMMERCE_RATE_LIMIT_SALT: 's'.repeat(40),
    COMMERCE_NOTIFY_TO: 'tienda@example.invalid',
    FORMS_GMAIL_DEFAULT: 'sender',
    FORMS_GMAIL_CREDENTIALS: JSON.stringify({ sender: { account: 'sender@example.invalid', client_id: 'cid', client_secret: 'csecret', refresh_token: 'rtoken' } }),
    ASSETS: { fetch: async () => new Response('asset') }
  }
  const worker = createCommerceWorker(catalog, {})
  const admin = async (path, body) => {
    const response = await handleAdmin(new Request(`${ORIGIN}/api/commerce/admin/${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${TOKEN}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined
    }), env, catalog)
    return { status: response.status, body: await response.json() }
  }
  const context = {
    sqlite,
    db,
    net,
    env,
    catalog,
    admin,
    link: (index = net.mails.length - 1) => {
      const text = net.mails[index].split(/\r\n--[A-Za-z0-9-]+/).map(part => Buffer.from(part.split(/\r\n\r\n/).slice(1).join('').replace(/\r\n/g, ''), 'base64').toString('utf8')).join('\n')
      return text.match(/https:\/\/shop\.example\.invalid\/api\/commerce\/quote\/[A-Za-z0-9_-]{43}/)[0]
    },
    view: link => worker.fetch(new Request(link), env),
    pay: link => worker.fetch(new Request(`${link}/pay`, { method: 'POST', headers: { origin: ORIGIN } }), env),
    async sent () {
      const { body } = await admin('quotes', INPUT)
      const result = await admin(`quotes/${body.quote.id}/send`)
      assert.equal(result.status, 200, JSON.stringify(result.body))
      return result.body.quote
    },
    quote: () => sqlite.prepare('SELECT * FROM quotes').get(),
    orders: () => sqlite.prepare('SELECT * FROM orders ORDER BY created_at, rowid').all()
  }
  const realFetch = globalThis.fetch
  globalThis.fetch = net.fetch
  try {
    await run(context)
  } finally {
    globalThis.fetch = realFetch
    sqlite.close()
  }
}

test('two simultaneous payment clicks share one order and one Stripe session', () => shop(async ({ sent, link, pay, net, orders, quote, db }) => {
  await sent()
  // All three read the proforma, still without an attempt, before any of them writes.
  let readers = 0
  let release
  const all = new Promise(resolve => { release = resolve })
  db.afterRead = async sql => {
    if (!sql.includes('q.token_hash = ?') || readers >= 3) return
    if (++readers === 3) release()
    await all
  }
  const responses = await Promise.all([pay(link()), pay(link()), pay(link())])
  assert.equal(orders().length, 1)
  assert.equal(net.open().length, 1)
  assert.deepEqual(responses.map(response => response.status), [303, 303, 303])
  assert.equal(new Set(responses.map(response => response.headers.get('location'))).size, 1)
  assert.equal(quote().order_id, orders()[0].id)
}))

test('a click that meets the other one still at Stripe waits for its session', () => shop(async ({ sent, link, pay, net, orders }) => {
  await sent()
  const url = link()
  // Stripe answers 409 while the first request with the same key is in flight.
  net.beforeCreate = async () => json({ error: { type: 'idempotency_error' } }, 409)
  const response = await pay(url)
  assert.equal(response.status, 303)
  assert.equal(net.open().length, 1)
  assert.equal(orders().length, 1)
}))

test('after a declined card the open session is closed before another one opens', () => shop(async ({ sent, link, pay, net, orders, db }) => {
  await sent()
  await pay(link())
  // payment_intent.payment_failed: the Stripe page stays open and can still be paid.
  await applyPaymentState(db, orders()[0], { state: 'failed', paymentIntentId: 'pi_declined1' })
  assert.equal((await pay(link())).status, 303)
  assert.equal(net.sessions.size, 2)
  assert.equal(net.open().length, 1)
}))

test('a paid session whose webhook is late cannot be paid again, not even after the local expiry', () => shop(async ({ sent, link, pay, net, orders, sqlite, quote }) => {
  await sent()
  await pay(link())
  net.pay(net.open()[0])
  sqlite.exec("UPDATE orders SET payment_status = 'expired'")
  const response = await pay(link())
  assert.equal(response.status, 200)
  assert.match(await response.text(), /ya está pagado/)
  assert.equal(net.sessions.size, 1)
  assert.equal(orders()[0].payment_status, 'paid')
  assert.equal(orders()[0].fulfillment_status, 'ready')
  assert.equal(quote().status, 'paid')
}))

test('an unreachable Stripe or a bank payment in progress never opens a second session', () => shop(async ({ sent, link, pay, net, orders, sqlite, db }) => {
  await sent()
  await pay(link())
  await applyPaymentState(db, orders()[0], { state: 'failed' })
  net.down = true
  assert.equal((await pay(link())).status, 503)
  net.down = false
  const session = net.open()[0]
  net.pay(session, { paymentStatus: 'unpaid' })
  net.intents.set(session.payment_intent, 'processing')
  assert.match(await (await pay(link())).text(), /se está procesando/)
  assert.equal(net.sessions.size, 1)
  // The bank rejected it: a new attempt is safe.
  net.intents.set(session.payment_intent, 'requires_payment_method')
  assert.equal((await pay(link())).status, 303)
  assert.equal(net.sessions.size, 2)
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM orders WHERE payment_status = 'pending'").get().n, 1)
}))

const ACTIONS = {
  edit: ({ admin, quote }) => admin('quotes', { ...INPUT, id: quote().id, shipping_minor: 2500 }),
  cancel: ({ admin, quote }) => admin(`quotes/${quote().id}/cancel`),
  transfer: ({ admin, quote }) => admin(`quotes/${quote().id}/transfer`),
  resend: ({ admin, quote }) => admin(`quotes/${quote().id}/send`)
}

const act = (context, name) => ACTIONS[name](context)

for (const name of Object.keys(ACTIONS)) {
  test(`${name}: the open payment is closed in Stripe first`, () => shop(async context => {
    const { sent, link, pay, net } = context
    await sent()
    await pay(link())
    assert.equal(net.open().length, 1)
    assert.equal((await act(context, name)).status, 200)
    assert.equal(net.open().length, 0)
  }))

  test(`${name}: stops when Stripe cannot confirm that the payment is closed`, () => shop(async context => {
    const { sent, link, pay, net, quote, orders } = context
    await sent()
    await pay(link())
    const before = quote()
    net.down = true
    const result = await act(context, name)
    assert.equal(result.status, 503)
    assert.equal(result.body.error, 'quote_payment_unknown')
    assert.deepEqual(quote(), before)
    assert.equal(orders().length, 1)
    assert.equal(net.mails.length, 1)
  }))

  test(`${name}: stops and records the payment when Stripe already charged it`, () => shop(async context => {
    const { sent, link, pay, net, quote, orders } = context
    await sent()
    await pay(link())
    net.pay(net.open()[0])
    const result = await act(context, name)
    assert.equal(result.status, 409)
    assert.equal(result.body.error, 'quote_payment_received')
    assert.equal(quote().status, 'paid')
    assert.equal(quote().payment_method, 'card')
    assert.equal(orders().length, 1)
    assert.equal(orders()[0].fulfillment_status, 'ready')
    assert.equal(net.mails.length, 1)
  }))

  test(`${name}: a session still being created never reaches the buyer`, () => shop(async context => {
    const { sent, link, pay, net } = context
    await sent()
    let result
    net.beforeCreate = async () => { result = await act(context, name) }
    const response = await pay(link())
    assert.equal(result.status, 200)
    if (name === 'resend') {
      // The first link was replaced by the new one.
      assert.equal(response.status, 404)
    } else assert.notEqual(response.status, 303)
    assert.equal(net.open().length, 0)
  }))
}

for (const name of ['edit', 'cancel', 'transfer']) {
  test(`${name}: a payment opened at the last moment is not left behind`, () => shop(async context => {
    const { sent, link, pay, net, db, quote, orders } = context
    await sent()
    const url = link()
    let card
    db.before = async sql => {
      if (!/UPDATE quotes|INSERT INTO orders/.test(sql)) return
      db.before = null
      card = await pay(url)
    }
    const result = await act(context, name)
    assert.equal(card.status, 303)
    assert.equal(result.status, 409)
    assert.equal(result.body.error, 'quote_changed')
    assert.equal(quote().status, 'sent')
    assert.equal(orders().length, 1)
    assert.equal(net.open().length, 1)
    // Trying again closes it.
    assert.equal((await act(context, name)).status, 200)
    assert.equal(net.open().length, 0)
  }))
}

test('send: the new link is stored before the mail leaves', () => shop(async ({ sent, link, view, net, db }) => {
  // The Worker dies right after Gmail accepted the mail.
  net.beforeMail = () => { db.failSql = sql => /UPDATE|INSERT/.test(sql) }
  await assert.rejects(sent)
  db.failSql = null
  assert.equal(net.mails.length, 1)
  const response = await view(link())
  assert.equal(response.status, 200)
  assert.match(await response.text(), /Pagar 298,50/)
}))

test('send: when the mail fails, the previous link keeps working, also from the panel (save and send)', () => shop(async ({ sent, link, view, pay, admin, net, quote }) => {
  const { id } = await sent()
  const first = link()
  net.mailFails = true
  assert.equal((await admin('quotes', { ...INPUT, id })).status, 200)
  assert.notEqual((await admin(`quotes/${id}/send`)).status, 200)
  assert.equal(quote().status, 'sent')
  assert.equal((await view(first)).status, 200)
  assert.equal((await pay(first)).status, 303)
  // The next successful send replaces it.
  net.mailFails = false
  assert.equal((await admin(`quotes/${id}/send`)).status, 200)
  assert.equal((await view(first)).status, 404)
  assert.equal((await view(link())).status, 200)
  assert.equal(quote().version, 2)
}))

test('send: editing or cancelling meanwhile kills the link of the mail on its way', () => shop(async ({ sent, link, view, admin, net, quote }) => {
  const { id } = await sent()
  net.beforeMail = async () => {
    net.beforeMail = null
    assert.equal((await admin('quotes', { ...INPUT, id, shipping_minor: 2500 })).status, 200)
  }
  const result = await admin(`quotes/${id}/send`)
  assert.equal(result.status, 409)
  assert.equal(result.body.error, 'quote_changed')
  assert.equal(quote().status, 'draft')
  assert.equal((await view(link())).status, 404)
}))

test('send: a mail that arrived without confirmation keeps its link when the retry fails', () => shop(async ({ admin, link, view, pay, net, quote }) => {
  const { body } = await admin('quotes', INPUT)
  net.mailAnswerLost = true
  assert.notEqual((await admin(`quotes/${body.quote.id}/send`)).status, 200)
  net.mailAnswerLost = false
  net.mailFails = true
  assert.notEqual((await admin(`quotes/${body.quote.id}/send`)).status, 200)
  assert.equal(net.mails.length, 1)
  assert.equal((await view(link())).status, 200)
  assert.equal(quote().status, 'sent')
  assert.equal((await pay(link())).status, 303)
}))

test('send: from two tabs at once, the last mail works', () => shop(async ({ admin, link, view, net }) => {
  const { body } = await admin('quotes', INPUT)
  net.beforeMail = async () => {
    net.beforeMail = null
    assert.equal((await admin(`quotes/${body.quote.id}/send`)).status, 200)
  }
  const first = await admin(`quotes/${body.quote.id}/send`)
  assert.equal(net.mails.length, 2)
  const working = []
  for (const index of [0, 1]) working.push((await view(link(index))).status)
  assert.ok(working.includes(200))
  // The panel is told when the mail it sent has been replaced.
  assert.equal(first.status, working[1] === 200 ? 200 : 409)
}))

test('edit: the one that loses to another does not delete the link of a later send', () => shop(async ({ sent, link, view, admin, net, quote, db }) => {
  const { id } = await sent()
  const edited = { ...INPUT, id, shipping_minor: 2500 }
  // While this edit is about to write, the same one is saved from another tab and sent;
  // Gmail delivers it but the answer is lost, so the link is only in quote_links.
  db.before = async sql => {
    if (!/UPDATE quotes SET data_json/.test(sql)) return
    db.before = null
    assert.equal((await admin('quotes', edited)).status, 200)
    net.mailAnswerLost = true
    assert.notEqual((await admin(`quotes/${id}/send`)).status, 200)
    net.mailAnswerLost = false
  }
  assert.equal((await admin('quotes', edited)).body.error, 'quote_changed')
  assert.equal((await view(link())).status, 200)
  assert.equal(quote().status, 'sent')
}))

test('edit: a resend finished within the same second is not undone', () => shop(async ({ sent, link, view, admin, quote, sqlite, db }) => {
  const { id } = await sent()
  const before = quote().updated_at
  db.before = async sql => {
    if (!/UPDATE quotes SET data_json/.test(sql)) return
    db.before = null
    assert.equal((await admin(`quotes/${id}/send`)).status, 200)
    sqlite.prepare('UPDATE quotes SET updated_at = ?').run(before)
  }
  assert.equal((await admin('quotes', { ...INPUT, id, shipping_minor: 2500 })).body.error, 'quote_changed')
  assert.equal((await view(link())).status, 200)
}))

test('send: a link opened while it is being promoted works', () => shop(async ({ admin, link, view, net, db }) => {
  const { body } = await admin('quotes', INPUT)
  net.mailAnswerLost = true
  assert.notEqual((await admin(`quotes/${body.quote.id}/send`)).status, 200)
  // Between the two reads of one visit, another visit promotes the link.
  db.afterRead = async sql => {
    if (!/WHERE q\.token_hash = \?/.test(sql)) return
    db.afterRead = null
    assert.equal((await view(link())).status, 200)
  }
  assert.equal((await view(link())).status, 200)
}))

async function deliver (env, type, object, id) {
  const body = JSON.stringify({ id, type, created: Math.floor(Date.now() / 1000), livemode: false, data: { object } })
  return handleWebhook(new Request(`${ORIGIN}/api/commerce/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': await makeStripeSignature(body, WEBHOOK_SECRET) }, body }), env)
}

test('a bank payment that failed does not lock the proforma, even if the key cannot read payment intents', () => shop(async ({ sent, link, pay, net, env, admin, quote }) => {
  const { id } = await sent()
  await pay(link())
  const session = net.open()[0]
  net.pay(session, { paymentStatus: 'unpaid' })
  assert.equal((await admin(`quotes/${id}/cancel`)).body.error, 'quote_payment_processing')
  assert.equal((await deliver(env, 'checkout.session.async_payment_failed', { object: 'checkout.session', ...session }, 'evt_bank1')).status, 200)
  assert.equal((await pay(link())).status, 303)
  assert.equal(net.open().length, 1)
  assert.equal((await admin(`quotes/${id}/cancel`)).status, 200)
  assert.equal(quote().status, 'cancelled')
}))

test('a payment Stripe reported as expired is not asked again; an old one survives a change of Stripe account', () => shop(async ({ sent, link, pay, net, env, admin, sqlite }) => {
  const { id } = await sent()
  await pay(link())
  const session = net.open()[0]
  Object.assign(session, { status: 'expired', url: null })
  assert.equal((await deliver(env, 'checkout.session.expired', { object: 'checkout.session', ...session }, 'evt_expired1')).status, 200)
  net.down = true
  assert.equal((await admin('quotes', { ...INPUT, id, shipping_minor: 2500 })).status, 200)
  net.down = false

  // Another account: Stripe does not know the session and its webhook never came.
  assert.equal((await admin(`quotes/${id}/send`)).status, 200)
  await pay(link())
  net.sessions.delete(net.open()[0].id)
  assert.equal((await admin(`quotes/${id}/cancel`)).body.error, 'quote_payment_unknown')
  const old = Math.floor(Date.now() / 1000) - 8 * 86400
  sqlite.prepare("UPDATE orders SET payment_status = 'expired', expires_at = ? WHERE payment_status = 'pending'").run(old)
  // A silent Stripe still means «unknown», however old the payment is.
  net.down = true
  assert.equal((await admin(`quotes/${id}/cancel`)).body.error, 'quote_payment_unknown')
  net.down = false
  // So does a revoked key or one without permission: the payment may exist.
  for (const status of [401, 403]) {
    net.refuses = status
    assert.equal((await admin(`quotes/${id}/cancel`)).body.error, 'quote_payment_unknown')
  }
  net.refuses = null
  assert.equal((await admin(`quotes/${id}/cancel`)).status, 200)
}))

test('a session Stripe refuses to create does not block the next click', () => shop(async ({ sent, link, pay, net, orders }) => {
  await sent()
  net.beforeCreate = async () => json({ error: { type: 'api_error' } }, 500)
  assert.equal((await pay(link())).status, 503)
  assert.equal((await pay(link())).status, 303)
  assert.deepEqual(orders().map(order => order.payment_status).sort(), ['expired', 'pending'])
  assert.equal(net.open().length, 1)
}))

test('going live never reuses a test payment', () => shop(async ({ sent, link, pay, net, env, catalog }) => {
  await sent()
  await pay(link())
  Object.assign(env, { COMMERCE_ENV: 'live', STRIPE_SECRET_KEY: 'rk_live_local_only' })
  const response = await createCommerceWorker(catalog, {}).fetch(new Request(`${link()}/pay`, { method: 'POST', headers: { origin: ORIGIN, 'cf-connecting-ip': '192.0.2.1' } }), env)
  // The in-memory Stripe only makes test sessions, so the new one is rejected.
  assert.notEqual(response.status, 303)
  assert.equal(net.sessions.size, 2)
}))

test('a refund that arrives before the payment webhook still closes the proforma', () => shop(async ({ sent, link, pay, orders, quote, db }) => {
  await sent()
  await pay(link())
  await applyPaymentState(db, orders()[0], { state: 'refund', refundAmount: 100 })
  await applyPaymentState(db, orders()[0], { state: 'paid', paymentIntentId: 'pi_late1' })
  assert.equal(orders()[0].payment_status, 'partially_refunded')
  assert.equal(quote().status, 'paid')
}))

function completedEvent (session) {
  return JSON.stringify({ id: 'evt_early1', type: 'checkout.session.completed', created: Math.floor(Date.now() / 1000), livemode: false, data: { object: { object: 'checkout.session', ...session } } })
}

test('a webhook that arrives before its order recovers the address from Stripe', () => shop(async ({ sent, link, pay, net, env, admin, orders, sqlite }) => {
  await sent()
  await pay(link())
  const session = net.open()[0]
  net.pay(session)
  // The order is not there yet when Stripe calls.
  const saved = { order: orders()[0] }
  sqlite.exec('PRAGMA foreign_keys = OFF; DELETE FROM orders; PRAGMA foreign_keys = ON')
  const body = completedEvent(session)
  const webhook = async () => handleWebhook(new Request(`${ORIGIN}/api/commerce/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': await makeStripeSignature(body, WEBHOOK_SECRET) }, body }), env)
  assert.equal((await webhook()).status, 503)
  assert.doesNotMatch(sqlite.prepare('SELECT recovery_json FROM webhook_events').get().recovery_json, /Calle 1|cliente@|30140/)
  const columns = Object.keys(saved.order)
  sqlite.prepare(`INSERT INTO orders (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`).run(...Object.values(saved.order))

  // Without Stripe the event waits instead of losing the address.
  net.down = true
  assert.equal((await admin('reconcile?operation=unmatched_webhooks')).status, 503)
  assert.equal(sqlite.prepare('SELECT status FROM webhook_events').get().status, 'unmatched')
  assert.equal(orders()[0].payment_status, 'pending')
  net.down = false
  const result = await admin('reconcile?operation=unmatched_webhooks')
  assert.equal(result.body.unmatched_recovered, 1)
  assert.equal(orders()[0].payment_status, 'paid')
  assert.equal(orders()[0].fulfillment_status, 'ready')
  const details = sqlite.prepare('SELECT * FROM order_delivery_details').get()
  assert.equal(details.address_line1, 'Calle 1')
  assert.equal(details.buyer_email, 'cliente@example.invalid')
}))

test('a payment_intent webhook that arrives before its order also recovers the address', () => shop(async ({ sent, link, pay, net, env, admin, orders, sqlite }) => {
  await sent()
  await pay(link())
  const session = net.open()[0]
  net.pay(session)
  const [order] = orders()
  sqlite.exec('PRAGMA foreign_keys = OFF; DELETE FROM orders; PRAGMA foreign_keys = ON')
  const intent = { object: 'payment_intent', id: session.payment_intent, amount: session.amount_total, amount_received: session.amount_total, currency: 'eur', metadata: session.metadata }
  assert.equal((await deliver(env, 'payment_intent.succeeded', intent, 'evt_early2')).status, 503)
  const columns = Object.keys(order)
  sqlite.prepare(`INSERT INTO orders (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`).run(...Object.values(order))
  assert.equal((await admin('reconcile?operation=unmatched_webhooks')).body.unmatched_recovered, 1)
  assert.equal(orders()[0].fulfillment_status, 'ready')
  assert.equal(sqlite.prepare('SELECT postal_code FROM order_delivery_details').get().postal_code, '30140')
}))

test('a webhook that arrives before its order is not lost when Stripe no longer knows the session', () => shop(async ({ sent, link, pay, net, env, admin, orders, sqlite }) => {
  await sent()
  await pay(link())
  const session = net.open()[0]
  net.pay(session)
  const [order] = orders()
  sqlite.exec('PRAGMA foreign_keys = OFF; DELETE FROM orders; PRAGMA foreign_keys = ON')
  assert.equal((await deliver(env, 'checkout.session.completed', { object: 'checkout.session', ...session }, 'evt_early3')).status, 503)
  const columns = Object.keys(order)
  sqlite.prepare(`INSERT INTO orders (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`).run(...Object.values(order))
  net.refuses = 401
  assert.equal((await admin('reconcile?operation=unmatched_webhooks')).status, 503)
  assert.equal(orders()[0].payment_status, 'pending')
  net.refuses = 404
  assert.equal((await admin('reconcile?operation=unmatched_webhooks')).body.unmatched_recovered, 1)
  assert.equal(orders()[0].payment_status, 'paid')
  assert.equal(orders()[0].fulfillment_status, 'awaiting_payment')
}))

test('reconciling a paid order also brings its address', () => shop(async ({ sent, link, pay, net, admin, orders, sqlite }) => {
  await sent()
  await pay(link())
  net.pay(net.open()[0])
  assert.equal((await admin('reconcile?operation=orders')).status, 200)
  assert.equal(orders()[0].payment_status, 'paid')
  assert.equal(orders()[0].fulfillment_status, 'ready')
  assert.equal(sqlite.prepare('SELECT postal_code FROM order_delivery_details').get().postal_code, '30140')
}))

test('hundreds of postal prefixes fit in one D1 query and keep the zone check', () => {
  const { sqlite, db } = database()
  const prefixes = Array.from({ length: 300 }, (_, i) => String(10000 + i))
  const cases = [
    [{ excludedPostalPrefixes: prefixes }, '30140', 'ready'],
    [{ excludedPostalPrefixes: prefixes }, '10299', 'inventory_exception'],
    [{ excludedPostalPrefixes: ['101'], includedPostalPrefixes: prefixes }, '10250', 'ready'],
    [{ excludedPostalPrefixes: ['101'], includedPostalPrefixes: prefixes }, '10150', 'inventory_exception'],
    [{ excludedPostalPrefixes: [], includedPostalPrefixes: prefixes }, '30140', 'inventory_exception'],
    [{ excludedPostalPrefixes: [], includedPostalPrefixes: [] }, '30140', 'inventory_exception'],
    [{ excludedPostalPrefixes: [] }, '30140', 'ready']
  ]
  return cases.reduce((previous, [zone, postalCode, expected], index) => previous.then(async () => {
    const id = `${String(index).padStart(8, '0')}-0000-4000-8000-000000000000`
    const snapshot = JSON.stringify({ orderId: id, stockMode: 'made_to_order', items: [], totals: { destination: { country: 'ES', ...zone } } })
    sqlite.prepare("INSERT INTO commerce_idempotency (idempotency_key, request_hash, order_id, snapshot_json, status, created_at, updated_at, expires_at) VALUES (?, 'h', ?, '{}', 'creating', 1, 1, 1)").run(id, id)
    sqlite.prepare("INSERT INTO orders (id, idempotency_key, catalog_release, currency, amount_total_minor, snapshot_json, payment_status, fulfillment_status, created_at, updated_at, expires_at) VALUES (?, ?, 'r', 'eur', 100, ?, 'pending', 'awaiting_payment', 1, 1, 1)").run(id, id, snapshot)
    await applyPaymentState(db, { id, snapshot_json: snapshot }, { state: 'paid', deliveryDetails: { buyerName: 'X', buyerEmail: null, buyerPhone: null, recipientName: 'X', line1: 'Calle 1', line2: null, city: 'X', state: null, postalCode, countryCode: 'ES' } })
    assert.equal(sqlite.prepare('SELECT fulfillment_status FROM orders WHERE id = ?').get(id).fulfillment_status, expected, `case ${index}`)
  }), Promise.resolve())
})
