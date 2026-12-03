#!/usr/bin/env node
// The anatomy command: writes a first config for a Git repository, builds the data the Map draws from one commit, checks
// it and colors its signatures, and serves or exports the Map. anatomy --help lists the commands, and
// anatomy <command> --help gives each one's options. The repository is read through Git only.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { ANATOMY_ROOT, buildCommit, documentText } from './lib/build-commit.mjs'
import { readJsonFile, shownPath as shown } from './lib/config-shape.mjs'
import { counted } from './lib/count.mjs'
import { dataScripts, exportMap, mapPage } from './lib/export.mjs'
import { CONFIG_FOLDER_DEFAULT, configFolderOf, documentPathOf, makeDataFolder, scriptPathOf } from './lib/locations.mjs'
import { serve } from './lib/serve.mjs'

const MAP_FOLDER = join(ANATOMY_ROOT, 'prototypes', 'map-inbox')
const CHECKER = join(ANATOMY_ROOT, 'tools', 'check.mjs')
const DERIVE_CONFIG = join(ANATOMY_ROOT, 'adapters', 'typescript', 'derive-config.mjs')
const DEFAULT_PORT = 4173
const PAGE_ADDRESSES = new Set(['/', '/index.html', '/map.html'])

const OPTIONS = {
  repo: ['<path>', 'The Git repository. Default: the repository that holds the current folder.'],
  commit: ['<rev>', 'The commit to read. Default: HEAD.'],
  config: ['<folder>', `The config folder, which holds config.json and descriptions.json. Default: ${CONFIG_FOLDER_DEFAULT}.`],
  data: ['<file.json>', "The codebase document. Default: data/<name>.json in the config folder, where <name> is config.json's name."],
}

const DOCS = [
  ['docs/skill/SKILL.md', 'The skill: the steps an agent follows to set anatomy up on a repository, or to write an adapter.'],
  ['docs/README.md', 'The contract: what anatomy, an adapter and a config each own.'],
  ['docs/format.md', 'The data format: the two documents and the adapter document, field by field.'],
  ['docs/codebase-document.md', 'The fields of the codebase document the Map draws.'],
  ['docs/links.md', 'The links both documents hold, and their evidence.'],
  ['docs/adapter.md', 'The adapter contract, the config folder and the checker.'],
  ['docs/anatomy.schema.json', 'The JSON Schema for both documents and for config.json.'],
  ['adapters/typescript/README.md', 'The TypeScript adapter, its settings and what anatomy init writes.'],
  ['tools/anatomy/README.md', 'The anatomy command.'],
]

const COMMANDS = {
  init: {
    summary: 'Write a first config.json for the repository, from its files at one commit.',
    about: 'It works out the scope, packages and roles from the TypeScript and JavaScript files. It stops if config.json exists.',
    options: { repo: OPTIONS.repo, commit: OPTIONS.commit, config: OPTIONS.config },
    run: init,
  },
  build: {
    summary: 'Read the repository at one commit and write the codebase document the Map draws.',
    about: "It runs the config's adapter, then writes the document and, beside it, the same data as a script the Map loads.",
    options: {
      repo: OPTIONS.repo, commit: OPTIONS.commit, config: OPTIONS.config,
      out: ['<file.json>', "Where to write the document. Default: data/<name>.json in the config folder, which Git ignores."],
      js: ['<file.js>', 'Where to write the script. Default: beside the document, with .js in place of .json.'],
      'adapter-out': ['<file.json>', 'Also keep the adapter document here.'],
    },
    run: build,
  },
  check: {
    summary: 'Check the codebase document against the schema, the config and the repository.',
    about: 'It also runs the adapter again, twice, checks that it writes the same bytes, and builds the document again from that output, which must match the data byte for byte. The last line starts "No check failed" when the data is sound.',
    exits: '0 when no check failed, 1 when a check failed, 2 for a usage error: a wrong option, or a repository, config or data file it was told to read that does not exist.',
    options: {
      repo: OPTIONS.repo, config: OPTIONS.config, data: OPTIONS.data,
      adapter: ["'<command>'", "The adapter's shell command line, with {out} for the file it writes. The checker runs it, checks what it writes and compares that with the data. Give the repository, commit and config in it yourself. Default: the config's adapter.command, at the data's commit."],
      runs: ['<n>', 'How many runs of the adapter must write the same bytes. Default: 2.'],
    },
    run: check,
  },
  highlight: {
    summary: 'Color the signatures in the codebase document.',
    about: 'It writes <name>-highlight.js beside the document. Without it, the Map draws signatures without colors.',
    options: { repo: OPTIONS.repo, config: OPTIONS.config, data: OPTIONS.data },
    run: highlightCommand,
  },
  serve: {
    summary: 'Serve the Map on this machine, at http://127.0.0.1:4173/.',
    about: 'It prints the address and keeps running until you press Ctrl-C. Rebuild the data while it runs and reload the page to see it.',
    options: { repo: OPTIONS.repo, config: OPTIONS.config, data: OPTIONS.data, port: ['<n>', `The port. Default: ${DEFAULT_PORT}.`] },
    run: serveCommand,
  },
  export: {
    summary: 'Write a folder that shows the Map, for any static host.',
    about: 'The folder holds index.html, the Map\'s scripts and styles, and the data scripts. It needs no build step and no server code.',
    options: { repo: OPTIONS.repo, config: OPTIONS.config, data: OPTIONS.data, out: ['<folder>', 'The folder to write. It must be new or empty.'] },
    required: ['out'],
    run: exportCommand,
  },
  docs: {
    summary: 'Print where the skill and the contract docs are, in the installed package.',
    about: 'An agent reads the skill to write a config, its descriptions, or an adapter for another language.',
    options: {},
    run: docs,
  },
}

const HELP = `anatomy draws a map of a Git repository's code: its packages, modules and files, and the links between them.

Usage: anatomy <command> [options]

Commands:
${Object.entries(COMMANDS).map(([name, c]) => '  ' + name.padEnd(11) + c.summary).join('\n')}

To draw a repository, run these in it:
  anatomy init
  anatomy build
  anatomy check
  anatomy highlight
  anatomy serve

Run anatomy <command> --help for a command's options. anatomy --version prints the version.`

const EXITS = '0 when the command finished, 1 when it failed, 2 for a usage error: a wrong option, or a repository, config, data file or commit it was told to read that does not exist.'

class UsageError extends Error {}

function helpOf(name) {
  const c = COMMANDS[name]
  const flags = Object.entries(c.options).map(([k, [value]]) => (c.required?.includes(k) ? `--${k} ${value}` : `[--${k} ${value}]`))
  const lines = Object.entries(c.options).map(([k, [value, text]]) => `  --${k} ${value}\n      ${text}`)
  return [`Usage: anatomy ${name} ${flags.join(' ')}`.trimEnd(), '', c.summary + ' ' + c.about, ...(lines.length ? ['', 'Options:', ...lines] : []), '', 'Exit codes: ' + (c.exits ?? EXITS)].join('\n')
}

function main(argv) {
  const [name, ...rest] = argv
  if (name === undefined) { console.error(HELP); return 2 }
  if (name === '--help' || name === '-h') { console.log(HELP); return 0 }
  if (name === 'help') {
    if (rest[0] === undefined) { console.log(HELP); return 0 }
    if (!(rest[0] in COMMANDS)) throw new UsageError(`anatomy has no command ${rest[0]}.`)
    console.log(helpOf(rest[0])); return 0
  }
  if (name === '--version' || name === '-v') { console.log(JSON.parse(readFileSync(join(ANATOMY_ROOT, 'package.json'), 'utf8')).version); return 0 }
  if (!Object.hasOwn(COMMANDS, name)) throw new UsageError(`anatomy has no command ${name}. Run anatomy --help for the list.`)
  const c = COMMANDS[name]
  if (rest.includes('--help') || rest.includes('-h')) { console.log(helpOf(name)); return 0 }
  let values
  try {
    values = parseArgs({ args: rest, strict: true, options: Object.fromEntries(Object.keys(c.options).map(k => [k, { type: 'string' }])) }).values
  } catch (err) {
    throw new UsageError(`${err.message}\n\n${helpOf(name)}`)
  }
  for (const k of c.required ?? []) if (values[k] === undefined) throw new UsageError(`Missing --${k}.\n\n${helpOf(name)}`)
  return c.run(values) ?? 0
}

/* ---------- where things are ---------- */

function repoOf(values) {
  if (values.repo !== undefined) return resolve(values.repo)
  try {
    return execFileSync('git', ['rev-parse', '--show-toplevel'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch {
    throw new UsageError('The current folder is not in a Git repository. Run anatomy inside one, or pass --repo <path>.')
  }
}

const configFolderFor = (values, repo) => (values.config !== undefined ? resolve(values.config) : configFolderOf(repo))

function configNameOf(folder) {
  const path = join(folder, 'config.json')
  if (!existsSync(path)) throw new UsageError(`No config at ${shown(path)}. Run anatomy init first, or pass --config <folder>.`)
  return readJsonFile(path).name
}

/* The data file to read: --data, or the one the config names. It must exist. */
function documentOf(values) {
  const folder = values.data === undefined ? configFolderFor(values, repoOf(values)) : null
  const path = folder ? documentPathOf(folder, configNameOf(folder)) : resolve(values.data)
  if (!existsSync(path)) throw new UsageError(`No data at ${shown(path)}. Run anatomy build first, or pass --data <file.json>.`)
  return path
}

/* The commit to read, as a full hash. The default is the last commit, HEAD. */
function commitOf(repo, rev = 'HEAD') {
  const where = shown(repo) === '.' ? 'this repository' : `the repository at ${shown(repo)}`
  try {
    execFileSync('git', ['-C', repo, 'rev-parse', '--git-dir'], { stdio: 'ignore' })
  } catch {
    if (shown(repo) === '.') throw new UsageError('The current folder is not in a Git repository. Run anatomy inside one, or pass --repo <path>.')
    throw new UsageError(`${shown(repo)} is not in a Git repository. Pass --repo <path> to name one.`)
  }
  try {
    return execFileSync('git', ['-C', repo, 'rev-parse', '--verify', `${rev}^{commit}`], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch {
    if (rev === 'HEAD') throw new UsageError(`${where[0].toUpperCase() + where.slice(1)} has no commits, and anatomy reads the last commit. Make a commit, then run anatomy again.`)
    throw new UsageError(`${rev} is not a commit in ${where}.`)
  }
}

function runNode(script, args) {
  const { status, error } = spawnSync(process.execPath, [script, ...args], { stdio: 'inherit' })
  if (error) throw error
  return status ?? 1
}

/* ---------- the commands ---------- */

function init(values) {
  const repo = repoOf(values)
  const folder = configFolderFor(values, repo)
  if (existsSync(join(folder, 'config.json'))) throw new Error(`${shown(join(folder, 'config.json'))} exists already. Edit it, or pass --config <folder> to write a new one.`)
  const status = runNode(DERIVE_CONFIG, ['--repo', repo, '--commit', commitOf(repo, values.commit), '--out', folder])
  if (status) return status
  console.log(`Wrote ${shown(join(folder, 'config.json'))}. Run anatomy build to draw it as it is. Then follow step 4 of the skill: check the scope, give each package a role, add the outside systems and libraries the code reaches, and write descriptions.json. anatomy docs prints where the skill is.`)
}

function build(values) {
  const repo = repoOf(values)
  const folder = configFolderFor(values, repo)
  const out = values.out !== undefined ? resolve(values.out) : documentPathOf(folder, configNameOf(folder))
  const js = values.js !== undefined ? resolve(values.js) : scriptPathOf(out)
  const { doc } = buildCommit({ repo, commit: commitOf(repo, values.commit), configFolder: folder, adapterOut: values['adapter-out'] })
  if (values.out === undefined) makeDataFolder(out)
  for (const f of [out, js]) mkdirSync(dirname(f), { recursive: true })
  writeFileSync(out, documentText(doc))
  writeFileSync(js, `// Generated by anatomy build, so the Map can load the data with a script tag.\nwindow.ANATOMY_DATA = ${JSON.stringify(doc)};\n`)
  const c = doc.extraction.counts
  const undescribed = doc.extraction.undescribed.length
  console.log(`${doc.repo.name} @ ${doc.repo.commit.slice(0, 8)}: ${counted(c.packages, 'package')}, ${counted(c.modules, 'module')}, ${counted(c.files, 'file')}, ${counted(c.links, 'link')}, ${doc.extraction.unseen.length} unseen. ${counted(undescribed, 'node')} without a description${undescribed ? ', listed by id in extraction.undescribed' : ''}.`)
  console.log(`Wrote ${shown(out)} and ${shown(js)}.`)
  const unbacked = doc.extraction.unbackedSteps
  if (unbacked.length) console.log(`\n${counted(unbacked.length, 'feature step')} in descriptions.json ${unbacked.length === 1 ? 'has' : 'have'} no link behind ${unbacked.length === 1 ? 'it' : 'them'}. Each step must join two nodes that a link joins. Fix the step, or add the missing link in the code. Each line is <feature id>: <from> > <to>:\n${unbacked.map(s => '  ' + s).join('\n')}`)
}

function check(values) {
  const args = []
  const repo = values.repo !== undefined ? resolve(values.repo) : repoOrNull()
  if (repo) args.push('--repo', repo)
  const folder = values.config !== undefined ? resolve(values.config) : repo && existsSync(join(configFolderOf(repo), 'config.json')) ? configFolderOf(repo) : null
  if (folder) args.push('--config', folder)
  const data = values.data !== undefined ? resolve(values.data) : folder && values.adapter === undefined ? documentPathOf(folder, configNameOf(folder)) : null
  if (data) {
    if (!existsSync(data)) throw new UsageError(`No data at ${shown(data)}. Run anatomy build first, or pass --data <file.json>.`)
    args.push('--data', data)
  }
  const adapter = values.adapter ?? (data && folder && repo ? configAdapterCommand({ repo, folder, data }) : undefined)
  if (adapter !== undefined) args.push('--adapter', adapter)
  if (values.runs !== undefined) args.push('--runs', values.runs)
  if (!data && values.adapter === undefined) throw new UsageError(`Nothing to check: give --data <file.json> or --adapter '<command>', or run anatomy init and anatomy build first.`)
  return runNode(CHECKER, args)
}

/* The config's adapter.command as the shell command line the checker runs: from the folder an adapter command runs in, at
   the data's commit, with {out} left for the checker. */
function configAdapterCommand({ repo, folder, data }) {
  const { adapter } = JSON.parse(readFileSync(join(folder, 'config.json'), 'utf8'))
  if (!Array.isArray(adapter?.command)) return undefined
  const values = { repo, commit: JSON.parse(readFileSync(data, 'utf8')).repo.commit, config: folder }
  const quote = (s) => "'" + s.replaceAll("'", "'\\''") + "'"
  const argv = adapter.command.map(a => a.replace(/\{(repo|commit|config)\}/g, (_, k) => values[k]))
  if (argv[0] === 'node') argv[0] = process.execPath
  return [`cd ${quote(ANATOMY_ROOT)} &&`, ...argv.map(a => (a === '{out}' ? a : quote(a)))].join(' ')
}

function repoOrNull() {
  try { return repoOf({}) } catch { return null }
}

async function highlightCommand(values) {
  const { highlight } = await import('./lib/highlight.mjs')
  const documentPath = documentOf(values)
  const { out, signatures, bytes, skipped } = await highlight(documentPath)
  console.log(`${counted(signatures, 'signature')}, ${counted(bytes, 'byte')}${skipped.map(([l, n]) => `, ${n} in ${l} left plain`).join('')}. Wrote ${shown(out)}.`)
}

function serveCommand(values) {
  const port = values.port === undefined ? DEFAULT_PORT : Number(values.port)
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new UsageError('--port must be a whole number from 0 to 65535.')
  const documentPath = values.data !== undefined || values.config !== undefined || values.repo !== undefined || !existsSync(join(MAP_FOLDER, 'data')) ? documentOf(values) : null
  let route = () => null
  let page = '/map.html'
  if (documentPath) {
    mapPage({ mapFolder: MAP_FOLDER, documentPath })
    route = (path) => (PAGE_ADDRESSES.has(path) ? { html: mapPage({ mapFolder: MAP_FOLDER, documentPath }).html } : dataScripts(documentPath).has(path.slice(1)) ? { file: dataScripts(documentPath).get(path.slice(1)) } : null)
    page = '/'
  }
  return new Promise(() => serve({
    folder: MAP_FOLDER,
    port,
    route,
    onListening: (origin) => console.log(documentPath
      ? `Serving the Map of ${shown(documentPath)} at ${origin}${page}. Press Ctrl-C to stop.`
      : `Serving the Map at ${origin}${page}. Add ?repo=<name> to draw data/<name>.js. Press Ctrl-C to stop.`),
    onError: (err) => { console.error(err.code === 'EADDRINUSE' ? `Port ${port} is in use. Pick another with --port <n>.` : err.message); process.exit(1) },
  }))
}

function exportCommand(values) {
  const out = resolve(values.out)
  const { files } = exportMap({ mapFolder: MAP_FOLDER, documentPath: documentOf(values), out })
  console.log(`Wrote ${files.join(', ')} to ${values.out}. Open index.html through any static server.`)
}

function docs() {
  for (const [path, text] of DOCS) console.log(`${join(ANATOMY_ROOT, path)}\n    ${text}`)
}

try {
  process.exitCode = await main(process.argv.slice(2))
} catch (err) {
  console.error(err.message)
  process.exitCode = err instanceof UsageError ? 2 : 1
}
