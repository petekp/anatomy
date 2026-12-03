// A type as TypeScript prints it, for the signature of an export.

/* The folder the compiler reads the repository from. */
export const VIRTUAL_ROOT = '/anatomy-virtual/repo'

/* TypeScript's typeToString shortens long types unless it is given this flag. */
export const NO_TRUNCATION = 1

/* A type from another module prints as import("<path>").Name, and typeof a module as import("<path>"). The name is
   kept alone, and a module's path is written from the repository's root. */
export function cleanType(s) {
  return s.replace(/import\("[^"]*"\)\./g, '').replaceAll(`import("${VIRTUAL_ROOT}/`, 'import("')
}

export const typeText = (checker, type) => cleanType(checker.typeToString(type, undefined, NO_TRUNCATION))
