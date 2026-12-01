#!/usr/bin/env node
// Packs anatomy as npm publishes it, installs the tarball into a temporary folder, and runs every command of the installed
// anatomy on a small Git repository it writes there. It fails when the package misses a file that a command or the Map
// loads. README.md in this folder says how to run it.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const ANATOMY_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const USAGE = 'Usage: node test-repos/check-package.mjs [--keep]'
const COMMANDS = ['init', 'build', 'check', 'highlight', 'serve', 'export', 'docs']
const FIXTURE_NAME = 'fixture'
const FIXTURE_FILES = {
  'package.json': JSON.stringify({ name: FIXTURE_NAME, private: true, type: 'module' }, null, 2) + '\n',
  'tsconfig.json': JSON.stringify({ compilerOptions: { module: 'nodenext', strict: true }, include: ['src'] }, null, 2) + '\n',
  'src/greet.ts': "export function greet(name: string): string {\n  return `Hello, ${name}`\n}\n",
  'src/store.ts': "import { readFileSync, writeFileSync } from 'node:fs'\n\nexport function load(): string[] {\n  return JSON.parse(readFileSync('names.json', 'utf8'))\n}\n\nexport function save(names: string[]): void {\n  writeFileSync('names.json', JSON.stringify(names))\n}\n",
  'src/index.ts': "import { greet } from './greet.js'\nimport { load } from './store.js'\n\nfor (const name of load()) console.log(greet(name))\n",
}
const EXPECTED_LINK = { from: 'src/index.ts', to: 'src/greet.ts' }
const SERVE_WAIT_MS = 15000

const { values: args } = parseArgs({ options: { keep: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } })
if (args.help) { console.log(USAGE); process.exit(0) }

const temp = mkdtempSync(join(tmpdir(), 'anatomy-package-'))
const failures = []
const pass = (step) => console.log(`ok    ${step}`)
const fail = (step, detail) => { failures.push(step); console.log(`NOT   ${step}\n${indent(detail)}`) }
const expect = (step, ok, detail) => (ok ? pass(step) : fail(step, detail))

try {
  await main()
} catch (err) {
  fail('the check itself', err.stack ?? String(err))
}
console.log(`\n${failures.length ? `${failures.length} step${failures.length === 1 ? '' : 's'} failed.` : 'Every step passed.'}${args.keep ? ` The package, its install and the fixture are in ${temp}.` : ''}`)
if (!args.keep) rmSync(temp, { recursive: true, force: true })
process.exitCode = failures.length ? 1 : 0

async function main() {
  const { version } = JSON.parse(readFileSync(join(ANATOMY_ROOT, 'package.json'), 'utf8'))
  console.log(`anatomy ${version}, Node ${process.versions.node}. Packing and installing into ${temp}\n`)

  const packed = run('npm', ['pack', '--json', '--pack-destination', temp], { cwd: ANATOMY_ROOT })
  if (packed.status !== 0) return fail('npm pack', packed.output)
  const [{ filename, entryCount, files }] = JSON.parse(packed.stdout)
  pass(`npm pack: ${filename}, ${entryCount} files`)

  const tracked = new Set(run('git', ['ls-files', '-z'], { cwd: ANATOMY_ROOT }).stdout.split('\0'))
  const packedPaths = files.map(f => f.path)
  const nested = packedPaths.filter(p => p.split('/').includes('node_modules'))
  const untracked = packedPaths.filter(p => !tracked.has(p) && !nested.includes(p))
  expect('the package holds no node_modules file', !nested.length, nested.join('\n'))
  expect('the package holds only files Git tracks', !untracked.length, untracked.join('\n'))

  const install = join(temp, 'install')
  mkdirSync(install)
  writeFileSync(join(install, 'package.json'), '{ "private": true }\n')
  const installed = run('npm', ['install', '--no-audit', '--no-fund', '--no-package-lock', '--prefer-offline', join(temp, filename)], { cwd: install })
  if (installed.status !== 0) return fail('npm install of the tarball', installed.output)
  pass('npm install of the tarball')

  const bin = join(install, 'node_modules', '.bin', 'anatomy')
  const anatomy = (argv, cwd = temp) => run(bin, argv, { cwd })

  const v = anatomy(['--version'])
  expect('anatomy --version', v.status === 0 && v.stdout.trim() === version, `Expected ${version}.\n${v.output}`)
  const help = anatomy(['--help'])
  expect('anatomy --help', help.status === 0 && COMMANDS.every(c => help.stdout.includes('  ' + c)), help.output)
  for (const c of COMMANDS) {
    const r = anatomy([c, '--help'])
    expect(`anatomy ${c} --help`, r.status === 0 && r.stdout.startsWith(`Usage: anatomy ${c}`), r.output)
  }

  const docs = anatomy(['docs'])
  const docPaths = docs.stdout.split('\n').filter(l => l && !l.startsWith(' '))
  const missingDocs = docPaths.filter(p => !existsSync(p))
  expect(`anatomy docs: ${docPaths.length} paths`, docs.status === 0 && docPaths.length > 0 && !missingDocs.length, missingDocs.length ? 'Missing from the package:\n' + missingDocs.join('\n') : docs.output)

  const repo = writeFixture(join(temp, FIXTURE_NAME))
  const data = join(repo, '.anatomy', 'data', FIXTURE_NAME + '.json')
  const steps = [
    ['init', () => existsSync(join(repo, '.anatomy', 'config.json'))],
    ['build', () => existsSync(data) && existsSync(data.replace(/\.json$/, '.js')) && hasLink(data)],
    ['check', (r) => lastLine(r.stdout).startsWith('No check failed')],
    ['highlight', () => existsSync(data.replace(/\.json$/, '-highlight.js'))],
  ]
  for (const [command, ok] of steps) {
    const r = anatomy([command], repo)
    const failed = r.status !== 0 || !ok(r)
    expect(`anatomy ${command} on the fixture`, !failed, r.output)
    if (failed && (command === 'init' || command === 'build')) return
  }

  const exported = join(temp, 'export')
  const ex = anatomy(['export', '--out', exported], repo)
  if (ex.status !== 0) return fail('anatomy export on the fixture', ex.output)
  const { missing: exportMissing, loaded: exportLoaded } = await missingAssets(async (path) => {
    const f = join(exported, path === '/' ? 'index.html' : path)
    return existsSync(f) ? readFileSync(f, 'utf8') : null
  })
  expect(`anatomy export on the fixture: the folder holds the ${exportLoaded} files the page loads`, !exportMissing.length, 'Missing:\n' + exportMissing.join('\n'))

  await checkServe(bin, repo)
}

/* Starts anatomy serve on a free port, then asks it for the page and every file the page loads. */
async function checkServe(bin, repo) {
  const step = 'anatomy serve on the fixture'
  const child = spawn(bin, ['serve', '--port', '0'], { cwd: repo, stdio: ['ignore', 'pipe', 'pipe'] })
  let output = ''
  try {
    const origin = await new Promise((done, failed) => {
      const timer = setTimeout(() => failed(new Error(`anatomy serve printed no address within ${SERVE_WAIT_MS / 1000} s.`)), SERVE_WAIT_MS)
      const read = (chunk) => {
        output += chunk
        const m = output.match(/at (http:\/\/127\.0\.0\.1:\d+)\//)
        if (m) { clearTimeout(timer); done(m[1]) }
      }
      child.stdout.on('data', read)
      child.stderr.on('data', read)
      child.on('exit', (code) => { clearTimeout(timer); failed(new Error(`anatomy serve exited with ${code}.`)) })
    })
    const { missing, loaded } = await missingAssets(async (path) => {
      const res = await fetch(origin + path)
      return res.ok ? res.text() : null
    })
    expect(`${step}: it serves the ${loaded} files the page loads`, !missing.length, 'Not served:\n' + missing.join('\n'))
  } catch (err) {
    fail(step, `${err.message}\n${output}`)
  } finally {
    child.kill()
  }
}

/* The addresses the Map's page loads that read() cannot find, and how many it found, following script and stylesheet tags, module imports and CSS
   url() and @import. read(path) returns the text at an address such as /map.js, or null. */
async function missingAssets(read) {
  const missing = []
  const seen = new Set()
  const queue = ['/']
  while (queue.length) {
    const path = queue.shift()
    if (seen.has(path)) continue
    seen.add(path)
    const text = await read(path)
    if (text === null) { missing.push(path); continue }
    for (const ref of referencesIn(path, text)) {
      const url = new URL(ref, 'http://page' + (path === '/' ? '/index.html' : path))
      if (url.host === 'page') queue.push(url.pathname)
    }
  }
  if (seen.size < 3) missing.push(`(the page loads only ${[...seen].join(', ')}, so the walk found nothing to follow)`)
  return { missing, loaded: seen.size - missing.length }
}

function referencesIn(path, text) {
  const patterns = path === '/' || path.endsWith('.html')
    ? [/<script[^>]*\ssrc="([^"]+)"/g, /<link[^>]*\shref="([^"]+)"/g]
    : path.endsWith('.css')
      ? [/@import\s+(?:url\()?["']?([^"')\s;]+)/g, /url\(\s*["']?([^"')#][^"')]*)["']?\s*\)/g]
      : [/(?:^|[;\s])(?:import|export)\s[^'"]*?from\s*['"](\.{1,2}\/[^'"]+)['"]/g, /(?:^|[;\s])import\s*['"](\.{1,2}\/[^'"]+)['"]/g, /import\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g]
  return patterns.flatMap(p => [...text.matchAll(p)].map(m => m[1])).filter(r => !/^(data:|https?:|\/\/)/.test(r))
}

function writeFixture(repo) {
  for (const [path, text] of Object.entries(FIXTURE_FILES)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true })
    writeFileSync(join(repo, path), text)
  }
  const git = (argv) => {
    const r = run('git', ['-c', 'user.name=anatomy', '-c', 'user.email=anatomy@example.com', '-c', 'commit.gpgsign=false', ...argv], { cwd: repo })
    if (r.status !== 0) throw new Error(`git ${argv.join(' ')} failed:\n${r.output}`)
  }
  git(['init', '-q'])
  git(['add', '.'])
  git(['commit', '-q', '-m', 'The fixture'])
  return repo
}

function hasLink(dataPath) {
  const { links } = JSON.parse(readFileSync(dataPath, 'utf8'))
  return links.some(l => l.from === EXPECTED_LINK.from && l.to === EXPECTED_LINK.to)
}

function lastLine(text) {
  return text.trim().split('\n').at(-1).trim()
}

function run(command, argv, { cwd }) {
  const r = spawnSync(command, argv, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  return { status: r.status ?? 1, stdout: r.stdout ?? '', output: `$ ${command} ${argv.join(' ')}\n${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? r.error.message + '\n' : ''}` }
}

function indent(text) {
  return text.trimEnd().split('\n').map(l => '      ' + l).join('\n')
}
