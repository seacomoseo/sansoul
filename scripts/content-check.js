#!/usr/bin/env node
/*
Purpose: Report author-visible text written in sections or templates instead of
content. Text belongs in the page front matter (`content/<type>/<name>.<lang>.md`) or
in `content/global.<lang>.yml`, is read with `get` (or `{{ get x }}` inside a
string) and is declared in `data/customs.yml` so the CMS edits it in its page.
Scans: data/section/*.yml, `tpl` in data/types/*.yml and data/defaults.yml, and
`tpl` in content front matter. Section `name` and collection titles are CMS
labels, not content, and are ignored.
Run from: Consumer project root (`sh do content-check`, `sh do check`, before
`sh do up`, end of `sh do update`).
Options: --all lists every finding; --brief prints one summary line; --json
prints the findings; --strict exits 1 when there are findings.
Writes: Nothing. Exits 0 unless --strict finds text.
*/

import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { createRequire } from 'node:module'

const args = new Set(process.argv.slice(2))
const projectDir = process.cwd()
let YAML

// Keys whose string values are rendered to visitors
export const TEXT_KEYS = new Set([
  'title', 'sub', 'md', 'label', 'hint', 'alt', 'headline', 'desc', 'txt',
  'days', 'hours', 'subject', 'intro', 'notice', 'consent', 'placeholder', 'hanchor'
])
// Subtrees that hold CMS or behavior configuration, never visible copy
const SKIP_KEYS = new Set(['get', 'remap', 'if', 'cms', 'seo', 'name', 'id', 'file', 'url', 'icon', 'il', 'img', 'bi', 'imgs', 'limgs'])
const KEYWORDS = new Set(['hide', 'show', 'none', 'auto', 'null', 'true', 'false', 'same', 'all'])

// Remove everything that is not literal copy: templates, shortcodes, icons,
// attribute blocks, link targets, URLs and HTML tags
export function literalText (value) {
  if (typeof value !== 'string') return ''
  const text = value
    .replace(/\{\{[\s\S]*?\}\}/g, ' ')
    .replace(/::[\w:-]+::/g, ' ')
    .replace(/\{[^{}\n]*\}/g, ' ')
    .replace(/\]\([^)]*\)/g, '] ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/(?:https?:|mailto:|tel:)\S+/g, ' ')
    .replace(/(^|\s)[#/][\w./#?=&%-]*/g, ' ')
    .trim()
  if (KEYWORDS.has(text.toLowerCase())) return ''
  return /\p{L}{2,}/u.test(text) ? text : ''
}

export function findText (node, trail = '', out = []) {
  if (Array.isArray(node)) {
    node.forEach((item, index) => findText(item, `${trail}[${index}]`, out))
    return out
  }
  if (!node || typeof node !== 'object') return out
  for (const [key, value] of Object.entries(node)) {
    if (SKIP_KEYS.has(key)) continue
    const here = trail ? `${trail}.${key}` : key
    if (typeof value === 'string') {
      if (TEXT_KEYS.has(key) && literalText(value)) out.push({ path: here, text: value })
    } else {
      findText(value, here, out)
    }
  }
  return out
}

function walk (dir, test, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(file, test, out)
    else if (test(entry.name)) out.push(file)
  }
  return out
}

function parse (source) {
  try { return YAML.parse(source) } catch { return null }
}

function frontMatter (source) {
  const match = /^﻿?---\r?\n([\s\S]*?)\r?\n---/.exec(source)
  return match ? match[1] : null
}

function scan () {
  const results = []
  try {
    YAML = createRequire(path.join(projectDir, 'package.json'))('yaml')
  } catch {
    return results
  }
  const add = (file, data, base) => {
    const found = findText(data, base)
    if (found.length) results.push({ file: path.relative(projectDir, file), found })
  }
  for (const file of walk(path.join(projectDir, 'data', 'section'), name => /\.ya?ml$/.test(name))) {
    add(file, parse(fs.readFileSync(file, 'utf8')), '')
  }
  const tplFiles = [
    ...walk(path.join(projectDir, 'data', 'types'), name => /\.ya?ml$/.test(name)),
    path.join(projectDir, 'data', 'defaults.yml')
  ].filter(file => fs.existsSync(file))
  for (const file of tplFiles) {
    const data = parse(fs.readFileSync(file, 'utf8'))
    if (Array.isArray(data)) data.forEach((item, index) => item?.tpl && add(file, item.tpl, `[${index}].tpl`))
    else if (data?.tpl) add(file, data.tpl, 'tpl')
  }
  for (const file of walk(path.join(projectDir, 'content'), name => name.endsWith('.md'))) {
    const body = frontMatter(fs.readFileSync(file, 'utf8'))
    const data = body && parse(body)
    if (data?.tpl) add(file, data.tpl, 'tpl')
  }
  return results
}

function main () {
  const results = scan()
  const total = results.reduce((sum, item) => sum + item.found.length, 0)
  if (args.has('--json')) {
    console.log(JSON.stringify(results, null, 2))
  } else if (total && args.has('--brief')) {
    console.log(`\x1b[1;33mAuthored text outside content: ${total} values in ${results.length} files (run \`sh do content-check\`).\x1b[0m`)
  } else if (total) {
    const limit = args.has('--all') ? Infinity : 3
    console.log(`\x1b[1;33mAuthored text outside content (advisory): ${total} values in ${results.length} files\x1b[0m`)
    console.log('Move it to the page front matter or content/global.<lang>.yml, read it with get and declare it in data/customs.yml.')
    for (const { file, found } of results) {
      console.log(`- ${file} (${found.length})`)
      for (const { path: where, text } of found.slice(0, limit)) {
        console.log(`    ${where}: ${JSON.stringify(text.length > 60 ? `${text.slice(0, 57)}…` : text)}`)
      }
      if (found.length > limit) console.log(`    … ${found.length - limit} more (--all)`)
    }
  }
  if (total && args.has('--strict')) process.exit(1)
}

if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) main()
