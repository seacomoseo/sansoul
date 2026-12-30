/*
Purpose: `mail` step (14.32). Leaves the site mail chain ready (mail/README.md):
  1. Cloudflare Email Sending from the project's own domain: onboards the zone
     for sending (Cloudflare adds its cf-bounce records itself), sets
     params.worker_vars.MAIL_CLOUDFLARE (forms@<zone>) in hugo.yml, which
     adds the MAIL_SEND binding on the next deploy, and compares the site
     recipients (forms and COMMERCE_NOTIFY_TO) with the verified destination
     addresses of the account (on
     Workers Free only those receive Cloudflare mail; the rest go through the
     shared fallback). --verify-mails sends Cloudflare's verification email to
     the missing ones: it is an email to the client, so only with approval.
     From 14.46.0 the CI does the same on every build (scripts/mail-verify.js).
     Cloudflare publishes _dmarc p=reject when the zone has none, so a zone
     with other mail gets p=none first (prepareDmarc).
  2. Shared fallback: the Worker secret MAIL_SHARED with the agency's Resend
     account and a sending-only API key per project, limited to its domain.
  Needs the zone in the project's own Cloudflare account; without it only the
  shared fallback is set up. params.legacy projects are left untouched.
Credentials: CLOUDFLARE_TOKEN_MANAGER or secrets file
  cloudflare-account-token-manager (creates a one-hour account token for Email
  Sending and Email Routing addresses, deleted at the end);
  CLOUDFLARE_USER_TOKEN or cloudflare-user-token (zone lookup, DNS,
  Worker secrets); RESEND_API_KEY or secrets file resend-seacomoseo.env (full access).
*/
import fs from 'node:fs'
import path from 'node:path'
import { parse } from 'yaml'
import { recipientsReport, siteRecipients } from '../mail-recipients.js'
import { bearer, hasSecret, http, secret } from './lib.js'
import { editYaml } from './repo.js'

export { formRecipients, recipientsReport } from '../mail-recipients.js'

const CF = 'https://api.cloudflare.com/client/v4'
const RESEND = 'https://api.resend.com'
export const SHARED_ID = 'seacomoseo'
export const SHARED_DOMAIN = process.env.SANSOUL_SHARED_MAIL_DOMAIN || 'sends.seacomoseo.com'
export const SHARED_SENDER = `forms@${SHARED_DOMAIN}`
const PERMISSIONS = {
  account: [
    '2d5b4b1f6c89487bb7184c2c1dcd3bf1', // Email Sending Read
    '5df633d6b41c42bcaf5b4a62b9d14b64', // Email Sending Write
    '5272e56105d04b5897466995b9bd4643', // Email Routing Addresses Read
    'e4589eb09e63436686cd64252a3aebeb' // Email Routing Addresses Write
  ],
  zone: ['82e64a83756745bbbb1c9c2701bf816b'] // DNS Read
}

export const senderFor = zone => `forms@${zone}`

async function temporaryToken (ctx, zoneId) {
  const auth = bearer(secret('CLOUDFLARE_TOKEN_MANAGER', 'cloudflare-account-token-manager'))
  const base = `${CF}/accounts/${ctx.cfAccount}/tokens`
  const expires = new Date(Date.now() + 3600 * 1000).toISOString().replace(/\.\d+Z$/, 'Z')
  const policies = [{ effect: 'allow', resources: { [`com.cloudflare.api.account.${ctx.cfAccount}`]: '*' }, permission_groups: PERMISSIONS.account.map(id => ({ id })) }]
  if (zoneId) policies.push({ effect: 'allow', resources: { [`com.cloudflare.api.account.zone.${zoneId}`]: '*' }, permission_groups: PERMISSIONS.zone.map(id => ({ id })) })
  const { result } = (await http(base, { method: 'POST', headers: auth, body: { name: `SanSoul mail ${ctx.worker} (temporal)`, expires_on: expires, policies } })).data
  // A new token can take a few seconds to be accepted everywhere.
  await new Promise(resolve => setTimeout(resolve, Number(process.env.SANSOUL_TOKEN_WAIT_MS ?? 3000)))
  return { headers: bearer(result.value), revoke: () => http(`${base}/${result.id}`, { method: 'DELETE', headers: auth }).catch(() => {}) }
}

export const DMARC_NONE = 'v=DMARC1; p=none;'
const DMARC_CHECKS = 5
const plain = record => String(record.content ?? '').replace(/"/g, '').trim()

// What to do with _dmarc before enabling Email Sending: `keep` an existing one
// (of any type), `create` p=none when the zone has other mail, or leave it to
// Cloudflare (`none`: its p=reject is right for a domain nobody else sends from).
export function dmarcPlan (zone, records) {
  const existing = records.filter(r => r.name.toLowerCase() === `_dmarc.${zone}`)
  if (existing.length) return { action: 'keep', existing, reasons: [] }
  const reasons = []
  // A null MX (".") or an SPF of only «-all» declares that there is no mail.
  if (records.some(r => r.type === 'MX' && r.name.toLowerCase() === zone && plain(r).replace(/\.$/, ''))) reasons.push('MX')
  if (records.some(r => r.type === 'TXT' && r.name.toLowerCase() === zone && /^v=spf1(\s|$)/i.test(plain(r)) && !/^v=spf1\s+-all$/i.test(plain(r)))) reasons.push('SPF')
  // DKIM of subdomains counts: the root policy also applies to them.
  if (records.some(r => r.name.toLowerCase().includes('._domainkey.') && !r.name.toLowerCase().startsWith('cf-bounce._domainkey.'))) reasons.push('DKIM')
  return { action: reasons.length ? 'create' : 'none', existing, reasons }
}

async function dnsRecords (zoneId, headers, query = '') {
  const all = []
  for (let page = 1; ; page++) {
    const batch = (await http(`${CF}/zones/${zoneId}/dns_records?per_page=100&page=${page}${query}`, { headers })).data.result
    all.push(...batch)
    if (batch.length < 100) return all
  }
}

// Creates p=none when needed and reads it back: without it, nothing is enabled.
async function prepareDmarc (ctx, zone, zoneId, user) {
  const plan = dmarcPlan(zone, await dnsRecords(zoneId, user))
  if (plan.action === 'keep') ctx.done(`_dmarc.${zone} ya existe (${plan.existing.map(r => r.type).join(', ')}): se respeta`)
  if (plan.action !== 'create') return plan
  const why = `la zona ya tiene otro correo: ${plan.reasons.join(', ')}`
  if (!ctx.apply) {
    ctx.todo(`crear TXT _dmarc.${zone} = ${DMARC_NONE} antes de activar el envío (${why})`)
    return plan
  }
  await http(`${CF}/zones/${zoneId}/dns_records`, { method: 'POST', headers: user, body: { type: 'TXT', name: `_dmarc.${zone}`, content: `"${DMARC_NONE}"`, ttl: 1 } })
  const saved = await dnsRecords(zoneId, user, `&type=TXT&name=_dmarc.${zone}`)
  if (!saved.some(r => plain(r) === DMARC_NONE)) throw new Error(`_dmarc.${zone}: el TXT p=none no aparece tras crearlo; no se activa Email Sending`)
  ctx.done(`TXT _dmarc.${zone} = ${DMARC_NONE} (${why})`)
  return plan
}

// Cloudflare does not count a CNAME as an existing _dmarc and adds its TXT
// p=reject beside it: only that new record is removed.
async function removeAddedDmarc (ctx, zone, zoneId, user, existing) {
  if (!existing.length || existing.some(r => r.type === 'TXT')) return
  for (let check = 0; check < DMARC_CHECKS; check++) {
    if (check) await new Promise(resolve => setTimeout(resolve, Number(process.env.SANSOUL_DMARC_WAIT_MS ?? 3000)))
    const added = await dnsRecords(zoneId, user, `&type=TXT&name=_dmarc.${zone}`)
    if (!added.length) continue
    for (const record of added) {
      if (!/^v=DMARC1;\s*p=reject;?$/i.test(plain(record))) {
        ctx.warn(`_dmarc.${zone}: ha aparecido un TXT junto al ${existing[0].type} (${plain(record)}); revisar a mano`)
        continue
      }
      await http(`${CF}/zones/${zoneId}/dns_records/${record.id}`, { method: 'DELETE', headers: user })
      ctx.done(`_dmarc.${zone}: quitado el TXT p=reject que añadió Cloudflare; manda el ${existing[0].type} anterior`)
    }
    return
  }
  ctx.warn(`_dmarc.${zone} es ${existing[0].type}: Cloudflare aún no ha añadido un TXT p=reject; repetir el paso mail en unos minutos para comprobarlo`)
}

async function cloudflareSending (ctx, user, vars) {
  const zone = ctx.domain.replace(/^www\./, '')
  const zones = (await http(`${CF}/zones?name=${zone}&account.id=${ctx.cfAccount}`, { headers: user })).data.result
  if (!zones.length) return ctx.warn(`Cloudflare Email Sending: la zona ${zone} no está en la cuenta del proyecto; los correos irán por la cuenta compartida (${SHARED_SENDER})`)
  const zoneId = zones[0].id
  const token = await temporaryToken(ctx, zoneId)
  try {
    const subdomains = (await http(`${CF}/zones/${zoneId}/email/sending/subdomains`, { headers: token.headers })).data.result
    if (subdomains.some(item => item.name === zone && item.enabled)) {
      ctx.done(`Cloudflare Email Sending activo en ${zone}`)
      const dmarc = await dnsRecords(zoneId, user, `&name=_dmarc.${zone}`)
      if (dmarc.some(r => r.type === 'TXT') && dmarc.some(r => r.type !== 'TXT')) ctx.warn(`_dmarc.${zone} tiene un TXT junto a otro tipo de registro (se contradicen); revisar a mano: ${dmarc.map(r => `${r.type} ${plain(r)}`).join(' | ')}`)
    } else {
      const dmarc = await prepareDmarc(ctx, zone, zoneId, user)
      if (!ctx.apply) ctx.todo(`activar Cloudflare Email Sending en ${zone} (añade cf-bounce.${zone} MX/TXT y cf-bounce._domainkey${dmarc.action === 'none' ? '; y _dmarc p=reject, porque no hay otro correo' : ''})`)
      else {
        await http(`${CF}/zones/${zoneId}/email/sending/subdomains`, { method: 'POST', headers: token.headers, body: { name: zone } })
        ctx.done(`Cloudflare Email Sending activado en ${zone} (Cloudflare tarda unos minutos en dejarlo listo)`)
        await removeAddedDmarc(ctx, zone, zoneId, user, dmarc.existing)
      }
    }
    const sender = senderFor(zone)
    if (vars.MAIL_CLOUDFLARE === sender) ctx.done(`hugo.yml MAIL_CLOUDFLARE = ${sender}`)
    else if (vars.MAIL_CLOUDFLARE) ctx.warn(`hugo.yml MAIL_CLOUDFLARE = ${vars.MAIL_CLOUDFLARE} (se respeta; el estándar es ${sender})`)
    else if (!ctx.apply || !ctx.dir || !fs.existsSync(path.join(ctx.dir, 'hugo.yml'))) ctx.todo(`hugo.yml → params.worker_vars.MAIL_CLOUDFLARE: ${sender}`)
    else {
      editYaml(path.join(ctx.dir, 'hugo.yml'), doc => doc.setIn(['params', 'worker_vars', 'MAIL_CLOUDFLARE'], sender))
      if (!ctx.changed.includes('hugo.yml')) ctx.changed.push('hugo.yml')
      ctx.done(`hugo.yml MAIL_CLOUDFLARE = ${sender} (el próximo despliegue añade el binding MAIL_SEND)`)
    }
    const recipients = siteRecipients(ctx.dir, vars)
    if (!recipients) return ctx.warn('destinatarios de los avisos: falta worker/forms.generated.js (hacer un build y repetir el paso)')
    if (!recipients.length) return ctx.done('sin destinatarios de avisos: nada que verificar')
    const addresses = (await http(`${CF}/accounts/${ctx.cfAccount}/email/routing/addresses?per_page=50`, { headers: token.headers })).data.result
    const report = recipientsReport(recipients, addresses)
    if (report.verified.length) ctx.done(`verificados en Cloudflare (reciben por Cloudflare): ${report.verified.join(', ')}`)
    if (report.waiting.length) ctx.warn(`verificación enviada, sin confirmar (mientras, la cuenta compartida): ${report.waiting.join(', ')}`)
    if (!report.missing.length) return
    if (!ctx.apply || !ctx.verifyMails) return ctx.todo(`enviar la verificación de Cloudflare (correo al cliente; con --apply --verify-mails) a: ${report.missing.join(', ')}. Mientras, reciben por la cuenta compartida`)
    for (const email of report.missing) await http(`${CF}/accounts/${ctx.cfAccount}/email/routing/addresses`, { method: 'POST', headers: token.headers, body: { email } })
    ctx.done(`verificación de Cloudflare enviada a ${report.missing.join(', ')} (hasta que la confirmen, la cuenta compartida)`)
  } finally {
    await token.revoke()
  }
}

async function sharedFallback (ctx, user) {
  const base = `${CF}/accounts/${ctx.cfAccount}/workers/scripts/${ctx.worker}/secrets`
  let present
  try {
    present = (await http(base, { headers: user })).data.result.map(s => s.name)
  } catch (error) {
    if (error.status !== 404) throw error
    return ctx.todo(`correo compartido: el Worker ${ctx.worker} aún no existe; repetir el paso tras el primer despliegue`)
  }
  if (present.includes('MAIL_SHARED') && !ctx.rotate) return ctx.done(`secreto MAIL_SHARED (respaldo ${SHARED_SENDER})`)
  if (!hasSecret('RESEND_API_KEY', 'resend-seacomoseo.env')) return ctx.manual(`Resend de la agencia: falta la clave (guardar-clave resend-seacomoseo RESEND_API_KEY) para crear el respaldo ${SHARED_SENDER}`)
  if (!ctx.apply) return ctx.todo(`${present.includes('MAIL_SHARED') ? 'rotar' : 'crear'} la clave de envío de Resend del proyecto y guardarla como MAIL_SHARED`)
  const resend = bearer(secret('RESEND_API_KEY', 'resend-seacomoseo.env', 'RESEND_API_KEY'))
  const domains = (await http(`${RESEND}/domains`, { headers: resend })).data.data || []
  const domain = domains.find(item => item.name === SHARED_DOMAIN)
  if (!domain) return ctx.manual(`Resend: falta el dominio ${SHARED_DOMAIN} en la cuenta de la agencia`)
  if (domain.status !== 'verified') ctx.warn(`Resend: ${SHARED_DOMAIN} está «${domain.status}»; los envíos fallarán hasta verificarlo`)
  const name = `SanSoul ${ctx.worker} ${ctx.domain}`.slice(0, 50)
  const created = (await http(`${RESEND}/api-keys`, { method: 'POST', headers: resend, body: { name, permission: 'sending_access', domain_id: domain.id } })).data
  const value = JSON.stringify({ [SHARED_ID]: { provider: 'resend', sender: SHARED_SENDER, api_key: created.token } })
  await http(base, { method: 'PUT', headers: user, body: { name: 'MAIL_SHARED', text: value, type: 'secret_text' } })
  // Older keys of the same project go only after the new secret is stored.
  const keys = (await http(`${RESEND}/api-keys`, { headers: resend })).data.data || []
  for (const key of keys.filter(key => key.name === name && key.id !== created.id)) await http(`${RESEND}/api-keys/${key.id}`, { method: 'DELETE', headers: resend, ok: [200, 204] })
  ctx.done(`secreto MAIL_SHARED guardado (Resend, clave de envío «${name}» limitada a ${SHARED_DOMAIN})`)
}

export default {
  id: 'mail',
  title: 'Correo del sitio (Cloudflare + respaldo compartido)',
  async run (ctx) {
    if (!ctx.cfAccount) return ctx.todo('correo: falta la cuenta de Cloudflare (ejecutar junto al paso cloudflare)')
    const user = bearer(secret('CLOUDFLARE_USER_TOKEN', 'cloudflare-user-token'))
    const params = ctx.dir && fs.existsSync(path.join(ctx.dir, 'hugo.yml')) ? parse(fs.readFileSync(path.join(ctx.dir, 'hugo.yml'), 'utf8'))?.params || {} : {}
    if (params.legacy === true) return ctx.done('proyecto legacy (params.legacy): correo sin tocar')
    const vars = params.worker_vars || {}
    await cloudflareSending(ctx, user, vars)
    await sharedFallback(ctx, user)
  }
}
