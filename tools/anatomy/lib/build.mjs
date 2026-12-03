// Builds the codebase document (anatomy.codebase/0.4) from an adapter document, the config folder and Git.
// docs/codebase-document.md says where each field comes from.
import { layout } from './layout.mjs'
import { notShown } from './not-shown.mjs'
import { byCodeUnit } from './order.mjs'
import { pathPattern } from './path-pattern.mjs'

export const SCHEMA = 'anatomy.codebase/0.4'
export const ADAPTER_SCHEMA = 'anatomy.adapter/0.2'
const TOOL = 'tools/anatomy/anatomy.mjs'
const RESOURCES_MAX = 40
const KIND_ORDER = { package: 0, module: 1, file: 2, store: 3, external: 4 }
const basename = p => p.split('/').pop()
const decoder = new TextDecoder('utf-8', { fatal: true })

/* A line is text up to a \n, and an empty file has none. */
export function lineCount(text) {
  if (!text) return 0
  let n = 0
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) n++
  return text.endsWith('\n') ? n : n + 1
}

export function build({ adapterDoc, config, descriptions, git }) {
  if (adapterDoc.schema !== ADAPTER_SCHEMA) throw new Error(`The adapter wrote schema ${adapterDoc.schema}, and anatomy build reads ${ADAPTER_SCHEMA}.`)
  for (const f of adapterDoc.files) if (!adapterDoc.languages.includes(f.language)) throw new Error(`The adapter wrote ${f.path} in ${f.language}, which its languages list leaves out.`)
  if (adapterDoc.commit !== git.commit) throw new Error(`The adapter read commit ${adapterDoc.commit}, not ${git.commit}.`)
  const desc = descriptions.nodes ?? {}
  const described = id => (desc[id] ? { summary: desc[id], summaryBy: 'agent' } : { summary: '' })
  const files = adapterDoc.files.map(f => f.path)
  const inScope = new Set(files)
  const lay = layout(files, adapterDoc.packages.map(p => p.path))
  const nodes = []
  for (const p of Object.keys(config.packages ?? {})) if (!lay.packages.includes(p)) throw new Error(`config.json's packages name ${p}, but no file in scope belongs to that package. Check that ${p} is the package's folder and that include and exclude keep its files, or remove it from packages.`)

  for (const p of lay.packages) {
    nodes.push({ id: p, kind: 'package', name: basename(p), title: descriptions.titles?.[p] ?? (p === '.' ? 'top level' : basename(p)), role: config.packages?.[p]?.role ?? 'package', path: p, ...described(p) })
  }
  for (const m of lay.modules) {
    const title = descriptions.titles?.[m.id]
    nodes.push({ id: m.id, kind: 'module', parent: m.parent, name: m.name, title: title ?? m.title, ...(title ? { titleBy: 'agent', pathTitle: m.title } : {}), path: m.path, folder: m.folder, grouping: m.grouping, ...described(m.id) })
  }

  /* The config's entries mark files that something loads in a way the code cannot show. Its reason replaces the adapter's. */
  const entries = new Map()
  for (const [path, reason] of Object.entries(config.entries ?? {})) {
    if (!inScope.has(path)) throw new Error(`config.json's entries name ${path}, but the adapter read no file at that path. Check that the path is spelled right, that include and exclude keep the file, and that the adapter reads its kind of file, or remove it from entries.`)
    entries.set(path, reason)
  }
  const blobs = git.blobs(files)
  const history = git.history(files)
  for (const f of adapterDoc.files) {
    const node = { id: f.path, kind: 'file', parent: lay.moduleOf.get(f.path), name: basename(f.path), path: f.path, ...described(f.path) }
    node.lines = lineCount(decoder.decode(blobs.get(f.path)))
    node.language = f.language
    node.exports = f.exports
    node.git = history.get(f.path) ?? { lastChanged: '', commitsIn90Days: 0 }
    const reason = entries.get(f.path) ?? (f.entry ? f.entryReason : undefined)
    if (reason !== undefined) { node.entry = true; node.entryReason = reason }
    if (f.global) node.global = true
    if (f.commands) node.commands = f.commands
    if (f.tools) node.tools = f.tools
    nodes.push(node)
  }

  const links = adapterDoc.links.map(e => ({
    from: e.from, to: e.to, kind: e.kind, via: e.via, items: e.items,
    ...(e.typeOnly ? { typeOnly: true } : {}), ...(e.inferred ? { inferred: true } : {}), ...(e.url ? { url: e.url } : {}), evidence: e.evidence,
  }))
  const systemsUsed = new Set(links.flatMap(e => [e.from, e.to]).filter(id => !inScope.has(id)))
  for (const id of [...systemsUsed].sort(byCodeUnit)) {
    const s = config.systems?.[id]
    if (!s) throw new Error(`The adapter wrote a link to ${id}, which config.json's systems does not describe.`)
    nodes.push({ id, kind: s.kind, name: s.name, title: s.name, location: s.location, ...described(id) })
  }
  for (const n of nodes) if (n.kind === 'store') n.resources = [...new Set(links.filter(e => e.to === n.id).flatMap(e => e.items))].sort(byCodeUnit).slice(0, RESOURCES_MAX)
  const filesStoreId = Object.keys(config.systems ?? {}).find(id => config.systems[id].files)
  const filesStore = nodes.find(n => n.id === filesStoreId)
  const named = namePaths(descriptions, links.filter(e => e.to === filesStoreId))
  if (filesStore) Object.assign(filesStore, named.store)

  const ids = new Set(nodes.map(n => n.id))
  const backing = new Map()
  for (const e of links) { const k = `${e.from}>${e.to}`; backing.set(k, (backing.get(k) ?? true) && !!e.typeOnly) }
  const features = (descriptions.features ?? []).map(c => ({
    id: c.id,
    name: c.name,
    summary: c.summary,
    summaryBy: 'agent',
    steps: c.steps.map(([from, to]) => {
      for (const x of [from, to]) if (!ids.has(x)) throw new Error(`Feature ${c.id} names ${x}, which is not a node.`)
      /* A link in either direction backs a step. typeOnly: every backing link imports only types. */
      const forward = backing.get(`${from}>${to}`), reverse = backing.get(`${to}>${from}`)
      if (forward === undefined && reverse === undefined) return { from, to, unbacked: true }
      const step = { from, to }
      if (forward === undefined) step.reversed = true
      if ((forward ?? true) && (reverse ?? true)) step.typeOnly = true
      return step
    }),
  }))

  const unseenFiles = new Set(adapterDoc.unseen.filter(u => u.kind === 'file-not-read').map(u => u.path))
  const sorted = nodes.sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || byCodeUnit(a.id, b.id))
  const stepList = flag => features.flatMap(c => c.steps.filter(s => s[flag]).map(s => `${c.id}: ${s.from} > ${s.to}`))
  return {
    schema: SCHEMA,
    repo: {
      name: config.name,
      title: config.title,
      ...(config.tagline ? { tagline: config.tagline } : {}),
      ...(config.note ? { note: config.note } : {}),
      intro: descriptions.repo?.intro ?? '',
      summary: descriptions.repo?.summary ?? '',
      ...(descriptions.repo ? { summaryBy: 'agent' } : {}),
      remote: git.remote(),
      ...(config.url ? { url: config.url } : {}),
      commit: git.commit,
      committedOn: git.committedOn,
      files: files.length,
      notShown: withReasons(notShown({
        tree: git.files, sizes: git.sizes, onMap: files, languagesRead: new Set(adapterDoc.languages),
        leftOut: new Set([...(config.generated ?? []), ...unseenFiles]),
      }), descriptions.notShown ?? {}),
    },
    descriptions: { by: descriptions.by ?? '', note: descriptions.note ?? '' },
    nodes: sorted,
    links,
    features,
    extraction: {
      tool: TOOL,
      adapter: adapterDoc.adapter,
      source: adapterDoc.source,
      scanned: adapterDoc.scanned,
      languages: adapterDoc.languages,
      scope: { include: config.include, exclude: config.exclude ?? [], generated: config.generated ?? [] },
      counts: { packages: lay.packages.length, modules: lay.modules.length, files: files.length, links: links.length, byKind: countBy(links, e => e.kind), byVia: countBy(links, e => e.via) },
      undescribed: sorted.filter(n => !n.summary).map(n => n.id),
      unbackedSteps: stepList('unbacked'),
      stepsBackedOnlyByTypeImports: stepList('typeOnly'),
      stepsBackedOnlyInReverse: stepList('reversed'),
      notVisible: config.notVisible ?? [],
      pathsNotNamed: named.notNamed,
      pathNamesUnused: named.unused,
      unseen: adapterDoc.unseen,
    },
  }
}

function countBy(list, fn) {
  const out = {}
  for (const x of list) out[fn(x)] = (out[fn(x)] ?? 0) + 1
  return Object.fromEntries(Object.entries(out).sort((a, b) => byCodeUnit(a[0], b[0])))
}

/* descriptions.json's notShown gives the reason a folder is left out, keyed by the path of its folder or files part. */
function withReasons(parts, reasons) {
  return parts.map(p => (p.path !== undefined && Object.hasOwn(reasons, p.path) ? { ...p, reason: reasons[p.path], reasonBy: 'agent' } : p))
}

function namePaths(descriptions, links) {
  const seen = new Set()
  for (const n of descriptions.pathNames ?? []) {
    if (!n.name || !Array.isArray(n.paths) || seen.has(n.name)) throw new Error(`descriptions.json has a pathNames entry with no name, no paths or a repeated name: ${n.name}.`)
    seen.add(n.name)
  }
  const names = (descriptions.pathNames ?? []).map(n => ({ name: n.name, patterns: n.paths.map(pathPattern), paths: [] }))
  const passedIn = { patterns: (descriptions.pathsPassedIn ?? []).map(pathPattern), paths: [] }
  const notNamed = []
  for (const path of [...new Set(links.flatMap(e => e.items))].sort(byCodeUnit)) {
    const hits = [...names, passedIn].filter(n => n.patterns.some(re => re.test(path)))
    if (hits.length > 1) throw new Error(`descriptions.json gives the path ${path} more than one name: ${hits.map(n => n.name ?? 'pathsPassedIn').join(', ')}.`)
    if (hits.length) hits[0].paths.push(path)
    else notNamed.push(path)
  }
  const store = { pathNames: names.filter(n => n.paths.length).map(n => ({ name: n.name, by: 'agent', paths: n.paths })) }
  if (passedIn.paths.length) store.pathsPassedIn = { by: 'agent', paths: passedIn.paths }
  return { store, notNamed, unused: names.filter(n => !n.paths.length).map(n => n.name) }
}
