// Small helpers the checks share: code-unit order, the keys that name a link or an unseen entry, and short lists of problems.
const SHOWN = 12
const SEP = '\x00'
const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
/* The index of the first item not after the one before it, so a repeat counts too, or -1. */
export function firstUnsorted(list, key) {
  for (let i = 1; i < list.length; i++) if (byCodeUnit(key(list[i - 1]), key(list[i])) >= 0) return i
  return -1
}
export const isSystem = id => /^(ext|store):/.test(id)
export const linkKey = e => [e.from, e.to, e.kind, e.via, e.typeOnly ? 't' : ''].join(SEP)
export const unseenKey = x => [x.kind, x.path ?? '', String(x.line ?? 0).padStart(9, '0'), x.detail].join(SEP)
export const shownKey = k => k.split(SEP).filter(Boolean).join(' > ')
export function listed(items) { return items.slice(0, SHOWN).concat(items.length > SHOWN ? ['and ' + (items.length - SHOWN) + ' more'] : []) }
export function setDiff(a, b) { const B = new Set(b); return [...new Set(a)].filter(x => !B.has(x)) }
export const dirOf = path => path.split('/').slice(0, -1).join('/') || '.'
