#!/usr/bin/env node
/*
Purpose: Keep authored YAML coherent with the CMS.
  1. Order: custom field groups in `data/customs.yml`, `content/global.<lang>.yml`
     and page front matter follow the order in which the sections of
     `tpl.sections` read them; keys inside each group follow the field order of
     `data/customs.yml` (the order the CMS writes when it saves).
  2. Format: the same YAML the CMS writes (2 spaces, list items not indented
     under their key, plain strings, single quotes only when needed, no line
     folding, `|` for multiline text).
  3. Page dates: top-level `date`, `mod` and `end` in front matter as the CMS
     saves them, `YYYY-MM-DD HH:mm:ss` without quotes (a day alone gets 00:00:00).
  4. `data/redirects.yml`: one inline object per rule, `- { from: /a ,  to: /b }`.
Reads: data/customs.yml, data/section/*.yml, data/types/*.yml, data/**.yml,
content/**.{md,yml,yaml}.
Writes: Nothing unless --write. Every rewritten file is parsed again and must
hold the same data as before; otherwise it is left untouched and reported.
Markdown bodies are never changed.
Run from: Consumer project root (`sh do content-format [--write]`).
Options: --write applies the changes; --no-order only formats; --no-style only
orders (keeps authored quotes).
*/

import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { isDeepStrictEqual } from 'node:util'
import { createRequire } from 'node:module'

const args = new Set(process.argv.slice(2))
const projectDir = process.cwd()
function loadYaml () {
  try { return createRequire(path.join(projectDir, 'package.json'))('yaml') } catch { return createRequire(import.meta.url)('yaml') }
}
const YAML = loadYaml()

const parseOptions = { intAsBigInt: true, uniqueKeys: true, compat: 'yaml-1.1' }
const outputOptions = {
  indent: 2,
  indentSeq: false,
  lineWidth: 0,
  singleQuote: true,
  defaultKeyType: 'PLAIN',
  defaultStringType: 'PLAIN',
  flowCollectionPadding: false
}

const read = file => fs.readFileSync(file, 'utf8')
const rel = file => path.relative(projectDir, file)

function walk (dir, test, found = []) {
  if (!fs.existsSync(dir)) return found
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, test, found)
    else if (entry.isFile() && test(entry.name)) found.push(full)
  }
  return found
}

// Split a file into YAML source and the untouched rest
export function splitSource (file, text) {
  const source = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n')
  if (!file.endsWith('.md')) return { yaml: source, wrap: out => out }
  const match = source.match(/^---\n([\s\S]*?\n)---(\n|$)/)
  if (!match) return null
  const rest = source.slice(match[0].length)
  return { yaml: match[1], wrap: out => `---\n${out}---${match[2]}${rest}` }
}

function parse (yaml) {
  const document = YAML.parseDocument(yaml, parseOptions)
  if (document.errors.length) throw new Error(document.errors[0].message)
  return document
}

const data = yaml => parse(yaml).toJS({ maxAliasCount: -1 })

function loadData (file) {
  if (!fs.existsSync(file)) return null
  const split = splitSource(file, read(file))
  if (!split) return null
  try { return YAML.parse(split.yaml, { merge: true, maxAliasCount: -1 }) } catch { return null }
}

const keyOf = pair => String(pair.key?.value ?? pair.key)

// Reorder only the ranked keys, among the positions they already occupy
export function permute (items, rank) {
  const slots = []
  items.forEach((item, index) => { if (rank(item) !== undefined) slots.push(index) })
  const sorted = slots.map(index => items[index]).sort((a, b) => rank(a) - rank(b))
  slots.forEach((slot, i) => { items[slot] = sorted[i] })
}

// Pairs carry their blank line; after moving them, keep the one of each position
function permutePairs (map, rank) {
  const spaces = map.items.map(pair => pair.key?.spaceBefore)
  permute(map.items, rank)
  map.items.forEach((pair, index) => { if (pair.key && typeof pair.key === 'object') pair.key.spaceBefore = spaces[index] })
}

// Groups read by a section definition, in reading order
export function readGroups (node, found = []) {
  if (Array.isArray(node)) {
    for (const item of node) readGroups(item, found)
  } else if (node && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      if (key === 'get' && Array.isArray(value)) {
        for (const entry of value) {
          const group = String(entry?.from ?? '').split('.')[0]
          if (group && !found.includes(group)) found.push(group)
        }
      } else readGroups(value, found)
    }
  } else if (typeof node === 'string') {
    for (const match of node.matchAll(/\{\{[<%]?\s*get\s+([A-Za-z0-9_-]+)/g)) {
      if (!found.includes(match[1])) found.push(match[1])
    }
  }
  return found
}

function sectionGroups (sections, found) {
  for (const section of Array.isArray(sections) ? sections : []) {
    const base = section?.file ? loadData(path.join(projectDir, 'data/section', `${section.file}.yml`)) : null
    // `get` written at section level runs for the whole section: read the boxes first
    for (const node of [base, section]) {
      if (!node) continue
      const { get, ...rest } = node
      readGroups(rest, found)
      readGroups({ get }, found)
    }
  }
  return found
}

function pageGroups (file) {
  const front = loadData(file) || {}
  const type = front.base || path.basename(path.dirname(file))
  const typeTpl = loadData(path.join(projectDir, 'data/types', `${path.basename(path.dirname(file))}.yml`))?.tpl ||
    loadData(path.join(projectDir, 'data/types', `${type}.yml`))?.tpl
  const sections = front.tpl?.sections || typeTpl?.sections
  return sectionGroups(sections, [])
}

const contentDir = path.join(projectDir, 'content')
const contentFiles = walk(contentDir, name => /\.(md|ya?ml)$/.test(name))
const isGlobal = file => path.dirname(file) === contentDir && path.basename(file).startsWith('global.')
const pages = contentFiles.filter(file => file.endsWith('.md'))
  .sort((a, b) => Number(!/[\\/]_home\./.test(a)) - Number(!/[\\/]_home\./.test(b)) || a.localeCompare(b))
const customsFile = path.join(projectDir, 'data/customs.yml')
const customs = loadData(customsFile) || []
const entries = Array.isArray(customs) ? customs : []
const groupName = entry => entry?.name || entry?.var
const customGroups = new Set(entries.map(groupName).filter(Boolean))
const globalOrder = []
for (const page of pages) {
  for (const group of pageGroups(page)) if (!globalOrder.includes(group)) globalOrder.push(group)
}

const rankIn = order => name => {
  const index = order.indexOf(name)
  return index < 0 || !customGroups.has(name) ? undefined : index
}

// Content values follow the field order declared in data/customs.yml
function orderByFields (node, fields) {
  if (YAML.isSeq(node)) {
    for (const item of node.items) orderByFields(item, fields)
    return
  }
  if (!YAML.isMap(node) || !Array.isArray(fields)) return
  const names = fields.map(groupName)
  permutePairs(node, pair => {
    const index = names.indexOf(keyOf(pair))
    return index < 0 ? undefined : index
  })
  for (const pair of node.items) {
    const field = fields.find(item => groupName(item) === keyOf(pair))
    if (field?.fields) orderByFields(pair.value, field.fields)
  }
}

function order (file, document) {
  if (file === customsFile) {
    const list = document.contents
    if (!YAML.isSeq(list)) return
    // Entries only swap places with entries of the same editor (types + pages)
    const editors = new Map()
    list.items.forEach((item, index) => {
      const entry = entries[index]
      const editor = JSON.stringify([entry?.types, entry?.pages])
      if (!editors.has(editor)) editors.set(editor, [])
      editors.get(editor).push({ item, index, entry })
    })
    const spaces = list.items.map(item => item?.spaceBefore)
    for (const group of editors.values()) {
      const sorted = [...group]
      permute(sorted, ({ entry }) => rankIn(globalOrder)(groupName(entry)))
      group.forEach((slot, i) => { list.items[slot.index] = sorted[i].item })
    }
    list.items.forEach((item, index) => { if (item) item.spaceBefore = spaces[index] })
    return
  }
  if (!file.startsWith(contentDir + path.sep) || !YAML.isMap(document.contents)) return
  const own = isGlobal(file) ? globalOrder : pageGroups(file)
  const rank = rankIn(own)
  permutePairs(document.contents, pair => rank(keyOf(pair)))
  for (const pair of document.contents.items) {
    const entry = entries.find(item => groupName(item) === keyOf(pair) && (isGlobal(file) ? !item.types : true))
    if (entry?.fields) orderByFields(pair.value, entry.fields)
  }
}

// Drop authored quoting and flow style so the writer picks what the CMS would
function restyle (document) {
  YAML.visit(document, {
    Scalar (_, node) {
      if (typeof node.value !== 'string') return
      if (node.type === 'QUOTE_SINGLE' || node.type === 'QUOTE_DOUBLE' || node.type === 'PLAIN') node.type = undefined
    },
    Collection (_, node) {
      if (node.items.length) node.flow = false
    }
  })
}

const DATE_LINE = /^(date|mod|end):[ \t]+(['"]?)(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2})(:\d{2})?)?\2[ \t]*$/gm

export function pageDates (yaml) {
  return yaml.replace(DATE_LINE, (_, key, quote, day, time, seconds) => `${key}: ${day} ${time || '00:00'}${seconds || ':00'}`)
}

const inlineScalar = value => {
  if (typeof value !== 'string') return String(value)
  const plain = !/[,[\]{}\n]|: | #|:$/.test(value) && YAML.stringify(value, { lineWidth: 0 }).trimEnd() === value
  return plain ? value : `'${value.replace(/'/g, "''")}'`
}

const commentCount = text => (text.match(/(^|\s)#/gm) || []).length

// Redirect rules read best one per line
function inlineRedirects (document, yaml) {
  const list = document.contents
  if (!YAML.isSeq(list) || !list.items.every(item => YAML.isMap(item) && item.items.every(pair => YAML.isScalar(pair.value)))) return null
  const lines = []
  const comment = text => { if (text != null) lines.push(...text.split('\n').map(line => `#${line}`)) }
  comment(document.commentBefore)
  comment(list.commentBefore)
  for (const item of list.items) {
    if (item.spaceBefore && lines.length) lines.push('')
    comment(item.commentBefore)
    comment(item.items[0]?.key?.commentBefore)
    const pairs = item.items.map(pair => `${keyOf(pair)}: ${inlineScalar(typeof pair.value.value === 'bigint' ? Number(pair.value.value) : pair.value.value)}`)
    lines.push(`- { ${pairs.join(' ,  ')} }`)
  }
  const out = `${lines.join('\n')}\n`
  if (commentCount(out) < commentCount(yaml)) throw new Error('rewriting would lose comments')
  return out
}

export function formatYaml (file, source, options = {}) {
  const isPage = file.endsWith('.md')
  const yaml = isPage && options.style !== false ? pageDates(source) : source
  const document = parse(yaml)
  if (!document.contents) return yaml
  if (options.order !== false) order(file, document)
  if (options.style !== false) restyle(document)
  let out = document.toString(options.style === false ? { lineWidth: 0, indentSeq: false } : outputOptions)
  // The writer quotes timestamp-like strings; page dates stay unquoted
  if (isPage && options.style !== false) out = pageDates(out)
  if (options.style !== false && file.endsWith(`${path.sep}data${path.sep}redirects.yml`)) out = inlineRedirects(document, yaml) ?? out
  // customs.yml entries may swap places: compare them as a set
  const comparable = value => file.endsWith(`${path.sep}data${path.sep}customs.yml`) && Array.isArray(value)
    ? value.map(entry => JSON.stringify(entry, (_, item) => typeof item === 'bigint' ? String(item) : item)).sort()
    : value
  if (!isDeepStrictEqual(comparable(data(out)), comparable(data(yaml)))) throw new Error('rewriting would change the data')
  return out
}

function targets () {
  return [...new Set([
    ...walk(path.join(projectDir, 'data'), name => /\.ya?ml$/.test(name)),
    ...contentFiles
  ])].sort()
}

function main () {
  const write = args.has('--write')
  const options = { order: !args.has('--no-order'), style: !args.has('--no-style') }
  const changed = []
  const failed = []
  for (const file of targets()) {
    const text = read(file)
    const split = splitSource(file, text)
    if (!split || !split.yaml.trim()) continue
    try {
      const next = split.wrap(formatYaml(file, split.yaml, options))
      if (next === text) continue
      changed.push(rel(file))
      if (write) fs.writeFileSync(file, next)
    } catch (error) {
      failed.push(`${rel(file)}: ${error.message}`)
    }
  }
  for (const file of changed) console.log(`${write ? 'formatted' : 'would format'}  ${file}`)
  for (const line of failed) console.log(`skipped  ${line}`)
  console.log(`content-format: ${changed.length} file(s) ${write ? 'rewritten' : 'to rewrite'}, ${failed.length} skipped.${write || !changed.length ? '' : ' Apply with --write.'}`)
}

main()
