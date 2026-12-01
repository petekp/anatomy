import { counted } from './anatomy/lib/count.mjs'

// A JSON Schema validator for the keywords docs/anatomy.schema.json uses. validate checks a value against schema s, in
// which a $ref is resolved inside the root schema, and pushes one message for each place the value does not match.

function resolveRef(root, ref) {
  if (!ref.startsWith('#')) throw new Error('Only references inside the schema are supported: ' + ref)
  return ref.slice(2).split('/').filter(Boolean).reduce((node, key) => node[key.replaceAll('~1', '/').replaceAll('~0', '~')], root)
}
function typeOf(v) { return v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
export function validate(root, s, v, at, errors) {
  if (s === true) return
  if (s === false) { errors.push(at + ': no value is allowed here'); return }
  if (s.$ref) validate(root, resolveRef(root, s.$ref), v, at, errors)
  if (s.type) {
    const t = typeOf(v)
    const types = [].concat(s.type)
    if (!types.includes(t) && !(t === 'integer' && types.includes('number'))) { errors.push(at + ': expected ' + types.join(' or ') + ', found ' + t); return }
  }
  if ('const' in s && !same(s.const, v)) errors.push(at + ': must be ' + JSON.stringify(s.const))
  if (s.enum && !s.enum.some(e => same(e, v))) errors.push(at + ': must be one of ' + s.enum.map(e => JSON.stringify(e)).join(', ') + ', found ' + JSON.stringify(v))
  if (typeof v === 'string') {
    if (s.minLength !== undefined && [...v].length < s.minLength) errors.push(at + ': must not be empty')
    if (s.pattern && !new RegExp(s.pattern, 'u').test(v)) errors.push(at + ': ' + JSON.stringify(v) + ' does not match ' + s.pattern)
  }
  if (typeof v === 'number' && s.minimum !== undefined && v < s.minimum) errors.push(at + ': must be at least ' + s.minimum)
  if (Array.isArray(v)) {
    if (s.minItems !== undefined && v.length < s.minItems) errors.push(at + ': needs at least ' + counted(s.minItems, 'item'))
    if (s.maxItems !== undefined && v.length > s.maxItems) errors.push(at + ': holds more than ' + counted(s.maxItems, 'item'))
    if (s.uniqueItems && new Set(v.map(x => JSON.stringify(x))).size !== v.length) errors.push(at + ': items repeat')
    if (s.items) v.forEach((x, i) => validate(root, s.items, x, at + '/' + i, errors))
  }
  if (typeOf(v) === 'object') {
    for (const k of s.required ?? []) if (!(k in v)) errors.push(at + ': missing ' + k)
    for (const [k, x] of Object.entries(v)) {
      if (s.properties && k in s.properties) validate(root, s.properties[k], x, at + '/' + k, errors)
      else if (s.additionalProperties === false) errors.push(at + ': unknown field ' + k)
      else if (typeof s.additionalProperties === 'object') validate(root, s.additionalProperties, x, at + '/' + k, errors)
    }
  }
  for (const sub of s.allOf ?? []) validate(root, sub, v, at, errors)
  if (s.anyOf && !s.anyOf.some(sub => { const e = []; validate(root, sub, v, at, e); return !e.length })) errors.push(at + ': matches none of the allowed forms')
  if (s.if) {
    const e = []
    validate(root, s.if, v, at, e)
    if (!e.length && s.then) validate(root, s.then, v, at, errors)
    if (e.length && s.else) validate(root, s.else, v, at, errors)
  }
}
