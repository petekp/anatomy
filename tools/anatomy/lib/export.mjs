// Writes a static folder that shows one repository's Map: the page, its scripts and styles, and that repository's data.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

import { scriptPathOf } from './locations.mjs'

const LOADER = '<script src="load-data.js"></script>'
const SCRIPT_SUFFIXES = ['', '-highlight', '-since']

/* The data scripts beside a codebase document X.json that exist: X.js, X-highlight.js and X-since.js. Each address, under
   data/, maps to its file. */
export function dataScripts(documentPath) {
  return new Map(SCRIPT_SUFFIXES.map(s => scriptPathOf(documentPath, s)).filter(f => existsSync(f)).map(f => ['data/' + basename(f), f]))
}

/* The Map's page for one codebase document, with its data scripts in place of load-data.js. */
export function mapPage({ mapFolder, documentPath }) {
  if (!existsSync(documentPath)) throw new Error(`No data at ${documentPath}. Run anatomy build first.`)
  const dataScript = scriptPathOf(documentPath)
  if (!existsSync(dataScript)) throw new Error(`No ${dataScript} beside ${documentPath}. Run anatomy build again, which writes both.`)
  const scripts = dataScripts(documentPath)
  const { repo } = JSON.parse(readFileSync(documentPath, 'utf8'))
  const page = readFileSync(join(mapFolder, 'map.html'), 'utf8')
  if (!page.includes(LOADER)) throw new Error(`map.html no longer loads its data with ${LOADER}, so the page cannot be pointed at one repository.`)
  const head = `<title>anatomy · Map of ${escapeHtml(repo.title)}</title>` + (repo.tagline ? `\n<meta name="description" content="${escapeHtml(repo.tagline)}">` : '')
  const html = page
    .replace(/<title>[^<]*<\/title>/, () => head)
    .replace(LOADER, () => [...scripts.keys()].map(src => `<script src="${src}"></script>`).join(''))
  return { html, scripts }
}

export function exportMap({ mapFolder, documentPath, out }) {
  const { html, scripts } = mapPage({ mapFolder, documentPath })
  if (existsSync(out) && readdirSync(out).length) throw new Error(`${out} is not empty. Pick a new folder or empty this one.`)
  mkdirSync(join(out, 'data'), { recursive: true })
  cpSync(join(mapFolder, 'shared'), join(out, 'shared'), { recursive: true })
  cpSync(join(mapFolder, 'map.js'), join(out, 'map.js'))
  for (const [src, f] of scripts) cpSync(f, join(out, src))
  writeFileSync(join(out, 'index.html'), html)
  return { files: ['index.html', 'map.js', 'shared/', ...scripts.keys()] }
}

function escapeHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
