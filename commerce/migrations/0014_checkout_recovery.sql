-- 14.37: recovery of unfinished checkouts (abandoned_recovery in data/commerce.yml).
-- One row per order whose buyer ticked the recovery box in the cart and gave an
-- email: it is stored only with that consent (text version and time are the proof).
-- When Stripe expires the session, the webhook stores Stripe's recovery link and
-- queues one buyer.recovery mail (unique outbox key per order). The cron erases the
-- email `retention_days` after the row was last updated; the row keeps the status
-- without personal data.
CREATE TABLE checkout_recoveries (
  order_id TEXT PRIMARY KEY REFERENCES orders(id),
  email TEXT,
  locale TEXT,
  consent_version TEXT NOT NULL,
  consent_at INTEGER NOT NULL,
  delay_seconds INTEGER NOT NULL DEFAULT 0 CHECK (delay_seconds >= 0),
  status TEXT NOT NULL CHECK (status IN ('waiting', 'queued', 'sent', 'skipped')),
  skip_reason TEXT,
  recovery_url TEXT,
  recovery_expires_at INTEGER,
  notified_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX checkout_recoveries_email ON checkout_recoveries (email, status, notified_at);
CREATE INDEX checkout_recoveries_retention ON checkout_recoveries (updated_at) WHERE email IS NOT NULL;
