import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseDocument } from 'yaml'
import { priceToMinor } from '../catalog.js'
import { CHECKOUT_SHIPPING_POLICIES, CHECKOUT_TAX_POLICIES, hasCompleteCommercialApproval, isValidCheckoutLegalVersion, isValidDestinationCountries } from '../approval.js'
import { assertTotalsPolicy } from '../totals.js'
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

    const idKey = id.toLowerCase()
    const product = byId.get(idKey) || { id, sku, active, quote, priceMinor, weightGrams, ...(dimensionsCm ? { dimensionsCm } : {}), ...(code ? { code } : {}), names: Object.create(null) }
    if (product.id !== id || product.sku !== sku || product.active !== active || product.quote !== quote || product.priceMinor !== priceMinor || product.weightGrams !== weightGrams || String(product.dimensionsCm ?? '') !== String(dimensionsCm ?? '') || (product.code ?? null) !== code) throw new Error(`${filename}: translated_commerce_fields_mismatch`)
    const language = languageOf(filename)
    if (product.names[language]) throw new Error(`${filename}: duplicate_product_language`)
    product.names[language] = title.trim()
    byId.set(idKey, product)
    const knownSku = bySku.get(sku)
    if (knownSku && knownSku !== idKey) throw new Error(`${filename}: duplicate_sku`)
    bySku.set(sku, idKey)
  }
  return [...byId.values()].filter(product => product.active).sort((a, b) => a.id.localeCompare(b.id))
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

const POLICY_KEYS = ['version', 'destinations']
const DESTINATION_KEYS = ['tax', 'shipping', 'excluded_postal_prefixes', 'tax_by_sku']
const SHIPPING_KEYS = ['amount', 'tax', 'max_weight_kg', 'max_units']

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
  if (!plainObject(tax) || Object.keys(tax).some(key => !['mode', 'rate_percent'].includes(key))) throw new Error(error)
  if (!['inclusive', 'exclusive', 'exempt'].includes(tax.mode)) throw new Error(error)
  return { mode: tax.mode, rateBps: tax.mode === 'exempt' ? 0 : decimal(tax.rate_percent, 2, error) }
}

function compileTotalsPolicy (config, currency, minorUnit) {
  const source = config.totals_policy
  if (source === undefined || source === null) return null
  const error = 'data/commerce.yml: invalid_totals_policy'
  if (!plainObject(source) || Object.keys(source).some(key => !POLICY_KEYS.includes(key)) || !plainObject(source.destinations)) throw new Error(error)
  const destinations = {}
  for (const [country, rule] of Object.entries(source.destinations)) {
    if (!plainObject(rule) || Object.keys(rule).some(key => !DESTINATION_KEYS.includes(key)) || !plainObject(rule.shipping)) throw new Error(error)
    if (Object.keys(rule.shipping).some(key => !SHIPPING_KEYS.includes(key))) throw new Error(error)
    const shipping = { amountMinor: decimal(rule.shipping.amount, minorUnit, error), tax: compileTax(rule.shipping.tax) }
    if (rule.shipping.max_weight_kg !== undefined) shipping.maxWeightGrams = decimal(rule.shipping.max_weight_kg, 3, error)
    if (rule.shipping.max_units !== undefined) shipping.maxUnits = rule.shipping.max_units
    const compiled = { tax: compileTax(rule.tax), shipping, excludedPostalPrefixes: rule.excluded_postal_prefixes ?? [] }
    if (rule.tax_by_sku !== undefined) {
      if (!plainObject(rule.tax_by_sku)) throw new Error(error)
      compiled.taxBySku = Object.fromEntries(Object.entries(rule.tax_by_sku).map(([sku, tax]) => [sku, compileTax(tax)]))
    }
    destinations[country] = compiled
  }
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
  const allowedConfigKeys = new Set(['enabled', 'functions_enabled', 'origin', 'currency', 'stock_mode', 'checkout_approved', 'checkout_legal_version', 'checkout_destination_countries', 'checkout_tax_policy', 'checkout_shipping_policy', 'totals_policy', 'notes', 'cart_quote', 'privacy_retention', 'delivery_retention_days', 'order_notices', 'invoice', 'checkout_fields', 'checkout_phone', 'checkout_tax_id', 'checkout_terms', 'checkout_terms_text', 'audience', 'admin_panel', 'order_documents', 'quotes'])
  if (Object.keys(config).some(key => !allowedConfigKeys.has(key))) throw new Error('data/commerce.yml: unknown_configuration_key')
  if (config.functions_enabled !== undefined && typeof config.functions_enabled !== 'boolean') throw new Error('data/commerce.yml: functions_enabled_must_be_boolean')
  validateNotes(config.notes)
  if (config.privacy_retention !== undefined && (!plainObject(config.privacy_retention) || Object.entries(config.privacy_retention).some(([key, value]) => !['orders', 'delivery', 'contacts'].includes(key) || typeof value !== 'string' || !value.trim()))) throw new Error('data/commerce.yml: invalid_privacy_retention')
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
  // Orders panel of the CMS (/admin/orders/): people with push access to the site
  // repository (the CMS one: data/config.yml cms_repo, else hugo.yml owner/repo).
  if (config.admin_panel !== undefined && typeof config.admin_panel !== 'boolean') throw new Error('data/commerce.yml: admin_panel_must_be_boolean')
  if (config.order_documents !== undefined && typeof config.order_documents !== 'boolean') throw new Error('data/commerce.yml: order_documents_must_be_boolean')
  if (config.order_documents && !config.admin_panel) throw new Error('data/commerce.yml: order_documents_requires_admin_panel')
  if (config.cart_quote !== undefined && typeof config.cart_quote !== 'boolean') throw new Error('data/commerce.yml: cart_quote_must_be_boolean')
  const quotes = compileQuotes(config.quotes, { cartQuote: config.cart_quote === true })
  const adminRepo = config.admin_panel ? panelRepository(root) : ''
  if (config.admin_panel && !adminRepo) throw new Error('data/commerce.yml: admin_panel_requires_repository')
  const optional = {
    ...(adminRepo ? { adminRepo } : {}),
    ...(config.order_documents ? { orderDocuments: true } : {}),
    ...(config.checkout_terms ? { termsRequired: true } : {}),
    ...(audience ? { audience } : {}),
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
