#!/usr/bin/env node
// The TypeScript adapter: reads a repository at one commit and writes its adapter document (anatomy.adapter/0.2).
//
//   node adapters/typescript/adapter.mjs --repo <path> --commit <rev> --config <folder> --out <file>
//
// docs/adapter.md is the contract it follows, and README.md here lists its settings and rules.
import { writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'

import { readCommit } from './lib/read-commit.mjs'
import { readConfig } from './lib/settings.mjs'

const USAGE = 'Usage: node adapters/typescript/adapter.mjs --repo <path> --commit <rev> --config <folder> --out <file>'
const { values: args } = parseArgs({ options: { repo: { type: 'string' }, commit: { type: 'string' }, config: { type: 'string' }, out: { type: 'string' } } })
for (const k of ['repo', 'commit', 'config', 'out']) if (!args[k]) { console.error(`Missing --${k}. ${USAGE}`); process.exit(2) }

const doc = await readCommit({ repo: args.repo, commit: args.commit, config: readConfig(args.config) })
writeFileSync(args.out, `${JSON.stringify(doc, null, 1)}\n`)
