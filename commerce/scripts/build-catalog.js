import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseDocument } from 'yaml'
import { priceToMinor } from '../catalog.js'
import { CHECKOUT_SHIPPING_POLICIES, CHECKOUT_TAX_POLICIES, hasCompleteCommercialApproval, isValidCheckoutLegalVersion, isValidDestinationCountries } from '../approval.js'
import { POSTAL_CODE_FORMATS, assertTotalsPolicy } from '../totals.js'
import { compileInvoice, compileNotices, compileQuotes } from '../notices-config.js'
import { readProject } from '../../scripts/project.js'
import { encodeQr } from '../qr.js'
import { SvgError, svgToPdf } from '../svg-pdf.js'

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const SKU = /^[A-Z0-9][A-Z0-9_-]{2,63}$/

function parseYaml (text, filename) {
  const document = parseDocument(text, { uniqueKeys: true })
  if (document.errors.length) {
    const line = document.errors[0].linePos?.[0]?.line
    throw new Error(`${filename}: invalid_yaml${line ? `_line_${line}` : ''}`)
  }
  const values = document.toJS()
  if (!values || typeof values !== 'object' || Array.isArray(values) || !Array.isArray(document.contents?.items)) {
    throw new Error(`${filename}: yaml_mapping_required`)
  }
  const nodes = new Map()
  for (const pair of document.contents.items) {
    if (typeof pair.key?.value !== 'string') throw new Error(`${filename}: yaml_string_keys_required`)
    nodes.set(pair.key.value, pair.value)
  }
  return { values, nodes }
}

function readFrontMatter (filename) {
  const text = readFileSync(filename, 'utf8')
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)
  if (!match) throw new Error(`${filename}: missing_front_matter`)
  return parseYaml(match[1], filename)
}

function productFiles (directory) {
  try {
    return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
      const path = join(directory, entry.name)
      if (entry.isDirectory()) return productFiles(path)
      return entry.isFile() && entry.name.endsWith('.md') && !entry.name.startsWith('_') ? [path] : []
    }).sort()
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
}

function languageOf (filename) {
  return basename(filename).match(/\.([a-z]{2}(?:-[a-z]{2})?)\.md$/i)?.[1].toLowerCase() || 'und'
}

function buildProducts (root, currency, minorUnit) {
  const files = productFiles(resolve(root, 'content/product'))
  const byId = new Map()
  const bySku = new Map()
  for (const filename of files) {
    const parsed = readFrontMatter(filename)
    const front = parsed.values
    const id = typeof front.commerce_id === 'string' ? front.commerce_id : ''
    const sku = typeof front.sku === 'string' ? front.sku : ''
    if (!ID.test(id) || !SKU.test(sku)) throw new Error(`${filename}: commerce_id_and_unique_sku_required`)
    if (typeof front.commerce_active !== 'boolean') throw new Error(`${filename}: commerce_active_boolean_required`)
    const quote = front.commerce_quote === true
    if (front.commerce_quote !== undefined && typeof front.commerce_quote !== 'boolean') throw new Error(`${filename}: commerce_quote_boolean_required`)
    if (front.draft === true && front.commerce_active) throw new Error(`${filename}: draft_product_cannot_be_active`)
    const active = front.commerce_active && front.draft !== true
    const title = front.title
    if (typeof title !== 'string' || title.trim().length === 0 || title.length > 200) throw new Error(`${filename}: product_title_required`)
    const priceNode = parsed.nodes.get('price')
    const price = typeof front.price === 'number' ? priceNode?.source ?? front.price : front.price
    const priceMinor = quote ? null : front.price === undefined ? null : priceToMinor(price, minorUnit)
    if (active && !quote && priceMinor === null) throw new Error(`${filename}: active_product_price_required`)
    const weightNode = parsed.nodes.get('commerce_weight_kg')
    let weightGrams = null
    if (front.commerce_weight_kg !== undefined && front.commerce_weight_kg !== null && front.commerce_weight_kg !== '') {
      try {
        weightGrams = priceToMinor(typeof front.commerce_weight_kg === 'number' ? weightNode?.source ?? front.commerce_weight_kg : front.commerce_weight_kg, 3)
      } catch {
        throw new Error(`${filename}: invalid_commerce_weight_kg`)
      }
      if (weightGrams < 1 || weightGrams > 1000000) throw new Error(`${filename}: invalid_commerce_weight_kg`)
    }
    // Packed box «length × width × height» in cm (14.21): shown to the owner in quote requests.
    let dimensionsCm = null
    if (front.commerce_dimensions_cm !== undefined && front.commerce_dimensions_cm !== null && front.commerce_dimensions_cm !== '') {
      const parts = String(front.commerce_dimensions_cm).trim().split(/\s*[x×*]\s*|\s+/i)
      dimensionsCm = parts.map(part => Number(part.replace(',', '.')))
      if (dimensionsCm.length !== 3 || dimensionsCm.some(value => !Number.isFinite(value) || value <= 0 || value > 1000 || Math.round(value * 10) !== value * 10)) throw new Error(`${filename}: invalid_commerce_dimensions_cm`)
    }

    // Owner's own product code (14.33): printed on invoices with {code}; the SKU stays the identity.
    let code = null
    if (front.commerce_code !== undefined && front.commerce_code !== null && front.commerce_code !== '') {
      code = String(front.commerce_code).trim()
      if (!CODE.test(code)) throw new Error(`${filename}: invalid_commerce_code`)
    }

    // Site order (14.36): the page weight, as the owner sorts her spreadsheet. Only the
    // proforma product picker uses it; translations may differ, the first one wins.
    const position = Number.isSafeInteger(front.weight) ? front.weight : null

    const idKey = id.toLowerCase()
    const product = byId.get(idKey) || { id, sku, active, quote, priceMinor, weightGrams, ...(dimensionsCm ? { dimensionsCm } : {}), ...(code ? { code } : {}), names: Object.create(null) }
    if (product.id !== id || product.sku !== sku || product.active !== active || product.quote !== quote || product.priceMinor !== priceMinor || product.weightGrams !== weightGrams || String(product.dimensionsCm ?? '') !== String(dimensionsCm ?? '') || (product.code ?? null) !== code) throw new Error(`${filename}: translated_commerce_fields_mismatch`)
    const language = languageOf(filename)
    if (product.names[language]) throw new Error(`${filename}: duplicate_product_language`)
    product.names[language] = title.trim()
    if (position !== null && product.position === undefined) product.position = position
    byId.set(idKey, product)
    const knownSku = bySku.get(sku)
    if (knownSku && knownSku !== idKey) throw new Error(`${filename}: duplicate_sku`)
    bySku.set(sku, idKey)
  }
  return [...byId.values()].filter(product => product.active).sort((a, b) => a.id.localeCompare(b.id))
}

const QUOTE_SETTINGS_KEYS = ['enabled', 'when', 'blocked', 'fields', 'contact_url', 'intro']
const QUOTE_WHEN_KEYS = ['always', 'units_over', 'weight_over_kg', 'postal_prefixes']
const QUOTE_FIELD_KEYS = ['phone', 'address', 'locality', 'comments']

// Cart quote request settings (14.35), edited in the CMS. Validated here so a bad save stops the
// build with a clear message instead of a broken form.
function readQuoteSettings (root) {
  const path = resolve(root, 'data/commerce_quote.yml')
  let text
  try {
    text = readFileSync(path, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return {}
    throw error
  }
  // An empty or comments-only file (the CMS can leave one) means defaults.
  if (!text.split('\n').some(line => line.trim() && !line.trim().startsWith('#'))) return {}
  const values = parseYaml(text, path).values
  if (values === null || values === undefined) return {}
  const error = message => { throw new Error(`data/commerce_quote.yml: ${message}`) }
  if (!plainObject(values) || Object.keys(values).some(key => !QUOTE_SETTINGS_KEYS.includes(key))) error('unknown_key')
  for (const key of ['enabled', 'blocked']) if (values[key] !== undefined && values[key] !== null && typeof values[key] !== 'boolean') error(`${key}_must_be_boolean`)
  const when = values.when ?? {}
  if (!plainObject(when) || Object.keys(when).some(key => !QUOTE_WHEN_KEYS.includes(key))) error('invalid_when')
  if (when.always !== undefined && when.always !== null && typeof when.always !== 'boolean') error('invalid_when_always')
  if (when.units_over !== undefined && when.units_over !== null && !(Number.isSafeInteger(when.units_over) && when.units_over >= 0)) error('invalid_when_units_over')
  if (when.weight_over_kg !== undefined && when.weight_over_kg !== null && !(typeof when.weight_over_kg === 'number' && when.weight_over_kg >= 0)) error('invalid_when_weight_over_kg')
  if (when.postal_prefixes !== undefined && when.postal_prefixes !== null && !(Array.isArray(when.postal_prefixes) && when.postal_prefixes.every(prefix => typeof prefix === 'string' && /^[0-9A-Z]{1,8}$/i.test(prefix)))) error('invalid_when_postal_prefixes')
  const fields = values.fields ?? {}
  if (!plainObject(fields) || Object.entries(fields).some(([key, value]) => !QUOTE_FIELD_KEYS.includes(key) || !['required', 'optional', 'hidden', null, undefined].includes(value))) error('invalid_fields')
  if (values.contact_url !== undefined && values.contact_url !== null && (typeof values.contact_url !== 'string' || !/^(\/|#|https:\/\/)/.test(values.contact_url))) error('invalid_contact_url')
  return values
}

function readCommerceConfig (root) {
  const path = resolve(root, 'data/commerce.yml')
  try {
    return parseYaml(readFileSync(path, 'utf8'), path).values
  } catch (error) {
    if (error.code === 'ENOENT') return { enabled: false }
    throw error
  }
}

const POLICY_KEYS = ['version', 'destinations', 'default_country']
const DESTINATION_KEYS = ['tax', 'shipping', 'excluded_postal_prefixes', 'tax_by_sku', 'zones']
const ZONE_KEYS = ['name', 'postal_prefixes', 'tax', 'shipping', 'tax_by_sku']
const SHIPPING_KEYS = ['amount', 'tax', 'max_weight_kg', 'max_units', 'weight_tiers']
const WEIGHT_TIER_KEYS = ['up_to_kg', 'amount']

function plainObject (value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function decimal (value, scale, error) {
  if (typeof value !== 'string' && typeof value !== 'number') throw new Error(error)
  try {
    return priceToMinor(value, scale)
  } catch {
    throw new Error(error)
  }
}

// CMS-friendly YAML (percentages, decimal amounts and kilograms) compiled to the
// exact integer policy that totals.js validates. Unknown keys are rejected.
function compileTax (tax) {
  const error = 'data/commerce.yml: invalid_totals_policy_tax'
  if (!plainObject(tax) || Object.keys(tax).some(key => !['mode', 'rate_percent', 'remove_included_percent'].includes(key))) throw new Error(error)
  if (!['inclusive', 'exclusive', 'exempt'].includes(tax.mode)) throw new Error(error)
  const compiled = { mode: tax.mode, rateBps: tax.mode === 'exempt' ? 0 : decimal(tax.rate_percent, 2, error) }
  // 14.35: take out of the catalog price the tax it already includes (prices with VAT sold without VAT).
  if (tax.remove_included_percent !== undefined) compiled.removeIncludedBps = decimal(tax.remove_included_percent, 2, error)
  return compiled
}

function compileShipping (source, minorUnit, error) {
  if (!plainObject(source) || Object.keys(source).some(key => !SHIPPING_KEYS.includes(key))) throw new Error(error)
  const shipping = { tax: compileTax(source.tax) }
  // 14.39: weight tiers ({ up_to_kg, amount }, lightest first) instead of one flat amount.
  // An empty list (the CMS saves one) means none.
  const tiers = Array.isArray(source.weight_tiers) && source.weight_tiers.length === 0 ? undefined : source.weight_tiers
  if (tiers !== undefined && tiers !== null) {
    if (source.amount !== undefined || source.max_weight_kg !== undefined) throw new Error(`${error}_weight_tiers_replace_amount`)
    if (!Array.isArray(tiers) || tiers.some(tier => !plainObject(tier) || Object.keys(tier).some(key => !WEIGHT_TIER_KEYS.includes(key)))) throw new Error(`${error}_weight_tiers`)
    shipping.weightTiers = tiers.map(tier => ({ maxWeightGrams: decimal(tier.up_to_kg, 3, `${error}_weight_tiers`), amountMinor: decimal(tier.amount, minorUnit, `${error}_weight_tiers`) }))
    if (shipping.weightTiers.some((tier, index) => index > 0 && tier.maxWeightGrams <= shipping.weightTiers[index - 1].maxWeightGrams)) throw new Error(`${error}_weight_tiers_order`)
  } else shipping.amountMinor = decimal(source.amount, minorUnit, error)
  if (source.max_weight_kg !== undefined) shipping.maxWeightGrams = decimal(source.max_weight_kg, 3, error)
  if (source.max_units !== undefined) shipping.maxUnits = source.max_units
  return shipping
}

function compileTaxBySku (source, error) {
  if (!plainObject(source)) throw new Error(error)
  return Object.fromEntries(Object.entries(source).map(([sku, tax]) => [sku, compileTax(tax)]))
}

// 14.35: postal zones inside a country (e.g. Canarias, Ceuta and Melilla) with their own tax and shipping.
function compileZones (source, minorUnit, error) {
  if (!Array.isArray(source)) throw new Error(error)
  return source.map(zone => {
    if (!plainObject(zone) || Object.keys(zone).some(key => !ZONE_KEYS.includes(key))) throw new Error(error)
    const compiled = {
      name: zone.name,
      postalPrefixes: zone.postal_prefixes,
      tax: compileTax(zone.tax),
      shipping: compileShipping(zone.shipping, minorUnit, error)
    }
    if (zone.tax_by_sku !== undefined) compiled.taxBySku = compileTaxBySku(zone.tax_by_sku, error)
    return compiled
  })
}

function compileTotalsPolicy (config, currency, minorUnit) {
  const source = config.totals_policy
  if (source === undefined || source === null) return null
  const error = 'data/commerce.yml: invalid_totals_policy'
  if (!plainObject(source) || Object.keys(source).some(key => !POLICY_KEYS.includes(key)) || !plainObject(source.destinations)) throw new Error(error)
  const destinations = {}
  for (const [country, rule] of Object.entries(source.destinations)) {
    if (!plainObject(rule) || Object.keys(rule).some(key => !DESTINATION_KEYS.includes(key))) throw new Error(error)
    // A country is sellable only with a known postal-code format (the 27 EU countries since 14.39).
    if (!Object.hasOwn(POSTAL_CODE_FORMATS, country)) throw new Error(`${error}_country_not_supported_${country}`)
    const shipping = compileShipping(rule.shipping, minorUnit, error)
    const compiled = { tax: compileTax(rule.tax), shipping, excludedPostalPrefixes: rule.excluded_postal_prefixes ?? [] }
    if (rule.tax_by_sku !== undefined) compiled.taxBySku = compileTaxBySku(rule.tax_by_sku, error)
    // An empty list (the CMS saves one) means no zones.
    if (rule.zones !== undefined && rule.zones !== null && !(Array.isArray(rule.zones) && rule.zones.length === 0)) compiled.zones = compileZones(rule.zones, minorUnit, error)
    destinations[country] = compiled
  }
  // 14.39: the country the cart offers first (the storefront template reads it; not compiled).
  if (source.default_country !== undefined && source.default_country !== null && !Object.hasOwn(destinations, source.default_country)) throw new Error(`${error}_default_country`)
  const policy = { schemaVersion: 2, version: source.version, currency, minorUnit, destinations }
  try {
    return assertTotalsPolicy(policy)
  } catch {
    throw new Error(error)
  }
}

function buildCheckoutApproval (config, totalsPolicy = null) {
  if (config.checkout_approved !== undefined && typeof config.checkout_approved !== 'boolean') throw new Error('data/commerce.yml: checkout_approved_must_be_boolean')
  const checkout = {
    approved: config.checkout_approved === true,
    legalVersion: config.checkout_legal_version ?? null,
    destinationCountries: config.checkout_destination_countries ?? [],
    taxPolicy: config.checkout_tax_policy ?? null,
    shippingPolicy: config.checkout_shipping_policy ?? null
  }
  if (totalsPolicy) {
    // Sellable countries come from the totals policy; an explicit list must match it.
    const policyCountries = Object.keys(totalsPolicy.destinations).sort()
    if (config.checkout_destination_countries !== undefined) {
      const declared = Array.isArray(config.checkout_destination_countries) ? [...config.checkout_destination_countries].sort() : null
      if (!declared || declared.length !== policyCountries.length || declared.some((country, index) => country !== policyCountries[index])) throw new Error('data/commerce.yml: destination_countries_must_match_totals_policy')
    }
    checkout.destinationCountries = policyCountries
    checkout.totalsPolicy = totalsPolicy
  }
  // Days after an order closes before its delivery address and contact are erased.
  if (config.delivery_retention_days !== undefined) {
    if (!Number.isSafeInteger(config.delivery_retention_days) || config.delivery_retention_days < 30 || config.delivery_retention_days > 3650) throw new Error('data/commerce.yml: invalid_delivery_retention_days')
    checkout.deliveryRetentionDays = config.delivery_retention_days
  }
  if (checkout.legalVersion !== null && !isValidCheckoutLegalVersion(checkout.legalVersion)) throw new Error('data/commerce.yml: invalid_checkout_legal_version')
  if (!isValidDestinationCountries(checkout.destinationCountries)) throw new Error('data/commerce.yml: invalid_checkout_destination_countries')
  if (checkout.taxPolicy !== null && !CHECKOUT_TAX_POLICIES.includes(checkout.taxPolicy)) throw new Error('data/commerce.yml: invalid_checkout_tax_policy')
  if (checkout.shippingPolicy !== null && !CHECKOUT_SHIPPING_POLICIES.includes(checkout.shippingPolicy)) throw new Error('data/commerce.yml: invalid_checkout_shipping_policy')
  if (checkout.approved && !hasCompleteCommercialApproval(checkout)) throw new Error('data/commerce.yml: checkout_approval_details_required')
  return checkout
}

// The manifest records the consumer's installed engine; fall back to the executing one.
function enginePackage (root) {
  const installed = ['core', 'themes/sansoul'].map(path => resolve(root, path, 'package.json')).find(file => existsSync(file))
  return installed || fileURLToPath(new URL('../../package.json', import.meta.url))
}

// Display-only notes: `notes.product|cart` as a string or a map of language to string.
function validateNotes (notes) {
  if (notes === undefined || notes === null) return
  const error = 'data/commerce.yml: invalid_notes'
  if (!plainObject(notes) || Object.keys(notes).some(key => !['product', 'cart'].includes(key))) throw new Error(error)
  for (const value of Object.values(notes)) {
    const texts = plainObject(value) ? Object.values(value) : [value]
    if (!texts.length || texts.some(text => typeof text !== 'string' || !text.trim() || text.length > 1000)) throw new Error(error)
  }
}

// Stripe allows three custom fields per Checkout Session.
const CHECKOUT_FIELDS = ['recipient_phone', 'delivery_notes']
const CODE = /^[\p{L}\p{N}][\p{L}\p{N} ._+\/-]{0,39}$/u

function panelRepository (root) {
  const repo = /^[\w.-]+\/[\w.-]+$/
  try {
    const cms = String(parseYaml(readFileSync(resolve(root, 'data/config.yml'), 'utf8'), 'data/config.yml').values.cms_repo || '')
    if (repo.test(cms)) return cms
  } catch {}
  try {
    const project = readProject(root)
    return repo.test(`${project.owner}/${project.repo}`) ? `${project.owner}/${project.repo}` : ''
  } catch {
    return ''
  }
}

function localizedText (value, error) {
  const entries = typeof value === 'string' ? [value] : plainObject(value) ? Object.values(value) : []
  if (!entries.length || entries.some(text => typeof text !== 'string' || !text.trim() || text.length > 500)) throw new Error(error)
}

function compileAudience (source) {
  if (source === undefined || source === null) return null
  const error = 'data/commerce.yml: invalid_audience'
  if (!plainObject(source) || Object.keys(source).some(key => !['enabled', 'customers', 'consent_version', 'consent_text', 'provider', 'brevo_list_id'].includes(key)) || typeof source.enabled !== 'boolean') throw new Error(error)
  if (!source.enabled) return null
  if (source.customers !== undefined && typeof source.customers !== 'boolean') throw new Error(error)
  // `provider` feeds the privacy text; `brevo_list_id` (with the BREVO_API_KEY secret) turns on the Brevo contact sync.
  if (source.provider !== undefined && (typeof source.provider !== 'string' || !source.provider.trim() || source.provider.length > 200)) throw new Error(`${error}_provider`)
  if (!isValidCheckoutLegalVersion(source.consent_version)) throw new Error(`${error}_consent_version`)
  // The text of the box is the proof of what was accepted: it is mandatory and versioned.
  localizedText(source.consent_text, `${error}_consent_text`)
  if (source.brevo_list_id !== undefined && (!Number.isInteger(source.brevo_list_id) || source.brevo_list_id < 1)) throw new Error(`${error}_brevo_list_id`)
  return { customers: source.customers === true, version: source.consent_version, ...(source.brevo_list_id ? { brevoListId: source.brevo_list_id } : {}) }
}

// Recovery of unfinished checkouts (14.37): an optional email box in the cart, a
// versioned consent and one reminder with Stripe's recovery link when the session
// expires unpaid. Stripe's own promotions consent is US-only, so the engine asks.
const RECOVERY_KEYS = ['enabled', 'consent_version', 'consent_text', 'expires_after_minutes', 'delay_minutes', 'retention_days']
function compileRecovery (source) {
  if (source === undefined || source === null) return null
  const error = 'data/commerce.yml: invalid_abandoned_recovery'
  if (!plainObject(source) || Object.keys(source).some(key => !RECOVERY_KEYS.includes(key)) || typeof source.enabled !== 'boolean') throw new Error(error)
  if (!source.enabled) return null
  if (!isValidCheckoutLegalVersion(source.consent_version)) throw new Error(`${error}_consent_version`)
  if (source.consent_text !== undefined) localizedText(source.consent_text, `${error}_consent_text`)
  const integer = (key, min, max) => {
    const value = source[key]
    if (value === undefined) return undefined
    if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${error}_${key}_${min}_${max}`)
    return value
  }
  // Stripe accepts 30 minutes to 24 hours; without the key Stripe's default (24 h) stays.
  const minutes = integer('expires_after_minutes', 30, 1440)
  const delay = integer('delay_minutes', 0, 10080) ?? 0
  const retention = integer('retention_days', 7, 365) ?? 30
  return { version: source.consent_version, ...(minutes ? { expiresAfterSeconds: minutes * 60 } : {}), delaySeconds: delay * 60, retentionDays: retention }
}

// Logo and QR of the PDFs (14.21) as precompiled vectors: the Worker draws them
// without reading files or encoding anything at request time.
function invoiceBranding (root, source, origin) {
  const result = {}
  if (source.logo) {
    const path = source.logo === true ? 'uploads/base/logo.svg' : source.logo
    const file = resolve(root, path)
    if (!existsSync(file)) throw new Error(`data/commerce.yml: invoice_logo_not_found (${path})`)
    try {
      result.logo = svgToPdf(readFileSync(file, 'utf8'))
    } catch (error) {
      if (error instanceof SvgError) throw new Error(`data/commerce.yml: invoice_logo_${error.message} (${path})`)
      throw error
    }
  }
  if (source.qr) {
    const text = source.qr === true ? origin : source.qr
    if (typeof text !== 'string' || !text.startsWith('https://')) throw new Error('data/commerce.yml: invoice_qr_requires_origin')
    result.qr = { text, modules: encodeQr(text).map(row => row.map(dark => dark ? 1 : 0).join('')) }
  }
  return result
}

function makeCatalog (root) {
  const theme = JSON.parse(readFileSync(enginePackage(root), 'utf8'))
  const config = readCommerceConfig(root)
  const allowedConfigKeys = new Set(['enabled', 'functions_enabled', 'origin', 'currency', 'stock_mode', 'checkout_approved', 'checkout_legal_version', 'checkout_destination_countries', 'checkout_tax_policy', 'checkout_shipping_policy', 'totals_policy', 'notes', 'cart_quote', 'privacy_retention', 'delivery_retention_days', 'order_notices', 'invoice', 'checkout_fields', 'checkout_phone', 'checkout_tax_id', 'checkout_terms', 'checkout_terms_text', 'audience', 'admin_panel', 'order_documents', 'quotes', 'abandoned_recovery'])
  if (Object.keys(config).some(key => !allowedConfigKeys.has(key))) throw new Error('data/commerce.yml: unknown_configuration_key')
  if (config.functions_enabled !== undefined && typeof config.functions_enabled !== 'boolean') throw new Error('data/commerce.yml: functions_enabled_must_be_boolean')
  validateNotes(config.notes)
  if (config.privacy_retention !== undefined && (!plainObject(config.privacy_retention) || Object.entries(config.privacy_retention).some(([key, value]) => !['orders', 'delivery', 'contacts', 'recovery'].includes(key) || typeof value !== 'string' || !value.trim()))) throw new Error('data/commerce.yml: invalid_privacy_retention')
  const functionsEnabled = config.functions_enabled ?? (config.enabled === true)
  const invoice = compileInvoice(config.invoice)
  if (invoice) Object.assign(invoice, invoiceBranding(root, config.invoice, config.origin))
  const notices = compileNotices(config.order_notices, invoice)
  // Stripe Checkout extras: delivery custom fields and the company tax ID (on by
  // default when the shop invoices). Absent from the catalog when unused.
  const fields = config.checkout_fields ?? []
  if (!Array.isArray(fields) || fields.some(field => !CHECKOUT_FIELDS.includes(field)) || new Set(fields).size !== fields.length || fields.length > 3) throw new Error(`data/commerce.yml: checkout_fields_subset_of_${CHECKOUT_FIELDS.join('|')}`)
  if (config.checkout_tax_id !== undefined && typeof config.checkout_tax_id !== 'boolean') throw new Error('data/commerce.yml: checkout_tax_id_must_be_boolean')
  const taxIdCollection = config.checkout_tax_id ?? Boolean(invoice)
  // Buyer phone required on Stripe's page and in the quote form (14.33), for the courier.
  if (config.checkout_phone !== undefined && typeof config.checkout_phone !== 'boolean') throw new Error('data/commerce.yml: checkout_phone_must_be_boolean')
  // Terms checkbox (proof of acceptance with the legal version) and audience (contacts
  // with an optional promotions consent). Both opt-in; texts are rendered by the theme.
  if (config.checkout_terms !== undefined && typeof config.checkout_terms !== 'boolean') throw new Error('data/commerce.yml: checkout_terms_must_be_boolean')
  if (config.checkout_terms && !isValidCheckoutLegalVersion(config.checkout_legal_version)) throw new Error('data/commerce.yml: checkout_terms_requires_checkout_legal_version')
  const audience = compileAudience(config.audience)
  const recovery = compileRecovery(config.abandoned_recovery)
  // Orders panel of the CMS (/admin/orders/): people with push access to the site
  // repository (the CMS one: data/config.yml cms_repo, else hugo.yml owner/repo).
  if (config.admin_panel !== undefined && typeof config.admin_panel !== 'boolean') throw new Error('data/commerce.yml: admin_panel_must_be_boolean')
  if (config.order_documents !== undefined && typeof config.order_documents !== 'boolean') throw new Error('data/commerce.yml: order_documents_must_be_boolean')
  if (config.order_documents && !config.admin_panel) throw new Error('data/commerce.yml: order_documents_requires_admin_panel')
  if (config.cart_quote !== undefined && typeof config.cart_quote !== 'boolean') throw new Error('data/commerce.yml: cart_quote_must_be_boolean')
  // data/commerce_quote.yml (CMS, 14.35) wins over the older cart_quote when it says enabled.
  const quoteSettings = readQuoteSettings(root)
  const cartQuote = typeof quoteSettings.enabled === 'boolean' ? quoteSettings.enabled : config.cart_quote === true
  const quotes = compileQuotes(config.quotes, { cartQuote })
  const adminRepo = config.admin_panel ? panelRepository(root) : ''
  if (config.admin_panel && !adminRepo) throw new Error('data/commerce.yml: admin_panel_requires_repository')
  const optional = {
    ...(adminRepo ? { adminRepo } : {}),
    ...(config.order_documents ? { orderDocuments: true } : {}),
    ...(config.checkout_terms ? { termsRequired: true } : {}),
    ...(audience ? { audience } : {}),
    ...(recovery ? { recovery } : {}),
    ...(quotes ? { quotes } : {}),
    ...(invoice ? { invoice } : {}),
    ...(notices ? { notices } : {}),
    ...(fields.length ? { checkoutFields: fields } : {}),
    ...(taxIdCollection ? { taxIdCollection: true } : {}),
    ...(config.checkout_phone ? { phoneRequired: true } : {})
  }
  if (config.enabled !== true) {
    const checkout = buildCheckoutApproval(config)
    if (config.enabled !== undefined && config.enabled !== false) throw new Error('data/commerce.yml: enabled_must_be_boolean')
    if (checkout.approved) throw new Error('data/commerce.yml: checkout_requires_commerce_enabled')
    const disabled = {
      schemaVersion: 2,
      enabled: false,
      functionsEnabled,
      checkout,
      themeVersion: theme.version,
      origin: 'https://example.invalid',
      currency: 'eur',
      minorUnit: 2,
      stockMode: 'made_to_order',
      products: [],
      ...optional
    }
    return { ...disabled, release: createHash('sha256').update(JSON.stringify(disabled)).digest('hex') }
  }

  if (typeof config.origin !== 'string' || typeof config.currency !== 'string' || typeof config.stock_mode !== 'string') throw new Error('data/commerce.yml: origin_currency_stock_mode_required')
  let origin
  try {
    origin = new URL(config.origin)
  } catch {
    throw new Error('data/commerce.yml: invalid_origin')
  }
  if (origin.protocol !== 'https:' || origin.origin !== config.origin || origin.username || origin.password) throw new Error('data/commerce.yml: https_origin_required')
  if (!['made_to_order', 'finite'].includes(config.stock_mode)) throw new Error('data/commerce.yml: invalid_stock_mode')
  const currency = config.currency.toLowerCase()
  if (!/^[a-z]{3}$/.test(currency)) throw new Error('data/commerce.yml: invalid_currency')
  let minorUnit
  try {
    minorUnit = new Intl.NumberFormat('en', { style: 'currency', currency: currency.toUpperCase() }).resolvedOptions().maximumFractionDigits
  } catch {
    throw new Error('data/commerce.yml: invalid_currency')
  }
  const checkout = buildCheckoutApproval(config, compileTotalsPolicy(config, currency, minorUnit))
  const products = buildProducts(root, currency, minorUnit)
  const base = {
    schemaVersion: 2,
    enabled: true,
    functionsEnabled,
    checkout,
    themeVersion: theme.version,
    origin: origin.origin,
    currency,
    minorUnit,
    stockMode: config.stock_mode,
    products,
    ...optional
  }
  return { ...base, release: createHash('sha256').update(JSON.stringify(base)).digest('hex') }
}

export function buildCatalog (root = process.cwd()) {
  const routesDirectory = resolve(root, 'functions/api/commerce')
  const functionRoot = resolve(root, 'functions')
  if (!filesExist(functionRoot) || !readdirSync(functionRoot, { withFileTypes: true }).some(entry => entry.isDirectory() && entry.name === 'api')) return null
  if (!filesExist(routesDirectory)) throw new Error('functions/api/commerce adapters are missing')
  const catalog = makeCatalog(root)
  const generatedDirectory = resolve(root, 'functions/_commerce')
  mkdirSync(generatedDirectory, { recursive: true })
  mkdirSync(resolve(root, 'public'), { recursive: true })
  const json = JSON.stringify(catalog).replace(/\$/g, '\\u0024').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
  writeFileSync(join(generatedDirectory, 'catalog.generated.js'), `export const catalog = JSON.parse('${json}')\n`)
  const routes = catalog.functionsEnabled
    ? { version: 1, include: ['/api/commerce/*'], exclude: [] }
    : { version: 1, include: ['/'], exclude: ['/'] }
  writeFileSync(resolve(root, 'public/_routes.json'), `${JSON.stringify(routes, null, 2)}\n`)
  return catalog
}

function filesExist (directory) {
  try {
    return readdirSync(directory).length > 0
  } catch (error) {
    if (error.code === 'ENOENT') return false
    throw error
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const catalog = buildCatalog()
    if (catalog) process.stdout.write(`Commerce catalog ${catalog.enabled ? catalog.release : 'disabled'}\n`)
  } catch (error) {
    process.stderr.write(`Commerce catalog build failed: ${error.message}\n`)
    process.exitCode = 1
  }
}
