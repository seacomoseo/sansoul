#!/usr/bin/env node
/*
Purpose: Report leftovers of older SanSoul themes that build without errors but
render wrong: schedules (days/hours) inside links, `type: br` links, the removed
`menu_button`, and old-theme selectors or variables in assets/_custom.scss.
Run from: Consumer project root (`sh do check`, end of `sh do update`).
Writes: Nothing. Always exits 0: the report is advisory.
*/

import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { createRequire } from 'node:module'

const projectDir = process.cwd()
const require = createRequire(path.join(projectDir, 'package.json'))
let YAML
try { YAML = require('yaml') } catch { process.exit(0) }

const findings = []
const rel = file => path.relative(projectDir, file)

function walk (dir, test, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(file, test, out)
    else if (test(entry.name)) out.push(file)
  }
  return out
}

function frontMatter (source) {
  const match = /^﻿?---\r?\n([\s\S]*?)\r?\n---/.exec(source)
  return match ? match[1] : null
}

function visit (node, trail, file) {
  if (Array.isArray(node)) {
    node.forEach((item, index) => visit(item, `${trail}[${index}]`, file))
    return
  }
  if (!node || typeof node !== 'object') return
  for (const [key, value] of Object.entries(node)) {
    const here = trail ? `${trail}.${key}` : key
    if (key === 'menu_button') findings.push(`${rel(file)}: ${here} no longer exists (menu buttons are menu items with btn).`)
    if (key === 'links' && Array.isArray(value)) {
      value.forEach((link, index) => {
        if (!link || typeof link !== 'object') return
        if ('days' in link || 'hours' in link) findings.push(`${rel(file)}: ${here}[${index}] has days/hours: a schedule fell into links (empty button); move it to whens.`)
        if (link.type === 'br') findings.push(`${rel(file)}: ${here}[${index}] uses type: br, which no longer exists; remove it or split the links into blocks.`)
      })
    }
    visit(value, here, file)
  }
}

const yamlFiles = [
  path.join(projectDir, 'hugo.yml'),
  ...walk(path.join(projectDir, 'data'), name => /\.ya?ml$/.test(name))
].filter(file => fs.existsSync(file))
for (const file of yamlFiles) {
  try { visit(YAML.parse(fs.readFileSync(file, 'utf8')), '', file) } catch {}
}
for (const file of walk(path.join(projectDir, 'content'), name => name.endsWith('.md'))) {
  const body = frontMatter(fs.readFileSync(file, 'utf8'))
  if (body) try { visit(YAML.parse(body), '', file) } catch {}
}

const legacyCss = [
  ['.section__icon', 'section icons are .box__icon'],
  ['#principal', 'the old hero id'],
  ['.container.bg-light', 'old light containers'],
  ['--column-w', 'old column width variable'],
  ['.column', 'old column wrapper (boxes are .box)'],
  ['.image__inner', 'images are .img__in']
]
const custom = path.join(projectDir, 'assets', '_custom.scss')
if (fs.existsSync(custom)) {
  const lines = fs.readFileSync(custom, 'utf8').split(/\r?\n/)
  lines.forEach((line, index) => {
    const code = line.replace(/\/\/.*$/, '')
    for (const [needle, hint] of legacyCss) {
      const pattern = new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\w-])')
      if (pattern.test(code)) findings.push(`${rel(custom)}:${index + 1}: ${needle} is from an older theme (${hint}); this rule probably no longer applies.`)
    }
  })
}

if (findings.length) {
  console.log('\x1b[1;33mLegacy leftovers (advisory):\x1b[0m')
  for (const finding of findings) console.log(`- ${finding}`)
}
