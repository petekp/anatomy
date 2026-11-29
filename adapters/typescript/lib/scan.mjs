// Parses the files in scope with the TypeScript compiler and records, for each file, what the code shows:
// its imports, its exports with their types, and its calls into outside systems and stores.
// The compiler reads every file through a virtual file system backed by one Git commit.

import { candidatesOf } from './import-rules.mjs'
import { evidenceIn, lineIndex, lineWith, skipTrivia } from './evidence.mjs'
import { display, holesIn, isConstant, looksLikePath, makeResolver, repoPathOf } from './resolve.mjs'

const VIRTUAL_ROOT = '/anatomy-virtual/repo'
const CONFIG_NAME = `${VIRTUAL_ROOT}/anatomy.tsconfig.json`
const FS_READS = new Set(['readFile', 'readFileSync', 'readdir', 'readdirSync', 'stat', 'statSync', 'lstat', 'lstatSync', 'existsSync', 'access', 'accessSync', 'watch', 'createReadStream', 'opendir', 'realpath', 'realpathSync'])
const FS_WRITES = new Set(['writeFile', 'writeFileSync', 'appendFile', 'appendFileSync', 'rename', 'renameSync', 'mkdir', 'mkdirSync', 'rm', 'rmSync', 'unlink', 'unlinkSync', 'copyFile', 'copyFileSync', 'symlink', 'symlinkSync', 'chmod', 'chmodSync', 'utimes', 'utimesSync', 'createWriteStream', 'mkdtemp', 'mkdtempSync', 'rmdir', 'rmdirSync', 'truncate', 'cp', 'cpSync'])
const FS_MODULES = new Set(['fs', 'fs/promises', 'node:fs', 'node:fs/promises'])
const PROCESS_MODULES = new Set(['child_process', 'node:child_process'])
/* child_process functions that take a shell command line, whose first word is the program. */
const SHELL_CALLS = new Set(['exec', 'execSync'])
/* TypeScript's typeToString shortens long types unless it is given this flag. */
const NO_TRUNCATION = 1
const PROCESS_CALLS = new Set(['spawn', 'spawnSync', 'execFile', 'execFileSync', 'exec', 'execSync', 'run'])
const LABEL_MAX = 80
/* The characters that end a "//" comment in TypeScript. */
const LINE_BREAK = /[\r\n\u2028\u2029]/g
const TRACE_DEPTH = 3
const LABEL_ALTERNATIVES = 2
const FILE_READ_VERB = /^(read|list|watch|stat|lstat|exists|isGone|access)([A-Z_]|$)/
const FILE_WRITE_VERB = /^(write|move|rename|remove|rm|unlink|mkdir|makeFolder|claim|append|copy|delete)([A-Z_]|$)/
const TWO_PATHS = /^(move|rename|copy|claim)([A-Z_]|$)/
const SHELLS = new Set(['sh', 'bash', 'zsh'])
/* Writes that put data at a path, as opposed to making, removing or changing the mode of a file or folder. */
const CONTENT_WRITES = /^(writeFile|appendFile|rename|copyFile|cp|createWriteStream|truncate|write|append|move|claim|copy)([A-Z_]|Sync|$)/


export async function scanProgram({ typescriptDir, source, files, config, buildOutputs, rules }) {
  const { API } = await import(`${typescriptDir}/dist/api/sync/api.js`)
  const { SyntaxKind: K } = await import(`${typescriptDir}/dist/ast/index.js`)
  const literalKinds = new Set([K.StringLiteral, K.NoSubstitutionTemplateLiteral, K.TemplateHead, K.TemplateMiddle, K.TemplateTail, K.RegularExpressionLiteral, K.JsxText])
  const inScope = new Set(files)
  const repoFiles = new Set(source.files)
  const repoDirs = new Set([''])
  for (const f of source.files) {
    const parts = f.split('/')
    for (let i = 1; i < parts.length; i++) repoDirs.add(parts.slice(0, i).join('/'))
  }
  const rel = p => (p === VIRTUAL_ROOT ? '' : p.startsWith(`${VIRTUAL_ROOT}/`) ? p.slice(VIRTUAL_ROOT.length + 1) : null)
  /* The compiler follows the same aliases, so a type or constant imported through one is known. */
  const paths = Object.fromEntries(Object.entries(config.aliases ?? {}).map(([k, v]) => (k.endsWith('/') ? [`${k}*`, [`./${v}*`]] : [k, [`./${v}`]])))
  const tsconfig = JSON.stringify({
    compilerOptions: { target: 'es2023', module: 'esnext', moduleResolution: 'bundler', jsx: 'preserve', allowJs: true, checkJs: false, noEmit: true, strict: true, skipLibCheck: true, types: [], lib: ['es2023', 'dom'], ...(Object.keys(paths).length ? { paths } : {}) },
    files: files.concat(Object.keys(config.generated ?? {}).filter(f => repoFiles.has(f))),
  })
  const fs = {
    readFile(p) {
      if (p === CONFIG_NAME) return tsconfig
      const r = rel(p)
      if (r === null) return undefined
      return repoFiles.has(r) ? source.read(r) : null
    },
    fileExists(p) {
      if (p === CONFIG_NAME) return true
      const r = rel(p)
      return r === null ? undefined : repoFiles.has(r)
    },
    directoryExists(p) {
      const r = rel(p)
      return r === null ? undefined : repoDirs.has(r)
    },
    getAccessibleEntries(p) {
      const r = rel(p)
      if (r === null) return undefined
      const pre = r ? `${r}/` : ''
      const out = { files: [], directories: new Set() }
      for (const f of source.files) {
        if (!f.startsWith(pre)) continue
        const rest = f.slice(pre.length).split('/')
        if (rest.length === 1) out.files.push(rest[0])
        else out.directories.add(rest[0])
      }
      return { files: out.files, directories: [...out.directories] }
    },
    realpath(p) {
      return rel(p) === null ? undefined : p
    },
  }
  const api = new API({ cwd: process.cwd(), fs })
  try {
    const snapshot = api.updateSnapshot({ openProject: CONFIG_NAME })
    const project = snapshot.getProjects()[0]
    if (!project) throw new Error('The compiler opened no project for the files in scope.')
    const resolver = makeResolver({ K, checker: project.checker, project, virtualRoot: VIRTUAL_ROOT, inScope, entryOutputs: buildOutputs.bySource, installedFolders: config.installedFolders ?? [] })
    const indexes = new Map()
    const indexOf = path => {
      if (!indexes.has(path)) indexes.set(path, lineIndex(project.program.getSourceFile(`${VIRTUAL_ROOT}/${path}`)?.text ?? source.read(path) ?? ''))
      return indexes.get(path)
    }
    /* The line in path where the node shows one of the candidates. */
    const evidence = (path, node, candidates) => { const index = indexOf(path); return evidenceIn(path, index, skipTrivia(index.text, node.pos), node.end, candidates) }
    /* The first line of the file that holds a needle, trying the needles in order. */
    const lineIn = (path, needles) => { const index = indexOf(path); for (const n of needles) { const at = lineWith(path, index, n); if (at) return at } return null }
    const ctx = { K, literalKinds, project, checker: project.checker, config, inScope, repoFiles, resolver, buildOutputs, rules, evidence, lineIn, unseen: [] }
    const results = new Map()
    for (const file of files) {
      const sf = project.program.getSourceFile(`${VIRTUAL_ROOT}/${file}`)
      if (!sf) throw new Error(`The compiler did not load ${file}.`)
      results.set(file, scanFile(ctx, file, sf))
    }
    const generatedExports = new Map()
    for (const [gen, spec] of Object.entries(config.generated ?? {})) {
      if (!spec.from) continue
      for (const [file, r] of results) if (file.startsWith(spec.from)) for (const x of r.exports) if (!generatedExports.has(`${gen}#${x.name}`)) generatedExports.set(`${gen}#${x.name}`, file)
    }
    return { results, unseen: ctx.unseen, generatedExports, evidence }
  } finally {
    api.close()
  }
}

function scanFile(ctx, file, sf) {
  const { K, checker, config } = ctx
  const text = sf.text
  const src = n => text.slice(n.pos, n.end).trim()
  const flat = s => s.replace(/\s+/g, ' ').trim()
  /* A node's text as a signature, from start to the node's end, on one line. A "//" comment runs to the end of its line,
     so it is removed before the lines are joined. Comments are not in the syntax tree, so they are found in the text. The
     tree gives each literal's place, so a "//" inside a string or a regular expression is kept. */
  function signatureText(node, start = node.pos) {
    const literals = []
    ;(function walk(n) {
      if (ctx.literalKinds.has(n.kind)) literals.push({ start: n.kind === K.JsxText ? n.pos : skipTrivia(text, n.pos), end: n.end })
      else n.forEachChild(walk)
    })(node)
    let out = '', i = start, next = 0
    while (i < node.end) {
      while (next < literals.length && literals[next].end <= i) next++
      const literal = literals[next]
      if (literal && literal.start === i) { out += text.slice(i, literal.end); i = literal.end; continue }
      if (text.startsWith('//', i)) { LINE_BREAK.lastIndex = i; const n = LINE_BREAK.exec(text)?.index ?? -1; i = n < 0 || n > node.end ? node.end : n; out += ' '; continue }
      if (text.startsWith('/*', i)) { const n = text.indexOf('*/', i + 2); const e = n < 0 || n + 2 > node.end ? node.end : n + 2; out += text.slice(i, e); i = e; continue }
      out += text[i++]
    }
    return flat(out)
  }
  const out = { imports: [], exports: [], calls: [], commands: [], tools: [], pathUses: [], fileObjectTypes: [], typedValues: [], toolCalls: [], cases: [], caseEvidence: new Map(), fieldTests: [], argTests: [], streams: [] }
  const ev = (node, candidates) => ctx.evidence(file, node, candidates)
  const evidenceOf = ev
  const at = node => ev(node, []).line
  const unseen = (kind, node, detail) => ctx.unseen.push({ kind, path: file, line: at(node), detail })
  /* One evidence line for each item, tagged with it, or the statement's line when there are none. */
  const itemEvidence = (node, items, spec) => (items.length ? items.map(i => ({ item: i, ...ev(node, i === 'default' ? [spec] : i === '*' ? ['*', spec] : [i, spec]) })) : [ev(node, [spec])])
  const has = (n, kind) => !!n.modifiers && [...n.modifiers].some(m => m.kind === kind)
  const isExported = n => has(n, K.ExportKeyword)
  const fsNames = new Map()
  const fsNamespaces = new Set()
  const processNames = new Set()
  const processNamespaces = new Set()
  const localKinds = new Map()

  /* ---------- imports ---------- */
  function addImport(spec, items, opts, node) {
    const target = resolve(ctx, file, spec, () => at(node))
    const evidence = itemEvidence(node, items, spec)
    if (target.kind === 'file') out.imports.push({ to: target.path, items, typeOnly: !!opts.typeOnly, reexport: !!opts.reexport, dynamic: !!opts.dynamic, evidence })
    else if (target.kind === 'system') out.calls.push({ kind: 'import', to: target.system, items, typeOnly: !!opts.typeOnly, via: opts.dynamic ? 'dynamic import' : opts.typeOnly ? 'type import' : 'import', evidence })
  }
  for (const st of sf.statements) {
    if (st.kind === K.ImportDeclaration) {
      const spec = st.moduleSpecifier.text
      const clause = st.importClause
      const items = []
      let allTypes = !!clause && !!clause.isTypeOnly
      if (clause) {
        if (clause.name) { items.push('default'); allTypes = allTypes || false; if (PROCESS_MODULES.has(spec)) processNamespaces.add(clause.name.text) }
        const nb = clause.namedBindings
        if (nb && nb.kind === K.NamespaceImport) {
          items.push('*')
          if (FS_MODULES.has(spec)) fsNamespaces.add(nb.name.text)
          if (PROCESS_MODULES.has(spec)) processNamespaces.add(nb.name.text)
        } else if (nb && nb.kind === K.NamedImports) {
          const els = [...nb.elements]
          for (const el of els) {
            const imported = (el.propertyName ?? el.name).text
            items.push(imported)
            if (FS_MODULES.has(spec)) fsNames.set(el.name.text, imported)
            if (PROCESS_MODULES.has(spec)) processNames.add(el.name.text)
          }
          if (!clause.isTypeOnly && !clause.name && els.length) allTypes = els.every(el => el.isTypeOnly)
        }
      }
      addImport(spec, items, { typeOnly: allTypes }, st)
    } else if (st.kind === K.ExportDeclaration && st.moduleSpecifier) {
      const spec = st.moduleSpecifier.text
      const items = st.exportClause && st.exportClause.kind === K.NamedExports ? [...st.exportClause.elements].map(el => (el.propertyName ?? el.name).text) : ['*']
      addImport(spec, items, { typeOnly: !!st.isTypeOnly, reexport: true }, st)
      const target = resolve(ctx, file, spec, () => at(st))
      if (st.exportClause && st.exportClause.kind === K.NamedExports)
        for (const el of st.exportClause.elements) out.exports.push({ name: el.name.text, kind: st.isTypeOnly || el.isTypeOnly ? 'type' : 'value', from: target.kind === 'file' ? target.path : undefined })
    }
  }

  /* ---------- exports ---------- */
  const typed = []
  for (const st of sf.statements) {
    const exported = isExported(st)
    const isDefault = has(st, K.DefaultKeyword)
    const remember = (name, kind, node) => localKinds.set(name, { kind, node })
    if (st.kind === K.FunctionDeclaration && st.name) { remember(st.name.text, 'function', st); if (exported) typed.push({ name: isDefault ? 'default' : st.name.text, kind: 'function', node: st.name, value: true }) }
    else if (st.kind === K.ClassDeclaration && st.name) { remember(st.name.text, 'class', st); if (exported) out.exports.push({ name: isDefault ? 'default' : st.name.text, kind: 'class', signature: '' }) }
    else if (st.kind === K.InterfaceDeclaration) { remember(st.name.text, 'type', st); if (exported) out.exports.push({ name: st.name.text, kind: 'type', signature: signatureText(st, st.members.pos - 1) }) }
    else if (st.kind === K.TypeAliasDeclaration) { remember(st.name.text, 'type', st); if (exported) out.exports.push({ name: st.name.text, kind: 'type', signature: signatureText(st.type) }) }
    else if (st.kind === K.EnumDeclaration) { remember(st.name.text, 'enum', st); if (exported) out.exports.push({ name: st.name.text, kind: 'type', signature: [...st.members].map(m => signatureText(m.name)).join(' | ') }) }
    else if (st.kind === K.VariableStatement) {
      for (const d of st.declarationList.declarations) {
        if (d.name.kind !== K.Identifier) continue
        const init = d.initializer
        const isFn = !!init && (init.kind === K.ArrowFunction || init.kind === K.FunctionExpression)
        remember(d.name.text, isFn ? 'function' : 'const', d)
        if (exported) typed.push({ name: d.name.text, kind: isFn ? 'function' : 'const', node: d.name, value: true })
      }
    } else if (st.kind === K.ExportAssignment) {
      out.exports.push({ name: 'default', kind: 'value', signature: signatureText(st.expression) })
    } else if (st.kind === K.ExportDeclaration && !st.moduleSpecifier && st.exportClause && st.exportClause.kind === K.NamedExports) {
      for (const el of st.exportClause.elements) {
        const local = (el.propertyName ?? el.name).text
        out.exports.push({ name: el.name.text, kind: 'local', local })
      }
    }
  }
  if (typed.length) {
    const symbols = checker.getSymbolAtLocation(typed.map(t => t.node))
    symbols.forEach((sym, i) => {
      const t = typed[i]
      let signature = ''
      if (sym) {
        const type = checker.getTypeOfSymbol(sym)
        if (type) signature = cleanType(checker.typeToString(type, undefined, NO_TRUNCATION))
      }
      out.exports.push({ name: t.name, kind: t.kind, signature })
    })
  }
  for (const x of out.exports) {
    if (x.kind !== 'local') continue
    const k = localKinds.get(x.local)
    x.kind = k ? k.kind : 'value'
    delete x.local
  }

  /* ---------- calls, commands, tools, events ---------- */
  const programs = config.systems?.programs ?? {}
  const programVariables = config.systems?.programVariables ?? {}
  const engine = config.systems?.engine
  function calleeText(expr) {
    if (expr.kind === K.Identifier) return expr.text
    if (expr.kind === K.PropertyAccessExpression) {
      const left = calleeText(expr.expression)
      return left === null ? null : `${left}.${expr.name.text}`
    }
    if (expr.kind === K.ThisKeyword) return 'this'
    return null
  }
  function literal(n) {
    if (!n) return null
    if (n.kind === K.StringLiteral || n.kind === K.NoSubstitutionTemplateLiteral) return n.text
    return null
  }
  function constText(n) {
    const lit = literal(n)
    if (lit !== null) return lit
    if (n && n.kind === K.Identifier) {
      const t = checker.getTypeAtLocation(n)
      const s = t ? checker.typeToString(t) : ''
      if (/^"[^"]*"$/.test(s)) return JSON.parse(s)
    }
    return ''
  }
  function prop(obj, name) {
    if (!obj || obj.kind !== K.ObjectLiteralExpression) return undefined
    for (const p of obj.properties) if (p.kind === K.PropertyAssignment && p.name && (p.name.text === name)) return p.initializer
    return undefined
  }
  const cutLabel = s => (s.length > LABEL_MAX ? `${s.slice(0, LABEL_MAX - 1)}…` : s)
  /* A path as a person reads it: the text its constants build, with <name> where the code does not fix a part. */
  function labelOf(n, values) {
    if (!n) return '(no path)'
    if (!values.length) return cutLabel(flat(src(n)))
    const ordered = [...values.filter(looksLikePath), ...values.filter(v => !looksLikePath(v))]
    const shown = ordered.slice(0, LABEL_ALTERNATIVES).map(v => cutLabel(flat(display(v))))
    const more = values.length - shown.length
    return shown.join(' or ') + (more > 0 ? ` or ${more} more` : '')
  }
  /* Text on the call's lines that the path's label shows: a fixed name in it, or the name of a part the code does not fix. */
  function pathCandidates(values, label) {
    const tokens = new Set()
    for (const v of values) for (const piece of display(v).split(/[<>/]+/)) {
      if (piece.length < 2) continue
      tokens.add(piece)
      for (const w of piece.split(/[^\w$.-]+/)) if (w.length >= 2) tokens.add(w)
    }
    return [...tokens].filter(t => label.includes(t)).concat([label])
  }
  /* Lines where a value the node uses is declared with text that names it, followed through up to TRACE_DEPTH declarations. */
  function traced(node, candidates) {
    const seen = new Set()
    let frontier = [node]
    for (let depth = 0; depth < TRACE_DEPTH && frontier.length; depth++) {
      const next = []
      for (const n of frontier) {
        const ids = []
        ;(function walk(x) { if (x.kind === K.Identifier) ids.push(x); x.forEachChild(walk) })(n)
        for (const id of ids) {
          const d = ctx.resolver.declOf(id)
          if (!d || !d.file || !ctx.inScope.has(d.file) || !d.node || d.node.kind === K.Parameter) continue
          const key = `${d.file}:${d.node.pos}`
          if (seen.has(key)) continue
          seen.add(key)
          const e = ctx.evidence(d.file, d.node, candidates)
          if (candidates.includes(e.text)) return [e]
          next.push(d.node)
        }
      }
      frontier = next
    }
    return []
  }
  /* The call's line. When it does not name the value, also the line that declares the value with a name it shows, or
     else the file's first line that holds such a name, as when the value arrives through a parameter. */
  function valueEvidence(call, arg, candidates) {
    const first = ev(call, candidates)
    if (candidates.includes(first.text)) return [first]
    const declared = arg ? traced(arg, candidates) : []
    if (declared.length) return [first, ...declared]
    const named = ctx.lineIn(file, [...candidates].sort((a, b) => b.length - a.length))
    return named ? [first, named] : [first]
  }
  function fileOp(kind, pathNode, via, name, call) {
    const values = pathNode ? ctx.resolver.resolve(pathNode) : []
    const label = labelOf(pathNode, values)
    const evidence = valueEvidence(call, pathNode, pathCandidates(values, label))
    out.pathUses.push({ op: kind, values, via, label, evidence, ...(kind === 'write' ? { content: CONTENT_WRITES.test(name) } : {}) })
    out.calls.push({ kind, to: config.systems.files, items: [label], via, evidence })
  }
  /* What a description or summary says, or the text with <name> where it depends on values the code does not fix. */
  function summaryOf(n) {
    if (!n) return { summary: '' }
    const values = ctx.resolver.resolve(n)
    if (values.length === 1 && isConstant(values[0])) return { summary: flat(values[0]) }
    if (!values.length) return { summary: flat(constText(n)) }
    return { summary: flat(display(values[0])), summaryUnresolved: [...new Set(values.flatMap(holesIn))].sort() }
  }
  function noteSummary(name, node, s) {
    if (s.summaryUnresolved) unseen('value-not-fixed', node, `summary of ${name} depends on ${s.summaryUnresolved.join(', ')}`)
    return s
  }
  function programCall(argv) {
    if (!argv || argv.kind !== K.ArrayLiteralExpression || !argv.elements.length) return null
    const first = argv.elements[0]
    const found = programName(first)
    if (!found) { if (first.kind === K.Identifier) unseen('value-not-fixed', first, `program <${first.text}>`); return null }
    const shell = shellProgram(found.name, argv)
    if (shell) return shell
    const words = [found.name.split('/').pop()]
    for (const el of [...argv.elements].slice(1, 3)) { const l = literal(el); if (l === null || l.startsWith('-')) break; words.push(l) }
    return { program: words[0], label: words.join(' '), inferred: found.inferred, evidence: found.evidence }
  }
  /* The program an expression names: a string, a variable whose type is a set of string literals, as a list of candidate
     paths is, or a variable named in programVariables. */
  function programName(node) {
    const name = literal(node)
    if (name !== null) return { name, inferred: false, evidence: [ev(node, [name, name.split('/').pop()])] }
    if (node.kind === K.Identifier) {
      const t = checker.getTypeAtLocation(node)
      const lits = (t ? checker.typeToString(t) : '').match(/^"([^"]+)"(?: \| "[^"]+")*$/)
      const named = lits ? lits[1] : programVariables[`${file}#${node.text}`]
      if (named) return { name: named, inferred: !lits, evidence: valueEvidence(node, node, [named, named.split('/').pop()]) }
    }
    return null
  }
  /* A shell running a script on a program it is passed, as in ['/bin/sh', '-c', '"$0" connect', hc]: the program is the one passed. */
  function shellProgram(name, argv) {
    const els = [...argv.elements]
    if (!SHELLS.has(name.split('/').pop()) || literal(els[1]) !== '-c' || !els[3]) return null
    const script = literal(els[2])
    if (script === null || !/"?\$0"?/.test(script)) return null
    let program = literal(els[3])
    const evidence = [ev(els[0], [name, name.split('/').pop()])]
    if (program !== null) evidence.push(ev(els[3], [program, program.split('/').pop()]))
    if (program === null && els[3].kind === K.Identifier) {
      program = programVariables[`${file}#${els[3].text}`] ?? null
      if (program === null) { unseen('value-not-fixed', els[3], `program <${els[3].text}>`); return null }
      evidence.push(...valueEvidence(els[3], els[3], [program, program.split('/').pop()]))
    }
    if (program === null) return null
    const after = script.split(/"?\$0"?/)[1].trim().split(/\s+/).filter(w => /^[\w-]+$/.test(w)).slice(0, 2)
    return { program: program.split('/').pop(), label: [program.split('/').pop(), ...after].join(' '), inferred: true, evidence }
  }
  function addProgram(p) {
    if (!p) return
    const system = programs[p.program]
    const fileOp = config.systems?.filePrograms?.[p.program]
    if (system) out.calls.push({ kind: 'call', to: system, items: [p.label], inferred: p.inferred, via: 'program', evidence: p.evidence })
    else if (fileOp) out.calls.push({ kind: fileOp, to: config.systems.files, items: [p.label], inferred: p.inferred, via: 'program', evidence: p.evidence })
    else ctx.unseen.push({ kind: 'system-not-mapped', path: file, line: p.evidence[0].line, detail: p.label })
    for (const s of config.eventStreams ?? []) if (s.program === p.program && p.label.split(' ')[1] === s.subcommand) out.streams.push({ system: s.system, field: s.field, label: p.label, evidence: p.evidence })
  }

  const isPackage = pkg => !pkg || file.startsWith(`${pkg}/`)
  /* A path handed to a call named for a file operation. Through an object or function the file was given, as files.write(path, text),
     it is an injected file operation. Through a function declared in scope, as readState(folder), it is a file helper. */
  /* A method on a global the host provides, as navigator.clipboard.writeText(text), is not a file operation the file was given. */
  function declaredOutsideRepo(access) {
    let root = access
    while (root.kind === K.PropertyAccessExpression) root = root.expression
    if (root.kind !== K.Identifier) return false
    const d = ctx.resolver.declOf(root)
    return !!d && d.file === null
  }
  function injectedOp(n, last, args) {
    const op = FILE_WRITE_VERB.test(last) ? 'write' : FILE_READ_VERB.test(last) ? 'read' : null
    if (!op) return
    let via = null
    if (n.expression.kind === K.PropertyAccessExpression) { if (!declaredOutsideRepo(n.expression)) via = 'injected fs path' }
    else if (n.expression.kind === K.Identifier) {
      const d = ctx.resolver.declOf(n.expression)
      if (d && d.node.kind === K.Parameter) via = 'injected fs path'
      else if (d && d.file && d.file !== file && ctx.inScope.has(d.file)) via = 'file helper'
    }
    if (!via) return
    const found = []
    for (const a of args.slice(0, 2)) {
      const values = ctx.resolver.resolve(a)
      if (values.some(looksLikePath)) {
        found.push([a, values])
        if (!TWO_PATHS.test(last)) break
      }
    }
    if (!found.length) return
    let receiverTypes = []
    if (n.expression.kind === K.PropertyAccessExpression) {
      const t = checker.getTypeAtLocation(n.expression.expression)
      receiverTypes = [...new Set((t ? checker.typeToString(t) : '').match(/\b[A-Z]\w*\b/g) ?? [])]
      if (receiverTypes.length) out.fileObjectTypes.push(...receiverTypes)
    }
    for (const [a, values] of found) {
      const label = labelOf(a, values)
      const evidence = valueEvidence(n, a, pathCandidates(values, label))
      out.pathUses.push({ op, values, via, label, evidence, ...(op === 'write' ? { content: CONTENT_WRITES.test(last) } : {}) })
      out.calls.push({ kind: op, to: config.systems.files, items: [label], via, inferred: true, evidence })
    }
  }
  function visit(n) {
    if (n.kind === K.CallExpression) {
      const callee = calleeText(n.expression)
      const args = [...n.arguments]
      // A handler set by a method on a host's element, such as div().on_click(…), whatever the element is built from.
      if (n.expression.kind === K.PropertyAccessExpression) {
        for (const ev of config.systems?.events ?? []) {
          if (ev.method === undefined || !isPackage(ev.package)) continue
          const m = n.expression.name.text.match(new RegExp(ev.method))
          if (!m) continue
          const name = ev.nameArg !== undefined ? literal(args[ev.nameArg]) : m[1] ?? m[0]
          if (name !== null) out.calls.push({ kind: 'event', from: ev.system, items: [name], via: ev.via ?? 'event handler', evidence: [evidenceOf(n, [name, n.expression.name.text])] })
        }
      }
      if (n.expression.kind === K.ImportKeyword) {
        if (literal(args[0]) !== null) addImport(literal(args[0]), [], { dynamic: true }, n)
        else if (args[0]) dynamicImport(args[0], n)
      }
      if (callee) {
        const last = callee.split('.').pop()
        let handled = false
        // Node's file system, imported by name or as a namespace.
        const fsOp = fsNames.get(callee) ?? (callee.includes('.') && fsNamespaces.has(callee.split('.')[0]) ? last : null)
        if (fsOp && (FS_READS.has(fsOp) || FS_WRITES.has(fsOp))) { fileOp(FS_READS.has(fsOp) ? 'read' : 'write', args[0], 'file api', fsOp, n); handled = true }
        // Bun's file API.
        if (callee === 'Bun.file') { fileOp('read', args[0], 'file api', 'file', n); handled = true }
        if (callee === 'Bun.write') { fileOp('write', args[0], 'file api', 'write', n); handled = true }
        // A host engine reached through a global, such as Claude Code's $.
        if (engine && callee.startsWith(`${engine.global}.`) && callee.split('.').length === 3) {
          handled = true
          const [, ns, fn] = callee.split('.')
          const store = engine.stores?.[ns]
          if (store) {
            const kind = (engine.writes ?? []).includes(fn) ? 'write' : 'read'
            if (store === config.systems.files) fileOp(kind, args[0], 'host api', fn, n)
            else {
              const values = args[0] ? ctx.resolver.resolve(args[0]) : []
              const label = args[0] ? labelOf(args[0], values) : fn
              out.calls.push({ kind, to: store, items: [label], via: 'host api', evidence: valueEvidence(n, args[0], pathCandidates(values, label)) })
            }
          } else if (ns === engine.process) addProgram(programCall(prop(args[0], 'argv')))
          else out.calls.push({ kind: 'call', to: engine.system, items: [`${ns}.${fn}`], via: 'host api', evidence: [ev(n, [`${ns}.${fn}`])] })
        }
        // Programs started with an argument list, as in exec(['gh', 'pr', 'view']) or spawn('gh', [...]).
        if (PROCESS_CALLS.has(last) || callee === 'Bun.spawn') {
          handled = true
          const a0 = args[0]
          const fromChildProcess = processNames.has(callee) || (callee.split('.').length === 2 && processNamespaces.has(callee.split('.')[0]))
          if (a0 && a0.kind === K.ArrayLiteralExpression) addProgram(programCall(a0))
          else if (a0 && literal(a0) !== null && args[1] && args[1].kind === K.ArrayLiteralExpression) {
            const name = literal(a0)
            const fake = { program: name.split('/').pop(), label: [name.split('/').pop(), ...[...args[1].elements].slice(0, 2).map(literal).filter(x => x && !x.startsWith('-'))].join(' '), inferred: false, evidence: [ev(a0, [name, name.split('/').pop()])] }
            addProgram(fake)
          } else if (a0 && literal(a0) === null && fromChildProcess) {
            // A program chosen at run time, as in execFileSync(argv[0], argv.slice(1)).
            const found = programName(a0)
            const program = found && (SHELL_CALLS.has(last) ? found.name.split(/\s+/)[0] : found.name).split('/').pop()
            if (found) addProgram({ program, label: program, inferred: found.inferred, evidence: found.evidence })
            else unseen('value-not-fixed', a0, `program <${a0.getText()}>`)
          }
        }
        // Event handlers a host calls, such as on('session.start', …).
        for (const ev of config.systems?.events ?? []) {
          if (ev.callee !== callee || !isPackage(ev.package)) continue
          const name = literal(args[0])
          if (name !== null) { out.calls.push({ kind: 'event', from: ev.system, items: [name], via: ev.via ?? 'event registration', evidence: [evidenceOf(n, [name])] }); handled = true }
        }
        // Commands a person types.
        for (const c of config.systems?.commands ?? []) {
          if (c.callee !== callee) continue
          const name = c.name.arg !== undefined ? literal(args[c.name.arg]) : literal(prop(args[0], c.name.prop))
          const objArg = args.find(a => a.kind === K.ObjectLiteralExpression)
          if (name) { out.commands.push({ usage: `/${name}`, ...noteSummary(`/${name}`, n, summaryOf(prop(objArg, c.summary.prop))) }); handled = true }
        }
        // A call naming a tool, through a function that sends the MCP request tools/call.
        const toolName = literal(args[0])
        if (toolName !== null && /tool/i.test(last)) {
          const named = n.expression.kind === K.PropertyAccessExpression ? n.expression.name : n.expression
          const d = ctx.resolver.declOf(named)
          const fn = d && d.file && ctx.inScope.has(d.file) ? (d.node.kind === K.FunctionDeclaration ? d.node : d.node.initializer) : null
          if (fn && /['"`]tools\/call['"`]/.test(fn.getText())) { out.toolCalls.push({ tool: toolName, through: d.file, evidence: ev(n, [toolName]) }); handled = true }
        }
        if (!handled) injectedOp(n, last, args)
      }
    }
    // Tools an agent calls: an object with a literal name and an input schema.
    if (n.kind === K.ObjectLiteralExpression) {
      const name = literal(prop(n, 'name'))
      const schema = prop(n, 'inputSchema') ?? prop(n, 'parameters')
      if (name && schema) out.tools.push({ name, ...noteSummary(name, n, summaryOf(prop(n, 'description'))) })
    }
    // Values a field or a command's arguments are compared with: switch (input.hook_event_name) { case 'Stop': … } or args === 'demo'.
    if (n.kind === K.SwitchStatement) {
      const field = n.expression.kind === K.PropertyAccessExpression ? n.expression.name.text : null
      for (const clause of n.caseBlock.clauses) {
        const value = clause.kind === K.CaseClause ? literal(clause.expression) : null
        if (value === null) continue
        out.cases.push(value)
        if (!out.caseEvidence.has(value)) out.caseEvidence.set(value, ev(clause.expression, [value]))
        if (field) out.fieldTests.push({ field, value, evidence: ev(clause.expression, [value]) })
      }
    }
    if (n.kind === K.BinaryExpression && (n.operatorToken.kind === K.EqualsEqualsEqualsToken || n.operatorToken.kind === K.ExclamationEqualsEqualsToken)) {
      for (const [side, other] of [[n.left, n.right], [n.right, n.left]]) {
        const value = literal(other)
        if (value === null) continue
        if (side.kind === K.PropertyAccessExpression) out.fieldTests.push({ field: side.name.text, value, evidence: ev(other, [value]) })
        if (/(^|\.)args(\.trim\(\))?$/.test(flat(src(side)))) out.argTests.push({ value, evidence: ev(other, [value]) })
      }
    }
    // Values the code builds with a declared type, as const files: PublishFiles = { … } or function herdrFiles(): PressFiles.
    const typeNode = n.kind === K.VariableDeclaration && n.initializer ? n.type : (n.kind === K.FunctionDeclaration || n.kind === K.ArrowFunction || n.kind === K.FunctionExpression) ? n.type : n.kind === K.SatisfiesExpression ? n.type : undefined
    if (typeNode) out.typedValues.push(...new Set(flat(src(typeNode)).match(/\b[A-Z]\w*\b/g) ?? []))
    n.forEachChild(visit)
  }
  /* import(url) with a URL the code builds: the file it names, when a build writes that file from a source file in scope. */
  function dynamicImport(arg, call) {
    for (const v of ctx.resolver.resolve(arg)) {
      const path = repoPathOf(v)
      const built = path ? ctx.buildOutputs.byOutput.get(path) : undefined
      const target = path && (built ?? (ctx.inScope.has(path) ? path : null))
      const evidence = [ev(call, pathCandidates([v], display(v))), built ? ctx.buildOutputs.lineOf.get(path) : null].filter(Boolean)
      if (target) out.imports.push({ to: target, items: [], typeOnly: false, reexport: false, dynamic: true, inferred: true, url: display(v), evidence })
      else unseen('value-not-fixed', call, `import ${display(v)}`)
    }
  }
  sf.forEachChild(visit)
  /* A declaration file with no top-level import or export is a script, not a module. Its declarations are global,
     so no file imports it. */
  const isModuleStatement = st =>
    st.kind === K.ImportDeclaration || (st.kind === K.ImportEqualsDeclaration && st.moduleReference.kind === K.ExternalModuleReference) || st.kind === K.ExportDeclaration || st.kind === K.ExportAssignment || isExported(st)
  out.global = file.endsWith('.d.ts') && !sf.statements.some(isModuleStatement)
  return out
}

function cleanType(s) {
  return s.replace(/import\("[^"]*"\)\./g, '')
}

/* A config's aliases name paths in the repo: a workspace package's name, or a path alias. A key that ends in "/" stands for
   every path under it. A config with no aliases follows the repo's own rules instead: the paths and baseUrl of the tsconfig
   that governs the importing file, then the workspace packages' names and exports. */
function resolve(ctx, from, spec, lineAt) {
  const aliases = ctx.config.aliases
  if (aliases) {
    const alias = Object.keys(aliases).sort((a, b) => b.length - a.length).find(k => spec === k || (k.endsWith('/') && spec.startsWith(k)))
    if (alias) return resolvePath(ctx, from, [], aliases[alias] + spec.slice(alias.length), spec, lineAt)
    const subpathOfAlias = Object.keys(aliases).some(k => !k.endsWith('/') && spec.startsWith(`${k}/`))
    if (subpathOfAlias) {
      ctx.unseen.push({ kind: 'target-not-found', path: from, line: lineAt(), detail: spec })
      return { kind: 'unresolved' }
    }
  }
  const systems = ctx.config.systems?.imports ?? {}
  if (!spec.startsWith('.') && !spec.startsWith('/')) {
    const hit = Object.keys(systems).sort((a, b) => b.length - a.length).find(k => spec === k || spec.startsWith(`${k}/`) || (k.endsWith('*') && spec.startsWith(k.slice(0, -1))))
    if (hit) return { kind: 'system', system: systems[hit] }
    const own = aliases ? null : ctx.rules.resolve(from, spec)
    return own === null ? { kind: 'library', name: spec } : resolvePath(ctx, from, [], own, spec, lineAt)
  }
  return resolvePath(ctx, from, from.split('/').slice(0, -1), spec, spec, lineAt)
}

function resolvePath(ctx, from, base, path, spec, lineAt) {
  for (const part of path.split('/')) {
    if (part === '.' || part === '') continue
    if (part === '..') base.pop()
    else base.push(part)
  }
  const candidates = candidatesOf(base.join('/'))
  for (const c of candidates) {
    if (ctx.inScope.has(c)) return { kind: 'file', path: c }
    if (ctx.config.generated?.[c]) return { kind: 'file', path: c }
  }
  for (const c of candidates) {
    if (ctx.repoFiles.has(c)) {
      ctx.unseen.push({ kind: 'target-out-of-scope', path: from, line: lineAt(), detail: c })
      return { kind: 'excluded', path: c }
    }
  }
  ctx.unseen.push({ kind: 'target-not-found', path: from, line: lineAt(), detail: spec })
  return { kind: 'unresolved' }
}
