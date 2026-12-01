// Compares the data with what the adapter writes now. An adapter document must match the fresh output byte for byte. A
// codebase document must match, byte for byte, what anatomy build makes of the fresh output.
import { buildDocument, documentText } from './anatomy/lib/build-commit.mjs'
import { ADAPTER_SCHEMA, SCHEMA } from './anatomy/lib/build.mjs'
import { counted } from './anatomy/lib/count.mjs'

const SHOWN_CHARS = 80

export function firstDifference(a, b) {
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  const line = a.subarray(0, i).toString('utf8').split('\n').length
  return 'the first difference is at byte ' + i + ', on line ' + line
}

export function compareWithData({ fresh, dataBytes, data, repo, configFolder, report }) {
  const doc = JSON.parse(fresh.toString('utf8'))
  if (doc.schema === data.schema) {
    const same = Buffer.compare(fresh, dataBytes) === 0
    report(same ? 'pass' : 'fail', 'a fresh run gives the same bytes as the data', same ? [] : [firstDifference(dataBytes, fresh)])
    return
  }
  if (doc.schema !== ADAPTER_SCHEMA || data.schema !== SCHEMA) { report('fail', 'a fresh run can be compared with the data', ['the run wrote ' + doc.schema + ' and the data is ' + data.schema]); return }
  if (!repo || !configFolder) { report('fail', 'a fresh build can be compared with the data', ['pass --repo and --config, which anatomy build reads']); return }
  let built
  try {
    built = buildDocument({ repo, configFolder, adapterDoc: doc })
  } catch (err) {
    report('fail', 'anatomy build runs on the fresh output', [err.message])
    return
  }
  /* repo.remote is read from the clone's origin setting, not from the commit, so two clones of one commit can differ. */
  if (built.repo.remote !== data.repo.remote) {
    report('warn', 'repo.remote is left out of the comparison', ['the data has ' + JSON.stringify(data.repo.remote) + ', this clone has ' + JSON.stringify(built.repo.remote)])
    built.repo.remote = data.repo.remote
  }
  const bytes = Buffer.from(documentText(built))
  const same = Buffer.compare(bytes, dataBytes) === 0
  report(same ? 'pass' : 'fail', "anatomy build on the fresh output gives the data's bytes (" + counted(bytes.length, 'byte') + ')', same ? [] : [firstFieldDifference(data, built) ?? firstDifference(dataBytes, bytes)])
}

/* The first field, in the document's order, where the data and the build differ. */
function firstFieldDifference(data, built, at = '') {
  const isObject = v => typeof v === 'object' && v !== null
  if (!isObject(data) || !isObject(built) || Array.isArray(data) !== Array.isArray(built)) {
    if (JSON.stringify(data) === JSON.stringify(built)) return null
    const where = typeof data === 'string' && typeof built === 'string' ? ' (from character ' + (firstUnequal(data, built) + 1) + ')' : ''
    return (at || 'the document') + where + ': the data has ' + shown(data, built) + ', the build has ' + shown(built, data)
  }
  if (Array.isArray(data)) {
    for (let i = 0; i < Math.min(data.length, built.length); i++) {
      const d = firstFieldDifference(data[i], built[i], at + '[' + i + ']' + nameOf(data[i]))
      if (d) return d
    }
    return data.length === built.length ? null : at + ': the data has ' + counted(data.length, 'entry', 'entries') + ', the build has ' + built.length
  }
  const dataKeys = Object.keys(data), builtKeys = Object.keys(built)
  for (let i = 0; i < Math.max(dataKeys.length, builtKeys.length); i++) {
    const k = dataKeys[i]
    if (k !== builtKeys[i]) return (at || 'the document') + ': field ' + (i + 1) + ' is ' + (k ?? 'missing') + ' in the data and ' + (builtKeys[i] ?? 'missing') + ' in the build'
    const d = firstFieldDifference(data[k], built[k], at ? at + '.' + k : k)
    if (d) return d
  }
  return null
}

/* An entry's id, path or ends, so a difference names the node, link or line it is in. */
function nameOf(x) {
  if (typeof x !== 'object' || x === null) return ''
  if (typeof x.id === 'string') return ' (' + x.id + ')'
  if (typeof x.from === 'string') return ' (' + x.from + ' > ' + x.to + ')'
  return typeof x.path === 'string' ? ' (' + x.path + ')' : ''
}

function firstUnequal(a, b) {
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  return i
}

/* A value as JSON, cut to SHOWN_CHARS around where a string first differs from the other side. */
function shown(value, other) {
  const text = JSON.stringify(value) ?? 'nothing'
  if (text.length <= SHOWN_CHARS) return text
  const i = typeof value === 'string' && typeof other === 'string' ? firstUnequal(value, other) : 0
  const start = Math.max(0, i - SHOWN_CHARS / 2)
  return (start ? '…' : '') + text.slice(start, start + SHOWN_CHARS) + '…'
}
