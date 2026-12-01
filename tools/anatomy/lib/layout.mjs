// Groups the files on the Map into packages and modules.
// A file's package is the nearest folder above it in the adapter's packages list, other than the root. A file with no
// such folder belongs to its top-level folder, and a file at the root to the package ".".
// A module is a folder. A folder of more than SPLIT_OVER files is split by file-name prefix: files that share a
// prefix such as "tab-" become their own module, and the rest stay in the folder's module.
// A module's title is its path inside the package, because names like "src" and "status-*" repeat across folders.
import { byCodeUnit } from './order.mjs'

const SPLIT_OVER = 20
const MIN_FAMILY = 3
const LEAD_SHARE = 0.6

const stemOf = path => path.split('/').pop().replace(/\.d\.ts$|\.[^./]+$/, '')
const dirOf = path => path.split('/').slice(0, -1).join('/') || '.'
const pathIn = (folder, name) => (folder === '.' ? name : `${folder}/${name}`)

/* The package each file belongs to, from the adapter's package folders. */
export function packageOfFile(packageFolders) {
  const packageDirs = new Set(packageFolders.filter(p => p !== '.'))
  return file => {
    const parts = file.split('/')
    for (let i = parts.length - 1; i >= 1; i--) {
      const dir = parts.slice(0, i).join('/')
      if (packageDirs.has(dir)) return dir
    }
    return parts.length > 1 ? parts[0] : '.'
  }
}

export function layout(files, packageFolders) {
  const packageOf = packageOfFile(packageFolders)

  const packages = new Map()
  for (const f of files) {
    const p = packageOf(f)
    if (!packages.has(p)) packages.set(p, new Map())
    const folders = packages.get(p)
    const d = dirOf(f)
    if (!folders.has(d)) folders.set(d, [])
    folders.get(d).push(f)
  }

  const modules = []
  const moduleOf = new Map()
  for (const [pkg, folders] of [...packages].sort((a, b) => byCodeUnit(a[0], b[0]))) {
    for (const [folder, inFolder] of [...folders].sort((a, b) => byCodeUnit(a[0], b[0]))) {
      const rel = folder === pkg ? '' : folder.slice(pkg.length + 1)
      const groups = inFolder.length > SPLIT_OVER ? split(inFolder) : { families: [], rest: inFolder }
      const folderTitle = (rel === '' ? 'top level' : rel) + (groups.families.length ? ' (other files)' : '')
      const familyTitle = prefix => (rel === '' ? '' : `${rel}/`) + `${prefix}*`
      if (groups.rest.length)
        modules.push({ id: rel === '' ? pathIn(folder, '(top level)') : folder, parent: pkg, folder, name: folderTitle, title: folderTitle, path: folder, grouping: 'folder', files: groups.rest })
      for (const fam of groups.families)
        modules.push({ id: pathIn(folder, `${fam.prefix}*`), parent: pkg, folder, name: familyTitle(fam.prefix), title: familyTitle(fam.prefix), path: pathIn(folder, `${fam.prefix}*`), grouping: 'prefix', files: fam.files })
    }
  }
  for (const m of modules) for (const f of m.files) moduleOf.set(f, m.id)
  return { packages: [...packages.keys()].sort(byCodeUnit), modules, moduleOf }
}

/* Families of files by prefix. When most files in the folder share a lead word, as "mod-" in hooks/mod, the
   families form on the word after it. A family still larger than SPLIT_OVER splits again on its next word. */
function split(files) {
  const firsts = new Map()
  for (const f of files) {
    const w = stemOf(f).split('-')[0]
    firsts.set(w, (firsts.get(w) ?? 0) + 1)
  }
  const [lead, leadCount] = [...firsts].sort((a, b) => b[1] - a[1] || byCodeUnit(a[0], b[0]))[0]
  const prefix = leadCount / files.length >= LEAD_SHARE ? `${lead}-` : ''
  return splitOn(files, prefix)
}

function splitOn(files, prefix) {
  const groups = new Map()
  const rest = []
  for (const f of files) {
    const stem = stemOf(f)
    if (!stem.startsWith(prefix) || stem.length === prefix.length) { rest.push(f); continue }
    const word = stem.slice(prefix.length).split('-')[0]
    if (!groups.has(word)) groups.set(word, [])
    groups.get(word).push(f)
  }
  const families = []
  for (const [word, members] of [...groups].sort((a, b) => byCodeUnit(a[0], b[0]))) {
    const famPrefix = `${prefix}${word}-`
    const prefixed = members.filter(f => stemOf(f) !== famPrefix.slice(0, -1))
    if (prefixed.length < MIN_FAMILY - 1 || members.length < MIN_FAMILY) { rest.push(...members); continue }
    if (members.length > SPLIT_OVER) {
      const inner = splitOn(members, famPrefix)
      families.push(...inner.families)
      if (inner.rest.length) families.push({ prefix: famPrefix, files: inner.rest })
    } else families.push({ prefix: famPrefix, files: members })
  }
  return { families, rest: rest.sort(byCodeUnit) }
}
