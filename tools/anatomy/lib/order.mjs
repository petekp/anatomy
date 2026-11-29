/** Code-unit order, as JavaScript's < compares strings. Never the locale's order. */
export const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
