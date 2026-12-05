import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('../content-format.js', import.meta.url))
const engine = path.dirname(path.dirname(script))

test('groups follow the page sections, fields follow customs and YAML matches the CMS', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sansoul-content-format-'))
  const write = (name, value) => {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true })
    fs.writeFileSync(path.join(root, name), value)
  }
  const read = name => fs.readFileSync(path.join(root, name), 'utf8')
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: 'utf8' })
  try {
    write('package.json', '{}')
    fs.symlinkSync(path.join(engine, 'node_modules'), path.join(root, 'node_modules'))
    write('data/section/first.yml', 'boxes:\n  - get:\n      - from: first.title\n        to: title\n')
    write('data/section/second.yml', 'boxes:\n- md: "{{ get second.title }}"\n')
    write('data/customs.yml', '- name: second\n  fields:\n  - var: title\n- name: first\n  fields:\n  - var: id\n  - var: title\n')
    write('content/single/_home.es.md', '---\ntitle: "Inicio"\ntpl:\n  sections:\n    - file: first\n    - file: second\nsecond:\n  title: Dos\nfirst:\n  title: \'Uno\'\n  id: uno\n---\n\nCuerpo  \n')
    assert.match(run().stdout, /would format {2}content\/single\/_home\.es\.md/)
    assert.equal(run('--write').status, 0)
    assert.equal(read('content/single/_home.es.md'), '---\ntitle: Inicio\ntpl:\n  sections:\n  - file: first\n  - file: second\nfirst:\n  id: uno\n  title: Uno\nsecond:\n  title: Dos\n---\n\nCuerpo  \n')
    assert.match(read('data/customs.yml'), /^- name: first\n[\s\S]*- name: second\n/)
    assert.match(run().stdout, /0 file\(s\) to rewrite, 0 skipped/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('page dates are unquoted full timestamps and redirects are inline', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sansoul-content-format-'))
  const write = (name, value) => {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true })
    fs.writeFileSync(path.join(root, name), value)
  }
  const read = name => fs.readFileSync(path.join(root, name), 'utf8')
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: 'utf8' })
  try {
    write('package.json', '{}')
    fs.symlinkSync(path.join(engine, 'node_modules'), path.join(root, 'node_modules'))
    write('content/blog/a.es.md', "---\ndate: '2025-08-15'\nmod: 2025-09-01 10:30\nend: \"2025-09-02 00:00:00\"\n---\n")
    write('data/redirects.yml', '# old URLs\n- from: /qr\n  to: /\n- from: "/a,b"\n  to: /c/#d\n  status: 302\n')
    assert.equal(run('--write').status, 0)
    assert.equal(read('content/blog/a.es.md'), '---\ndate: 2025-08-15 00:00:00\nmod: 2025-09-01 10:30:00\nend: 2025-09-02 00:00:00\n---\n')
    assert.equal(read('data/redirects.yml'), "# old URLs\n- { from: /qr ,  to: / }\n- { from: '/a,b' ,  to: /c/#d ,  status: 302 }\n")
    assert.match(run().stdout, /0 file\(s\) to rewrite, 0 skipped/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
