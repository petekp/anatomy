// The imports a call makes while the program runs: import(x), and CommonJS require(x).

import { display, repoPathOf } from './resolve.mjs'

/** Records the import a call makes when it is import(…) or require(…). The helpers are scanFile's own. */
export function importCall(call, helpers) {
  const { K, literal, addImport } = helpers
  const args = [...call.arguments]
  if (call.expression.kind === K.ImportKeyword) {
    if (literal(args[0]) !== null) addImport(literal(args[0]), [], { dynamic: true }, call)
    else if (args[0]) dynamicImport(args[0], call, helpers)
  }
  if (isRequireCall(call, K, helpers.ctx.checker)) requireCall(call, args[0], helpers)
}

/** Whether a call is CommonJS require(x): a call of require, with one argument, where the file does not declare require. */
export function isRequireCall(call, K, checker) {
  return call.expression.kind === K.Identifier && call.expression.text === 'require' && [...call.arguments].length === 1 && !declaredInFile(call.expression, checker)
}

function declaredInFile(id, checker) {
  let file = id
  while (file.parent) file = file.parent
  let symbol = null
  try {
    symbol = checker.getSymbolAtLocation([id])[0] ?? null
  } catch {
    symbol = null
  }
  return (symbol?.declarations ?? []).some(d => d.path === file.fileName)
}

/* import(url) with a URL the code builds: the file it names, when a build writes that file from a source file in scope. */
function dynamicImport(arg, call, { ctx, out, ev, unseen, pathCandidates }) {
  const missed = []
  for (const v of ctx.resolver.resolve(arg)) {
    const path = repoPathOf(v)
    const built = path ? ctx.buildOutputs.byOutput.get(path) : undefined
    const target = path && (built ?? (ctx.inScope.has(path) ? path : null))
    const evidence = [ev(call, pathCandidates([v], display(v))), built ? ctx.buildOutputs.lineOf.get(path) : null].filter(Boolean)
    if (target) out.imports.push({ to: target, items: [], typeOnly: false, reexport: false, dynamic: true, inferred: true, url: display(v), evidence })
    else missed.push(v)
  }
  notFixed('import', arg, missed, { ctx, unseen, call })
}

/* One unseen entry for a module name the code does not fix, naming each value it can take. An empty name is no module. */
function notFixed(verb, arg, values, { ctx, unseen, call }) {
  const shown = values.filter(v => v !== '').map(display)
  if (values.length) unseen('value-not-fixed', call, `${verb} ${shown.length ? shown.join(' or ') : ctx.resolver.text(arg)}`)
}

/* A require of a literal name. A destructuring or a property access on the result names the items. A require whose
   result is used whole takes '*', and one run only for its effect takes none. */
function requireCall(call, arg, { K, ctx, ev, unseen, literal, addImport }) {
  const spec = literal(arg)
  if (spec === null) return notFixed('require', arg, ctx.resolver.resolve(arg), { ctx, unseen, call })
  const same = (a, b) => a.pos === b.pos && a.end === b.end && a.kind === b.kind
  const parent = call.parent
  let items = ['*']
  let node = call
  if (parent.kind === K.ExpressionStatement) items = []
  else if (parent.kind === K.PropertyAccessExpression && same(parent.expression, call)) { items = [parent.name.text]; node = parent }
  else if (parent.kind === K.VariableDeclaration && parent.initializer && same(parent.initializer, call) && parent.name.kind === K.ObjectBindingPattern) {
    const elements = [...parent.name.elements]
    const named = elements.filter(el => !el.dotDotDotToken && (el.propertyName ?? el.name).kind === K.Identifier)
    items = named.map(el => (el.propertyName ?? el.name).text)
    if (named.length < elements.length) items.push('*')
    node = parent
  }
  const evidence = items.length ? items.map(i => ({ item: i, ...ev(node, i === '*' ? [spec] : [i]) })) : [ev(node, [spec])]
  addImport(spec, items, { evidence, require: true }, node)
}
