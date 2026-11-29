// The TypeScript adapter's view of a config folder: the scope and systems from config.json, and its own settings from
// adapter.settings. README.md documents each setting.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { byCodeUnit } from './evidence.mjs'
import { CODE_EXTENSIONS } from './scope.mjs'

const SETTINGS = {
  extensions: 'array', aliases: 'object', generatedFrom: 'object', entrySources: 'array', installedFolders: 'array',
  programVariables: 'object', engine: 'object', events: 'array', commands: 'array', filePrograms: 'object',
  hookManifests: 'array', eventStreams: 'array',
}

export function readConfig(folder) {
  return JSON.parse(readFileSync(join(folder, 'config.json'), 'utf8'))
}

export function viewOf(config) {
  const settings = config.adapter?.settings ?? {}
  for (const [key, value] of Object.entries(settings)) {
    if (!(key in SETTINGS)) throw new Error(`config.json sets adapter.settings.${key}, which the TypeScript adapter does not know. Its README lists the settings.`)
    const type = Array.isArray(value) ? 'array' : typeof value
    if (type !== SETTINGS[key]) throw new Error(`config.json sets adapter.settings.${key} to a value of type ${type}, where the TypeScript adapter needs an ${SETTINGS[key]}.`)
  }
  const generated = config.generated ?? []
  for (const path of Object.keys(settings.generatedFrom ?? {})) if (!generated.includes(path)) throw new Error(`adapter.settings.generatedFrom names ${path}, which config.json's generated does not list.`)
  const systems = config.systems ?? {}
  const stores = Object.keys(systems).filter(id => systems[id].files).sort(byCodeUnit)
  if (stores.length !== 1) throw new Error(`config.json must mark exactly one system with files: true, where reads and writes of files go. It marks ${stores.length}.`)
  const imports = {}
  const programs = {}
  for (const id of Object.keys(systems).sort(byCodeUnit)) {
    for (const name of systems[id].imports ?? []) imports[name] = id
    for (const name of systems[id].programs ?? []) programs[name] = id
  }
  return {
    include: config.include,
    exclude: config.exclude ?? [],
    extensions: settings.extensions ?? CODE_EXTENSIONS,
    aliases: settings.aliases,
    generated: Object.fromEntries(generated.map(path => [path, { from: settings.generatedFrom?.[path] ?? null }])),
    entrySources: settings.entrySources ?? [],
    installedFolders: settings.installedFolders ?? [],
    hookManifests: settings.hookManifests ?? [],
    eventStreams: settings.eventStreams ?? [],
    systems: {
      files: stores[0], imports, programs, nodes: systems,
      programVariables: settings.programVariables ?? {}, engine: settings.engine, events: settings.events ?? [],
      commands: settings.commands ?? [], filePrograms: settings.filePrograms ?? {},
    },
  }
}
