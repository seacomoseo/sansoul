// Export of a submission to an existing Google Sheets tab (form `sheet`).
// Ported from the GAS→Worker bridge that fed the same kind of sheet: the row
// is reserved in D1 before any write, only the managed cells are written
// (sparse, so formulas and manual columns stay), an unclear answer is
// reconciled by reading the same cells back, and the grid grows with
// appendDimension when the reserved row lies beyond it. D1 stays canonical: a
// failed export never touches the submission or its mail.
import { DeliveryError } from './providers/errors.js'
import { driveFiles, loadSubmission, markFailed, markHeld, markRetry, markSent, markWaiting, extendLease } from './store.js'

// Columns the export fills besides the form fields (same names as the bridge
// and the old Apps Script). A form field with one of these names wins.
export const SHEET_SYSTEM = Object.freeze(['Timestamp', 'URL', 'CC', '_submission_id'])
// Sheets' cell limit, counted in UTF-16 units (an astral character counts 2).
export const CELL_MAX = 50000
const FILES_WAIT_MS = 2 * 60 * 1000
// A failed copy to Drive takes longer; checking less often leaves the queue free.
const COPY_WAIT_MS = 60 * 60 * 1000
const RELOCATE_MAX = 3
const SHEET_TIMEOUT_MS = 20000

// Wall-clock time of the submission in the sheet's zone, as a Sheets serial
// date (days since 1899-12-30), to the second.
export function serialTime (ms, zone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  }).formatToParts(new Date(ms)).map(part => [part.type, part.value]))
  const local = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second))
  return local / 86400000 + 25569
}

// Managed cells of the header row: every header named like a form field or a
// system column. Every form field (except `_`-prefixed ones) and
// `_submission_id` need their column; a managed name twice is ambiguous.
export function planColumns (header, fields) {
  const wanted = new Set([...fields, ...SHEET_SYSTEM])
  const found = new Map()
  header.forEach((value, index) => {
    if (typeof value !== 'string' || !wanted.has(value)) return
    if (found.has(value)) throw new DeliveryError('sheet_header_duplicate', 'hold')
    found.set(value, index)
  })
  if (['_submission_id', ...fields.filter(name => !name.startsWith('_'))].some(name => !found.has(name))) {
    throw new DeliveryError('sheet_header_missing', 'hold')
  }
  return [...found].map(([name, index]) => [index, name]).sort((a, b) => a[0] - b[0])
}

// Repeated values join with ", " (as the panel and the old Apps Script did).
export function cellValues ({ columns, submission, authority, links }) {
  const { sheet } = authority
  const fields = new Set(sheet.fields)
  const files = new Set(sheet.files)
  return columns.map(([, name]) => {
    if (files.has(name)) return submission.files.filter(file => file.field === name).map(file => links.get(file.index)).join(', ')
    if (fields.has(name)) return submission.fields.filter(([field]) => field === name).map(([, value]) => String(value)).join(', ')
    if (name === '_submission_id') return submission.id
    if (name === 'Timestamp') return serialTime(submission.created_at, sheet.tz)
    if (name === 'URL') return `https://${authority.site}${submission.page}#${sheet.form}`
    return (authority.to || []).join(', ')
  })
}

const empty = value => value === '' || value === undefined || value === null
const same = (actual, wanted) => typeof wanted === 'number'
  ? typeof actual === 'number' && Math.abs(actual - wanted) < 1e-6
  : (empty(actual) ? '' : String(actual)) === wanted

// Public image address of a Drive file, as the old Apps Script wrote it
// (getFileThumbnail): it works once the file is shared with anyone.
export const publicLink = driveId => `https://lh3.googleusercontent.com/d/${driveId}`

// Drive links of the files of mapped file fields. The owner notice stores them
// (filesPlan archives every file of a form with a sheet); until it does, wait.
// Private by default (the Drive link); with `sheet.files: public`, the public
// address, and `ids` lists the Drive files to share before writing.
async function fileLinks (db, submission, authority) {
  const needed = submission.files.filter(file => authority.sheet.files.includes(file.field))
  const links = new Map()
  const ids = []
  if (!needed.length) return { links, ids }
  // Looked up before the links: a copy that ends meanwhile leaves them there.
  const owner = await db.prepare("SELECT state FROM forms_jobs WHERE id = ? AND state IN ('pending', 'leased')").bind(`${submission.id}:owner`).first()
  const copy = await db.prepare("SELECT 1 FROM forms_drive_copies WHERE submission_id = ? AND state IN ('pending', 'leased')").bind(submission.id).first()
  const stored = await driveFiles(db, submission.id)
  for (const file of needed) {
    const row = stored.get(file.index)
    if (!row?.verified_at || !row.link) continue
    links.set(file.index, authority.sheet.public ? publicLink(row.drive_id) : row.link)
    ids.push(row.drive_id)
  }
  // While a copy goes on, which account ends up with the files to share is not settled yet.
  if (links.size === needed.length && !(copy && authority.sheet.public)) return { links, ids }
  if (owner) throw new DeliveryError('sheet_files_pending', 'wait')
  // Drive failed and the copy is tried again on its own: when it ends, it wakes this job (copies.js).
  if (copy) throw Object.assign(new DeliveryError('sheet_files_pending', 'wait'), { delayMs: COPY_WAIT_MS })
  throw new DeliveryError('sheet_files_missing', 'hold')
}

// Every row mutation is fenced by the job lease.
const LEASED = 'EXISTS (SELECT 1 FROM forms_jobs WHERE id = ? AND state = \'leased\' AND lease_token = ?)'

async function fencedRun (db, statement, job, token) {
  const result = await statement.run()
  if (result.meta.changes !== 1) throw Object.assign(new Error('lease_lost'), { kind: 'lost' })
}

const loadRow = (db, id) => db.prepare('SELECT submission_id, destination, row_number, columns, payload, status FROM forms_sheet_rows WHERE submission_id = ?').bind(id).first()

// Reserve (or, while nothing was written, move) the row: after `after` and
// after every other open reservation of the same tab.
async function placeRow (db, { job, token, submissionId, destination, after, columns, payload, now }) {
  await fencedRun(db, db.prepare(
    `INSERT INTO forms_sheet_rows (submission_id, destination, row_number, columns, payload, status, updated_at)
     SELECT ?1, ?2, MAX(?3 + 1, IFNULL((SELECT MAX(row_number) + 1 FROM forms_sheet_rows
       WHERE destination = ?2 AND status IN ('reserved', 'writing') AND submission_id <> ?1), 2)), ?4, ?5, 'reserved', ?6
     WHERE EXISTS (SELECT 1 FROM forms_jobs WHERE id = ?7 AND state = 'leased' AND lease_token = ?8)
     ON CONFLICT (submission_id) DO UPDATE SET destination = excluded.destination, row_number = excluded.row_number,
       columns = excluded.columns, payload = excluded.payload, updated_at = excluded.updated_at
     WHERE forms_sheet_rows.status = 'reserved'`
  ).bind(submissionId, destination, after, columns, payload, now, job.id, token), job, token)
  return loadRow(db, submissionId)
}

async function replan (db, { job, token, row, columns, payload, now }) {
  await fencedRun(db, db.prepare(`UPDATE forms_sheet_rows SET columns = ?, payload = ?, updated_at = ? WHERE submission_id = ? AND status = 'reserved' AND ${LEASED}`)
    .bind(columns, payload, now, row.submission_id, job.id, token), job, token)
  return { ...row, columns, payload }
}

async function setStatus (db, { job, token, row, status, now }) {
  await fencedRun(db, db.prepare(`UPDATE forms_sheet_rows SET status = ?, updated_at = ? WHERE submission_id = ? AND ${LEASED}`)
    .bind(status, now, row.submission_id, job.id, token), job, token)
}

// The account whose Drive holds the files shares them: the one noted down with them or, in older
// submissions, the one frozen in the owner notice.
async function shareFiles ({ env, db, providers, submission, ids }) {
  const owner = await db.prepare('SELECT authority FROM forms_jobs WHERE id = ?').bind(`${submission.id}:owner`).first()
  const stored = owner ? JSON.parse(owner.authority) : null
  const { holder } = await db.prepare('SELECT holder FROM forms_drive_files WHERE submission_id = ? AND holder IS NOT NULL LIMIT 1').bind(submission.id).first() || {}
  const drive = holder ? JSON.parse(holder) : stored?.files?.drive || stored
  if (drive?.provider !== 'gmail') throw new DeliveryError('sheet_share_unavailable', 'hold')
  await providers.gmail.shareFiles({ env, authority: drive, fileIds: ids, signal: AbortSignal.timeout(SHEET_TIMEOUT_MS) })
}

async function exportRow ({ env, db, providers, now, job, token, authority }) {
  const submission = await loadSubmission(db, job.submission_id)
  if (!submission) return markFailed(db, job.id, token, now(), 'submission_missing')
  const { links, ids } = await fileLinks(db, submission, authority)
  const api = await providers.gmail.sheets({ env, authority, signal: AbortSignal.timeout(SHEET_TIMEOUT_MS) })
  const tab = await api.tab(authority.sheet.tab)
  if (!tab) throw new DeliveryError('sheet_tab_missing', 'hold')
  const destination = `${authority.sheet.id}#${tab.sheetId}`
  const columns = planColumns(await api.header(tab.title), authority.sheet.fields)
  const values = cellValues({ columns, submission, authority, links })
  // Checked before reserving: an oversize value is held, never truncated.
  if (values.some(value => typeof value === 'string' && value.length > CELL_MAX)) throw new DeliveryError('sheet_cell_too_large', 'hold')
  const plan = { job, token, submissionId: submission.id, destination, columns: JSON.stringify(columns), payload: JSON.stringify(values) }

  let row = await loadRow(db, submission.id)
  if (row && row.destination !== destination && row.status !== 'reserved') throw new DeliveryError('sheet_destination_changed', 'hold')
  if (!row || row.destination !== destination) {
    row = await placeRow(db, { ...plan, after: await api.lastRow(tab.title, columns), now: now() })
  } else if (row.status === 'reserved' && (row.columns !== plan.columns || row.payload !== plan.payload)) {
    row = await replan(db, { ...plan, row, now: now() })
  }

  for (let moves = 0; ; moves++) {
    const cells = JSON.parse(row.columns)
    const wanted = JSON.parse(row.payload)
    if (row.row_number > tab.rowCount) {
      await api.appendRows(tab.sheetId, row.row_number - tab.rowCount)
      tab.rowCount = row.row_number
    }
    const current = await api.read(tab.title, cells, row.row_number)
    if (current.every((value, i) => same(value, wanted[i]))) {
      await setStatus(db, { job, token, row, status: 'exported', now: now() })
      return markSent(db, job.id, token, now(), `${tab.title}!${row.row_number}`)
    }
    // Nothing of ours can be there yet in a reserved row; after a write
    // started, our own values may be (and are written again, same values).
    const foreign = current.some((value, i) => !empty(value) && (row.status === 'reserved' || !same(value, wanted[i])))
    if (foreign) {
      if (row.status !== 'reserved' || moves >= RELOCATE_MAX) {
        await setStatus(db, { job, token, row, status: 'hold', now: now() })
        throw new DeliveryError('sheet_row_conflict', 'hold')
      }
      // Someone else wrote that row first: move below it (nothing was written).
      row = await placeRow(db, { ...plan, columns: row.columns, payload: row.payload, after: Math.max(await api.lastRow(tab.title, cells), row.row_number), now: now() })
      continue
    }
    // Last check before writing: the managed columns are still where they were.
    if (JSON.stringify(planColumns(await api.header(tab.title), authority.sheet.fields)) !== row.columns) {
      if (row.status === 'reserved') throw new DeliveryError('sheet_header_changed', 'retry')
      throw new DeliveryError('sheet_header_changed', 'hold')
    }
    if (!await extendLease(db, job.id, token, now())) throw Object.assign(new Error('lease_lost'), { kind: 'lost' })
    // Public links must work as soon as the row exists.
    if (authority.sheet.public && ids.length) await shareFiles({ env, db, providers, submission, ids })
    await setStatus(db, { job, token, row, status: 'writing', now: now() })
    row = { ...row, status: 'writing' }
    await api.write(tab.sheetId, cells, row.row_number, wanted)
    const written = await api.read(tab.title, cells, row.row_number)
    if (written.every((value, i) => same(value, wanted[i]))) {
      await setStatus(db, { job, token, row, status: 'exported', now: now() })
      return markSent(db, job.id, token, now(), `${tab.title}!${row.row_number}`)
    }
    await setStatus(db, { job, token, row, status: 'hold', now: now() })
    throw new DeliveryError('sheet_row_conflict', 'hold')
  }
}

export async function exportSheet ({ env, db, providers, now, job, token }) {
  const authority = JSON.parse(job.authority)
  if (authority.provider === 'hold') return markHeld(db, job.id, token, now(), 'delivery_disabled')
  if (authority.provider !== 'gmail' || !authority.fingerprint) return markHeld(db, job.id, token, now(), 'sheet_unconfigured')
  try {
    return await exportRow({ env, db, providers, now, job, token, authority })
  } catch (error) {
    if (error.kind === 'lost') return false
    const code = String(error.code || 'sheet_error').slice(0, 120)
    if (error.kind === 'wait') return markWaiting(db, job.id, token, now(), error.delayMs || FILES_WAIT_MS, code)
    if (error.kind === 'hold' || error.kind === 'fatal') {
      const held = await markHeld(db, job.id, token, now(), code)
      // A copy that ended while this ran could not wake a job that was not held yet.
      if (code === 'sheet_files_missing') {
        await db.prepare(`UPDATE forms_jobs SET state = 'pending', next_attempt_at = ?1 WHERE id = ?2 AND state = 'held' AND last_error = 'sheet_files_missing'
          AND (SELECT COUNT(*) FROM forms_drive_files d WHERE d.submission_id = forms_jobs.submission_id AND d.verified_at IS NOT NULL)
            = (SELECT json_array_length(s.files) FROM forms_submissions s WHERE s.id = forms_jobs.submission_id)`).bind(now(), job.id).run()
      }
      return held
    }
    if (!(error instanceof DeliveryError)) console.error('forms_sheet_error', error?.name, String(error?.message).slice(0, 200))
    return markRetry(db, job.id, token, now(), code, job.attempts)
  }
}
