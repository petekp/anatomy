#!/usr/bin/env node
// Writes what changed in a repository's shape between a baseline commit and the commit the Map draws.
//
//   node tools/since.mjs --baseline-data <before.json> --data <data.json> --summary <since.json> --out <since.js>
//   node tools/since.mjs --repo <path> --baseline <rev> --config <folder> --data <data.json> --summary <since.json> --out <since.js>
//
// --data is the codebase document the Map draws, such as data/inbox.json. --baseline-data is the codebase document for
// the baseline commit. Without it, the baseline is built here: anatomy build runs the config's adapter on that commit,
// reading the repository through Git only. --summary holds the sentences an agent wrote about this pair of commits.
// Two runs with the same inputs write identical bytes.
import { readFileSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'

import { buildCommit } from '../../../tools/anatomy/lib/build-commit.mjs'
import { SCHEMA } from '../../../tools/anatomy/lib/build.mjs'

const USAGE = 'Usage: node tools/since.mjs (--baseline-data <before.json> | --repo <path> --baseline <rev> --config <folder>) --data <data.json> --summary <since.json> --out <since.js>'
const { values: args } = parseArgs({
  options: {
    repo: { type: 'string' }, baseline: { type: 'string' }, config: { type: 'string' }, 'baseline-data': { type: 'string' },
    data: { type: 'string' }, summary: { type: 'string' }, out: { type: 'string' },
  },
})
const needed = args['baseline-data'] ? ['data', 'summary', 'out'] : ['repo', 'baseline', 'config', 'data', 'summary', 'out']
for (const k of needed) if (!args[k]) { console.error('Missing --' + k + '. ' + USAGE); process.exit(2) }

const after = JSON.parse(readFileSync(args.data, 'utf8'))
/* Features are not compared, and a feature can name a file that the baseline does not have yet. */
const before = args['baseline-data']
  ? JSON.parse(readFileSync(args['baseline-data'], 'utf8'))
  : buildCommit({ repo: args.repo, commit: args.baseline, configFolder: args.config, features: false }).doc
for (const [name, doc] of [['--data', after], ['the baseline', before]]) if (doc.schema !== SCHEMA) throw new Error(name + ' is ' + doc.schema + ', and since.mjs reads ' + SCHEMA + '.')
if (before.repo.name !== after.repo.name) throw new Error('The baseline is ' + before.repo.name + ' and the data is ' + after.repo.name + '.')

/* ---------- nodes ---------- */
function index(data) {
  const byId = new Map(data.nodes.map(n => [n.id, n]))
  const of = kind => data.nodes.filter(n => n.kind === kind)
  /* The module or package a leaf belongs to. A data store or an outside system stands for itself. */
  const moduleOf = id => { const n = byId.get(id); return n.kind === 'file' ? n.parent : id }
  const packageOf = id => { const n = byId.get(id); return n.kind === 'file' ? byId.get(n.parent).parent : id }
  return { data, byId, of, moduleOf, packageOf }
}
const A = index(before), B = index(after)
const byPath = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
const ids = (x, kind) => new Set(x.of(kind).map(n => n.id))
function setDiff(kind) {
  const a = ids(A, kind), b = ids(B, kind)
  return { before: a.size, after: b.size, added: [...b].filter(i => !a.has(i)).sort(byPath), removed: [...a].filter(i => !b.has(i)).sort(byPath) }
}
const packages = setDiff('package'), modules = setDiff('module'), files = setDiff('file')
const moves = B.of('file')
  .filter(f => A.byId.has(f.id) && A.byId.get(f.id).parent !== f.parent)
  .map(f => ({ file: f.id, from: A.byId.get(f.id).parent, to: f.parent }))
  .sort((x, y) => byPath(x.file, y.file))
const gone = [...packages.removed, ...modules.removed, ...files.removed].map(id => {
  const n = A.byId.get(id)
  return { id, kind: n.kind, parent: n.parent ?? null, name: n.title ?? n.name }
})

/* ---------- links ---------- */
/* A link joins two modules, or two packages, when a file in one has an edge to a file in the other.
   A data store or an outside system is an end of its own at both levels. */
function links(x, level) {
  const end = level === 'module' ? x.moduleOf : x.packageOf
  const out = new Map()
  for (const e of x.data.links) {
    const from = end(e.from), to = end(e.to)
    if (from === to) continue
    const key = from + ' > ' + to
    const g = out.get(key) ?? { from, to, edges: 0, inferred: true }
    g.edges++
    if (!e.inferred) g.inferred = false
    out.set(key, g)
  }
  return out
}
function isCode(x, id) { const k = x.byId.get(id)?.kind; return k === 'module' || k === 'package' }
function linkDiff(level) {
  const a = links(A, level), b = links(B, level)
  const pick = (from, to, x) => [...from].filter(([k]) => !to.has(k)).map(([, g]) => ({ ...g, outside: !(isCode(x, g.from) && isCode(x, g.to)) }))
  const sort = list => list.sort((p, q) => byPath(p.from, q.from) || byPath(p.to, q.to))
  const count = (m, x, outside) => [...m.values()].filter(g => !(isCode(x, g.from) && isCode(x, g.to)) === outside).length
  return {
    before: count(a, A, false), after: count(b, B, false), outsideBefore: count(a, A, true), outsideAfter: count(b, B, true),
    added: sort(pick(b, a, B)), removed: sort(pick(a, b, A)),
  }
}
const packageLinks = linkDiff('package'), moduleLinks = linkDiff('module')

/* ---------- exports ---------- */
/* A signature is compared without its comments and with its spaces collapsed, so a reworded doc comment is not a change.
   Comments are removed in the languages that write them with // and slash-star. In any other language only spaces collapse. */
const SLASH_COMMENTS = new Set(['typescript', 'javascript', 'go', 'swift', 'rust', 'java', 'kotlin', 'scala', 'c', 'cpp', 'csharp', 'objc', 'dart'])
function plain(sig, language) {
  const text = sig ?? ''
  const bare = SLASH_COMMENTS.has(language) ? text.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ') : text
  return bare.replace(/\s+/g, ' ').trim()
}
const TOKEN = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`|[A-Za-z_$][\w$]*|\d[\w.]*|=>|\.\.\.|\s+|./g
function tokens(s) { return s.match(TOKEN) ?? [] }
/* The added and removed parts of a changed signature, as runs of [op, text]: 0 kept, 1 added, -1 removed. */
function sigDiff(was, now) {
  const a = tokens(was), b = tokens(now)
  const L = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
  const ops = []
  let i = 0, j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { ops.push([0, a[i]]); i++; j++ }
    else if (j < b.length && (i === a.length || L[i][j + 1] >= L[i + 1][j])) { ops.push([1, b[j]]); j++ }
    else { ops.push([-1, a[i]]); i++ }
  }
  /* A kept space or single sign between two changes joins them, so a change reads as one piece of text. */
  for (let k = 1; k < ops.length - 1; k++) {
    if (ops[k][0] === 0 && /^(\s+|[,;:|&]|\s?)$/.test(ops[k][1]) && ops[k - 1][0] !== 0 && ops[k + 1][0] !== 0) {
      ops.splice(k, 1, [-1, ops[k][1]], [1, ops[k][1]])
    }
  }
  /* Removed text comes before added text inside each change, and neighbors with one op merge. */
  const runs = []
  let k = 0
  while (k < ops.length) {
    if (ops[k][0] === 0) { push(runs, 0, ops[k][1]); k++; continue }
    let del = '', add = ''
    while (k < ops.length && ops[k][0] !== 0) { if (ops[k][0] < 0) del += ops[k][1]; else add += ops[k][1]; k++ }
    if (del) push(runs, -1, del)
    if (add) push(runs, 1, add)
  }
  return tidy(runs)
}
/* Spaces at either end of a change are kept text, so a change never shows as a tinted space. A removed run of only
   spaces is dropped, so the text reads as the new signature does. */
function tidy(runs) {
  const out = []
  for (const [op, text] of runs) {
    if (op === 0) { push(out, 0, text); continue }
    if (op < 0 && !text.trim()) continue
    const [, lead, body, trail] = text.match(/^(\s*)([\s\S]*?)(\s*)$/)
    if (lead) push(out, 0, ' ')
    if (body) push(out, op, body)
    if (trail) push(out, 0, ' ')
  }
  return out.map(([op, text]) => [op, op === 0 ? text.replace(/\s+/g, ' ') : text])
}
function push(runs, op, text) { const last = runs[runs.length - 1]; if (last && last[0] === op) last[1] += text; else runs.push([op, text]) }

const exports = []
const fileIds = [...new Set([...ids(A, 'file'), ...ids(B, 'file')])].sort(byPath)
for (const id of fileIds) {
  const was = new Map((A.byId.get(id)?.exports ?? []).map(x => [x.name, x]))
  const now = new Map((B.byId.get(id)?.exports ?? []).map(x => [x.name, x]))
  /* A removed export belongs to the module that had it, which a moved file has since left. */
  const module = B.byId.get(id)?.parent ?? A.byId.get(id).parent
  const moduleWas = A.byId.get(id)?.parent ?? module
  const language = B.byId.get(id)?.language ?? A.byId.get(id).language
  const languageWas = A.byId.get(id)?.language ?? language
  const names = [...new Set([...was.keys(), ...now.keys()])].sort(byPath)
  for (const name of names) {
    const a = was.get(name), b = now.get(name)
    if (!a) exports.push({ file: id, module, name, kind: b.kind, change: 'added' })
    else if (!b) exports.push({ file: id, module: moduleWas, name, kind: a.kind, change: 'removed' })
    else if (a.kind !== b.kind || plain(a.signature, languageWas) !== plain(b.signature, language)) {
      exports.push({ file: id, module, name, kind: b.kind, change: 'changed', ...(a.kind !== b.kind ? { was: a.kind } : {}), diff: sigDiff(plain(a.signature, languageWas), plain(b.signature, language)) })
    }
  }
}

/* ---------- counts for each node ---------- */
const nodes = {}
const at = id => (nodes[id] ??= {})
const bump = (id, group, key) => { const n = at(id); n[group] ??= {}; n[group][key] = (n[group][key] ?? 0) + 1 }
for (const id of [...packages.added, ...modules.added, ...files.added]) at(id).status = 'added'
for (const id of [...packages.removed, ...modules.removed, ...files.removed]) at(id).status = 'removed'
for (const id of files.added) { const m = B.byId.get(id).parent; bump(m, 'files', 'added'); bump(B.byId.get(m).parent, 'files', 'added') }
for (const id of files.removed) { const m = A.byId.get(id).parent; bump(m, 'files', 'removed'); bump(A.byId.get(m).parent, 'files', 'removed') }
for (const mv of moves) { bump(mv.from, 'files', 'movedOut'); bump(mv.to, 'files', 'movedIn') }
for (const x of exports) {
  bump(x.file, 'exports', x.change); bump(x.module, 'exports', x.change)
  bump((B.byId.get(x.module) ?? A.byId.get(x.module)).parent, 'exports', x.change)
}
const sortedNodes = Object.fromEntries(Object.keys(nodes).sort(byPath).map(k => [k, nodes[k]]))
const total = change => exports.filter(x => x.change === change).length
const exportCount = x => x.of('file').reduce((s, f) => s + (f.exports?.length ?? 0), 0)

/* ---------- the sentences ---------- */
const summary = JSON.parse(readFileSync(args.summary, 'utf8'))
for (const [k, side] of [['from', before], ['to', after]]) {
  if (!side.repo.commit.startsWith(summary[k])) throw new Error(args.summary + ' was written for ' + k + ' ' + summary[k] + ', not ' + side.repo.commit.slice(0, 8) + '. Write it again for these commits.')
}
for (const s of summary.sentences) for (const m of s.matchAll(/\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g)) {
  if (!B.byId.has(m[1]) && !A.byId.has(m[1])) throw new Error(args.summary + ' links to ' + m[1] + ', which neither commit has.')
}

const out = {
  schema: 'anatomy.since/0.1',
  repo: after.repo.name,
  from: { commit: before.repo.commit, committedOn: before.repo.committedOn },
  to: { commit: after.repo.commit, committedOn: after.repo.committedOn },
  summary: { by: summary.by, sentences: summary.sentences },
  counts: {
    packages: { before: packages.before, after: packages.after, added: packages.added.length, removed: packages.removed.length },
    modules: { before: modules.before, after: modules.after, added: modules.added.length, removed: modules.removed.length },
    files: { before: files.before, after: files.after, added: files.added.length, removed: files.removed.length, moved: moves.length },
    packageLinks: { before: packageLinks.before, after: packageLinks.after, added: packageLinks.added.filter(l => !l.outside).length, removed: packageLinks.removed.filter(l => !l.outside).length },
    moduleLinks: { before: moduleLinks.before, after: moduleLinks.after, added: moduleLinks.added.filter(l => !l.outside).length, removed: moduleLinks.removed.filter(l => !l.outside).length },
    outsideLinks: { before: moduleLinks.outsideBefore, after: moduleLinks.outsideAfter, added: moduleLinks.added.filter(l => l.outside).length, removed: moduleLinks.removed.filter(l => l.outside).length },
    exports: { before: exportCount(A), after: exportCount(B), added: total('added'), removed: total('removed'), changed: total('changed') },
  },
  nodes: sortedNodes,
  gone,
  moves,
  links: { package: { added: packageLinks.added, removed: packageLinks.removed }, module: { added: moduleLinks.added, removed: moduleLinks.removed } },
  exports,
}
writeFileSync(args.out, '// Generated by tools/since.mjs: what changed in the shape between two commits.\nwindow.ANATOMY_SINCE = ' + JSON.stringify(out) + ';\n')
const c = out.counts
console.log(out.repo + ' ' + out.from.commit.slice(0, 8) + ' to ' + out.to.commit.slice(0, 8) + ': files +' + c.files.added + ' -' + c.files.removed + ', ' + c.files.moved + ' moved; modules +' + c.modules.added + ' -' + c.modules.removed +
  '; links between packages +' + c.packageLinks.added + ' -' + c.packageLinks.removed + ', between modules +' + c.moduleLinks.added + ' -' + c.moduleLinks.removed + ', to outside the code +' + c.outsideLinks.added + ' -' + c.outsideLinks.removed +
  '; exports +' + c.exports.added + ' -' + c.exports.removed + ' ~' + c.exports.changed + '.')
