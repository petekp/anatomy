#!/usr/bin/env node
// Writes a config folder for a repository that has none, worked out from the repository's own files at one commit.
//
//   node adapters/typescript/derive-config.mjs --repo <path> --commit <rev> --out <folder>
//
// The folder holds config.json only. An agent edits it from there: descriptions.json, outside systems and entries are
// judgements this script does not make. README.md lists the rules.
import { mkdirSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { layout } from '../../tools/anatomy/lib/layout.mjs'
import { byCodeUnit } from './lib/evidence.mjs'
import { gitSource } from './lib/git-source.mjs'
import { importRules, normalize } from './lib/import-rules.mjs'
import { isIncluded, packagesOf } from './lib/read-commit.mjs'
import { CODE_EXTENSIONS, DEFAULT_EXCLUDE, matches } from './lib/scope.mjs'

const COMMAND = ['node', 'adapters/typescript/adapter.mjs', '--repo', '{repo}', '--commit', '{commit}', '--config', '{config}', '--out', '{out}']
const FILE_STORE = { kind: 'store', name: 'Files on this machine', location: "On the user's machine", files: true }
/* A header near the top of a file that names the script that writes it, as "Built by scripts/build-types.mjs from types/parts/". */
const GENERATED_HEADER = /\b(?:Built|Generated|generated|written) by (\S+?\.[cm]?[jt]s)\b(?: from (\S+))?/
const HEADER_LINES = 3
/* A build command that runs one script, as "node build.mjs" or "bun build.ts". */
const BUILD_SCRIPT = /\b(?:node|bun|tsx)\s+([\w./-]+\.(?:[cm]?[jt]s))/
/* A host plugin's manifest, such as .claude-plugin/plugin.json. */
const PLUGIN_MANIFEST = /(^|\/)\.[\w-]+-plugin\/plugin\.json$/

/* Other languages' extensions, to say which languages a repository holds when it holds no TypeScript or JavaScript. */
const OTHER_LANGUAGES = {
  Python: ['.py'], Go: ['.go'], Rust: ['.rs'], Java: ['.java'], Kotlin: ['.kt'], Swift: ['.swift'], Ruby: ['.rb'], PHP: ['.php'],
  'C#': ['.cs'], C: ['.c', '.h'], 'C++': ['.cc', '.cpp', '.hpp'], Scala: ['.scala'], Elixir: ['.ex', '.exs'], Dart: ['.dart'],
}

const USAGE = 'Usage: node adapters/typescript/derive-config.mjs --repo <path> --commit <rev> --out <folder>'
const { values: args } = parseArgs({ options: { repo: { type: 'string' }, commit: { type: 'string' }, out: { type: 'string' } } })
for (const k of ['repo', 'commit', 'out']) if (!args[k]) { console.error('Missing --' + k + '. ' + USAGE); process.exit(2) }

const repo = resolve(args.repo)
const source = gitSource(repo, args.commit)
exitWhenNoTypeScriptOrJavaScript()
const rules = importRules(source)
for (const line of rules.notRead) console.error(`Not read: ${line}`)

/* The schema allows lower-case letters, digits and hyphens in a name, starting with a letter or digit. */
const name = basename(repo).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
if (!name) { console.error(`The folder name ${basename(repo)} has no letter or digit to name the config by.`); process.exit(1) }
const roots = rules.includedRoots()
/* include holds files and folders, and an empty entry is not allowed, so the whole repository is written as its top-level
   folders that hold code, and each code file at the root by its own path. */
/* A root file that configures a tool, such as next.config.mjs or vitest.config.ts, holds no code of the project. */
const TOOL_CONFIG = /\.config\.[cm]?[jt]s$/
const isCode = f => CODE_EXTENSIONS.some(e => f.endsWith(e)) && !matches(DEFAULT_EXCLUDE, f)
const topFolders = () => {
  const folders = source.files.filter(f => f.includes('/') && isCode(f)).map(f => f.split('/')[0] + '/')
  const rootFiles = source.files.filter(f => !f.includes('/') && isCode(f) && !TOOL_CONFIG.test(f))
  return [...new Set([...folders, ...rootFiles])].sort(byCodeUnit)
}
const include = roots.includes('') || !roots.length ? topFolders() : roots.filter(a => !matches(DEFAULT_EXCLUDE, a) && !roots.some(b => b !== a && b.endsWith('/') && a.startsWith(b))).sort(byCodeUnit)
if (!include.length) { console.error('No code file in the commit sits in a folder, so the config would have nothing in scope.'); process.exit(1) }
const config = { name, title: name.charAt(0).toUpperCase() + name.slice(1), include, exclude: DEFAULT_EXCLUDE }

const scoped = source.files.filter(f => isIncluded(config.include, f) && CODE_EXTENSIONS.some(e => f.endsWith(e)) && !matches(config.exclude, f))
const generated = generatedFiles(scoped)
const files = scoped.filter(f => !(f in generated))
const generatedFrom = Object.fromEntries(Object.entries(generated).filter(([, from]) => from))
const entries = buildEntries()

config.generated = Object.keys(generated).sort(byCodeUnit)
config.packages = roles(layout(files, packagesOf(source.files, files)))
config.systems = { 'store:files': FILE_STORE }
config.adapter = {
  command: COMMAND,
  settings: {
    extensions: CODE_EXTENSIONS,
    ...(Object.keys(generatedFrom).length ? { generatedFrom } : {}),
    entrySources: entries.entrySources,
    installedFolders: entries.installedFolders,
  },
}
mkdirSync(args.out, { recursive: true })
writeFileSync(join(args.out, 'config.json'), JSON.stringify(config, null, 2) + '\n')
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`
console.log(`${name} @ ${source.commit.slice(0, 8)}: ${plural(config.include.length, 'included path', 'included paths')}, ${plural(Object.keys(config.packages).length, 'package role', 'package roles')}, ${plural(config.generated.length, 'generated file', 'generated files')}, ${plural(entries.entrySources.length, 'entry source', 'entry sources')}.`)

function exitWhenNoTypeScriptOrJavaScript() {
  if (source.files.some(f => CODE_EXTENSIONS.some(e => f.endsWith(e)))) return
  const found = Object.entries(OTHER_LANGUAGES)
    .map(([language, extensions]) => [language, source.files.filter(f => extensions.some(e => f.endsWith(e))).length])
    .filter(([, count]) => count)
    .sort((a, b) => b[1] - a[1])
    .map(([language]) => language)
  const sees = found.length ? `has no adapter for the ${found.length === 1 ? 'language' : 'languages'} it found (${found.join(', ')})` : 'has no adapter for the languages here'
  console.error(`anatomy found no TypeScript or JavaScript files in this commit, and ${sees}. To draw this repository, write an adapter for its language: run anatomy docs to find the skill, whose steps 1 to 3 say how.`)
  process.exit(1)
}

/* Files whose header names the script that writes them, each with the file it is built from when the header names one. */
function generatedFiles(paths) {
  const out = {}
  for (const f of paths) {
    const m = (source.read(f) ?? '').split('\n').slice(0, HEADER_LINES).join(' ').match(GENERATED_HEADER)
    if (m) out[f] = m[2] && /[/.]/.test(m[2]) ? m[2].replace(/\.$/, '') : null
  }
  return out
}

/* Build scripts each package.json's build command runs, the hooks file of each Claude Code plugin, and each plugin's
   folder, which an install copies whole. */
function buildEntries() {
  const fileSet = new Set(source.files)
  const entrySources = new Set()
  const installedFolders = new Set()
  const dirOf = p => p.split('/').slice(0, -1).join('/')
  for (const p of source.files) {
    if (p.includes('node_modules/')) continue
    if (p === 'package.json' || p.endsWith('/package.json')) {
      const build = readJson(p)?.scripts?.build
      const m = typeof build === 'string' ? build.match(BUILD_SCRIPT) : null
      const target = m ? normalize(`${dirOf(p)}/${m[1]}`) : null
      if (target && fileSet.has(target)) entrySources.add(target)
    }
    if (PLUGIN_MANIFEST.test(p)) {
      const root = dirOf(dirOf(p))
      installedFolders.add(root || '.')
      if (/(^|\/)\.claude-plugin\//.test(p)) {
        const hooks = readJson(p)?.hooks
        const hooksFile = normalize(`${root}/${typeof hooks === 'string' ? hooks : 'hooks/hooks.json'}`)
        if (fileSet.has(hooksFile)) entrySources.add(hooksFile)
      }
    }
  }
  return { entrySources: [...entrySources].sort(byCodeUnit), installedFolders: [...installedFolders].sort(byCodeUnit) }
}

/* A role for each package from its package.json: declarations only, a command (bin), a library (exports), an app (a dev
   script), then a library (main) or an app (a build script). A package with main and a dev script, such as a desktop
   app's shell, is an app. Other packages get no role. */
function roles(lay) {
  const out = {}
  for (const p of lay.packages) {
    const inPackage = lay.modules.filter(m => m.parent === p).flatMap(m => m.files)
    const manifest = p === '.' ? 'package.json' : `${p}/package.json`
    const pkg = source.files.includes(manifest) ? readJson(manifest) : null
    let role = null
    if (inPackage.length && inPackage.every(f => f.endsWith('.d.ts'))) role = 'types'
    else if (pkg?.bin) role = 'cli'
    else if (pkg?.exports) role = 'library'
    else if (pkg?.scripts?.dev) role = 'app'
    else if (pkg?.main) role = 'library'
    else if (pkg?.scripts?.build) role = 'app'
    if (role) out[p] = { role }
  }
  return out
}

function readJson(path) {
  try { return JSON.parse(source.read(path) ?? '') } catch { return null }
}
