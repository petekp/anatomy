# The anatomy command

`anatomy` sets anatomy up on a Git repository, builds the [codebase document](../../docs/codebase-document.md) the Map draws, and serves or exports the Map. The npm package `@petepetrash/anatomy` installs it, and `npx --yes @petepetrash/anatomy <command>` runs it without installing it. In a clone of this repository, run it as `node tools/anatomy/anatomy.mjs <command>` after `npm ci` at the root.

`anatomy --help` lists the commands, and `anatomy <command> --help` gives each one's options.

| Command | What it does |
| --- | --- |
| `init` | Writes a first `config.json` from the repository's files at one commit. It stops if `config.json` exists. |
| `build` | Runs the config's adapter on one commit and writes the codebase document and the same data as a script. |
| `check` | Checks the document against the schema, the config and the repository, and runs the adapter again to compare. |
| `highlight` | Writes the signature colors beside the document. |
| `serve` | Serves the Map of the document on this machine, at http://127.0.0.1:4173/. |
| `export` | Writes a folder that shows the Map, for any static host. |
| `docs` | Prints where the skill and the contract docs are in the installed package. |

## Where it reads and writes

Each command reads the repository through Git only and never opens its working files. `lib/locations.mjs` holds where everything else lives:

- `--repo` defaults to the Git repository that holds the current folder, and `--commit` to `HEAD`. A repository with no commits has no `HEAD`, so `init` and `build` stop and say so.
- Each command exits with 0 when it finished, 1 when it failed and 2 for a usage error: a wrong option, or a repository, config folder, data file or commit it was told to read that does not exist. `check` exits with 1 when a check failed. Each `--help` says so.
- `--config` defaults to `.anatomy/` in the repository. It holds `config.json` and, optionally, `descriptions.json`. Commit both with the code.
- The document defaults to `.anatomy/data/<name>.json`, where `<name>` is `config.json`'s `name`. `build --out` and the other commands' `--data` name another file.
- Beside a document `X.json`, `build` writes `X.js`, a script that sets `window.ANATOMY_DATA`. `highlight` writes `X-highlight.js`. The Map loads both with script tags.
- When `build` writes the default document, it puts a `.gitignore` in `.anatomy/data/` that ignores the whole folder. So Git never lists the built data.

anatomy finds its own files, the adapter, the Map and the docs, from where it is installed. It writes nothing inside its own package.

## anatomy build

```
anatomy build [--repo <path>] [--commit <rev>] [--config <folder>] [--out <file.json>] [--js <file.js>] [--adapter-out <file.json>]
```

- `--js` defaults to the document's path with `.js` in place of `.json`.
- `--adapter-out` keeps the adapter document. Without it, the adapter writes into a temporary folder that the build deletes.
- When the adapter fails, `build` prints the message the adapter wrote, without a stack trace, and exits with 1.
- After its summary line, `build` lists each feature step that no link backs, from `extraction.unbackedSteps`.

The build runs `adapter.command` from `config.json` with no shell, from the package's own folder, the one that holds `tools/` and `adapters/`. So `adapters/typescript/adapter.mjs` in a command names the TypeScript adapter that ships with anatomy. The build puts the repository, the full commit id, the config folder and the output file in place of `{repo}`, `{commit}`, `{config}` and `{out}`.

It then merges three inputs:

- The adapter document gives the files, their exports and languages, the packages and the links with their evidence.
- The config folder gives the scope, roles, systems, entries, descriptions, features and path names.
- Git gives the commit date, each file's line count and blob size, and each file's history: the last commit that changed it and the number of commits in the 90 days before the commit's date.

The build reads the repository with `git rev-parse`, `git ls-tree`, `git show`, `git cat-file` and `git log`. It reads the `origin` remote's address with `git remote get-url`, for `repo.remote`, and removes any user name or password from it.

Two builds with the same inputs write identical bytes. The inputs are the commit, the config folder, the adapter document and the `origin` address. Every list is sorted by code unit, never by locale, and no field holds the time of the run.

## anatomy check

`anatomy check` runs `tools/check.mjs`, which imports its other parts from `tools/check-*.mjs`, with the defaults above. With no `--adapter`, it also runs the config's `adapter.command` twice, at the commit the data was built from. It runs the build on that output and compares the result with the data byte for byte. The adapter runs under the same Node as anatomy when `adapter.command` starts with `node`. [Checking an adapter](../../docs/adapter.md#checking-an-adapter) lists what the checker confirms.

## anatomy serve

`anatomy serve` serves the Map of one document over HTTP on this machine, at http://127.0.0.1:4173/. The Map's scripts are ES modules, which browsers do not load from a page opened from disk. `--port <n>` picks another port. The page and the data scripts are read again on each request, so a rebuild shows on reload.

In a clone of this repository, `node tools/anatomy/anatomy.mjs serve` with no options serves `prototypes/map-inbox/` itself, at http://127.0.0.1:4173/map.html. Add `?repo=<name>` to draw `data/<name>.js` there.

## anatomy export

```
anatomy export [--repo <path>] [--config <folder>] [--data <file.json>] --out <folder>
```

`--out` is a new or empty folder. The folder holds `index.html`, `map.js`, `shared/` and the document's data scripts, and nothing else. `index.html` is `map.html` with the data scripts in place of `load-data.js`. Its title names the repository, and its description is the repository's `tagline`. The folder needs no build step and no server code. To preview it, serve it with any static server, such as `npx serve <folder>`.

anatomy.pete.design shows anatomy's own Map. Vercel builds it with `node tools/anatomy/anatomy.mjs export --data prototypes/map-inbox/data/anatomy.json --out dist`, from `vercel.json`.

`lib/` has these parts:

- `adapter-error.mjs` takes the message out of a failed adapter run's stderr, without Node's stack trace.
- `build-commit.mjs` runs the adapter and the build for one commit. The Map's `tools/since.mjs` calls it for a baseline commit.
- `build.mjs` checks the adapter document and builds the codebase document.
- `config-shape.mjs` reads `config.json` and `descriptions.json`, and stops with one line that names the file and the field when a field has the wrong shape.
- `count.mjs` writes a count with its noun in the singular or the plural.
- `git.mjs` reads the commit, the blob sizes and texts, and the history.
- `layout.mjs` groups files into packages and modules, as [Nodes](../../docs/codebase-document.md#nodes) describes.
- `not-shown.mjs` builds `repo.notShown`.
- `order.mjs` holds the code-unit comparison.
- `path-pattern.mjs` turns a `pathNames` or `pathsPassedIn` entry into a pattern. The build and the checker both match paths with it.
- `locations.mjs` says where a repository's config folder and built data live.
- `highlight.mjs` writes the signature colors for `anatomy highlight`, with shiki.
- `serve.mjs` serves a folder over HTTP for `anatomy serve`.
- `export.mjs` builds the Map's page for one document, and writes the static folder for `anatomy export`.
