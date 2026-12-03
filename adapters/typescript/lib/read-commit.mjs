// Reads one commit with the TypeScript compiler and returns its adapter document.
import { createRequire } from 'node:module'

import { buildOutputs } from './build-outputs.mjs'
import { adapterDocument } from './document.mjs'
import { byCodeUnit } from './evidence.mjs'
import { gitSource } from './git-source.mjs'
import { importRules } from './import-rules.mjs'
import { scanProgram } from './scan.mjs'
import { CODE_EXTENSIONS, matches } from './scope.mjs'
import { viewOf } from './settings.mjs'

/* Change it whenever a change to the adapter can change its output. */
export const VERSION = '0.6.3'
const TYPESCRIPT_VERSION = createRequire(import.meta.url)('typescript/package.json').version

/** An include entry names a file, which matches only itself, or a folder, which matches every path under it. */
export const isIncluded = (include, path) => include.some(p => path === p || path.startsWith(p.endsWith('/') ? p : p + '/'))

/** The files in the config's scope: under an include, outside every exclude, and not generated. */
export const inScope = (config, path) =>
  isIncluded(config.include, path) && !matches(config.exclude ?? [], path) && !(config.generated ?? []).includes(path)

export async function readCommit({ repo, commit, config }) {
  const view = viewOf(config)
  const source = gitSource(repo, commit)
  const rules = importRules(source)
  for (const line of rules.notRead) console.error(`Not read: ${line}`)
  const unseen = []
  const code = source.files.filter(f => inScope(config, f) && CODE_EXTENSIONS.some(e => f.endsWith(e)))
  const files = []
  for (const f of code) {
    if (!view.extensions.some(e => f.endsWith(e))) unseen.push({ kind: 'file-not-read', path: f, detail: 'adapter.settings.extensions leaves out this file name ending' })
    else if (source.read(f) === null) unseen.push({ kind: 'file-not-read', path: f, detail: 'the file is not valid UTF-8' })
    else files.push(f)
  }
  const builds = buildOutputs(source, view.entrySources)
  const scan = await scanProgram({ source, files, config: view, buildOutputs: builds, rules })
  unseen.push(...scan.unseen)
  const tools = { typescript: TYPESCRIPT_VERSION }
  return adapterDocument({ version: VERSION, tools, source, config: view, files, packages: packagesOf(source.files, files), scan, builds, unseen })
}

/* Each folder with a package.json that holds a file in scope, the nearest one above it. '.' is the repository's root. */
export function packagesOf(repoFiles, files) {
  const dirs = new Set(repoFiles.filter(f => /(^|\/)package\.json$/.test(f) && !f.split('/').includes('node_modules')).map(f => (f === 'package.json' ? '.' : f.slice(0, -'/package.json'.length))))
  const used = new Set()
  for (const f of files) {
    const parts = f.split('/')
    let found = dirs.has('.') ? '.' : null
    for (let i = parts.length - 1; i >= 1; i--) if (dirs.has(parts.slice(0, i).join('/'))) { found = parts.slice(0, i).join('/'); break }
    if (found) used.add(found)
  }
  return [...used].sort(byCodeUnit)
}
