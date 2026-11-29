import { readFileSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'
import { createHighlighterCore } from 'shiki/core'
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript'
import typescript from 'shiki/langs/typescript.mjs'
import githubLight from 'shiki/themes/github-light.mjs'

import { scriptPathOf } from './locations.mjs'

const WORD = /"(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?|`(?:[^`\\]|\\.)*`?|[A-Za-z_$][\w$]*|\d[\w.]*/g
const COMMENT = /\/\*[\s\S]*?(\*\/|$)|\/\/[^\n]*/g
/* The signature is a type, so it is highlighted as the right side of a type alias. TypeScript's grammar reads both
   languages' signatures, because the adapter writes JavaScript's as TypeScript types. A file in another language has
   no grammar here, so its signatures get no colors. */
const PREFIX = 'type T = '
const READ_AS_TYPESCRIPT = new Set(['typescript', 'javascript'])

/* t type, s string, n number or literal value, k keyword, p property or method, a parameter, v any other name. */
function letter(scopes) {
  for (let k = scopes.length - 1; k >= 0; k--) { const l = scopeLetter(scopes[k]); if (l !== 'v') return l }
  return 'v'
}
function scopeLetter(scope) {
  if (/^string\./.test(scope)) return 's'
  if (/^constant\.(numeric|language)|^support\.type\.builtin/.test(scope)) return 'n'
  if (/^(entity\.name\.type|support\.type|entity\.other\.inherited-class)/.test(scope)) return 't'
  if (/^variable\.parameter/.test(scope)) return 'a'
  if (/^(variable\.object\.property|variable\.other\.property|entity\.name\.function|meta\.object-literal\.key)/.test(scope)) return 'p'
  if (/^(storage|keyword)/.test(scope)) return 'k'
  return 'v'
}

/* TypeScript prints an object type's members without separators, and the grammar needs one to end a member's type.
   A space before each member becomes a line break, so every character keeps its place. */
const MEMBER = /^(?:readonly\s+)?(?:[A-Za-z_$][\w$]*|'[^']*'|"[^"]*")\??\s*[:(]/
function membersOnLines(s) {
  const out = s.split('')
  for (let i = 0; i < s.length - 1; i++) {
    if (!/\s/.test(s[i]) || /\s/.test(s[i + 1])) continue
    const before = s.slice(0, i).trimEnd()
    if (!before || /[:|&<(,;{=?]$/.test(before)) continue
    if (MEMBER.test(s.slice(i + 1))) out[i] = '\n'
  }
  return out.join('')
}

/* Writes X-highlight.js beside the codebase document X.json: for each export's signature, one letter per word saying what
   kind of token it is. The page splits a signature into words with the same WORD pattern and colors each shown word by
   its letter. */
export async function highlight(documentPath) {
  const out = scriptPathOf(documentPath, '-highlight')
  const hl = await createHighlighterCore({ langs: [typescript], themes: [githubLight], engine: createJavaScriptRegexEngine() })
  const data = JSON.parse(readFileSync(documentPath, 'utf8'))
  const letters = {}
  const skipped = new Map()
  for (const node of data.nodes) for (const x of node.exports || []) {
    if (!x.signature) continue
    if (!READ_AS_TYPESCRIPT.has(node.language)) { skipped.set(node.language, (skipped.get(node.language) ?? 0) + 1); continue }
    letters[(x.from || node.id) + '#' + x.name] = signatureLetters(hl, x.signature)
  }
  const text = '/* Built by anatomy highlight from ' + basename(documentPath) + '. */\nwindow.SIGNATURE_WORDS = ' + JSON.stringify(letters) + ';\n'
  writeFileSync(out, text)
  return { out, signatures: Object.keys(letters).length, bytes: Buffer.byteLength(text), skipped: [...skipped] }
}

function signatureLetters(hl, signature) {
  const words = signature.replace(COMMENT, m => ' '.repeat(m.length))
  const code = PREFIX + membersOnLines(words)
  const scopeAt = new Array(code.length).fill([])
  const lines = hl.codeToTokens(code, { lang: 'typescript', theme: 'github-light', includeExplanation: 'scopeName', tokenizeTimeLimit: 0 }).tokens
  let at = 0
  for (const line of lines) {
    for (const token of line) for (const part of token.explanation || []) {
      const scopes = part.scopes.map(s => s.scopeName)
      for (let k = 0; k < part.content.length; k++) scopeAt[at + k] = scopes
      at += part.content.length
    }
    at += 1
  }
  let letters = ''
  for (const m of words.matchAll(WORD)) letters += letter(scopeAt[PREFIX.length + m.index] || [])
  return letters
}
