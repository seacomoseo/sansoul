-- Optional export of a form's submissions to an existing Google Sheets tab
-- (form `sheet`). The export is one more job of the submission (channel
-- `sheet`), so it gets the queue, leases, retries and panel decisions of mail.
PRAGMA defer_foreign_keys = true;

CREATE TABLE forms_jobs_next (
  id TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL REFERENCES forms_submissions (id),
  channel TEXT NOT NULL CHECK (channel IN ('owner', 'confirmation', 'sheet')),
  state TEXT NOT NULL CHECK (state IN ('pending', 'leased', 'sent', 'held', 'failed')),
  authority TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL,
  lease_token TEXT,
  lease_until INTEGER,
  sending_at INTEGER,
  provider_ref TEXT,
  last_error TEXT,
  updated_at INTEGER NOT NULL,
  sent_via TEXT
);

INSERT INTO forms_jobs_next (id, submission_id, channel, state, authority, attempts, next_attempt_at, lease_token, lease_until, sending_at, provider_ref, last_error, updated_at, sent_via)
SELECT id, submission_id, channel, state, authority, attempts, next_attempt_at, lease_token, lease_until, sending_at, provider_ref, last_error, updated_at, sent_via
FROM forms_jobs ORDER BY rowid;

DROP TABLE forms_jobs;

ALTER TABLE forms_jobs_next RENAME TO forms_jobs;

CREATE INDEX forms_jobs_due ON forms_jobs (state, next_attempt_at);
CREATE INDEX forms_jobs_submission ON forms_jobs (submission_id);
CREATE INDEX forms_jobs_state_updated ON forms_jobs (state, updated_at);

CREATE TRIGGER forms_jobs_authority_immutable
BEFORE UPDATE OF authority, submission_id, channel ON forms_jobs
BEGIN
  SELECT RAISE(ABORT, 'forms_job_authority_immutable');
END;

-- The row of the sheet a submission writes, reserved here before any write.
-- `destination` is <spreadsheet id>#<numeric tab id>; `columns` the managed
-- cells ([column index, header]) and `payload` their values. While nothing has
-- been written (`reserved`) the row may move or be re-planned; once a write
-- started (`writing`), or it ended (`exported`, `hold`), the cells are frozen
-- and a retry only reads them back or repeats the same values.
CREATE TABLE forms_sheet_rows (
  submission_id TEXT PRIMARY KEY,
  destination TEXT NOT NULL,
  row_number INTEGER NOT NULL CHECK (row_number >= 2),
  columns TEXT NOT NULL,
  payload TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('reserved', 'writing', 'exported', 'hold')),
  updated_at INTEGER NOT NULL
);

-- Two open reservations never share a row.
CREATE UNIQUE INDEX forms_sheet_rows_open ON forms_sheet_rows (destination, row_number) WHERE status IN ('reserved', 'writing');

CREATE TRIGGER forms_sheet_rows_frozen
BEFORE UPDATE OF destination, row_number, columns, payload ON forms_sheet_rows
WHEN OLD.status <> 'reserved'
BEGIN
  SELECT RAISE(ABORT, 'forms_sheet_row_frozen');
END;
