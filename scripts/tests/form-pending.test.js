import test from 'node:test'
import assert from 'node:assert/strict'
import { isDefinitiveRejection, retryPendingSubmissions } from '../../assets/js/form-pending.js'

const DAY = 24 * 60 * 60 * 1000

function stubBrowser (t, copies, statusOf) {
  const saved = new Map(['localStorage', 'fetch'].map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]))
  t.after(() => {
    for (const [name, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor)
      else delete globalThis[name]
    }
  })
  const values = new Map(copies.map(copy => [`sansoul.form.pending.${copy.submissionId}`, JSON.stringify({ action: '/api/forms/submit', strict: true, ...copy })]))
  globalThis.localStorage = {
    get length () { return values.size },
    key: index => [...values.keys()][index],
    getItem: key => values.get(key),
    removeItem: key => values.delete(key)
  }
  const sent = []
  globalThis.fetch = async (url, { body }) => {
    const id = new URLSearchParams(body).get('_submission_id')
    sent.push(id)
    const status = statusOf(id)
    return { ok: status < 300, status, headers: new Headers({ 'content-type': id === 'mirror' ? 'text/html; charset=utf-8' : 'application/json; charset=utf-8' }), json: async () => ({ result: 'success', persisted: true, submissionId: id }) }
  }
  return { sent, left: () => [...values.keys()].map(key => key.split('.').pop()).sort() }
}

test('only definitive 4xx rejections drop a local copy', () => {
  for (const status of [400, 403, 404, 409, 413, 415, 422]) assert.equal(isDefinitiveRejection(status), true, String(status))
  for (const status of [200, 408, 429, 500, 502, 503]) assert.equal(isDefinitiveRejection(status), false, String(status))
  // Worker copies: a 4xx page that is not the Worker's JSON is a broken proxy.
  assert.equal(isDefinitiveRejection(404, { strict: true, type: 'application/json; charset=utf-8' }), true)
  for (const type of ['text/html; charset=utf-8', '', null]) assert.equal(isDefinitiveRejection(404, { strict: true, type }), false, String(type))
})

test('pending submissions are not retried forever', async t => {
  const now = new Date().toISOString()
  const statuses = { invalid: 400, origin: 403, unknown: 404, mirror: 404, timeout: 408, limited: 429, down: 503, ok: 200 }
  const copies = Object.keys(statuses).map(submissionId => ({ submissionId, body: `_submission_id=${submissionId}`, createdAt: now }))
  copies.push(
    { submissionId: 'old', body: '_submission_id=old', createdAt: new Date(Date.now() - 8 * DAY).toISOString() },
    { submissionId: 'undated', body: '_submission_id=undated' }
  )
  const browser = stubBrowser(t, copies, id => statuses[id])
  await retryPendingSubmissions()
  assert.deepEqual(browser.sent.sort(), Object.keys(statuses).sort(), 'expired copies are dropped without a request')
  assert.deepEqual(browser.left(), ['down', 'limited', 'mirror', 'timeout'])
})
