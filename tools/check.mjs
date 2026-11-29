#!/usr/bin/env node
// Checks anatomy data against docs/anatomy.schema.json and against the repository it describes.
//
//   node tools/check.mjs --data <file.json> [--repo <path>] [--config <folder>]
//   node tools/check.mjs --adapter '<command>' [--data <file.json>] [--repo <path>] [--config <folder>] [--runs <n>]
//
// --data is a codebase document (anatomy.codebase/0.4) or an adapter document (anatomy.adapter/0.2).
// --repo is read through git rev-parse, git ls-tree and git show only. Its working files are never read.
// --adapter is a shell command that writes one document. A {out} in it is replaced with a file path to write;
// without {out}, the command's standard output is the document. The command runs --runs times (2 by default),
// each run under another locale, time zone and temporary folder, and every run must write the same bytes.
// With --data too, the fresh output is checked and then compared with the data.
// The exit code is 0 when nothing failed, 1 when a check failed and 2 for a usage error.
import { execFileSync, execSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const USAGE = "Usage: node tools/check.mjs --data <file.json> [--repo <path>] [--config <folder>] | --adapter '<command>' [--data <file.json>] [--repo <path>] [--config <folder>] [--runs <n>]"
const SCHEMA_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'anatomy.schema.json')
const ADAPTER = 'anatomy.adapter/0.2'
const CODEBASE = 'anatomy.codebase/0.4'
const SHOWN = 12
const SEP = '\x00'
/* Each run of an adapter gets a different locale, time zone and temporary folder, so output that depends on them differs. */
const RUN_ENVIRONMENTS = [
  { LANG: 'en_US.UTF-8', LC_ALL: 'en_US.UTF-8', TZ: 'UTC' },
  { LANG: 'tr_TR.UTF-8', LC_ALL: 'tr_TR.UTF-8', TZ: 'Pacific/Kiritimati' },
  { LANG: 'sv_SE.UTF-8', LC_ALL: 'sv_SE.UTF-8', TZ: 'America/St_Johns' },
]
const FILE_MODES = new Set(['100644', '100755'])

const { values: args } = parseArgs({
  options: { data: { type: 'string' }, repo: { type: 'string' }, config: { type: 'string' }, adapter: { type: 'string' }, runs: { type: 'string', default: '2' } },
})
if (!args.data && !args.adapter) { console.error(USAGE); process.exit(2) }
const runs = Number(args.runs)
if (!Number.isInteger(runs) || runs < 2) { console.error('--runs must be a whole number of 2 or more.'); process.exit(2) }

const schema = JSON.parse(readFileSync(SCHEMA_PATH, 'utf8'))
const results = []
function report(status, check, detail = [], note = '') { results.push({ status, check, detail, note }) }
const outcome = (problems, warnOnly = false) => (problems.length ? (warnOnly ? 'warn' : 'fail') : 'pass')

/* ---------- JSON Schema: the keywords docs/anatomy.schema.json uses ---------- */

function resolveRef(ref) {
  if (!ref.startsWith('#')) throw new Error('Only references inside the schema are supported: ' + ref)
  return ref.slice(2).split('/').filter(Boolean).reduce((node, key) => node[key.replaceAll('~1', '/').replaceAll('~0', '~')], schema)
}
function typeOf(v) { return v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
function validate(s, v, at, errors) {
  if (s === true) return
  if (s === false) { errors.push(at + ': no value is allowed here'); return }
  if (s.$ref) validate(resolveRef(s.$ref), v, at, errors)
  if (s.type) {
    const t = typeOf(v)
    const types = [].concat(s.type)
    if (!types.includes(t) && !(t === 'integer' && types.includes('number'))) { errors.push(at + ': expected ' + types.join(' or ') + ', found ' + t); return }
  }
  if ('const' in s && !same(s.const, v)) errors.push(at + ': must be ' + JSON.stringify(s.const))
  if (s.enum && !s.enum.some(e => same(e, v))) errors.push(at + ': must be one of ' + s.enum.map(e => JSON.stringify(e)).join(', ') + ', found ' + JSON.stringify(v))
  if (typeof v === 'string') {
    if (s.minLength !== undefined && [...v].length < s.minLength) errors.push(at + ': must not be empty')
    if (s.pattern && !new RegExp(s.pattern, 'u').test(v)) errors.push(at + ': ' + JSON.stringify(v) + ' does not match ' + s.pattern)
  }
  if (typeof v === 'number' && s.minimum !== undefined && v < s.minimum) errors.push(at + ': must be at least ' + s.minimum)
  if (Array.isArray(v)) {
    if (s.minItems !== undefined && v.length < s.minItems) errors.push(at + ': needs at least ' + s.minItems + ' item(s)')
    if (s.maxItems !== undefined && v.length > s.maxItems) errors.push(at + ': holds more than ' + s.maxItems + ' items')
    if (s.uniqueItems && new Set(v.map(x => JSON.stringify(x))).size !== v.length) errors.push(at + ': items repeat')
    if (s.items) v.forEach((x, i) => validate(s.items, x, at + '/' + i, errors))
  }
  if (typeOf(v) === 'object') {
    for (const k of s.required ?? []) if (!(k in v)) errors.push(at + ': missing ' + k)
    for (const [k, x] of Object.entries(v)) {
      if (s.properties && k in s.properties) validate(s.properties[k], x, at + '/' + k, errors)
      else if (s.additionalProperties === false) errors.push(at + ': unknown field ' + k)
      else if (typeof s.additionalProperties === 'object') validate(s.additionalProperties, x, at + '/' + k, errors)
    }
  }
  for (const sub of s.allOf ?? []) validate(sub, v, at, errors)
  if (s.anyOf && !s.anyOf.some(sub => { const e = []; validate(sub, v, at, e); return !e.length })) errors.push(at + ': matches none of the allowed forms')
  if (s.if) {
    const e = []
    validate(s.if, v, at, e)
    if (!e.length && s.then) validate(s.then, v, at, errors)
    if (e.length && s.else) validate(s.else, v, at, errors)
  }
}

/* ---------- the repository, through Git ---------- */

/* A line ends at \n. A \r before the \n belongs to the line ending. An empty file has no lines. */
function splitLines(text) {
  if (text === '') return []
  const lines = text.split('\n')
  if (text.endsWith('\n')) lines.pop()
  return lines.map(l => (l.endsWith('\r') ? l.slice(0, -1) : l))
}
function gitReader(repo) {
  const git = (...a) => execFileSync('git', ['-C', repo, ...a], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] })
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const texts = new Map()
  let tree = null
  return {
    commit(rev) { try { return git('rev-parse', '--verify', '--quiet', rev + '^{commit}').toString('utf8').trim() } catch { return null } },
    committedOn(commit) { return git('show', '-s', '--format=%cs', commit).toString('utf8').trim() },
    /* Regular files only: a symlink or a submodule has no text of its own at the commit. */
    files(commit) {
      tree ??= new Set(git('ls-tree', '-r', '-z', commit).toString('utf8').split('\0').filter(Boolean)
        .map(entry => entry.split('\t')).filter(([meta]) => FILE_MODES.has(meta.split(' ')[0])).map(([, path]) => path))
      return tree
    },
    /* The file's text, or null when it is not UTF-8. */
    text(commit, path) {
      if (!texts.has(path)) {
        let text = null
        try { text = decoder.decode(git('show', commit + ':' + path)) } catch {}
        texts.set(path, text)
      }
      return texts.get(path)
    },
  }
}

/* ---------- checks for one document ---------- */

const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
/* The index of the first item not after the one before it, so a repeat counts too, or -1. */
function firstUnsorted(list, key) {
  for (let i = 1; i < list.length; i++) if (byCodeUnit(key(list[i - 1]), key(list[i])) >= 0) return i
  return -1
}
const isSystem = id => /^(ext|store):/.test(id)
const linkKey = e => [e.from, e.to, e.kind, e.via, e.typeOnly ? 't' : ''].join(SEP)
const evidenceKey = x => [x.path, String(x.line).padStart(9, '0'), x.text].join(SEP)
const unseenKey = x => [x.kind, x.path ?? '', String(x.line ?? 0).padStart(9, '0'), x.detail].join(SEP)
const shownKey = k => k.split(SEP).filter(Boolean).join(' > ')
const stemOf = path => path.split('/').pop().replace(/\.[^.]*$/, '').replace(/\.d$/, '')
function listed(items) { return items.slice(0, SHOWN).concat(items.length > SHOWN ? ['and ' + (items.length - SHOWN) + ' more'] : []) }
function setDiff(a, b) { const B = new Set(b); return [...new Set(a)].filter(x => !B.has(x)) }
const dirOf = path => path.split('/').slice(0, -1).join('/') || '.'

function loadConfig(folder) {
  const config = JSON.parse(readFileSync(join(folder, 'config.json'), 'utf8'))
  const systems = new Map()
  for (const [id, s] of Object.entries(config.systems ?? {})) systems.set(id, { imports: [], programs: [], ...s })
  return { config, systems }
}
/* An exclude pattern matches when "/" plus the path contains it, so "/dist/" also matches a dist folder at the root. */
function inScope(config, path) {
  return config.include.some(p => path === p || path.startsWith(p)) && !(config.exclude ?? []).some(p => ('/' + path).includes(p)) &&
    !(config.generated ?? []).includes(path)
}

function checkConfig(cfg, label) {
  const errors = []
  validate({ $ref: '#/$defs/config' }, cfg.config, '', errors)
  const badIds = [...cfg.systems.keys()].filter(id => !/^(ext|store):[a-z0-9][a-z0-9-]*$/.test(id) || (id.startsWith('store:') !== (cfg.systems.get(id).kind === 'store')))
  report(outcome(errors.concat(badIds)), label + ': config.json matches the schema, and each system id starts with ext: or store: as its kind says', listed(errors.concat(badIds.map(id => id + ': id and kind disagree')))) 
}

function checkDocument(doc, label, options) {
  const errors = []
  validate(schema, doc, '', errors)
  if (errors.length) { report('fail', label + ': matches the schema', listed(errors)); return }
  report('pass', label + ': matches the schema (' + doc.schema + ')')
  const kind = doc.schema === ADAPTER ? 'adapter' : 'codebase'
  const links = doc.links
  const commit = kind === 'adapter' ? doc.commit : doc.repo.commit

  if (kind === 'codebase') checkCodebase(doc, label)
  else checkAdapter(doc, label, options)

  const seen = new Set()
  const duplicates = links.map(linkKey).filter(k => (seen.has(k) ? true : (seen.add(k), false)))
  report(outcome(duplicates), label + ': each link appears once', listed(duplicates.map(shownKey)))
  const outOfOrder = firstUnsorted(links, linkKey)
  report(outcome(outOfOrder < 0 ? [] : [1]), label + ': links are sorted by from, to, kind, via and typeOnly, in code-unit order', outOfOrder < 0 ? [] : ['first out of order: link ' + outOfOrder + ', ' + links[outOfOrder].from + ' > ' + links[outOfOrder].to])
  const unsortedItems = links.filter(e => firstUnsorted(e.items, x => x) >= 0)
  report(outcome(unsortedItems), label + ': each link\'s items are sorted in code-unit order (' + unsortedItems.length + ' links are not)', listed(unsortedItems.map(e => e.from + ' > ' + e.to)))
  const badDirection = links.flatMap(e => {
    if (e.from === e.to) return [e.from + ' links to itself']
    if (e.kind === 'event') return isSystem(e.from) && !isSystem(e.to) ? [] : [e.from + ' > ' + e.to + ': an event goes from a system to a file']
    return isSystem(e.from) ? [e.from + ' > ' + e.to + ': a ' + e.kind + ' link starts at a file'] : []
  })
  report(outcome(badDirection), label + ': each link runs from a file, or for an event from a system to a file, and never to itself', listed(badDirection))

  if (options.config) {
    const used = [...new Set(links.flatMap(e => [e.from, e.to]).filter(isSystem))].sort()
    const missing = used.filter(x => !options.config.systems.has(x))
    report(outcome(missing), label + ': each system a link names is defined in the config (' + used.length + ' used)', listed(missing))
  }
  if (!options.git) { report('warn', label + ': not compared with the repository', [], 'Pass --repo to confirm files, line counts and evidence at the commit.'); return }

  const git = options.git
  if (git.commit(commit) !== commit) { report('fail', label + ': the commit exists in the repository', [commit + ' is not a commit there']); return }
  report('pass', label + ': the commit exists in the repository (' + commit.slice(0, 8) + ')')
  const tree = git.files(commit)
  const files = kind === 'adapter' ? doc.files.map(f => f.path) : doc.nodes.filter(n => n.kind === 'file').map(n => n.path)
  const missing = files.filter(p => !tree.has(p))
  report(outcome(missing), label + ': every file is a regular file in the commit (' + files.length + ' files)', listed(missing))

  if (kind === 'codebase') {
    const day = git.committedOn(commit)
    report(outcome(day === doc.repo.committedOn ? [] : [1]), label + ': repo.committedOn is the commit\'s date', day === doc.repo.committedOn ? [] : ['data says ' + doc.repo.committedOn + ', Git says ' + day])
    const wrong = doc.nodes.filter(n => n.kind === 'file' && tree.has(n.path)).flatMap(n => {
      const text = git.text(commit, n.path)
      if (text === null) return [n.path + ': not UTF-8']
      const count = splitLines(text).length
      return count === n.lines ? [] : [n.path + ': data says ' + n.lines + ', the commit has ' + count]
    })
    report(outcome(wrong), label + ': each file\'s lines is its line count at the commit', listed(wrong))
  }
  const unseenList = kind === 'adapter' ? doc.unseen : doc.extraction.unseen ?? []
  {
    const badUnseen = unseenList.filter(u => u.path && !tree.has(u.path)).map(u => u.kind + ': ' + u.path)
    report(outcome(badUnseen), label + ': each unseen entry\'s path is a file in the commit', listed(badUnseen))
    if (kind === 'adapter' && options.config) {
      const reported = new Set([...files, ...doc.unseen.filter(u => u.path).map(u => u.path)])
      const silent = [...tree].filter(p => inScope(options.config.config, p) && !reported.has(p))
      const byExtension = Object.entries(silent.reduce((m, p) => { const x = p.includes('.') ? p.slice(p.lastIndexOf('.')) : '(none)'; m[x] = (m[x] ?? 0) + 1; return m }, {})).sort((a, b) => b[1] - a[1])
      report(outcome(silent, true), label + ': ' + silent.length + ' files in scope are neither read nor named in unseen', byExtension.map(([x, c]) => x + ': ' + c), silent.length ? 'Confirm that none of them is code.' : '')
    }
  }

  const withEvidence = links.filter(e => e.evidence)
  const failures = []
  let lines = 0
  for (const e of withEvidence) {
    const name = e.from + ' > ' + e.to
    if (firstUnsorted(e.evidence, evidenceKey) >= 0) failures.push(name + ': evidence is not sorted by path, line and text, or repeats a line')
    if (e.kind !== 'event' && !e.evidence.some(x => x.path === e.from || x.path === e.to)) failures.push(name + ': no evidence line is in either end')
    const system = options.config?.systems.get(isSystem(e.to) ? e.to : e.from)
    const names = [...e.items, ...(isSystem(e.to) ? [] : [stemOf(e.to)]), ...(system ? [...system.imports.map(x => x.replace(/\*$/, '')), ...system.programs] : [])].filter(Boolean)
    if (!e.evidence.some(x => names.some(nm => x.text.includes(nm) || nm.includes(x.text.replace(/^['"]|['"]$/g, ''))))) failures.push(name + ': no evidence text names an item, the target file or the system')
    for (const x of e.evidence) {
      lines++
      const where = name + ' at ' + x.path + ':' + x.line
      if (!tree.has(x.path)) { failures.push(where + ': not a regular file in the commit'); continue }
      const text = git.text(commit, x.path)
      if (text === null) { failures.push(where + ': the file is not UTF-8'); continue }
      const all = splitLines(text)
      if (x.line > all.length) { failures.push(where + ': the file has ' + all.length + ' lines'); continue }
      if (!all[x.line - 1].includes(x.text)) failures.push(where + ': the line does not contain ' + JSON.stringify(x.text))
    }
  }
  if (withEvidence.length) report(outcome(failures), label + ': each evidence line holds its text at the commit and names the link (' + lines + ' lines for ' + withEvidence.length + ' links)', listed(failures))
  const without = links.length - withEvidence.length
  if (without) report(kind === 'adapter' ? 'fail' : 'warn', label + ': ' + without + ' of ' + links.length + ' links carry no evidence, so their lines were not confirmed')
}

function checkCodebase(doc, label) {
  const x = doc.extraction
  for (const [name, list, key] of [['extraction.scanned', x.scanned ?? [], v => v], ['extraction.languages', x.languages ?? [], v => v], ['extraction.unseen', x.unseen ?? [], unseenKey]]) {
    const i = firstUnsorted(list, key)
    report(outcome(i < 0 ? [] : [1]), label + ': ' + name + ' is sorted in code-unit order, each once (' + list.length + ')', i < 0 ? [] : ['first out of order or repeated: item ' + i + ', ' + shownKey(key(list[i]))])
  }
  const unlisted = [...new Set(doc.nodes.filter(n => n.kind === 'file').map(n => n.language).filter(l => !(x.languages ?? []).includes(l)))]
  report(outcome(unlisted), label + ': each file\'s language is in extraction.languages (' + (x.languages ?? []).join(', ') + ')', unlisted.map(l => l + ' is not in extraction.languages'))
  const parts = doc.repo.notShown ?? []
  const isLanguage = p => p.kind === 'language'
  const misordered = parts.slice(1).flatMap((p, i) => {
    const before = parts[i]
    if (isLanguage(p) && !isLanguage(before)) return [p.name + ': a language after another kind of part']
    return isLanguage(p) === isLanguage(before) && p.bytes > before.bytes ? [(p.name ?? p.path) + ': more bytes than the part before it'] : []
  })
  report(outcome(misordered), label + ': repo.notShown puts languages first, each group largest first (' + parts.length + ' parts)', listed(misordered))
  const byId = new Map()
  const repeated = []
  for (const n of doc.nodes) { if (byId.has(n.id)) repeated.push(n.id); byId.set(n.id, n) }
  report(outcome(repeated), label + ': each node id appears once (' + doc.nodes.length + ' nodes)', listed(repeated))

  const parentKind = { file: 'module', module: 'package' }
  const badParents = doc.nodes.flatMap(n => {
    const want = parentKind[n.kind]
    if (!want) return n.parent ? [n.id + ': a ' + n.kind + ' has no parent'] : []
    const p = byId.get(n.parent)
    if (p?.kind !== want) return [n.id + ': its parent ' + n.parent + ' is ' + (p ? 'a ' + p.kind : 'not a node') + ', not a ' + want]
    if (n.kind === 'file' && n.id !== n.path) return [n.id + ': a file\'s id must be its path']
    if (n.kind === 'file' && dirOf(n.path) !== p.folder) return [n.id + ': its module ' + p.id + ' holds the folder ' + p.folder]
    return []
  })
  report(outcome(badParents), label + ': each file sits in the module for its folder, and each module in a package', listed(badParents))

  const leaf = id => ['file', 'store', 'external'].includes(byId.get(id)?.kind)
  const badEnds = doc.links.flatMap(e => [e.from, e.to].filter(x => !leaf(x)).map(x => e.from + ' > ' + e.to + ': ' + x + (byId.has(x) ? ' is a ' + byId.get(x).kind : ' is not a node')))
  report(outcome(badEnds), label + ': each link joins two files, data stores or outside systems (' + doc.links.length + ' links)', listed(badEnds))

  const badSteps = doc.features.flatMap(c => c.steps.flatMap(s => [s.from, s.to].filter(x => !byId.has(x)).map(x => c.id + ': ' + x + ' is not a node')))
  report(outcome(badSteps), label + ': each feature step names two nodes (' + doc.features.reduce((a, c) => a + c.steps.length, 0) + ' steps)', listed(badSteps))

  const named = doc.nodes.filter(n => n.pathNames || n.pathsPassedIn)
  const nameErrors = named.filter(n => n.kind !== 'store').map(n => n.id + ': only a data store has path names')
  for (const n of named.filter(x => x.kind === 'store')) {
    const used = new Set(doc.links.filter(e => e.to === n.id).flatMap(e => e.items))
    const placed = new Map()
    const place = (path, where) => { if (placed.has(path)) nameErrors.push(path + ': under both ' + placed.get(path) + ' and ' + where); placed.set(path, where) }
    for (const g of n.pathNames ?? []) for (const p of g.paths) place(p, g.name)
    for (const p of n.pathsPassedIn?.paths ?? []) place(p, 'pathsPassedIn')
    for (const p of doc.extraction.pathsNotNamed ?? []) place(p, 'extraction.pathsNotNamed')
    for (const p of placed.keys()) if (!used.has(p)) nameErrors.push(p + ': no link to ' + n.id + ' has this path')
    for (const p of used) if (!placed.has(p)) nameErrors.push(p + ': a link to ' + n.id + ' has this path, but no name, pathsPassedIn or pathsNotNamed lists it')
    const names = new Set((n.pathNames ?? []).map(g => g.name))
    for (const x of doc.extraction.pathNamesUnused ?? []) if (names.has(x)) nameErrors.push(x + ': listed as unused but it names paths')
  }
  if (named.length) report(outcome(nameErrors), label + ': each path in links to the files store is under exactly one name, pathsPassedIn or pathsNotNamed', listed(nameErrors))

  const filePaths = doc.nodes.filter(n => n.kind === 'file').map(n => n.path)
  const holdsFile = folder => filePaths.some(p => folder === '.' ? true : p.startsWith(folder + '/'))
  const partErrors = (doc.repo.notShown ?? []).flatMap(p => {
    const parent = p.path?.split('/').slice(0, -1).join('/') || '.'
    if (p.kind === 'folder' && holdsFile(p.path)) return [p.path + ': a folder part holds a file on the Map']
    if (p.kind === 'folder' && !holdsFile(parent)) return [p.path + ': a folder part is not the shallowest folder with no file on the Map']
    if (p.kind === 'files' && !holdsFile(p.path)) return [p.path + ': a files part is in a folder with no file on the Map']
    return []
  })
  const order = (doc.repo.notShown ?? []).map(p => p.kind === 'language')
  if (order.some((isLanguage, i) => isLanguage && i && !order[i - 1])) partErrors.push('a language part comes after another kind of part')
  if (doc.repo.notShown) report(outcome(partErrors), label + ': repo.notShown lists languages first, each folder part at the shallowest level with no file on the Map, and each files part in a folder that holds some (' + doc.repo.notShown.length + ' parts)', listed(partErrors))

  const repoErrors = []
  if (/^[a-z]+:\/\/[^/@]*@/i.test(doc.repo.remote)) repoErrors.push('repo.remote holds credentials')
  report(outcome(repoErrors), label + ': repo.remote holds no credentials', repoErrors)
  if (options.config) {
    const differ = ['title', 'tagline', 'note', 'url'].filter(k => doc.repo[k] !== options.config.config[k])
    report(outcome(differ), label + ': repo.title, repo.tagline, repo.note and repo.url match config.json', listed(differ.map(k => 'repo.' + k + ' differs from the config')))
  }

  const count = kind => doc.nodes.filter(n => n.kind === kind).length
  const tally = f => Object.fromEntries(Object.entries(doc.links.reduce((m, e) => ((m[f(e)] = (m[f(e)] ?? 0) + 1), m), {})).sort())
  const c = doc.extraction.counts
  const sorted = o => JSON.stringify(Object.fromEntries(Object.entries(o).sort()))
  const countErrors = [
    ['counts.packages', c.packages, count('package')], ['counts.modules', c.modules, count('module')], ['counts.files', c.files, count('file')],
    ['repo.files', doc.repo.files, count('file')], ['counts.links', c.links, doc.links.length],
    ['counts.byKind', sorted(c.byKind), JSON.stringify(tally(e => e.kind))], ['counts.byVia', sorted(c.byVia), JSON.stringify(tally(e => e.via))],
  ].filter(([, said, is]) => said !== is).map(([k, said, is]) => k + ' says ' + said + ', the data has ' + is)
  report(outcome(countErrors), label + ': the counts match the nodes and links', countErrors)

  const unsortedExports = doc.nodes.filter(n => n.exports && firstUnsorted(n.exports, x => x.name) >= 0).map(n => n.id)
  report(outcome(unsortedExports), label + ': each file\'s exports are sorted by name, each name once (' + unsortedExports.length + ' files are not)', listed(unsortedExports))

  const undescribed = doc.nodes.filter(n => !n.summary).map(n => n.id)
  const listGap = [...setDiff(undescribed, doc.extraction.undescribed).map(x => x + ' has no summary but is not listed'), ...setDiff(doc.extraction.undescribed, undescribed).map(x => x + ' is listed but has a summary')]
  report(outcome(listGap), label + ': extraction.undescribed lists exactly the nodes with no summary (' + undescribed.length + ')', listed(listGap))

  const backing = new Map()
  for (const e of doc.links) { const k = e.from + '>' + e.to; backing.set(k, (backing.get(k) ?? true) && !!e.typeOnly) }
  const want = { unbackedSteps: [], stepsBackedOnlyByTypeImports: [], stepsBackedOnlyInReverse: [] }
  const flagErrors = []
  for (const cap of doc.features) for (const s of cap.steps) {
    const f = backing.get(s.from + '>' + s.to), r = backing.get(s.to + '>' + s.from)
    const name = cap.id + ': ' + s.from + ' > ' + s.to
    const unbacked = f === undefined && r === undefined
    const reversed = !unbacked && f === undefined
    const typeOnly = !unbacked && (f ?? true) && (r ?? true)
    if (unbacked) want.unbackedSteps.push(name)
    if (reversed) want.stepsBackedOnlyInReverse.push(name)
    if (typeOnly) want.stepsBackedOnlyByTypeImports.push(name)
    for (const [flag, is] of [['unbacked', unbacked], ['reversed', reversed], ['typeOnly', typeOnly]]) if (!!s[flag] !== is) flagErrors.push(name + ': ' + flag + ' should be ' + is)
  }
  for (const [k, list] of Object.entries(want)) {
    for (const x of setDiff(list, doc.extraction[k])) flagErrors.push('extraction.' + k + ' leaves out ' + x)
    for (const x of setDiff(doc.extraction[k], list)) flagErrors.push('extraction.' + k + ' lists ' + x + ', which the links do not show')
  }
  report(outcome(flagErrors), label + ': the step checks match the links (' + want.unbackedSteps.length + ' unbacked, ' + want.stepsBackedOnlyInReverse.length + ' only in reverse, ' + want.stepsBackedOnlyByTypeImports.length + ' only by types)', listed(flagErrors))
}

function checkAdapter(doc, label, options) {
  for (const [name, list, key] of [['scanned', doc.scanned, x => x], ['languages', doc.languages, x => x], ['packages', doc.packages, x => x.path], ['files', doc.files, x => x.path], ['unseen', doc.unseen, unseenKey]]) {
    const i = firstUnsorted(list, key)
    report(outcome(i < 0 ? [] : [1]), label + ': ' + name + ' are sorted in code-unit order, each once (' + list.length + ')', i < 0 ? [] : ['first out of order or repeated: item ' + i + ', ' + shownKey(key(list[i]))])
  }
  const files = new Set(doc.files.map(f => f.path))
  const badEnds = doc.links.flatMap(e => [e.from, e.to].filter(x => !files.has(x) && !isSystem(x)).map(x => e.from + ' > ' + e.to + ': ' + x + ' is not a file the adapter read'))
  report(outcome(badEnds), label + ': each link joins files the adapter read or systems (' + doc.links.length + ' links)', listed(badEnds))
  const unscanned = [...new Set(doc.links.map(e => e.kind).filter(k => !doc.scanned.includes(k)))]
  report(outcome(unscanned), label + ': each link\'s kind is one the adapter says it scans', unscanned.map(k => k + ' is not in scanned'))
  const exportOrder = doc.files.filter(f => firstUnsorted(f.exports, x => x.name) >= 0).map(f => f.path)
  report(outcome(exportOrder), label + ': each file\'s exports are sorted by name, each name once', listed(exportOrder))
  const unlisted = [...new Set(doc.files.map(f => f.language).filter(l => !doc.languages.includes(l)))]
  report(outcome(unlisted), label + ': each file\'s language is in languages (' + doc.languages.join(', ') + ')', unlisted.map(l => l + ' is not in languages'))
  if (options.config) {
    const outside = doc.files.map(f => f.path).filter(p => !inScope(options.config.config, p))
    report(outcome(outside), label + ': every file the adapter read is in the config\'s scope', listed(outside))
    /* anatomy groups a file under the nearest package folder above it other than the root, else under its top-level folder. */
    const packages = new Set(doc.packages.map(p => p.path).filter(p => p !== '.'))
    const groups = new Set(doc.files.map(f => { const parts = f.path.split('/'); for (let i = parts.length - 1; i >= 1; i--) { const d = parts.slice(0, i).join('/'); if (packages.has(d)) return d } return parts[0] }))
    const unknown = Object.keys(options.config.config.packages ?? {}).filter(p => !groups.has(p))
    report(outcome(unknown), label + ': every package the config gives a role holds files the adapter read', listed(unknown))
  }
}

/* ---------- running an adapter ---------- */

function runAdapter(command) {
  const dir = mkdtempSync(join(tmpdir(), 'anatomy-check-'))
  const outputs = []
  try {
    for (let i = 1; i <= runs; i++) {
      const out = join(dir, 'run-' + i + '.json')
      const temp = join(dir, 'tmp-' + i)
      mkdirSync(temp)
      const writesFile = command.includes('{out}')
      const cmd = command.replaceAll('{out}', "'" + out.replaceAll("'", "'\\''") + "'")
      const env = { ...process.env, ...RUN_ENVIRONMENTS[(i - 1) % RUN_ENVIRONMENTS.length], TMPDIR: temp + '/' }
      let stdout
      try {
        stdout = execSync(cmd, { maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'inherit'], shell: '/bin/sh', env })
      } catch (err) {
        report('fail', 'adapter run ' + i + ' exits with 0', ['exit code ' + err.status])
        return null
      }
      const bytes = writesFile ? (existsSync(out) ? readFileSync(out) : null) : stdout
      if (!bytes) { report('fail', 'adapter run ' + i + ' writes its document', [out + ' was not written']); return null }
      outputs.push(bytes)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  const hashes = outputs.map(b => createHash('sha256').update(b).digest('hex'))
  const odd = hashes.findIndex(h => h !== hashes[0])
  const where = RUN_ENVIRONMENTS.slice(0, runs).map(e => e.LANG + ' ' + e.TZ).join(', ')
  report(odd < 0 ? 'pass' : 'fail', 'the adapter writes the same bytes on each of ' + runs + ' runs, under ' + where + ' (' + outputs[0].length + ' bytes, sha256 ' + hashes[0].slice(0, 12) + ')',
    odd < 0 ? [] : ['run ' + (odd + 1) + ' differs from run 1: ' + firstDifference(outputs[0], outputs[odd])])
  return outputs[0]
}
function firstDifference(a, b) {
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  const line = a.subarray(0, i).toString('utf8').split('\n').length
  return 'the first difference is at byte ' + i + ', on line ' + line
}

function compareWithData(fresh, dataBytes, data) {
  const doc = JSON.parse(fresh.toString('utf8'))
  if (doc.schema === data.schema) {
    const same = Buffer.compare(fresh, dataBytes) === 0
    report(same ? 'pass' : 'fail', 'a fresh run gives the same bytes as the data', same ? [] : [firstDifference(dataBytes, fresh)])
    return
  }
  if (doc.schema !== ADAPTER || data.schema !== CODEBASE) { report('fail', 'a fresh run can be compared with the data', ['the run wrote ' + doc.schema + ' and the data is ' + data.schema]); return }
  report(doc.commit === data.repo.commit ? 'pass' : 'fail', 'the fresh run read the data\'s commit', doc.commit === data.repo.commit ? [] : ['the run read ' + doc.commit + ', the data is for ' + data.repo.commit])
  const key = e => [linkKey(e), [...e.items].sort(byCodeUnit).join(', ')].join(SEP)
  const freshLinks = doc.links.map(key), dataLinks = data.links.map(key)
  const missing = setDiff(freshLinks, dataLinks), extra = setDiff(dataLinks, freshLinks)
  report(missing.length || extra.length ? 'fail' : 'pass', 'the data has exactly the links and items a fresh run finds (' + freshLinks.length + ')',
    listed([...missing.map(x => 'not in the data: ' + shownKey(x)), ...extra.map(x => 'not found by the run: ' + shownKey(x))]))
  const freshFiles = doc.files.map(f => f.path), dataFiles = data.nodes.filter(n => n.kind === 'file').map(n => n.path)
  const gap = [...setDiff(freshFiles, dataFiles).map(x => 'not in the data: ' + x), ...setDiff(dataFiles, freshFiles).map(x => 'not read by the run: ' + x)]
  report(gap.length ? 'fail' : 'pass', 'the data has exactly the files a fresh run reads (' + freshFiles.length + ')', listed(gap))
}

/* ---------- main ---------- */

const options = { git: args.repo ? gitReader(resolve(args.repo)) : null, config: args.config ? loadConfig(resolve(args.config)) : null }
if (options.config) checkConfig(options.config, relative(process.cwd(), resolve(args.config)) || '.')
let data = null, dataBytes = null
if (args.data) {
  dataBytes = readFileSync(args.data)
  data = JSON.parse(dataBytes.toString('utf8'))
  checkDocument(data, relative(process.cwd(), resolve(args.data)), options)
}
if (args.adapter) {
  const fresh = runAdapter(args.adapter)
  if (fresh) {
    checkDocument(JSON.parse(fresh.toString('utf8')), 'adapter output', options)
    if (data) compareWithData(fresh, dataBytes, data)
  }
}

const mark = { pass: 'pass', warn: 'note', fail: 'FAIL' }
for (const r of results) {
  console.log(mark[r.status] + '  ' + r.check + (r.note ? '. ' + r.note : ''))
  for (const d of r.detail) console.log('        ' + d)
}
const failed = results.filter(r => r.status === 'fail').length
console.log((failed ? failed + ' check(s) failed' : 'No check failed') + ', ' + results.filter(r => r.status === 'pass').length + ' passed, ' + results.filter(r => r.status === 'warn').length + ' notes.')
process.exit(failed ? 1 : 0)
