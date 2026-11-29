// Builds the adapter document (anatomy.adapter/0.2) for one commit from the scan and the link rules.
import { byCodeUnit } from './evidence.mjs'
import { findEntries, linkEventStreams, linkHookEvents, linkSharedPaths, linkToolCalls, placeSubcommands } from './links.mjs'
import { display, looksLikePath } from './resolve.mjs'

export const SCHEMA = 'anatomy.adapter/0.2'
const SEP = '\x00'
const LANGUAGES = [[/\.(ts|tsx|mts|cts)$/, 'typescript'], [/\.(js|jsx|mjs|cjs)$/, 'javascript']]
export const languageOf = path => LANGUAGES.find(([re]) => re.test(path))?.[1] ?? null

const evidenceKey = x => [x.path, String(x.line).padStart(9, '0'), x.text].join(SEP)
const unseenKey = x => [x.kind, x.path ?? '', String(x.line ?? 0).padStart(9, '0'), x.detail].join(SEP)
const linkKey = e => [e.from, e.to, e.kind, e.via, e.typeOnly ? 't' : ''].join(SEP)

export function adapterDocument({ version, tools, source, config, files, packages, scan, builds, unseen }) {
  const inScope = new Set(files)
  const entries = findEntries(config, source, inScope)
  const subcommandsOf = placeSubcommands(files, scan, unseen)
  const fileEntries = files.map(f => {
    const r = scan.results.get(f)
    const out = { path: f, language: languageOf(f), exports: dedupe(r.exports, x => x.name).sort((a, b) => byCodeUnit(a.name, b.name)) }
    if (entries.has(f)) { out.entry = true; out.entryReason = entries.get(f) }
    if (r.global) out.global = true
    if (r.tools.length) out.tools = dedupe(r.tools, t => t.name)
    const commands = r.commands.concat(subcommandsOf(f))
    if (commands.length) out.commands = dedupe(commands, c => c.usage)
    return out
  })

  /* Statements with the same from, to, kind, via and typeOnly make one link. Each item keeps the evidence of the
     first statement that shows it. */
  const merged = new Map()
  function add(e) {
    const key = linkKey(e)
    if (!merged.has(key)) merged.set(key, { link: { from: e.from, to: e.to, kind: e.kind, via: e.via, items: [], ...(e.typeOnly ? { typeOnly: true } : {}), inferred: true, ...(e.url ? { url: e.url } : {}) }, statements: [] })
    const g = merged.get(key)
    for (const i of e.items) if (!g.link.items.includes(i)) g.link.items.push(i)
    if (!e.inferred) g.link.inferred = false
    g.statements.push({ items: e.items, evidence: e.evidence.filter(Boolean) })
  }
  for (const f of files) {
    const r = scan.results.get(f)
    for (const imp of r.imports) {
      const via = imp.reexport ? 'reexport' : imp.dynamic ? 'dynamic import' : imp.typeOnly ? 'type import' : 'import'
      const base = { kind: 'import', via, typeOnly: imp.typeOnly, inferred: !!imp.inferred, url: imp.inferred ? imp.url : undefined }
      const gen = config.generated[imp.to]
      if (gen) {
        // A generated file stands in for the files it is built from: each name goes to the part that declares it.
        const byPart = new Map()
        for (const item of imp.items) {
          const part = scan.generatedExports.get(`${imp.to}#${item}`)
          const line = (imp.evidence.find(x => x.item === item) ?? imp.evidence[0]).line
          if (!part) { unseen.push(gen.from ? { kind: 'target-not-found', path: f, line, detail: `${item} in ${imp.to}` } : { kind: 'target-out-of-scope', path: f, line, detail: imp.to }); continue }
          if (!byPart.has(part)) byPart.set(part, [])
          byPart.get(part).push(item)
        }
        for (const [part, items] of byPart) add({ from: f, to: part, ...base, via: 'generated', items, evidence: imp.evidence.filter(x => items.includes(x.item)) })
        continue
      }
      if (imp.to === f) continue
      add({ from: f, to: imp.to, ...base, items: imp.items, evidence: imp.evidence })
    }
    for (const c of r.calls) {
      if (c.kind === 'event') add({ from: c.from, to: f, kind: 'event', via: c.via, items: c.items, inferred: true, evidence: c.evidence })
      else add({ from: f, to: c.to, kind: c.kind, via: c.via, items: c.items, typeOnly: c.typeOnly, inferred: !!c.inferred, evidence: c.evidence })
    }
  }
  linkSharedPaths(files, scan, add)
  linkToolCalls(files, scan, add, unseen)
  linkHookEvents(config, source, files, scan, builds, add, unseen)
  linkEventStreams(files, scan, add, unseen)

  for (const f of files) for (const u of scan.results.get(f).pathUses) {
    if (u.via === 'injected fs path' || u.values.some(looksLikePath)) continue
    unseen.push({ kind: 'value-not-fixed', path: f, line: u.evidence[0].line, detail: `path ${u.values.length ? u.values.map(display).join(' or ') : '(no value)'}` })
  }

  const links = [...merged.values()].map(({ link, statements }) => {
    if (!link.inferred) delete link.inferred
    link.items.sort(byCodeUnit)
    link.evidence = evidenceOf(link.items, statements)
    return link
  }).sort((a, b) => byCodeUnit(linkKey(a), linkKey(b)))

  return {
    schema: SCHEMA,
    adapter: { name: 'typescript', version, tools },
    commit: source.commit,
    source: 'git',
    scanned: ['call', 'event', 'import', 'read', 'write'],
    languages: ['javascript', 'typescript'],
    packages: packages.map(path => ({ path })),
    files: fileEntries,
    links,
    unseen: uniqueBy(unseen.map(u => ({ kind: u.kind, ...(u.path ? { path: u.path } : {}), ...(u.line ? { line: u.line } : {}), detail: u.detail })), unseenKey),
  }
}

/* For each item, the lines of the first statement that shows it: the lines tagged with the item, and the statement's
   untagged lines. A link with no items keeps its first statement's lines. */
function evidenceOf(items, statements) {
  const first = list => list.map(s => [...s].sort((a, b) => byCodeUnit(evidenceKey(a), evidenceKey(b)))).filter(s => s.length).sort((a, b) => byCodeUnit(evidenceKey(a[0]), evidenceKey(b[0])))[0] ?? []
  const chosen = items.length
    ? items.flatMap(i => first(statements.filter(s => s.items.includes(i)).map(s => s.evidence.filter(x => x.item === undefined || x.item === i))))
    : first(statements.map(s => s.evidence))
  return uniqueBy(chosen.map(x => ({ path: x.path, line: x.line, text: x.text })), evidenceKey)
}

function uniqueBy(list, key) {
  const byKey = new Map()
  for (const x of list) if (!byKey.has(key(x))) byKey.set(key(x), x)
  return [...byKey].sort((a, b) => byCodeUnit(a[0], b[0])).map(([, x]) => x)
}
function dedupe(list, key) {
  const seen = new Set()
  return list.filter(x => (seen.has(key(x)) ? false : (seen.add(key(x)), true)))
}
