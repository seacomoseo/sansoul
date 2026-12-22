import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '../..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')

test('form modules avoid selectors that throw in older browsers', () => {
  const dir = path.join(root, 'assets/js')
  for (const file of fs.readdirSync(dir).filter(name => /^(?:form-.*|modals|player|scroll-top)\.js$/.test(name))) {
    const code = read(`assets/js/${file}`).replace(/^\s*\/\/.*$/gm, '')
    assert.doesNotMatch(code, /:(?:has|is|where)\(/, file)
  }
})

test('public JavaScript is compiled to ES2019 in both build modes', () => {
  assert.match(read('layouts/partials/scripts.html'), /"target"\s+"es2019"/)
  assert.match(read('layouts/partials/files/script-entry.html'), /"format" "esm" "minify" true "target" "es2019"/)
  assert.match(read('hugo.production.yml'), /js:\n\s+version: 2019/)
})

test('only Apps Script forms reject single quotes', () => {
  assert.match(read('assets/js/form-validate.js'), /prov === 'gas'\) form\.querySelectorAll\(/)
})
