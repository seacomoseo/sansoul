// The claim marker is visible only inside the atomic D1 batch before finalization.
import { CommerceError } from './http.js'
import { rotateCandidates } from './maintenance.js'
import { postalCodeSql } from './totals.js'

export const WEBHOOK_CLAIMED_AT = -1
const SESSION_ID = /^cs_(?:(?:test|live)_)?[A-Za-z0-9]+$/

function inventoryExceptionOutbox (db, now, orderId = null, eventGuard = '', eventArgs = []) {
  return db.prepare(`
    INSERT OR IGNORE INTO outbox (event_key, order_id, event_type, payload_json, status, attempts, next_attempt_at, created_at, updated_at)
    SELECT orders.id || ':payment.inventory_exception', orders.id, 'payment.inventory_exception',
      json_object(
        'eventKey', orders.id || ':payment.inventory_exception',
        'orderId', orders.id,
        'eventType', 'payment.inventory_exception'
      ), 'pending', 0, ?, ?, ?
    FROM orders
    WHERE payment_status IN ('paid', 'partially_refunded') AND fulfillment_status = 'inventory_exception'
      -- An out-of-zone hold already emitted the specific payment.destination_review event.
      AND NOT EXISTS (SELECT 1 FROM outbox AS review WHERE review.order_id = orders.id AND review.event_type = 'payment.destination_review')
      ${orderId ? 'AND orders.id = ?' : ''}${eventGuard}
  `).bind(now, now, now, ...(orderId ? [orderId] : []), ...eventArgs)
}

// Orders with server-quoted totals become fulfillable only with an eligible stored
// address: same country as quoted, valid postal format, not in an excluded zone.
// Evaluated in SQL inside the payment batch (after the address upsert), so webhook
// order cannot bypass it:
// - no address yet: payment is recorded but fulfillment stays awaiting_payment
//   (payment.awaiting_address); a later checkout.session.completed promotes it;
// - address outside the zone: inventory_exception (payment.destination_review).
function destinationGateStatements (db, order, snapshot, now, eventGuard, eventArgs) {
  const destination = snapshot?.totals?.destination
  if (!destination || !/^[A-Z]{2}$/.test(destination.country || '') || !Array.isArray(destination.excludedPostalPrefixes)) return []
  const valid = prefix => typeof prefix === 'string' && /^[0-9]{1,5}$/.test(prefix)
  const prefixes = destination.excludedPostalPrefixes.filter(valid)
  // A postal zone (14.35) also requires one of its prefixes; a malformed list matches nothing.
  const included = Array.isArray(destination.includedPostalPrefixes) ? destination.includedPostalPrefixes.filter(valid) : null
  // Each list is one JSON parameter: D1 admits 100 per query.
  const startsWithAny = 'EXISTS (SELECT 1 FROM json_each(?) AS prefix WHERE substr(details.postal_code, 1, length(prefix.value)) = prefix.value)'
  const hasAddress = 'EXISTS (SELECT 1 FROM order_delivery_details AS details WHERE details.order_id = orders.id AND details.country_code IS NOT NULL)'
  const eligible = `EXISTS (
    SELECT 1 FROM order_delivery_details AS details
    WHERE details.order_id = orders.id AND details.country_code = ? AND details.postal_code IS NOT NULL
      AND ${destination.anyPostalCode === true ? '1' : postalCodeSql(destination.country, 'details.postal_code')}
      AND NOT ${startsWithAny}
      ${included === null ? '' : `AND ${startsWithAny}`}
  )`
  const eligibleArgs = [destination.country, JSON.stringify(prefixes), ...(included === null ? [] : [JSON.stringify(included)])]
  const outOfZone = `${hasAddress} AND NOT ${eligible}`
  const event = type => {
    const eventKey = `${order.id}:${type}`
    return [eventKey, JSON.stringify({ eventKey, orderId: order.id, eventType: type })]
  }
  return [
    db.prepare(`
      UPDATE orders SET fulfillment_status = 'inventory_exception', updated_at = ?
      WHERE id = ? AND payment_status = 'paid' AND fulfillment_status IN ('awaiting_payment', 'ready')
        AND ${outOfZone}${eventGuard}
    `).bind(now, order.id, ...eligibleArgs, ...eventArgs),
    db.prepare(`
      UPDATE orders SET fulfillment_status = 'awaiting_payment', updated_at = ?
      WHERE id = ? AND payment_status = 'paid' AND fulfillment_status = 'ready'
        AND NOT ${hasAddress}${eventGuard}
    `).bind(now, order.id, ...eventArgs),
    db.prepare(`
      INSERT OR IGNORE INTO outbox (event_key, order_id, event_type, payload_json, status, attempts, next_attempt_at, created_at, updated_at)
      SELECT ?, id, 'payment.destination_review', ?, 'pending', 0, ?, ?, ?
      FROM orders WHERE id = ? AND payment_status IN ('paid', 'partially_refunded') AND fulfillment_status = 'inventory_exception'
        AND ${outOfZone}${eventGuard}
    `).bind(...event('payment.destination_review'), now, now, now, order.id, ...eligibleArgs, ...eventArgs),
    db.prepare(`
      INSERT OR IGNORE INTO outbox (event_key, order_id, event_type, payload_json, status, attempts, next_attempt_at, created_at, updated_at)
      SELECT ?, id, 'payment.awaiting_address', ?, 'pending', 0, ?, ?, ?
      FROM orders WHERE id = ? AND payment_status = 'paid' AND fulfillment_status = 'awaiting_payment'
        AND NOT ${hasAddress}${eventGuard}
    `).bind(...event('payment.awaiting_address'), now, now, now, order.id, ...eventArgs)
  ]
}

export function paymentStatements (db, order, target, now, eventId = null) {
  const refundAmount = target.state === 'refund' ? target.refundAmount : null
  const paymentIntentId = typeof target.paymentIntentId === 'string' && /^pi_[A-Za-z0-9]+$/.test(target.paymentIntentId) ? target.paymentIntentId : null
  const sessionId = typeof target.sessionId === 'string' && /^cs_(?:(?:test|live)_)?[A-Za-z0-9]+$/.test(target.sessionId) ? target.sessionId : null
  const snapshot = JSON.parse(order.snapshot_json)
  const stockMode = snapshot.stockMode
  const eventGuard = eventId
    ? ` AND EXISTS (SELECT 1 FROM webhook_events WHERE event_id = ? AND status = 'processed' AND processed_at = ${WEBHOOK_CLAIMED_AT})`
    : ''
  const eventArgs = eventId ? [eventId] : []
  const statements = [db.prepare(`
    UPDATE orders SET
      session_id = COALESCE(session_id, ?),
      payment_intent_id = COALESCE(payment_intent_id, ?),
      refund_amount_minor = CASE WHEN ? IS NULL THEN refund_amount_minor ELSE MAX(refund_amount_minor, ?) END,
      payment_status = CASE
        WHEN ? = 'refund' THEN CASE WHEN MAX(refund_amount_minor, ?) >= amount_total_minor THEN 'refunded' ELSE 'partially_refunded' END
        WHEN ? = 'paid' THEN CASE WHEN payment_status IN ('refunded', 'partially_refunded') THEN payment_status ELSE 'paid' END
        WHEN ? = 'failed' THEN CASE WHEN payment_status = 'pending' THEN 'failed' ELSE payment_status END
        WHEN ? = 'expired' THEN CASE WHEN payment_status = 'pending' THEN 'expired' ELSE payment_status END
        ELSE payment_status
      END,
      fulfillment_status = CASE
        WHEN ? = 'refund' AND MAX(refund_amount_minor, ?) >= amount_total_minor AND fulfillment_status IN ('awaiting_payment', 'ready', 'manufacturing', 'inventory_exception') THEN 'cancelled'
        WHEN payment_status = 'partially_refunded' AND fulfillment_status IN ('awaiting_payment', 'ready') THEN 'inventory_exception'
        WHEN ? = 'refund' AND MAX(refund_amount_minor, ?) < amount_total_minor AND fulfillment_status IN ('awaiting_payment', 'ready') THEN 'inventory_exception'
        WHEN ? = 'paid' AND payment_status NOT IN ('refunded', 'partially_refunded') AND fulfillment_status = 'awaiting_payment' THEN
          CASE WHEN ? = 0 OR (
            SELECT COUNT(*) FROM stock_reservations
            WHERE order_id = orders.id AND status = 'held'
          ) = json_array_length(json_extract(orders.snapshot_json, '$.items')) THEN 'ready' ELSE 'inventory_exception' END
        ELSE fulfillment_status
      END,
      updated_at = ?
    WHERE id = ?${eventGuard}
  `).bind(sessionId, paymentIntentId, refundAmount, refundAmount, target.state, refundAmount, target.state, target.state, target.state, target.state, refundAmount, target.state, refundAmount, target.state, stockMode === 'finite' ? 1 : 0, now, order.id, ...eventArgs)]

  // Every 'expired' target comes from Stripe; the local expiry does not pass through here.
  if (target.state === 'expired' || target.sessionClosed) {
    statements.push(db.prepare(`
      UPDATE orders SET session_closed_at = COALESCE(session_closed_at, ?) WHERE id = ?${eventGuard}
    `).bind(now, order.id, ...eventArgs))
  }

  if (target.deliveryDetails) {
    const details = target.deliveryDetails
    // Before the payment transition, so the destination gate sees this address.
    statements.unshift(db.prepare(`
      INSERT INTO order_delivery_details (
        order_id, source, buyer_name, buyer_email, buyer_phone, recipient_name,
        address_line1, address_line2, locality, administrative_area, postal_code, country_code,
        buyer_business_name, buyer_tax_id, buyer_tax_id_type, recipient_phone, delivery_notes, updated_at
      )
      SELECT ?, 'stripe_checkout', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      FROM orders WHERE id = ?${eventGuard}
      ON CONFLICT(order_id) DO UPDATE SET
        buyer_name = COALESCE(excluded.buyer_name, order_delivery_details.buyer_name),
        buyer_email = COALESCE(excluded.buyer_email, order_delivery_details.buyer_email),
        buyer_phone = COALESCE(excluded.buyer_phone, order_delivery_details.buyer_phone),
        recipient_name = COALESCE(excluded.recipient_name, order_delivery_details.recipient_name),
        address_line1 = COALESCE(excluded.address_line1, order_delivery_details.address_line1),
        address_line2 = COALESCE(excluded.address_line2, order_delivery_details.address_line2),
        locality = COALESCE(excluded.locality, order_delivery_details.locality),
        administrative_area = COALESCE(excluded.administrative_area, order_delivery_details.administrative_area),
        postal_code = COALESCE(excluded.postal_code, order_delivery_details.postal_code),
        country_code = COALESCE(excluded.country_code, order_delivery_details.country_code),
        buyer_business_name = COALESCE(excluded.buyer_business_name, order_delivery_details.buyer_business_name),
        buyer_tax_id = COALESCE(excluded.buyer_tax_id, order_delivery_details.buyer_tax_id),
        buyer_tax_id_type = COALESCE(excluded.buyer_tax_id_type, order_delivery_details.buyer_tax_id_type),
        recipient_phone = COALESCE(excluded.recipient_phone, order_delivery_details.recipient_phone),
        delivery_notes = COALESCE(excluded.delivery_notes, order_delivery_details.delivery_notes),
        updated_at = excluded.updated_at
    `).bind(order.id, details.buyerName, details.buyerEmail, details.buyerPhone, details.recipientName, details.line1, details.line2, details.city, details.state, details.postalCode, details.countryCode,
      details.businessName ?? null, details.taxId ?? null, details.taxIdType ?? null, details.recipientPhone ?? null, details.deliveryNotes ?? null, now, order.id, ...eventArgs))
  }

  statements.push(...destinationGateStatements(db, order, snapshot, now, eventGuard, eventArgs))

  if (sessionId) {
    statements.push(db.prepare(`
      UPDATE order_status_capabilities SET session_id = COALESCE(session_id, ?), updated_at = ?
      WHERE order_id = ? AND (session_id IS NULL OR session_id = ?)${eventGuard}
    `).bind(sessionId, now, order.id, sessionId, ...eventArgs))
  }

  if (target.state === 'paid') {
    const eventKey = `${order.id}:payment.paid`
    statements.push(db.prepare(`
      UPDATE stock_reservations SET status = 'committed', updated_at = ?
      WHERE order_id = ? AND status = 'held'
        AND EXISTS (SELECT 1 FROM orders WHERE id = ? AND payment_status = 'paid' AND fulfillment_status = 'ready')
        ${eventGuard}
    `).bind(now, order.id, order.id, ...eventArgs))
    statements.push(db.prepare(`
      INSERT OR IGNORE INTO outbox (event_key, order_id, event_type, payload_json, status, attempts, next_attempt_at, created_at, updated_at)
      SELECT ?, id, 'payment.paid', ?, 'pending', 0, ?, ?, ?
      FROM orders WHERE id = ? AND payment_status = 'paid' AND fulfillment_status = 'ready'${eventGuard}
    `).bind(eventKey, JSON.stringify({ eventKey, orderId: order.id, eventType: 'payment.paid' }), now, now, now, order.id, ...eventArgs))
    // Proforma (14.11): the first paid attempt closes it, whichever attempt it was, also
    // when its refund arrived before.
    if (snapshot.quote?.id) {
      statements.push(db.prepare(`
        UPDATE quotes SET status = 'paid', order_id = ?, payment_method = ?, paid_at = ?, updated_at = ?
        WHERE id = ? AND status IN ('draft', 'sent')
          AND EXISTS (SELECT 1 FROM orders WHERE id = ? AND payment_status IN ('paid', 'partially_refunded', 'refunded'))${eventGuard}
      `).bind(order.id, snapshot.paymentMethod === 'transfer' ? 'transfer' : 'card', now, now, snapshot.quote.id, order.id, ...eventArgs))
    }
    // Audience (opt-in per project): the consent chosen in the cart joins the email
    // Stripe returned. Only orders whose snapshot carries `audience` reach this table.
    if (snapshot.audience) {
      statements.push(db.prepare(`
        INSERT INTO contacts (email, name, locale, source, consent_promotions, consent_at, consent_version, consent_ref, created_at, updated_at)
        SELECT lower(trim(d.buyer_email)), d.buyer_name, json_extract(o.snapshot_json, '$.locale'), 'order',
          CASE WHEN json_extract(o.snapshot_json, '$.audience.consent') = 1 THEN 1 ELSE 0 END,
          CASE WHEN json_extract(o.snapshot_json, '$.audience.consent') = 1 THEN ? END,
          json_extract(o.snapshot_json, '$.audience.version'),
          CASE WHEN json_extract(o.snapshot_json, '$.audience.consent') = 1 THEN o.id END,
          ?, ?
        FROM orders o JOIN order_delivery_details d ON d.order_id = o.id
        WHERE o.id = ? AND o.payment_status = 'paid' AND d.buyer_email IS NOT NULL AND trim(d.buyer_email) <> ''${eventGuard}
        ON CONFLICT(email) DO UPDATE SET
          name = COALESCE(excluded.name, contacts.name),
          locale = COALESCE(excluded.locale, contacts.locale),
          consent_at = CASE WHEN excluded.consent_promotions = 1 THEN excluded.consent_at ELSE contacts.consent_at END,
          consent_version = CASE WHEN excluded.consent_promotions = 1 THEN excluded.consent_version ELSE contacts.consent_version END,
          consent_ref = CASE WHEN excluded.consent_promotions = 1 THEN excluded.consent_ref ELSE contacts.consent_ref END,
          unsubscribed_at = CASE WHEN excluded.consent_promotions = 1 THEN NULL ELSE contacts.unsubscribed_at END,
          consent_promotions = CASE WHEN excluded.consent_promotions = 1 THEN 1 ELSE contacts.consent_promotions END,
          updated_at = excluded.updated_at
      `).bind(now, now, now, order.id, ...eventArgs))
      // Mirror a consent to the mailing provider (no-op at delivery without Brevo config).
      if (snapshot.audience.consent) {
        const syncKey = `${order.id}:audience.sync`
        statements.push(db.prepare(`
          INSERT OR IGNORE INTO outbox (event_key, order_id, event_type, payload_json, status, attempts, next_attempt_at, created_at, updated_at)
          SELECT ?, id, 'audience.sync', ?, 'pending', 0, ?, ?, ?
          FROM orders WHERE id = ? AND payment_status = 'paid'${eventGuard}
        `).bind(syncKey, JSON.stringify({ eventKey: syncKey, orderId: order.id, eventType: 'audience.sync' }), now, now, now, order.id, ...eventArgs))
      }
    }
  } else if (target.state === 'failed' || target.state === 'expired') {
    statements.push(db.prepare(`
      UPDATE stock_reservations SET status = ?, updated_at = ?
      WHERE order_id = ? AND status = 'held'
        AND EXISTS (SELECT 1 FROM orders WHERE id = ? AND payment_status = ?)
        ${eventGuard}
    `).bind(target.state === 'expired' ? 'expired' : 'released', now, order.id, order.id, target.state, ...eventArgs))
    // Recovery (14.37): only a buyer who ticked the box has a row. The first expiry
    // stores Stripe's link and queues one reminder (unique key), after the delay.
    if (target.state === 'expired' && snapshot.recovery && target.recovery?.url) {
      const eventKey = `${order.id}:buyer.recovery`
      statements.push(db.prepare(`
        UPDATE checkout_recoveries SET status = 'queued', recovery_url = ?, recovery_expires_at = ?, updated_at = ?
        WHERE order_id = ? AND status = 'waiting' AND email IS NOT NULL
          AND EXISTS (SELECT 1 FROM orders WHERE id = ? AND payment_status = 'expired')${eventGuard}
      `).bind(target.recovery.url, Number.isSafeInteger(target.recovery.expiresAt) ? target.recovery.expiresAt : null, now, order.id, order.id, ...eventArgs))
      statements.push(db.prepare(`
        INSERT OR IGNORE INTO outbox (event_key, order_id, event_type, payload_json, status, attempts, next_attempt_at, created_at, updated_at)
        SELECT ?, order_id, 'buyer.recovery', ?, 'pending', 0, ? + delay_seconds, ?, ?
        FROM checkout_recoveries WHERE order_id = ? AND status = 'queued'${eventGuard}
      `).bind(eventKey, JSON.stringify({ eventKey, orderId: order.id, eventType: 'buyer.recovery' }), now, now, now, order.id, ...eventArgs))
    }
  } else if (target.state === 'refund') {
    const eventKey = `${order.id}:payment.refund:${refundAmount}`
    statements.push(db.prepare(`
      INSERT OR IGNORE INTO outbox (event_key, order_id, event_type, payload_json, status, attempts, next_attempt_at, created_at, updated_at)
      SELECT ?, id,
        CASE WHEN refund_amount_minor >= amount_total_minor THEN 'payment.refunded' ELSE 'payment.partially_refunded' END,
        json_object(
          'eventKey', ?,
          'orderId', id,
          'eventType', CASE WHEN refund_amount_minor >= amount_total_minor THEN 'payment.refunded' ELSE 'payment.partially_refunded' END,
          'refundAmountMinor', refund_amount_minor
        ), 'pending', 0, ?, ?, ?
      FROM orders WHERE id = ? AND refund_amount_minor = ?${eventGuard}
    `).bind(eventKey, eventKey, now, now, now, order.id, refundAmount, ...eventArgs))
    // A full refund cancels any order not shipped yet (manufacturing included) and
    // gives its units back; a shipped order keeps its phase and its committed units.
    statements.push(db.prepare(`
      UPDATE stock_reservations SET status = 'released', updated_at = ?
      WHERE order_id = ? AND status IN ('held', 'committed')
        AND EXISTS (
          SELECT 1 FROM orders
          WHERE id = ? AND payment_status = 'refunded' AND refund_amount_minor >= amount_total_minor
            AND fulfillment_status = 'cancelled'
        )
        ${eventGuard}
    `).bind(now, order.id, order.id, ...eventArgs))
  }
  statements.push(inventoryExceptionOutbox(db, now, order.id, eventGuard, eventArgs))
  return statements
}

export async function applyPaymentState (db, order, target, now = Math.floor(Date.now() / 1000)) {
  await db.batch(paymentStatements(db, order, target, now))
}

export async function persistCheckoutSession (db, key, snapshot, session, env, now) {
  const expired = session.sessionStatus === 'expired' || session.expiresAt <= now
  if (!SESSION_ID.test(session.id || '') || !Number.isSafeInteger(session.expiresAt) || (!expired && (session.sessionStatus !== 'open' || typeof session.url !== 'string' || !session.url)) || session.amountTotal !== snapshot.totalMinor || session.currency !== snapshot.currency || session.livemode !== (env.COMMERCE_ENV === 'live') || session.clientReferenceId !== snapshot.orderId || session.commerceOrderId !== snapshot.orderId) throw new CommerceError('payment_session_mismatch', 502)
  const status = expired ? 'creating' : 'ready'
  const checkoutUrl = expired ? null : session.url
  await db.batch([
    db.prepare(`
      UPDATE commerce_idempotency
      SET status = ?, session_id = ?, checkout_url = ?, updated_at = ?, expires_at = ?
      WHERE idempotency_key = ? AND order_id = ? AND (session_id IS NULL OR session_id = ?)
    `).bind(status, session.id, checkoutUrl, now, session.expiresAt, key, snapshot.orderId, session.id),
    db.prepare(`
      UPDATE orders SET session_id = ?, payment_intent_id = COALESCE(?, payment_intent_id), updated_at = ?, expires_at = ?
      WHERE id = ? AND (session_id IS NULL OR session_id = ?)
    `).bind(session.id, session.paymentIntentId, now, session.expiresAt, snapshot.orderId, session.id),
    db.prepare(`
      UPDATE order_status_capabilities SET session_id = ?, updated_at = ?
      WHERE order_id = ? AND idempotency_key = ? AND (session_id IS NULL OR session_id = ?)
    `).bind(session.id, now, snapshot.orderId, key, session.id),
    db.prepare(`
      UPDATE stock_reservations SET expires_at = ?, updated_at = ?
      WHERE order_id = ? AND status = 'held'
    `).bind(session.expiresAt, now, snapshot.orderId)
  ])
  const row = await db.prepare('SELECT * FROM commerce_idempotency WHERE idempotency_key = ?').bind(key).first()
  if (row?.order_id !== snapshot.orderId || row?.session_id !== session.id || row?.checkout_url !== checkoutUrl || row?.status !== status || row?.expires_at !== session.expiresAt) throw new CommerceError('checkout_persistence_failed', 503)
  const order = await db.prepare('SELECT id, session_id, amount_total_minor, currency, expires_at FROM orders WHERE id = ?').bind(snapshot.orderId).first()
  if (order?.id !== snapshot.orderId || order.session_id !== session.id || order.amount_total_minor !== session.amountTotal || order.currency !== session.currency || order.expires_at !== session.expiresAt) throw new CommerceError('checkout_persistence_failed', 503)
  const capability = await db.prepare('SELECT order_id, idempotency_key, session_id FROM order_status_capabilities WHERE order_id = ?').bind(snapshot.orderId).first()
  if (capability?.order_id !== snapshot.orderId || capability.idempotency_key !== key || capability.session_id !== session.id) throw new CommerceError('checkout_persistence_failed', 503)
  return expired
}

// One order per invocation; cursor fairness includes partial-refund repair.
export const EXPIRATION_BATCH_SIZE = 1

export async function expirePendingCheckouts (db, now = Math.floor(Date.now() / 1000)) {
  const dueCondition = `(expires_at <= ? OR EXISTS (
    SELECT 1 FROM stock_reservations
    WHERE order_id = orders.id AND (status = 'expired' OR (status = 'held' AND expires_at <= ?))
  ))`
  const page = await rotateCandidates(db, 'expiration',
    'SELECT id, created_at AS cursor_created_at, id AS cursor_id FROM orders INDEXED BY orders_maintenance_rotation',
    `WHERE payment_status IN ('pending', 'failed', 'partially_refunded') AND (
      (payment_status = 'partially_refunded' AND fulfillment_status IN ('awaiting_payment', 'ready'))
      OR (payment_status = 'pending' AND ${dueCondition})
    )`, 'created_at', 'id', now, [now, now])
  const selected = page.rows[0]
  if (!selected) return page
  await db.batch([
    db.prepare(`
      UPDATE orders SET
        fulfillment_status = CASE WHEN payment_status = 'partially_refunded' THEN 'inventory_exception' ELSE fulfillment_status END,
        payment_status = CASE WHEN payment_status = 'pending' THEN 'expired' ELSE payment_status END,
        updated_at = ?
      WHERE id = ? AND (
        (payment_status = 'partially_refunded' AND fulfillment_status IN ('awaiting_payment', 'ready'))
        OR (payment_status = 'pending' AND ${dueCondition})
      )
    `).bind(now, selected.id, now, now),
    db.prepare(`
      UPDATE stock_reservations SET status = 'expired', updated_at = ?
      WHERE order_id = ? AND status = 'held' AND EXISTS (
        SELECT 1 FROM orders WHERE id = stock_reservations.order_id AND payment_status = 'expired'
      )
    `).bind(now, selected.id),
    inventoryExceptionOutbox(db, now, selected.id)
  ])
  return page
}
