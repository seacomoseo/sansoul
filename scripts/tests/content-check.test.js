import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { findText, literalText } from '../content-check.js'

const script = fileURLToPath(new URL('../content-check.js', import.meta.url))
const engine = path.dirname(path.dirname(script))

test('literal copy is reported and lookups, icons and keywords are not', () => {
  assert.equal(literalText('Contacto'), 'Contacto')
  assert.equal(literalText('{{ get services.title }}'), '')
  assert.equal(literalText('{{< get org.mail >}}'), '')
  assert.equal(literalText('::copyright:: {{< internal-link legal >}}'), '')
  assert.equal(literalText('[[::play_arrow::]](#video "{dark dot}")'), '')
  assert.equal(literalText('hide'), '')
  assert.equal(literalText('+34 600 000 000'), '')
  assert.ok(literalText('[[::play_arrow:: Play]](#video)'))
})

test('findText skips CMS labels and get directives and keeps paths', () => {
  const found = findText({
    name: 'Common ➡️ Services',
    id: 'services',
    boxes: [{
      get: [{ from: 'services.title', to: 'title' }],
      title: '{{ get services.sub }}',
      boxes: [{ md: 'Texto fijo', img: '/u/a.jpg', url: '/contacto/' }],
      inputs: [{ type: 'text', name: 'Name', label: 'Nombre' }]
    }]
  })
  assert.deepEqual(found.map(item => item.path), ['boxes[0].boxes[0].md', 'boxes[0].inputs[0].label'])
})

test('the command scans sections, type templates and page tpl only', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sansoul-content-check-'))
  try {
    fs.writeFileSync(path.join(root, 'package.json'), '{}')
    fs.symlinkSync(path.join(engine, 'node_modules'), path.join(root, 'node_modules'))
    fs.mkdirSync(path.join(root, 'data', 'section'), { recursive: true })
    fs.mkdirSync(path.join(root, 'data', 'types'), { recursive: true })
    fs.mkdirSync(path.join(root, 'content', 'single'), { recursive: true })
    fs.writeFileSync(path.join(root, 'data', 'section', 'hero.yml'), 'name: Hero\nboxes:\n- title: Hola\n- get:\n  - from: hero.md\n    to: md\n')
    fs.writeFileSync(path.join(root, 'data', 'types', 'blog.yml'), 'title: Blog\ntpl:\n  list:\n    label: Leer más\n')
    fs.writeFileSync(path.join(root, 'content', 'single', '_home.es.md'), '---\ntitle: Inicio\nhero:\n  md: Bienvenida\ntpl:\n  sections:\n  - file: hero\n---\n')
    const brief = spawnSync(process.execPath, [script, '--json'], { cwd: root, encoding: 'utf8' })
    assert.equal(brief.status, 0)
    const results = JSON.parse(brief.stdout)
    assert.deepEqual(results.map(item => item.file).sort(), ['data/section/hero.yml', 'data/types/blog.yml'])
    const strict = spawnSync(process.execPath, [script, '--strict'], { cwd: root, encoding: 'utf8' })
    assert.equal(strict.status, 1)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('findFormKeys reports submission keys that change with the language', async () => {
  const { findFormKeys } = await import('../content-check.js')
  const inputs = [
    { type: 'text', name: 'Nombre', label: '{{ get contact.name }}' },
    { type: 'text', name: '{{ get contact.mail }}' },
    { type: 'radio', name: 'Presupuesto', label: '{{ get budget.label }}', items: [{ label: '{{ get budget.a }}' }, { key: 'B', label: '{{ get budget.b }}' }, { label: '40-100' }] },
    { type: 'checks', name: 'Estilo', label: '{{ get style.label }}', items: [{ label: 'Elegante' }, { key: 'Estilo ➡️ Original', label: '{{ get style.b }}' }] },
    { type: 'hidden', name: 'Origen', label: '{{ get origin }}' }
  ]
  const found = findFormKeys({ boxes: [{ inputs }] }).map(item => item.path)
  assert.deepEqual(found, [
    'boxes[0].inputs[1].name',
    'boxes[0].inputs[2].items[0]',
    'boxes[0].inputs[3].items[0]',
    'boxes[0].inputs[4].label'
  ])
})
