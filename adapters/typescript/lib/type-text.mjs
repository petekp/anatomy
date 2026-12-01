// A type as TypeScript prints it, for the signature of an export.

/* TypeScript's typeToString shortens long types unless it is given this flag. */
export const NO_TRUNCATION = 1

export function cleanType(s) {
  return s.replace(/import\("[^"]*"\)\./g, '')
}

export const typeText = (checker, type) => cleanType(checker.typeToString(type, undefined, NO_TRUNCATION))
