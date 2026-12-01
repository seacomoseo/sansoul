import { CommerceError } from './http.js'

// Persistent round-robin keyset cursor. Fetch one lookahead, never a count.
// CAS losers do no business work; equality on wrap revisits singleton backlogs.
export async function rotateCandidates (db, operation, selectSql, whereSql, timeColumn, idColumn, now, args = []) {
  const cursor = await db.prepare(`
    SELECT cursor_created_at, cursor_id, revision FROM commerce_operation_cursors WHERE operation = ?
  `).bind(operation).first()
  if (!cursor) throw new CommerceError('operation_cursor_missing', 503)
  const select = async direction => {
    const operator = direction === 'after' ? '>' : '<='
    const rows = await db.prepare(`
      ${selectSql} ${whereSql}
        AND (${timeColumn}, ${idColumn}) ${operator} (?, ?)
      ORDER BY ${timeColumn} ASC, ${idColumn} ASC LIMIT 2
    `).bind(...args, cursor.cursor_created_at, cursor.cursor_id).all()
    return rows.results || []
  }
  let rows = await select('after')
  if (rows.length < 2) {
    const wrapped = await select('before')
    rows.push(...wrapped.filter(row => !rows.some(existing => existing.cursor_id === row.cursor_id)))
  }
  if (!rows.length) return { rows: [], contended: false, hasMore: false }
  const selected = rows[0]
  const advanced = await db.prepare(`
    UPDATE commerce_operation_cursors SET cursor_created_at = ?, cursor_id = ?, updated_at = ?, revision = revision + 1
    WHERE operation = ? AND cursor_created_at = ? AND cursor_id = ? AND revision = ?
  `).bind(selected.cursor_created_at, selected.cursor_id, now, operation, cursor.cursor_created_at, cursor.cursor_id, cursor.revision).run()
  return { rows: advanced.meta?.changes ? [selected] : [], contended: !advanced.meta?.changes, hasMore: rows.length > 1 }
}

// Erase delivery address and contact of closed orders once the retention window passes.
// Bounded per call; the order, amounts and status stay for accounting.
export async function purgeExpiredDeliveryDetails (db, retentionDays, now, limit = 50) {
  if (!Number.isSafeInteger(retentionDays) || retentionDays <= 0) return { purged: 0 }
  const result = await db.prepare(`
    DELETE FROM order_delivery_details WHERE order_id IN (
      SELECT d.order_id FROM order_delivery_details d JOIN orders o ON o.id = d.order_id
      WHERE (o.fulfillment_status IN ('shipped', 'cancelled') OR o.payment_status IN ('refunded', 'expired', 'failed'))
        AND o.updated_at < ?
      LIMIT ?
    )
  `).bind(now - retentionDays * 86400, limit).run()
  return { purged: result.meta?.changes || 0 }
}

// Recovery of unfinished checkouts (14.37): erase the email and Stripe's link
// `retentionDays` after the row last changed. A reminder still waiting for its delay
// keeps them until the delay has passed. Runs even with the option off, so turning it
// off never leaves addresses behind. Bounded per call.
export const DEFAULT_RECOVERY_RETENTION_DAYS = 30
export async function purgeRecoveryEmails (db, retentionDays = DEFAULT_RECOVERY_RETENTION_DAYS, now = Math.floor(Date.now() / 1000), limit = 50) {
  if (!Number.isSafeInteger(retentionDays) || retentionDays <= 0) return { purged: 0 }
  const cutoff = now - retentionDays * 86400
  const result = await db.prepare(`
    UPDATE checkout_recoveries SET
      email = NULL,
      recovery_url = NULL,
      status = CASE WHEN status = 'queued' THEN 'skipped' ELSE status END,
      skip_reason = CASE WHEN status = 'queued' THEN 'retention' ELSE skip_reason END
    WHERE order_id IN (
      SELECT order_id FROM checkout_recoveries INDEXED BY checkout_recoveries_retention
      WHERE email IS NOT NULL AND updated_at < ? AND (status <> 'queued' OR updated_at + delay_seconds < ?)
      LIMIT ?
    )
  `).bind(cutoff, cutoff, limit).run()
  return { purged: result.meta?.changes || 0 }
}
