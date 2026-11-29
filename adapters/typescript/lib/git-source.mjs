// Reads one commit of a Git repository through git rev-parse, git ls-tree and git show, never its working files.
import { execFileSync } from 'node:child_process'

const FILE_MODES = new Set(['100644', '100755'])

export function gitSource(repo, rev) {
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] })
  const commit = git('rev-parse', '--verify', `${rev}^{commit}`).toString('utf8').trim()
  const files = []
  for (const entry of git('ls-tree', '-r', '-z', commit).toString('utf8').split('\0')) {
    const tab = entry.indexOf('\t')
    if (tab < 0) continue
    if (FILE_MODES.has(entry.slice(0, tab).split(' ')[0])) files.push(entry.slice(tab + 1))
  }
  files.sort()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const blobs = new Map()
  /* The file's text, or null when it is not UTF-8. */
  function read(path) {
    if (!blobs.has(path)) {
      let text = null
      try { text = decoder.decode(git('show', `${commit}:${path}`)) } catch {}
      blobs.set(path, text)
    }
    return blobs.get(path)
  }
  return { commit, files, read }
}
