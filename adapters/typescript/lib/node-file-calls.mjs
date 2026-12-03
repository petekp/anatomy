// The names of Node's file system functions that read and that write, and the names a file calls Node's fs and
// child_process functions by, whether it imports or requires the module.

import { isRequireCall } from './call-imports.mjs'

export const FS_READS = new Set(['readFile', 'readFileSync', 'readdir', 'readdirSync', 'stat', 'statSync', 'lstat', 'lstatSync', 'existsSync', 'access', 'accessSync', 'watch', 'createReadStream', 'opendir', 'realpath', 'realpathSync'])
export const FS_WRITES = new Set(['writeFile', 'writeFileSync', 'appendFile', 'appendFileSync', 'rename', 'renameSync', 'mkdir', 'mkdirSync', 'rm', 'rmSync', 'unlink', 'unlinkSync', 'copyFile', 'copyFileSync', 'symlink', 'symlinkSync', 'chmod', 'chmodSync', 'utimes', 'utimesSync', 'createWriteStream', 'mkdtemp', 'mkdtempSync', 'rmdir', 'rmdirSync', 'truncate', 'cp', 'cpSync'])

const FS_MODULES = new Set(['fs', 'fs/promises', 'node:fs', 'node:fs/promises'])
const PROCESS_MODULES = new Set(['child_process', 'node:child_process'])

export function nodeModuleNames() {
  const fsNames = new Map()
  const fsNamespaces = new Set()
  const processNames = new Set()
  const processNamespaces = new Set()
  /** A name that holds the whole module, as import fs from 'fs' or const cp = require('child_process'). */
  function bindModule(spec, local) {
    if (FS_MODULES.has(spec)) fsNamespaces.add(local)
    if (PROCESS_MODULES.has(spec)) processNamespaces.add(local)
  }
  /** A name that holds one of the module's functions, as import { readFileSync } from 'fs'. */
  function bindFunction(spec, local, imported) {
    if (FS_MODULES.has(spec)) fsNames.set(local, imported)
    if (PROCESS_MODULES.has(spec)) processNames.add(local)
  }
  /** The names each require of a module named by a literal gives, anywhere in the file. */
  function bindRequires(sf, K, checker) {
    sf.forEachChild(function requires(n) {
      const call = n.kind === K.VariableDeclaration && n.initializer ? n.initializer : null
      const arg = call?.kind === K.CallExpression && isRequireCall(call, K, checker) ? call.arguments[0] : null
      const spec = arg && (arg.kind === K.StringLiteral || arg.kind === K.NoSubstitutionTemplateLiteral) ? arg.text : null
      if (spec !== null && n.name.kind === K.Identifier) bindModule(spec, n.name.text)
      if (spec !== null && n.name.kind === K.ObjectBindingPattern)
        for (const el of n.name.elements) if (!el.dotDotDotToken && el.name.kind === K.Identifier && (el.propertyName ?? el.name).kind === K.Identifier) bindFunction(spec, el.name.text, (el.propertyName ?? el.name).text)
      n.forEachChild(requires)
    })
  }
  /** The fs function a callee names, as readFileSync or fs.readFileSync, or null. */
  function fsFunction(callee) {
    return fsNames.get(callee) ?? (callee.includes('.') && fsNamespaces.has(callee.split('.')[0]) ? callee.split('.').pop() : null)
  }
  /** Whether a callee is a child_process function, as execFileSync or cp.execFileSync. */
  function isProcessFunction(callee) {
    return processNames.has(callee) || (callee.split('.').length === 2 && processNamespaces.has(callee.split('.')[0]))
  }
  return { bindModule, bindFunction, bindRequires, fsFunction, isProcessFunction }
}
