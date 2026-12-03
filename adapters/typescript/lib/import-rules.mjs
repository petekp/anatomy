// The import rules a repository's own files set: each tsconfig.json's paths, baseUrl and include, and each workspace
// package's name and exports. An import is resolved by the rules of the tsconfig that governs the importing file,
// so two packages can give one alias, such as @/, different folders.

import { parseJsonc } from './jsonc.mjs'
import { byCodeUnit } from './evidence.mjs'

const CONFIG_FILE = /(^|\/)(tsconfig[^/]*|jsconfig)\.json$/
/* What a file path in an import can stand for, in the order the extractor tries them. */
const RESOLVE_EXTENSIONS = ['.ts', '.tsx', '.d.ts', '.mts', '.js', '.mjs', '/index.ts', '/index.tsx', '/index.d.ts', '/index.js', '.jsx', '.cts', '.cjs', '/index.jsx']
/* TypeScript leaves these out of every include unless the config's exclude says otherwise. */
const DEFAULT_EXCLUDE = ['node_modules', 'bower_components', 'jspm_packages']

/* TypeScript's pairs of an output extension an import names and the source and declaration extensions that stand for it. */
const SOURCE_FOR_OUTPUT = [['.js', ['.ts', '.tsx', '.d.ts']], ['.mjs', ['.mts', '.d.mts']], ['.cjs', ['.cts', '.d.cts']], ['.jsx', ['.tsx']]]
/* The extensions a build writes, longest first, so a path's stem can be tried with the source extensions. */
const OUTPUT_EXTENSIONS = ['.d.mts', '.d.cts', '.d.ts', '.mjs', '.cjs', '.jsx', '.js']

const JAVASCRIPT_FILE = /\.[cm]?jsx?$/
/* The export conditions an import matches, as passes tried in turn. From TypeScript source, as TypeScript's bundler
   resolution does. From a JavaScript file, as Node does for an import or a require, then types. */
const conditionsOf = (from, isRequire) => (JAVASCRIPT_FILE.test(from) ? [[isRequire ? 'require' : 'import', 'node', 'default'], ['types']] : [['types', 'import', 'node', 'default']])
/* The package.json fields an import tries for a package with no exports, in the same order. */
const fieldsOf = (from, isRequire) => (JAVASCRIPT_FILE.test(from) ? [...(isRequire ? [] : ['module']), 'main', 'types', 'typings'] : ['types', 'typings', 'module', 'main'])
const DECLARATION_FILE = /\.d\.[cm]?ts$/
/** The candidates for an import from one file. Node runs a JavaScript file's imports, and it loads the JavaScript file a
    declaration file describes, so a JavaScript file tries declaration files last. */
export function candidatesFrom(from, raw) {
  const all = candidatesOf(raw)
  return JAVASCRIPT_FILE.test(from) ? [...all.filter(c => !DECLARATION_FILE.test(c)), ...all.filter(c => DECLARATION_FILE.test(c))] : all
}

export function candidatesOf(raw) {
  const out = [raw]
  for (const [js, ts] of SOURCE_FOR_OUTPUT) if (raw.endsWith(js)) out.push(...ts.map(ext => raw.slice(0, -js.length) + ext))
  for (const ext of RESOLVE_EXTENSIONS) out.push(raw + ext)
  return out
}

export function normalize(path) {
  const out = []
  for (const seg of path.split('/')) {
    if (seg === '.' || seg === '') continue
    if (seg === '..') out.pop()
    else out.push(seg)
  }
  return out.join('/')
}
const join = (dir, rel) => normalize(dir ? `${dir}/${rel}` : rel)
const dirOf = path => path.split('/').slice(0, -1).join('/')
const escape = s => s.replace(/[.+^${}()|[\]\\]/g, '\\$&')

/* A tsconfig include or exclude pattern as a test of a repo path. A last part with no wildcard and no extension names a folder. */
function patternTest(pattern) {
  if (pattern === '') return () => true
  const parts = pattern.split('/')
  const last = parts[parts.length - 1]
  const folder = !/[*?]/.test(last) && !/\.[\w]+$/.test(last)
  const body = parts.map(p => (p === '**' ? '(?:[^/]+/)*' : escape(p).replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]') + '/')).join('').replace(/\/$/, '').replace(/\(\?:\[\^\/\]\+\/\)\*$/, '.*')
  const re = new RegExp(`^${body}${folder ? '(?:/.*)?' : ''}$`)
  return p => re.test(p)
}

export function importRules(source) {
  const fileSet = new Set(source.files)
  const dirs = new Set([''])
  for (const f of source.files) { const parts = f.split('/'); for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join('/')) }
  const exists = (raw, from = '') => candidatesFrom(from, raw).find(c => fileSet.has(c)) ?? null
  const notRead = []
  const readJson = path => {
    try { return parseJsonc(source.read(path), path) } catch (e) { notRead.push(`${path}: ${e.message}`); return null }
  }

  /* ---------- workspaces ---------- */
  const roots = []
  for (const f of source.files) {
    if (f.includes('node_modules/')) continue
    if (f === 'package.json' || f.endsWith('/package.json')) {
      const j = readJson(f)
      const globs = Array.isArray(j?.workspaces) ? j.workspaces : Array.isArray(j?.workspaces?.packages) ? j.workspaces.packages : null
      if (globs) roots.push({ dir: dirOf(f), globs })
    } else if (f === 'pnpm-workspace.yaml' || f.endsWith('/pnpm-workspace.yaml')) roots.push({ dir: dirOf(f), globs: yamlPackages(source.read(f)) })
  }
  const members = []
  for (const root of roots) {
    const take = root.globs.filter(g => !g.startsWith('!')).map(g => patternTest(join(root.dir, g)))
    const drop = root.globs.filter(g => g.startsWith('!')).map(g => patternTest(join(root.dir, g.slice(1))))
    for (const d of [...dirs].sort()) {
      if (d.includes('node_modules') || !fileSet.has(`${d}/package.json`) || !take.some(t => t(d)) || drop.some(t => t(d))) continue
      const pkg = readJson(`${d}/package.json`)
      if (pkg?.name && !members.some(m => m.dir === d)) members.push({ dir: d, root: root.dir, name: pkg.name, pkg })
    }
  }
  /* A name two workspaces both use goes to the member in the importing file's workspace. */
  function member(name, from) {
    const named = members.filter(m => m.name === name)
    return named.find(m => from === m.root || from.startsWith(m.root ? `${m.root}/` : '')) ?? named[0] ?? null
  }
  function packageEntry(m, sub, from, isRequire) {
    const { pkg, dir } = m
    if (pkg.exports !== undefined && pkg.exports !== null) {
      const targets = exportTargets(pkg.exports, sub ? `.${sub}` : '.', conditionsOf(from, isRequire))
      if (targets === null) return { missing: true }
      for (const t of targets) { const hit = exists(join(dir, t), from); if (hit) return { path: hit } }
      const built = sourceOfOutput(m, targets, sub)
      if (built) return { path: built }
      return targets.length ? { missing: true, path: join(dir, targets[0]), reason: unbuiltReason(m, targets) } : { missing: true }
    }
    if (sub) return { path: exists(join(dir, sub), from) ?? join(dir, sub), missing: !exists(join(dir, sub)) }
    const fields = fieldsOf(from, isRequire).map(f => pkg[f]).filter(f => typeof f === 'string')
    for (const field of fields) {
      const hit = exists(join(dir, field), from)
      if (hit) return { path: hit }
    }
    const built = sourceOfOutput(m, fields, sub)
    if (built) return { path: built }
    const index = exists(join(dir, 'index'), from)
    if (index) return { path: index }
    return fields.length ? { missing: true, reason: unbuiltReason(m, fields) } : { missing: true }
  }
  /* The source file a package's build output is built from, when the package shows it plainly: its source field, its
     types field when that names a file Git holds, the same path under src/ for output in a folder Git does not hold,
     or src/index for the package's root. */
  function sourceOfOutput(m, targets, sub) {
    const { pkg, dir } = m
    const unbuilt = targets.filter(t => !dirs.has(dirOf(join(dir, t))))
    if (!unbuilt.length) return null
    if (!sub) for (const field of ['source', 'types', 'typings']) {
      const hit = typeof pkg[field] === 'string' ? exists(join(dir, pkg[field])) : null
      if (hit) return hit
    }
    for (const t of unbuilt) {
      const [top, ...rest] = normalize(t).split('/')
      if (!rest.length || top === 'src') continue
      const stem = rest.join('/')
      const ext = OUTPUT_EXTENSIONS.find(e => stem.endsWith(e))
      const hit = exists(join(dir, `src/${ext ? stem.slice(0, -ext.length) : stem}`))
      if (hit) return hit
    }
    return sub ? null : exists(join(dir, 'src/index'))
  }
  const unbuiltReason = (m, targets) =>
    `package ${m.name} names ${targets.map(t => join(m.dir, t)).join(' or ')}, which the commit does not hold, and nothing in the package shows the source it is built from`

  /* The nearest package.json above a file, which sets the imports field for it, as Node's package scope does. */
  const packageFiles = new Set(source.files.filter(f => (f === 'package.json' || f.endsWith('/package.json')) && !f.includes('node_modules/')))
  const packageJsons = new Map()
  function packageScope(from) {
    const parts = from.split('/')
    for (let i = parts.length - 1; i >= 0; i--) {
      const d = parts.slice(0, i).join('/')
      const path = d ? `${d}/package.json` : 'package.json'
      if (!packageFiles.has(path)) continue
      if (!packageJsons.has(path)) packageJsons.set(path, readJson(path))
      return { dir: d, pkg: packageJsons.get(path) }
    }
    return null
  }
  /* An import through package.json's imports field, as '#supports-color'. A target may be a path in the package or another import name. */
  function viaImportsField(from, spec, isRequire, seen = new Set()) {
    const scope = packageScope(from)
    const imports = scope?.pkg?.imports
    if (!imports || typeof imports !== 'object' || seen.has(spec)) return { missing: `${spec}: no package.json above ${from} lists it in imports` }
    seen.add(spec)
    const targets = conditionalTargets(imports, spec, conditionsOf(from, isRequire))
    if (targets === null) return { missing: `${spec}: the imports field of ${scope.dir ? `${scope.dir}/` : ''}package.json does not list it` }
    for (const t of targets) {
      if (t.startsWith('./')) { const hit = exists(join(scope.dir, t), from); if (hit) return { path: hit } }
      else if (t.startsWith('#')) { const r = viaImportsField(from, t, isRequire, seen); if (r.path) return r }
      else return resolve(from, t, isRequire) ?? { library: t }
    }
    return { missing: `${spec}: the imports field names ${targets.join(' or ')}, which the commit does not hold` }
  }

  /* ---------- tsconfig files ---------- */
  const configs = new Map()
  function readConfig(path, seen = new Set()) {
    if (configs.has(path)) return configs.get(path)
    if (seen.has(path) || !fileSet.has(path)) return null
    seen.add(path)
    const j = readJson(path)
    if (!j || typeof j !== 'object') return null
    const dir = dirOf(path)
    let base = null
    for (const ext of [j.extends].flat().filter(e => typeof e === 'string')) {
      const target = extendsPath(dir, ext)
      const b = target ? readConfig(target, seen) : null
      if (b) base = mergeConfigs(base, b)
    }
    const co = j.compilerOptions ?? {}
    const own = {
      path,
      dir,
      files: Array.isArray(j.files) ? j.files.map(f => join(dir, f)) : undefined,
      include: Array.isArray(j.include) ? j.include.map(p => join(dir, p)) : undefined,
      exclude: Array.isArray(j.exclude) ? j.exclude.map(p => join(dir, p)) : undefined,
      baseUrl: typeof co.baseUrl === 'string' ? join(dir, co.baseUrl) : undefined,
      paths: co.paths && typeof co.paths === 'object' ? { entries: co.paths, dir } : undefined,
    }
    const merged = mergeConfigs(base, own)
    merged.path = path
    merged.dir = dir
    configs.set(path, merged)
    return merged
  }
  function mergeConfigs(base, own) {
    if (!base) return { ...own }
    const out = { ...base }
    for (const k of ['files', 'include', 'exclude', 'baseUrl', 'paths']) if (own[k] !== undefined) out[k] = own[k]
    return out
  }
  function extendsPath(dir, ext) {
    if (ext.startsWith('.') || ext.startsWith('/')) {
      const p = join(dir, ext)
      return [p, `${p}.json`, `${p}/tsconfig.json`].find(c => fileSet.has(c)) ?? null
    }
    const parts = ext.split('/')
    const name = ext.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
    const m = member(name, dir)
    if (!m) return null
    const rest = ext.slice(name.length).replace(/^\//, '')
    const p = join(m.dir, rest || (typeof m.pkg.tsconfig === 'string' ? m.pkg.tsconfig : 'tsconfig.json'))
    return [p, `${p}.json`].find(c => fileSet.has(c)) ?? null
  }
  const configPaths = source.files.filter(f => CONFIG_FILE.test(f) && !f.includes('node_modules/'))
  for (const p of configPaths) readConfig(p)
  const tests = new Map()
  for (const c of configs.values()) {
    const include = c.include ?? (c.files ? [] : [c.dir === '' ? '**/*' : `${c.dir}/**/*`])
    const exclude = (c.exclude ?? DEFAULT_EXCLUDE.map(e => join(c.dir, e))).map(patternTest)
    const files = new Set(c.files ?? [])
    const inc = include.map(patternTest)
    tests.set(c.path, f => files.has(f) || (inc.some(t => t(f)) && !exclude.some(t => t(f))))
  }
  const sameDirOrder = (a, b) => Number(!a.endsWith('/tsconfig.json') && a !== 'tsconfig.json') - Number(!b.endsWith('/tsconfig.json') && b !== 'tsconfig.json') || byCodeUnit(a, b)
  const governs = new Map()
  /* The tsconfig whose rules apply to a file: the nearest one above it that includes it, then any that includes it, then the nearest one above it. */
  function governing(file) {
    if (governs.has(file)) return governs.get(file)
    const all = [...configs.keys()].sort(sameDirOrder)
    const above = all.filter(p => { const d = configs.get(p).dir; return d === '' || file.startsWith(`${d}/`) }).sort((a, b) => configs.get(b).dir.length - configs.get(a).dir.length || sameDirOrder(a, b))
    const pick = above.find(p => tests.get(p)(file)) ?? all.find(p => tests.get(p)(file)) ?? above[0]
    const c = pick ? configs.get(pick) : null
    governs.set(file, c)
    return c
  }

  function viaPaths(c, spec, from) {
    if (!c?.paths) return null
    const keys = Object.keys(c.paths.entries)
    let key = keys.find(k => k === spec)
    let star = ''
    if (key === undefined) {
      let best = -1
      for (const k of keys) {
        const at = k.indexOf('*')
        if (at < 0) continue
        const pre = k.slice(0, at), post = k.slice(at + 1)
        if (spec.length >= pre.length + post.length && spec.startsWith(pre) && spec.endsWith(post) && pre.length > best) { best = pre.length; key = k; star = spec.slice(pre.length, spec.length - post.length) }
      }
    }
    if (key === undefined) return null
    const base = c.baseUrl ?? c.paths.dir
    const targets = [c.paths.entries[key]].flat().filter(t => typeof t === 'string').map(t => join(base, t.replace('*', star)))
    for (const t of targets) { const hit = exists(t, from); if (hit) return { path: hit } }
    /* A target in a folder the commit holds is a file the code expects there. One elsewhere, such as node_modules, is an outside package. */
    return targets.length && dirs.has(dirOf(targets[0])) ? { path: targets[0], missing: true } : null
  }

  /* What a bare import names: { path } for a repo path, { missing } with the reason when the repository's own rules
     name code the commit does not hold, { library } for a # import whose target is an outside package, or null for an
     outside package. */
  function resolve(from, spec, isRequire = false) {
    if (spec.startsWith('#')) return viaImportsField(from, spec, isRequire)
    const c = governing(from)
    const p = viaPaths(c, spec, from)
    if (p) return p.path ? { path: p.path } : null
    if (typeof c?.baseUrl === 'string') { const hit = exists(join(c.baseUrl, spec), from); if (hit) return { path: hit } }
    const parts = spec.split('/')
    const name = spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
    const m = member(name, from)
    if (!m) return null
    const e = packageEntry(m, spec.slice(name.length), from, isRequire)
    if (e.reason) return { missing: `${spec}: ${e.reason}` }
    return { path: e.path ?? join(m.dir, spec.slice(name.length) || 'index') }
  }

  /* Folders and files the tsconfigs include, for a first scope: each pattern cut at its first ** or folder wildcard. A
     tsconfig that lists only files names entry points, not where the code is, so it adds nothing. */
  function includedRoots() {
    const out = new Set()
    for (const c of configs.values()) {
      const include = c.include ?? (c.files ? [] : [c.dir === '' ? '**/*' : `${c.dir}/**/*`])
      for (const pattern of include) for (const r of expandRoot(pattern)) out.add(r)
    }
    return [...out]
  }
  function expandRoot(pattern) {
    const parts = pattern.split('/')
    let bases = ['']
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]
      const lastPart = i === parts.length - 1
      if (part === '**') return bases.filter(b => dirs.has(b)).map(b => (b ? `${b}/` : ''))
      if (!/[*?]/.test(part)) {
        bases = bases.map(b => (b ? `${b}/${part}` : part))
        continue
      }
      const t = patternTest(part)
      if (lastPart) return source.files.filter(f => bases.includes(dirOf(f)) && t(f.split('/').pop()))
      bases = [...dirs].filter(d => bases.includes(dirOf(d)) && d !== '' && t(d.split('/').pop()))
    }
    return bases.flatMap(b => (fileSet.has(b) ? [b] : dirs.has(b) ? [b ? `${b}/` : ''] : []))
  }

  return { resolve, governing, includedRoots, members, configs, notRead }
}

/* The targets an exports field gives a subpath, in the order Node would try them. null when the package does not export it. */
function exportTargets(exp, sub, conditions) {
  const map = typeof exp === 'string' || Array.isArray(exp) || !Object.keys(exp).some(k => k.startsWith('.')) ? { '.': exp } : exp
  return conditionalTargets(map, sub, conditions)
}

/* The targets a map of subpaths or import names, as in exports or imports, gives a key, matching * patterns. */
function conditionalTargets(map, sub, conditions) {
  let value = map[sub]
  let star = null
  if (value === undefined) {
    let best = -1
    for (const k of Object.keys(map)) {
      const at = k.indexOf('*')
      if (at < 0) continue
      const pre = k.slice(0, at), post = k.slice(at + 1)
      if (sub.length >= pre.length + post.length && sub.startsWith(pre) && sub.endsWith(post) && pre.length > best) { best = pre.length; value = map[k]; star = sub.slice(pre.length, sub.length - post.length) }
    }
  }
  if (value === undefined) return null
  const out = []
  for (const pass of conditions) {
    ;(function collect(v) {
      if (typeof v === 'string') out.push(star === null ? v : v.replaceAll('*', star))
      else if (Array.isArray(v)) v.forEach(collect)
      else if (v && typeof v === 'object') for (const [condition, target] of Object.entries(v)) if (pass.includes(condition)) collect(target)
    })(value)
  }
  return [...new Set(out)]
}

/* The packages list of a pnpm-workspace.yaml, in block or flow style. */
function yamlPackages(text) {
  const lines = text.split('\n')
  const at = lines.findIndex(l => /^packages\s*:/.test(l))
  if (at < 0) return []
  const flow = lines[at].match(/^packages\s*:\s*\[(.*)\]/)
  const unquote = s => s.trim().replace(/^['"]|['"]$/g, '')
  if (flow) return flow[1].split(',').map(unquote).filter(Boolean)
  const out = []
  for (const l of lines.slice(at + 1)) {
    if (/^\S/.test(l)) break
    const m = l.match(/^\s*-\s*(.+?)\s*(#.*)?$/)
    if (m) out.push(unquote(m[1]))
  }
  return out
}
