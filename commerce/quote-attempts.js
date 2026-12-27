// Card attempts of a proforma (14.52.1). A proforma has one attempt that can be paid
// at most: `quotes.order_id`. Whoever replaces it, edits the proforma or closes it by
// another route calls closeAttempt() first and then writes with `order_id IS <the one
// it closed>`, so an attempt opened in between makes that write fail.
import { CommerceError } from './http.js'
import { applyPaymentState } from './orders.js'
import { createPaymentProvider } from './provider.js'

const CHARGED = new Set(['paid', 'partially_refunded', 'refunded'])
// A completed Checkout Session whose bank payment ended without charging.
const DEAD_INTENTS = new Set(['requires_payment_method', 'canceled'])

// Returns only when the attempt can no longer be paid. Otherwise:
// - quote_payment_received: Stripe already charged it (the order is updated here);
// - quote_payment_processing: a bank payment is on its way;
// - quote_payment_unknown: Stripe did not confirm it.
export async function closeAttempt (db, env, orderId, now) {
  if (!orderId) return
  for (let round = 0; round < 2; round++) {
    const order = await db.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first()
    if (!order) return
    if (CHARGED.has(order.payment_status)) throw new CommerceError('quote_payment_received', 409)
    if (order.session_closed_at) return
    if (order.session_id) return closeSession(db, env, order, now)
    if (order.payment_status === 'expired') return
    if (await discardAttempt(db, order.id, now)) return
  }
  throw new CommerceError('quote_payment_unknown', 503)
}

// Without a stored session nobody has received a payment URL: payQuote hands it out only
// after storing it and checking that the order has not been closed here.
export async function discardAttempt (db, orderId, now) {
  const result = await db.prepare(`
    UPDATE orders SET payment_status = 'expired', updated_at = ?
    WHERE id = ? AND session_id IS NULL AND payment_status IN ('pending', 'failed')
  `).bind(now, orderId).run()
  return Boolean(result.meta?.changes)
}

// Stripe answers that it does not know the session, or the shop no longer has a key: it
// changed account. Stripe retries its webhooks for three days, so a session that ended a
// week ago without any trace of a payment was not paid. No answer is not enough.
const ACCOUNT_GONE = new Set(['payment_configuration_missing', 'payment_configuration_invalid', 'payment_provider_invalid'])
const FORGOTTEN_AFTER_SECONDS = 7 * 86400
function isForgotten (order, error, now) {
  return (ACCOUNT_GONE.has(error.code) || [401, 403, 404].includes(error.providerStatus)) &&
    order.payment_status === 'expired' && !order.payment_intent_id && order.expires_at < now - FORGOTTEN_AFTER_SECONDS
}

// The local state is not enough: a declined card leaves the session open ('failed'),
// and a late webhook leaves a paid one as 'pending' or 'expired'.
async function closeSession (db, env, order, now) {
  // Attempts from before the shop went live cannot charge anything.
  if (env.COMMERCE_ENV === 'live' && order.session_id.startsWith('cs_test_')) return
  let provider
  let session
  try {
    provider = createPaymentProvider(env)
    session = await provider.retrieveCheckoutSession(order.session_id)
    if (session.sessionStatus === 'open') {
      try {
        session = await provider.expireCheckoutSession(order.session_id)
      } catch {
        // Paid or expired meanwhile, or no answer: only its current state tells.
        session = await provider.retrieveCheckoutSession(order.session_id)
      }
    }
  } catch (error) {
    if (isForgotten(order, error, now)) return
    throw new CommerceError('quote_payment_unknown', 503)
  }
  if (session.sessionStatus === 'open' || session.clientReferenceId !== order.id || session.amountTotal !== order.amount_total_minor || session.currency !== order.currency || session.livemode !== (env.COMMERCE_ENV === 'live')) throw new CommerceError('quote_payment_unknown', 503)
  if (session.paymentStatus !== 'unpaid') {
    await applyPaymentState(db, order, { state: 'paid', sessionId: session.id, paymentIntentId: session.paymentIntentId, deliveryDetails: session.deliveryDetails }, now)
    throw new CommerceError('quote_payment_received', 409)
  }
  if (session.sessionStatus === 'complete') {
    const intent = session.paymentIntentId ? await provider.retrievePaymentIntentStatus(session.paymentIntentId).catch(() => null) : null
    if (!DEAD_INTENTS.has(intent)) throw new CommerceError('quote_payment_processing', 409)
  }
  await applyPaymentState(db, order, { state: 'expired', sessionId: session.id }, now)
}
