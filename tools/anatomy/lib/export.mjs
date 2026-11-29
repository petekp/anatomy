// Writes a static folder that shows one repository's Map: the page, its scripts and styles, and that repository's data.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const LOADER = '<script src="load-data.js"></script>'
const DATA_PREFIX = 'window.ANATOMY_DATA = '

export function exportMap({ mapFolder, name, out }) {
  const dataFile = join(mapFolder, 'data', name + '.js')
  if (!existsSync(dataFile)) throw new Error(`No data for ${name}: ${dataFile} does not exist. Build it with anatomy build --js first.`)
  if (existsSync(out) && readdirSync(out).length) throw new Error(`${out} is not empty. Pick a new folder or empty this one.`)
  const scripts = [name + '.js', name + '-highlight.js', name + '-since.js'].filter(f => existsSync(join(mapFolder, 'data', f)))

  mkdirSync(join(out, 'data'), { recursive: true })
  cpSync(join(mapFolder, 'shared'), join(out, 'shared'), { recursive: true })
  cpSync(join(mapFolder, 'map.js'), join(out, 'map.js'))
  for (const f of scripts) cpSync(join(mapFolder, 'data', f), join(out, 'data', f))

  const repo = readRepo(dataFile)
  const page = readFileSync(join(mapFolder, 'map.html'), 'utf8')
  if (!page.includes(LOADER)) throw new Error(`map.html no longer loads its data with ${LOADER}, so the page cannot be pointed at one repository.`)
  const head = `<title>anatomy · Map of ${escapeHtml(repo.title)}</title>` + (repo.tagline ? `\n<meta name="description" content="${escapeHtml(repo.tagline)}">` : '')
  writeFileSync(join(out, 'index.html'), page
    .replace(/<title>[^<]*<\/title>/, () => head)
    .replace(LOADER, () => scripts.map(f => `<script src="data/${f}"></script>`).join('')))
  return { files: ['index.html', 'map.js', 'shared/', ...scripts.map(f => 'data/' + f)] }
}

/* The data script is the codebase document after a fixed prefix, as anatomy build --js writes it. */
function readRepo(dataFile) {
  const text = readFileSync(dataFile, 'utf8')
  const start = text.indexOf(DATA_PREFIX)
  if (start < 0) throw new Error(`${dataFile} does not set window.ANATOMY_DATA.`)
  return JSON.parse(text.slice(start + DATA_PREFIX.length).trim().replace(/;$/, '')).repo
}

function escapeHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
