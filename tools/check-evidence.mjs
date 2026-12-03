// The checks on each link's evidence: each line holds its text at the commit, and some line's text names the other end.
// docs/links.md#evidence gives the rule.
import { posix } from 'node:path'

import { parseJsonc } from '../adapters/typescript/lib/jsonc.mjs'
import { counted } from './anatomy/lib/count.mjs'
import { splitLines } from './check-git.mjs'

const SEP = '\x00'
const evidenceKey = x => [x.path, String(x.line).padStart(9, '0'), x.text].join(SEP)
const stemOf = path => path.split('/').pop().replace(/\.[^.]*$/, '').replace(/\.d$/, '')
/* The names a path in an import gives a file: its stem, and for an index file its folder's name, as ./config names config/index.js. */
const fileNames = path => (stemOf(path) === 'index' ? [stemOf(path), path.split('/').at(-2)] : [stemOf(path)])
const CONFIG_FILE = /(^|\/)(tsconfig|jsconfig)[^/]*\.json$/
const CODE_EXTENSION = /\.d\.[cm]?ts$|\.[cm]?[jt]sx?$/
/* Repository paths: "" is the root, and join drops the ./ a target starts with. */
const join = (...parts) => posix.join(...parts).replace(/^\.$|^\.\//, '')
const dirname = path => path.split('/').slice(0, -1).join('/')

export function checkEvidence({ links, label, commit, git, config, report, outcome, listed, firstUnsorted, isSystem }) {
  const systems = config?.systems
  const programVariables = config?.config.adapter?.settings?.programVariables ?? {}
  const tree = git.files(commit)
  const moduleNames = moduleNamesAt(git, commit, tree)
  const withEvidence = links.filter(e => e.evidence)
  const failures = []
  let lines = 0
  for (const e of withEvidence) {
    const name = e.from + ' > ' + e.to
    if (firstUnsorted(e.evidence, evidenceKey) >= 0) failures.push(name + ': evidence is not sorted by path, line and text, or repeats a line')
    if (e.kind !== 'event' && !e.evidence.some(x => x.path === e.from || x.path === e.to)) failures.push(name + ': no evidence line is in either end')
    const system = systems?.get(isSystem(e.to) ? e.to : e.from)
    const names = [...e.items, ...(isSystem(e.to) ? [] : [...fileNames(e.to), ...moduleNames.ofFile(e.from, e.to)]), ...(system ? [...system.imports.map(x => x.replace(/\*$/, '')), ...system.programs, ...moduleNames.ofLibrary(e.from, system.imports)] : [])].filter(Boolean)
    const variables = system ? variablesFor(e.from, system, programVariables) : []
    if (!e.evidence.some(x => variables.includes(x.text) || names.some(nm => x.text.includes(nm) || nm.includes(x.text.replace(/^['"]|['"]$/g, ''))))) failures.push(name + ': no evidence text names an item, the target file, a name the target is imported by, or the system')
    for (const x of e.evidence) {
      lines++
      const where = name + ' at ' + x.path + ':' + x.line
      if (!tree.has(x.path)) { failures.push(where + ': not a regular file in the commit'); continue }
      const text = git.text(commit, x.path)
      if (text === null) { failures.push(where + ': the file is not UTF-8'); continue }
      const all = splitLines(text)
      if (x.line > all.length) { failures.push(where + ': the file has ' + counted(all.length, 'line')); continue }
      if (!all[x.line - 1].includes(x.text)) failures.push(where + ': the line does not contain ' + JSON.stringify(x.text))
    }
  }
  if (withEvidence.length) report(outcome(failures), label + ': each evidence line holds its text at the commit and names the link (' + counted(lines, 'line') + ' for ' + counted(withEvidence.length, 'link') + ')', listed(failures))
}

/* The names JavaScript code can import a file by other than its path: the name in the nearest package.json above it that
   has one, a key of imports in the package.json nearest above the importing file, and a key of compilerOptions.paths in
   a tsconfig or jsconfig in a folder that holds the importing file, or in a config one of those extends. For a library,
   a key of imports. A key counts only when one of its targets leads to the file or names the library, and only up to
   its first *. */
function moduleNamesAt(git, commit, tree) {
  const parsed = new Map()
  const read = path => {
    if (!parsed.has(path)) {
      let value = null
      try { value = tree.has(path) ? parseJsonc(git.text(commit, path) ?? '') : null } catch {}
      parsed.set(path, value)
    }
    return parsed.get(path)
  }
  const foldersAbove = path => { const parts = path.split('/').slice(0, -1); return parts.map((_, i) => parts.slice(0, parts.length - i).join('/')).concat('') }
  const packageJsons = path => foldersAbove(path).map(f => join(f, 'package.json')).filter(p => tree.has(p))
  const configs = [...tree].filter(p => CONFIG_FILE.test(p))
  /* Each paths map a config and the configs it extends hold, with the folder its targets start from. */
  function pathMaps(config, seen = new Set()) {
    const c = read(config)
    if (seen.has(config) || !c) return []
    seen.add(config)
    const folder = dirname(config)
    const options = c.compilerOptions ?? {}
    const own = typeof options.paths === 'object' && options.paths ? [{ base: join(folder, typeof options.baseUrl === 'string' ? options.baseUrl : ''), map: options.paths }] : []
    const extended = [c.extends].flat().filter(e => typeof e === 'string' && e.startsWith('.')).map(e => join(folder, e.endsWith('.json') ? e : e + '.json'))
    return own.concat(extended.flatMap(e => pathMaps(e, seen)))
  }
  const keysTo = (map, leads) => Object.entries(map).filter(([, targets]) => stringsIn(targets).some(leads)).map(([k]) => k)
  const importsOf = from => { const scope = packageJsons(from)[0]; const imports = scope ? read(scope)?.imports : null; return imports && typeof imports === 'object' ? { base: dirname(scope), map: imports } : null }
  const asNames = keys => keys.map(k => k.replace(/\*.*$/, '')).filter(Boolean)
  return {
    ofFile(from, to) {
      const named = packageJsons(to).map(read).find(p => typeof p?.name === 'string')
      const inPackage = t => !!named && (t === named.name || t.startsWith(named.name + '/'))
      const imports = importsOf(from)
      const above = new Set(foldersAbove(from))
      const maps = [...(imports ? [imports] : []), ...configs.filter(c => above.has(dirname(c))).flatMap(c => pathMaps(c))]
      return asNames([...(named ? [named.name] : []), ...maps.flatMap(({ base, map }) => keysTo(map, t => inPackage(t) || leadsTo(join(base, t), to)))])
    },
    ofLibrary(from, libraries) {
      const imports = importsOf(from)
      const names = t => libraries.some(l => (l.endsWith('*') ? t.startsWith(l.slice(0, -1)) : t === l || t.startsWith(l + '/')))
      return imports ? asNames(keysTo(imports.map, names)) : []
    },
  }
}

/* The variables in a file that programVariables gives a program the system lists: the evidence for such a link is the variable, because no line names the program. */
const variablesFor = (from, system, programVariables) => Object.entries(programVariables).filter(([key, program]) => key.startsWith(from + '#') && system.programs.includes(program.split('/').pop())).map(([key]) => key.slice(from.length + 1))

/* The strings in a target value, which may be a string, a list or a map of conditions. */
const stringsIn = v => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(stringsIn) : v && typeof v === 'object' ? Object.values(v).flatMap(stringsIn) : [])

/* A target leads to a file when it names the file with or without its extension, or a folder that holds it, or, with a
   *, a path that starts as the file's does. */
function leadsTo(target, to) {
  const star = target.indexOf('*')
  if (star >= 0) return to.startsWith(target.slice(0, star))
  return to.replace(CODE_EXTENSION, '') === target.replace(CODE_EXTENSION, '') || to.startsWith(target + '/')
}
