import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, beforeEach, describe, test } from 'node:test'
import { createFormsWorker } from '../worker.js'
import { validateManifest } from '../manifest.js'
import { serialTime, planColumns } from '../sheets.js'
import { sameCellA1 } from '../providers/sheets.js'
import { ADMIN_TOKEN, applyMigration, createBindings, createFakeGoogle, credentials, sheetTab, submitRequest, tabRow, uploadRequest, withLength } from './helpers.js'

const SHEET_ID = 'sheet-0123456789abcdefghij'
const PAGE = '/alta/'
const FORM = 'form-alta'
const fields = [
  { name: 'Apodo', type: 'text' },
  { name: 'Email Personal', type: 'email' },
  { name: 'Servicios', type: 'checkbox' },
  { name: 'Cómo', type: 'area' },
  { name: 'Logo', type: 'file', max: 2, accept: 'image/*' },
  { name: '_sheetname', type: 'hidden' }
]
const sheetManifest = (sheet = { id: SHEET_ID, tab: 'Socios', account: 'second' }) => ({
  version: 1,
  site: 'example.test',
  project: 'acme-web',
  forms: { [`${PAGE}#${FORM}`]: 'alta' },
  specs: { alta: { id: FORM, lang: 'es', subject: 'Alta', to: ['owner@example.test', 'copia@example.test'], account: '', confirm: null, fields, sheet } }
})
// Pagada is manual, Mensajes a formula column filled down: neither is managed.
const HEADER = ['Timestamp', 'CC', 'URL', 'Apodo', 'Email Personal', 'Pagada', 'Servicios', 'Cómo', 'Logo', '_submission_id', 'Mensajes']
const WIDTH = HEADER.length
const old = n => ['45000.5', 'old@example.test', '', `Socia ${n}`, `s${n}@example.test`, 'sí', '❌', '', '', '', `=CONCAT(D${n})`]

let bindings
let google
let clock
let worker
let env
let tab

const now = () => clock
const jobs = async id => (await bindings.db.prepare('SELECT id, channel, state, last_error, attempts, provider_ref FROM forms_jobs WHERE submission_id = ? ORDER BY channel').bind(id).all()).results
const sheetJob = async id => (await jobs(id)).find(row => row.channel === 'sheet')
const reserved = id => bindings.db.prepare('SELECT row_number, status FROM forms_sheet_rows WHERE submission_id = ?').bind(id).first()
const admin = (path, init = {}) => worker.fetch(new Request(`https://example.test/api/forms/admin/${path}`, { method: 'POST', headers: { authorization: `Bearer ${ADMIN_TOKEN}` }, ...init }), env, null)
const writes = () => google.state.sheetCalls.filter(kind => kind === 'write').length

async function send (values, { id = crypto.randomUUID() } = {}) {
  const plain = []
  let index = 0
  for (const [name, value, fileName] of values) {
    if (!(value instanceof Blob)) {
      plain.push([name, value])
      continue
    }
    const response = await worker.fetch(await uploadRequest(value, { id, page: PAGE, form: FORM, field: name, index, fileName }), env, null)
    assert.equal(response.status, 200)
    plain.push([name, String(index++)])
  }
  const { request } = submitRequest(plain, { id, page: PAGE, form: FORM })
  const response = await worker.fetch(await withLength(request), env, null)
  return { id, response, body: await response.json() }
}

const member = [['Apodo', 'Loba'], ['Email Personal', 'loba@example.org'], ['Servicios', '✅'], ['Cómo', '=1+1 con 0034 y 😀']]

before(async () => { bindings = await createBindings() })
after(async () => { await bindings.dispose() })
beforeEach(async () => {
  for (const table of ['forms_sheet_rows', 'forms_drive_copies', 'forms_drive_files', 'forms_drive_folders', 'forms_uploads', 'forms_jobs', 'forms_submissions', 'forms_rate']) await bindings.db.prepare(`DELETE FROM ${table}`).run()
  google = createFakeGoogle()
  // Rows 2-3 hold members; rows 4-6 only the formula column and a manual note.
  tab = sheetTab({ title: 'Socios', rowCount: 12, rows: [HEADER, old(2), old(3), ['', '', '', '', '', 'nota', '', '', '', '', '=CONCAT(D4)'], ...[5, 6].map(n => Array.from({ length: WIDTH }, (_, c) => c === WIDTH - 1 ? `=CONCAT(D${n})` : ''))] })
  google.state.sheets.set(SHEET_ID, { access: new Set(['other@example.test']), tabs: [sheetTab({ sheetId: 7, title: 'Otra', rows: [['x']] }), tab] })
  clock = 1_800_000_000_000
  worker = createFormsWorker(sheetManifest(), { fetch: google.fetch, now })
  env = {
    FORMS_DB: bindings.db,
    FORMS_FILES: bindings.kv,
    FORMS_PROVIDER: 'gmail',
    FORMS_GMAIL_CREDENTIALS: JSON.stringify(credentials),
    FORMS_GMAIL_DEFAULT: 'main',
    FORMS_SENDER_NAME: 'Web Ejemplo',
    FORMS_ADMIN_TOKEN: ADMIN_TOKEN
  }
})

describe('Google Sheets export', () => {
  test('a submission fills the next row, only the managed cells, and keeps formulas and manual columns', async () => {
    const { id, body } = await send([...member, ['Servicios', 'extra'], ['Desconocido', 'x']])
    assert.equal(body.status, 'review')
    // Review: nothing is exported until a person approves it.
    assert.equal((await sheetJob(id)).last_error, 'review')
    assert.equal(writes(), 0)

    // A visitor value in `_sheetname` (old Apps Script field) chooses nothing.
    const accepted = await send([...member, ['_sheetname', 'Otra']])
    assert.equal(accepted.body.status, 'accepted')
    const job = await sheetJob(accepted.id)
    assert.equal(job.state, 'sent')
    assert.equal(job.provider_ref, 'Socios!4')
    const row = tabRow(tab, 4, WIDTH)
    assert.equal(row[0], serialTime(clock, 'Europe/Madrid'))
    assert.equal(serialTime(clock, 'Europe/Madrid'), Date.UTC(2027, 0, 15, 9, 0, 0) / 86400000 + 25569)
    assert.deepEqual(row.slice(1), ['owner@example.test, copia@example.test', 'https://example.test/alta/#form-alta', 'Loba', 'loba@example.org', 'nota', '✅', '=1+1 con 0034 y 😀', '', accepted.id, '=CONCAT(D4)'])
    assert.equal(tab.formats.get('4:0').numberFormat.type, 'DATE_TIME')
    assert.deepEqual(tabRow(tab, 3, WIDTH), old(3))
    assert.equal((await reserved(accepted.id)).status, 'exported')
    // The owner notice went as usual from the mail account; the sheet used its own.
    assert.equal(google.state.sent.length, 1)
    assert.equal((await jobs(accepted.id)).find(row => row.channel === 'owner').state, 'sent')

    // Approving the review submission exports it below.
    assert.equal((await admin(`jobs/${id}:sheet/release`)).status, 200)
    assert.equal((await sheetJob(id)).state, 'sent')
    assert.equal(tabRow(tab, 5, WIDTH)[6], '✅, extra')
    assert.equal(tabRow(tab, 5, WIDTH)[9], id)
  })

  test('a grid that ends just before the reserved row grows by appendDimension', async () => {
    tab.rowCount = 3
    for (const key of [...tab.cells.keys()]) if (Number(key.split(':')[0]) > 3) tab.cells.delete(key)
    const { id } = await send(member)
    assert.equal((await sheetJob(id)).state, 'sent')
    assert.equal(tab.rowCount, 4)
    assert.equal(tabRow(tab, 4, WIDTH)[9], id)
  })

  test('concurrent submissions reserve different rows', async () => {
    const results = await Promise.all([send(member), send(member), send(member)])
    const rows = await Promise.all(results.map(async ({ id }) => (await reserved(id)).row_number))
    assert.deepEqual([...rows].sort(), [4, 5, 6])
    for (const { id } of results) assert.equal((await sheetJob(id)).state, 'sent')
    assert.deepEqual(new Set([4, 5, 6].map(row => tabRow(tab, row, WIDTH)[9])), new Set(results.map(result => result.id)))
  })

  test('a lost write answer is reconciled by reading the same cells, without a second row', async () => {
    google.state.loseWrite = true
    const { id, body } = await send(member)
    assert.equal(body.status, 'accepted')
    assert.deepEqual([(await sheetJob(id)).state, (await sheetJob(id)).last_error], ['pending', 'sheet_unreachable'])
    assert.equal((await reserved(id)).status, 'writing')
    clock += 120_000
    await admin('dispatch')
    assert.equal((await sheetJob(id)).state, 'sent')
    assert.equal(writes(), 1, 'the readback proved the write; nothing is written again')
    assert.equal(tabRow(tab, 4, WIDTH)[9], id)
    assert.equal(tabRow(tab, 5, WIDTH)[9], '')
  })

  test('after an unclear write, other data in the row holds the export instead of overwriting', async () => {
    google.state.loseWrite = true
    const { id } = await send(member)
    tab.cells.set('4:3', 'Otra persona')
    clock += 120_000
    await admin('dispatch')
    assert.deepEqual([(await sheetJob(id)).state, (await sheetJob(id)).last_error], ['held', 'sheet_row_conflict'])
    assert.equal((await reserved(id)).status, 'hold')
    assert.equal(tab.cells.get('4:3'), 'Otra persona')
    // Once the sheet is fixed by hand, a release writes the same values again.
    tab.cells.delete('4:3')
    assert.equal((await admin(`jobs/${id}:sheet/release`)).status, 200)
    assert.equal((await sheetJob(id)).state, 'sent')
    assert.equal(tabRow(tab, 4, WIDTH)[3], 'Loba')
  })

  test('a row taken by someone else before the write moves the reservation below it', async () => {
    let first = true
    google.state.sheetHook = async (kind, { url }) => {
      if (kind === 'batchGet' && !url.searchParams.get('majorDimension') && first) {
        first = false
        tab.cells.set('4:3', 'Escrito a mano')
        tab.cells.set('4:9', 'otra-fila')
      }
    }
    const { id } = await send(member)
    assert.equal((await sheetJob(id)).state, 'sent')
    assert.equal((await reserved(id)).row_number, 5)
    assert.equal(tab.cells.get('4:3'), 'Escrito a mano')
    assert.equal(tabRow(tab, 5, WIDTH)[9], id)
  })

  test('a missing or repeated header column holds the export; the submission and its mail are unaffected', async () => {
    tab.cells.delete('1:7')
    const { id, body } = await send(member)
    assert.equal(body.status, 'accepted')
    assert.equal((await jobs(id)).find(row => row.channel === 'owner').state, 'sent')
    assert.deepEqual([(await sheetJob(id)).state, (await sheetJob(id)).last_error], ['held', 'sheet_header_missing'])
    assert.equal(await reserved(id), null)
    // The team adds the column (anywhere) and retries from the panel.
    tab.cells.set('1:11', 'Cómo')
    assert.equal((await admin(`jobs/${id}:sheet/release`)).status, 200)
    assert.equal((await sheetJob(id)).state, 'sent')
    assert.equal(tab.cells.get('4:11'), member[3][1])

    tab.cells.set('1:12', 'Apodo')
    const second = await send(member)
    assert.equal((await sheetJob(second.id)).last_error, 'sheet_header_duplicate')
  })

  test('the header is matched by name, not position', () => {
    assert.deepEqual(planColumns(['x', '_submission_id', 'Nombre', 'Timestamp', 3], ['Nombre', '_privado']), [[1, '_submission_id'], [2, 'Nombre'], [3, 'Timestamp']])
    assert.throws(() => planColumns(['Nombre'], ['Nombre']), { code: 'sheet_header_missing' })
  })

  test('access, scope, tab and account problems hold the export', async () => {
    google.state.sheets.get(SHEET_ID).access.clear()
    const denied = await send(member)
    assert.equal((await sheetJob(denied.id)).last_error, 'sheet_access_denied')

    google.state.sheets.get(SHEET_ID).access.add('other@example.test')
    tab.title = 'Socios 2025'
    const noTab = await send(member)
    assert.equal((await sheetJob(noTab.id)).last_error, 'sheet_tab_missing')
    tab.title = 'Socios'

    google.state.driveScope = false
    // A fresh isolate: tokens (and their scopes) are cached per isolate.
    worker = createFormsWorker(sheetManifest(), { fetch: google.fetch, now })
    const scope = await send(member)
    assert.equal((await sheetJob(scope.id)).last_error, 'sheet_scope_missing')
    google.state.driveScope = true
    worker = createFormsWorker(sheetManifest(), { fetch: google.fetch, now })

    // The writing account is not configured yet: held, then released once it is.
    env.FORMS_GMAIL_CREDENTIALS = JSON.stringify({ main: credentials.main })
    const pending = await send(member)
    assert.deepEqual([(await sheetJob(pending.id)).state, (await sheetJob(pending.id)).last_error], ['held', 'sheet_unconfigured'])
    assert.equal((await admin(`jobs/${pending.id}:sheet/release`)).status, 409)
    env.FORMS_GMAIL_CREDENTIALS = JSON.stringify(credentials)
    assert.equal((await admin(`jobs/${pending.id}:sheet/release`)).status, 200)
    assert.equal((await sheetJob(pending.id)).state, 'sent')

    // Another account behind the same reference is not the frozen authority.
    env.FORMS_GMAIL_CREDENTIALS = JSON.stringify({ ...credentials, second: { ...credentials.second, client_id: 'cid-other' } })
    assert.equal((await admin(`jobs/${denied.id}:sheet/release`)).status, 200)
    assert.equal((await sheetJob(denied.id)).last_error, 'authority_drift')
    assert.equal(writes(), 1)
  })

  test('a value above the cell limit is held before reserving a row, never truncated', async () => {
    const big = 'x'.repeat(20000)
    const { id, body } = await send([...member.slice(0, 3), ['Cómo', big], ['Cómo', big], ['Cómo', big]])
    assert.equal(body.status, 'accepted')
    assert.equal((await sheetJob(id)).last_error, 'sheet_cell_too_large')
    assert.equal(await reserved(id), null)
    assert.equal(writes(), 0)
  })

  test('files are stored in Drive by the owner notice and the row links them', async () => {
    const png = new Blob([new Uint8Array([137, 80, 78, 71, 1, 2, 3])], { type: 'image/png' })
    const { id } = await send([...member, ['Logo', png, 'logo.png'], ['Logo', png, 'logo2.png']])
    // The Drive job ends its invocation (subrequest budget); the next pass exports.
    assert.equal((await jobs(id)).find(row => row.channel === 'owner').state, 'sent')
    assert.equal((await sheetJob(id)).state, 'pending')
    await admin('dispatch')
    assert.equal((await sheetJob(id)).state, 'sent')
    const links = tabRow(tab, 4, WIDTH)[8].split(', ')
    assert.equal(links.length, 2)
    assert.ok(links.every(link => /^https:\/\/drive\.google\.com\/file\/d\/gen\d+\/view/.test(link)))
  })

  test('Drive down: the notice goes out and the row waits for the copy, then links it', async () => {
    google.state.uploadMode = 'down'
    const png = new Blob([new Uint8Array([137, 80, 78, 71, 1])], { type: 'image/png' })
    const { id } = await send([...member, ['Logo', png, 'logo.png']])
    assert.equal((await jobs(id)).find(row => row.channel === 'owner').state, 'sent')
    await admin('dispatch')
    assert.deepEqual([(await sheetJob(id)).state, (await sheetJob(id)).last_error], ['pending', 'sheet_files_pending'])
    assert.equal(writes(), 0)
    google.state.uploadMode = 'ok'
    clock += 31 * 60000
    await admin('dispatch')
    await admin('dispatch')
    assert.equal((await sheetJob(id)).state, 'sent')
    assert.match(tabRow(tab, 4, WIDTH)[8], /^https:\/\/drive\.google\.com\/file\/d\/gen\d+\/view/)
  })

  test('with files: public, the Drive files are shared with anyone and the row gets lh3 addresses', async () => {
    worker = createFormsWorker(sheetManifest({ id: SHEET_ID, tab: 'Socios', account: 'second', files: 'public' }), { fetch: google.fetch, now })
    const png = new Blob([new Uint8Array([137, 80, 78, 71, 9])], { type: 'image/png' })
    const { id } = await send([...member, ['Logo', png, 'a.png'], ['Logo', png, 'b.png']])
    await admin('dispatch')
    assert.equal((await sheetJob(id)).state, 'sent')
    const files = [...google.state.drive.values()].filter(file => !file.folder)
    assert.equal(files.length, 2)
    // Shared by the account whose Drive holds them (the owner notice's), not the sheet's.
    assert.ok(files.every(file => file.owner === 'sender@example.test' && file.permissions?.some(p => p.type === 'anyone' && p.role === 'reader' && p.allowFileDiscovery === false)))
    assert.equal(tabRow(tab, 4, WIDTH)[8], files.map(file => `https://lh3.googleusercontent.com/d/${file.id}`).join(', '))
  })

  test('files copied to another account, chosen in the panel, are shared by that account', async () => {
    worker = createFormsWorker(sheetManifest({ id: SHEET_ID, tab: 'Socios', account: 'second', files: 'public' }), {
      now,
      fetch: async (url, init) => String(url).startsWith('https://api.github.com/')
        ? new Response(JSON.stringify({ full_name: 'example/site', permissions: { push: true } }), { headers: { 'content-type': 'application/json', 'x-oauth-scopes': 'repo' } })
        : await google.fetch(url, init)
    })
    env.FORMS_ADMIN_REPO = 'example/site'
    google.state.uploadMode = 'down'
    const png = new Blob([new Uint8Array([137, 80, 78, 71, 9])], { type: 'image/png' })
    const { id } = await send([...member, ['Logo', png, 'a.png']])
    await bindings.db.prepare("INSERT INTO mail_routes (kind, account, updated_at) VALUES ('drive', 'second', 0)").run()
    google.state.uploadMode = 'ok'
    // Also a row that had already given up the links.
    await bindings.db.prepare("UPDATE forms_jobs SET state = 'held', last_error = 'sheet_files_missing' WHERE channel = 'sheet'").run()
    assert.equal((await admin(`submissions/${id}/copy/retry`, { headers: { authorization: `GitHub gho_${'a'.repeat(36)}` }, body: JSON.stringify({ account: 'other@example.test' }) })).status, 200)
    await bindings.db.prepare('DELETE FROM mail_routes').run()
    await admin('dispatch')
    assert.equal((await sheetJob(id)).state, 'sent')
    const [file] = [...google.state.drive.values()].filter(file => !file.folder && file.bytes.length)
    assert.deepEqual([file.owner, file.permissions?.length], ['other@example.test', 1])
  })

  test('a Drive that refuses public sharing holds the export before writing', async () => {
    worker = createFormsWorker(sheetManifest({ id: SHEET_ID, tab: 'Socios', account: 'second', files: 'public' }), { fetch: google.fetch, now })
    google.state.shareDenied = true
    const png = new Blob([new Uint8Array([137, 80, 78, 71, 9])], { type: 'image/png' })
    const { id } = await send([...member, ['Logo', png, 'a.png']])
    await admin('dispatch')
    assert.deepEqual([(await sheetJob(id)).state, (await sheetJob(id)).last_error], ['held', 'drive_share_rejected_403'])
    assert.equal(writes(), 0)
    assert.equal((await reserved(id)).status, 'reserved')
    google.state.shareDenied = false
    assert.equal((await admin(`jobs/${id}:sheet/release`)).status, 200)
    assert.equal((await sheetJob(id)).state, 'sent')
    assert.match(tabRow(tab, 4, WIDTH)[8], /^https:\/\/lh3\.googleusercontent\.com\/d\/gen\d+$/)
  })

  test('preview Workers (hold) store the submission and export nothing', async () => {
    env.FORMS_PROVIDER = 'hold'
    const { id } = await send(member)
    assert.deepEqual([(await sheetJob(id)).state, (await sheetJob(id)).last_error], ['held', 'delivery_disabled'])
    assert.equal(google.state.sheetCalls.length, 0)
  })

  test('a sheet job never counts as a sent mail', async () => {
    const { id } = await send(member)
    assert.equal((await reserved(id)).row_number, 4)
    const sent = (await bindings.db.prepare("SELECT COUNT(*) AS n FROM forms_jobs WHERE state = 'sent' AND channel <> 'sheet'").first()).n
    assert.equal(sent, 1)
  })

  test('sheet configuration comes only from the project and is validated', () => {
    assert.ok(validateManifest(sheetManifest({ id: SHEET_ID, tab: "Socios '25!", tz: 'America/Bogota', files: 'public' })))
    for (const sheet of [{ id: SHEET_ID }, { id: 'short', tab: 'Socios' }, { id: SHEET_ID, tab: 'a\nb' }, { id: SHEET_ID, tab: 'Socios', tz: 'Mars/Base' }, { id: SHEET_ID, tab: 'Socios', range: 'A:B' }, { id: SHEET_ID, tab: 'Socios', account: 'a b' }, { id: SHEET_ID, tab: 'Socios', files: 'publico' }]) {
      assert.throws(() => validateManifest(sheetManifest(sheet)), /forms_manifest_invalid_spec/)
    }
  })

  test('A1 answers are compared as cells, not strings', () => {
    assert.ok(sameCellA1('Socios!C7:C7', "'Socios'!C7"))
    assert.ok(sameCellA1("'Socios ''25!'!c7", "'Socios ''25!'!C$7"))
    assert.ok(!sameCellA1("'Socios'!C7:C8", "'Socios'!C7"))
    assert.ok(!sameCellA1("'Socio'!C7", "'Socios'!C7"))
  })
})

describe('migration 0012', () => {
  test('rebuilds forms_jobs with the sheet channel and keeps rows and triggers', async () => {
    const previous = await createBindings({ until: '0012' })
    try {
      const db = previous.db
      await db.prepare("INSERT INTO forms_submissions (id, form_key, page, digest, status, fields, created_at) VALUES ('s-0123456789abcdef', '/#f', '/', 'd', 'accepted', '[]', 1)").run()
      await db.prepare("INSERT INTO forms_jobs (id, submission_id, channel, state, authority, next_attempt_at, updated_at, sent_via) VALUES ('s-0123456789abcdef:owner', 's-0123456789abcdef', 'owner', 'sent', '{}', 1, 1, '{\"provider\":\"brevo\"}')").run()
      await assert.rejects(db.prepare("INSERT INTO forms_jobs (id, submission_id, channel, state, authority, next_attempt_at, updated_at) VALUES ('x:sheet', 's-0123456789abcdef', 'sheet', 'pending', '{}', 1, 1)").run())
      await applyMigration(db, '0012_forms_sheets.sql')
      const row = await db.prepare('SELECT channel, state, sent_via FROM forms_jobs').first()
      assert.deepEqual({ ...row }, { channel: 'owner', state: 'sent', sent_via: '{"provider":"brevo"}' })
      await db.prepare("INSERT INTO forms_jobs (id, submission_id, channel, state, authority, next_attempt_at, updated_at) VALUES ('s-0123456789abcdef:sheet', 's-0123456789abcdef', 'sheet', 'pending', '{}', 1, 1)").run()
      await assert.rejects(db.prepare("UPDATE forms_jobs SET authority = '{\"a\":1}' WHERE channel = 'sheet'").run(), /forms_job_authority_immutable/)
      await db.prepare("INSERT INTO forms_sheet_rows (submission_id, destination, row_number, columns, payload, status, updated_at) VALUES ('s-0123456789abcdef', 'x#0', 4, '[]', '[]', 'writing', 1)").run()
      await assert.rejects(db.prepare('UPDATE forms_sheet_rows SET row_number = 5').run(), /forms_sheet_row_frozen/)
      await assert.rejects(db.prepare("INSERT INTO forms_sheet_rows (submission_id, destination, row_number, columns, payload, status, updated_at) VALUES ('other', 'x#0', 4, '[]', '[]', 'reserved', 1)").run())
    } finally {
      await previous.dispose()
    }
  })
})

test('Hugo publishes the sheet of a Worker form, and none without it', t => {
  if (spawnSync('hugo', ['version']).status !== 0) return t.skip('Hugo unavailable')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sansoul-form-sheet-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const core = new URL('../../', import.meta.url)
  fs.cpSync(new URL('layouts/partials', core), path.join(root, 'layouts/partials'), { recursive: true })
  fs.cpSync(new URL('i18n', core), path.join(root, 'i18n'), { recursive: true })
  fs.writeFileSync(path.join(root, 'hugo.yml'), 'baseURL: https://fixture.example/\nparams:\n  mail: owner@fixture.example\n')
  fs.writeFileSync(path.join(root, 'layouts/partials/icon.html'), '{{ return "" }}')
  const form = (id, sheet) => `{{ partial "blocks/form" (dict "Page" . "section" (dict "id" "${id}") "form" (dict "id" "${id}" "subject" "Alta"${sheet ? ` "sheet" (dict ${sheet})` : ''}) "inputs" (slice (dict "type" "text" "name" "Apodo"))) }}`
  fs.writeFileSync(path.join(root, 'layouts/index.html'), form('form-alta', `"id" "${SHEET_ID}" "tab" "Socios" "account" "lagrantribunomada" "files" "public"`) + form('form-otro'))
  const result = spawnSync('hugo', ['--source', root, '--quiet'], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stdout + result.stderr)
  const dir = path.join(root, 'public/_forms')
  const specs = Object.fromEntries(fs.readdirSync(dir).map(file => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'))).map(spec => [spec.id, spec]))
  assert.deepEqual(specs['form-alta'].sheet, { id: SHEET_ID, tab: 'Socios', account: 'lagrantribunomada', files: 'public' })
  assert.equal(specs['form-otro'].sheet, undefined)
})
