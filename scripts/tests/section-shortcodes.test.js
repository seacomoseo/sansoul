import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

test('section shortcodes resolve strings and keep the type of every other value', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sansoul-section-shortcodes-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  await fs.mkdir(path.join(root, 'layouts'), { recursive: true })
  await fs.mkdir(path.join(root, 'content'), { recursive: true })
  await fs.cp(new URL('../../layouts/partials', import.meta.url), path.join(root, 'layouts/partials'), { recursive: true })
  await fs.cp(new URL('../../layouts/shortcodes', import.meta.url), path.join(root, 'layouts/shortcodes'), { recursive: true })
  await fs.cp(new URL('../../data', import.meta.url), path.join(root, 'data'), { recursive: true })
  await fs.writeFile(path.join(root, 'hugo.yml'), 'baseURL: https://fixture.example/\ndisableKinds: [taxonomy, term, RSS, sitemap, robotsTXT, 404]\n')
  await fs.writeFile(path.join(root, 'content/_index.md'), '---\ntitle: Home\ncontact:\n  mail: hola@example.com\n---\n')
  await fs.writeFile(path.join(root, 'layouts/index.html'), `
    {{ $sections := slice (dict "fit" 1 "ratio" 0.5 "boxes" (slice (dict "cols" 2 "links" (slice (dict "label" "{{ get contact.mail }}" "order" 3))))) (dict "id" "plain" "fit" 1) }}
    {{ $out := partial "sections/merged-shortcodes" (dict "items" $sections "Page" .) }}
    {{ $first := index $out 0 }}{{ $box := index $first.boxes 0 }}{{ $link := index $box.links 0 }}
    <p id="types">{{ printf "%T %T %T %T %T" $first.fit $first.ratio $box.cols $link.order (index $out 1).fit }}</p>
    <p id="label">{{ $link.label }}</p>
    <p id="eq">{{ eq $first.fit 1 }}</p>
  `)
  const run = spawnSync('hugo', ['--source', root], { encoding: 'utf8' })
  assert.equal(run.status, 0, run.stdout + run.stderr)
  const html = await fs.readFile(path.join(root, 'public/index.html'), 'utf8')
  const text = id => html.match(new RegExp(`<p id="?${id}"?>([\\s\\S]*?)</p>`))[1]
  assert.equal(text('types'), 'int float64 int int int')
  assert.equal(text('label'), 'hola@example.com')
  assert.equal(text('eq'), 'true')
})
