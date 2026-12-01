// Reads the repository through Git for the checker: rev-parse, ls-tree and show only. Its working files are never read.
import { execFileSync } from 'node:child_process'

const FILE_MODES = new Set(['100644', '100755'])

/* A line ends at \n. A \r before the \n belongs to the line ending. An empty file has no lines. */
export function splitLines(text) {
  if (text === '') return []
  const lines = text.split('\n')
  if (text.endsWith('\n')) lines.pop()
  return lines.map(l => (l.endsWith('\r') ? l.slice(0, -1) : l))
}
export function gitReader(repo) {
  const git = (...a) => execFileSync('git', ['-C', repo, ...a], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] })
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const texts = new Map()
  let tree = null
  return {
    commit(rev) { try { return git('rev-parse', '--verify', '--quiet', rev + '^{commit}').toString('utf8').trim() } catch { return null } },
    committedOn(commit) { return git('show', '-s', '--format=%cs', commit).toString('utf8').trim() },
    /* Regular files only: a symlink or a submodule has no text of its own at the commit. */
    files(commit) {
      tree ??= new Set(git('ls-tree', '-r', '-z', commit).toString('utf8').split('\0').filter(Boolean)
        .map(entry => entry.split('\t')).filter(([meta]) => FILE_MODES.has(meta.split(' ')[0])).map(([, path]) => path))
      return tree
    },
    /* The file's text, or null when it is not UTF-8. */
    text(commit, path) {
      if (!texts.has(path)) {
        let text = null
        try { text = decoder.decode(git('show', commit + ':' + path)) } catch {}
        texts.set(path, text)
      }
      return texts.get(path)
    },
  }
}
