#!/usr/bin/env node
/*
Purpose: Link titles may end with a metadata block. The legacy form used square
  brackets, sometimes with hyphens between tokens ("[dark-dot]", "[nofollow
  light-dot-sm]"), and the names nofollow and noindex. The current form, the one the
  CMS writes, is braces with tokens separated by spaces and lock instead of
  nofollow/noindex ("{dark dot}", "{lock light dot sm}"). This rewrites every legacy
  block at the end of a Markdown link title to the current form, keeping token order
  and dropping duplicates. Titles with other text keep it: only the trailing block
  changes. Square blocks with unknown tokens are left as they are and reported.
Run from: Consumer root through `sh do update`; --check reports without writing.
Writes: Markdown, YAML and JSON files under content/ and data/, plus hugo.yml, in place
  (only the matched title blocks; everything else, comments included, is untouched).
  Does not follow symlinks.
*/
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const ID = '[A-Za-z][A-Za-z0-9_]{0,39}'
const TOKEN = `(?:main|alt|cta|light|dark|turn|such|whatsapp|dot|sm|swap|lock|nofollow|noindex|sublock|blank|ga4(?::${ID}(?:,${ID})*)?)`
// ](destination "title [block]") — the quote may be escaped inside double-quoted YAML/JSON.
const LINK = new RegExp(
  `(\\]\\(\\s*<?[^\\s()<>]*(?:\\([^\\s()]*\\)[^\\s()<>]*)*>?\\s+)(\\\\?["'])((?:(?!\\2)[^\\n])*?)(\\s*)\\[\\s*(${TOKEN}(?:[\\s-]+${TOKEN})*)\\s*\\]\\2(\\s*\\))`,
  'g'
)
const LEFTOVER = /\]\([^)\n]*["']\s*[^"'\n]*\[[^\]\n]*\]\\?["']\s*\)/g

export function currentBlock (legacy) {
  const tokens = legacy.split(/[\s-]+/).filter(Boolean).map(token => (token === 'nofollow' || token === 'noindex') ? 'lock' : token)
  return `{${[...new Set(tokens)].join(' ')}}`
}

export function migrateSource (source, { onWarning = () => {} } = {}) {
  const result = source.replace(LINK, (match, head, quote, anchor, space, block, tail) =>
    `${head}${quote}${anchor}${space}${currentBlock(block)}${quote}${tail}`)
  for (const leftover of result.match(LEFTOVER) || []) {
    onWarning(`legacy square block with unknown tokens left unchanged: ${leftover.slice(0, 120)}`)
  }
  return result
}

export function migrateProject (projectDir, { check = false, onWarning = message => console.warn(message) } = {}) {
  const changed = []
  const migrateFile = file => {
    const name = path.relative(projectDir, file).split(path.sep).join('/')
    const source = fs.readFileSync(file, 'utf8')
    const migrated = migrateSource(source, { onWarning: message => onWarning(`${name}: ${message}`) })
    if (migrated === source) return
    changed.push(name)
    if (!check) fs.writeFileSync(file, migrated, 'utf8')
  }
  function visit (directory) {
    if (!fs.existsSync(directory) || !fs.lstatSync(directory).isDirectory()) return
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name)
      if (entry.isDirectory()) visit(file)
      else if (entry.isFile() && /\.(md|ya?ml|json)$/.test(entry.name)) migrateFile(file)
    }
  }
  for (const directory of ['content', 'data']) visit(path.join(projectDir, directory))
  const config = path.join(projectDir, 'hugo.yml')
  if (fs.existsSync(config) && fs.lstatSync(config).isFile()) migrateFile(config)
  return { changed: changed.length > 0, files: changed }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const check = process.argv.includes('--check')
  try {
    const { files } = migrateProject(process.cwd(), { check })
    console.log(files.length
      ? `${check ? 'Would rewrite' : 'Rewrote'} legacy link title blocks to {…} in ${files.length} file(s):\n${files.map(file => `- ${file}`).join('\n')}`
      : 'Link title blocks: nothing to migrate.')
  } catch (error) {
    console.error(error.message)
    process.exit(2)
  }
}
