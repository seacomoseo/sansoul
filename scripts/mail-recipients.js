/*
Purpose: Recipients of the site's own mail (form notices and order notices) and
  their state among the verified destination addresses of the Cloudflare
  account. On Workers Free, Email Sending only delivers to verified addresses;
  the rest go through the shared fallback (mail/README.md).
Used by: `sh do new` step `mail` and the CI step scripts/mail-verify.js.
Side effects: None (the callers send the verification requests).
*/
import fs from 'node:fs'
import path from 'node:path'

const ADDRESS = /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/

// Owner recipients of every Worker form, from the generated manifest; null
// without a build.
export function formRecipients (dir) {
  const file = path.join(dir || '', 'worker', 'forms.generated.js')
  if (!dir || !fs.existsSync(file)) return null
  const text = fs.readFileSync(file, 'utf8').replace(/^[\s\S]*?export const manifest = /, '')
  const manifest = JSON.parse(text.trim().replace(/;?\s*$/, ''))
  return [...new Set(Object.values(manifest.specs || {}).flatMap(spec => spec.to || []).map(to => to.toLowerCase()))].sort()
}

// Shop recipients of the order notices: worker_vars.COMMERCE_NOTIFY_TO.
export function notifyRecipients (vars = {}) {
  return String(vars.COMMERCE_NOTIFY_TO || '').split(',').map(value => value.trim().toLowerCase()).filter(value => ADDRESS.test(value))
}

// Every address the site sends its own notices to; null without a build.
export function siteRecipients (dir, vars = {}) {
  const forms = formRecipients(dir)
  if (!forms) return null
  return [...new Set([...forms, ...notifyRecipients(vars)])].sort()
}

// `waiting`: the verification was already sent and is not confirmed; Cloudflare
// keeps it listed, so it is never requested again.
export function recipientsReport (recipients, addresses) {
  const verified = new Set(addresses.filter(a => a.verified).map(a => a.email.toLowerCase()))
  const waiting = new Set(addresses.filter(a => !a.verified).map(a => a.email.toLowerCase()))
  return {
    verified: recipients.filter(to => verified.has(to)),
    waiting: recipients.filter(to => waiting.has(to)),
    missing: recipients.filter(to => !verified.has(to) && !waiting.has(to))
  }
}
