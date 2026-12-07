/*
Purpose: CI step (14.46.0). Asks Cloudflare to verify the site's new mail
  recipients (form notices and COMMERCE_NOTIFY_TO) so Email Sending can deliver
  to them; on Workers Free it only delivers to verified addresses and, until
  they confirm, the shared fallback sends (mail/README.md).
Run from: A consumer root, after the deploy:
  node core/scripts/mail-verify.js <sansoul-worker.json from worker-config.js --resolve>
Skips: params.legacy projects, projects without
  params.worker_vars.MAIL_CLOUDFLARE (Email Sending not set up: `sh do new
  --only mail --apply`) and CI tokens without Email Routing Addresses (rotate:
  `sh do new --only ci-token --apply`).
Side effects: Cloudflare's own verification email, once per new address:
  pending addresses stay listed and are never requested again.
Credentials: CLOUDFLARE_API_TOKEN (the project's CI token).
*/
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
import { readProject } from './project.js'
import { recipientsReport, siteRecipients } from './mail-recipients.js'

const API = 'https://api.cloudflare.com/client/v4'

export async function verifyRecipients ({ dir = process.cwd(), account, token, fetch = globalThis.fetch, log = console.log }) {
  const project = readProject(dir)
  if (project.legacy) return log('Proyecto legacy: sin verificaciones de correo.')
  if (!project.workerVars.MAIL_CLOUDFLARE) return log('Sin MAIL_CLOUDFLARE: Cloudflare Email Sending no está configurado; nada que verificar.')
  const recipients = siteRecipients(dir, project.workerVars)
  if (!recipients?.length) return log('Sin destinatarios de avisos: nada que verificar.')
  const call = async (method, body, page = 1) => {
    const response = await fetch(`${API}/accounts/${account}/email/routing/addresses${method === 'GET' ? `?per_page=50&page=${page}` : ''}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok || data.success === false) {
      const error = new Error(`Cloudflare ${method} email/routing/addresses: ${(data.errors || []).map(e => `${e.code} ${e.message}`).join('; ') || `HTTP ${response.status}`}`)
      error.status = response.status
      throw error
    }
    return data
  }
  const addresses = []
  try {
    for (let page = 1, pages = 1; page <= pages; page++) {
      const data = await call('GET', null, page)
      addresses.push(...data.result)
      pages = data.result_info?.total_pages || 1
    }
  } catch (error) {
    if (error.status === 401 || error.status === 403) return log('::notice::El token de CI no tiene permiso de Email Routing Addresses: rotarlo con `sh do new --only ci-token --apply` (mientras, los avisos van por la cuenta compartida).')
    throw error
  }
  const report = recipientsReport(recipients, addresses)
  if (report.verified.length) log(`Verificados (reciben por Cloudflare): ${report.verified.join(', ')}`)
  if (report.waiting.length) log(`Pendientes de confirmar (mientras, la cuenta compartida): ${report.waiting.join(', ')}`)
  for (const email of report.missing) await call('POST', { email })
  if (report.missing.length) log(`Verificación de Cloudflare pedida a: ${report.missing.join(', ')}`)
  return report
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const { account } = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
  await verifyRecipients({ account, token: process.env.CLOUDFLARE_API_TOKEN })
}
