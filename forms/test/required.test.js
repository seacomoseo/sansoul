import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, test } from 'node:test'
import { missesRequired, parseSubmission } from '../intake.js'
import { validateManifest } from '../manifest.js'
import { manifest as base } from './helpers.js'

// Server copy of the browser rules: a POST that skips data-req / data-req-if is
// kept for review (required_missing), never rejected or lost.
const specs = [
  { name: 'Nombre', type: 'text', required: true },
  { name: 'Motivo', type: 'select' },
  { name: 'Detalle', type: 'area', reqIf: 'Motivo', showIf: 'Motivo' },
  { name: 'Teléfono', type: 'tel', reqIf: 'Llamar' },
  { name: 'Llamar', type: 'checkbox' },
  { name: 'WEB', type: 'checkbox', required: true, group: '5' },
  { name: 'SEO', type: 'checkbox', required: true, group: '5' },
  { name: 'CV', type: 'file', showIf: '{Motivo}', reqIf: '{Motivo}' }
]
const cv = { field: 'CV' }
// The browser sends unchecked boxes as ❌ and hidden fields as they are.
const ok = [['Nombre', 'Ana'], ['Motivo', ''], ['Detalle', ''], ['Teléfono', ''], ['Llamar', '❌'], ['WEB', '✅'], ['SEO', '❌']]
const set = (name, value) => ok.map(([key, current]) => [key, key === name ? value : current])

describe('required fields on the server', () => {
  test('always required fields and boxes', () => {
    assert.equal(missesRequired(specs, ok, []), false)
    assert.equal(missesRequired(specs, set('Nombre', ''), []), true)
    assert.equal(missesRequired(specs, ok.filter(([key]) => key !== 'Nombre'), []), true)
  })

  test('a checks group needs any of its boxes', () => {
    assert.equal(missesRequired(specs, set('WEB', '❌'), []), true)
    assert.equal(missesRequired(specs, set('WEB', '❌').map(([key, value]) => [key, key === 'SEO' ? '✅' : value]), []), false)
  })

  test('a field hidden by showIf is not required, even when it travels empty', () => {
    const motivo = set('Motivo', 'Empleo')
    assert.equal(missesRequired(specs, motivo, []), true)
    assert.equal(missesRequired(specs, motivo.map(([key, value]) => [key, key === 'Detalle' ? 'x' : value]), [cv]), false)
  })

  test('reqIf follows other fields; an unchecked box is no value', () => {
    assert.equal(missesRequired(specs, set('Llamar', '✅'), []), true)
    assert.equal(missesRequired(specs, set('Llamar', '✅').map(([key, value]) => [key, key === 'Teléfono' ? '+34 600' : value]), []), false)
  })

  test('a name shared by a hidden box still counts through the shown one', () => {
    const shared = [
      { name: 'Extra', type: 'checkbox', required: true, group: '1' },
      { name: 'Modo', type: 'checkbox' },
      { name: 'Extra', type: 'checkbox', showIf: 'Modo' }
    ]
    assert.equal(missesRequired(shared, [['Extra', '✅'], ['Modo', '❌'], ['Extra', '❌']], []), false)
    assert.equal(missesRequired(shared, [['Extra', '❌'], ['Modo', '❌'], ['Extra', '❌']], []), true)
  })

  test('the manifest rejects malformed rules', () => {
    const withField = field => ({ ...base, specs: { ...base.specs, contact: { ...base.specs.contact, fields: [field] } } })
    assert.throws(() => validateManifest(withField({ name: 'a', type: 'text', required: 'yes' })), /forms_manifest_invalid_spec/)
    assert.throws(() => validateManifest(withField({ name: 'a', type: 'text', showIf: 7 })), /forms_manifest_invalid_spec/)
    assert.ok(validateManifest(withField({ name: 'a', type: 'text', showIf: Array.from({ length: 40 }, (_, i) => `Opción ${i}`).join('||') })), 'long conditions are valid')
    assert.throws(() => validateManifest(withField({ name: 'a', type: 'checkbox', group: 3 })), /forms_manifest_invalid_spec/)
    assert.ok(validateManifest(withField({ name: 'a', type: 'checkbox', required: true, reqIf: 'b', showIf: 'c', group: '1' })))
  })

  test('a submission without a required field is kept for review', async () => {
    const manifest = { ...base, specs: { ...base.specs, footer: { ...base.specs.footer, fields: [{ name: 'Email', type: 'email', required: true }] } } }
    const form = email => {
      const data = new FormData()
      for (const [name, value] of [['_submission_id', crypto.randomUUID()], ['_page', '/es/'], ['_form', 'form-footer'], ['_gotcha', ''], ['Email', email]]) data.append(name, value)
      return data
    }
    const missing = await parseSubmission(form(''), manifest)
    assert.equal(missing.status, 'review')
    assert.deepEqual(missing.reasons, ['required_missing'])
    assert.equal((await parseSubmission(form('ana@example.test'), manifest)).status, 'accepted')
  })
})

test('Hugo publishes the browser rules of each field', t => {
  if (spawnSync('hugo', ['version']).status !== 0) return t.skip('Hugo unavailable')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sansoul-form-rules-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const core = new URL('../../', import.meta.url)
  fs.cpSync(new URL('layouts/partials', core), path.join(root, 'layouts/partials'), { recursive: true })
  fs.cpSync(new URL('i18n', core), path.join(root, 'i18n'), { recursive: true })
  fs.writeFileSync(path.join(root, 'hugo.yml'), 'baseURL: https://fixture.example/\nparams:\n  mail: owner@fixture.example\n')
  fs.writeFileSync(path.join(root, 'layouts/partials/icon.html'), '{{ return "" }}')
  const inputs = [
    { type: 'text', name: 'Nombre', req: true },
    { type: 'select', name: 'Motivo', items: [{ label: 'Empleo' }] },
    { type: 'area', name: 'Detalle', req: true, show_if: 'Motivo' },
    { type: 'phone', name: 'Teléfono', req_if: 'Llamar' },
    { type: 'check', name: 'Llamar' },
    { type: 'checks', name: 'Servicios', req: true, items: [{ label: 'WEB', key: 'WEB' }, { label: 'SEO', key: 'SEO' }] },
    { type: 'checks', name: 'Extras', show_if: 'WEB', items: [{ label: 'Blog', req: true }, { label: 'Tienda' }, { label: 'Agotado', req: true, disabled: true }] },
    { type: 'hidden', name: 'Origen', label: 'web', req: true, show_if: 'WEB' },
    { type: 'select', name: 'Plan', req_if: 'Plan "A"', items: [{ label: 'Uno' }] }
  ]
  fs.mkdirSync(path.join(root, 'layouts'), { recursive: true })
  fs.writeFileSync(path.join(root, 'layouts/index.html'), `{{ partial "blocks/form" (dict "Page" . "section" (dict "id" "fixture") "form" (dict "id" "form-rules" "subject" "Test") "inputs" (transform.Unmarshal \`${JSON.stringify(inputs)}\`)) }}`)
  const result = spawnSync('hugo', ['--source', root, '--quiet'], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stdout + result.stderr)
  const dir = path.join(root, 'public/_forms')
  const [file] = fs.readdirSync(dir)
  const { fields } = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'))
  assert.deepEqual(fields, [
    { name: 'Nombre', type: 'text', required: true },
    { name: 'Motivo', type: 'select' },
    { name: 'Detalle', type: 'area', reqIf: 'Motivo', showIf: 'Motivo' },
    { name: 'Teléfono', type: 'tel', reqIf: 'Llamar' },
    { name: 'Llamar', type: 'checkbox' },
    { name: 'WEB', type: 'checkbox', required: true, group: '5' },
    { name: 'SEO', type: 'checkbox', required: true, group: '5' },
    { name: 'Extras ➡️ Blog', type: 'checkbox', reqIf: 'WEB', showIf: 'WEB' },
    { name: 'Extras ➡️ Tienda', type: 'checkbox', showIf: 'WEB' },
    { name: 'Extras ➡️ Agotado', type: 'checkbox', showIf: 'WEB' },
    { name: 'Origen', type: 'hidden' },
    { name: 'Plan', type: 'select', reqIf: 'Plan "A"' }
  ])
  // The same rules drive the browser.
  const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8')
  const tag = name => html.match(new RegExp(`<(input|textarea)[^>]*name="${name}"[^>]*>`))[0]
  assert.match(tag('Nombre'), / data-req /)
  assert.match(tag('Detalle'), / data-req-if="Motivo"/)
  assert.match(tag('Extras ➡️ Blog'), / data-req-if="WEB"/)
  // Quotes stay inside the attribute, so the browser reads the whole condition.
  assert.match(html, /<select[^>]*name="Plan" data-req-if="Plan &(#34|quot);A&(#34|quot);"/)
})
