// What the Map leaves out: code in languages no adapter read, and code in a language it reads that is outside the scope.
// Sizes are Git blob sizes in bytes. docs/codebase-document.md#what-the-map-leaves-out describes each part.
import { byCodeUnit } from './order.mjs'

/* Code by file extension, keyed by the lowercase name an adapter writes in a file's language. Markup, styles, data and
   docs are not counted. */
const LANGUAGES = {
  typescript: ['TypeScript', '.ts', '.tsx', '.mts', '.cts'], javascript: ['JavaScript', '.js', '.jsx', '.mjs', '.cjs'],
  go: ['Go', '.go'], swift: ['Swift', '.swift'], python: ['Python', '.py'], rust: ['Rust', '.rs'], java: ['Java', '.java'],
  kotlin: ['Kotlin', '.kt', '.kts'], scala: ['Scala', '.scala'], ruby: ['Ruby', '.rb'], php: ['PHP', '.php'], csharp: ['C#', '.cs'],
  c: ['C', '.c', '.h'], cpp: ['C++', '.cc', '.cpp', '.cxx', '.hpp', '.hh'], objc: ['Objective-C', '.m', '.mm'], metal: ['Metal', '.metal'],
  dart: ['Dart', '.dart'], elixir: ['Elixir', '.ex', '.exs'], erlang: ['Erlang', '.erl'], haskell: ['Haskell', '.hs'],
  clojure: ['Clojure', '.clj', '.cljs'], lua: ['Lua', '.lua'], perl: ['Perl', '.pl', '.pm'], r: ['R', '.r', '.R'], zig: ['Zig', '.zig'],
  sql: ['SQL', '.sql'], shell: ['Shell', '.sh', '.bash', '.zsh'], vue: ['Vue', '.vue'], svelte: ['Svelte', '.svelte'], astro: ['Astro', '.astro'],
}
const LANGUAGE_OF = new Map(Object.entries(LANGUAGES).flatMap(([id, [name, ...exts]]) => exts.map(e => [e, { id, name }])))
const TEST_PATTERNS = ['/test/', '/tests/', '/test-d/', '/__tests__/', '/__mocks__/', '/e2e/', '/fixtures/', '/__fixtures__/', '.test.', '.test-d.', '.spec.']
const extOf = f => { const m = f.match(/(\.[^./]+)$/); return m ? m[1] : '' }
const isTest = f => TEST_PATTERNS.some(p => `/${f}`.includes(p))

/* Each part is a language, a folder with nothing on the Map, the tests outside the scope, or the files a folder on the Map
   holds outside the scope. Languages come first, then the rest, each by size. */
export function notShown({ tree, sizes, onMap, languagesRead, leftOut }) {
  const busy = new Set([''])
  for (const f of onMap) { const parts = f.split('/'); for (let i = 1; i < parts.length; i++) busy.add(parts.slice(0, i).join('/')) }
  const shown = new Set(onMap)
  const groups = new Map()
  const add = (key, part, f) => {
    if (!groups.has(key)) groups.set(key, { ...part, files: 0, bytes: 0 })
    const g = groups.get(key)
    g.files++
    g.bytes += sizes.get(f) ?? 0
  }
  for (const f of tree) {
    if (shown.has(f) || leftOut.has(f) || f.split('/').includes('node_modules')) continue
    const language = LANGUAGE_OF.get(extOf(f))
    if (!language) continue
    if (!languagesRead.has(language.id)) { add(`language:${language.name}`, { kind: 'language', name: language.name }, f); continue }
    if (isTest(f)) { add('tests', { kind: 'tests' }, f); continue }
    const parts = f.split('/').slice(0, -1)
    let folder = null
    for (let i = 1; i <= parts.length; i++) { const d = parts.slice(0, i).join('/'); if (!busy.has(d)) { folder = d; break } }
    if (folder !== null) add(`folder:${folder}`, { kind: 'folder', path: folder }, f)
    else add(`files:${parts.join('/')}`, { kind: 'files', path: parts.join('/') || '.' }, f)
  }
  const bySize = (a, b) => b.bytes - a.bytes || byCodeUnit(a.name ?? a.path ?? '', b.name ?? b.path ?? '') || byCodeUnit(a.kind, b.kind)
  const all = [...groups.values()]
  return [...all.filter(g => g.kind === 'language').sort(bySize), ...all.filter(g => g.kind !== 'language').sort(bySize)]
}
