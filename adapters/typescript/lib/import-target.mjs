// Resolves the module name an import statement gives to what it names: a file in scope, a system, an outside library,
// or an unseen entry that says why it names nothing the adapter can read.

import { candidatesFrom } from './import-rules.mjs'

/* A config's aliases name paths in the repo: a workspace package's name, or a path alias. A key that ends in "/" stands for
   every path under it. A config with no aliases follows the repo's own rules instead: the paths and baseUrl of the tsconfig
   that governs the importing file, then the workspace packages' names and exports. */
export function resolveImport(ctx, from, spec, lineAt) {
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
  const systemOf = name => systems[Object.keys(systems).sort((a, b) => b.length - a.length).find(k => name === k || name.startsWith(`${k}/`) || (k.endsWith('*') && name.startsWith(k.slice(0, -1))))]
  if (!spec.startsWith('.') && !spec.startsWith('/')) {
    if (systemOf(spec)) return { kind: 'system', system: systemOf(spec) }
    const own = aliases ? null : ctx.rules.resolve(from, spec)
    if (own === null) return { kind: 'library', name: spec }
    if (own.library) return systemOf(own.library) ? { kind: 'system', system: systemOf(own.library) } : { kind: 'library', name: own.library }
    if (own.missing) {
      ctx.unseen.push({ kind: 'target-not-found', path: from, line: lineAt(), detail: own.missing })
      return { kind: 'unresolved' }
    }
    return resolvePath(ctx, from, [], own.path, spec, lineAt)
  }
  return resolvePath(ctx, from, from.split('/').slice(0, -1), spec, spec, lineAt)
}

function resolvePath(ctx, from, base, path, spec, lineAt) {
  for (const part of path.split('/')) {
    if (part === '.' || part === '') continue
    if (part === '..') base.pop()
    else base.push(part)
  }
  const candidates = candidatesFrom(from, base.join('/'))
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
