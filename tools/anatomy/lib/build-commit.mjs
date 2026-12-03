// Runs the config's adapter on one commit and builds the codebase document from its output.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { adapterMessage } from './adapter-error.mjs'
import { build } from './build.mjs'
import { checkConfigShape, checkDescriptionsShape, readJsonFile } from './config-shape.mjs'
import { gitCommit } from './git.mjs'

/* The folder that holds tools/ and adapters/. An adapter command runs from here. */
export const ANATOMY_ROOT = fileURLToPath(new URL('../../../', import.meta.url))

/* Both files, each checked for the shape of its fields. Throws an Error that names the file, the field and the shape it needs. */
export function readConfigFolder(folder) {
  const configPath = join(folder, 'config.json')
  const config = readJsonFile(configPath)
  checkConfigShape(config, configPath)
  const descPath = join(folder, 'descriptions.json')
  const descriptions = existsSync(descPath) ? readJsonFile(descPath) : {}
  checkDescriptionsShape(descriptions, descPath)
  return { config, descriptions }
}

/* Runs adapter.command with {repo}, {commit}, {config} and {out} replaced, and no shell. Returns the adapter document. */
export function runAdapter({ repo, commit, configFolder, config, out }) {
  const command = config.adapter?.command
  if (!Array.isArray(command) || !command.length || !command.every(a => typeof a === 'string')) throw new Error('config.json needs adapter.command, a list of strings.')
  const values = { repo, commit, config: configFolder, out }
  const argv = command.map(a => a.replace(/\{(repo|commit|config|out)\}/g, (_, k) => values[k]))
  if (argv[0] === 'node') argv[0] = process.execPath
  const run = spawnSync(argv[0], argv.slice(1), { cwd: ANATOMY_ROOT, encoding: 'utf8', stdio: ['ignore', 'inherit', 'pipe'] })
  if (run.error) throw new Error(`The adapter could not start: ${run.error.message}`)
  if (run.status !== 0) throw new Error(adapterMessage(run.stderr) || `The adapter stopped with ${run.signal ?? 'exit code ' + run.status} and wrote no message.`)
  process.stderr.write(run.stderr)
  return JSON.parse(readFileSync(out, 'utf8'))
}

/* The codebase document anatomy build makes from an adapter document, at the commit it read. The checker calls it on a
   fresh run of the adapter. */
export function buildDocument({ repo, configFolder, adapterDoc }) {
  const { config, descriptions } = readConfigFolder(resolve(configFolder))
  return build({ adapterDoc, config, descriptions, git: gitCommit(resolve(repo), adapterDoc.commit) })
}

/* The bytes anatomy build writes for a codebase document. */
export const documentText = doc => `${JSON.stringify(doc, null, 1)}\n`

/* The codebase document for one commit. adapterOut keeps the adapter document at that path. features: false leaves out
   the features, as for an older commit that lacks files a feature names. */
export function buildCommit({ repo, commit, configFolder, adapterOut, features = true }) {
  const repoPath = resolve(repo)
  const folder = resolve(configFolder)
  const { config, descriptions } = readConfigFolder(folder)
  const git = gitCommit(repoPath, commit)
  const temp = adapterOut ? null : mkdtempSync(join(tmpdir(), 'anatomy-'))
  try {
    const out = adapterOut ? resolve(adapterOut) : join(temp, 'adapter.json')
    const adapterDoc = runAdapter({ repo: repoPath, commit: git.commit, configFolder: folder, config, out })
    return { doc: build({ adapterDoc, config, descriptions: features ? descriptions : { ...descriptions, features: [] }, git }), adapterDoc }
  } finally {
    if (temp) rmSync(temp, { recursive: true, force: true })
  }
}
