import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')

test('the CMS loads the latest Sveltia, without a version or integrity', () => {
  const script = read('layouts/partials/cms/index.html').match(/<script[^>]+unpkg[^>]+>/)[0]
  assert.equal(script, '<script src="https://unpkg.com/@sveltia/cms/dist/sveltia-cms.js">')
})

test('the names of the variables of Sveltia, which change, stay in the tokens file', () => {
  const files = [
    ...readdirSync(new URL('../../assets/js/cms/', import.meta.url)).map(name => `assets/js/cms/${name}`),
    ...['forms', 'mail', 'orders'].map(name => `assets/js/${name}-panel/index.js`),
    'assets/js/panel-theme.js',
    'assets/css/cms-help.css',
    'assets/css/cms/sveltia-cms/_hint.scss',
    'assets/css/cms/sveltia-cms/widgets/_object.scss'
  ]
  for (const file of files) assert.doesNotMatch(read(file), /--sui-/, file)
  for (const line of read('assets/css/cms/_tokens.scss').split('\n').filter(line => line.includes('--sui-'))) {
    assert.match(line, /var\(--sui-[\w-]+, .+\);$/, `fallback value: ${line}`)
  }
})
