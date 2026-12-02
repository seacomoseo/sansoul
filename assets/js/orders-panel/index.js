// Orders panel of the project. Runs at /admin/orders/, normally inside Sveltia
// CMS (CMS.registerCustomPage, route /admin/#/pages/orders). People are authorized with the GitHub session
// of the CMS; the Worker checks push access to the site repository. Styles are
// the forms panel's (same tokens and components).
import { createQuotesTab, packagingText, quoteFromHash, totalWeight, weightText } from './quotes.js'

const API = '/api/commerce/admin/'
// The panel's route inside the CMS: after signing in, Sveltia stays on it.
const CMS_ROUTE = '/admin/#/pages/orders'

function pageLang () {
  let value = document.documentElement.lang
  try {
    if (window.parent !== window && window.parent.location.origin === location.origin) value = window.parent.document.documentElement.lang || value
  } catch {}
  return value.toLowerCase().startsWith('es') ? 'es' : 'en'
}
const lang = pageLang()
const T = {
  es: {
    title: 'Pedidos',
    orders: 'Pedidos',
    contacts: 'Contactos',
    quotes: 'Presupuestos',
    quotesDisabled: 'Esta tienda no tiene activadas las proformas (hace falta invoice y el presupuesto del carrito o la clave quotes en data/commerce.yml).',
    refresh: 'Actualizar',
    more: 'Cargar más',
    close: 'Cerrar',
    loading: 'Cargando…',
    empty: 'No hay pedidos.',
    emptyContacts: 'Todavía no hay contactos con permiso.',
    all: 'Todos',
    ready: 'A fabricar',
    manufacturing: 'En fabricación',
    shipped: 'Enviados',
    docsPending: 'Sin documentos',
    unpaid: 'Sin pagar',
    unpaidHint: 'Pagos que se abrieron y no se terminaron (sin pagar, fallidos o caducados). No son pedidos: no hay que hacer nada con ellos.',
    emptyUnpaid: 'No hay pagos sin terminar.',
    unpaidRecoveryHint: 'Si el comprador dejó su correo en el carrito para el aviso de compra a medias, verás ese correo y si se le envió el aviso (uno solo, con el enlace para terminar la compra). Si no lo dejó, no guardamos ningún dato suyo.',
    colRecovery: 'Aviso',
    recoveryTitle: 'Aviso de compra a medias',
    recoveryEmail: 'Correo',
    recoveryConsent: 'Permiso',
    recoveryStatusLabel: 'Aviso',
    recoveryNone: 'No dejó su correo',
    recoveryErased: 'Correo borrado (plazo de conservación)',
    recoveryStatus: { waiting: 'Con permiso, sin enviar', queued: 'Programado', sent: 'Enviado', skipped: 'No enviado' },
    recoverySkip: { order_paid: 'ya pagó este pedido', order_not_expired: 'el pago sigue abierto', link_expired: 'el enlace había caducado', paid_later: 'compró después', recent_reminder: 'ya recibió otro aviso hace poco', unsubscribed: 'se dio de baja', retention: 'pasó el plazo de conservación' },
    colDocs: 'Documentos',
    docsSent: 'Enviados',
    docsNotSent: 'Pendientes',
    docsMark: 'Marcar documentos como enviados',
    docsUnmark: 'Quitar la marca de enviados',
    docsSentOn: 'Documentos enviados',
    colDate: 'Fecha',
    colBuyer: 'Comprador',
    colTotal: 'Total',
    colPayment: 'Pago',
    colStatus: 'Estado',
    colEmail: 'Correo',
    colLanguage: 'Idioma',
    colConsent: 'Permiso desde',
    colVersion: 'Texto',
    payment: { pending: 'Pendiente', paid: 'Pagado', failed: 'Fallido', expired: 'Caducado', partially_refunded: 'Reembolso parcial', refunded: 'Reembolsado' },
    status: { awaiting_payment: 'Esperando pago', ready: 'A fabricar', manufacturing: 'En fabricación', shipped: 'Enviado', cancelled: 'Cancelado', inventory_exception: 'Revisar' },
    items: 'Artículos',
    perUnit: 'por unidad',
    totalWeight: 'Peso total',
    weightMissing: n => `sin contar ${n} ${n === 1 ? 'artículo' : 'artículos'} sin peso`,
    buyer: 'Comprador',
    noBuyer: 'Sin datos (no terminó el pago)',
    contact: 'Contacto',
    shipping: 'Enviar a',
    phone: 'Teléfono',
    notes: 'Notas de entrega',
    company: 'Empresa',
    taxId: 'NIF/CIF',
    invoiceRequested: 'Ha pedido factura',
    terms: 'Condiciones aceptadas',
    total: 'Total',
    invoice: 'Descargar factura',
    manufacture: 'Pasar a «En fabricación»',
    ship: 'Marcar como enviado',
    tracking: 'Seguimiento (enlace o código, opcional)',
    shipConfirm: 'El pedido pasará a «Enviado» y, si la tienda lo tiene activado, el comprador recibirá un correo. ¿Seguir?',
    refund: 'Reembolsar',
    creditNote: 'Descargar rectificativa',
    refundTitle: 'Reembolso',
    refundAmount: 'Importe',
    refundReason: 'Motivo (queda en Stripe)',
    refunded: 'Reembolsado',
    refundConfirm: 'Se devolverán {amount} a la tarjeta del comprador desde Stripe. No se puede deshacer. ¿Seguir?',
    refundSent: 'Reembolso de {amount} enviado a Stripe. El pedido cambia de estado cuando Stripe lo confirma (unos segundos); pulsa «Actualizar».',
    refundWaiting: 'Reembolso enviado. Esperando la confirmación de Stripe…',
    refundDone: 'Stripe ha confirmado el reembolso de {amount}.',
    refundInvalid: 'Indica un importe entre 0,01 y lo que queda por reembolsar, y el motivo.',
    refundErrors: { refund_permission_missing: 'La clave de Stripe de la web no tiene permiso para reembolsar.', refund_balance_insufficient: 'El saldo de Stripe no cubre el reembolso.', refund_already_done: 'Stripe ya había reembolsado este pago.', refund_amount_too_large: 'El importe supera lo que queda por reembolsar.', refund_in_progress: 'Ya hay un reembolso igual en curso.', order_not_refundable: 'Este pedido ya no admite reembolsos desde aquí (sin pago con tarjeta o ya cerrado).' },
    csv: 'Descargar CSV',
    csvConsented: 'Descargar CSV (con permiso)',
    unsubscribe: 'Dar de baja',
    unsubscribeConfirm: 'No se incluirá en las exportaciones. ¿Dar de baja?',
    unsubscribed: 'Baja',
    signin: 'Entra en el CMS con GitHub para ver los pedidos.',
    openCms: 'Abrir el CMS',
    denied: 'Tu cuenta de GitHub no tiene permiso de escritura en el repositorio de esta web.',
    unavailable: 'La tienda de esta web no responde ahora.',
    notEnabled: 'Esta web no tiene activado el panel de pedidos.',
    error: 'No se ha podido completar la acción',
    back: 'Volver'
  },
  en: {
    title: 'Orders',
    orders: 'Orders',
    contacts: 'Contacts',
    quotes: 'Quotes',
    quotesDisabled: 'This shop does not have pro formas enabled (it needs invoice and the cart quote or the quotes key in data/commerce.yml).',
    refresh: 'Refresh',
    more: 'Load more',
    close: 'Close',
    loading: 'Loading…',
    empty: 'No orders.',
    emptyContacts: 'No contacts with consent yet.',
    all: 'All',
    ready: 'To make',
    manufacturing: 'In production',
    shipped: 'Shipped',
    docsPending: 'Documents to send',
    unpaid: 'Unpaid',
    unpaidHint: 'Checkouts that were opened and never finished (unpaid, failed or expired). They are not orders: nothing to do with them.',
    emptyUnpaid: 'No unfinished checkouts.',
    unpaidRecoveryHint: 'If the buyer left their email in the cart for the unfinished checkout reminder, you see it and whether the reminder was sent (only one, with the link to finish). If they did not, nothing about them is stored.',
    colRecovery: 'Reminder',
    recoveryTitle: 'Unfinished checkout reminder',
    recoveryEmail: 'Email',
    recoveryConsent: 'Consent',
    recoveryStatusLabel: 'Reminder',
    recoveryNone: 'No email left',
    recoveryErased: 'Email erased (retention period)',
    recoveryStatus: { waiting: 'Consent, not sent', queued: 'Scheduled', sent: 'Sent', skipped: 'Not sent' },
    recoverySkip: { order_paid: 'this order was paid', order_not_expired: 'the checkout is still open', link_expired: 'the link had expired', paid_later: 'bought later', recent_reminder: 'got another reminder recently', unsubscribed: 'unsubscribed', retention: 'retention period passed' },
    colDocs: 'Documents',
    docsSent: 'Sent',
    docsNotSent: 'Pending',
    docsMark: 'Mark documents as sent',
    docsUnmark: 'Remove the sent mark',
    docsSentOn: 'Documents sent',
    colDate: 'Date',
    colBuyer: 'Buyer',
    colTotal: 'Total',
    colPayment: 'Payment',
    colStatus: 'Status',
    colEmail: 'Email',
    colLanguage: 'Language',
    colConsent: 'Consent since',
    colVersion: 'Text',
    payment: { pending: 'Pending', paid: 'Paid', failed: 'Failed', expired: 'Expired', partially_refunded: 'Partially refunded', refunded: 'Refunded' },
    status: { awaiting_payment: 'Awaiting payment', ready: 'To make', manufacturing: 'In production', shipped: 'Shipped', cancelled: 'Cancelled', inventory_exception: 'Needs review' },
    items: 'Items',
    perUnit: 'per unit',
    totalWeight: 'Total weight',
    weightMissing: n => `not counting ${n} ${n === 1 ? 'item' : 'items'} without weight`,
    buyer: 'Buyer',
    noBuyer: 'No details (the payment was not finished)',
    contact: 'Contact',
    shipping: 'Ship to',
    phone: 'Phone',
    notes: 'Delivery notes',
    company: 'Company',
    taxId: 'Tax ID',
    invoiceRequested: 'Asked for an invoice',
    terms: 'Terms accepted',
    total: 'Total',
    invoice: 'Download invoice',
    manufacture: 'Move to "In production"',
    ship: 'Mark as shipped',
    tracking: 'Tracking (link or code, optional)',
    shipConfirm: 'The order will move to "Shipped" and, if the shop has it on, the buyer gets an email. Continue?',
    refund: 'Refund',
    creditNote: 'Download credit note',
    refundTitle: 'Refund',
    refundAmount: 'Amount',
    refundReason: 'Reason (kept in Stripe)',
    refunded: 'Refunded',
    refundConfirm: '{amount} will go back to the buyer\'s card through Stripe. This cannot be undone. Continue?',
    refundSent: 'Refund of {amount} sent to Stripe. The order changes once Stripe confirms it (a few seconds); press "Refresh".',
    refundWaiting: 'Refund sent. Waiting for Stripe to confirm it…',
    refundDone: 'Stripe has confirmed the refund of {amount}.',
    refundInvalid: 'Enter an amount between 0.01 and what is left to refund, and a reason.',
    refundErrors: { refund_permission_missing: 'The Stripe key of the site is not allowed to refund.', refund_balance_insufficient: 'The Stripe balance does not cover the refund.', refund_already_done: 'Stripe had already refunded this payment.', refund_amount_too_large: 'The amount is more than what is left to refund.', refund_in_progress: 'The same refund is already in progress.', order_not_refundable: 'This order can no longer be refunded from here (no card payment, or already closed).' },
    csv: 'Download CSV',
    csvConsented: 'Download CSV (with consent)',
    unsubscribe: 'Unsubscribe',
    unsubscribeConfirm: 'They will be left out of exports. Unsubscribe?',
    unsubscribed: 'Unsubscribed',
    signin: 'Sign in to the CMS with GitHub to see the orders.',
    openCms: 'Open the CMS',
    denied: 'Your GitHub account has no write access to the repository of this site.',
    unavailable: 'The shop of this site is not answering right now.',
    notEnabled: 'This site does not have the orders panel enabled.',
    error: 'The action could not be completed',
    back: 'Back'
  }
}[lang]

const app = document.getElementById('app')
// Quote request notices link to /admin/#/pages/orders?quote=<submission id> (14.36):
// inside the CMS the id is in the parent's route (same origin); the panel opened on
// its own still reads /admin/orders/#quote=<id>.
function wantedFromLocation () {
  let parentHash = ''
  try {
    if (window.parent !== window && window.parent.location.origin === location.origin) parentHash = window.parent.location.hash
  } catch {}
  return quoteFromHash(location.hash) || quoteFromHash(parentHash)
}
let wantedQuote = wantedFromLocation()
// `refunding`: id of the order whose refund waits for the Stripe webhook (form hidden meanwhile).
// `loading`: a list is being read; `pending`: actions waiting for the Worker.
const state = { tab: wantedQuote ? 'quotes' : 'orders', filter: 'all', documents: false, recovery: false, orders: [], next: null, detail: null, contacts: null, packaging: {}, message: '', notice: '', loading: false, pending: 0, refunding: null }
let loadSeq = 0

function h (tag, attrs = {}, ...children) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(attrs)) {
    if (value === false || value == null) continue
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value)
    else if (key === 'class') node.className = value
    else node.setAttribute(key, value === true ? '' : value)
  }
  for (const child of children.flat()) if (child != null && child !== false) node.append(child)
  return node
}

// Inside the CMS, adopt its theme (light/dark and tokens) from the parent page.
function adoptTheme () {
  document.documentElement.dataset.theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  let parentRoot
  try {
    if (window.parent === window || window.parent.location.origin !== location.origin) return
    parentRoot = window.parent.document.querySelector('.sui.app-shell') || window.parent.document.body
  } catch {
    return
  }
  const style = window.parent.getComputedStyle(parentRoot)
  for (let index = 0; index < style.length; index++) {
    const name = style[index]
    if (name.startsWith('--sui-')) document.documentElement.style.setProperty(name, style.getPropertyValue(name))
  }
  const lightness = Number(style.getPropertyValue('--sui-background-color-1-hsl').trim().split(/\s+/)[2]?.replace('%', ''))
  if (Number.isFinite(lightness)) document.documentElement.dataset.theme = lightness < 50 ? 'dark' : 'light'
  document.documentElement.dataset.embedded = 'true'
}

function framedElsewhere () {
  try {
    return window.top !== window && window.top.location.origin !== location.origin
  } catch {
    return true
  }
}

// The CMS keeps its GitHub session in localStorage (Sveltia, same origin).
function githubToken () {
  try {
    const user = JSON.parse(localStorage.getItem('sveltia-cms.user') || 'null')
    return user?.backendName === 'github' && typeof user.token === 'string' ? user.token : null
  } catch {
    return null
  }
}

class ApiError extends Error {
  // `fields`: form fields the Worker rejected (proformas, 14.36).
  constructor (status, code, fields = []) {
    super(code)
    this.status = status
    this.code = code
    this.fields = fields
  }
}

async function api (path, { method = 'GET', raw = false, body } = {}) {
  const token = githubToken()
  if (!token) throw new ApiError(401, 'signin')
  const headers = { authorization: `GitHub ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) }
  const response = await fetch(API + path, { method, headers, body: body ? JSON.stringify(body) : undefined, cache: 'no-store', credentials: 'omit' })
  if (raw && response.ok) return response
  const type = response.headers.get('content-type') || ''
  const data = type.startsWith('application/json') ? await response.json().catch(() => ({})) : {}
  if (!response.ok) throw new ApiError(response.status, data.error || (type.startsWith('application/json') ? 'error' : 'not_enabled'), Array.isArray(data.fields) ? data.fields : [])
  return data
}

const money = (minor, currency = 'eur') => {
  const digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits
  return new Intl.NumberFormat(lang, { style: 'currency', currency, maximumFractionDigits: digits }).format(minor / (10 ** digits))
}
const minorDigits = currency => new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits
// Amount typed by a person ("12,5" or "12.50") to minor units; null when it is not a plain amount.
const toMinor = (text, currency) => {
  const digits = minorDigits(currency)
  const match = String(text).trim().replace(',', '.').match(digits ? new RegExp(`^(\\d{1,9})(?:\\.(\\d{1,${digits}}))?$`) : /^(\d{1,12})$/)
  return match ? Number(match[1]) * (10 ** digits) + Number((match[2] || '').padEnd(digits, '0') || 0) : null
}
const date = seconds => seconds ? new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(seconds * 1000)) : ''

function saveBlob (blob, name) {
  const url = URL.createObjectURL(blob)
  const link = h('a', { href: url, download: name })
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}

function fail (error) {
  const screen = (text, action) => app.replaceChildren(h('div', { class: 'empty-state' }, h('p', {}, text), action || null))
  if (error.code === 'signin') return screen(T.signin, h('a', { class: 'button primary', href: CMS_ROUTE, target: '_top' }, T.openCms))
  if (error.status === 401) return screen(T.denied, h('a', { class: 'button', href: CMS_ROUTE, target: '_top' }, T.openCms))
  if (error.code === 'not_enabled' || error.code === 'admin_panel_disabled') return screen(T.notEnabled)
  if (!state.orders.length && state.contacts === null) return screen(T.unavailable)
  state.message = `${T.error} (${error.code || error.status}).`
  render()
}

async function loadOrders (more = false) {
  // Orders are the paid ones (14.36); checkouts nobody finished have their own filter.
  const query = new URLSearchParams({ limit: '50', scope: state.filter === 'unpaid' ? 'unpaid' : 'paid' })
  if (state.filter === 'docs_pending') query.set('documents', 'pending')
  else if (!['all', 'unpaid'].includes(state.filter)) query.set('fulfillment_status', state.filter)
  if (more && state.next) query.set('cursor', state.next)
  const page = await api(`orders?${query}`)
  state.orders = more ? [...state.orders, ...page.orders] : page.orders
  state.next = page.next_cursor
  state.documents = page.order_documents === true
  state.recovery = page.recovery === true
  state.packaging = page.packaging || {}
}

// Recovery reminder of an unfinished checkout (14.37), as a short status.
function recoveryText (recovery) {
  if (!recovery) return T.recoveryNone
  const status = T.recoveryStatus[recovery.status] || recovery.status
  if (recovery.status === 'sent' && recovery.notified_at) return `${status} · ${date(recovery.notified_at)}`
  if (recovery.status === 'skipped' && recovery.skip_reason) return `${status} (${T.recoverySkip[recovery.skip_reason] || recovery.skip_reason})`
  return status
}

const spinner = () => h('div', { class: 'loader delayed', role: 'status' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), h('span', { class: 'sr-only' }, T.loading))
const busyNow = () => state.loading || state.pending > 0

// Runs an action that waits for the Worker without rebuilding the page (typed
// values stay): the open pane dims, its controls are disabled and the toolbar
// shows the spinner until the action ends.
async function busyWhile (action) {
  state.pending++
  app.setAttribute('aria-busy', 'true')
  const pane = app.querySelector('.detail-pane')
  pane?.setAttribute('aria-busy', 'true')
  const controls = [...app.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)')]
  for (const control of controls) control.disabled = true
  try {
    return await action()
  } finally {
    state.pending--
    for (const control of controls) control.disabled = false
    pane?.removeAttribute('aria-busy')
    app.setAttribute('aria-busy', String(busyNow()))
  }
}

// Enter or Space on a focused row opens it, like a click.
const rowKeys = open => event => {
  if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return
  event.preventDefault()
  open()
}

const quotes = createQuotesTab({ h, api, lang, money, date, saveBlob, githubToken, render: () => render(), fail: error => fail(error), busyWhile, spinner, rowKeys, detailHead, focusDetail: () => focusDetail() })

async function load () {
  const seq = ++loadSeq
  state.loading = true
  state.message = ''
  state.notice = ''
  render()
  try {
    if (state.tab === 'orders') await loadOrders()
    else if (state.tab === 'quotes') {
      await quotes.load(wantedQuote)
      if (seq === loadSeq && wantedQuote) setTimeout(focusDetail)
      wantedQuote = null
    } else state.contacts = (await api('contacts')).contacts
  } catch (error) {
    if (seq !== loadSeq) return
    state.loading = false
    if (state.tab === 'quotes' && error.status !== 401 && error.code !== 'signin') {
      state.message = ['quotes_disabled', 'invoice_not_configured'].includes(error.code) ? T.quotesDisabled : `${T.error} (${error.code || error.status}).`
      return render()
    }
    return fail(error)
  }
  if (seq !== loadSeq) return
  state.loading = false
  // A refresh shows the open order as it is now.
  if (state.detail) state.detail = state.orders.find(order => order.id === state.detail.id) || null
  render()
}

async function act (action) {
  state.message = ''
  state.notice = ''
  try {
    await busyWhile(action)
  } catch (error) {
    if (error.status === 401 || error.code === 'signin') return fail(error)
    state.message = `${T.error} (${error.code || error.status}).`
  }
  render()
}

function focusDetail () {
  app.querySelector('.detail-pane h2')?.focus({ preventScroll: true })
}

function openOrder (order) {
  state.detail = order
  render()
  focusDetail()
}

function closeDetail () {
  const id = state.tab === 'orders' ? state.detail?.id : quotes.close()
  state.detail = null
  render()
  if (id) app.querySelector(`[data-row="${CSS.escape(id)}"]`)?.focus({ preventScroll: true })
}

// Close button (desktop) and back button (mobile) of a detail pane.
function detailHead (title) {
  return h('div', { class: 'detail-head' },
    h('button', { class: 'button icon-button back', type: 'button', title: T.back, 'aria-label': T.back, onclick: closeDetail }, h('span', { class: 'ms', 'aria-hidden': 'true' }, 'arrow_back')),
    h('h2', { tabindex: '-1' }, title),
    h('button', { class: 'button icon-button close', type: 'button', title: T.close, 'aria-label': T.close, onclick: closeDetail }, h('span', { class: 'ms', 'aria-hidden': 'true' }, 'close')))
}

function detailPane (order) {
  const snapshot = order.snapshot || {}
  const items = snapshot.items || []
  const weight = totalWeight(items.filter(item => item.productId).map(item => [state.packaging[item.productId], item.quantity]))
  const buyer = order.delivery?.buyer || {}
  const ship = order.delivery?.shipping || {}
  const row = (label, value) => value ? [h('dt', {}, label), h('dd', {}, value)] : []
  // An unfinished checkout has no buyer details (Stripe returns them only on payment).
  const buyerRows = [...row(T.contact, [buyer.name, buyer.email].filter(Boolean).join(' · ')), ...row(T.phone, buyer.phone), ...row(T.company, buyer.business_name), ...row(T.taxId, buyer.tax_id), ...row(T.invoiceRequested, snapshot.invoiceRequested ? '✓' : ''), ...row(T.terms, snapshot.terms ? `${snapshot.terms.version} · ${date(snapshot.terms.acceptedAt)}` : '')]
  const address = [ship.line1, ship.line2, [ship.postal_code, ship.locality].filter(Boolean).join(' '), ship.region_name || ship.administrative_area, ship.country_name || ship.country_code].filter(Boolean).join('\n')
  const tracking = h('input', { class: 'input', type: 'text', maxlength: '200', placeholder: T.tracking, 'aria-label': T.tracking })
  const refreshOrder = async () => {
    await loadOrders()
    state.detail = state.orders.find(item => item.id === order.id) || null
  }
  const refundable = order.amount_total_minor - (order.refund_amount_minor || 0)
  const canRefund = ['paid', 'partially_refunded'].includes(order.payment_status) && order.payment_intent_id && refundable > 0 && state.refunding !== order.id
  const refundAmount = h('input', { class: 'input', type: 'text', inputmode: 'decimal', value: new Intl.NumberFormat(lang, { minimumFractionDigits: minorDigits(order.currency), useGrouping: false }).format(refundable / (10 ** minorDigits(order.currency))), 'aria-label': T.refundAmount, title: T.refundAmount })
  const refundReason = h('input', { class: 'input', type: 'text', maxlength: '200', placeholder: T.refundReason, 'aria-label': T.refundReason })
  const refund = () => {
    const amount = toMinor(refundAmount.value, order.currency)
    const reason = refundReason.value.trim()
    if (!amount || amount > refundable || !reason) {
      state.message = T.refundInvalid
      state.notice = ''
      return render()
    }
    if (!confirm(T.refundConfirm.replace('{amount}', money(amount, order.currency)))) return
    act(async () => {
      try {
        await api(`orders/${order.id}/refund`, { method: 'POST', body: { amount_minor: amount, reason } })
      } catch (error) {
        if (!T.refundErrors[error.code]) throw error
        state.message = T.refundErrors[error.code]
        // The pane may be stale (another tab or the webhook moved the order).
        await refreshOrder()
        return
      }
      // The order moves only with the signed webhook: hide the form and poll briefly,
      // so a second click on a still-«Pagado» order cannot happen.
      const target = (order.refund_amount_minor || 0) + amount
      state.refunding = order.id
      state.notice = T.refundWaiting
      render()
      let confirmed = false
      try {
        for (let attempt = 0; attempt < 8 && !confirmed; attempt++) {
          await new Promise(resolve => setTimeout(resolve, 1500))
          if (state.tab !== 'orders' || state.detail?.id !== order.id) {
            state.notice = ''
            return
          }
          await refreshOrder()
          confirmed = (state.detail?.refund_amount_minor || 0) >= target
          render()
        }
      } finally {
        state.refunding = null
      }
      state.notice = (confirmed ? T.refundDone : T.refundSent).replace('{amount}', money(amount, order.currency))
    })
  }
  return h('section', { class: 'detail-pane', 'aria-label': order.id },
    detailHead(`${buyer.name || ship.recipient || order.id.slice(0, 8)} · ${money(order.amount_total_minor, order.currency)}`),
    h('p', { class: 'muted small' }, `${date(order.created_at)} · ${T.payment[order.payment_status] || order.payment_status} · ${T.status[order.fulfillment_status] || order.fulfillment_status}${state.documents && order.documents_sent_at ? ` · ${T.docsSentOn} ${date(order.documents_sent_at)}` : ''}`),
    order.refund_amount_minor ? h('p', { class: 'muted small' }, `${T.refunded}: ${money(order.refund_amount_minor, order.currency)}`) : null,
    state.refunding === order.id ? h('p', { class: 'muted small', role: 'status' }, T.refundWaiting) : null,
    h('h3', {}, T.items),
    h('ul', { class: 'files' }, items.map(item => {
      const pack = packagingText(state.packaging[item.productId], lang)
      return h('li', {}, h('span', { class: 'file-name' }, `${item.quantity} × ${item.name || item.sku}`, pack ? h('span', { class: 'packaging muted small' }, item.quantity > 1 ? `${pack} (${T.perUnit})` : pack) : null), h('span', {}, money(item.lineTotalMinor, order.currency)))
    })),
    weight.grams ? h('p', { class: 'muted small' }, `${T.totalWeight}: ${weightText(weight.grams, lang)}${weight.missing ? ` (${T.weightMissing(weight.missing)})` : ''}`) : null,
    h('h3', {}, T.buyer),
    buyerRows.length ? h('dl', { class: 'fields' }, ...buyerRows) : h('p', { class: 'muted small' }, T.noBuyer),
    state.recovery && order.recovery !== undefined && (['pending', 'failed', 'expired'].includes(order.payment_status) || order.recovery?.status === 'sent')
      ? [h('h3', {}, T.recoveryTitle), h('dl', { class: 'fields' },
          ...row(T.recoveryEmail, order.recovery ? order.recovery.email || T.recoveryErased : T.recoveryNone),
          ...row(T.recoveryConsent, order.recovery ? `${order.recovery.consent_version} · ${date(order.recovery.consent_at)}` : ''),
          ...row(T.recoveryStatusLabel, order.recovery ? recoveryText(order.recovery) : ''))]
      : null,
    ship.line1 ? [h('h3', {}, T.shipping), h('dl', { class: 'fields' }, ...row(ship.recipient || '', address), ...row(T.phone, ship.phone), ...row(T.notes, ship.notes))] : null,
    h('div', { class: 'actions' },
      // Only a collected payment has an invoice (the Worker refuses the others: invoice_order_not_paid).
      ['paid', 'partially_refunded', 'refunded'].includes(order.payment_status) ? h('button', { class: 'button', type: 'button', onclick: () => act(async () => saveBlob(await (await api(`orders/${order.id}/invoice.pdf`, { raw: true })).blob(), `invoice-${order.id.slice(0, 8)}.pdf`)) }, T.invoice) : null,
      order.refund_amount_minor > 0 ? h('button', { class: 'button', type: 'button', onclick: () => act(async () => saveBlob(await (await api(`orders/${order.id}/credit-note.pdf`, { raw: true })).blob(), `credit-note-${order.id.slice(0, 8)}.pdf`)) }, T.creditNote) : null,
      state.documents && ['paid', 'partially_refunded', 'refunded'].includes(order.payment_status) ? h('button', { class: `button${order.documents_sent_at ? '' : ' primary'}`, type: 'button', onclick: () => act(async () => { await api(`orders/${order.id}/documents`, { method: 'POST', body: { sent: !order.documents_sent_at } }); await refreshOrder() }) }, order.documents_sent_at ? T.docsUnmark : T.docsMark) : null,
      order.fulfillment_status === 'ready' ? h('button', { class: 'button primary', type: 'button', onclick: () => act(async () => { await api(`orders/${order.id}/manufacture`, { method: 'POST' }); await refreshOrder() }) }, T.manufacture) : null,
      order.fulfillment_status === 'manufacturing'
        ? [tracking, h('button', { class: 'button primary', type: 'button', onclick: () => { if (confirm(T.shipConfirm)) act(async () => { await api(`orders/${order.id}/ship`, { method: 'POST', body: { tracking: tracking.value.trim() } }); await refreshOrder() }) } }, T.ship)]
        : null),
    canRefund ? [h('h3', {}, T.refundTitle), h('div', { class: 'actions' }, refundAmount, refundReason, h('button', { class: 'button danger', type: 'button', onclick: refund }, T.refund))] : null)
}

// Tabs as in the forms panel: arrows, Home and End move between them.
function tabList (items, current, choose, { id = '', label } = {}) {
  return h('div', { class: 'tabs', role: 'tablist', 'aria-label': label },
    items.map(([key, text], index) => h('button', {
      class: 'tab',
      type: 'button',
      role: 'tab',
      id: id ? `${id}-${key}` : null,
      'aria-selected': String(current === key),
      tabindex: current === key ? '0' : '-1',
      onclick: () => { if (current !== key) choose(key) },
      onkeydown: event => {
        const next = { Home: 0, End: items.length - 1, ArrowRight: (index + 1) % items.length, ArrowLeft: (index + items.length - 1) % items.length }[event.key]
        if (next === undefined) return
        event.preventDefault()
        choose(items[next][0])
        app.querySelector(`#${id}-${items[next][0]}`)?.focus()
      }
    }, text)))
}

function ordersView () {
  const unpaid = state.filter === 'unpaid'
  const withRecovery = unpaid && state.recovery
  const filters = [['all', T.all], ['ready', T.ready], ['manufacturing', T.manufacturing], ['shipped', T.shipped], ...(state.documents ? [['docs_pending', T.docsPending]] : []), ['unpaid', T.unpaid]]
  const table = h('table', { class: 'data-table' },
    h('thead', {}, h('tr', {}, [T.colDate, withRecovery ? T.colEmail : T.colBuyer, T.colTotal, T.colPayment, withRecovery ? T.colRecovery : T.colStatus, ...(state.documents && !unpaid ? [T.colDocs] : [])].map(label => h('th', { scope: 'col' }, label)))),
    h('tbody', {}, state.orders.map(order => h('tr', { tabindex: '0', 'data-row': order.id, 'aria-current': String(state.detail?.id === order.id), onclick: () => openOrder(order), onkeydown: rowKeys(() => openOrder(order)) },
      h('td', { class: 'nowrap' }, date(order.created_at)), h('td', {}, withRecovery ? order.recovery?.email || order.delivery?.buyer?.email || '' : order.delivery?.buyer?.name || ''), h('td', { class: 'nowrap' }, money(order.amount_total_minor, order.currency)),
      h('td', {}, T.payment[order.payment_status] || order.payment_status), h('td', {}, withRecovery ? recoveryText(order.recovery) : T.status[order.fulfillment_status] || order.fulfillment_status),
      state.documents && !unpaid ? h('td', {}, order.documents_sent_at ? `✓ ${T.docsSent}` : ['paid', 'partially_refunded'].includes(order.payment_status) && order.fulfillment_status !== 'cancelled' ? T.docsNotSent : '') : null))))
  const content = state.loading && !state.orders.length ? spinner() : state.orders.length ? table : h('p', { class: 'pad muted' }, state.filter === 'unpaid' ? T.emptyUnpaid : T.empty)
  return [
    h('div', { class: 'toolbar orders-toolbar' }, tabList(filters, state.filter, key => { state.filter = key; state.detail = null; load() }, { id: 'filter', label: T.colStatus }),
      h('button', { class: 'button', type: 'button', onclick: () => act(async () => saveBlob(await (await api('export.csv?limit=100&scope=paid', { raw: true })).blob(), 'orders.csv')) }, T.csv)),
    h('div', { class: `layout orders-layout${state.detail ? ' has-detail' : ''}` },
      h('section', { class: 'table-pane', 'aria-label': T.orders, 'aria-busy': String(state.loading) },
        unpaid ? h('p', { class: 'pad muted small' }, T.unpaidHint, withRecovery ? ` ${T.unpaidRecoveryHint}` : '') : null,
        h('div', { class: 'table-scroll' }, content, state.next ? h('div', { class: 'list-footer' }, h('button', { class: 'button', type: 'button', onclick: () => act(async () => loadOrders(true)) }, T.more)) : null)),
      state.detail ? detailPane(state.detail) : null)
  ]
}

function contactsView () {
  const list = state.contacts || []
  return [
    h('div', { class: 'toolbar' }, h('span', {}), h('button', { class: 'button', type: 'button', onclick: () => act(async () => saveBlob(await (await api('contacts.csv', { raw: true })).blob(), 'contacts.csv')) }, T.csvConsented)),
    state.loading && state.contacts === null
      ? spinner()
      : list.length
        ? h('div', { class: 'table-scroll', 'aria-busy': String(state.loading) }, h('table', { class: 'data-table' },
          h('thead', {}, h('tr', {}, [T.colEmail, T.colBuyer, T.colLanguage, T.colConsent, T.colVersion, ''].map(label => h('th', { scope: 'col' }, label)))),
          h('tbody', {}, list.map(contact => h('tr', {}, h('td', {}, contact.email), h('td', {}, contact.name || ''), h('td', {}, contact.locale || ''), h('td', { class: 'nowrap' }, date(contact.consent_at)), h('td', {}, contact.consent_version || ''),
            h('td', {}, contact.unsubscribed_at ? T.unsubscribed : h('button', { class: 'button', type: 'button', onclick: () => { if (confirm(T.unsubscribeConfirm)) act(async () => { await api('contacts/unsubscribe', { method: 'POST', body: { email: contact.email } }); state.contacts = (await api('contacts')).contacts }) } }, T.unsubscribe)))))))
        : h('p', { class: 'pad muted' }, T.emptyContacts)
  ]
}

function render () {
  const tabs = h('div', { class: 'toolbar orders-toolbar' }, h('h1', {}, T.title),
    tabList([['orders', T.orders], ['quotes', T.quotes], ['contacts', T.contacts]], state.tab, key => { state.tab = key; state.detail = null; quotes.reset(); load() }, { id: 'tab', label: T.title }),
    // While anything loads, «Refresh» turns into the spinner.
    h('button', { class: 'button icon-button refresh', type: 'button', title: T.refresh, 'aria-label': T.refresh, disabled: state.pending > 0, onclick: load }, h('span', { class: 'ms', 'aria-hidden': 'true' }, 'refresh'), h('span', { class: 'spinner busy-indicator', 'aria-hidden': 'true' })),
    h('span', { class: 'sr-only', role: 'status' }, busyNow() ? T.loading : ''))
  app.replaceChildren(...[tabs, state.message ? h('div', { class: 'alert alert-error' }, state.message) : null, state.notice ? h('div', { class: 'alert', role: 'status' }, state.notice) : null, ...(state.tab === 'orders' ? ordersView() : state.tab === 'quotes' ? quotes.view({ loading: state.loading }) : contactsView())].filter(Boolean))
  app.setAttribute('aria-busy', String(busyNow()))
}

if (framedElsewhere()) {
  document.documentElement.replaceChildren()
} else {
  adoptTheme()
  document.title = `${T.title} · ${document.title.split(' · ').slice(1).join(' · ')}`.replace(/ · $/, '')
  load()
  window.addEventListener('storage', event => { if (event.key === 'sveltia-cms.user') load() })
  window.addEventListener('focus', adoptTheme)
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', adoptTheme)
  // Esc closes the open detail, unless it is typing in a field or waiting for the Worker.
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || state.pending || event.target.closest?.('input, textarea, select')) return
    if (state.tab === 'orders' ? state.detail : quotes.isOpen()) closeDetail()
  })
}
