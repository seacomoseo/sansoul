-- 14.52.1: a proforma is charged once and its link is never lost.
-- `session_closed_at`: Stripe confirmed (webhook or API) that the Checkout Session of
-- the order can no longer charge. Local expiry or a declined card do not set it.
ALTER TABLE orders ADD COLUMN session_closed_at INTEGER;

-- Links stored before their mail leaves. One stays here until Gmail accepts the mail or
-- the customer opens it (it did arrive); then it becomes `quotes.token_hash` and it and
-- the older ones are deleted. A failed send keeps the previous link working.
CREATE TABLE quote_links (
  id INTEGER PRIMARY KEY,
  quote_id TEXT NOT NULL REFERENCES quotes(id),
  token_hash TEXT NOT NULL UNIQUE CHECK (length(token_hash) = 64 AND token_hash NOT GLOB '*[^0-9a-f]*'),
  sent_at INTEGER NOT NULL
);
CREATE INDEX quote_links_quote ON quote_links (quote_id, id);
