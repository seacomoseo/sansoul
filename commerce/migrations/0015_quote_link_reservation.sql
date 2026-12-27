-- 14.52.1: the link of a proforma is stored before its mail leaves. It stays here
-- until Gmail accepts the mail (or the customer opens the link, which proves that it
-- arrived); only then it replaces `token_hash`, so a failed send keeps the previous link.
ALTER TABLE quotes ADD COLUMN next_token_hash TEXT;
ALTER TABLE quotes ADD COLUMN next_sent_at INTEGER;
CREATE UNIQUE INDEX quotes_next_token ON quotes (next_token_hash) WHERE next_token_hash IS NOT NULL;
