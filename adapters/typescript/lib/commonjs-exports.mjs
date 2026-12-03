// The exports of a CommonJS file: the names its top-level statements set on the object module.exports holds.

import { typeText } from './type-text.mjs'

/** The names a file exports, read from its top-level statements in order. Each statement may point module.exports at
    another object, as module.exports = { a, b }, or set a name on an object a variable holds, as exports.a = … or
    app.a = … after var app = module.exports = {}. A replacement drops the names set on the object before it. Only the
    object module.exports holds at the end counts. A file with import or export syntax lists nothing, and neither does
    a file that declares its own `module` or `exports`. An entry with a `node` gets its type from the compiler, and
    the others carry their own. */
export function commonJsExports({ K, checker, statements, declared }) {
  const isEsModule = statements.some(st => st.kind === K.ImportDeclaration || st.kind === K.ExportDeclaration || st.kind === K.ExportAssignment || (st.modifiers && [...st.modifiers].some(m => m.kind === K.ExportKeyword)))
  if (isEsModule) return []
  const objects = [new Map()]
  /* The object each name holds: 'exports', 'module.exports' and each variable set from them or from an object literal. */
  const holds = new Map()
  if (!declared.has('exports')) holds.set('exports', 0)
  if (!declared.has('module')) holds.set('module.exports', 0)
  const WRAPPERS = [K.ParenthesizedExpression, K.AsExpression, K.NonNullExpression, K.SatisfiesExpression, K.TypeAssertionExpression]
  const unwrap = n => { while (WRAPPERS.includes(n.kind)) n = n.expression; return n }
  const SETS = [K.EqualsToken, K.BarBarEqualsToken, K.QuestionQuestionEqualsToken, K.AmpersandAmpersandEqualsToken]
  const isFunction = v => v.kind === K.ArrowFunction || v.kind === K.FunctionExpression
  const kindOf = v => (isFunction(v) ? 'function' : v.kind === K.ClassExpression ? 'class' : v.kind === K.Identifier ? declared.get(v.text)?.kind ?? 'const' : 'const')
  const holder = node => {
    const n = unwrap(node)
    const parent = n.kind === K.PropertyAccessExpression ? unwrap(n.expression) : null
    return n.kind === K.Identifier ? n.text : parent?.kind === K.Identifier && parent.text === 'module' && n.name.text === 'exports' ? 'module.exports' : null
  }
  const objectOf = node => {
    const n = unwrap(node)
    const left = n.kind === K.BinaryExpression && (n.operatorToken.kind === K.BarBarToken || n.operatorToken.kind === K.QuestionQuestionToken) ? n.left : n
    return holds.get(holder(left))
  }
  /* Names set on a value the file declares before module.exports takes it, as f.x = 1 before module.exports = f. */
  const setBefore = new Map()
  const fresh = entries => objects.push(new Map(entries.map(e => [e.name, e]))) - 1

  for (const st of statements) {
    if (st.kind === K.ExpressionStatement) assign(unwrap(st.expression), null)
    else if (st.kind === K.VariableStatement) for (const d of st.declarationList.declarations) if (d.name.kind === K.Identifier && d.initializer && !['exports', 'module'].includes(d.name.text)) assign(unwrap(d.initializer), d.name.text)
  }
  return [...objects[holds.get('module.exports') ?? -1]?.values() ?? []]

  /* A chain of assignments, as a = b.c = value, from the right. A variable declared with it holds the value's object
     when the value is one the file can follow: an object literal, or an object a name already holds. */
  function assign(expression, declaredName) {
    const targets = []
    let value = expression
    while (value.kind === K.BinaryExpression && SETS.includes(value.operatorToken.kind)) {
      const left = unwrap(value.left)
      if (value.operatorToken.kind !== K.EqualsToken && holder(left) !== null) return
      targets.push(left)
      value = unwrap(value.right)
    }
    const heldObject = objectOf(value)
    const followable = heldObject !== undefined || value.kind === K.ObjectLiteralExpression
    if (!targets.length && !(declaredName && followable)) return
    const id = heldObject ?? fresh(value.kind === K.ObjectLiteralExpression ? objectKeys(value) : [defaultEntry(value), ...(setBefore.get(value.text)?.values() ?? [])])
    if (declaredName) holds.set(declaredName, id)
    if (value.kind === K.Identifier && heldObject === undefined && declared.has(value.text)) holds.set(value.text, id)
    for (const t of targets) {
      const key = holder(t)
      if (key !== null && (key === 'module.exports' || t.kind === K.Identifier)) holds.set(key, id)
      else if (t.kind === K.PropertyAccessExpression && holds.has(holder(t.expression))) objects[holds.get(holder(t.expression))].set(t.name.text, entryFor(t, value))
      else if (t.kind === K.PropertyAccessExpression && declared.has(holder(t.expression))) {
        const name = holder(t.expression)
        if (!setBefore.has(name)) setBefore.set(name, new Map())
        setBefore.get(name).set(t.name.text, entryFor(t, value))
      }
    }
  }

  function entryFor(target, value) {
    return { name: target.name.text, kind: kindOf(value), node: target.name, value: true }
  }

  function defaultEntry(value) {
    if (value.kind === K.Identifier) return { name: 'default', kind: 'local', local: value.text }
    const type = checker.getTypeAtLocation(value)
    const kind = kindOf(value)
    return { name: 'default', kind: kind === 'const' ? 'value' : kind, signature: type ? typeText(checker, type) : '' }
  }

  function objectKeys(literal) {
    const out = []
    for (const p of literal.properties) {
      if (!p.name || (p.name.kind !== K.Identifier && p.name.kind !== K.StringLiteral)) continue
      const callable = p.kind === K.MethodDeclaration || (p.kind === K.PropertyAssignment && isFunction(p.initializer))
      const kind = callable ? 'function' : p.kind === K.ShorthandPropertyAssignment ? declared.get(p.name.text)?.kind ?? 'const' : 'const'
      out.push({ name: p.name.text, kind, node: p.name, value: true })
    }
    return out
  }
}
