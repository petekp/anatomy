// The exports of a CommonJS file: the names its top-level statements set on module.exports or exports.

import { typeText } from './type-text.mjs'

/** The names a file sets with statements at its top level, as module.exports = { a, b }, module.exports = fn,
    exports.a = … and module.exports.a = …. A name the file declares itself, such as a local `exports`, is not the
    module's. An entry with a `node` gets its type from the compiler, and the others carry their own. */
export function commonJsExports({ K, checker, statements, declared }) {
  const found = []
  const isName = (n, name) => n.kind === K.Identifier && n.text === name && !declared.has(name)
  const isModuleExports = n => n.kind === K.PropertyAccessExpression && isName(n.expression, 'module') && n.name.text === 'exports'
  const isExportsObject = n => isName(n, 'exports') || isModuleExports(n)
  const isFunction = v => v.kind === K.ArrowFunction || v.kind === K.FunctionExpression
  const kindOf = v => (isFunction(v) ? 'function' : v.kind === K.ClassExpression ? 'class' : 'const')
  for (const st of statements) {
    if (st.kind !== K.ExpressionStatement) continue
    const targets = []
    let value = st.expression
    while (value.kind === K.BinaryExpression && value.operatorToken.kind === K.EqualsToken) { targets.push(value.left); value = value.right }
    const keepsExports = value.kind === K.BinaryExpression && (value.operatorToken.kind === K.BarBarToken || value.operatorToken.kind === K.QuestionQuestionToken) && isExportsObject(value.left)
    for (const t of keepsExports ? [] : targets) {
      if (isModuleExports(t)) {
        if (value.kind === K.ObjectLiteralExpression) found.push(...objectKeys(value))
        else if (value.kind === K.Identifier) found.push({ name: 'default', kind: 'local', local: value.text })
        else {
          const type = checker.getTypeAtLocation(value)
          const kind = kindOf(value)
          found.push({ name: 'default', kind: kind === 'const' ? 'value' : kind, signature: type ? typeText(checker, type) : '' })
        }
      } else if (t.kind === K.PropertyAccessExpression && isExportsObject(t.expression)) found.push({ name: t.name.text, kind: kindOf(value), node: t.name, value: true })
    }
  }
  return found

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
