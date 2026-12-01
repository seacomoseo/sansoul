import { STRIPE_SESSION_MAX_TTL_SECONDS } from '../payments/stripe.js'

export { STRIPE_SESSION_MAX_TTL_SECONDS, STRIPE_SESSION_MIN_TTL_SECONDS } from '../payments/stripe.js'
export const STRIPE_IDEMPOTENCY_RETRY_TTL_SECONDS = 23 * 60 * 60
export const CHECKOUT_EXPIRY_MARGIN_SECONDS = 5 * 60
export const CHECKOUT_RECOVERY_TTL_SECONDS = STRIPE_IDEMPOTENCY_RETRY_TTL_SECONDS + STRIPE_SESSION_MAX_TTL_SECONDS + CHECKOUT_EXPIRY_MARGIN_SECONDS
// Added to a configured session lifetime (abandoned_recovery.expires_after_minutes):
// Stripe counts from its own creation time, a moment after the order snapshot.
export const CHECKOUT_SESSION_GRACE_SECONDS = 2 * 60
