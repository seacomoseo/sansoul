import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

// 14.39: product purchase notice (CMS `commerce_notice`) next to the buy box and in the
// cart products JSON, the CMS field, and the cart's default destination country.
test('commerce_notice renders under the buy box and travels to the cart; the CMS field is optional Markdown', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sansoul-commerce-notice-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  await fs.mkdir(path.join(root, 'layouts'), { recursive: true })
  await fs.cp(new URL('../../layouts/partials', import.meta.url), path.join(root, 'layouts/partials'), { recursive: true })
  await fs.cp(new URL('../../data', import.meta.url), path.join(root, 'data'), { recursive: true })
  await fs.cp(new URL('../../i18n', import.meta.url), path.join(root, 'i18n'), { recursive: true })
  await fs.mkdir(path.join(root, 'content/product'), { recursive: true })
  await fs.writeFile(path.join(root, 'hugo.yml'), 'baseURL: https://fixture.example/\ndefaultContentLanguage: es\n')
  await fs.writeFile(path.join(root, 'layouts/partials/icon.html'), '{{ return "" }}')
  await fs.writeFile(path.join(root, 'data/commerce.yml'), [
    'enabled: true',
    'currency: eur',
    'totals_policy:',
    '  version: v1',
    '  default_country: ES',
    '  destinations:',
    '    ES: &rule',
    '      tax: { mode: inclusive, rate_percent: 21 }',
    '      shipping: { amount: 6, tax: { mode: inclusive, rate_percent: 21 } }',
    '    AT: *rule',
    '    FR: *rule',
    ''
  ].join('\n'))
  const product = (slug, extra) => `---\ntitle: ${slug}\ntype: product\nslug: ${slug}\nprice: 120\ncommerce_id: ${extra.id}\nsku: SKU-${slug.toUpperCase()}\ncommerce_active: ${extra.active ?? true}\n${extra.notice ? `commerce_notice: ${JSON.stringify(extra.notice)}\n` : ''}---\n`
  await fs.writeFile(path.join(root, 'content/product/kit.md'), product('kit', { id: '11111111-1111-4111-8111-111111111111', notice: 'Para institutos te conviene el **[pack de 3](/producto/pack/)**.' }))
  await fs.writeFile(path.join(root, 'content/product/pack.md'), product('pack', { id: '22222222-2222-4222-8222-222222222222' }))
  await fs.writeFile(path.join(root, 'content/product/off.md'), product('off', { id: '33333333-3333-4333-8333-333333333333', active: false, notice: 'No debe salir.' }))
  await fs.writeFile(path.join(root, 'layouts/index.html'), `
    {{ range where site.RegularPages "Type" "product" }}<section id="{{ .Slug }}">{{ partial "commerce/product-notice" . }}</section>{{ end }}
    <section id="summary">{{ partial "commerce/summary" hugo.Data.commerce }}</section>
    {{ $list := slice }}{{ range where site.RegularPages "Type" "product" }}{{ $list = $list | append (dict "slug" .Slug "notice" (.Params.commerce_notice | default "" | markdownify | string)) }}{{ end }}
    <script type="application/json" id="products">{{ $list | jsonify | safeJS }}</script>
    <script type="application/json" id="schema">{{ partial "cms/config/collections/pages" hugo.Data.cms.es | jsonify | safeJS }}</script>
  `)
  const run = spawnSync('hugo', ['--source', root], { encoding: 'utf8' })
  assert.equal(run.status, 0, run.stdout + run.stderr)
  const html = await fs.readFile(path.join(root, 'public/index.html'), 'utf8')
  const section = id => html.match(new RegExp(`<section id="${id}">([\\s\\S]*?)</section>`))[1]
  assert.match(section('kit'), /class="commerce__product-notice" role="note"/)
  assert.match(section('kit'), /<strong><a href="\/producto\/pack\/">pack de 3<\/a><\/strong>/)
  assert.equal(section('pack').trim(), '', 'no notice without the field')
  assert.equal(section('off').trim(), '', 'an inactive product shows no notice')
  // The cart line reads the same Markdown rendered as HTML.
  const products = JSON.parse(html.match(/id="products">([\s\S]*?)<\/script>/)[1])
  assert.match(products.find(item => item.slug === 'kit').notice, /<a href="\/producto\/pack\/">pack de 3<\/a>/)
  // Cart destination: the default country is selected; the others follow (commerce.js sorts them by name).
  assert.match(section('summary'), /<option value="ES" selected>ES<\/option>/)
  assert.doesNotMatch(section('summary'), /value="AT" selected/)
  // The CMS field: optional Markdown with links only, translatable.
  const fields = JSON.parse(html.match(/id="schema">([\s\S]*?)<\/script>/)[1])
  const field = Object.assign({}, ...fields)['&page_commerce_notice']
  assert.equal(field.name, 'commerce_notice')
  assert.equal(field.widget, 'markdown')
  assert.equal(field.required, false)
  assert.deepEqual(field.editor_components, ['link'])
  assert.equal(field.i18n, true)
  // The shell template sends the notice with each product.
  const shell = await fs.readFile(new URL('../../layouts/partials/commerce/shell.html', import.meta.url), 'utf8')
  assert.match(shell, /"notice" \(\.Params\.commerce_notice \| default "" \| markdownify \| string\)/)
  assert.match(shell, /data-line-notice/)
})
