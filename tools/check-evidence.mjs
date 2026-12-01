// The checks on each link's evidence: each line holds its text at the commit, and some line's text names the other end.
// docs/links.md#evidence gives the rule.
import { parseJsonc } from '../adapters/typescript/lib/jsonc.mjs'
import { splitLines } from './check-git.mjs'

const SEP = '\x00'
const evidenceKey = x => [x.path, String(x.line).padStart(9, '0'), x.text].join(SEP)
const stemOf = path => path.split('/').pop().replace(/\.[^.]*$/, '').replace(/\.d$/, '')
const CONFIG_FILE = /(^|\/)(tsconfig|jsconfig)[^/]*\.json$/

export function checkEvidence({ links, label, commit, git, systems, report, outcome, listed, firstUnsorted, isSystem }) {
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
    const names = [...e.items, ...(isSystem(e.to) ? [] : [stemOf(e.to), ...moduleNames(e.from, e.to)]), ...(system ? [...system.imports.map(x => x.replace(/\*$/, '')), ...system.programs] : [])].filter(Boolean)
    if (!e.evidence.some(x => names.some(nm => x.text.includes(nm) || nm.includes(x.text.replace(/^['"]|['"]$/g, ''))))) failures.push(name + ': no evidence text names an item, the target file, a name the target is imported by, or the system')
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
}

/* The names JavaScript code can import a file by other than its path: the name in the package.json nearest above it, a
   key of imports in the package.json nearest above the importing file, and a key of compilerOptions.paths in a tsconfig
   or jsconfig in a folder that holds the importing file. A key is cut at its first *. */
function moduleNamesAt(git, commit, tree) {
  const parsed = new Map()
  const read = path => {
    if (!parsed.has(path)) {
      let value = null
      try { value = parseJsonc(git.text(commit, path) ?? '') } catch {}
      parsed.set(path, value)
    }
    return parsed.get(path)
  }
  const foldersAbove = path => { const parts = path.split('/').slice(0, -1); return parts.map((_, i) => parts.slice(0, parts.length - i).join('/')).concat('') }
  const inFolder = (folder, name) => (folder ? folder + '/' + name : name)
  const packageJsons = path => foldersAbove(path).map(f => inFolder(f, 'package.json')).filter(p => tree.has(p))
  const configs = [...tree].filter(p => CONFIG_FILE.test(p))
  return (from, to) => {
    const named = packageJsons(to).map(read).find(p => typeof p?.name === 'string')
    const scope = packageJsons(from)[0]
    const above = new Set(foldersAbove(from))
    const keys = [
      ...(named ? [named.name] : []),
      ...Object.keys((scope && read(scope)?.imports) ?? {}),
      ...configs.filter(c => above.has(c.split('/').slice(0, -1).join('/'))).flatMap(c => Object.keys(read(c)?.compilerOptions?.paths ?? {})),
    ]
    return keys.map(k => k.replace(/\*.*$/, '')).filter(Boolean)
  }
}
