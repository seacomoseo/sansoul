import { CommerceError } from './http.js'
import { sha256Hex } from './catalog.js'
import { deliveryDetails } from './delivery.js'
import { isSyntheticTestFixture } from './approval.js'
import { STRIPE_SESSION_MAX_TTL_SECONDS } from './expiry.js'
import { parseCheckoutSession, requireStripeEnvironment, SESSION_ID, stripeRequest } from '../payments/stripe.js'
import { paymentPageText, supportedLocale } from './messages.js'

export function getWebhookSecret (env) {
  if (env.COMMERCE_PROVIDER === 'fake') {
    if (!isSyntheticTestFixture(env)) throw new CommerceError('payment_provider_invalid', 503)
    if (typeof env.FAKE_WEBHOOK_SECRET !== 'string' || env.FAKE_WEBHOOK_SECRET.length < 8) throw new CommerceError('webhook_configuration_missing', 503)
    return env.FAKE_WEBHOOK_SECRET
  }
  requireStripeEnvironment(env)
  return env.STRIPE_WEBHOOK_SECRET
}

export function createPaymentProvider (env) {
  const provider = env.COMMERCE_PROVIDER || 'stripe'
  if (provider === 'fake') {
    if (!isSyntheticTestFixture(env)) throw new CommerceError('payment_provider_invalid', 503)
    return createFakeProvider(env)
  }
  if (provider !== 'stripe') throw new CommerceError('payment_provider_invalid', 503)
  requireStripeEnvironment(env)
  return {
    name: 'stripe',
    async createCheckoutSession ({ snapshot, providerIdempotencyKey, catalog, customerEmail = null }) {
      const totals = snapshot.totals
      if (!totals || totals.totalMinor !== snapshot.totalMinor || totals.currency !== snapshot.currency || !/^[A-Z]{2}$/.test(totals.destination?.country || '')) throw new CommerceError('order_totals_unavailable', 503)
      const form = new URLSearchParams()
      // Orders without a purchase language (older storefronts) keep Stripe's browser
      // detection and the Spanish line labels of 14.3.
      const locale = supportedLocale(snapshot.locale)
      const labels = paymentPageText(locale || 'es')
      form.set('mode', 'payment')
      if (locale) form.set('locale', locale)
      form.set('client_reference_id', snapshot.orderId)
      form.set('metadata[commerce_order_id]', snapshot.orderId)
      form.set('metadata[purpose]', 'order')
      form.set('payment_intent_data[metadata][commerce_order_id]', snapshot.orderId)
      form.set('payment_intent_data[metadata][purpose]', 'order')
      form.set('success_url', `${catalog.origin}/?commerce=success&order_id=${encodeURIComponent(snapshot.orderId)}`)
      // order_id lets the storefront confirm (with the buyer's status cookie) that nothing was charged.
      form.set('cancel_url', `${catalog.origin}/?commerce=cancel&order_id=${encodeURIComponent(snapshot.orderId)}`)
      // Only the quoted country can be entered; postal zones are re-checked by the webhook.
      if (catalog.checkout?.shippingPolicy !== 'not_applicable') form.set('shipping_address_collection[allowed_countries][0]', totals.destination.country)
      // Let Stripe's 24-hour default start at real session creation; retries keep identical parameters.
      // With abandoned_recovery.expires_after_minutes the snapshot fixes a shorter expiry.
      if (Number.isSafeInteger(snapshot.sessionExpiresAt)) form.set('expires_at', String(snapshot.sessionExpiresAt))
      // Recovery (14.37): the buyer consented in the cart. Stripe adds a recovery link
      // to the expired session; the email (prefilled on Stripe's page) is ours, because
      // consent_collection[promotions] only exists for US accounts. No promotion codes:
      // the recovered session must charge exactly the stored total.
      if (snapshot.recovery) form.set('after_expiration[recovery][enabled]', 'true')
      if (snapshot.recovery && customerEmail) form.set('customer_email', customerEmail)
      // A proforma (14.11) is charged as one line for its exact total: discounts and
      // free lines cannot be expressed as Checkout line items.
      if (snapshot.quote) {
        form.set('line_items[0][price_data][currency]', snapshot.currency)
        form.set('line_items[0][price_data][unit_amount]', String(snapshot.totalMinor))
        form.set('line_items[0][price_data][product_data][name]', `${labels.quote} ${snapshot.quote.reference}`)
        form.set('line_items[0][quantity]', '1')
      } else snapshot.items.forEach((item, index) => {
        const prefix = `line_items[${index}]`
        form.set(`${prefix}[price_data][currency]`, snapshot.currency)
        form.set(`${prefix}[price_data][unit_amount]`, String(item.unitAmountMinor))
        form.set(`${prefix}[price_data][product_data][name]`, item.name)
        form.set(`${prefix}[price_data][product_data][metadata][sku]`, item.sku)
        form.set(`${prefix}[quantity]`, String(item.quantity))
      })
      // Line prices + shipping base + tax added on exclusive prices = totals.totalMinor.
      if (!snapshot.quote && totals.addedTaxMinor > 0) {
        const prefix = `line_items[${snapshot.items.length}]`
        form.set(`${prefix}[price_data][currency]`, snapshot.currency)
        form.set(`${prefix}[price_data][unit_amount]`, String(totals.addedTaxMinor))
        form.set(`${prefix}[price_data][product_data][name]`, labels.tax)
        form.set(`${prefix}[quantity]`, '1')
      }
      // Company buyers give their tax ID and name on Stripe's page (no Customer is
      // created); delivery extras are optional custom fields labelled in the
      // purchase language. Keys must match webhook.js.
      if (catalog.taxIdCollection) form.set('tax_id_collection[enabled]', 'true')
      // Stripe makes the phone mandatory when collection is on; the message explains why.
      if (catalog.phoneRequired) {
        form.set('phone_number_collection[enabled]', 'true')
        if (form.has('shipping_address_collection[allowed_countries][0]')) form.set('custom_text[shipping_address][message]', labels.phoneNote)
      }
      ;(catalog.checkoutFields || []).forEach((field, index) => {
        const prefix = `custom_fields[${index}]`
        const recipientPhone = field === 'recipient_phone'
        form.set(`${prefix}[key]`, recipientPhone ? 'recipientphone' : 'deliverynotes')
        form.set(`${prefix}[label][type]`, 'custom')
        form.set(`${prefix}[label][custom]`, recipientPhone ? labels.recipientPhone : labels.deliveryNotes)
        form.set(`${prefix}[type]`, 'text')
        form.set(`${prefix}[optional]`, 'true')
        form.set(`${prefix}[text][maximum_length]`, recipientPhone ? '40' : '255')
      })
      if (!snapshot.quote && totals.shippingBaseMinor > 0) {
        form.set('shipping_options[0][shipping_rate_data][type]', 'fixed_amount')
        form.set('shipping_options[0][shipping_rate_data][display_name]', labels.shipping)
        form.set('shipping_options[0][shipping_rate_data][fixed_amount][amount]', String(totals.shippingBaseMinor))
        form.set('shipping_options[0][shipping_rate_data][fixed_amount][currency]', snapshot.currency)
      }
      const payload = await stripeRequest(env, '/checkout/sessions', {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'idempotency-key': `commerce_${providerIdempotencyKey}`
        },
        body: form
      })
      const session = parseCheckoutSession(payload, true)
      if (!['open', 'expired'].includes(session.sessionStatus)) throw new CommerceError('payment_provider_invalid_response', 502)
      if (session.amountTotal !== snapshot.totalMinor || session.currency !== snapshot.currency || session.livemode !== (env.COMMERCE_ENV === 'live') || session.clientReferenceId !== snapshot.orderId || session.commerceOrderId !== snapshot.orderId) throw new CommerceError('payment_provider_invalid_response', 502)
      return session
    },
    async retrieveCheckoutSession (sessionId) {
      if (!SESSION_ID.test(sessionId || '')) throw new CommerceError('invalid_session_id')
      const payload = await stripeRequest(env, `/checkout/sessions/${encodeURIComponent(sessionId)}`)
      const session = parseCheckoutSession(payload)
      if (session.id !== sessionId) throw new CommerceError('payment_provider_invalid_response', 502)
      return { ...session, deliveryDetails: deliveryDetails(payload) }
    },
    // Stripe refuses when the session is no longer open (paid, completed or expired).
    async expireCheckoutSession (sessionId) {
      if (!SESSION_ID.test(sessionId || '')) throw new CommerceError('invalid_session_id')
      const session = parseCheckoutSession(await stripeRequest(env, `/checkout/sessions/${encodeURIComponent(sessionId)}/expire`, { method: 'POST' }))
      if (session.id !== sessionId || session.sessionStatus !== 'expired') throw new CommerceError('payment_provider_invalid_response', 502)
      return session
    },
    async retrievePaymentIntentStatus (paymentIntentId) {
      const payload = await stripeRequest(env, `/payment_intents/${encodeURIComponent(paymentIntentId)}`)
      if (payload?.id !== paymentIntentId || typeof payload.status !== 'string') throw new CommerceError('payment_provider_invalid_response', 502)
      return payload.status
    },
    // Needs `Charges and Refunds: Write` (dashboard name) on a restricted key. The order changes only when the
    // signed charge.refunded webhook arrives.
    async createRefund ({ paymentIntentId, amount, orderId, reason, idempotencyKey }) {
      const form = new URLSearchParams()
      form.set('payment_intent', paymentIntentId)
      form.set('amount', String(amount))
      form.set('reason', 'requested_by_customer')
      form.set('metadata[commerce_order_id]', orderId)
      form.set('metadata[purpose]', 'order_refund')
      form.set('metadata[note]', reason)
      let payload
      try {
        payload = await stripeRequest(env, '/refunds', {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded', 'idempotency-key': idempotencyKey },
          body: form
        })
      } catch (error) {
        if ([401, 403].includes(error.providerStatus)) throw new CommerceError('refund_permission_missing', 502)
        if (error.code === 'checkout_in_progress') throw new CommerceError('refund_in_progress', 409)
        if (error.providerCode === 'charge_already_refunded') throw new CommerceError('refund_already_done', 409)
        if (error.providerCode === 'balance_insufficient') throw new CommerceError('refund_balance_insufficient', 409)
        if (error.providerStatus === 400) throw new CommerceError('refund_rejected', 409)
        throw error
      }
      return parseRefund(payload, { paymentIntentId, amount })
    }
  }
}

function parseRefund (payload, { paymentIntentId, amount }) {
  const intent = typeof payload?.payment_intent === 'string' ? payload.payment_intent : payload?.payment_intent?.id
  if (!/^re_[A-Za-z0-9]+$/.test(payload?.id || '') || intent !== paymentIntentId || payload.amount !== amount || !['pending', 'requires_action', 'succeeded', 'failed', 'canceled'].includes(payload.status)) throw new CommerceError('payment_provider_invalid_response', 502)
  return { id: payload.id, status: payload.status, amount: payload.amount }
}

const fakeSessions = new Map()
const failedFakeCreateKeys = new Set()
const failedFakeTimeoutKeys = new Set()

const fakeRefunds = new Map()

function createFakeProvider (env) {
  return {
    name: 'fake-test-only',
    async createRefund ({ paymentIntentId, amount, idempotencyKey }) {
      let refund = fakeRefunds.get(idempotencyKey)
      if (!refund) {
        refund = { id: `re_test_${(await sha256Hex(idempotencyKey)).slice(0, 24)}`, status: 'succeeded', amount, paymentIntentId }
        fakeRefunds.set(idempotencyKey, refund)
      }
      return { id: refund.id, status: refund.status, amount: refund.amount }
    },
    async createCheckoutSession ({ snapshot, providerIdempotencyKey, catalog, customerEmail = null, testFailOnce, testTimeoutAfterCreateOnce, testReturnExpired }) {
      if (testFailOnce && !failedFakeCreateKeys.has(providerIdempotencyKey)) {
        failedFakeCreateKeys.add(providerIdempotencyKey)
        throw new CommerceError('payment_provider_unavailable', 502)
      }
      const digest = await sha256Hex(providerIdempotencyKey)
      let session = fakeSessions.get(providerIdempotencyKey)
      if (!session) {
        const createdAt = Math.floor(Date.now() / 1000)
        session = {
          id: `cs_test_${digest.slice(0, 24)}`,
          url: `${catalog.origin}/__test/checkout/${digest.slice(0, 24)}`,
          paymentStatus: 'unpaid',
          sessionStatus: 'open',
          createdAt,
          expiresAt: Number.isSafeInteger(snapshot.sessionExpiresAt) ? snapshot.sessionExpiresAt : createdAt + STRIPE_SESSION_MAX_TTL_SECONDS,
          paymentIntentId: null,
          clientReferenceId: snapshot.orderId,
          commerceOrderId: snapshot.orderId,
          amountTotal: snapshot.totalMinor,
          currency: snapshot.currency,
          livemode: false,
          // What the Stripe adapter would send, for tests (not part of the parsed shape).
          customerEmail: snapshot.recovery ? customerEmail : null,
          recoveryEnabled: Boolean(snapshot.recovery)
        }
        fakeSessions.set(providerIdempotencyKey, session)
      }
      if (testTimeoutAfterCreateOnce && !failedFakeTimeoutKeys.has(providerIdempotencyKey)) {
        failedFakeTimeoutKeys.add(providerIdempotencyKey)
        throw new CommerceError('payment_provider_unavailable', 502)
      }
      if (testReturnExpired) return { ...session, url: null, sessionStatus: 'expired', expiresAt: Math.floor(Date.now() / 1000) - 1 }
      if (session.expiresAt <= Math.floor(Date.now() / 1000)) return { ...session, url: null, sessionStatus: 'expired' }
      return session
    },
    async retrieveCheckoutSession (sessionId) {
      if (!SESSION_ID.test(sessionId || '')) throw new CommerceError('invalid_session_id')
      const session = Array.from(fakeSessions.values()).find(candidate => candidate.id === sessionId)
      if (session) {
        if (session.expiresAt <= Math.floor(Date.now() / 1000)) return { ...session, url: null, sessionStatus: 'expired' }
        return session
      }
      return {
        id: sessionId,
        url: `${catalogOrigin(env)}/__test/checkout/${sessionId.slice('cs_test_'.length)}`,
        paymentStatus: 'unpaid',
        sessionStatus: 'open',
        createdAt: null,
        expiresAt: null,
        paymentIntentId: null,
        clientReferenceId: null,
        commerceOrderId: null,
        amountTotal: null,
        currency: null,
        livemode: false
      }
    },
    async expireCheckoutSession (sessionId) {
      const session = Array.from(fakeSessions.values()).find(candidate => candidate.id === sessionId)
      if (session?.sessionStatus !== 'open') throw new CommerceError('payment_provider_rejected', 502)
      Object.assign(session, { sessionStatus: 'expired', url: null })
      return session
    },
    async retrievePaymentIntentStatus () {
      return 'processing'
    }
  }
}

// Test-only view of the sessions the fake provider created (no secrets, no network).
export function fakeSessionFor (orderId) {
  return Array.from(fakeSessions.values()).find(session => session.clientReferenceId === orderId) || null
}

function catalogOrigin (env) {
  return env.COMMERCE_TEST_ORIGIN || 'http://127.0.0.1:8788'
}
