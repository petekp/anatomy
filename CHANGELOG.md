# Changelog

## 0.2.1

The package no longer carries a stray copy of TypeScript, so it is about 30 MB smaller to install. 0.2.0 included a `node_modules` folder of the adapter's that was on the machine that packed it. 0.2.1 packs the same 73 files as a clean checkout.

### Highlights

- The README no longer says you can click a file on the canvas. Only a module opens the columns view, and you open a file from there.
- The agent prompt now tells an agent that cannot keep `serve` running, such as `codex exec`, to give you the command to run yourself. Before, it reported an address that stopped answering when the agent's run ended. The agent also reports the port that `serve` printed.
- `check --help` says the last line starts "No check failed", as the README does. The line goes on, as in "No check failed, 53 passed, 1 note."

### Fixed

- `anatomy init` on a repository with no TypeScript or JavaScript now says so. It names the languages it found, says anatomy has no adapter for them, and points to the skill for writing one. Before, it said "No code file in the commit sits in a folder", which was wrong for a Python project.
- `anatomy init` and `build` now say when the repository has no commits, or when `--commit` names no commit. Before, `init` printed a Node stack trace that ended in "fatal: Needed a single revision".
- A wrong value in `adapter.settings`, such as `"extensions": "ts"`, now stops `build` with one line that names the field. `check` shows that line under its failed adapter run. Before, both printed a stack trace, and `build` ended with "Command failed".
- `anatomy build` now lists each feature step that no link backs, as `<feature id>: <from> > <to>`, under its summary line, as the skill says it does.
- `anatomy check` with a `--data` file that does not exist now exits with 2, the code for a usage error, as `check --help` says. A failed check still exits with 1. `highlight`, `serve` and `export` also exit with 2 for a missing data file, config folder or repository, and each `--help` states its exit codes.
- `anatomy check` now accepts a `require` of a folder, such as `require('./config')` for `config/index.js`. Before, it failed on such a link with "no evidence text names an item, the target file, a name the target is imported by, or the system", so `check` failed on a CommonJS package such as winston.
- An import or `require` from a JavaScript file now links to the JavaScript file when a declaration file sits beside it. `require('./config')` links to `config/index.js`, not `config/index.d.ts`.
- Node's file functions now draw a `file api` link when the file requires `fs`, as in `const fs = require('fs')` and then `fs.readFileSync(path)`. Before, that call drew an inferred `injected fs path` link, and `const { readFileSync } = require('fs')` drew none. `import fs from 'node:fs'` now draws `file api` too.
- A `child_process` function taken with `require` and given a program the code does not fix, as in `execFileSync(process.argv[0], args)`, now writes a `value-not-fixed` entry in `unseen`, as an imported one does.
- A CommonJS file now lists a name set on a function before `module.exports` takes the function. `function f() {}`, `f.x = 1` and then `module.exports = f` lists `default` and `x`.

### Update

```
npx --yes @petepetrash/anatomy@latest build
npx --yes @petepetrash/anatomy@latest check
```

Build the data again before you check it, because the fixes change links and exports. The config and data formats are unchanged: `anatomy.codebase/0.4` and `anatomy.adapter/0.2`.

### Under the hood

- The TypeScript adapter is at version 0.6.1.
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
