#!/usr/bin/env node
// Runs anatomy init, build and check, with no hand-written config, on each public repository in repos.json, at its pinned
// commit, and compares each result with what the list expects. README.md in this folder says how to run it.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { counted } from '../tools/anatomy/lib/count.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const ANATOMY_ROOT = resolve(HERE, '..')
const ANATOMY = join(ANATOMY_ROOT, 'tools', 'anatomy', 'anatomy.mjs')
const DEFAULT_CACHE = join(ANATOMY_ROOT, '.scratch', 'test-repos')
const REQUIREMENTS = ['minFiles', 'links', 'noLinks', 'exports', 'roles', 'maxUnseen']
const USAGE = 'Usage: node test-repos/run.mjs [--cache <folder>] [--only <name,name>]'

const { values: args } = parseArgs({ options: { cache: { type: 'string' }, only: { type: 'string' }, help: { type: 'boolean', short: 'h' } } })
if (args.help) { console.log(USAGE); process.exit(0) }

const cache = resolve(args.cache ?? DEFAULT_CACHE)
const { repos } = JSON.parse(readFileSync(join(HERE, 'repos.json'), 'utf8'))
const only = args.only?.split(',')
const unknown = only?.filter(n => !repos.some(r => r.name === n)) ?? []
if (unknown.length) { console.error(`repos.json has no repository named ${unknown.join(', ')}.\n${USAGE}`); process.exit(2) }
const unmarked = repos.filter(r => r.expect === 'fail' && !r.failsAt).map(r => r.name)
if (unmarked.length) { console.error(`In repos.json, ${unmarked.join(', ')} expect a failure and give no failsAt.`); process.exit(2) }
const chosen = only ? repos.filter(r => only.includes(r.name)) : repos

console.log(`anatomy at ${git(ANATOMY_ROOT, ['rev-parse', '--short', 'HEAD'])}, Node ${process.versions.node}. Cache: ${shown(cache)}\n`)
const results = chosen.map(runOne)
writeFileSync(join(cache, 'results.json'), JSON.stringify(results, null, 2) + '\n')

const mismatched = results.filter(r => !r.asExpected)
console.log(`\n${results.length - mismatched.length} of ${counted(results.length, 'repository', 'repositories')} gave the result repos.json expects.${mismatched.length ? ' Not as expected: ' + mismatched.map(r => r.name).join(', ') + '.' : ''}`)
console.log(`Logs and data are in ${shown(join(cache, 'runs'))}.`)
process.exitCode = mismatched.length ? 1 : 0

function runOne(repo) {
  const started = Date.now()
  const clone = join(cache, 'clones', repo.name)
  const run = join(cache, 'runs', repo.name)
  const config = join(run, 'config')
  rmSync(run, { recursive: true, force: true })
  mkdirSync(run, { recursive: true })

  const steps = []
  const step = (name, fn) => {
    if (steps.some(s => s.exitCode !== 0)) return
    const { exitCode, output } = fn()
    writeFileSync(join(run, name + '.log'), output)
    steps.push({ name, exitCode })
  }
  step('clone', () => cloneAt(repo, clone))
  for (const command of ['init', 'build', 'check']) step(command, () => anatomy([command, '--repo', clone, '--config', config]))

  const failedStep = steps.find(s => s.exitCode !== 0)
  const built = steps.some(s => s.name === 'build' && s.exitCode === 0)
  const failures = [
    ...(failedStep ? [`anatomy ${failedStep.name} exited with ${failedStep.exitCode}. See ${shown(join(run, failedStep.name + '.log'))}.`] : []),
    ...(built ? unmet(repo.pass, builtDocument(config)) : []),
  ]
  const failsAt = failedStep ? failedStep.name : failures.length ? 'map' : null
  const asExpected = repo.expect === 'pass' ? failsAt === null : failsAt === repo.failsAt
  const result = { name: repo.name, commit: repo.commit, expect: repo.expect, expectedFailsAt: repo.failsAt ?? null, failsAt, asExpected, steps, failures, seconds: Math.round((Date.now() - started) / 100) / 10 }

  const verdict = asExpected ? (repo.expect === 'fail' ? `known failure at ${failsAt}, as expected` : 'pass, as expected') : notExpected(repo, failsAt)
  console.log(`${asExpected ? 'ok  ' : 'NOT '} ${repo.name.padEnd(16)} ${verdict} (${result.seconds} s)`)
  for (const f of failures) console.log(`       ${f}`)
  return result
}

function notExpected(repo, failsAt) {
  if (repo.expect === 'pass') return `fails at ${failsAt}, where repos.json expects a pass`
  if (failsAt === null) return 'passes, where repos.json expects a known failure. If anatomy fixed it, set expect to pass and remove failsAt and knownFailure'
  return `fails at ${failsAt}, where repos.json expects it to fail at ${repo.failsAt}`
}

/* The codebase document anatomy build wrote, at its default path in the config folder: data/<name>.json. */
function builtDocument(config) {
  const { name } = JSON.parse(readFileSync(join(config, 'config.json'), 'utf8'))
  return JSON.parse(readFileSync(join(config, 'data', name + '.json'), 'utf8'))
}

/* Each part of a repository's pass that the codebase document does not meet, as a sentence. */
function unmet(pass, doc) {
  const out = []
  const unknownKeys = Object.keys(pass).filter(k => !REQUIREMENTS.includes(k))
  if (unknownKeys.length) out.push(`pass has the unknown key ${unknownKeys.join(', ')}, which checks nothing. The keys are ${REQUIREMENTS.join(', ')}.`)
  if (!Number.isInteger(pass.minFiles)) out.push('pass.minFiles is not a whole number, so the Map has no least size.')
  if (doc.repo.files < pass.minFiles) out.push(`The Map has ${doc.repo.files} file${doc.repo.files === 1 ? '' : 's'}, fewer than ${pass.minFiles}.`)
  const linked = new Set(doc.links.map(l => l.from + '\n' + l.to))
  const files = new Set(doc.nodes.filter(n => n.kind === 'file').map(n => n.id))
  const notFiles = (paths, shows) => [...new Set(paths)].filter(p => !files.has(p)).map(p => `${p} is not a file on the Map. Expected from ${shows}.`)
  const exportsOf = path => new Set((doc.nodes.find(n => n.id === path)?.exports ?? []).map(x => x.name))
  for (const l of pass.links ?? []) {
    if (l.items?.length === 0) out.push(`The link from ${l.from} to ${l.to} lists no items, so its items check nothing. Remove items, or name them.`)
    const absent = notFiles([l.from, l.to], l.shows)
    if (absent.length) { out.push(...absent); continue }
    const link = doc.links.find(e => e.from === l.from && e.to === l.to)
    if (!link) { out.push(`No link from ${l.from} to ${l.to}. Expected from ${l.shows}.`); continue }
    const missing = (l.items ?? []).filter(i => !link.items.includes(i) || !exportsOf(l.to).has(i))
    if (missing.length) out.push(`The link from ${l.from} to ${l.to} lacks the item${missing.length === 1 ? '' : 's'} ${missing.join(', ')}, or ${l.to} does not export ${missing.length === 1 ? 'it' : 'them'}. Expected from ${l.shows}.`)
  }
  for (const e of pass.exports ?? []) {
    if (!e.names?.length) { out.push(`The exports requirement for ${e.file} lists no names, so it checks nothing.`); continue }
    const absent = notFiles([e.file], e.shows)
    if (absent.length) { out.push(...absent); continue }
    const have = exportsOf(e.file)
    const missing = e.names.filter(n => !have.has(n))
    if (missing.length) out.push(`${e.file} lists no export named ${missing.join(', ')}. Expected from ${e.shows}.`)
  }
  for (const r of pass.roles ?? []) {
    if (!r.package || !r.role) { out.push('A roles requirement needs a package and a role.'); continue }
    const role = doc.nodes.find(n => n.kind === 'package' && n.id === r.package)?.role
    if (role !== r.role) out.push(`The package ${r.package} has ${role === undefined ? 'no node' : 'the role ' + role}, not ${r.role}. Expected from ${r.shows}.`)
  }
  for (const l of pass.noLinks ?? []) {
    const absent = notFiles([l.from, l.to], l.shows)
    out.push(...absent)
    if (!absent.length && linked.has(l.from + '\n' + l.to)) out.push(`A link from ${l.from} to ${l.to}, which means ${l.shows}.`)
  }
  for (const [kind, max] of Object.entries(pass.maxUnseen ?? {})) {
    const n = doc.extraction.unseen.filter(u => u.kind === kind).length
    if (n > max) out.push(`${n} unseen entries of kind ${kind}, more than ${max}.`)
  }
  return out
}

/* A clone with only the pinned commit, its HEAD detached at it. A clone already at the commit is reused. anatomy reads the
   commit through Git, so the clone has no working files. */
function cloneAt(repo, folder) {
  if (existsSync(join(folder, '.git')) && gitOrNull(folder, ['rev-parse', 'HEAD']) === repo.commit) return { exitCode: 0, output: `Reused ${folder} at ${repo.commit}.\n` }
  rmSync(folder, { recursive: true, force: true })
  mkdirSync(folder, { recursive: true })
  let output = ''
  for (const argv of [['init', '-q'], ['remote', 'add', 'origin', repo.url + '.git'], ['fetch', '-q', '--depth', '1', '--no-tags', 'origin', repo.commit], ['update-ref', '--no-deref', 'HEAD', repo.commit]]) {
    const r = spawnSync('git', argv, { cwd: folder, encoding: 'utf8' })
    output += `$ git ${argv.join(' ')}\n${r.stdout}${r.stderr}`
    if (r.status !== 0) return { exitCode: r.status ?? 1, output }
  }
  return { exitCode: 0, output }
}

function anatomy(argv) {
  const r = spawnSync(process.execPath, [ANATOMY, ...argv], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
  return { exitCode: r.status ?? 1, output: `$ anatomy ${argv.join(' ')}\n${r.stdout}${r.stderr}${r.error ? r.error.message + '\n' : ''}` }
}

function git(cwd, argv) {
  return spawnSync('git', argv, { cwd, encoding: 'utf8' }).stdout.trim()
}

function gitOrNull(cwd, argv) {
  const r = spawnSync('git', argv, { cwd, encoding: 'utf8' })
  return r.status === 0 ? r.stdout.trim() : null
}

function shown(path) {
  return relative(process.cwd(), path) || '.'
}
