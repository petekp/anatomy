// What anatomy reads from Git for one commit: its tree, its date, the blobs of the files on the Map and their history.
// The repository's working files are never read.
import { execFileSync } from 'node:child_process'

import { byCodeUnit } from './order.mjs'

const FILE_MODES = new Set(['100644', '100755'])
const HISTORY_DAYS = 90

export function gitCommit(repo, rev) {
  const git = (args, input) => execFileSync('git', ['-C', repo, ...args], { maxBuffer: 1 << 30, input, stdio: ['pipe', 'pipe', 'pipe'] })
  const text = (...args) => git(args).toString('utf8')
  const commit = text('rev-parse', '--verify', `${rev}^{commit}`).trim()
  const sizes = new Map()
  for (const entry of text('ls-tree', '-r', '-l', '-z', commit).split('\0')) {
    const tab = entry.indexOf('\t')
    if (tab < 0) continue
    const [mode, , , size] = entry.slice(0, tab).trim().split(/\s+/)
    if (FILE_MODES.has(mode)) sizes.set(entry.slice(tab + 1), Number(size))
  }
  const files = [...sizes.keys()].sort(byCodeUnit)
  const committedOn = text('show', '-s', '--format=%cs', commit).trim()

  /* The origin remote's address without credentials, or an empty string. git remote is the one command here that reads
     the repository's own settings and not the commit. */
  function remote() {
    try { return text('remote', 'get-url', 'origin').trim().replace(/^([a-z][a-z0-9+.-]*:\/\/)[^@/]*@/i, '$1') } catch { return '' }
  }

  /* Each file's bytes, read in one git cat-file --batch run. */
  function blobs(paths) {
    const out = new Map()
    if (!paths.length) return out
    const raw = git(['cat-file', '--batch'], paths.map(p => `${commit}:${p}`).join('\n') + '\n')
    let at = 0
    for (const path of paths) {
      const eol = raw.indexOf(10, at)
      const header = raw.subarray(at, eol).toString('utf8')
      const size = Number(header.split(' ')[2])
      if (header.endsWith(' missing') || !Number.isFinite(size)) throw new Error(`git cat-file found no blob for ${path} at ${commit}.`)
      out.set(path, raw.subarray(eol + 1, eol + 1 + size))
      at = eol + 1 + size + 1
    }
    return out
  }

  /* The day each file last changed, and how many commits touched it in the 90 days before the commit's date. */
  function history(paths) {
    const since = new Date(`${committedOn}T00:00:00Z`)
    since.setUTCDate(since.getUTCDate() - HISTORY_DAYS)
    const sinceDay = since.toISOString().slice(0, 10)
    const wanted = new Set(paths)
    const roots = [...new Set(paths.map(p => p.split('/')[0]))].sort(byCodeUnit)
    const out = new Map()
    if (!roots.length) return out
    const log = text('log', '-z', '--no-renames', '--format=%x01%cs', '--name-only', commit, '--', ...roots)
    for (const chunk of log.split('\x01').slice(1)) {
      const end = chunk.indexOf('\0')
      const day = end < 0 ? chunk : chunk.slice(0, end)
      const names = end < 0 ? [] : chunk.slice(end + 1).replace(/^\n/, '').split('\0').filter(Boolean)
      for (const name of names) {
        if (!wanted.has(name)) continue
        const g = out.get(name) ?? { lastChanged: day, commitsIn90Days: 0 }
        if (day >= sinceDay) g.commitsIn90Days++
        out.set(name, g)
      }
    }
    return out
  }

  return { commit, files, sizes, committedOn, remote, blobs, history }
}
