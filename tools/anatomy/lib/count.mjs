/* A count with its noun: counted(1, 'file') is "1 file", counted(2, 'file') is "2 files", and counted(2, 'entry', 'entries') is "2 entries". */
export const counted = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`

/* The verb that agrees with a count of n: "is" for 1 and "are" otherwise. */
export const are = n => (n === 1 ? 'is' : 'are')
