// Quotes tab of the orders panel (14.11): cart quote requests (core/forms) and the
// proformas made from them. The editor prefills lines from the request's cart
// summary (by SKU against the catalog) and its contact fields; the Worker computes
// the authoritative totals on save. Amounts are integers in minor units.

const TEXT = {
  es: {
    requests: 'Solicitudes pendientes',
    proformas: 'Proformas',
    noRequests: 'No hay solicitudes de presupuesto pendientes.',
    noQuotes: 'Todavía no hay proformas.',
    prepare: 'Preparar proforma',
    blank: 'Proforma sin solicitud',
    colDate: 'Fecha',
    colCustomer: 'Cliente',
    colReference: 'Nº',
    colTotal: 'Total',
    colStatus: 'Estado',
    status: { draft: 'Borrador', sent: 'Enviada', paid: 'Pagada', cancelled: 'Cancelada', expired: 'Caducada' },
    method: { card: 'tarjeta', transfer: 'transferencia' },
    newQuote: 'Nueva proforma',
    request: 'Solicitud',
    customer: 'Cliente',
    name: 'Nombre',
    email: 'Correo',
    phone: 'Teléfono',
    country: 'País',
    postal: 'Código postal',
    line1: 'Dirección',
    line2: 'Dirección (2.ª línea)',
    locality: 'Localidad',
    region: 'Provincia',
    business: 'Razón social (si factura a empresa)',
    taxId: 'NIF/CIF',
    addressHint: 'La dirección completa solo hace falta para marcar un pago por transferencia: con tarjeta la pide Stripe.',
    lines: 'Líneas',
    product: 'Producto',
    other: 'Concepto libre (sin producto)',
    freeLine: 'Concepto libre',
    freePlaceholder: 'p. ej. Modificación de modelos',
    addFree: 'Añadir concepto libre',
    freeHint: 'Concepto libre: un servicio o trabajo que no está en el catálogo (estudio, diseño, modificación de modelos…). Escribe el concepto, la cantidad y el precio; lleva el IVA que elijas abajo para toda la proforma.',
    searchProduct: 'Buscar por nombre o código',
    noMatches: 'Ningún producto coincide.',
    sortProducts: 'Ordenar productos',
    sortName: 'Por nombre (A-Z)',
    sortExcel: 'Orden del catálogo',
    sortCode: 'Por código',
    line: n => `línea ${n}`,
    noName: 'Sin nombre',
    draftHint: 'Puedes guardar el borrador a medias. Para enviarlo, ver el PDF o marcar la transferencia hacen falta nombre, correo y al menos una línea con concepto y cantidad.',
    description: 'Concepto',
    quantity: 'Cant.',
    unit: 'Precio',
    amount: 'Importe',
    totalWeight: 'Peso total',
    weightMissing: n => `sin contar ${n} ${n === 1 ? 'línea' : 'líneas'} sin peso`,
    addLine: 'Añadir producto',
    removeLine: 'Quitar línea',
    shipping: 'Portes',
    discount: 'Descuento',
    discountAmount: 'Importe (€)',
    discountPercent: 'Porcentaje (%)',
    tax: 'IVA',
    taxStandard: rate => `IVA ${rate} %`,
    taxExempt: 'Exento de IVA',
    exemptHint: 'Canarias, Ceuta, Melilla y fuera de la UE suelen ir sin IVA. Confírmalo con tu asesoría.',
    exemptNetHint: rate => `Sin IVA, los productos del catálogo pasan a su precio sin el ${rate} % (22,90 € → 18,93 €); portes, conceptos libres y descuento van tal cual los escribas.`,
    delivery: 'Plazo de envío',
    deliveryPlaceholder: 'p. ej. 7-10 días laborables',
    validity: 'Validez (días)',
    note: 'Nota para el cliente (opcional)',
    invoice: 'Enviar la factura al cliente cuando pague',
    subtotal: 'Subtotal',
    total: 'Total',
    taxIncluded: 'IVA incluido',
    save: 'Guardar',
    saved: 'Guardado.',
    pdf: 'Ver PDF',
    send: 'Enviar al cliente',
    resend: 'Reenviar al cliente',
    sendConfirm: email => `Se enviará la proforma a ${email} desde el correo de la tienda. ¿Seguir?`,
    sentOk: email => `Proforma enviada a ${email}.`,
    transfer: 'Marcar pagado por transferencia',
    transferConfirm: 'Se creará el pedido como pagado por transferencia y se emitirá la factura. ¿Seguir?',
    transferOk: 'Pedido creado y pagado. Lo tienes en la pestaña Pedidos.',
    cancel: 'Cancelar presupuesto',
    cancelConfirm: 'El enlace de pago dejará de funcionar. ¿Cancelar?',
    noPayment: 'El correo no llevará forma de pago: los cobros con tarjeta están cerrados y no hay IBAN configurado. El cliente tendrá que responder al correo.',
    cardOff: 'Pago con tarjeta: cerrado ahora (el correo no llevará botón de pago).',
    editedAfterSend: 'Has cambiado una proforma enviada: el enlace anterior ya no sirve. Vuelve a enviarla.',
    locked: 'Esta proforma ya no se puede cambiar.',
    linkedOrder: status => `Pedido del pago: ${status}`,
    sentAt: 'Enviada',
    validUntil: 'Válida hasta',
    errors: {
      invalid_quote_email: 'Revisa el correo del cliente.',
      invalid_quote_country: 'Elige el país.',
      invalid_quote_lines: 'Revisa las líneas: cada una necesita concepto, cantidad (1-999) y precio.',
      invalid_quote_discount: 'Revisa el descuento.',
      invalid_quote: 'Revisa este dato:',
      invalid_quote_amount: 'Revisa el importe (solo números, p. ej. 12,50):',
      invalid_quote_validity: 'La validez va de 1 a 90 días.',
      quote_incomplete: 'Falta completar o no es válido:',
      quote_address_required: 'Para marcar la transferencia completa dirección, localidad y código postal del cliente.',
      invalid_postal_code: 'El código postal no es válido para ese país.',
      quote_exists: 'Esa solicitud ya tiene proforma.',
      quote_locked: 'Esta proforma ya no se puede cambiar.',
      quote_changed: 'La proforma ha cambiado en otra pestaña. Actualiza y vuelve a intentarlo.',
      quote_payment_received: 'El cliente ya ha pagado esta proforma con tarjeta. Actualiza la lista: no la cambies, no la reenvíes ni la marques como transferencia.',
      quote_payment_processing: 'El cliente ya ha pagado y su banco lo está procesando. Espera a que se confirme antes de tocar esta proforma.',
      quote_payment_unknown: 'No hemos podido comprobar en Stripe si el cliente tiene un pago abierto. No se ha cambiado nada: vuelve a intentarlo en unos minutos.',
      quote_total_too_large: 'El importe es demasiado alto.',
      quotes_disabled: 'Esta tienda no tiene activadas las proformas.',
      invoice_not_configured: 'Falta configurar la facturación (invoice) en la tienda.'
    }
  },
  en: {
    requests: 'Pending requests',
    proformas: 'Pro formas',
    noRequests: 'No pending quote requests.',
    noQuotes: 'No pro formas yet.',
    prepare: 'Prepare pro forma',
    blank: 'Pro forma without a request',
    colDate: 'Date',
    colCustomer: 'Customer',
    colReference: 'No.',
    colTotal: 'Total',
    colStatus: 'Status',
    status: { draft: 'Draft', sent: 'Sent', paid: 'Paid', cancelled: 'Cancelled', expired: 'Expired' },
    method: { card: 'card', transfer: 'transfer' },
    newQuote: 'New pro forma',
    request: 'Request',
    customer: 'Customer',
    name: 'Name',
    email: 'Email',
    phone: 'Phone',
    country: 'Country',
    postal: 'Postal code',
    line1: 'Address',
    line2: 'Address (line 2)',
    locality: 'City',
    region: 'Region',
    business: 'Company name (for company invoices)',
    taxId: 'Tax ID',
    addressHint: 'The full address is only needed to mark a bank transfer: card payments collect it on Stripe.',
    lines: 'Lines',
    product: 'Product',
    other: 'Free item (no product)',
    freeLine: 'Free item',
    freePlaceholder: 'e.g. Model changes',
    addFree: 'Add free item',
    freeHint: 'Free item: a service or job that is not in the catalog (study, design, model changes…). Type the description, quantity and price; it takes the VAT chosen below for the whole pro forma.',
    searchProduct: 'Search by name or code',
    noMatches: 'No product matches.',
    sortProducts: 'Sort products',
    sortName: 'By name (A-Z)',
    sortExcel: 'Catalog order',
    sortCode: 'By code',
    line: n => `line ${n}`,
    noName: 'No name',
    draftHint: 'You can save a half-done draft. To send it, view the PDF or mark the transfer it needs name, email and at least one line with description and quantity.',
    description: 'Description',
    quantity: 'Qty',
    unit: 'Price',
    amount: 'Amount',
    totalWeight: 'Total weight',
    weightMissing: n => `not counting ${n} ${n === 1 ? 'line' : 'lines'} without weight`,
    addLine: 'Add product',
    removeLine: 'Remove line',
    shipping: 'Shipping',
    discount: 'Discount',
    discountAmount: 'Amount',
    discountPercent: 'Percent (%)',
    tax: 'VAT',
    taxStandard: rate => `VAT ${rate} %`,
    taxExempt: 'VAT exempt',
    exemptHint: 'Canary Islands, Ceuta, Melilla and outside the EU usually go without VAT. Check with your accountant.',
    exemptNetHint: rate => `Without VAT, catalog products take their price without the ${rate} % (22.90 € → 18.93 €); shipping, free items and discount stay as you type them.`,
    delivery: 'Delivery time',
    deliveryPlaceholder: 'e.g. 7-10 working days',
    validity: 'Valid for (days)',
    note: 'Note for the customer (optional)',
    invoice: 'Send the invoice to the customer when they pay',
    subtotal: 'Subtotal',
    total: 'Total',
    taxIncluded: 'VAT included',
    save: 'Save',
    saved: 'Saved.',
    pdf: 'View PDF',
    send: 'Send to customer',
    resend: 'Send again',
    sendConfirm: email => `The pro forma will be emailed to ${email} from the shop address. Continue?`,
    sentOk: email => `Pro forma sent to ${email}.`,
    transfer: 'Mark paid by bank transfer',
    transferConfirm: 'The order will be created as paid by transfer and the invoice issued. Continue?',
    transferOk: 'Order created and paid. It is in the Orders tab.',
    cancel: 'Cancel quote',
    cancelConfirm: 'The payment link will stop working. Cancel?',
    noPayment: 'The email will carry no payment method: card payments are closed and no IBAN is configured. The customer will have to reply.',
    cardOff: 'Card payment: closed right now (the email will have no pay button).',
    editedAfterSend: 'You changed a sent pro forma: the previous link no longer works. Send it again.',
    locked: 'This pro forma can no longer be changed.',
    linkedOrder: status => `Payment order: ${status}`,
    sentAt: 'Sent',
    validUntil: 'Valid until',
    errors: {
      invalid_quote_email: 'Check the customer email.',
      invalid_quote_country: 'Choose the country.',
      invalid_quote_lines: 'Check the lines: each needs a description, quantity (1-999) and price.',
      invalid_quote_discount: 'Check the discount.',
      invalid_quote: 'Check this field:',
      invalid_quote_amount: 'Check the amount (numbers only, e.g. 12.50):',
      invalid_quote_validity: 'Validity goes from 1 to 90 days.',
      quote_incomplete: 'Missing or not valid:',
      quote_address_required: 'To mark the transfer, fill in the customer address, city and postal code.',
      invalid_postal_code: 'The postal code is not valid for that country.',
      quote_exists: 'That request already has a pro forma.',
      quote_locked: 'This pro forma can no longer be changed.',
      quote_changed: 'The pro forma changed in another tab. Refresh and try again.',
      quote_payment_received: 'The customer has already paid this pro forma by card. Refresh the list: do not change it, resend it or mark it as a transfer.',
      quote_payment_processing: 'The customer has already paid and the bank is processing it. Wait for the confirmation before touching this pro forma.',
      quote_payment_unknown: 'We could not check with Stripe whether the customer has an open payment. Nothing has changed: try again in a few minutes.',
      quote_total_too_large: 'The amount is too high.',
      quotes_disabled: 'This shop does not have pro formas enabled.',
      invoice_not_configured: 'The shop invoice settings (invoice) are missing.'
    }
  }
}

// Countries offered in the editor (ISO code, Spanish and English names).
const COUNTRIES = [
  ['ES', 'España', 'Spain'], ['PT', 'Portugal', 'Portugal'], ['FR', 'Francia', 'France'], ['AD', 'Andorra', 'Andorra'],
  ['IT', 'Italia', 'Italy'], ['DE', 'Alemania', 'Germany'], ['BE', 'Bélgica', 'Belgium'], ['NL', 'Países Bajos', 'Netherlands'],
  ['LU', 'Luxemburgo', 'Luxembourg'], ['IE', 'Irlanda', 'Ireland'], ['AT', 'Austria', 'Austria'], ['DK', 'Dinamarca', 'Denmark'],
  ['SE', 'Suecia', 'Sweden'], ['FI', 'Finlandia', 'Finland'], ['PL', 'Polonia', 'Poland'], ['CZ', 'Chequia', 'Czechia'],
  ['GR', 'Grecia', 'Greece'], ['MT', 'Malta', 'Malta'], ['CY', 'Chipre', 'Cyprus'], ['CH', 'Suiza', 'Switzerland'],
  ['GB', 'Reino Unido', 'United Kingdom'], ['NO', 'Noruega', 'Norway'], ['US', 'Estados Unidos', 'United States'],
  ['MX', 'México', 'Mexico'], ['AR', 'Argentina', 'Argentina'], ['CO', 'Colombia', 'Colombia'], ['CL', 'Chile', 'Chile'],
  ['PE', 'Perú', 'Peru'], ['UY', 'Uruguay', 'Uruguay']
]
const EU = new Set(['ES', 'PT', 'FR', 'IT', 'DE', 'BE', 'NL', 'LU', 'IE', 'AT', 'DK', 'SE', 'FI', 'PL', 'CZ', 'GR', 'MT', 'CY'])
// Spanish postal areas outside the VAT territory: Canarias, Ceuta, Melilla.
const NO_VAT_ES = /^(35|38|51|52)/

const fold = value => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase()

// Product picker of proforma lines (14.36): the owner's code (commerce_code, else
// the SKU), a search by name or code and a chosen order.
export const productCode = product => product.code || product.sku
export const productLabel = product => `${productCode(product)} · ${product.name}`

// `name`: alphabetical; `catalog`: the site order (page weight, as in the owner's
// spreadsheet), then name; `code`: by code.
export function sortProducts (products, mode = 'name', lang = 'es') {
  const byName = (a, b) => a.name.localeCompare(b.name, lang, { sensitivity: 'base', numeric: true })
  const position = product => Number.isFinite(product.position) ? product.position : Infinity
  const compare = mode === 'catalog'
    ? (a, b) => (position(a) - position(b)) || byName(a, b)
    : mode === 'code'
      ? (a, b) => productCode(a).localeCompare(productCode(b), lang, { sensitivity: 'base', numeric: true }) || byName(a, b)
      : byName
  return [...products].sort(compare)
}

// Every word of the query, without accents or case, in the name or the code (or SKU).
export function matchProducts (products, query) {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (!words.length) return products
  return products.filter(product => {
    const text = fold(`${product.name} ${product.code || ''} ${product.sku}`)
    return words.every(word => text.includes(word))
  })
}

function countryCode (value, fallback) {
  const text = fold(value)
  if (!text) return fallback
  const found = COUNTRIES.find(([code, es, en]) => fold(code) === text || fold(es) === text || fold(en) === text)
  return found ? found[0] : fallback
}

// Catalog prices include the shop's VAT when it is inclusive: a proforma without VAT
// takes it out of them (22,90 € at 21 % → 18,93 €), the same rounding as totals.js.
function catalogPrice (product, tax, setup) {
  if (!Number.isSafeInteger(product?.price_minor)) return null
  if (tax !== 'exempt' || setup.tax.mode !== 'inclusive' || !setup.tax.rateBps) return product.price_minor
  return product.price_minor - Math.floor((2 * product.price_minor * setup.tax.rateBps + 10000 + setup.tax.rateBps) / (2 * (10000 + setup.tax.rateBps)))
}

function suggestedTax (country, postal) {
  if (country === 'ES') return NO_VAT_ES.test(postal || '') ? 'exempt' : 'standard'
  return EU.has(country) ? 'standard' : 'exempt'
}

// Packaging of catalog products (weight per unit, box size in cm), shown next to
// order and quote lines: "0,7 kg · 31 × 22 × 15 cm".
const decimal = (value, lang) => String(value).replace('.', lang === 'es' ? ',' : '.')
// Non-breaking spaces keep each figure whole when a narrow cell wraps at " · ".
export const weightText = (grams, lang) => `${decimal(Number((grams / 1000).toFixed(3)), lang)}\u00a0kg`
export function packagingText (pack, lang) {
  if (!pack) return ''
  return [
    Number.isSafeInteger(pack.weight_grams) ? weightText(pack.weight_grams, lang) : '',
    Array.isArray(pack.dimensions_cm) ? `${pack.dimensions_cm.map(value => decimal(value, lang)).join('\u00a0×\u00a0')}\u00a0cm` : ''
  ].filter(Boolean).join(' · ')
}
// Weight of [pack, quantity] lines: { grams, missing } (lines of catalog products without weight).
export function totalWeight (lines) {
  let grams = 0
  let missing = 0
  for (const [pack, quantity] of lines) {
    if (Number.isSafeInteger(pack?.weight_grams)) grams += pack.weight_grams * quantity
    else missing++
  }
  return { grams, missing }
}

// Submission id of a quote notice link: «#quote=<id>» on /admin/orders/ or the CMS
// route «#/pages/orders?quote=<id>» (14.36).
export function quoteFromHash (hash) {
  return (String(hash || '').match(/^#(?:\/pages\/orders\?(?:[^#]*&)?)?quote=([\w-]{1,80})(?:&|$)/) || [])[1] || null
}

// "12,5" / "12.50" / "1.234,56" → minor units; null when not a number.
function parseMoney (value, minorUnit = 2) {
  let text = String(value ?? '').replace(/[€\s]/g, '')
  if (!text) return 0
  if (text.includes(',')) text = text.replace(/\./g, '').replace(',', '.')
  if (!/^\d+(\.\d+)?$/.test(text)) return null
  const [whole, fraction = ''] = text.split('.')
  if (fraction.length > minorUnit) return null
  return Number(whole) * (10 ** minorUnit) + Number(fraction.padEnd(minorUnit, '0') || 0)
}

function formatInput (minor, minorUnit = 2, lang = 'es') {
  if (!Number.isSafeInteger(minor)) return ''
  const text = (minor / (10 ** minorUnit)).toFixed(minorUnit)
  return lang === 'es' ? text.replace('.', ',') : text
}

// Cart summary written by commerce/quote-request.js: "2 × Name (SKU) · 140,00 € = 280,00 €".
function parseCart (summary, products) {
  const bySku = new Map(products.map(product => [product.sku, product]))
  const lines = []
  for (const row of String(summary || '').split('\n')) {
    const match = row.match(/^(\d{1,3}) × (.+?)(?: \(([A-Z0-9][A-Z0-9_-]{2,63})\))? · /)
    if (!match) continue
    const product = match[3] ? bySku.get(match[3]) : null
    lines.push({
      product_id: product?.id || '',
      description: product?.name || match[2],
      quantity: Number(match[1]),
      unit_minor: product?.price_minor ?? 0
    })
  }
  return lines
}

function roundHalfUp (numerator, denominator) {
  return Math.floor((2 * numerator + denominator) / (2 * denominator))
}

// Same arithmetic as commerce/quotes.js, for the live preview only.
function previewTotals (input, setup) {
  const tax = input.tax === 'exempt' ? { mode: 'exempt', rateBps: 0 } : setup.tax
  const split = value => {
    if (tax.mode === 'exempt' || !value) return { tax: 0, total: value }
    if (tax.mode === 'inclusive') return { tax: roundHalfUp(value * tax.rateBps, 10000 + tax.rateBps), total: value }
    const added = roundHalfUp(value * tax.rateBps, 10000)
    return { tax: added, total: value + added }
  }
  let subtotal = 0
  let taxTotal = 0
  let total = 0
  for (const line of input.lines) {
    const amount = (line.unit_minor || 0) * (line.quantity || 0)
    subtotal += amount
    const parts = split(amount)
    taxTotal += parts.tax
    total += parts.total
  }
  const discount = !input.discount ? 0 : input.discount.type === 'amount' ? Math.min(input.discount.value, subtotal) : roundHalfUp(subtotal * input.discount.value, 10000)
  const d = split(discount)
  const s = split(input.shipping_minor || 0)
  return { subtotal, discount, shipping: input.shipping_minor || 0, tax: taxTotal - d.tax + s.tax, total: total - d.total + s.total, mode: tax.mode }
}

export function createQuotesTab ({ h, api, lang, money, date, saveBlob, githubToken, render, fail, busyWhile, spinner, rowKeys, detailHead, focusDetail }) {
  const T = TEXT[lang] || TEXT.en
  // `editing.node`: the editor stays built across renders (typed values survive a
  // failed save); it is rebuilt after a successful action or when opening another.
  // `invalid`: field paths the Worker rejected (14.36), marked in the editor.
  const tab = { data: null, forms: null, editing: null, message: '', error: '', invalid: [] }

  const SORT_KEY = 'sansoul-orders.product-sort'
  function storedSort () {
    try {
      return localStorage.getItem(SORT_KEY) || 'name'
    } catch {
      return 'name'
    }
  }
  tab.sort = storedSort()

  // Searchable product box (combobox): typing filters by name or code; arrows,
  // Enter and Esc work as in a select. `picker.value` is the product id ('' for
  // «Other item»). The list opens inside the cell, so table scrolling never clips it.
  let pickerCount = 0
  function productPicker ({ products, selected, disabled, onPick }) {
    const id = `product-options-${++pickerCount}`
    const byId = new Map(products().map(product => [product.id, product]))
    let value = byId.has(selected) ? selected : ''
    let shown = []
    let active = -1
    const labelOf = productId => productId && byId.has(productId) ? productLabel(byId.get(productId)) : ''
    const input = h('input', { class: 'input', type: 'text', role: 'combobox', 'aria-expanded': 'false', 'aria-controls': id, 'aria-autocomplete': 'list', autocomplete: 'off', placeholder: T.searchProduct, 'aria-label': T.product, title: T.searchProduct, value: labelOf(value), disabled })
    const list = h('ul', { class: 'options', id, role: 'listbox', hidden: true })
    const options = () => [{ id: '', label: T.other }, ...matchProducts(products(), input.value === labelOf(value) ? '' : input.value).map(product => ({ id: product.id, label: productLabel(product), product }))]
    function draw () {
      shown = options()
      list.replaceChildren(...shown.map((option, index) => h('li', {
        role: 'option',
        id: `${id}-${index}`,
        'aria-selected': String(index === active),
        onmousedown: event => { event.preventDefault(); pick(index) }
      }, option.product ? [h('span', { class: 'code' }, productCode(option.product)), option.product.name] : h('em', {}, option.label))))
      if (shown.length === 1) list.append(h('li', { class: 'muted', 'aria-disabled': 'true' }, T.noMatches))
      input.setAttribute('aria-activedescendant', active >= 0 ? `${id}-${active}` : '')
      list.children[active]?.scrollIntoView?.({ block: 'nearest' })
    }
    function openList () {
      if (input.disabled) return
      active = Math.max(0, options().findIndex(option => option.id === value))
      list.hidden = false
      input.setAttribute('aria-expanded', 'true')
      draw()
    }
    function closeList () {
      list.hidden = true
      input.setAttribute('aria-expanded', 'false')
      input.removeAttribute('aria-activedescendant')
    }
    function pick (index) {
      const option = shown[index]
      if (!option) return
      value = option.id
      input.value = labelOf(value)
      closeList()
      onPick(option.product || null)
    }
    input.addEventListener('focus', () => input.select())
    input.addEventListener('click', openList)
    // While searching, the first matching product is the highlighted one (Enter picks it).
    input.addEventListener('input', () => {
      if (list.hidden) openList()
      active = input.value.trim() && options().length > 1 ? 1 : 0
      draw()
    })
    input.addEventListener('keydown', event => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        if (list.hidden) return openList()
        active = (active + (event.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length
        draw()
      } else if (event.key === 'Enter' && !list.hidden) {
        event.preventDefault()
        pick(active)
      } else if (event.key === 'Escape' && !list.hidden) {
        event.preventDefault()
        event.stopPropagation()
        input.value = labelOf(value)
        closeList()
      }
    })
    // Leaving the box keeps the last choice: half-typed text never changes it.
    input.addEventListener('blur', () => {
      input.value = labelOf(value)
      closeList()
    })
    return {
      node: h('div', { class: 'product-picker' }, input, list),
      input,
      get value () { return value },
      refresh: closeList
    }
  }

  async function quoteForms () {
    if (tab.forms) return tab.forms
    try {
      const response = await fetch('/api/forms/admin/summary', { headers: { authorization: `GitHub ${githubToken()}` }, cache: 'no-store', credentials: 'omit' })
      tab.forms = response.ok ? ((await response.json()).quoteForms || []) : []
    } catch {
      tab.forms = []
    }
    return tab.forms
  }

  // `wanted`: submission ID from the notice link (#quote=<id>), opened once loaded.
  async function load (wanted = null) {
    const forms = await quoteForms()
    const form = forms[0]?.form
    tab.data = await api(`quotes${form ? `?form=${encodeURIComponent(form)}` : ''}`)
    tab.data.form = forms[0] || null
    if (!wanted) return
    const quote = tab.data.quotes.find(item => item.submission_id === wanted)
    const request = tab.data.requests.find(item => item.id === wanted)
    if (quote) tab.editing = { draft: draftFromQuote(quote), quote, request: null }
    else if (request) tab.editing = { draft: draftFromRequest(request), quote: null, request }
  }

  const field = (fields, name) => name ? (fields.find(([key]) => key === name)?.[1] ?? '') : ''

  function requestInfo (request) {
    const names = tab.data.form?.fields || {}
    return { name: field(request.fields, names.name), email: field(request.fields, names.email) }
  }

  function draftFromRequest (request) {
    const setup = tab.data.setup
    const names = tab.data.form?.fields || {}
    const country = countryCode(field(request.fields, names.country), setup.countries[0] || 'ES')
    const postal = field(request.fields, names.postal)
    const tax = suggestedTax(country, postal)
    const lines = parseCart(field(request.fields, tab.data.form?.cart), setup.products).map(line => {
      const product = setup.products.find(item => item.id === line.product_id)
      return product ? { ...line, unit_minor: catalogPrice(product, tax, setup) ?? line.unit_minor } : line
    })
    return {
      submission_id: request.id,
      language: setup.language,
      customer: { name: field(request.fields, names.name), email: field(request.fields, names.email), phone: field(request.fields, names.phone), country, postal_code: postal, line1: field(request.fields, names.address), locality: field(request.fields, names.locality) },
      lines: lines.length ? lines : [{ product_id: '', description: '', quantity: 1, unit_minor: 0 }],
      shipping_minor: 0,
      discount: null,
      tax,
      delivery: '',
      note: '',
      validity_days: setup.validity_days,
      invoice_requested: false
    }
  }

  function draftFromQuote (quote) {
    const data = quote.data
    const c = data.customer
    return {
      submission_id: data.submissionId || null,
      language: data.language,
      customer: { name: c.name, email: c.email, phone: c.phone, country: c.country, postal_code: c.postalCode, line1: c.line1, line2: c.line2, locality: c.locality, region: c.region, business_name: c.businessName, tax_id: c.taxId },
      lines: data.lines.map(line => ({ product_id: line.productId || '', description: line.description, quantity: line.quantity, unit_minor: line.unitMinor })),
      shipping_minor: data.shipping?.totalMinor || 0,
      discount: data.discount ? { type: data.discount.type, value: data.discount.value } : null,
      tax: data.tax.mode === 'exempt' ? 'exempt' : 'standard',
      delivery: data.delivery,
      note: data.note,
      validity_days: data.validityDays,
      invoice_requested: Boolean(data.invoiceRequested)
    }
  }

  function open (draft, quote = null, request = null) {
    tab.editing = { draft, quote, request }
    tab.message = ''
    tab.error = ''
    tab.invalid = []
    render()
    focusDetail()
  }

  function errorText (error) {
    return T.errors[error.code] || `${error.code || error.status}`
  }

  async function run (action) {
    tab.message = ''
    tab.error = ''
    tab.invalid = []
    tab.editing?.showAlerts?.()
    const before = tab.editing?.quote
    try {
      await busyWhile(action)
      if (tab.editing) tab.editing.node = null
    } catch (error) {
      if (error.status === 401 || error.code === 'signin') return fail(error)
      tab.error = errorText(error)
      tab.invalid = Array.isArray(error.fields) ? error.fields : []
      tab.focusInvalid = tab.invalid.length > 0
      // Saved before failing (e.g. sending an incomplete draft): rebuild the editor
      // on the stored proforma, so the next save updates it instead of adding one.
      if (tab.editing && tab.editing.quote !== before) tab.editing.node = null
    }
    render()
  }

  // Same checks as missingQuoteFields() in commerce/quotes.js, before asking to
  // confirm an action the Worker would refuse.
  function missingFields (value, purpose, setup) {
    const c = value.customer
    const fields = []
    if (!c.name.trim()) fields.push('customer.name')
    if (purpose !== 'pdf' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email.trim())) fields.push('customer.email')
    if (purpose === 'transfer' && setup.shipping_applies) {
      if (!c.line1.trim()) fields.push('customer.line1')
      if (!c.locality.trim()) fields.push('customer.locality')
      if (!c.postal_code.trim()) fields.push('customer.postal_code')
    }
    if (!value.lines.length) fields.push('lines')
    value.lines.forEach((line, index) => {
      if (!line.description.trim()) fields.push(`lines.${index}.description`)
      if (!(line.quantity >= 1)) fields.push(`lines.${index}.quantity`)
    })
    return fields
  }

  function statusOf (quote) {
    if (quote.status === 'sent' && quote.valid_until && quote.valid_until * 1000 < Date.now()) return 'expired'
    return quote.status
  }

  function listView (loading) {
    const data = tab.data
    const quoted = new Set(data.quotes.map(quote => quote.submission_id).filter(Boolean))
    const pending = data.requests.filter(request => !quoted.has(request.id))
    const requestsTable = pending.length
      ? h('div', { class: 'table-scroll compact' }, h('table', { class: 'data-table' },
        h('thead', {}, h('tr', {}, [T.colDate, T.colCustomer, ''].map(label => h('th', {}, label)))),
        h('tbody', {}, pending.map(request => {
          const info = requestInfo(request)
          const openRequest = () => open(draftFromRequest(request), null, request)
          return h('tr', { tabindex: '0', 'data-row': `request:${request.id}`, 'aria-current': String(tab.editing?.request?.id === request.id), onclick: openRequest, onkeydown: rowKeys(openRequest) },
            h('td', { class: 'nowrap' }, date(Math.floor(request.created_at / 1000))), h('td', {}, [info.name, info.email].filter(Boolean).join(' · ')),
            h('td', {}, h('button', { class: 'button primary', type: 'button', tabindex: '-1' }, T.prepare)))
        }))))
      : h('p', { class: 'pad muted' }, T.noRequests)
    const quotesTable = data.quotes.length
      ? h('div', { class: 'table-scroll' }, h('table', { class: 'data-table quotes-table' },
        h('thead', {}, h('tr', {}, [T.colReference, T.colCustomer, T.colTotal, T.colStatus, T.colDate].map((label, index) => h('th', { class: index === 4 ? 'col-date' : null }, label)))),
        h('tbody', {}, data.quotes.map(quote => {
          const status = statusOf(quote)
          const openQuote = () => open(draftFromQuote(quote), quote)
          return h('tr', { tabindex: '0', 'data-row': `quote:${quote.id}`, 'aria-current': String(tab.editing?.quote?.id === quote.id), onclick: openQuote, onkeydown: rowKeys(openQuote) },
            // With the editor open the date column hides and the date goes under the number.
            h('td', { class: 'nowrap' }, quote.reference, h('span', { class: 'ref-date muted' }, date(quote.sent_at || quote.created_at))), h('td', {}, quote.data.customer.name || h('span', { class: 'muted' }, T.noName)), h('td', { class: 'nowrap' }, money(quote.total_minor, quote.currency)),
            h('td', {}, h('span', { class: `chip${status === 'paid' ? ' chip-sent' : status === 'expired' ? ' chip-held' : status === 'cancelled' ? ' chip-discarded' : ''}` }, `${T.status[status]}${quote.payment_method ? ` · ${T.method[quote.payment_method]}` : ''}`)),
            h('td', { class: 'nowrap col-date' }, date(quote.sent_at || quote.created_at)))
        }))))
      : h('p', { class: 'pad muted' }, T.noQuotes)
    return h('section', { class: 'table-pane', 'aria-busy': String(loading) },
      h('div', { class: 'table-bar' }, h('strong', {}, T.requests), h('span', { class: 'spacer' }),
        h('button', { class: 'button', type: 'button', onclick: () => open({ ...draftFromRequest({ id: null, fields: [] }), submission_id: null }) }, T.blank)),
      requestsTable,
      h('div', { class: 'table-bar' }, h('strong', {}, T.proformas)),
      quotesTable)
  }

  function editorView () {
    if (tab.editing.node) {
      tab.editing.showAlerts()
      return tab.editing.node
    }
    const { draft, quote, request } = tab.editing
    const setup = tab.data.setup
    const unit = setup.minor_unit
    const locked = quote && !['draft', 'sent'].includes(quote.status)
    const input = (value, attrs = {}) => h('input', { class: 'input', type: 'text', value: value ?? '', disabled: locked, ...attrs })
    const labelled = (label, control, wide = false) => h('label', { class: `editor-field${wide ? ' wide' : ''}` }, h('span', {}, label), control)

    const c = draft.customer
    const inputs = {
      name: input(c.name, { maxlength: '120', autocomplete: 'off' }),
      email: input(c.email, { type: 'email', maxlength: '254' }),
      phone: input(c.phone, { maxlength: '32' }),
      country: h('select', { class: 'select', disabled: locked }, COUNTRIES.map(([code, es, en]) => h('option', { value: code, selected: code === c.country }, lang === 'es' ? es : en))),
      postal: input(c.postal_code, { maxlength: '16' }),
      line1: input(c.line1, { maxlength: '200' }),
      line2: input(c.line2, { maxlength: '200' }),
      locality: input(c.locality, { maxlength: '100' }),
      region: input(c.region, { maxlength: '100' }),
      business: input(c.business_name, { maxlength: '200' }),
      taxId: input(c.tax_id, { maxlength: '40' }),
      shipping: input(formatInput(draft.shipping_minor, unit, lang), { inputmode: 'decimal', class: 'input money' }),
      discountType: h('select', { class: 'select', disabled: locked }, h('option', { value: 'amount', selected: draft.discount?.type !== 'percent' }, T.discountAmount), h('option', { value: 'percent', selected: draft.discount?.type === 'percent' }, T.discountPercent)),
      discountValue: input(draft.discount ? (draft.discount.type === 'percent' ? String(draft.discount.value / 100).replace('.', lang === 'es' ? ',' : '.') : formatInput(draft.discount.value, unit, lang)) : '', { inputmode: 'decimal', class: 'input money' }),
      tax: h('select', { class: 'select', disabled: locked },
        h('option', { value: 'standard', selected: draft.tax !== 'exempt' }, T.taxStandard(String(setup.tax.rateBps / 100).replace('.', lang === 'es' ? ',' : '.'))),
        h('option', { value: 'exempt', selected: draft.tax === 'exempt' }, T.taxExempt)),
      delivery: input(draft.delivery, { maxlength: '200', placeholder: T.deliveryPlaceholder }),
      validity: input(String(draft.validity_days), { type: 'number', min: '1', max: '90', class: 'input small-number' }),
      note: h('textarea', { class: 'input', rows: '3', maxlength: '1000', disabled: locked }, draft.note || ''),
      invoice: h('input', { type: 'checkbox', checked: draft.invoice_requested, disabled: locked })
    }

    // Lines: rebuilt on add/remove; inputs read back on collect().
    const lineRows = []
    const linesBody = h('tbody', {})
    const sortedProducts = () => sortProducts(setup.products, tab.sort, lang)
    // «Catalog order» only when the catalog carries it (page weight, 14.36).
    const sortModes = [['name', T.sortName], ...(setup.products.some(product => Number.isFinite(product.position)) ? [['catalog', T.sortExcel]] : []), ['code', T.sortCode]]
    if (!sortModes.some(([mode]) => mode === tab.sort)) tab.sort = 'name'
    const chooseSort = event => {
      event.stopPropagation()
      tab.sort = sortSelect.value
      try { localStorage.setItem(SORT_KEY, tab.sort) } catch {}
    }
    const sortSelect = h('select', { class: 'select', onchange: chooseSort }, sortModes.map(([mode, label]) => h('option', { value: mode, selected: mode === tab.sort }, label)))
    // A free line (14.39) has no product: its own description, quantity and price. Lines
    // saved without a product but with a description open as free lines too.
    function freeCell () {
      return { node: h('span', { class: 'free-line' }, h('span', { class: 'ms', 'aria-hidden': 'true' }, 'edit_note'), T.freeLine), value: '', input: null }
    }
    function addLine (line, { free = !line.product_id && Boolean(line.description) } = {}) {
      const row = {
        description: input(line.description, { maxlength: '200', ...(free ? { placeholder: T.freePlaceholder } : {}) }),
        quantity: input(String(line.quantity), { type: 'number', min: '1', max: '999', class: 'input small-number' }),
        unit: input(formatInput(line.unit_minor, unit, lang), { inputmode: 'decimal', class: 'input money' }),
        amount: h('td', { class: 'nowrap amount' }),
        packaging: h('span', { class: 'packaging muted small' })
      }
      const productCell = h('td', {})
      const makeFree = () => {
        row.product = freeCell()
        row.product.input = row.description
        row.description.placeholder = T.freePlaceholder
        productCell.replaceChildren(row.product.node)
        row.node?.classList.add('is-free')
      }
      if (free) makeFree()
      else {
        row.product = productPicker({
          products: sortedProducts,
          selected: line.product_id,
          disabled: locked,
          onPick: product => {
            if (product) {
              row.description.value = product.name
              if (product.price_minor !== null) row.unit.value = formatInput(catalogPrice(product, inputs.tax.value, setup), unit, lang)
            } else {
              // «Free item» in the list turns the row into a free line.
              makeFree()
              setTimeout(() => row.description.focus())
            }
            update()
          }
        })
        productCell.append(row.product.node)
      }
      const remove = h('button', { class: 'button icon-button', type: 'button', title: T.removeLine, 'aria-label': T.removeLine, disabled: locked, onclick: () => { lineRows.splice(lineRows.indexOf(row), 1); row.node.remove(); update() } }, h('span', { class: 'ms', 'aria-hidden': 'true' }, 'delete'))
      row.node = h('tr', { class: free ? 'is-free' : '' }, productCell, h('td', {}, row.description, row.packaging), h('td', {}, row.quantity), h('td', {}, row.unit), row.amount, h('td', {}, remove))
      lineRows.push(row)
      linesBody.append(row.node)
      return row
    }
    draft.lines.forEach(addLine)
    // Switching VAT re-prices catalog lines that still show the catalog price.
    let previousTax = inputs.tax.value
    inputs.tax.addEventListener('change', () => {
      for (const row of lineRows) {
        const product = setup.products.find(item => item.id === row.product.value)
        if (product && parseMoney(row.unit.value, unit) === catalogPrice(product, previousTax, setup)) row.unit.value = formatInput(catalogPrice(product, inputs.tax.value, setup), unit, lang)
      }
      previousTax = inputs.tax.value
      update()
    })

    function collect () {
      const percent = inputs.discountType.value === 'percent'
      const rawDiscount = inputs.discountValue.value.trim()
      let discount = null
      if (rawDiscount) {
        const value = percent ? parseMoney(rawDiscount, 2) : parseMoney(rawDiscount, unit)
        discount = value === null ? { type: percent ? 'percent' : 'amount', value: -1 } : { type: percent ? 'percent' : 'amount', value }
      }
      return {
        ...(tab.editing.quote ? { id: tab.editing.quote.id } : {}),
        submission_id: draft.submission_id || null,
        language: draft.language,
        customer: {
          name: inputs.name.value, email: inputs.email.value, phone: inputs.phone.value, country: inputs.country.value, postal_code: inputs.postal.value,
          line1: inputs.line1.value, line2: inputs.line2.value, locality: inputs.locality.value, region: inputs.region.value, business_name: inputs.business.value, tax_id: inputs.taxId.value
        },
        lines: lineRows.map(row => ({ product_id: row.product.value || null, description: row.description.value, quantity: Number(row.quantity.value), unit_minor: parseMoney(row.unit.value, unit) ?? -1 })),
        shipping_minor: parseMoney(inputs.shipping.value, unit) ?? -1,
        discount,
        tax: inputs.tax.value,
        delivery: inputs.delivery.value,
        note: inputs.note.value,
        validity_days: Number(inputs.validity.value),
        invoice_requested: inputs.invoice.checked
      }
    }

    const totalsNode = h('dl', { class: 'fields totals' })
    const weightNode = h('p', { class: 'muted small' })
    const packOf = id => setup.products.find(product => product.id === id)
    function update () {
      const value = collect()
      lineRows.forEach((row, index) => {
        const line = value.lines[index]
        row.amount.textContent = line.unit_minor >= 0 && line.quantity > 0 ? money(line.unit_minor * line.quantity, setup.currency) : '—'
        row.packaging.textContent = packagingText(packOf(line.product_id), lang)
      })
      const weight = totalWeight(value.lines.filter(line => line.product_id && line.quantity > 0).map(line => [packOf(line.product_id), line.quantity]))
      weightNode.textContent = weight.grams ? `${T.totalWeight}: ${weightText(weight.grams, lang)}${weight.missing ? ` (${T.weightMissing(weight.missing)})` : ''}` : ''
      const valid = value.lines.every(line => line.unit_minor >= 0) && value.shipping_minor >= 0 && (!value.discount || value.discount.value >= 0)
      const totals = valid ? previewTotals(value, setup) : null
      const row = (label, amount) => [h('dt', {}, label), h('dd', {}, amount)]
      totalsNode.replaceChildren(...(totals
        ? [...row(T.subtotal, money(totals.subtotal, setup.currency)),
            ...(totals.discount ? row(T.discount, money(-totals.discount, setup.currency)) : []),
            ...(totals.shipping ? row(T.shipping, money(totals.shipping, setup.currency)) : []),
            ...row(T.total, h('strong', {}, money(totals.total, setup.currency))),
            ...(totals.mode === 'inclusive' && totals.tax ? row(T.taxIncluded, money(totals.tax, setup.currency)) : totals.mode === 'exclusive' ? row(T.tax, money(totals.tax, setup.currency)) : [])]
        : row(T.total, '—')))
    }
    const form = h('div', { class: 'editor', oninput: update, onchange: update })

    async function save () {
      const result = await api('quotes', { method: 'POST', body: collect() })
      tab.editing.quote = result.quote
      tab.editing.draft = draftFromQuote(result.quote)
      await load()
      return result.quote
    }

    // Marks what an action still needs, without asking to confirm it; true when ready.
    function ready (purpose) {
      const fields = missingFields(collect(), purpose, setup)
      if (!fields.length) return true
      tab.message = ''
      tab.error = T.errors.quote_incomplete
      tab.invalid = fields
      tab.focusInvalid = true
      tab.editing.showAlerts()
      return false
    }

    const actions = []
    if (!locked) {
      actions.push(h('button', { class: 'button', type: 'button', onclick: () => run(async () => { const wasSent = quote?.status === 'sent'; const saved = await save(); tab.message = wasSent && saved.status === 'draft' ? T.editedAfterSend : T.saved }) }, T.save))
      actions.push(h('button', { class: 'button primary', type: 'button', onclick: () => { const email = inputs.email.value.trim(); if (ready('send') && confirm(T.sendConfirm(email))) run(async () => { const saved = await save(); const result = await api(`quotes/${saved.id}/send`, { method: 'POST' }); tab.editing.quote = result.quote; tab.editing.draft = draftFromQuote(result.quote); await load(); tab.message = T.sentOk(email) }) } }, quote?.status === 'sent' ? T.resend : T.send))
    }
    if (quote) actions.push(h('button', { class: 'button', type: 'button', onclick: () => (locked || ready('pdf')) && run(async () => { const saved = locked ? quote : await save(); saveBlob(await (await api(`quotes/${saved.id}/proforma.pdf`, { raw: true })).blob(), `${saved.reference}.pdf`) }) }, T.pdf))
    if (!locked && quote) {
      actions.push(h('button', { class: 'button', type: 'button', onclick: () => { if (ready('transfer') && confirm(T.transferConfirm)) run(async () => { const saved = await save(); const result = await api(`quotes/${saved.id}/transfer`, { method: 'POST' }); tab.editing.quote = result.quote; await load(); tab.message = T.transferOk }) } }, T.transfer))
      actions.push(h('button', { class: 'button danger', type: 'button', onclick: () => { if (confirm(T.cancelConfirm)) run(async () => { const result = await api(`quotes/${quote.id}/cancel`, { method: 'POST' }); tab.editing.quote = result.quote; await load() }) } }, T.cancel))
    }

    const status = quote ? statusOf(quote) : null
    const alerts = h('div', { role: 'status' })
    // Field paths of the Worker (and missingFields) → control and label to show.
    const lineKeys = { description: ['description', T.description], quantity: ['quantity', T.quantity], unit_minor: ['unit', T.unit], product_id: ['product', T.product] }
    const fieldControls = {
      'customer.name': [inputs.name, T.name],
      'customer.email': [inputs.email, T.email],
      'customer.phone': [inputs.phone, T.phone],
      'customer.country': [inputs.country, T.country],
      'customer.postal_code': [inputs.postal, T.postal],
      'customer.line1': [inputs.line1, T.line1],
      'customer.line2': [inputs.line2, T.line2],
      'customer.locality': [inputs.locality, T.locality],
      'customer.region': [inputs.region, T.region],
      'customer.business_name': [inputs.business, T.business],
      'customer.tax_id': [inputs.taxId, T.taxId],
      shipping_minor: [inputs.shipping, T.shipping],
      discount: [inputs.discountValue, T.discount],
      tax: [inputs.tax, T.tax],
      delivery: [inputs.delivery, T.delivery],
      note: [inputs.note, T.note],
      validity_days: [inputs.validity, T.validity],
      lines: [null, T.lines]
    }
    function fieldControl (path) {
      const line = path.match(/^lines\.(\d+)(?:\.(\w+))?$/)
      if (!line) return fieldControls[path] || [null, null]
      const row = lineRows[Number(line[1])]
      const [key, label] = lineKeys[line[2]] || ['description', T.description]
      const control = row?.[key]
      return [control?.input || control || null, `${label} (${T.line(Number(line[1]) + 1)})`]
    }
    tab.editing.showAlerts = () => {
      for (const node of form.querySelectorAll('[aria-invalid="true"]')) node.removeAttribute('aria-invalid')
      const labels = []
      let first = null
      for (const path of tab.invalid) {
        const [control, label] = fieldControl(path)
        if (control) {
          control.setAttribute('aria-invalid', 'true')
          first ||= control
        }
        if (label && !labels.includes(label)) labels.push(label)
      }
      const error = tab.error && labels.length ? `${tab.error} ${labels.join(', ')}.` : tab.error
      alerts.replaceChildren(...[tab.message ? h('div', { class: 'alert alert-warning' }, tab.message) : null, error ? h('div', { class: 'alert alert-error' }, error) : null].filter(Boolean))
      // The first marked field gets the focus once per error (after it is on the page).
      if (first && tab.focusInvalid) {
        tab.focusInvalid = false
        setTimeout(() => { if (first.isConnected) first.focus() })
      }
    }
    // Typing in a marked field clears its mark.
    form.addEventListener('input', event => event.target.removeAttribute?.('aria-invalid'))
    form.addEventListener('change', event => event.target.removeAttribute?.('aria-invalid'))
    const requestFields = request?.fields?.length ? request.fields : null
    form.append(...[
      detailHead(quote ? `${quote.reference} · ${T.status[status]}` : T.newQuote),
      quote?.sent_at ? h('p', { class: 'muted small' }, `${T.sentAt}: ${date(quote.sent_at)}${quote.valid_until ? ` · ${T.validUntil}: ${date(quote.valid_until)}` : ''}${quote.order_payment_status ? ` · ${T.linkedOrder(quote.order_payment_status)}` : ''}`) : null,
      alerts,
      locked ? h('div', { class: 'alert alert-warning' }, T.locked) : null,
      !locked && !setup.card && !setup.transfer ? h('div', { class: 'alert alert-warning' }, T.noPayment) : !locked && !setup.card ? h('p', { class: 'muted small' }, T.cardOff) : null,
      requestFields ? [h('h3', {}, T.request), h('dl', { class: 'fields' }, requestFields.flatMap(([key, value]) => [h('dt', {}, key), h('dd', {}, String(value ?? ''))]))] : null,
      h('h3', {}, T.customer),
      h('div', { class: 'editor-grid' },
        labelled(T.name, inputs.name), labelled(T.email, inputs.email), labelled(T.phone, inputs.phone), labelled(T.country, inputs.country),
        labelled(T.postal, inputs.postal), labelled(T.locality, inputs.locality), labelled(T.line1, inputs.line1, true), labelled(T.line2, inputs.line2, true),
        labelled(T.region, inputs.region), labelled(T.taxId, inputs.taxId), labelled(T.business, inputs.business, true)),
      h('p', { class: 'muted small' }, T.addressHint),
      h('div', { class: 'lines-head' }, h('h3', {}, T.lines),
        locked || !setup.products.length ? null : h('label', { class: 'sort-products' }, h('span', { class: 'muted small' }, T.sortProducts), sortSelect)),
      h('div', { class: 'table-scroll editor-lines' }, h('table', { class: 'data-table' },
        h('thead', {}, h('tr', {}, [T.product, T.description, T.quantity, T.unit, T.amount, ''].map(label => h('th', {}, label)))), linesBody)),
      weightNode,
      locked ? null : h('div', { class: 'actions' },
        h('button', { class: 'button', type: 'button', onclick: () => { const row = addLine({ product_id: '', description: '', quantity: 1, unit_minor: 0 }); update(); row.product.input?.focus() } }, h('span', { class: 'ms', 'aria-hidden': 'true' }, 'add_shopping_cart'), T.addLine),
        h('button', { class: 'button', type: 'button', onclick: () => { const row = addLine({ product_id: '', description: '', quantity: 1, unit_minor: null }, { free: true }); update(); row.description.focus() } }, h('span', { class: 'ms', 'aria-hidden': 'true' }, 'edit_note'), T.addFree)),
      locked ? null : h('p', { class: 'muted small' }, T.freeHint),
      h('div', { class: 'editor-grid' },
        labelled(T.shipping, inputs.shipping), labelled(T.tax, inputs.tax),
        labelled(T.discount, h('span', { class: 'inline' }, inputs.discountType, inputs.discountValue)), labelled(T.validity, inputs.validity),
        labelled(T.delivery, inputs.delivery, true), labelled(T.note, inputs.note, true)),
      h('p', { class: 'muted small' }, T.exemptHint, setup.tax.mode === 'inclusive' && setup.tax.rateBps ? ` ${T.exemptNetHint(String(setup.tax.rateBps / 100).replace('.', lang === 'es' ? ',' : '.'))}` : ''),
      h('label', { class: 'editor-check' }, inputs.invoice, h('span', {}, T.invoice)),
      totalsNode,
      locked ? null : h('p', { class: 'muted small' }, T.draftHint),
      h('div', { class: 'actions' }, actions)].flat().filter(Boolean))
    update()
    tab.editing.node = h('section', { class: 'detail-pane', 'aria-label': quote ? quote.reference : T.newQuote }, form)
    tab.editing.showAlerts()
    return tab.editing.node
  }

  return {
    load,
    view ({ loading = false } = {}) {
      if (!tab.data) return loading ? [spinner()] : []
      return [h('div', { class: `layout orders-layout${tab.editing ? ' has-detail wide-detail' : ''}` }, listView(loading), tab.editing ? editorView() : null)]
    },
    isOpen: () => Boolean(tab.editing),
    // Closes the editor; returns the data-row of its list row, to focus it back.
    close () {
      const editing = tab.editing
      tab.editing = null
      tab.message = ''
      tab.error = ''
      return editing?.quote ? `quote:${editing.quote.id}` : editing?.request ? `request:${editing.request.id}` : null
    },
    reset () {
      tab.editing = null
      tab.message = ''
      tab.error = ''
    }
  }
}
