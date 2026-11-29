// Reads JSON with comments and trailing commas, the dialect of tsconfig.json. A scan that knows where strings start and
// end drops the comments and the commas before a closing bracket, and JSON.parse reads the rest.

export function parseJsonc(text, name = 'the file') {
  let out = ''
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0
  let lastSignificant = -1
  while (i < text.length) {
    const c = text[i]
    if (c === '"') {
      const start = i++
      while (i < text.length && text[i] !== '"') i += text[i] === '\\' ? 2 : 1
      out += text.slice(start, ++i)
      lastSignificant = out.length - 1
      continue
    }
    if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++
      continue
    }
    if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2)
      if (end < 0) throw new Error(`${name} has a comment that never closes.`)
      i = end + 2
      out += ' '
      continue
    }
    if ((c === '}' || c === ']') && lastSignificant >= 0 && out[lastSignificant] === ',') out = out.slice(0, lastSignificant) + ' ' + out.slice(lastSignificant + 1)
    out += c
    if (!/\s/.test(c)) lastSignificant = out.length - 1
    i++
  }
  try {
    return JSON.parse(out)
  } catch (e) {
    throw new Error(`${name} is not valid JSON with comments: ${e.message}`)
  }
}
