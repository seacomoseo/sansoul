import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildCatalog } from '../../scripts/build-catalog.js'
import { compileInvoice, compileNotices } from '../../notices-config.js'
import { buildCreditNoteData, buildInvoiceData, buildPartialCreditNoteData, buildReplacementData, formatMoney, getOrIssueInvoice, InvoiceError, invoiceNumber, issueInvoice, issueRefundCreditNote, issueReplacementInvoice, localDate, regionName, renderInvoicePdf } from '../../invoice.js'
import { createPdf, textWidth, toWinAnsi, wrapText } from '../../pdf.js'
import { calculateOrderTotals } from '../../totals.js'
import { dispatchScheduledNotices, handleAdmin } from '../../admin.js'
import { MIGRATIONS } from '../migrations.js'

// Real SQLite with every migration; D1-shaped adapter. Synthetic data only.
const PRODUCT = '11111111-1111-4111-8111-111111111111'
const ORDER = '22222222-2222-4222-8222-222222222222'
const PAID_AT = Date.UTC(2026, 10, 12, 10, 0, 0) / 1000

const INVOICE = {
  language: 'es',
  timezone: 'Europe/Madrid',
  seller: { name: 'Titular Ficticia', taxId: '00000000T', address: ['Calle Inventada 4', '30000 Ciudad (Provincia)'], email: 'tienda@example.invalid' },
  series: { prefix: 'WEB', creditPrefix: 'RWEB', year: true, digits: 4, start: 1 },
  itemLabel: 'Venta material 3D ({name})',
  exemptNote: 'Operación exenta de IVA según art. 21 Ley 37/1992 (envío a Canarias)'
}
const NOTICES = { language: 'es', merchant: 'full', merchantLanguage: 'es', merchantInvoice: true, buyer: 'own', buyerInvoice: 'always' }

function policy (taxMode = 'inclusive', rateBps = 2100) {
  const tax = taxMode === 'exempt' ? { mode: 'exempt', rateBps: 0 } : { mode: taxMode, rateBps }
  return {
    schemaVersion: 2,
    version: 'synthetic',
    currency: 'eur',
    minorUnit: 2,
    destinations: { ES: { tax, shipping: { amountMinor: 600, tax }, excludedPostalPrefixes: [] } }
  }
}

function snapshotFor (quantity = 1, mode = 'inclusive') {
  const base = {
    currency: 'eur',
    minorUnit: 2,
    subtotalMinor: 1500 * quantity,
    items: [{ productId: PRODUCT, sku: 'TEST-001', name: 'Cuaderno ADN', quantity, unitAmountMinor: 1500, lineTotalMinor: 1500 * quantity, weightGrams: 500 }]
  }
  const totals = calculateOrderTotals(base, policy(mode), { country: 'ES', postalCode: '28001' })
  return { ...base, totals, totalMinor: totals.totalMinor }
}

function fixture ({ notices = NOTICES, invoice = INVOICE, snapshot = snapshotFor(), buyerEmail = 'comprador@example.invalid' } = {}) {
  const sqlite = new DatabaseSync(':memory:')
  sqlite.exec('PRAGMA foreign_keys = ON')
  for (const name of MIGRATIONS) sqlite.exec(readFileSync(new URL(`../../migrations/${name}`, import.meta.url), 'utf8'))
  const db = {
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
    batch: async () => []
  }
  const json = JSON.stringify(snapshot)
  const addOrder = (id, key) => {
    sqlite.prepare("INSERT INTO commerce_idempotency VALUES (?, 'hash', ?, ?, 'creating', NULL, NULL, 1, 1, 9999999999)").run(`key-${key}`, id, json)
    sqlite.prepare(`INSERT INTO orders (id, idempotency_key, catalog_release, currency, amount_total_minor, snapshot_json, payment_status, fulfillment_status, payment_intent_id, created_at, updated_at, expires_at)
      VALUES (?, ?, 'release', 'eur', ?, ?, 'paid', 'ready', ?, 1, ?, 9999999999)`).run(id, `key-${key}`, snapshot.totalMinor, json, `pi_${key}`, PAID_AT)
    sqlite.prepare(`INSERT INTO order_delivery_details (order_id, source, buyer_name, buyer_email, buyer_phone, recipient_name, address_line1, address_line2, locality, administrative_area, postal_code, country_code, updated_at)
      VALUES (?, 'stripe_checkout', 'Persona Ficticia', ?, '+34000000000', 'Persona Ficticia', 'Calle Falsa 1', '2.º B', 'Ciudad', 'Provincia', '28001', 'ES', 1)`).run(id, buyerEmail)
    const eventKey = `${id}:payment.paid`
    sqlite.prepare("INSERT INTO outbox VALUES (?, ?, 'payment.paid', ?, 'pending', 0, 0, NULL, NULL, ?, ?)")
      .run(eventKey, id, JSON.stringify({ eventKey, orderId: id, eventType: 'payment.paid' }), PAID_AT, PAID_AT)
  }
  addOrder(ORDER, 'a')
  const catalog = { origin: 'https://shop.example.invalid', enabled: true, ...(invoice ? { invoice } : {}), ...(notices ? { notices } : {}) }
  const env = {
    COMMERCE_DB: db,
    COMMERCE_ADMIN_TOKEN: 'x'.repeat(40),
    COMMERCE_NOTIFY_TO: 'tienda@example.invalid',
    FORMS_GMAIL_DEFAULT: 'sender',
    FORMS_GMAIL_CREDENTIALS: JSON.stringify({ sender: { account: 'sender@example.invalid', client_id: 'cid', client_secret: 'csecret', refresh_token: 'rtoken' } })
  }
  const order = id => db.prepare('SELECT o.*, d.buyer_name, d.buyer_email, d.recipient_name, d.address_line1, d.address_line2, d.locality, d.administrative_area, d.postal_code, d.country_code FROM orders o LEFT JOIN order_delivery_details d ON d.order_id = o.id WHERE o.id = ?').bind(id).first()
  return { sqlite, db, env, catalog, addOrder, order }
}

const SEND = 'https://www.googleapis.com/auth/gmail.send'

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

// Text of the readable parts and the first PDF attachment of a sent MIME message.
function parse (mime) {
  const parts = mime.split(/\r\n--[A-Za-z0-9-]+/)
  let text = ''
  let pdf = null
  for (const part of parts) {
    const [head, ...rest] = part.split(/\r\n\r\n/)
    const body = rest.join('\r\n\r\n').replace(/\r\n/g, '')
    if (!/^[A-Za-z0-9+/=]+$/.test(body) || !body) continue
    const bytes = Buffer.from(body, 'base64')
    if (/application\/pdf/.test(head)) pdf = pdf || bytes
    else text += bytes.toString('utf8') + '\n'
  }
  return { headers: mime.split('\r\n\r\n')[0], text, pdf }
}

test('pdf writer: valid structure, correct xref offsets and Helvetica metrics', () => {
  const doc = createPdf({ title: 'Prueba €', author: 'Autora', created: new Date(0) })
  const page = doc.addPage()
  page.text('Hola ñandú € (1) \\ ok', 50, 60, { size: 12, bold: true })
  page.rect(50, 80, 100, 20)
  page.line(50, 110, 200, 110)
  const bytes = doc.toBytes()
  const text = new TextDecoder().decode(bytes)
  assert.ok(text.startsWith('%PDF-1.4\n') && text.endsWith('%%EOF\n'))
  const xref = Number(text.match(/startxref\n(\d+)/)[1])
  assert.equal(text.slice(xref, xref + 4), 'xref')
  for (const match of text.matchAll(/(\d{10}) 00000 n /g)) assert.match(text.slice(Number(match[1]), Number(match[1]) + 10), /^\d+ 0 obj/)
  assert.ok(bytes.length < 2000)
  // Helvetica: 'Hello' = 722+556+222+222+556; bold is wider.
  assert.equal(textWidth('Hello', 10), 22.78)
  assert.equal(textWidth('Hello', 10, true), 24.45)
  assert.deepEqual(toWinAnsi('€ñ Ω'), [0x80, 0xf1, 0x20, 0x3f])
  assert.deepEqual(wrapText('uno dos tres cuatro', 10, false, textWidth('uno dos', 10) + 1), ['uno dos', 'tres', 'cuatro'])
})

test('invoice config: defaults, opt-in and strict validation', () => {
  assert.equal(compileInvoice(undefined), null)
  assert.equal(compileInvoice({ enabled: false }), null)
  const seller = { name: 'Titular', tax_id: '00000000T', address: ['Calle 1'] }
  const minimal = compileInvoice({ enabled: true, seller })
  assert.deepEqual(minimal.series, { prefix: 'F', creditPrefix: 'RF', year: true, digits: 4, start: 1 })
  assert.equal(minimal.language, 'es')
  assert.equal(minimal.timezone, 'Europe/Madrid')
  assert.equal(Object.hasOwn(minimal, 'paymentText'), false)
  assert.equal(compileInvoice({ enabled: true, seller, payment_text: false }).paymentText, null)
  assert.equal(compileInvoice({ enabled: true, seller, payment_text: 'Transferencia' }).paymentText, 'Transferencia')
  const bad = [
    { enabled: true }, { enabled: true, seller: { ...seller, address: [] } }, { enabled: true, seller, extra: 1 },
    { enabled: true, seller, series: { prefix: 'A B' } }, { enabled: true, seller, series: { prefix: 'A', credit_prefix: 'A' } },
    { enabled: true, seller, series: { start: 0 } }, { enabled: true, seller, timezone: 'Mars/Base' }, { enabled: true, seller, language: 'fr' }
  ]
  for (const value of bad) assert.throws(() => compileInvoice(value), /invalid_invoice/, JSON.stringify(value))

  assert.equal(compileNotices(undefined, null), null)
  assert.equal(compileNotices({ enabled: false }, null), null)
  assert.deepEqual(compileNotices({ enabled: true }, null), { language: 'es', merchant: 'full', merchantLanguage: 'es', merchantInvoice: false, buyer: 'own', buyerInvoice: 'never' })
  assert.deepEqual(compileNotices({ enabled: true }, minimal), { language: 'es', merchant: 'full', merchantLanguage: 'es', merchantInvoice: true, buyer: 'own', buyerInvoice: 'on_request' })
  // 14.3 keys map onto the new ones.
  assert.equal(compileNotices({ enabled: true, buyer_confirmation: false, buyer_invoice: false }, minimal).buyer, 'none')
  assert.equal(compileNotices({ enabled: true, buyer_confirmation: false }, minimal).buyerInvoice, 'never')
  assert.equal(compileNotices({ enabled: true, merchant_details: false }, null).merchant, 'summary')
  assert.equal(compileNotices({ enabled: true, buyer_invoice: true }, minimal).buyerInvoice, 'always')
  assert.equal(compileNotices({ enabled: true, buyer_invoice: false }, minimal).buyerInvoice, 'never')
  assert.equal(compileNotices({ enabled: true, merchant: 'none' }, minimal).merchantInvoice, false)
  assert.throws(() => compileNotices({ enabled: true, merchant_invoice: true }, null), /requires_invoice/)
  assert.throws(() => compileNotices({ enabled: true, buyer_confirmation: false, buyer_invoice: true }, minimal), /buyer_invoice_requires/)
  assert.throws(() => compileNotices({ enabled: true, merchant: 'none', merchant_invoice: true }, minimal), /merchant_invoice_requires/)
  assert.throws(() => compileNotices({ enabled: true, merchant: 'full', merchant_details: true }, null), /merchant_and_merchant_details/)
  assert.throws(() => compileNotices({ enabled: true, buyer: 'own', buyer_confirmation: true }, null), /buyer_and_buyer_confirmation/)
  assert.throws(() => compileNotices({ enabled: true, merchant_details: 'yes' }, null), /invalid_order_notices/)
  assert.throws(() => compileNotices({ enabled: true, buyer: 'email' }, null), /invalid_order_notices/)
  assert.throws(() => compileNotices({ enabled: true, merchant_language: 'de' }, null), /invalid_order_notices/)
  assert.throws(() => compileNotices({ enabled: true, templates: { buyer_paid: { body: 'x' } } }, null), /templates/)
  assert.throws(() => compileNotices({ enabled: true, templates: { buyer_paid: { subject: { zh: 'x' } } } }, null), /templates/)
  const templated = compileNotices({ enabled: true, templates: { buyer_paid: { subject: 'Gracias · {site}', outro: { es: 'Plazo: **2 semanas**. [Condiciones](https://shop.example.invalid/legal/)', en: 'Lead time: 2 weeks.' } } } }, null)
  assert.deepEqual(templated.templates.buyer_paid.subject, { '*': 'Gracias · {site}' })
  assert.equal(templated.templates.buyer_paid.outro.es.html, '<p>Plazo: <strong>2 semanas</strong>. <a href="https://shop.example.invalid/legal/">Condiciones</a></p>')
  assert.equal(templated.templates.buyer_paid.outro.es.text, 'Plazo: 2 semanas. Condiciones (https://shop.example.invalid/legal/)')
})

test('catalog build: absent keys leave the release untouched; configured keys are compiled', () => {
  const root = mkdtempSync(join(tmpdir(), 'invoice-catalog-'))
  try {
    mkdirSync(join(root, 'functions/api/commerce'), { recursive: true })
    writeFileSync(join(root, 'functions/api/commerce/x.js'), '')
    mkdirSync(join(root, 'data'), { recursive: true })
    mkdirSync(join(root, 'content/product'), { recursive: true })
    const base = 'enabled: true\norigin: https://shop.example.invalid\ncurrency: eur\nstock_mode: made_to_order\n'
    writeFileSync(join(root, 'data/commerce.yml'), base)
    const plain = buildCatalog(root)
    assert.equal(Object.hasOwn(plain, 'invoice') || Object.hasOwn(plain, 'notices'), false)
    writeFileSync(join(root, 'data/commerce.yml'), `${base}order_notices:\n  enabled: true\ninvoice:\n  enabled: true\n  seller:\n    name: Titular\n    tax_id: 00000000T\n    address: [Calle 1]\n  series:\n    prefix: WEB\n`)
    const configured = buildCatalog(root)
    assert.equal(configured.invoice.series.prefix, 'WEB')
    assert.equal(configured.notices.buyer, 'own')
    // Invoicing shops collect the company tax ID by default; delivery fields are opt-in.
    assert.equal(configured.taxIdCollection, true)
    assert.equal(Object.hasOwn(configured, 'checkoutFields'), false)
    writeFileSync(join(root, 'data/commerce.yml'), `${base}checkout_fields: [delivery_notes, recipient_phone]\ncheckout_tax_id: false\n`)
    const fields = buildCatalog(root)
    assert.deepEqual(fields.checkoutFields, ['delivery_notes', 'recipient_phone'])
    assert.equal(Object.hasOwn(fields, 'taxIdCollection'), false)
    // cart_quote is a presentation flag (cart notice button): accepted, never in the catalog.
    writeFileSync(join(root, 'data/commerce.yml'), `${base}cart_quote: true\n`)
    assert.equal(Object.hasOwn(buildCatalog(root), 'cart_quote'), false)
    for (const bad of ['checkout_fields: [email]', 'checkout_fields: [delivery_notes, delivery_notes]', 'checkout_tax_id: "yes"', 'cart_quote: "yes"']) {
      writeFileSync(join(root, 'data/commerce.yml'), `${base}${bad}\n`)
      assert.throws(() => buildCatalog(root), /checkout_fields|checkout_tax_id|cart_quote/, bad)
    }
    assert.notEqual(configured.release, plain.release)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('invoice data: inclusive VAT breakdown, shipping line and number format', () => {
  const { sqlite, order } = fixture()
  return order(ORDER).then(row => {
    try {
      const data = buildInvoiceData({ order: row, details: row, config: INVOICE, issuedAt: PAID_AT })
      assert.equal(data.date, '2026-11-12')
      assert.equal(data.totalMinor, 2100)
      assert.equal(data.pricesIncludeTax, true)
      assert.equal(data.lines[0].description, 'Venta material 3D (Cuaderno ADN)')
      assert.equal(data.shipping.description, 'Envío')
      const coded = { ...INVOICE, itemLabel: 'Venta material 3D ({code}) {name}' }
      assert.equal(buildInvoiceData({ order: row, details: row, config: coded, issuedAt: PAID_AT }).lines[0].description, 'Venta material 3D (TEST-001) Cuaderno ADN')
      const snapshot = JSON.parse(row.snapshot_json)
      snapshot.items[0].code = 'CuADN'
      assert.equal(buildInvoiceData({ order: { ...row, snapshot_json: JSON.stringify(snapshot) }, details: row, config: coded, issuedAt: PAID_AT }).lines[0].description, 'Venta material 3D (CuADN) Cuaderno ADN')
      assert.deepEqual(data.taxes, [{ mode: 'inclusive', rateBps: 2100, baseMinor: 1736, taxMinor: 364 }])
      assert.equal(data.taxes[0].baseMinor + data.taxes[0].taxMinor, data.totalMinor)
      assert.deepEqual(data.customer.address, ['Calle Falsa 1', '2.º B', '28001 Ciudad', 'Provincia', 'España'])
      assert.equal(data.exemptNote, null)
      assert.equal(data.paymentText, 'Pagado con tarjeta')
      assert.equal(invoiceNumber({ series: 'WEB-2026', number: 7 }, data), 'WEB-2026-0007')
    } finally { sqlite.close() }
  })
})

test('invoice data: exempt destination prints the note; data problems raise InvoiceError', async () => {
  const exempt = fixture({ snapshot: snapshotFor(1, 'exempt') })
  try {
    const row = await exempt.order(ORDER)
    const data = buildInvoiceData({ order: row, details: row, config: INVOICE, issuedAt: PAID_AT })
    assert.deepEqual(data.taxes, [{ mode: 'exempt', rateBps: 0, baseMinor: 2100, taxMinor: 0 }])
    assert.match(data.exemptNote, /art\. 21 Ley 37\/1992/)
    const silent = buildInvoiceData({ order: row, details: row, config: { ...INVOICE, exemptNote: undefined, paymentText: null }, issuedAt: PAID_AT })
    assert.equal(silent.exemptNote, null)
    assert.equal(silent.paymentText, null)
    assert.throws(() => buildInvoiceData({ order: { ...row, snapshot_json: JSON.stringify({ items: [] }) }, details: row, config: INVOICE, issuedAt: PAID_AT }), error => error instanceof InvoiceError && error.code === 'invoice_totals_missing')
    assert.throws(() => buildInvoiceData({ order: { ...row, amount_total_minor: 1 }, details: row, config: INVOICE, issuedAt: PAID_AT }), error => error.code === 'invoice_total_mismatch')
  } finally { exempt.sqlite.close() }
})

test('numbering: gap-free, idempotent, per-year series, own start and immutable rows', async () => {
  const { sqlite, db, addOrder, order } = fixture()
  try {
    addOrder('33333333-3333-4333-8333-333333333333', 'b')
    addOrder('44444444-4444-4444-8444-444444444444', 'c')
    const config = { ...INVOICE, series: { ...INVOICE.series, start: 25 } }
    const issue = async (id, issuedAt = PAID_AT) => {
      const row = await order(id)
      return getOrIssueInvoice(db, { order: row, details: row, config, issuedAt })
    }
    const first = await issue(ORDER)
    assert.deepEqual([first.series, first.number], ['WEB-2026', 25])
    assert.equal((await issue(ORDER, PAID_AT + 99999)).number, 25)
    assert.equal(JSON.parse((await issue(ORDER)).data_json).date, '2026-11-12')
    assert.equal((await issue('33333333-3333-4333-8333-333333333333')).number, 26)
    // New year, new series from its own start; December 31 in Madrid vs. UTC.
    const newYear = await issue('44444444-4444-4444-8444-444444444444', Date.UTC(2026, 11, 31, 23, 30) / 1000)
    assert.deepEqual([newYear.series, newYear.number], ['WEB-2027', 25])
    assert.equal(localDate(Date.UTC(2026, 11, 31, 23, 30) / 1000, 'UTC'), '2026-12-31')
    // EU daylight saving boundaries (01:00 UTC on the last Sunday of March/October).
    const madrid = (y, m, d, h, min) => localDate(Date.UTC(y, m - 1, d, h, min) / 1000, 'Europe/Madrid')
    assert.equal(madrid(2026, 3, 28, 23, 30), '2026-03-29') // CET +1
    assert.equal(madrid(2026, 3, 29, 21, 59), '2026-03-29') // CEST +2 from 01:00 UTC
    assert.equal(madrid(2026, 3, 29, 22, 0), '2026-03-30')
    assert.equal(madrid(2026, 10, 24, 22, 0), '2026-10-25')
    assert.equal(madrid(2026, 10, 25, 22, 59), '2026-10-25') // CET again after 01:00 UTC
    assert.equal(madrid(2026, 10, 25, 23, 0), '2026-10-26')
    assert.equal(localDate(Date.UTC(2026, 6, 1, 2, 59) / 1000, 'America/Argentina/Buenos_Aires'), '2026-06-30')
    assert.throws(() => localDate(0, 'Mars/Base'), /unsupported_time_zone/)
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM invoices').get().n, 3)
    assert.throws(() => sqlite.prepare('UPDATE invoices SET total_minor = 0').run(), /invoice_immutable/)
    assert.throws(() => sqlite.prepare('DELETE FROM invoices').run(), /invoice_immutable/)
    // Without a year the series is just the prefix.
    const flat = await issueInvoice(db, { orderId: ORDER, kind: 'credit_note', reference: 'r1', data: buildCreditNoteData(first, { ...config, series: { ...config.series, year: false } }, PAID_AT), config: { ...config, series: { ...config.series, year: false } }, issuedAt: PAID_AT })
    assert.deepEqual([flat.series, flat.number], ['RWEB', 25])
  } finally { sqlite.close() }
})

test('money formatting without Intl: grouping, signs, zero-decimal and other currencies', () => {
  assert.equal(formatMoney(6205, 'eur', 2), '62,05\u00a0€')
  assert.equal(formatMoney(123456, 'eur', 2), '1234,56\u00a0€')
  assert.equal(formatMoney(1234567, 'eur', 2), '12.345,67\u00a0€')
  assert.equal(formatMoney(5, 'eur', 2), '0,05\u00a0€')
  assert.equal(formatMoney(123456, 'eur', 2, 'en'), '€1,234.56')
  assert.equal(formatMoney(-1234567, 'usd', 2, 'en'), '-$12,345.67')
  assert.equal(formatMoney(1500, 'jpy', 0), '1500\u00a0JPY')
  assert.equal(formatMoney(1500, 'chf', 2, 'en'), '15.00\u00a0CHF')
})

test('region names: Spanish provinces by name, other countries keep the code', () => {
  assert.equal(regionName('ES', 'MU'), 'Murcia')
  assert.equal(regionName('ES', 'PM'), 'Baleares')
  assert.equal(regionName('ES', 'XX'), 'XX')
  assert.equal(regionName('PT', '11'), '11')
  assert.equal(regionName('ES', null), null)
})

test('invoice orders must be paid', async () => {
  const { sqlite, db, order } = fixture()
  try {
    sqlite.prepare("UPDATE orders SET payment_status = 'pending', fulfillment_status = 'awaiting_payment'").run()
    const row = await order(ORDER)
    await assert.rejects(getOrIssueInvoice(db, { order: row, details: row, config: INVOICE, issuedAt: PAID_AT }), error => error.code === 'invoice_order_not_paid')
  } finally { sqlite.close() }
})

test('credit note negates every amount, keeps the reference and renders as a PDF', async () => {
  const { sqlite, db, order } = fixture()
  try {
    const row = await order(ORDER)
    const invoice = await getOrIssueInvoice(db, { order: row, details: row, config: INVOICE, issuedAt: PAID_AT })
    const data = buildCreditNoteData(invoice, INVOICE, PAID_AT + 86400 * 3)
    assert.equal(data.totalMinor, -2100)
    assert.deepEqual(data.taxes, [{ mode: 'inclusive', rateBps: 2100, baseMinor: -1736, taxMinor: -364 }])
    assert.deepEqual(data.rectifies, { number: 'WEB-2026-0001', date: '2026-11-12' })
    const credit = await issueInvoice(db, { orderId: ORDER, kind: 'credit_note', reference: 'refund-1', data, config: INVOICE, issuedAt: PAID_AT + 86400 * 3 })
    assert.equal(invoiceNumber(credit), 'RWEB-2026-0001')
    const pdf = renderInvoicePdf(credit)
    assert.equal(new TextDecoder().decode(pdf.slice(0, 8)), '%PDF-1.4')
    assert.equal(formatMoney(-2100, 'eur', 2), '-21,00\u00a0€')
  } finally { sqlite.close() }
})

test('invoice PDF: A4, small, multi-page for long documents', async () => {
  const { sqlite, order } = fixture()
  try {
    const row = await order(ORDER)
    const data = buildInvoiceData({ order: row, details: row, config: INVOICE, issuedAt: PAID_AT })
    const stored = { kind: 'invoice', series: 'WEB-2026', number: 1, issued_at: PAID_AT, data_json: JSON.stringify(data) }
    const pdf = renderInvoicePdf(stored)
    assert.ok(pdf.length > 1500 && pdf.length < 10000, `size ${pdf.length}`)
    assert.match(new TextDecoder().decode(pdf), /\/Count 1 /)
    const many = { ...data, lines: Array.from({ length: 40 }, (_, index) => ({ ...data.lines[0], description: `Línea ${index} con una descripción larga para provocar el ajuste de texto en varias líneas dentro de la columna` })) }
    const long = renderInvoicePdf({ ...stored, data_json: JSON.stringify(many) })
    assert.match(new TextDecoder().decode(long), /\/Count [2-9] /)
  } finally { sqlite.close() }
})

test('notices: merchant gets buyer data and the invoice, buyer gets a confirmation with the same invoice', async () => {
  const { sqlite, env, catalog } = fixture()
  try {
    const { fetch, sent } = gmail()
    // One tick drains the merchant notice, then the buyer event it enqueued.
    const summary = await dispatchScheduledNotices(env, catalog, { fetch, now: () => 100 })
    assert.equal(summary.delivered, 2)
    const merchant = parse(sent[0])
    assert.match(merchant.headers, /^To: .*tienda@example\.invalid/m)
    assert.match(merchant.headers, /^Reply-To: comprador@example\.invalid/m)
    for (const expected of ['Persona Ficticia', 'comprador@example.invalid', '+34000000000', 'Calle Falsa 1', '28001 Ciudad', 'Factura PDF adjunta', 'Cuaderno ADN', '21,00']) assert.ok(merchant.text.includes(expected), expected)
    assert.ok(merchant.pdf && new TextDecoder().decode(merchant.pdf.slice(0, 5)) === '%PDF-')
    assert.match(sent[0], /filename="WEB-2026-0001\.pdf"/)

    // The buyer confirmation is a separate outbox event.
    assert.equal(sqlite.prepare("SELECT status FROM outbox WHERE event_type = 'buyer.confirmation'").get().status, 'delivered')
    assert.equal(sent.length, 2)
    const buyer = parse(sent[1])
    assert.match(buyer.headers, /^To: .*comprador@example\.invalid/m)
    assert.match(buyer.headers, /^Reply-To: tienda@example\.invalid/m)
    for (const expected of ['Hola Persona Ficticia', 'Cuaderno ADN', '21,00', 'Calle Falsa 1', 'Adjuntamos la factura']) assert.ok(buyer.text.includes(expected), expected)
    assert.ok(buyer.pdf)
    assert.ok(buyer.pdf.equals(merchant.pdf), 'same invoice, not a second number')
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM invoices').get().n, 1)

    // Nothing else is pending and a redelivery does not duplicate the event.
    assert.equal((await dispatchScheduledNotices(env, catalog, { fetch, now: () => 300 })).attempted, 0)
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM outbox WHERE event_type = 'buyer.confirmation'").get().n, 1)
  } finally { sqlite.close() }
})

test('notices: buyer confirmation without invoice, without address or switched off', async () => {
  for (const [notices, buyerEmail, expectMail] of [
    [{ ...NOTICES, buyerInvoice: 'never' }, 'comprador@example.invalid', 'plain'],
    [NOTICES, '', 'none'],
    [{ ...NOTICES, buyer: 'none', buyerInvoice: 'never' }, 'comprador@example.invalid', 'none']
  ]) {
    const { sqlite, env, catalog } = fixture({ notices, buyerEmail })
    try {
      const { fetch, sent } = gmail()
      for (let turn = 1; turn <= 3; turn++) await dispatchScheduledNotices(env, catalog, { fetch, now: () => turn * 100 })
      if (expectMail === 'none') {
        assert.equal(sent.length, 1, 'merchant only')
        assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM outbox WHERE status != 'delivered'").get().n, 0)
      } else {
        assert.equal(sent.length, 2)
        const buyer = parse(sent[1])
        assert.equal(buyer.pdf, null)
        assert.ok(!buyer.text.includes('Adjuntamos'))
      }
    } finally { sqlite.close() }
  }
})

test('notices: an order whose data cannot be invoiced still notifies, with the reason', async () => {
  const { sqlite, env, catalog } = fixture({ snapshot: { currency: 'eur', minorUnit: 2, subtotalMinor: 1500, totalMinor: 1500, items: [{ productId: PRODUCT, sku: 'TEST-001', name: 'Cuaderno', quantity: 1, unitAmountMinor: 1500, lineTotalMinor: 1500 }] } })
  try {
    const { fetch, sent } = gmail()
    assert.equal((await dispatchScheduledNotices(env, catalog, { fetch, now: () => 100 })).delivered, 2)
    const merchant = parse(sent[0])
    assert.equal(merchant.pdf, null)
    assert.equal(parse(sent[1]).pdf, null)
    assert.match(merchant.text, /Factura no generada \(invoice_totals_missing\)/)
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM invoices').get().n, 0)
  } finally { sqlite.close() }
})

test('notices disabled: today\'s notice (no buyer data, no attachment, no extra event)', async () => {
  const { sqlite, env, catalog } = fixture({ notices: null, invoice: null })
  try {
    const { fetch, sent } = gmail()
    await dispatchScheduledNotices(env, catalog, { fetch, now: () => 100 })
    await dispatchScheduledNotices(env, catalog, { fetch, now: () => 200 })
    assert.equal(sent.length, 1)
    const merchant = parse(sent[0])
    assert.equal(merchant.pdf, null)
    for (const forbidden of ['comprador@example.invalid', 'Calle Falsa', '+34000000000']) assert.ok(!merchant.text.includes(forbidden), forbidden)
    assert.ok(merchant.text.includes('panel de Stripe'))
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM outbox').get().n, 1)
  } finally { sqlite.close() }
})

test('admin: invoice PDF endpoint issues once, needs the token and the configuration', async () => {
  const { sqlite, env, catalog } = fixture()
  try {
    const call = (path, options = {}, cat = catalog) => handleAdmin(new Request(`https://shop.example.invalid${path}`, { headers: { authorization: `Bearer ${'x'.repeat(40)}` }, ...options }), env, cat)
    const url = `/api/commerce/admin/orders/${ORDER}/invoice.pdf`
    assert.equal((await handleAdmin(new Request(`https://shop.example.invalid${url}`), env, catalog)).status, 401)
    const response = await call(url)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type'), 'application/pdf')
    assert.match(response.headers.get('content-disposition'), /WEB-2026-0001\.pdf/)
    assert.equal(new TextDecoder().decode((await response.arrayBuffer()).slice(0, 5)), '%PDF-')
    assert.ok((await (await call(url)).arrayBuffer()).byteLength > 0)
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM invoices').get().n, 1)
    assert.equal((await call(url, {}, { ...catalog, invoice: undefined })).status, 404)
    assert.equal((await call('/api/commerce/admin/orders/99999999-9999-4999-8999-999999999999/invoice.pdf')).status, 404)
    assert.equal((await call(url, { method: 'DELETE' })).status, 405)
  } finally { sqlite.close() }
})

test('simplified invoice: «FACTURA SIMPLIFICADA» only without buyer tax ID, credit note included', async () => {
  const seller = { name: 'Titular', tax_id: '00000000T', address: ['Calle 1'] }
  assert.equal(compileInvoice({ enabled: true, seller }).simplified, true)
  assert.equal(compileInvoice({ enabled: true, seller, language: 'en' }).simplified, false)
  assert.equal(compileInvoice({ enabled: true, seller, simplified: false }).simplified, false)
  assert.equal(compileInvoice({ enabled: true, seller, language: 'en', simplified: true }).simplified, true)
  assert.throws(() => compileInvoice({ enabled: true, seller, simplified: 'yes' }), /invalid_invoice/)

  const config = { ...INVOICE, simplified: true }
  const { sqlite, order } = fixture()
  try {
    const row = await order(ORDER)
    const text = data => new TextDecoder().decode(renderInvoicePdf({ kind: 'invoice', series: 'WEB-2026', number: 1, issued_at: PAID_AT, data_json: JSON.stringify(data) }))
    const plain = buildInvoiceData({ order: row, details: row, config, issuedAt: PAID_AT })
    assert.equal(plain.simplified, true)
    assert.match(text(plain), /FACTURA SIMPLIFICADA/)
    const company = buildInvoiceData({ order: row, details: { ...row, buyer_tax_id: 'B12345674', buyer_business_name: 'Empresa SL' }, config, issuedAt: PAID_AT })
    assert.equal(Object.hasOwn(company, 'simplified'), false)
    assert.doesNotMatch(text(company), /SIMPLIFICADA/)
    const off = buildInvoiceData({ order: row, details: row, config: INVOICE, issuedAt: PAID_AT })
    assert.doesNotMatch(text(off), /SIMPLIFICADA/)
    // Rows issued before 14.6.0 carry no flag and keep their title.
    const old = { ...plain }
    delete old.simplified
    assert.doesNotMatch(text(old), /SIMPLIFICADA/)

    const invoice = { kind: 'invoice', series: 'WEB-2026', number: 1, issued_at: PAID_AT, data_json: JSON.stringify(plain) }
    const credit = buildCreditNoteData(invoice, config, PAID_AT + 86400)
    assert.equal(credit.simplified, true)
    assert.match(new TextDecoder().decode(renderInvoicePdf({ kind: 'credit_note', series: 'RWEB-2026', number: 1, issued_at: PAID_AT + 86400, data_json: JSON.stringify(credit) })), /FACTURA RECTIFICATIVA SIMPLIFICADA/)
  } finally { sqlite.close() }
})

// 14.29: credit notes follow the refunds.
function refundEvent (sqlite, orderId, cumulative, total = 2100, at = PAID_AT + 86400) {
  const type = cumulative >= total ? 'payment.refunded' : 'payment.partially_refunded'
  sqlite.prepare('UPDATE orders SET payment_status = ?, refund_amount_minor = ? WHERE id = ?').run(cumulative >= total ? 'refunded' : 'partially_refunded', cumulative, orderId)
  const eventKey = `${orderId}:payment.refund:${cumulative}`
  sqlite.prepare("INSERT OR IGNORE INTO outbox VALUES (?, ?, ?, ?, 'pending', 0, 0, NULL, NULL, ?, ?)")
    .run(eventKey, orderId, type, JSON.stringify({ eventKey, orderId, eventType: type, refundAmountMinor: cumulative }), at, at)
}

test('partial credit note: VAT in the invoice ratio, shares add up, the last one closes each group exactly', async () => {
  const { sqlite, db, order } = fixture()
  try {
    const row = await order(ORDER)
    const invoice = await getOrIssueInvoice(db, { order: row, details: row, config: INVOICE, issuedAt: PAID_AT })
    const first = buildPartialCreditNoteData(invoice, INVOICE, PAID_AT + 86400, 500)
    assert.equal(first.totalMinor, -500)
    assert.deepEqual(first.taxes, [{ mode: 'inclusive', rateBps: 2100, baseMinor: -413, taxMinor: -87 }])
    assert.deepEqual(first.lines.map(line => [line.description, line.quantity, line.totalMinor]), [['Devolución parcial del pedido', null, -500]])
    assert.equal(first.shipping, null)
    assert.deepEqual(first.rectifies, { number: 'WEB-2026-0001', date: '2026-11-12' })
    const rest = buildPartialCreditNoteData(invoice, INVOICE, PAID_AT + 86400, 1600, new Map([['inclusive:2100', { baseMinor: 413, taxMinor: 87 }]]))
    assert.deepEqual(rest.taxes, [{ mode: 'inclusive', rateBps: 2100, baseMinor: -1323, taxMinor: -277 }])
    assert.throws(() => buildPartialCreditNoteData(invoice, INVOICE, PAID_AT, 2101), error => error.code === 'credit_note_amount_invalid')
    assert.throws(() => buildPartialCreditNoteData(invoice, INVOICE, PAID_AT, 0), error => error.code === 'credit_note_amount_invalid')
    // Two tax groups: largest remainder keeps the sum, each line names its group.
    const mixed = { ...invoice, data_json: JSON.stringify({ ...JSON.parse(invoice.data_json), taxes: [{ mode: 'inclusive', rateBps: 2100, baseMinor: 1000, taxMinor: 210 }, { mode: 'exempt', rateBps: 0, baseMinor: 500, taxMinor: 0 }], totalMinor: 1710 }) }
    const split = buildPartialCreditNoteData(mixed, INVOICE, PAID_AT, 1000)
    assert.deepEqual(split.taxes, [{ mode: 'inclusive', rateBps: 2100, baseMinor: -585, taxMinor: -123 }, { mode: 'exempt', rateBps: 0, baseMinor: -292, taxMinor: 0 }])
    assert.deepEqual(split.lines.map(line => line.description), ['Devolución parcial del pedido (IVA 21 %)', 'Devolución parcial del pedido (Base exenta)'])
    assert.equal(split.lines.reduce((total, line) => total + line.totalMinor, 0), -1000)
    assert.match(new TextDecoder().decode(renderInvoicePdf({ kind: 'credit_note', series: 'RWEB-2026', number: 1, issued_at: PAID_AT, data_json: JSON.stringify(split) })), /FACTURA RECTIFICATIVA/)
  } finally { sqlite.close() }
})

test('refund notices: each refund issues its credit note once, attached for the shop and mailed to the buyer', async () => {
  const { sqlite, env, catalog } = fixture()
  try {
    const { fetch, sent } = gmail()
    assert.equal((await dispatchScheduledNotices(env, catalog, { fetch, now: () => 100 })).delivered, 2)
    refundEvent(sqlite, ORDER, 500)
    // Merchant notice with the credit note, then the buyer mail it enqueued.
    assert.equal((await dispatchScheduledNotices(env, catalog, { fetch, now: () => 200 })).delivered, 2)
    const merchant = parse(sent[2])
    assert.match(sent[2], /filename="RWEB-2026-0001\.pdf"/)
    assert.ok(merchant.text.includes('Factura rectificativa PDF adjunta'))
    const buyer = parse(sent[3])
    assert.match(buyer.headers, /^To: .*comprador@example\.invalid/m)
    assert.ok(buyer.text.includes('Te hemos devuelto 5,00'), buyer.text)
    assert.match(sent[3], /filename="RWEB-2026-0001\.pdf"/)
    assert.ok(buyer.pdf.equals(merchant.pdf))
    // The rest: a second note for 16,00 that closes the invoice; nothing is filed in Drive.
    refundEvent(sqlite, ORDER, 2100, 2100, PAID_AT + 86400 * 2)
    assert.equal((await dispatchScheduledNotices(env, catalog, { fetch, now: () => 300 })).delivered, 2)
    const notes = sqlite.prepare("SELECT series, number, reference, total_minor, issued_at FROM invoices WHERE kind = 'credit_note' ORDER BY id").all().map(row => ({ ...row }))
    assert.deepEqual(notes, [
      { series: 'RWEB-2026', number: 1, reference: 'refund-500', total_minor: -500, issued_at: PAID_AT + 86400 },
      { series: 'RWEB-2026', number: 2, reference: 'refund-2100', total_minor: -1600, issued_at: PAID_AT + 86400 * 2 }
    ])
    assert.ok(parse(sent[5]).text.includes('Te hemos devuelto 16,00'))
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM outbox WHERE event_type = 'credit_note.archive'").get().n, 0)
    // A redelivered or stale refund event issues nothing more.
    sqlite.prepare("UPDATE outbox SET status = 'pending' WHERE event_type IN ('payment.partially_refunded', 'payment.refunded')").run()
    await dispatchScheduledNotices(env, catalog, { fetch, now: () => 400 })
    await dispatchScheduledNotices(env, catalog, { fetch, now: () => 500 })
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM invoices WHERE kind = 'credit_note'").get().n, 2)
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM outbox WHERE event_type = 'buyer.credit_note'").get().n, 2)
  } finally { sqlite.close() }
})

test('refund notices: full refund negates the invoice; buyer mail only for invoice receivers; Drive copy when archived', async () => {
  const { sqlite, env, catalog } = fixture({ notices: { ...NOTICES, buyerInvoice: 'on_request' }, invoice: { ...INVOICE, driveArchive: true } })
  try {
    const { fetch } = gmail()
    sqlite.prepare("UPDATE outbox SET status = 'delivered'").run()
    refundEvent(sqlite, ORDER, 2100)
    await dispatchScheduledNotices(env, { ...catalog, invoice: { ...INVOICE, driveArchive: true } }, { fetch, limit: 1, now: () => 100 })
    const note = sqlite.prepare("SELECT id, total_minor, data_json FROM invoices WHERE kind = 'credit_note'").get()
    assert.equal(note.total_minor, -2100)
    const data = JSON.parse(note.data_json)
    assert.equal(data.lines[0].description, 'Venta material 3D (Cuaderno ADN)')
    assert.ok(data.shipping.totalMinor < 0)
    assert.deepEqual(sqlite.prepare("SELECT event_type FROM outbox WHERE status = 'pending' ORDER BY event_key").all().map(row => row.event_type), ['credit_note.archive'])
    assert.equal(JSON.parse(sqlite.prepare("SELECT payload_json FROM outbox WHERE event_type = 'credit_note.archive'").get().payload_json).creditNoteId, note.id)
  } finally { sqlite.close() }
})

test('refund notices without automatic invoices: no invoice and credit note are started by the refund', async () => {
  const notices = { ...NOTICES, merchantInvoice: false, buyerInvoice: 'never' }
  const { sqlite, env, catalog } = fixture({ notices })
  try {
    const { fetch } = gmail()
    sqlite.prepare("UPDATE outbox SET status = 'delivered'").run()
    refundEvent(sqlite, ORDER, 2100)
    await dispatchScheduledNotices(env, catalog, { fetch, now: () => 100 })
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM invoices').get().n, 0)
  } finally { sqlite.close() }
})

test('credit notes: a concurrent issue for another refund loses and retries instead of double crediting', async () => {
  const { sqlite, db, order } = fixture()
  try {
    const row = await order(ORDER)
    const invoice = await getOrIssueInvoice(db, { order: row, details: row, config: INVOICE, issuedAt: PAID_AT })
    const results = await Promise.allSettled([
      issueRefundCreditNote(db, { invoice, config: INVOICE, issuedAt: PAID_AT, refundedMinor: 500 }),
      issueRefundCreditNote(db, { invoice, config: INVOICE, issuedAt: PAID_AT, refundedMinor: 2100 })
    ])
    assert.deepEqual(results.map(result => result.status), ['fulfilled', 'rejected'])
    assert.equal(results[1].reason.message, 'credit_note_conflict')
    const retried = await issueRefundCreditNote(db, { invoice, config: INVOICE, issuedAt: PAID_AT, refundedMinor: 2100 })
    assert.equal(retried.total_minor, -1600)
    assert.equal(await issueRefundCreditNote(db, { invoice, config: INVOICE, issuedAt: PAID_AT, refundedMinor: 1000 }), null)
    assert.equal(sqlite.prepare("SELECT -SUM(total_minor) AS n FROM invoices WHERE kind = 'credit_note'").get().n, 2100)
  } finally { sqlite.close() }
})

test('admin: credit note PDF issues the one a pre-14.29 refund lacks, once, and refuses unrefunded orders', async () => {
  const { sqlite, env, catalog } = fixture()
  try {
    const call = path => handleAdmin(new Request(`https://shop.example.invalid${path}`, { headers: { authorization: `Bearer ${'x'.repeat(40)}` } }), env, catalog)
    const url = `/api/commerce/admin/orders/${ORDER}/credit-note.pdf`
    assert.equal((await call(url)).status, 409)
    sqlite.prepare("UPDATE orders SET payment_status = 'refunded', refund_amount_minor = 2100 WHERE id = ?").run(ORDER)
    const response = await call(url)
    assert.equal(response.status, 200)
    assert.match(response.headers.get('content-disposition'), /RWEB-2026-0001\.pdf/)
    assert.equal((await call(url)).status, 200)
    assert.deepEqual(sqlite.prepare('SELECT kind, total_minor FROM invoices ORDER BY id').all().map(row => [row.kind, row.total_minor]), [['invoice', 2100], ['credit_note', -2100]])
  } finally { sqlite.close() }
})

// 14.51: full invoice for a buyer who gives their tax ID after a simplified one.
const SIMPLIFIED = { ...INVOICE, simplified: true, series: { ...INVOICE.series } }
const latin = bytes => new TextDecoder('latin1').decode(bytes)

function replacementCall (env, catalog) {
  return (body, id = ORDER) => handleAdmin(new Request(`https://shop.example.invalid/api/commerce/admin/orders/${id}/replacement-invoice`, {
    method: 'POST',
    headers: { authorization: `Bearer ${'x'.repeat(40)}`, 'content-type': 'application/json' },
    body: JSON.stringify(body)
  }), env, catalog)
}

test('replacement invoice: the draft writes nothing; issuing keeps the simplified one and takes its own series', async () => {
  const { sqlite, db, env, catalog, order } = fixture({ invoice: { ...SIMPLIFIED, driveArchive: true }, snapshot: snapshotFor(2) })
  try {
    const call = replacementCall(env, catalog)
    const early = await call({ tax_id: 'B12345674' })
    assert.equal(early.status, 409)
    assert.equal((await early.json()).error, 'invoice_not_issued')
    const row = await order(ORDER)
    const source = await getOrIssueInvoice(db, { order: row, details: row, config: catalog.invoice, issuedAt: PAID_AT })
    const before = JSON.stringify(sqlite.prepare('SELECT * FROM invoices').all())
    const outbox = sqlite.prepare('SELECT COUNT(*) AS n FROM outbox').get().n

    const draft = await call({ tax_id: 'b-1234567 4' })
    assert.equal(draft.status, 200)
    assert.match(draft.headers.get('content-disposition'), /borrador\.pdf/)
    const text = latin(await draft.arrayBuffer())
    assert.match(text, /BORRADOR/)
    assert.match(text, /sin asignar \\\(serie FWEB-\d{4}\\\)/)
    assert.match(text, /NIF: B12345674/)
    assert.equal(JSON.stringify(sqlite.prepare('SELECT * FROM invoices').all()), before)
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM outbox').get().n, outbox)

    const issued = await call({ tax_id: 'B12345674', name: 'Centro Ficticio', address: ['Calle Fiscal 2', '28001 Ciudad'], issue: true })
    assert.equal(issued.status, 200)
    assert.match(issued.headers.get('content-disposition'), /FWEB-\d{4}-0001\.pdf/)
    const pdf = latin(await issued.arrayBuffer())
    assert.doesNotMatch(pdf, /BORRADOR|SIMPLIFICADA/)
    assert.match(pdf, /Sustituye a la factura simplificada WEB-2026-0001 \\\(12\/11\/2026\\\)/)
    assert.match(pdf, /Fecha de la operaci\\363n: 12\/11\/2026/)
    // 2 x 15,00 with 21 % VAT: 24,79 net, 12,395 per unit.
    assert.match(pdf, /12,395[^0-9]/)
    assert.match(pdf, /Precios sin IVA/)

    const rows = sqlite.prepare('SELECT * FROM invoices ORDER BY id').all()
    assert.equal(rows.length, 2)
    assert.equal(JSON.stringify(rows.slice(0, 1)), before)
    const data = JSON.parse(rows[1].data_json)
    assert.deepEqual(data.customer, { name: 'Centro Ficticio', address: ['Calle Fiscal 2', '28001 Ciudad'], taxId: 'B12345674' })
    assert.equal(Object.hasOwn(data, 'simplified'), false)
    assert.equal(rows[1].total_minor, source.total_minor)
    assert.deepEqual(data.taxes, JSON.parse(source.data_json).taxes)
    assert.equal(data.lines[0].netMinor + data.shipping.netMinor, data.taxes[0].baseMinor)
    const events = sqlite.prepare("SELECT event_type, payload_json FROM outbox WHERE event_type = 'invoice.archive'").all()
    assert.deepEqual(events.map(event => JSON.parse(event.payload_json).invoiceId), [rows[1].id])

    // Same request: same row. Other details: refused. The shop series is not touched.
    assert.equal((await call({ tax_id: 'B12345674', name: 'Centro Ficticio', address: ['Calle Fiscal 2', '28001 Ciudad'], issue: true })).status, 200)
    const other = await call({ tax_id: 'B99999997', issue: true })
    assert.equal(other.status, 409)
    assert.equal((await other.json()).error, 'replacement_exists')
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM invoices').get().n, 2)
    // A later refund does not hide what was issued.
    sqlite.prepare('UPDATE orders SET refund_amount_minor = 500 WHERE id = ?').run(ORDER)
    assert.equal((await call({ tax_id: 'B12345674', name: 'Centro Ficticio', address: ['Calle Fiscal 2', '28001 Ciudad'], issue: true })).status, 200)
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM invoices').get().n, 2)
    assert.throws(() => sqlite.prepare("DELETE FROM invoices WHERE reference = 'order'").run(), /invoice_immutable/)

    // The panel downloads the valid one; the first stays available.
    const download = path => handleAdmin(new Request(`https://shop.example.invalid/api/commerce/admin/orders/${ORDER}/invoice.pdf${path}`, { headers: { authorization: `Bearer ${'x'.repeat(40)}` } }), env, catalog)
    assert.match((await download('')).headers.get('content-disposition'), /"FWEB-/)
    assert.match((await download('?document=original')).headers.get('content-disposition'), /"WEB-2026-0001/)
  } finally { sqlite.close() }
})

test('replacement invoice: only for simplified, unrefunded orders with valid buyer data', async () => {
  const { sqlite, db, env, catalog, addOrder, order } = fixture({ invoice: SIMPLIFIED })
  try {
    const call = replacementCall(env, catalog)
    const row = await order(ORDER)
    const issue = (id, details) => getOrIssueInvoice(db, { order: { ...row, id }, details, config: catalog.invoice, issuedAt: PAID_AT })
    await issue(ORDER, row)
    for (const body of [{}, { tax_id: 'ABC' }, { tax_id: 'SINNUMEROS' }, { tax_id: '12345' }, { tax_id: 'B12345675' }, { tax_id: '00000000A' }, { tax_id: 'ESB12345675' }, { tax_id: 'B12345674', name: ' ' }, { tax_id: 'B12345674', address: [] }, { tax_id: 'B12345674', address: ['a\nb'] }, { tax_id: 'B12345674', issue: 'yes' }, { tax_id: 'B12345674', number: 9 }]) assert.equal((await call(body)).status, 400, JSON.stringify(body))
    assert.equal((await call({ tax_id: 'B12345674' }, '99999999-9999-4999-8999-999999999999')).status, 404)
    assert.equal((await replacementCall(env, { ...catalog, invoice: undefined })({ tax_id: 'B12345674' })).status, 404)

    for (const taxId of ['00000000T', 'X0000000T', 'Y0000000Z', 'K0000001R', 'Q2826000H', 'ESB12345674', 'PT123456789']) assert.equal((await call({ tax_id: taxId })).status, 200, taxId)
    assert.equal((await (await call({ tax_id: 'B12345674', name: 'compras@example.invalid' })).json()).error, 'replacement_customer_incomplete')

    const company = '33333333-3333-4333-8333-333333333333'
    addOrder(company, 'b')
    await issue(company, { ...row, buyer_tax_id: 'B12345674' })
    assert.equal((await (await call({ tax_id: 'B12345674', issue: true }, company)).json()).error, 'replacement_not_simplified')

    sqlite.prepare('UPDATE orders SET refund_amount_minor = 500 WHERE id = ?').run(ORDER)
    assert.equal((await (await call({ tax_id: 'B12345674', issue: true })).json()).error, 'replacement_after_refund')
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM invoices').get().n, 2)
  } finally { sqlite.close() }
})

test('replacement invoice: series key is optional, validated and absent from the catalog when unused', () => {
  const seller = { name: 'Titular', tax_id: '00000000T', address: ['Calle 1'] }
  const series = value => compileInvoice({ enabled: true, seller, series: { prefix: 'WEB', ...value } }).series
  assert.equal(Object.hasOwn(series({}), 'fullPrefix'), false)
  assert.equal(series({ full_prefix: 'WEBC' }).fullPrefix, 'WEBC')
  for (const wrong of ['WEB', 'RWEB', 'con espacio', '']) assert.throws(() => series({ full_prefix: wrong }), /invalid_invoice/)
})

test('replacement invoice: a refund that lands while issuing wins; long buyer names wrap; unit prices give the line back', async () => {
  const { sqlite, db, order } = fixture({ invoice: SIMPLIFIED })
  try {
    const row = await order(ORDER)
    await getOrIssueInvoice(db, { order: row, details: row, config: SIMPLIFIED, issuedAt: PAID_AT })
    const racing = {
      prepare (sql) {
        if (/INSERT OR IGNORE INTO invoices/.test(sql)) sqlite.prepare('UPDATE orders SET refund_amount_minor = 100 WHERE id = ?').run(ORDER)
        return db.prepare(sql)
      }
    }
    await assert.rejects(issueReplacementInvoice(racing, { orderId: ORDER, customer: { taxId: 'B12345674' }, config: SIMPLIFIED, issuedAt: PAID_AT }), { code: 'replacement_after_refund' })
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM invoices').get().n, 1)

    const source = sqlite.prepare('SELECT * FROM invoices').get()
    const data = JSON.parse(source.data_json)
    data.lines[0] = { ...data.lines[0], quantity: 999, netMinor: 8256 }
    const name = Array(18).fill('ORGANO').join(' ')
    const replaced = buildReplacementData({ ...source, data_json: JSON.stringify(data) }, { customer: { taxId: 'B12345674', name }, config: SIMPLIFIED, issuedAt: PAID_AT })
    assert.equal(Object.hasOwn(replaced, 'operationDate'), false)
    const pdf = latin(renderInvoicePdf({ ...source, series: 'FWEB-2026', data_json: JSON.stringify(replaced) }))
    assert.doesNotMatch(pdf, new RegExp(name))
    const unit = Number(pdf.match(/\((0,\d+)[^)]*\) Tj/)[1].replace(',', '.'))
    assert.equal(Math.round(unit * 999 * 100), 8256)
  } finally { sqlite.close() }
})
