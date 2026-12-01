import test from 'node:test'
import assert from 'node:assert/strict'
import { matchProducts, productLabel, quoteFromHash, sortProducts } from '../../../assets/js/orders-panel/quotes.js'

// Orders panel helpers (14.36): pure functions of assets/js/orders-panel/quotes.js.
const PRODUCTS = [
  { id: 'a', sku: '3DNAU-0012', code: 'FlrHG', name: 'Modelo de Anatomía Floral Hibiscus sp', position: 53 },
  { id: 'b', sku: '3DNAU-0040', code: 'CEAni2', name: 'Célula Eucariota Animal Desmontable', position: 38 },
  { id: 'c', sku: '3DNAU-0055', name: 'Ácido desoxirribonucleico (maqueta de ADN)', position: 33 },
  { id: 'd', sku: '3DNAU-0060', code: '60F50P', name: 'Bandeja 60 fichas', position: undefined }
]

test('product picker shows the owner code, else the SKU', () => {
  assert.equal(productLabel(PRODUCTS[0]), 'FlrHG · Modelo de Anatomía Floral Hibiscus sp')
  assert.equal(productLabel(PRODUCTS[2]), '3DNAU-0055 · Ácido desoxirribonucleico (maqueta de ADN)')
})

test('product picker sorts by name (accents ignored), catalog order or code', () => {
  assert.deepEqual(sortProducts(PRODUCTS, 'name').map(product => product.id), ['c', 'd', 'b', 'a'])
  // Catalog order: page weight; products without it go last.
  assert.deepEqual(sortProducts(PRODUCTS, 'catalog').map(product => product.id), ['c', 'b', 'a', 'd'])
  assert.deepEqual(sortProducts(PRODUCTS, 'code').map(product => product.id), ['c', 'd', 'b', 'a'])
  assert.deepEqual(PRODUCTS.map(product => product.id), ['a', 'b', 'c', 'd'], 'the input stays as it was')
})

test('product picker search: every word, in the name, code or SKU, without accents or case', () => {
  const ids = query => matchProducts(PRODUCTS, query).map(product => product.id)
  assert.deepEqual(ids('60f50p'), ['d'])
  assert.deepEqual(ids('celula animal'), ['b'])
  assert.deepEqual(ids('ADN'), ['c'])
  assert.deepEqual(ids('0040'), ['b'])
  assert.deepEqual(ids('  '), ['a', 'b', 'c', 'd'])
  assert.deepEqual(ids('flor animal'), [])
})

test('quote links: the CMS route and the old panel hash give the submission id', () => {
  assert.equal(quoteFromHash('#/pages/orders?quote=0f0e0d0c-0b0a-4908-8706-050403020100'), '0f0e0d0c-0b0a-4908-8706-050403020100')
  assert.equal(quoteFromHash('#/pages/orders?x=1&quote=abc-123'), 'abc-123')
  assert.equal(quoteFromHash('#quote=abc-123'), 'abc-123')
  assert.equal(quoteFromHash('#/pages/orders'), null)
  assert.equal(quoteFromHash('#/pages/forms?quote=abc'), null)
  assert.equal(quoteFromHash(''), null)
})
