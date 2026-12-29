// Local copies of text-only submissions (Apps Script and Worker forms). A copy
// stays until the server confirms a durable receipt; the next page load retries
// the ones that never did, for a week at most. Imported by form-send.js and the
// forms test suite, so it has no extensionless imports.
const pendingStorageKey = 'sansoul.form.pending'
const MAX_AGE = 7 * 24 * 60 * 60 * 1000

// 4xx other than timeout / rate limit: the same request will be rejected again
// (invalid field, unknown form, foreign origin), so its copy is dropped.
// The project Worker always answers JSON (`strict` copies): any other 4xx comes
// from something in front of it (a mirror published without the /api/* proxy)
// and the copy is kept, so the submission is recovered once that is fixed.
export const isDefinitiveRejection = (status, { strict = false, type = '' } = {}) =>
  status >= 400 && status < 500 && status !== 408 && status !== 429 && (!strict || /^application\/json\b/i.test(type || ''))

// Copies without a valid date count as expired.
export const isExpiredPending = (submission, now) => !(Date.parse(submission.createdAt) > now - MAX_AGE)

export function getPendingSubmissions () {
  const pending = []

  try {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index)
      if (!key?.startsWith(`${pendingStorageKey}.`)) continue

      try {
        const submission = JSON.parse(localStorage.getItem(key))
        if (submission?.submissionId && submission?.action && submission?.body) {
          pending.push(submission)
        }
      } catch (_) {}
    }
  } catch (_) {
    return []
  }

  return pending
}

export function setPendingSubmission ({ submissionId, action, body, strict = false }) {
  try {
    localStorage.setItem(`${pendingStorageKey}.${submissionId}`, JSON.stringify({
      submissionId,
      action,
      body,
      strict,
      createdAt: new Date().toISOString()
    }))
    return true
  } catch (_) {
    return false
  }
}

export function removePendingSubmission (submissionId) {
  try {
    localStorage.removeItem(`${pendingStorageKey}.${submissionId}`)
  } catch (_) {}
}

export function isPersistedSubmission (data, submissionId, strict = false) {
  if (!data || data.result !== 'success') return false

  // Keep compatibility with existing Apps Script handlers while upgraded
  // handlers return a durable receipt that can be verified.
  if (!strict && typeof data.persisted === 'undefined' && typeof data.submissionId === 'undefined') return true

  return data.persisted === true && Boolean(data.submissionId) && (
    data.submissionId === submissionId || data.status === 'review'
  )
}

export async function retryPendingSubmissions () {
  const pending = getPendingSubmissions()
  if (!pending.length) return

  for (const submission of pending) {
    if (isExpiredPending(submission, Date.now())) {
      removePendingSubmission(submission.submissionId)
      continue
    }

    let retryTimeout
    const retryController = typeof AbortController === 'function'
      ? new AbortController()
      : null

    try {
      const response = await Promise.race([
        fetch(submission.action, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: submission.body,
          signal: retryController?.signal
        }),
        new Promise((resolve, reject) => {
          retryTimeout = setTimeout(() => {
            retryController?.abort()
            reject(new Error('Submission retry timed out'))
          }, 30000)
        })
      ])
      if (!response.ok) {
        if (isDefinitiveRejection(response.status, { strict: submission.strict, type: response.headers.get('content-type') })) removePendingSubmission(submission.submissionId)
        continue
      }

      const data = await response.json()
      if (isPersistedSubmission(data, submission.submissionId, submission.strict)) {
        removePendingSubmission(submission.submissionId)
      }
    } catch (_) {
    } finally {
      clearTimeout(retryTimeout)
    }
  }
}
