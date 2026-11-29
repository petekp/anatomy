// Evidence lines: where in a file's text a link shows. A line is text up to a \n, counted from 1, as docs/format.md says.

const IDENTIFIER = /^[\w$]+$/
const WORD_CHAR = /[\w$]/

/** Line numbers for offsets into one file's text. */
export function lineIndex(text) {
  const starts = [0]
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) starts.push(i + 1)
  return {
    text,
    lineOf(offset) {
      let lo = 0, hi = starts.length - 1
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= offset) lo = mid; else hi = mid - 1 }
      return lo + 1
    },
    lineText(line) {
      const start = starts[line - 1]
      const end = line < starts.length ? starts[line] - 1 : text.length
      return text.slice(start, end).replace(/\r$/, '')
    },
  }
}

/** The offset of a node's first token: its position with leading spaces and comments skipped. */
export function skipTrivia(text, pos) {
  let i = pos
  while (i < text.length) {
    if (/\s/.test(text[i])) { i++; continue }
    if (text.startsWith('//', i)) { const n = text.indexOf('\n', i); i = n < 0 ? text.length : n; continue }
    if (text.startsWith('/*', i)) { const n = text.indexOf('*/', i + 2); i = n < 0 ? text.length : n + 2; continue }
    break
  }
  return i
}

/* Where the candidate first appears in text[start, end). A name such as an identifier must stand as a whole word. */
function firstIndex(text, start, end, candidate) {
  let i = text.indexOf(candidate, start)
  const whole = IDENTIFIER.test(candidate)
  while (i >= 0 && i + candidate.length <= end) {
    const before = text[i - 1], after = text[i + candidate.length]
    if (!whole || ((before === undefined || !WORD_CHAR.test(before)) && (after === undefined || !WORD_CHAR.test(after)))) return i
    i = text.indexOf(candidate, i + 1)
  }
  return -1
}

/** The first line in text[start, end) that holds one of the candidates, with that candidate as its text. Without one,
    the first line of the span, with the span's text on that line. */
export function evidenceIn(path, index, start, end, candidates) {
  let best = null
  for (const c of candidates) {
    if (typeof c !== 'string' || !c.trim() || /[\r\n]/.test(c)) continue
    const i = firstIndex(index.text, start, end, c)
    if (i >= 0 && (best === null || i < best.i || (i === best.i && c.length > best.c.length))) best = { i, c }
  }
  if (best) return { path, line: index.lineOf(best.i), text: best.c }
  const line = index.lineOf(start)
  const rest = index.lineText(line)
  const from = start - (index.text.lastIndexOf('\n', start - 1) + 1)
  const text = rest.slice(from, from + Math.max(0, end - start)).trim()
  return { path, line, text: text || rest.trim() }
}

/** The first line of a file that holds the needle, or null. */
export function lineWith(path, index, needle, from = 0) {
  const i = index.text.indexOf(needle, from)
  return i < 0 ? null : { path, line: index.lineOf(i), text: needle }
}

/** Code-unit order, as JavaScript's < compares strings. */
export const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
