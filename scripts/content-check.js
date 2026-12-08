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
In projects with several languages it also reports form submission keys that
would change with the language: a `name` read with `{{ get }}`, or a radio,
select or checks option whose sent value comes from a translated label
(an option sends `key` or its `label`; a checks option sends `key` or
`<field label> ➡️ <option label>`). Give those options a `key`.
It also reports content files (`.md`, `.yml`, `.yaml` under content/) whose name
lacks the language before the extension (`pagina.md` instead of
`pagina.es.md`): every content file carries its language, also the main one.
And it reports list items in content whose `url` (or `href`) only repeats their
own `id` with `#` in front (`id: proyecto-1`, `url: '#proyecto-1'`): the section
builds that link with `set` (`url: '#{{ set hash }}'` plus a `remap` of `id` to
`hash`), so the field can leave the content and data/customs.yml.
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

const dynamic = value => typeof value === 'string' && value.includes('{{')

// Form fields whose submitted keys or values would change with the page language
// Content files must name their language before the extension (pagina.es.md,
// global.es.yml), also in the main language and on single-language sites
export function missingLangSuffix (file, langs) {
  const match = /\.([^./]+)\.(md|ya?ml)$/.exec(path.basename(file))
  if (!/\.(md|ya?ml)$/.test(file)) return false
  if (!match) return true
  return langs.size ? !langs.has(match[1]) : !/^[a-z]{2}(-[a-z0-9]{2,8})?$/i.test(match[1])
}

function siteLangs () {
  const file = path.join(projectDir, 'data', 'langs.yml')
  if (!fs.existsSync(file)) return new Set()
  const list = parse(fs.readFileSync(file, 'utf8'))
  return new Set(Array.isArray(list) ? list.map(item => item?.lang).filter(Boolean) : [])
}

export function findFormKeys (node, trail = '', out = []) {
  if (Array.isArray(node)) {
    node.forEach((item, index) => findFormKeys(item, `${trail}[${index}]`, out))
    return out
  }
  if (!node || typeof node !== 'object') return out
  if (typeof node.type === 'string' && node.type !== 'md') {
    if (dynamic(node.name)) out.push({ path: `${trail}.name`, text: node.name })
    if (node.type === 'hidden' && dynamic(node.label)) out.push({ path: `${trail}.label`, text: node.label })
    if (['radio', 'select', 'checks'].includes(node.type) && Array.isArray(node.items)) {
      node.items.forEach((item, index) => {
        if (!item || typeof item !== 'object' || item.key != null) return
        const sent = node.type === 'checks' ? `${node.label ?? node.name ?? ''} ➡️ ${item.label ?? ''}` : item.label
        if (dynamic(sent)) out.push({ path: `${trail}.items[${index}]`, text: sent })
      })
    }
  }
  for (const [key, value] of Object.entries(node)) {
    if (key === 'get' || key === 'remap' || key === 'cms') continue
    if (value && typeof value === 'object') findFormKeys(value, trail ? `${trail}.${key}` : key, out)
  }
  return out
}

// Items whose link is only their own id as an anchor: the section can build it with `set`
export function findIdLinks (node, trail = '', out = []) {
  if (Array.isArray(node)) {
    node.forEach((item, index) => findIdLinks(item, `${trail}[${index}]`, out))
    return out
  }
  if (!node || typeof node !== 'object') return out
  if (typeof node.id === 'string' && node.id) {
    for (const key of ['url', 'href']) {
      if (node[key] === `#${node.id}`) out.push({ path: trail ? `${trail}.${key}` : key, text: node[key] })
    }
  }
  for (const [key, value] of Object.entries(node)) {
    if (key === 'get' || key === 'remap' || key === 'cms' || key === 'tpl') continue
    if (value && typeof value === 'object') findIdLinks(value, trail ? `${trail}.${key}` : key, out)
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
  const forms = []
  results.forms = forms
  results.suffix = []
  results.idLinks = []
  try {
    YAML = createRequire(path.join(projectDir, 'package.json'))('yaml')
  } catch {
    return results
  }
  const known = siteLangs()
  results.suffix = walk(path.join(projectDir, 'content'), name => /\.(md|ya?ml)$/.test(name))
    .filter(file => missingLangSuffix(file, known))
    .map(file => path.relative(projectDir, file))
    .sort()
  const contentFiles = walk(path.join(projectDir, 'content'), name => name.endsWith('.md'))
  const langs = new Set(contentFiles.map(file => /\.([a-z]{2})\.md$/.exec(file)?.[1]).filter(Boolean))
  const add = (file, data, base) => {
    const found = findText(data, base)
    if (found.length) results.push({ file: path.relative(projectDir, file), found })
    const keys = langs.size > 1 ? findFormKeys(data, base) : []
    if (keys.length) forms.push({ file: path.relative(projectDir, file), found: keys })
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
  for (const file of contentFiles) {
    const body = frontMatter(fs.readFileSync(file, 'utf8'))
    const data = body && parse(body)
    if (data?.tpl) add(file, data.tpl, 'tpl')
    const links = data ? findIdLinks(data) : []
    if (links.length) results.idLinks.push({ file: path.relative(projectDir, file), found: links })
  }
  for (const file of walk(path.join(projectDir, 'content'), name => /\.ya?ml$/.test(name))) {
    const links = findIdLinks(parse(fs.readFileSync(file, 'utf8')))
    if (links.length) results.idLinks.push({ file: path.relative(projectDir, file), found: links })
  }
  return results
}

function list (results, limit) {
  for (const { file, found } of results) {
    console.log(`- ${file} (${found.length})`)
    for (const { path: where, text } of found.slice(0, limit)) {
      console.log(`    ${where}: ${JSON.stringify(text.length > 60 ? `${text.slice(0, 57)}…` : text)}`)
    }
    if (found.length > limit) console.log(`    … ${found.length - limit} more (--all)`)
  }
}

function main () {
  const results = scan()
  const forms = results.forms
  const suffix = results.suffix
  const idLinks = results.idLinks
  const linkTotal = idLinks.reduce((sum, item) => sum + item.found.length, 0)
  const total = results.reduce((sum, item) => sum + item.found.length, 0)
  const formTotal = forms.reduce((sum, item) => sum + item.found.length, 0)
  const limit = args.has('--all') ? Infinity : 3
  if (args.has('--json')) {
    console.log(JSON.stringify([...results, ...forms.map(item => ({ ...item, kind: 'form-keys' })), ...suffix.map(file => ({ file, found: [], kind: 'lang-suffix' })), ...idLinks.map(item => ({ ...item, kind: 'id-link' }))], null, 2))
  } else if (args.has('--brief')) {
    if (total) console.log(`\x1b[1;33mAuthored text outside content: ${total} values in ${results.length} files (run \`sh do content-check\`).\x1b[0m`)
    if (formTotal) console.log(`\x1b[1;33mForm keys that change with the language: ${formTotal} (run \`sh do content-check\`).\x1b[0m`)
    if (suffix.length) console.log(`\x1b[1;33mContent files without a language suffix: ${suffix.length} (run \`sh do content-check\`).\x1b[0m`)
    if (linkTotal) console.log(`\x1b[1;33mLinks that repeat their item's id: ${linkTotal} (run \`sh do content-check\`).\x1b[0m`)
  } else {
    if (suffix.length) {
      console.log(`\x1b[1;33mContent files without a language suffix (advisory): ${suffix.length}\x1b[0m`)
      console.log('Name every content file with its language before the extension, the main language too: pagina.es.md, global.es.yml.')
      for (const file of suffix.slice(0, limit)) console.log(`- ${file}`)
      if (suffix.length > limit) console.log(`  … ${suffix.length - limit} more (--all)`)
    }
    if (linkTotal) {
      console.log(`\x1b[1;33mLinks that repeat their item's id (advisory): ${linkTotal} in ${idLinks.length} files\x1b[0m`)
      console.log("Build them in the section with set (url: '#{{ set hash }}' and a remap of id to hash) and drop url from content and data/customs.yml.")
      list(idLinks, limit)
    }
    if (formTotal) {
      console.log(`\x1b[1;33mForm keys that change with the language (advisory): ${formTotal} in ${forms.length} files\x1b[0m`)
      console.log('Submissions must use the same keys in every language: keep name fixed and give translated options a key.')
      list(forms, limit)
    }
  }
  if (total && !args.has('--json') && !args.has('--brief')) {
    console.log(`\x1b[1;33mAuthored text outside content (advisory): ${total} values in ${results.length} files\x1b[0m`)
    console.log('Move it to the page front matter or content/global.<lang>.yml, read it with get and declare it in data/customs.yml.')
    list(results, limit)
  }
  if ((total || formTotal || suffix.length || linkTotal) && args.has('--strict')) process.exit(1)
}

if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) main()
