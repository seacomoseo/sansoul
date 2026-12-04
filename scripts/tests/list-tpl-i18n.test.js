import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const read = file => fs.readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8')

test('every engine language translates see_more', () => {
  for (const lang of fs.readdirSync(new URL('../../i18n', import.meta.url))) {
    assert.match(read(`i18n/${lang}`), /^see_more: \S/m, lang)
  }
})

test('type list templates resolve inline i18n and get strings', () => {
  assert.match(read('layouts/partials/blocks/list.html'), /\$tpl = partial "sections\/merged-shortcodes" \(dict "items" \$tpl "Page" page\)/)
})
