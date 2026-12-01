// The checks on the path names in descriptions.json: each path in links to a files store has one name, and each entry matches a path.
/* A pattern in descriptions.json matches a path as the links show it, with * for any run of characters. */
const globOf = p => new RegExp(`^${p.split('*').map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^]*')}$`)

export function checkPathNames({ doc, options, label, report, outcome, listed }) {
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

  if (options.config) {
    const filesStoreId = Object.keys(options.config.config.systems ?? {}).find(id => options.config.config.systems[id].files)
    const paths = new Set(doc.links.filter(e => e.to === filesStoreId).flatMap(e => e.items))
    const descriptions = options.config.descriptions
    const entries = [
      ...(descriptions.pathNames ?? []).flatMap(n => (n.paths ?? []).map(p => ({ where: 'pathNames "' + n.name + '"', pattern: p }))),
      ...(descriptions.pathsPassedIn ?? []).map(p => ({ where: 'pathsPassedIn', pattern: p })),
    ]
    const stale = entries.filter(({ pattern }) => ![...paths].some(p => globOf(pattern).test(p))).map(({ where, pattern }) => where + ': ' + pattern + ' matches no path in links to the files store')
    report(outcome(stale), label + ': each pathNames and pathsPassedIn entry in descriptions.json matches a path in links to the files store (' + entries.length + ' entries)', listed(stale))
  }
}
