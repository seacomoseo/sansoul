import assert from 'node:assert/strict'
import { test } from 'node:test'
import { spamReasons } from '../antispam.js'
import { parseSubmission } from '../intake.js'

const manifest = {
  version: 1,
  forms: { '/alta/#form-alta': 'alta' },
  specs: {
    alta: {
      id: 'form-alta',
      lang: 'es',
      subject: 'Alta',
      to: ['owner@example.test'],
      account: '',
      confirm: null,
      fields: ['Web', 'Instagram', 'Facebook', 'Vídeo'].map(name => ({ name, type: 'text' })).concat({ name: 'Nombre', type: 'text', required: true }, { name: 'Resumen', type: 'area' })
    }
  }
}
const parse = async fields => {
  const data = new FormData()
  for (const [name, value] of [['_form', 'form-alta'], ['_page', '/alta/'], ['_submission_id', '0123456789abcdef'], ['_gotcha', ''], ...fields]) data.append(name, value)
  if (!data.has('Nombre')) data.append('Nombre', 'Ana')
  return parseSubmission(data, manifest, { env: {} })
}

test('one link in each one-line field is an answer, not spam', async () => {
  const links = [['Web', 'https://a.test'], ['Instagram', 'https://b.test'], ['Facebook', 'https://c.test'], ['Vídeo', 'https://d.test']]
  assert.deepEqual((await parse([...links, ['Resumen', 'Hola']])).reasons, [])
  assert.equal((await parse([...links, ['Resumen', 'https://e.test https://f.test']])).status, 'accepted')
})

test('links in messages, and extra ones in a one-line field, still count', async () => {
  assert.deepEqual((await parse([['Resumen', 'https://a.test https://b.test https://c.test']])).reasons, ['too_many_urls'])
  assert.deepEqual((await parse([['Web', 'https://a.test https://b.test https://c.test https://d.test']])).reasons, ['too_many_urls'])
  assert.deepEqual((await parse([['Web', 'https://a.test'], ['Web', 'https://b.test'], ['Web', 'https://c.test'], ['Web', 'https://d.test']])).reasons, ['too_many_urls'])
  assert.deepEqual((await parse([['Nombre', 'https://a.test'], ['Resumen', 'https://b.test https://c.test']])).reasons, ['too_many_urls'])
  assert.deepEqual((await parse([['Web', 'Compra en https://a.test'], ['Resumen', 'https://b.test https://c.test']])).reasons, ['too_many_urls'])
  assert.deepEqual(spamReasons({ values: ['https://a.test https://b.test https://c.test'] }), ['too_many_urls'])
})
