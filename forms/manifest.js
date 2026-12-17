// The manifest is generated from the rendered Hugo forms (scripts/build-manifest.js)
// and bundled with the project Worker. It is the only source of delivery policy:
// visitor input selects a form, never its recipients, texts or account.
export const MANIFEST_VERSION = 1
export const FIELD_TYPES = Object.freeze(['text', 'email', 'tel', 'number', 'date', 'time', 'range', 'area', 'select', 'radio', 'checkbox', 'file', 'geo', 'hidden'])
const EMAIL = /^[^\s@<>,;"]{1,64}@[^\s@<>,;"]{1,190}\.[^\s@<>,;"]{2,63}$/

export function formKey (page, id) {
  return `${page}#${id}`
}

function validSpec (spec) {
  if (!spec || typeof spec !== 'object') return false
  if (typeof spec.id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(spec.id)) return false
  if (typeof spec.lang !== 'string' || typeof spec.subject !== 'string' || /[\r\n]/.test(spec.subject)) return false
  if (!Array.isArray(spec.to) || !spec.to.length || !spec.to.every(address => EMAIL.test(address))) return false
  if (typeof spec.account !== 'string') return false
  if (spec.title !== undefined && (typeof spec.title !== 'string' || /[\r\n]/.test(spec.title))) return false
  if (spec.confirm !== null && (typeof spec.confirm !== 'object' || typeof spec.confirm.subject !== 'string' || /[\r\n]/.test(spec.confirm.subject))) return false
  if (!Array.isArray(spec.fields)) return false
  // Optional server-side enrichment (createFormsWorker `enrichers`): the hidden
  // field it reads must be one of the form's own fields.
  if (spec.enrich !== undefined && (typeof spec.enrich !== 'object' || spec.enrich === null || typeof spec.enrich.type !== 'string' ||
    !/^[a-z_]{1,40}$/.test(spec.enrich.type) || !spec.fields.some(field => field?.name === spec.enrich.cart && field.type === 'hidden'))) return false
  // Optional export to an existing Google Sheets tab (forms/sheets.js).
  if (spec.sheet !== undefined && !validSheet(spec.sheet)) return false
  // Browser rules checked again by the server (intake.js missesRequired).
  // No length cap: long show_if lists are valid author data and must not break the build.
  const text = value => value === undefined || typeof value === 'string'
  return spec.fields.every(field => field && typeof field.name === 'string' && field.name && FIELD_TYPES.includes(field.type) &&
    (field.required === undefined || typeof field.required === 'boolean') && text(field.showIf) && text(field.reqIf) && text(field.group))
}

// `sheet: { id, tab, account?, tz?, files? }` from the project, never from the visitor.
function validSheet (sheet) {
  if (!sheet || typeof sheet !== 'object' || Array.isArray(sheet)) return false
  if (Object.keys(sheet).some(key => !['id', 'tab', 'account', 'tz', 'files'].includes(key))) return false
  if (sheet.files !== undefined && !['', 'private', 'public'].includes(sheet.files)) return false
  if (typeof sheet.id !== 'string' || !/^[A-Za-z0-9_-]{20,200}$/.test(sheet.id)) return false
  // eslint-disable-next-line no-control-regex
  if (typeof sheet.tab !== 'string' || !sheet.tab || sheet.tab.length > 100 || /[\x00-\x1f\x7f]/.test(sheet.tab)) return false
  if (sheet.account !== undefined && (typeof sheet.account !== 'string' || !/^[A-Za-z0-9_.-]{0,64}$/.test(sheet.account))) return false
  if (sheet.tz !== undefined && sheet.tz !== '') {
    if (typeof sheet.tz !== 'string') return false
    try {
      Intl.DateTimeFormat('en', { timeZone: sheet.tz })
    } catch {
      return false
    }
  }
  return true
}

export function validateManifest (manifest) {
  if (!manifest || manifest.version !== MANIFEST_VERSION || typeof manifest.forms !== 'object' || typeof manifest.specs !== 'object') {
    throw new Error('forms_manifest_invalid')
  }
  // Drive folder name (Forms/<project>/<form>): plain label, never a path.
  if (manifest.project !== undefined && (typeof manifest.project !== 'string' || /[/\\\r\n]/.test(manifest.project) || manifest.project.length > 120)) {
    throw new Error('forms_manifest_invalid_project')
  }
  // GitHub repository of the CMS: the panel admits people with push access.
  if (manifest.repo !== undefined && manifest.repo !== '' && (typeof manifest.repo !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(manifest.repo))) {
    throw new Error('forms_manifest_invalid_repo')
  }
  // Public site origins (baseURL) accepted besides the Worker's own origin.
  if (manifest.origins !== undefined && (!Array.isArray(manifest.origins) || !manifest.origins.every(origin => typeof origin === 'string' && /^https?:\/\/[^/\s]+$/.test(origin)))) {
    throw new Error('forms_manifest_invalid_origins')
  }
  for (const [key, ref] of Object.entries(manifest.forms)) {
    if (!validSpec(manifest.specs[ref])) throw new Error(`forms_manifest_invalid_spec:${key}`)
  }
  return manifest
}

export function findSpec (manifest, page, id) {
  if (typeof page !== 'string' || typeof id !== 'string') return null
  const ref = Object.hasOwn(manifest.forms, formKey(page, id)) ? manifest.forms[formKey(page, id)] : null
  return ref && Object.hasOwn(manifest.specs, ref) ? manifest.specs[ref] : null
}
