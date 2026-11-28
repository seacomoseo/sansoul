import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { migrateSource, migrateProject } from '../migrations/14.31.0-link-title-blocks.js'

test('legacy square link blocks become braces with spaces and lock', () => {
  const cases = [
    ['[[::play_arrow:: Play]](#video-full "[dark-dot]")', '[[::play_arrow:: Play]](#video-full "{dark dot}")'],
    ['[[Facebook]](https://www.facebook.com/x/ "[nofollow light-dot-sm]")', '[[Facebook]](https://www.facebook.com/x/ "{lock light dot sm}")'],
    ['[Legal](/aviso/ "Aviso legal [noindex]")', '[Legal](/aviso/ "Aviso legal {lock}")'],
    ['[A](/a \'[nofollow lock blank]\')', '[A](/a \'{lock blank}\')'],
    ['"social": "[[F]](https://f.example/ \\"[nofollow light-dot-sm]\\")"', '"social": "[[F]](https://f.example/ \\"{lock light dot sm}\\")"'],
    ['[[Go]](https://x.example/a_(b) "[ga4:lead cta]")', '[[Go]](https://x.example/a_(b) "{ga4:lead cta}")']
  ]
  for (const [before, after] of cases) assert.equal(migrateSource(before), after)
})

test('current blocks, plain titles and unknown tokens stay as they are', () => {
  const warnings = []
  const keep = [
    '[[Go]](https://x.example/ "{lock light}")',
    '[Go](https://x.example/ "Title with [brackets] inside text")',
    '[Go](https://x.example/ "[unknown-thing]")',
    'Text [dark-dot] outside any link'
  ].join('\n')
  assert.equal(migrateSource(keep, { onWarning: message => warnings.push(message) }), keep)
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /unknown-thing/)
})

test('project migration rewrites content, data and hugo.yml and is idempotent', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sansoul-link-title-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  await fs.mkdir(path.join(root, 'content'), { recursive: true })
  await fs.mkdir(path.join(root, 'data/section'), { recursive: true })
  await fs.writeFile(path.join(root, 'content/global.de.yml'), 'social: |-\n  [[::brand:facebook:: Facebook]](https://www.facebook.com/x/ "[nofollow light-dot-sm]")\n')
  await fs.writeFile(path.join(root, 'data/section/home.yml'), 'md: \'[[::play_arrow:: Play]](#video-full "[dark-dot]")\'\n')
  await fs.writeFile(path.join(root, 'hugo.yml'), 'params:\n  note: "[x](/y \\"[noindex]\\")"\n')
  const first = migrateProject(root, { onWarning: () => {} })
  assert.deepEqual(first.files.sort(), ['content/global.de.yml', 'data/section/home.yml', 'hugo.yml'])
  assert.match(await fs.readFile(path.join(root, 'content/global.de.yml'), 'utf8'), /"\{lock light dot sm\}"/)
  assert.match(await fs.readFile(path.join(root, 'data/section/home.yml'), 'utf8'), /"\{dark dot\}"/)
  assert.match(await fs.readFile(path.join(root, 'hugo.yml'), 'utf8'), /\\"\{lock\}\\"/)
  assert.equal(migrateProject(root, { onWarning: () => {} }).changed, false)
})
