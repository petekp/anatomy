// Where anatomy keeps a repository's config folder and the data it builds from it. Every command's defaults come from
// here.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const CONFIG_FOLDER = '.anatomy'
const DATA_FOLDER = 'data'

export const configFolderOf = (repo) => join(repo, CONFIG_FOLDER)
export const CONFIG_FOLDER_DEFAULT = CONFIG_FOLDER + '/ in the repository'

/* The codebase document a build writes by default, in the config folder's data folder. */
export const documentPathOf = (configFolder, name) => join(configFolder, DATA_FOLDER, name + '.json')

/* The data folder holds a .gitignore that ignores everything in it, itself too, so Git never lists the built data. */
export function makeDataFolder(documentPath) {
  const folder = dirname(documentPath)
  mkdirSync(folder, { recursive: true })
  const ignore = join(folder, '.gitignore')
  if (!existsSync(ignore)) writeFileSync(ignore, '*\n')
}

/* The scripts beside a codebase document X.json that the Map loads: X.js, X-highlight.js and X-since.js. */
export function scriptPathOf(documentPath, suffix = '') {
  if (!documentPath.endsWith('.json')) throw new Error(`${documentPath} must end in .json, so the Map's scripts can sit beside it.`)
  return documentPath.slice(0, -'.json'.length) + suffix + '.js'
}
