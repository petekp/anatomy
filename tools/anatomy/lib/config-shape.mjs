// Reads config.json and descriptions.json, and stops with one line when a field has the wrong shape, so no later step
// fails on a raw TypeError. docs/anatomy.schema.json's config holds the full rules for config.json, which anatomy check applies.
import { readFileSync } from 'node:fs'
import { relative } from 'node:path'

const STRING = 'a string'
const list = of => ({ list: of })
const map = of => ({ map: of })
const object = fields => ({ object: fields })

const STRINGS = list(STRING)
const CONFIG = {
  include: STRINGS, exclude: STRINGS, generated: STRINGS, notVisible: STRINGS,
  entries: map(STRING),
  packages: map(object({ role: STRING, title: STRING })),
  systems: map(object({ kind: STRING, name: STRING, location: STRING, imports: STRINGS, programs: STRINGS })),
}
const DESCRIPTIONS = {
  by: STRING, note: STRING,
  repo: object({ intro: STRING, summary: STRING }),
  titles: map(STRING), nodes: map(STRING), notShown: map(STRING),
  features: list(object({ id: STRING, name: STRING, summary: STRING, steps: list({ pair: STRING }) })),
  pathNames: list(object({ name: STRING, paths: STRINGS })),
  pathsPassedIn: STRINGS,
}

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const shown = v => { const s = JSON.stringify(v); return s.length > 40 ? s.slice(0, 37) + '...' : s }

/* The first place in value that does not match shape, as "<place> must be <shape>, found <value>", or null. */
function mismatch(value, shape, at) {
  const wrong = what => `${at} must be ${what}, found ${shown(value)}`
  if (shape === STRING) return typeof value === 'string' ? null : wrong(STRING)
  if (shape.list) {
    if (!Array.isArray(value)) return wrong(shape.list === STRING ? 'a list of strings' : 'a list')
    for (const [i, x] of value.entries()) { const m = mismatch(x, shape.list, `${at}[${i}]`); if (m) return m }
  } else if (shape.pair) {
    if (!Array.isArray(value) || value.length !== 2) return wrong('a list of two strings')
    for (const [i, x] of value.entries()) { const m = mismatch(x, shape.pair, `${at}[${i}]`); if (m) return m }
  } else if (shape.map) {
    if (!isObject(value)) return wrong(shape.map === STRING ? 'an object whose values are strings' : 'an object')
    for (const [k, x] of Object.entries(value)) { const m = mismatch(x, shape.map, `${at}.${k}`); if (m) return m }
  } else {
    if (!isObject(value)) return wrong('an object')
    for (const [k, s] of Object.entries(shape.object)) if (k in value) { const m = mismatch(value[k], s, `${at}.${k}`); if (m) return m }
  }
  return null
}

/* A path as a person types it: relative to the current folder when it is inside it, and otherwise as the full path. */
export function shownPath(path) {
  const inside = relative(process.cwd(), path)
  return inside === '' ? '.' : inside.startsWith('..') ? path : inside
}

/* Parses a JSON file, and names the file when it is not valid JSON. */
export function readJsonFile(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch (err) {
    if (err instanceof SyntaxError) throw new Error(`${shownPath(path)} is not valid JSON: ${err.message}`)
    throw err
  }
}

/* Throws an Error that names the file, the field and the shape the field needs. */
export function checkShape(value, fields, path) {
  const file = shownPath(path)
  if (!isObject(value)) throw new Error(`${file} must hold an object, found ${shown(value)}.`)
  for (const [k, shape] of Object.entries(fields)) {
    if (!(k in value)) continue
    const m = mismatch(value[k], shape, k)
    if (m) throw new Error(`${file}: ${m}.`)
  }
}

export const checkConfigShape = (config, path) => checkShape(config, CONFIG, path)
export const checkDescriptionsShape = (descriptions, path) => checkShape(descriptions, DESCRIPTIONS, path)
