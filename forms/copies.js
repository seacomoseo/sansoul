// Copies to Drive that failed. The owner notice never waits for Drive: it goes out saying that the
// files are still in the panel, the copy is tried again on its own while the bytes last in KV, and
// the owner is warned by mail before they expire.

import { DeliveryError } from './providers/errors.js'
import { renderExpiry } from './render.js'
import { UPLOAD_STAGE_MS, driveFiles, forgetFolders, loadSubmission, markFilesPurged } from './store.js'

const DAY_MS = 24 * 3600 * 1000
// Life of the bytes in KV, counted from the upload.
export const FILE_TTL_MS = 90 * DAY_MS
// Up to 25 MB stream from KV to Drive; the 90 s lease covers it.
const DRIVE_TIMEOUT_MS = 60000
const LEASE_MS = 90000
const BACKOFF_MS = [5 * 60000, 30 * 60000, 2 * 3600000, 6 * 3600000, 12 * 3600000]
// From here on the panel counts the copy as something for a person to look at (about three hours).
export const STUCK_ATTEMPTS = 3
// One warning two weeks before the bytes expire and another three days before.
const WARN_MS = [14 * DAY_MS, 3 * DAY_MS]
const WARN_RETRY_MS = 6 * 3600000
const WARN_TIMEOUT_MS = 20000
const WARN_MAILS = 2
// Accounts of the forms tried after the one of the site.
const WARN_SENDERS = 3
// Problems of one file, not of the account: another copy that works says nothing about them.
const OWN_ERRORS = "('drive_checksum_mismatch', 'drive_file_trashed', 'files_missing')"

const errorCode = error => {
  const { code, message } = (error || {})
  return String(code || message || 'drive_error').slice(0, 120)
}

// Bytes are kept while a copy waits for them, so whoever deletes them ends the copy too.
export async function purgeFiles (db, kv, submission, now) {
  if (!submission.files.length || submission.files_purged_at || !kv) return
  await db.prepare('DELETE FROM forms_drive_copies WHERE submission_id = ?').bind(submission.id).run()
  for (const file of submission.files) await kv.delete(file.key)
  await markFilesPurged(db, submission.id, now())
}

export async function findCopy (db, submissionId) {
  return db.prepare('SELECT state, attempts, next_attempt_at, last_error, expires_at FROM forms_drive_copies WHERE submission_id = ?').bind(submissionId).first()
}

// Drive works again for this account: what it left behind does not wait for its turn.
export async function wakeCopies (db, ref, now) {
  await db.prepare(
    `UPDATE forms_drive_copies SET next_attempt_at = ?1 WHERE state = 'pending' AND next_attempt_at > ?1
     AND json_extract(authority, '$.ref') = ?2 AND IFNULL(last_error, '') NOT IN ${OWN_ERRORS}`
  ).bind(now, ref || '').run()
}

// The account that receives the files, as it is now. Another Google account never takes over old
// files by itself, only the one a person names (`account`). The same one through another OAuth
// client does, but it cannot see what the previous client created, so unfinished files get new IDs.
async function currentTarget (context, submissionId, token, target, account) {
  const { env, providers } = context
  if (account) {
    const chosen = await currentDrive(env, providers)
    if (!chosen || !sameAccount(chosen.account, account)) throw new DeliveryError('drive_account_changed', 'fatal')
    return chosen.fingerprint === target.fingerprint && chosen.ref === target.ref ? target : retarget(context, submissionId, token, target, chosen)
  }
  const current = await providers.authority(env, target.ref).catch(() => null)
  if (current?.provider !== 'gmail') throw new DeliveryError('drive_account_unavailable', 'fatal')
  if (target.account && !sameAccount(target.account, current.account)) throw new DeliveryError('drive_account_changed', 'fatal')
  return target.fingerprint === current.fingerprint ? target : retarget(context, submissionId, token, target, current)
}

const sameAccount = (one, other) => (one || '').toLowerCase() === (other || '').toLowerCase()

// The account whose Drive gets the files of the site today.
const currentDrive = async (env, providers) => providers.driveAuthority(env, await providers.resolve(env, 'forms.owner').catch(() => null)).catch(() => null)

// Account that a person may choose instead of the one the copy was meant for; null if it is the same.
export async function otherAccount ({ env, db, providers }, submissionId) {
  const row = await db.prepare('SELECT authority FROM forms_drive_copies WHERE submission_id = ?').bind(submissionId).first()
  const chosen = row && await currentDrive(env, providers)
  if (!chosen?.account) return null
  const target = JSON.parse(row.authority)
  return target.ref === chosen.ref && (!target.account || sameAccount(target.account, chosen.account)) ? null : chosen.account
}

// The new account and the end of the IDs reserved in the old one are noted down together: a cut
// never leaves IDs of one account with the name of the other. Another Google account gets every file,
// also those that the previous one already had, so that all of them are in one place.
async function retarget ({ db }, submissionId, token, target, current) {
  const next = { provider: 'gmail', ref: current.ref, account: current.account, fingerprint: current.fingerprint, files: target.files }
  await forgetFolders(db, current.account)
  const [noted] = await db.batch([
    db.prepare("UPDATE forms_drive_copies SET authority = ? WHERE submission_id = ? AND state = 'leased' AND lease_token = ?").bind(JSON.stringify(next), submissionId, token),
    db.prepare(`DELETE FROM forms_drive_files WHERE submission_id = ?1 AND (verified_at IS NULL OR ?3)
      AND EXISTS (SELECT 1 FROM forms_drive_copies WHERE submission_id = ?1 AND state = 'leased' AND lease_token = ?2)`).bind(submissionId, token, target.account && !sameAccount(target.account, current.account) ? 1 : 0)
  ])
  if (noted.meta.changes !== 1) throw new DeliveryError('drive_reservation_lost', 'retry')
  return next
}

// The upload may be up to UPLOAD_STAGE_MS older than the submission: the date given to people is the
// earliest one, and the bytes are taken for gone when none can be left.
const expiry = submission => submission.created_at - UPLOAD_STAGE_MS + FILE_TTL_MS
const gone = now => now - UPLOAD_STAGE_MS

// One try of a copy claimed with `token`. Drive writes target reserved IDs, so it is safe to repeat.
async function attempt (context, { submission_id: id, authority, attempts }, token, timeoutMs, account) {
  const { env, db, kv, providers, now } = context
  const fenced = "WHERE submission_id = ? AND state = 'leased' AND lease_token = ?"
  let target = JSON.parse(authority)
  try {
    const submission = await loadSubmission(db, id)
    if (!submission) return
    target = await currentTarget(context, id, token, target, account)
    await providers.gmail.storeFiles({ env, db, kv, authority: target, submission, signal: AbortSignal.timeout(timeoutMs), now })
    const { files, ...drive } = target
    const mine = "EXISTS (SELECT 1 FROM forms_drive_copies WHERE submission_id = ?1 AND state = 'leased' AND lease_token = ?2)"
    const [, , removed] = await db.batch([
      // The account that holds the files is the one that can share them (sheets.js).
      db.prepare(`UPDATE forms_drive_files SET holder = ?3 WHERE submission_id = ?1 AND ${mine}`).bind(id, token, JSON.stringify(drive)),
      // The row of the sheet was waiting for these links, or gave them up.
      db.prepare(`UPDATE forms_jobs SET state = 'pending', next_attempt_at = ?3 WHERE submission_id = ?1 AND channel = 'sheet' AND state IN ('pending', 'held')
        AND last_error IN ('sheet_files_pending', 'sheet_files_missing') AND ${mine}`).bind(id, token, now()),
      db.prepare(`DELETE FROM forms_drive_copies ${fenced}`).bind(id, token)
    ])
    await wakeCopies(db, target.ref, now())
    // A notice still to be sent may carry the files; sending it deletes them (dispatch.js looks for
    // this row after noting the send, so one of the two always does).
    const sent = await db.prepare("SELECT 1 FROM forms_jobs WHERE submission_id = ? AND channel = 'owner' AND state = 'sent' LIMIT 1").bind(id).first()
    if (removed.meta.changes === 1 && sent) await purgeFiles(db, kv, submission, now)
  } catch (error) {
    const code = errorCode(error)
    console.error('forms_drive_failed', code)
    const next = now() + BACKOFF_MS[Math.min(attempts, BACKOFF_MS.length - 1)]
    await db.prepare(`UPDATE forms_drive_copies SET state = 'pending', authority = ?, next_attempt_at = ?, last_error = ?, lease_token = NULL, lease_until = NULL, updated_at = ? ${fenced}`)
      .bind(JSON.stringify(target), next, code, now(), id, token).run()
  }
}

// The files of a notice about to be sent: copied to Drive now or, whatever goes wrong, left waiting.
// The copy is noted down before calling Drive: if that cuts the Worker short, the next pass sends
// the notice without trying again. `later`: only noted down, Drive has older work.
export async function filesForNotice (context, { submission, target, timeoutMs = DRIVE_TIMEOUT_MS, later = false }) {
  const { db, now } = context
  const verified = async () => new Map([...await driveFiles(db, submission.id)].filter(([, row]) => row.verified_at).map(([index, row]) => [index, row.link]))
  const complete = links => submission.files.every(file => links.has(file.index))
  let links = await verified()
  if (complete(links)) return { links, pending: null }
  const until = expiry(submission)
  if (submission.files_purged_at || until <= gone(now())) return { links, pending: null, missing: true }
  const authority = JSON.stringify(target)
  if (later) {
    await db.prepare(
      `INSERT INTO forms_drive_copies (submission_id, authority, next_attempt_at, expires_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?3) ON CONFLICT DO NOTHING`
    ).bind(submission.id, authority, now(), until).run()
    return { links, pending: { until } }
  }
  const token = crypto.randomUUID()
  const noted = await db.prepare(
    `INSERT INTO forms_drive_copies (submission_id, authority, state, next_attempt_at, lease_token, lease_until, last_error, expires_at, updated_at)
     VALUES (?1, ?2, 'leased', ?3, ?4, ?5, 'drive_cut', ?6, ?3) ON CONFLICT DO NOTHING`
  ).bind(submission.id, authority, now(), token, now() + LEASE_MS, until).run()
  if (noted.meta.changes === 1) {
    await attempt(context, { submission_id: submission.id, authority, attempts: 0 }, token, timeoutMs)
    links = await verified()
  }
  return { links, pending: complete(links) ? null : { until } }
}

// Mail goes first, but a copy that has waited this long gets its turn anyway.
export const COPY_OVERDUE_MS = 6 * 3600000
export async function copyOverdue (db, now) {
  return Boolean(await db.prepare("SELECT 1 FROM forms_drive_copies WHERE ((state = 'pending' AND next_attempt_at <= ?1) OR (state = 'leased' AND lease_until < ?1)) AND expires_at > ?2 LIMIT 1")
    .bind(now - COPY_OVERDUE_MS, gone(now)).first())
}

// Tries again the waiting copy whose turn came first. One per invocation: it can use ~40 of the 50
// subrequests of a Free one. `overdueMs`: only if it has been waiting that long.
export async function retryCopy (context, { overdueMs = 0, timeoutMs = DRIVE_TIMEOUT_MS } = {}) {
  if (context.env.FORMS_PROVIDER === 'hold') return false
  const token = crypto.randomUUID()
  const time = context.now()
  const row = await context.db.prepare(
    `UPDATE forms_drive_copies SET state = 'leased', lease_token = ?1, lease_until = ?2, attempts = attempts + 1, updated_at = ?3
     WHERE submission_id = (SELECT submission_id FROM forms_drive_copies
       WHERE ((state = 'pending' AND next_attempt_at <= ?4) OR (state = 'leased' AND lease_until < ?4)) AND expires_at > ?5
       ORDER BY next_attempt_at LIMIT 1)
     RETURNING submission_id, authority, attempts`
  ).bind(token, time + LEASE_MS, time, time - overdueMs, gone(time)).first()
  if (!row) return false
  await attempt(context, row, token, timeoutMs)
  return true
}

// A person asks for another try, to the same account or to the one they name. Null if the copy is not waiting; else the work under way.
export async function retryByHand (context, submissionId, { account, timeoutMs }) {
  const token = crypto.randomUUID()
  const time = context.now()
  const row = await context.db.prepare(
    `UPDATE forms_drive_copies SET state = 'leased', lease_token = ?1, lease_until = ?2, attempts = attempts + 1, updated_at = ?3
     WHERE submission_id = ?4 AND state IN ('pending', 'closed') AND IFNULL(lease_until, 0) < ?3 AND expires_at > ?5 RETURNING submission_id, authority, attempts`
  ).bind(token, time + LEASE_MS, time, submissionId, gone(time)).first()
  return row && { work: attempt(context, row, token, timeoutMs, account) }
}

// Bytes past their time are gone from KV: the panel stops offering them and says so.
export async function expireCopies (db, now) {
  await db.batch([
    db.prepare("UPDATE forms_drive_copies SET state = 'lost', updated_at = ?1 WHERE state IN ('pending', 'leased') AND expires_at <= ?2").bind(now, gone(now)),
    db.prepare(`UPDATE forms_submissions SET files_purged_at = ?1 WHERE files_purged_at IS NULL
      AND id IN (SELECT submission_id FROM forms_drive_copies WHERE state IN ('lost', 'closed') AND expires_at <= ?2)`).bind(now, gone(now))
  ])
}

// A person already has the files (or accepts losing them): no more tries or warnings. Deletes nothing.
// `lease_until` stays: a try under way may still write until then, so another one has to wait.
export async function closeCopy (db, submissionId, now) {
  const result = await db.prepare("UPDATE forms_drive_copies SET state = 'closed', lease_token = NULL, updated_at = ? WHERE submission_id = ? AND state <> 'closed'").bind(now, submissionId).run()
  return result.meta.changes === 1
}

// Mails that some files are about to expire: one mail per recipient with all of theirs. Each warning
// is noted down before sending it, so two calls at once, or one cut halfway, never repeat it; the
// second warning covers a first one that got lost.
export async function warnExpiring ({ env, db, providers, now, site }) {
  if (env.FORMS_PROVIDER === 'hold') return 0
  const time = now()
  const stage = `CASE WHEN expires_at <= ${time + WARN_MS[1]} THEN 2 ELSE 1 END`
  const due = `state IN ('pending', 'leased') AND expires_at > ${time} AND expires_at <= ${time + WARN_MS[0]} AND warn_at <= ${time} AND warned < ${stage}`
  const rows = (await db.prepare(
    `SELECT submission_id AS id, (SELECT json_extract(j.authority, '$.to') FROM forms_jobs j WHERE j.id = forms_drive_copies.submission_id || ':owner') AS recipients,
       (SELECT json_extract(j.authority, '$.ref') FROM forms_jobs j WHERE j.id = forms_drive_copies.submission_id || ':owner') AS ref
     FROM forms_drive_copies WHERE ${due} ORDER BY expires_at LIMIT 100`
  ).all()).results
  if (!rows.length) return 0
  // The mail account of the site or, without one that works, the one that the form had chosen.
  const general = await providers.resolve(env, 'forms.owner').catch(() => null)
  const groups = Map.groupBy(rows, row => row.recipients)
  let sent = 0
  let mails = 0
  for (const group of groups.values()) {
    if (mails === WARN_MAILS) break
    const { recipients } = group[0]
    const refs = [...new Set(group.flatMap(row => row.ref ?? []))].filter(ref => ref !== general?.ref)
    const own = await Promise.all(refs.map(ref => providers.authority(env, ref).catch(() => null)))
    const senders = [general, ...own.filter(authority => authority !== null).slice(0, WARN_SENDERS)].filter(authority => authority !== null)
    // Nobody to send it: the panel still says it. Later again, without taking the turn of others.
    if (!senders.length) {
      await db.prepare('UPDATE forms_drive_copies SET warn_at = ? WHERE submission_id IN (SELECT value FROM json_each(?))').bind(time + WARN_RETRY_MS, JSON.stringify(group.map(row => row.id))).run()
      continue
    }
    const claimed = (await db.prepare(`UPDATE forms_drive_copies SET warned = ${stage} WHERE submission_id IN (SELECT value FROM json_each(?)) AND ${due} RETURNING submission_id AS id, expires_at, warned`)
      .bind(JSON.stringify(group.map(row => row.id))).all()).results
    if (!claimed.length) continue
    mails++
    const to = JSON.parse(recipients)
    const message = {
      ...renderExpiry({ site, count: claimed.length, until: Math.min(...claimed.map(row => row.expires_at)) }),
      fromName: env.FORMS_SENDER_NAME || site,
      messageId: `files.${crypto.randomUUID()}`,
      [to.length > 1 ? 'bcc' : 'to']: to
    }
    // Only what surely did not go out is tried again.
    let retry = false
    for (const authority of senders) {
      let started = false
      try {
        await providers.send({ env, authority, message, signal: AbortSignal.timeout(WARN_TIMEOUT_MS), beforeSend: async () => { started = true } })
        retry = false
        sent++
        break
      } catch (error) {
        console.error('forms_expiry_warning_failed', errorCode(error))
        retry = !started || (error instanceof DeliveryError && error.kind !== 'ambiguous')
        if (!retry) break
      }
    }
    if (retry) {
      await db.prepare("UPDATE forms_drive_copies SET warned = warned - 1, warn_at = ? WHERE submission_id || ':' || warned IN (SELECT value FROM json_each(?))")
        .bind(time + WARN_RETRY_MS, JSON.stringify(claimed.map(row => `${row.id}:${row.warned}`))).run()
    }
  }
  return sent
}
