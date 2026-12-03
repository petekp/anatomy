# Changelog

## 0.2.1

The package no longer carries a stray copy of TypeScript, so it is about 30 MB smaller to install. 0.2.0 included a `node_modules` folder of the adapter's that was on the machine that packed it. 0.2.1 packs only the files a clean checkout holds.

### Highlights

- The README no longer says you can click a file on the canvas. Only a module opens the columns view, and you open a file from there.
- The agent prompt now tells an agent that cannot keep `serve` running, such as `codex exec`, to give you the command to run yourself. Before, it reported an address that stopped answering when the agent's run ended. The agent also reports the port that `serve` printed.
- `check --help` says the last line starts "No check failed", as the README does. The line goes on, as in "No check failed, 53 passed, 1 note."

### Fixed

- `anatomy init` on a repository with no TypeScript or JavaScript now says so. It names the languages it found, says anatomy has no adapter for them, and points to the skill for writing one. Before, it said "No code file in the commit sits in a folder", which was wrong for a Python project.
- `anatomy init` and `build` now say when the repository has no commits, or when `--commit` names no commit. Before, `init` printed a Node stack trace that ended in "fatal: Needed a single revision".
- A wrong value in `adapter.settings`, such as `"extensions": "ts"`, now stops `build` with one line that names the field. `check` shows that line under its failed adapter run. Before, both printed a stack trace, and `build` ended with "Command failed".
- When `config.json`'s `packages` names a package that no file in scope belongs to, `build` now says so and says how to fix it. Before, it said the package "holds no file the adapter read", which was wrong when the scope left out files the package holds.
- `anatomy build` now lists each feature step that no link backs, as `<feature id>: <from> > <to>`, under its summary line, as the skill says it does.
- `anatomy check` with a `--data` file that does not exist now exits with 2, the code for a usage error, as `check --help` says. A failed check still exits with 1. `highlight`, `serve` and `export` also exit with 2 for a missing data file, config folder or repository, and each `--help` states its exit codes. Before, `serve` and `export` exited with 1 for a missing data file. A path outside the current folder, such as a missing `--data /tmp/x.json`, now prints in full instead of as `../../../tmp/x.json`.
- `anatomy check` no longer fails on three kinds of link the adapter draws from valid code. The first is a default import through a `package.json` `imports` key such as `#dep` whose target is a package name. The second is a program run through a variable that `programVariables` names, where the code never writes the program's name. The third is a `file api` call on a path held in a one-letter variable, as in `fs.readFileSync(p)`. The link's evidence now names the variable. A call on a path with one fixed name and no folder, as in `readFileSync('package.json')`, no longer gets a `value-not-fixed` entry in `unseen`, because the path has a fixed part.
- `anatomy check` now passes on the links that an `events` rule with `method` and `nameArg` draws. Their evidence now names the event, as `click` in `el.on('click', …)`. Before, it named the method, `on`, and `check` failed with "no evidence text names an item, the target file, a name the target is imported by, or the system".
- `anatomy check` now accepts a `require` of a folder, such as `require('./config')` for `config/index.js`. Before, it failed on such a link with "no evidence text names an item, the target file, a name the target is imported by, or the system", so `check` failed on a CommonJS package such as winston.
- An import or `require` from a JavaScript file now links to the JavaScript file when a declaration file sits beside it. `require('./config')` links to `config/index.js`, not `config/index.d.ts`.
- Node's file functions now draw a `file api` link when the file requires `fs`, as in `const fs = require('fs')` and then `fs.readFileSync(path)`. Before, that call drew an inferred `injected fs path` link, and `const { readFileSync } = require('fs')` drew none. `import fs from 'node:fs'` now draws `file api` too.
- A `child_process` function taken with `require` and given a program the code does not fix, as in `execFileSync(process.argv[0], args)`, now writes a `value-not-fixed` entry in `unseen`, as an imported one does.
- A CommonJS file now lists a name set on a function before `module.exports` takes the function. `function f() {}`, `f.x = 1` and then `module.exports = f` lists `default` and `x`.
- A `require` or import of a workspace package from a JavaScript file now links to the package's JavaScript entry. `require('lib')` links to `lib/index.js` when its `package.json` has `main: index.js` and `types: index.d.ts`. Before, it linked to `index.d.ts`. A `require` follows the `require` condition of `exports`, and an import the `import` condition.
- A root `tsconfig.json` with `baseUrl: "."` now resolves imports through `baseUrl`, as the TypeScript adapter's README says. Before, such an import drew no link and no `unseen` entry. A `baseUrl` in a tsconfig below the root, or a root `baseUrl` of `"./src"`, already worked.
- With `aliases` in the config, an import that no alias matches now resolves through tsconfig `paths` and workspace packages, as it does without `aliases`. A subpath of an alias that does not end in `/` is still `target-not-found`. Before, such an import, such as `@t/a` through `paths`, drew no link and no `unseen` entry.
- An import with a query, such as `~/styles.css?url`, now resolves without the query. An import of a CSS file in the repository is `target-out-of-scope`, as the adapter's README says. Before, it was `target-not-found`.
- A signature that names a module, such as `typeof import("src/lazy")`, now shows the path from the repository's root. Before, it showed the adapter's internal folder, `/anatomy-virtual/repo/`.
- `anatomy init` now leaves out of `include` a folder that a tsconfig includes but that holds no file in the commit, such as `apps/expo/.expo/types/`.
- The TypeScript adapter's README now lists the `engine` keys `stores`, `writes` and `process`, and the `events` keys `method`, `nameArg` and `via`. It also says exactly which file an import of `./y.js` links to when `y.d.ts` sits beside it.
- A path built with Node's `path` module now shows its folders and file name, however the file names the module. `import path from 'node:path'`, `const path = require('path')` and `const { join } = require('path')` now work as `import * as path` did, so files that write and read the same path get a `shared path` link. Before, each `path.join(…)` showed as `<path.join()>` with a `value-not-fixed` entry.
- `require('fs').readFileSync(…)` written inline now draws a `file api` link. `require('child_process').execFileSync(process.argv[0])` written inline now writes a `value-not-fixed` entry. Before, neither gave anything.
- Calls through `fs.promises` now draw `file api` links, whether the file writes `require('fs').promises`, `const { promises } = require('fs')` or `import { promises as fsp } from 'node:fs'`. Before, they drew inferred `injected fs path` links.
- `new URL('./worker.js', import.meta.url)` and its `.href` now name `worker.js` beside the file. A dynamic import of a bundle written that way links to the bundle's source, as `join(import.meta.dirname, 'worker.js')` does. Before, it gave `value-not-fixed`.
- `spawn('sh', ['-c', '"$0" pr view', 'gh'])` now links to the system that runs `gh`, as `Bun.spawn(['sh', '-c', '"$0" pr view', 'gh'])` does. Before, it gave `system-not-mapped` for `sh`.
- A `..` after a folder the code does not fix now stays in the path. From a bundle in `other/dist`, a folder that is not installed whole, `join(import.meta.dirname, '..', '..', 'outside.json')` is now `<dirname(installed other/dist)>/../outside.json`. Before, the unknown folder was dropped, and the path became `outside.json` with a `value-not-fixed` entry.
- A dynamic import or `require` of a name the code does not fix now writes one `unseen` entry, which names each value the name can take. Before, `import(process.env.M ?? '')` wrote two, and one had the empty detail "import ".

### Update

```
npx --yes @petepetrash/anatomy@latest build
npx --yes @petepetrash/anatomy@latest check
```

Build the data again before you check it, because the fixes change links and exports. The config and data formats are unchanged: `anatomy.codebase/0.4` and `anatomy.adapter/0.2`.

### Under the hood

- The TypeScript adapter is at version 0.6.5.
- `package.json` `files` excludes any `node_modules` folder.
- `npm run test-repos` also runs winston, a CommonJS package whose `lib/` files require a folder that holds both `index.js` and `index.d.ts`.
- `npm run test-repos` now fails when the packed file list holds a path under `node_modules/` or a file Git does not track, and names the paths.

## 0.2.0

anatomy now reads CommonJS, code at the repository root and more import styles. So Maps of JavaScript projects show many more files and links. After updating, check your `include` entries, then run `anatomy build` again before `anatomy check`.

### Highlights

- An `include` entry now matches only a whole file or folder name. An entry that names a file matches only that file. An entry that names a folder matches every path under it. An entry that is only part of a name no longer matches: `src/fo` matched `src/foo.ts` in 0.1.0, and now matches nothing. Write the full folder or file name.
- A config field of the wrong shape now stops `build` and `check` with an error that names it. This covers `.anatomy/config.json` and `.anatomy/descriptions.json`. The error is one line with the file, the field and the shape it needs, as in `.anatomy/config.json: include must be a list of strings, found "src/".` Before, such a field could crash them with a raw `TypeError`. A file that is not valid JSON is named too.
- anatomy now draws links for CommonJS and lists CommonJS exports. `require('./x')` and `import x = require('./x')` each draw a link. A CommonJS file lists its exports from `module.exports` and `exports.name`, and a link's items name the ones it takes.
- `anatomy init` now puts code files at the repository root in scope. A project whose code is only a root `index.js` gets a Map. 0.1.0 stopped on such a project with "No code file in the commit sits in a folder".
- More imports now reach the right file. These include imports through the `package.json` `imports` field, such as `#name`, and imports of `.d.ts` files. They also include imports of a workspace package whose `exports` point at unbuilt `dist/` output.
- `anatomy check` now builds the data again and compares it with yours. It runs the adapter afresh, builds from that run, and fails when the result differs from your data. It names the first field that differs. Data built by 0.1.0 fails this check, so run `anatomy build` again after updating.
- `anatomy check` now fails on path names that match no path. Each `pathNames` or `pathsPassedIn` entry in `.anatomy/descriptions.json` that matches no path in the data fails the check, which lists it. Remove or fix those entries.

### Also

- `anatomy init` gives the package `.`, the code at the repository root, a role from the root `package.json`, as it does for other packages.
- A count of one takes the singular in the output, as in "1 note" and "1 package".
- `anatomy check` with no data to check prints its one-line answer, without the usage text after it.
- `anatomy export` prints the output folder as you gave it.
- `anatomy init` leaves out tsd type tests, in `test-d/` folders and `.test-d.` files.
- `anatomy init` no longer takes its scope from a `tsconfig.json` that lists only `files`, which had left most of a project's code off the Map.
- Files at the repository root now sit in a package `.`, titled "top level". Before, `anatomy build` wrote data the schema rejected for such a file.
- `anatomy check` accepts evidence that names the other end by its package name, an `imports` key or a `tsconfig.json` `paths` key, as a default import's line does.
- `anatomy docs` lists the two new pages of the data format, `docs/codebase-document.md` and `docs/links.md`.

### Update

In your repository, build the data again with this version and check it. `@latest` makes npx fetch 0.2.0 even when it has 0.1.0 cached.

```
npx --yes @petepetrash/anatomy@latest build
npx --yes @petepetrash/anatomy@latest check
```

The config and data formats are unchanged: `anatomy.codebase/0.4` and `anatomy.adapter/0.2`.

<details>
<summary>Under the hood</summary>

- The TypeScript adapter is at version 0.6.0. Its README lists the new rules.
- The adapter reads `exports` and `module.exports` through parentheses and TypeScript wrappers such as `as` and `satisfies`, and names set with `||=`, `??=` and `&&=`.
- A `#name` import whose target is a library counts as an import of that library, so it matches a system's `imports`.
- A `require` call counts as CommonJS only when the file does not declare `require` itself.
- An `imports` or `paths` key counts as evidence only when its target leads to the linked file, and `paths` follows `tsconfig.json` `extends`.
- `anatomy check` runs the adapter under the Node that runs anatomy, not the first `node` on `PATH`.
- `anatomy check` says where two differing strings first differ.
- `docs/format.md` is split into `format.md`, `codebase-document.md` and `links.md`.
- `npm run test-repos` first packs the npm package, installs it and runs every command from it, so a file missing from the package fails CI. It then runs anatomy on nine public repositories at pinned commits, on each pull request that touches code or the Map files the package ships.

</details>
