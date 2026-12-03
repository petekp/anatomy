// Node's file system functions that read and that write, and the Node module and export an expression names, whether
// the file imports the module, requires it, or takes a function from it.

import { isRequireCall } from './call-imports.mjs'

export const FS_READS = new Set(['readFile', 'readFileSync', 'readdir', 'readdirSync', 'stat', 'statSync', 'lstat', 'lstatSync', 'existsSync', 'access', 'accessSync', 'watch', 'createReadStream', 'opendir', 'realpath', 'realpathSync'])
export const FS_WRITES = new Set(['writeFile', 'writeFileSync', 'appendFile', 'appendFileSync', 'rename', 'renameSync', 'mkdir', 'mkdirSync', 'rm', 'rmSync', 'unlink', 'unlinkSync', 'copyFile', 'copyFileSync', 'symlink', 'symlinkSync', 'chmod', 'chmodSync', 'utimes', 'utimesSync', 'createWriteStream', 'mkdtemp', 'mkdtempSync', 'rmdir', 'rmdirSync', 'truncate', 'cp', 'cpSync'])

/* The modules the adapter follows, by each name they are imported by. fs/promises has the functions of fs, so it is fs. */
const MODULES = new Map(['fs', 'fs/promises', 'child_process', 'path', 'url', 'os'].flatMap(m => [m, `node:${m}`].map(name => [name, m.replace('/promises', '')])))
const WHOLE = '*'

/** Which Node module and export an expression names, as { module, name }, with name '*' for the module itself. */
export function nodeBuiltins(K, checker) {
  const files = new Map()
  const moduleOf = n => (n && (n.kind === K.StringLiteral || n.kind === K.NoSubstitutionTemplateLiteral) ? MODULES.get(n.text) ?? null : null)
  /* fs.promises holds the functions of fs, so it stands for fs itself. */
  const member = (module, name) => ({ module, name: module === 'fs' && name === 'promises' ? WHOLE : name })
  function of(expr, names = namesIn(fileOf(expr))) {
    if (expr.kind === K.ParenthesizedExpression) return of(expr.expression, names)
    if (expr.kind === K.Identifier) return names.get(expr.text) ?? null
    if (expr.kind === K.CallExpression && isRequireCall(expr, K, checker)) {
      const module = moduleOf(expr.arguments[0])
      return module && { module, name: WHOLE }
    }
    if (expr.kind !== K.PropertyAccessExpression) return null
    const object = of(expr.expression, names)
    return object && object.name === WHOLE ? member(object.module, expr.name.text) : null
  }
  /* The names a file gives the modules and their exports: by import, by import = require, and by a declaration
     anywhere in the file whose value is one, as const { join } = require('path') or const fsp = require('fs').promises. */
  function namesIn(sf) {
    if (files.has(sf)) return files.get(sf)
    const names = new Map()
    files.set(sf, names)
    for (const st of sf.statements) {
      if (st.kind === K.ImportEqualsDeclaration && st.moduleReference.kind === K.ExternalModuleReference) {
        const module = moduleOf(st.moduleReference.expression)
        if (module) names.set(st.name.text, { module, name: WHOLE })
      }
      const module = st.kind === K.ImportDeclaration && st.importClause ? moduleOf(st.moduleSpecifier) : null
      if (!module) continue
      const { name, namedBindings } = st.importClause
      if (name) names.set(name.text, { module, name: WHOLE })
      if (namedBindings?.kind === K.NamespaceImport) names.set(namedBindings.name.text, { module, name: WHOLE })
      else if (namedBindings) for (const el of namedBindings.elements) names.set(el.name.text, member(module, (el.propertyName ?? el.name).text))
    }
    sf.forEachChild(function declarations(n) {
      const value = n.kind === K.VariableDeclaration && n.initializer ? of(n.initializer, names) : null
      if (value && n.name.kind === K.Identifier) names.set(n.name.text, value)
      if (value?.name === WHOLE && n.name.kind === K.ObjectBindingPattern)
        for (const el of n.name.elements) {
          const key = el.propertyName ?? el.name
          if (!el.dotDotDotToken && el.name.kind === K.Identifier && key.kind === K.Identifier) names.set(el.name.text, member(value.module, key.text))
        }
      n.forEachChild(declarations)
    })
    return names
  }
  return { of }
}

function fileOf(n) {
  while (n.parent) n = n.parent
  return n
}
