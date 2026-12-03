// Works out the text an expression builds, as far as the constants in the code decide it.
// A value is a list of alternatives, one per way the code can build it. In an alternative, a part the code does not
// fix is a hole, written HOLE_START name HOLE_END. A hole whose name starts with "@" stands for a folder of the
// repository as installed, such as the folder a bundle runs from.

import { nodeBuiltins } from './node-builtins.mjs'

const HOLE_START = '\x01'
const HOLE_END = '\x02'
const SLASH = '\x03'
const MAX_ALTERNATIVES = 4
const MAX_DEPTH = 16
const MAX_LENGTH = 4000
const MAX_RETURNS = 6
const STEP_BUDGET = 4000
const HOLE_NAME_MAX = 40
const ALIAS = 2097152

const cutName = s => (s.length > HOLE_NAME_MAX ? `${s.slice(0, HOLE_NAME_MAX - 1)}…` : s)
export const hole = name => HOLE_START + cutName(name).replaceAll('/', SLASH) + HOLE_END
export const repoHole = path => HOLE_START + '@' + path.replaceAll('/', SLASH) + HOLE_END
const INSTALLED = 'installed '
const HOLE = /\x01(@?)([^\x02]*)\x02/g

/** How a person reads an alternative: each hole as <name>, the home folder as ~. */
export function display(alt) {
  return alt.replace(HOLE, (_, repo, name) => (name === '~' ? '~' : '<' + (repo ? INSTALLED : '') + name.replaceAll(SLASH, '/') + '>'))
}
export const holesIn = alt => [...alt.matchAll(HOLE)].map(m => m[2].replaceAll(SLASH, '/'))
export const isConstant = alt => !alt.includes(HOLE_START)

/* Text on the call's lines that the path's label shows: a fixed name in it, or the name of a part the code does not fix.
   Each has a word character, and a word split out of a part has two or more, so a lone "." or the m of m[1] is not one. */
export function pathCandidates(values, label) {
  const tokens = new Set()
  for (const v of values) for (const piece of display(v).split(/[<>/]+/)) {
    if (!/[\p{L}\p{N}_$]/u.test(piece)) continue
    tokens.add(piece)
    for (const w of piece.split(/[^\w$.-]+/)) if (w.length > 1) tokens.add(w)
  }
  return [...tokens].filter(t => label.includes(t)).concat([label])
}

/** The repository path an alternative names when its only hole is an installed folder, as for a bundle's own folder. */
export function repoPathOf(alt) {
  const bare = alt.replace(/^file:\/\//, '').replace(/\?[^/]*$/, '')
  const m = bare.match(/^\x01@([^\x02]*)\x02(.*)$/s)
  if (!m || !isConstant(m[2])) return null
  return normalize(m[1].replaceAll(SLASH, '/') + m[2])
}

/** A path the code builds with at least one fixed folder or file name, as opposed to a bare variable. */
export function looksLikePath(alt) {
  const segs = segments(alt)
  return segs.length > 1 && segs.some(s => s !== '' && isConstant(s))
}

/** Whether any part of a path is fixed text. A path with none, such as a bare variable, names no file the Map can show. */
export const hasFixedPart = alt => segments(alt).some(s => s !== '' && isConstant(s))

/** The path split into segments, each hole kept whole. */
export function segments(alt) {
  return alt.replace(/^file:\/\//, '').split('/')
}

/** A root segment's name as roots are compared: a literal as written, a hole by the last name in it, as appHome for
    app.appHome() or target.appHome. A trim of the text, as state.replace(), names the same folder as state. */
export function rootName(seg) {
  if (isConstant(seg)) return seg
  const names = holesIn(seg)
  if (names.length !== 1 || seg !== hole(names[0])) return null
  const untrimmed = names[0].replace(/(\.(replace|trim|trimEnd|trimStart)\(\))+$/, '')
  return untrimmed.replace(/\(\)$/, '').split('.').pop().replace(/^\$/, '')
}

function normalize(path, installedFolders = []) {
  const out = []
  for (const seg of path.split('/')) {
    if (seg === '.' || (seg === '' && out.length > 0)) continue
    if (seg === '..' && out.length > 0) {
      const last = out[out.length - 1]
      const parent = repoParent(last, installedFolders)
      if (parent !== null) out[out.length - 1] = parent
      else if (last !== '..' && last !== '' && !isUnknownPart(last)) out.pop()
      else out.push(seg)
      continue
    }
    out.push(seg)
  }
  return out.join('/')
}
/* The folder above an installed folder: another installed folder while it stays inside a folder an install copies whole. */
function repoParent(seg, installedFolders) {
  const m = seg.match(/^\x01@([^\x02]*)\x02$/)
  if (!m) return null
  const path = m[1].replaceAll(SLASH, '/')
  const parent = path.split('/').slice(0, -1).join('/')
  const inside = installedFolders.some(root => parent === root || parent.startsWith(root + '/'))
  return inside ? repoHole(parent) : hole('dirname(' + INSTALLED + path + ')')
}

/* A segment that is one unknown part, which can stand for several folders, so a ".." after it stays in the path. */
const isUnknownPart = seg => /^\x01[^\x02]*\x02$/.test(seg)

/* Every way the parts join. When that gives more than MAX_ALTERNATIVES, the part with the most values becomes one
   placeholder named by its text until the rest fit, so a list of values is never cut short. */
function cross(parts, joinWith = '') {
  const lists = parts.map(p => p.values)
  if (lists.some(l => l.length === 0)) return []
  const count = () => lists.reduce((n, l) => n * l.length, 1)
  while (count() > MAX_ALTERNATIVES) {
    const widest = lists.reduce((best, l, i) => (l.length > lists[best].length ? i : best), 0)
    lists[widest] = [hole(parts[widest].name)]
  }
  let out = ['']
  lists.forEach((list, i) => { out = out.flatMap(a => list.map(b => (i === 0 ? b : a + joinWith + b))) })
  return out.map(s => (s.length > MAX_LENGTH ? s.slice(0, MAX_LENGTH - 1) + '…' : s))
}
/* The values any of the lists can take, or one placeholder named `name` when there are more than MAX_ALTERNATIVES. */
function union(lists, name) {
  const all = [...new Set(lists.flat())]
  return all.length > MAX_ALTERNATIVES ? [hole(name)] : all
}

const URL_SCHEME = /^[a-z][\w+.-]*:/i

/**
 * A resolver over one compiled program. entryOutputs maps a source file to the bundle a build writes from it, so
 * import.meta.url in that file names the bundle's folder as installed.
 */
export function makeResolver({ K, checker, project, virtualRoot, inScope, entryOutputs, installedFolders }) {
  const rel = p => (p && p.startsWith(virtualRoot + '/') ? p.slice(virtualRoot.length + 1) : null)
  const builtins = nodeBuiltins(K, checker)
  const symbols = new Map()
  function sym(n) {
    if (symbols.has(n)) return symbols.get(n)
    let s = null
    try {
      s = checker.getSymbolAtLocation([n])[0] ?? null
      if (s && s.flags & ALIAS) s = checker.getAliasedSymbol(s) ?? s
    } catch {
      s = null
    }
    symbols.set(n, s)
    return s
  }
  function declOf(n) {
    const s = sym(n)
    const h = s && (s.valueDeclaration ?? s.declarations?.[0])
    if (!h) return null
    let node = null
    try {
      node = h.resolve(project)
    } catch {
      return null
    }
    return node ? { sym: s, node, file: rel(h.path) } : null
  }
  const text = n => n.getText().replace(/\s+/g, ' ').trim()
  const fileOf = n => {
    let p = n
    while (p.parent) p = p.parent
    return p
  }
  const indexes = new Map()
  /* One walk per file: the object properties it sets, the functions it calls and the variables it assigns, by name. */
  function indexOf(sf) {
    if (indexes.has(sf)) return indexes.get(sf)
    const index = { props: new Map(), calls: new Map(), assigns: new Map() }
    const push = (map, key, value) => (map.has(key) ? map.get(key).push(value) : map.set(key, [value]))
    ;(function walk(n) {
      if (n.kind === K.PropertyAssignment && n.name.kind === K.Identifier) push(index.props, n.name.text, n.initializer)
      if (n.kind === K.CallExpression && n.expression.kind === K.Identifier) push(index.calls, n.expression.text, n)
      if (n.kind === K.BinaryExpression && n.operatorToken.kind === K.EqualsToken && n.left.kind === K.Identifier) push(index.assigns, n.left.text, n)
      n.forEachChild(walk)
    })(sf)
    indexes.set(sf, index)
    return index
  }
  const isExported = n => !!n.modifiers && [...n.modifiers].some(m => m.kind === K.ExportKeyword)
  const isFunction = n => !!n && (n.kind === K.FunctionDeclaration || n.kind === K.ArrowFunction || n.kind === K.FunctionExpression)

  /* The function a declaration names: a function declaration, or a const set to an arrow or function expression. */
  function functionOf(node) {
    if (node.kind === K.FunctionDeclaration) return node
    if (node.kind === K.VariableDeclaration && isFunction(node.initializer)) return node.initializer
    return null
  }
  function returnsOf(fn) {
    if (fn.body && fn.body.kind !== K.Block) return [fn.body]
    const out = []
    if (!fn.body) return out
    ;(function walk(n) {
      if (isFunction(n) || n.kind === K.ClassDeclaration || n.kind === K.ClassExpression) return
      if (n.kind === K.ReturnStatement) out.push(n.expression ?? null)
      n.forEachChild(walk)
    })(fn.body)
    return out
  }

  /* Each lookup gets a fixed number of steps, so a chain of inlined functions cannot grow without end. A lookup that
     runs out leaves the rest as holes. Lookups with no bound parameters are kept, unless they ran out. */
  const known = new Map()
  let steps = 0
  let ranOut = false
  function resolve(n, env = new Map(), depth = 0) {
    if (depth === 0) { steps = STEP_BUDGET; ranOut = false }
    if (!n) return []
    if (depth > MAX_DEPTH || steps <= 0) { ranOut = true; return [hole(text(n))] }
    steps--
    if (env.size === 0 && known.has(n)) return known.get(n)
    const before = ranOut
    ranOut = false
    const values = evaluate(n, env, depth)
    if (env.size === 0 && !ranOut) known.set(n, values)
    ranOut = ranOut || before
    return values
  }
  function evaluate(n, env, depth) {
    const r = x => resolve(x, env, depth + 1)
    switch (n.kind) {
      case K.StringLiteral:
      case K.NoSubstitutionTemplateLiteral:
      case K.NumericLiteral:
        return [n.text]
      case K.NullKeyword:
        return []
      case K.TemplateExpression:
        return cross([{ values: [n.head.text] }, ...[...n.templateSpans].flatMap(s => [{ values: r(s.expression), name: text(s.expression) }, { values: [s.literal.text] }])])
      case K.ParenthesizedExpression:
      case K.AsExpression:
      case K.NonNullExpression:
      case K.SatisfiesExpression:
      case K.AwaitExpression:
        return r(n.expression)
      case K.ConditionalExpression:
        return union([r(n.whenTrue), r(n.whenFalse)], text(n))
      case K.BinaryExpression: {
        const op = n.operatorToken.kind
        if (op === K.PlusToken) return cross([n.left, n.right].map(x => ({ values: r(x), name: text(x) })))
        if (op === K.QuestionQuestionToken || op === K.BarBarToken) return union([r(n.left), r(n.right)], text(n))
        return [hole(text(n))]
      }
      case K.Identifier:
        return identifier(n, env, depth)
      case K.PropertyAccessExpression:
        return property(n, env, depth)
      case K.CallExpression:
        return call(n, env, depth)
      case K.NewExpression:
        return newURL(n, env, depth)
      default:
        return [hole(text(n))]
    }
  }

  function identifier(n, env, depth) {
    if (n.text === 'undefined') return []
    const d = declOf(n)
    if (!d) return [hole(n.text)]
    if (env.has(d.sym.id)) return env.get(d.sym.id)
    const node = d.node
    if (node.kind === K.VariableDeclaration && node.name.kind === K.Identifier) {
      if (functionOf(node)) return [hole(n.text)]
      if (node.initializer) return resolve(node.initializer, env, depth + 1)
      return assignedValues(node, d.sym, depth)
    }
    if (node.kind === K.Parameter) return parameterValues(node, d, depth)
    return [hole(n.text)]
  }

  /* A variable declared without a value takes each value its file assigns it. */
  function assignedValues(decl, s, depth) {
    const found = []
    for (const n of indexOf(fileOf(decl)).assigns.get(decl.name.text) ?? []) {
      const ls = sym(n.left)
      if (ls && ls.id === s.id) found.push(n.right)
    }
    if (found.length === 0) return [hole(decl.name.text)]
    return union(found.map(x => resolve(x, new Map(), depth + 1)), decl.name.text)
  }

  /* A parameter of a function that no other file can call takes each value the calls in its own file pass it. */
  function parameterValues(param, d, depth) {
    const name = param.name.kind === K.Identifier ? param.name.text : text(param.name)
    const fn = param.parent
    const index = [...fn.parameters].indexOf(param)
    let fnName = null
    let exported = false
    if (fn.kind === K.FunctionDeclaration && fn.name) {
      fnName = fn.name
      exported = isExported(fn)
    } else if (fn.parent && fn.parent.kind === K.VariableDeclaration && fn.parent.name.kind === K.Identifier) {
      fnName = fn.parent.name
      const statement = fn.parent.parent && fn.parent.parent.parent
      exported = !!statement && isExported(statement)
    }
    if (!fnName || exported || !d.file || !inScope.has(d.file)) return [hole(name)]
    const fnSym = sym(fnName)
    if (!fnSym) return [hole(name)]
    const args = []
    for (const n of indexOf(fileOf(fn)).calls.get(fnName.text) ?? []) {
      const cs = sym(n.expression)
      if (cs && cs.id === fnSym.id) args.push(n.arguments[index] ?? null)
    }
    if (args.length === 0 || args.includes(null)) return [hole(name)]
    const values = union(args.map(a => resolve(a, new Map(), depth + 1)), name)
    return values.length ? values : [hole(name)]
  }

  /* The values a type of string or number literals allows, as 'reply' | 'mid-turn'; null for any other type. */
  function literalValues(n) {
    const t = checker.getTypeAtLocation(n)
    if (!t) return null
    const parts = t.isUnionType() ? t.getTypes() : [t]
    if (parts.length > MAX_ALTERNATIVES || !parts.every(p => p.isStringLiteralType() || p.isNumberLiteralType())) return null
    return parts.map(p => String(p.value))
  }
  function property(n, env, depth) {
    const t = text(n)
    if (t === 'import.meta.url' || t === 'import.meta.dirname') {
      const out = entryOutputs.get(rel(fileOf(n).fileName) ?? '')
      if (!out) return [hole(t)]
      const dir = out.split('/').slice(0, -1).join('/')
      if (t === 'import.meta.dirname') return [repoHole(dir)]
      return ['file://' + repoHole(dir) + '/' + out.split('/').pop()]
    }
    if (n.expression.kind === K.PropertyAccessExpression && text(n.expression) === 'process.env') return [hole('$' + n.name.text)]
    if (n.name.text === 'href') {
      const values = resolve(n.expression, env, depth + 1)
      const made = n.expression.kind === K.Identifier ? declOf(n.expression)?.node.initializer : n.expression
      if (n.expression.kind === K.CallExpression || made?.kind === K.NewExpression || (values.length && values.every(v => URL_SCHEME.test(v)))) return values
    }
    const d = declOf(n.name)
    if (d && d.node.kind === K.PropertyAssignment && d.node.initializer) return resolve(d.node.initializer, env, depth + 1)
    if (d && (d.node.kind === K.PropertySignature || d.node.kind === K.PropertyDeclaration)) {
      const literals = literalValues(n)
      if (literals) return literals
      // A field of an object type: the object this file builds with that field gives its value.
      const set = indexOf(fileOf(n)).props.get(n.name.text) ?? []
      const values = union(set.map(x => resolve(x, new Map(), depth + 1)), t)
      if (values.some(v => !isConstant(v) ? holesIn(v).length < 2 || v.includes('/') : true)) return values
    }
    return [hole(t)]
  }

  function call(n, env, depth) {
    const callee = n.expression
    const args = [...n.arguments]
    const r = x => resolve(x, env, depth + 1)
    const imported = builtins.of(callee)
    if (imported?.module === 'path') {
      if (imported.name === 'join' || imported.name === 'resolve') return cross(args.map(a => ({ values: r(a), name: text(a) })), '/').map(p => normalize(p, installedFolders))
      if (imported.name === 'dirname') return r(args[0]).map(dirnameOf)
      if (imported.name === 'basename') return r(args[0]).map(s => s.split('/').pop())
    }
    if (imported?.module === 'url') {
      if (imported.name === 'fileURLToPath') return r(args[0]).map(s => s.replace(/^file:\/\//, ''))
      if (imported.name === 'pathToFileURL') return r(args[0]).map(s => 'file://' + s)
    }
    if (imported?.module === 'os') {
      if (imported.name === 'homedir') return [hole('~')]
      if (imported.name === 'tmpdir') return [hole('tmpdir()')]
    }
    const named = callee.kind === K.Identifier ? callee : callee.kind === K.PropertyAccessExpression ? callee.name : null
    const target = named ? declOf(named) : null
    const fn = target && target.file && inScope.has(target.file) ? functionOf(target.node) : null
    if (fn) {
      const returns = returnsOf(fn)
      if (returns.length > 0 && returns.length <= MAX_RETURNS) {
        const bound = new Map(env)
        ;[...fn.parameters].forEach((p, i) => {
          if (p.name.kind !== K.Identifier) return
          const ps = sym(p.name)
          if (!ps) return
          bound.set(ps.id, args[i] ? r(args[i]) : p.initializer ? resolve(p.initializer, new Map(), depth + 1) : [hole(p.name.text)])
        })
        const values = union(returns.filter(Boolean).map(x => resolve(x, bound, depth + 1)), text(callee) + '()')
        if (values.length) return values
      }
    }
    return [hole(text(callee) + '()')]
  }

  /* new URL(path, base): the path read from the folder base names, as a URL is. */
  function newURL(n, env, depth) {
    const args = [...(n.arguments ?? [])]
    const isGlobalURL = n.expression.kind === K.Identifier && n.expression.text === 'URL' && !declOf(n.expression)?.file
    if (!(isGlobalURL || builtins.of(n.expression)?.name === 'URL') || args.length !== 2) return [hole(text(n))]
    const out = []
    for (const base of resolve(args[1], env, depth + 1)) for (const path of resolve(args[0], env, depth + 1)) {
      const scheme = base.match(/^[a-z][\w+.-]*:\/\//i)?.[0] ?? ''
      if (URL_SCHEME.test(path)) out.push(path)
      else if (path.startsWith('/')) out.push(scheme + (scheme && scheme !== 'file://' ? base.slice(scheme.length).split('/')[0] : '') + path)
      else out.push(scheme + normalize(dirnameOf(base.slice(scheme.length)) + '/' + path, installedFolders))
    }
    return out.length ? union([out], text(n)) : [hole(text(n))]
  }

  function dirnameOf(alt) {
    const url = alt.startsWith('file://') ? 'file://' : ''
    const segs = alt.slice(url.length).split('/')
    if (segs.length > 1) return url + (segs.slice(0, -1).join('/') || '/')
    const parent = repoParent(segs[0], installedFolders)
    if (parent !== null) return url + parent
    const names = holesIn(segs[0])
    return url + hole('dirname(' + (names.length === 1 ? names[0] : segs[0]) + ')')
  }

  return { resolve, sym, declOf, text, builtins }
}
