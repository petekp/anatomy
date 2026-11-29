// Links the code shows without an import: shared paths, tool calls, hook events, event streams and subcommands, and
// the files a build script names. Each rule is described in README.md. A link a rule finds is inferred, and its
// evidence holds one line for each side of the rule.
import { byCodeUnit, lineIndex, lineWith } from './evidence.mjs'
import { display, holesIn, isConstant, looksLikePath, rootName, segments } from './resolve.mjs'

function parseManifest(path, text) {
  try { return JSON.parse(text) } catch (e) { throw new Error(`${path} is not valid JSON: ${e.message}`) }
}
const topOf = p => p.split('/')[0]

/* A file that reads a path another file writes depends on what that file writes there. Two paths meet when their roots
   name the same value, as appHome, they share at least two fixed folder or file names at the same depths, and every
   other part can be the same. A folder read, as by a list or a watch, meets the files written inside it. Only writes
   that put data at a path count: making or removing a folder is not data another file reads. One shared name, as
   <dir>/sessions, is too common to show that two roots are the same folder. */
const SHARED_NAMES_MIN = 2
// A name with a random part is known only to the code that made it, so a read of it reads that code's own file.
const FRESH_NAME = /random/i
export function linkSharedPaths(files, scan, add) {
  const uses = keep => files.flatMap(f => scan.results.get(f).pathUses.filter(keep).flatMap(u => u.values.filter(looksLikePath).map(v => ({ file: f, value: v, evidence: u.evidence }))))
  const writes = uses(u => u.op === 'write' && u.content)
  const reads = uses(u => u.op === 'read')
  for (const w of writes) {
    for (const r of reads) {
      if (r.file === w.file || !pathsMeet(r.value, w.value)) continue
      add({ from: r.file, to: w.file, kind: 'read', via: 'shared path', items: [display(w.value)], inferred: true, evidence: [...r.evidence, ...w.evidence] })
    }
  }
}
function pathsMeet(read, written) {
  const x = segments(read)
  const y = segments(written)
  if (x.length > y.length) return false
  const root = rootName(x[0])
  if (root === null || root !== rootName(y[0])) return false
  let sharedNames = 0
  for (let i = 1; i < Math.min(x.length, y.length); i++) {
    if (holesIn(x[i]).some(h => FRESH_NAME.test(h))) return false
    if (!segmentsMeet(x[i], y[i])) return false
    if (x[i] !== '' && x[i] === y[i] && isConstant(x[i])) sharedNames++
  }
  return sharedNames >= SHARED_NAMES_MIN
}
/* Whether one value can fill both segments, each <name> standing for any text. */
function segmentsMeet(s, t) {
  if (isConstant(s) && isConstant(t)) return s === t
  if (isConstant(s)) return patternOf(t).test(s)
  if (isConstant(t)) return patternOf(s).test(t)
  const [sHead, sTail] = ends(s)
  const [tHead, tTail] = ends(t)
  return (sHead.startsWith(tHead) || tHead.startsWith(sHead)) && (sTail.endsWith(tTail) || tTail.endsWith(sTail))
}
const HOLE_TEXT = /\x01[^\x02]*\x02/g
const patternOf = seg => new RegExp('^' + seg.split(HOLE_TEXT).map(p => p.replace(/[.*+?^{}$()|[\]\\]/g, '\\$&')).join('.*') + '$', 's')
const ends = seg => { const parts = seg.split(HOLE_TEXT); return [parts[0], parts[parts.length - 1]] }

/* A tool call goes to the file that handles it: a file of the same package with a switch over at least two of the
   package's tool names, one of them this tool. */
export function linkToolCalls(files, scan, add, unseen) {
  const toolsOf = new Map()
  for (const f of files) for (const t of scan.results.get(f).tools) {
    if (!toolsOf.has(topOf(f))) toolsOf.set(topOf(f), new Set())
    toolsOf.get(topOf(f)).add(t.name)
  }
  for (const f of files) {
    for (const call of scan.results.get(f).toolCalls) {
      const registered = toolsOf.get(topOf(f)) ?? new Set()
      const handlers = files.filter(h => topOf(h) === topOf(f) && h !== f && scan.results.get(h).cases.includes(call.tool) && scan.results.get(h).cases.filter(c => registered.has(c)).length >= 2)
      if (!registered.has(call.tool) || !handlers.length) {
        unseen.push({ kind: 'link-not-confirmed', path: f, line: call.evidence.line, detail: `tool call ${call.tool}: no file in its package registers the tool and switches over it` })
        continue
      }
      for (const h of handlers) add({ from: f, to: h, kind: 'call', via: 'mcp tool', items: [call.tool], inferred: true, evidence: [call.evidence, scan.results.get(h).caseEvidence.get(call.tool)] })
    }
  }
}

/* Hook events a host's manifest names. Each goes to the files that test the event's name: the bundle's entry file and
   the files it imports. An event no file tests goes to the entry file. */
export function linkHookEvents(config, source, files, scan, builds, add, unseen) {
  const inScope = new Set(files)
  const notLinked = (path, text, detail) => {
    const at = path && source.files.includes(path) ? lineWith(path, lineIndex(source.read(path) ?? ''), text) : null
    unseen.push({ kind: 'link-not-confirmed', ...(at ? { path, line: at.line } : source.files.includes(path) ? { path } : {}), detail })
  }
  for (const h of config.hookManifests) {
    if (!source.files.includes(h.manifest)) { notLinked(null, '', `${h.manifest}: not in the commit`); continue }
    const hooksPath = parseManifest(h.manifest, source.read(h.manifest)).hooks
    const hooksFile = typeof hooksPath === 'string' ? joinPath(h.root, hooksPath) : null
    if (!hooksFile || !source.files.includes(hooksFile)) { notLinked(h.manifest, '"hooks"', `${h.manifest}: names no hooks file in the commit`); continue }
    const hooksText = source.read(hooksFile)
    const hooksIndex = lineIndex(hooksText)
    const events = parseManifest(hooksFile, hooksText).hooks ?? {}
    for (const event of Object.keys(events).sort(byCodeUnit)) {
      const eventLine = lineWith(hooksFile, hooksIndex, `"${event}"`)
      const named = eventLine ? { ...eventLine, text: event } : null
      const commands = events[event].flatMap(group => (group.hooks ?? []).map(x => x.command ?? ''))
      const entryFiles = new Map()
      for (const command of commands) {
        for (const m of command.replaceAll(h.rootVariable, h.root).matchAll(/[\w.\/-]+\.m?js\b/g)) {
          const src = builds.byOutput.get(m[0]) ?? (inScope.has(m[0]) ? m[0] : null)
          const bundle = m[0].startsWith(h.root + '/') ? m[0].slice(h.root.length + 1) : m[0]
          const runs = lineWith(hooksFile, hooksIndex, bundle, hooksText.indexOf(`"${event}"`))
          if (src) { if (!entryFiles.has(src)) entryFiles.set(src, [runs, builds.lineOf.get(m[0])].filter(Boolean)) }
          else notLinked(hooksFile, `"${event}"`, `${event} runs ${m[0]}, which no build in scope writes`)
        }
      }
      for (const [entry, entryEvidence] of [...entryFiles].sort((a, b) => byCodeUnit(a[0], b[0]))) {
        const near = [entry, ...scan.results.get(entry).imports.filter(i => !i.typeOnly).map(i => i.to)].filter(x => inScope.has(x))
        const tests = new Map()
        for (const x of new Set(near)) {
          const test = scan.results.get(x).fieldTests.find(t => t.field === h.eventField && t.value === event)
          if (test) tests.set(x, test.evidence)
        }
        for (const target of new Set([entry, ...tests.keys()])) {
          const evidence = [named, ...(tests.has(target) ? [tests.get(target)] : []), ...(target === entry ? entryEvidence : [])].filter(Boolean)
          add({ from: h.system, to: target, kind: 'event', via: 'hook config', items: [event], inferred: true, evidence })
        }
      }
    }
  }
}
function joinPath(root, rel) {
  const out = root.split('/')
  for (const seg of rel.split('/')) {
    if (seg === '.' || seg === '') continue
    if (seg === '..') out.pop()
    else out.push(seg)
  }
  return out.join('/')
}

/* A program whose output is a stream of events, as hc events, sends the events whose types the file tests. */
export function linkEventStreams(files, scan, add, unseen) {
  for (const f of files) {
    const r = scan.results.get(f)
    for (const s of r.streams) {
      const tests = new Map()
      for (const t of r.fieldTests) if (t.field === s.field && !tests.has(t.value)) tests.set(t.value, t.evidence)
      const items = [...tests.keys()].sort(byCodeUnit)
      if (!items.length) { unseen.push({ kind: 'link-not-confirmed', path: f, line: s.evidence[0].line, detail: `${s.label}: the file tests no value of its events' ${s.field}` }); continue }
      add({ from: s.system, to: f, kind: 'event', via: 'event stream', items, inferred: true, evidence: [...s.evidence, ...items.map(i => tests.get(i))] })
    }
  }
}

/* Values a command's arguments are compared with, as args === 'demo', belong to the one command their package registers. */
export function placeSubcommands(files, scan, unseen) {
  const byPackage = new Map()
  for (const f of files) for (const c of scan.results.get(f).commands) {
    if (!byPackage.has(topOf(f))) byPackage.set(topOf(f), [])
    byPackage.get(topOf(f)).push({ file: f, usage: c.usage })
  }
  const placed = new Map()
  for (const f of files) {
    const tests = scan.results.get(f).argTests
    const values = [...new Set(tests.map(t => t.value))].sort(byCodeUnit)
    if (!values.length) continue
    const seen = new Set()
    const registered = (byPackage.get(topOf(f)) ?? []).filter(c => (seen.has(c.usage) ? false : (seen.add(c.usage), true)))
    if (registered.length !== 1) {
      const first = tests.map(t => t.evidence).sort((a, b) => a.line - b.line)[0]
      unseen.push({ kind: 'link-not-confirmed', path: f, line: first.line, detail: `subcommands ${values.join(', ')}: the package registers ${registered.length} commands` })
      continue
    }
    const { file, usage } = registered[0]
    if (!placed.has(file)) placed.set(file, [])
    for (const v of values) placed.get(file).push({ usage: usage + ' ' + v, summary: '', subcommandOf: usage, handledIn: f })
  }
  return f => placed.get(f) ?? []
}

/* Files a build script or a host's manifest names: the code a host loads first. */
export function findEntries(config, source, inScope) {
  const out = new Map()
  for (const src of config.entrySources) {
    if (!source.files.includes(src)) continue
    const dir = src.split('/').slice(0, -1)
    const text = source.read(src) ?? ''
    const named = [...text.matchAll(/['"]((?:\.{1,2}\/)?[\w./-]+\.tsx?)['"]/g)].map(m => m[1])
    for (const m of text.matchAll(/join\(\s*\w+\s*((?:,\s*'[\w.-]+'\s*)+)\)/g)) {
      const segs = [...m[1].matchAll(/'([\w.-]+)'/g)].map(x => x[1])
      if (/\.tsx?$/.test(segs[segs.length - 1])) named.push(segs.join('/'))
    }
    for (const name of named) {
      const parts = [...dir]
      for (const seg of name.split('/')) {
        if (seg === '.' || seg === '') continue
        if (seg === '..') parts.pop()
        else parts.push(seg)
      }
      const path = parts.join('/')
      if (inScope.has(path) && !out.has(path)) out.set(path, `Named in ${src}.`)
    }
  }
  return out
}
