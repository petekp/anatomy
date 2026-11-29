# anatomy build, anatomy serve and anatomy export

`anatomy build` runs a config's adapter on one commit and builds the [codebase document](../../docs/format.md#the-codebase-document) the Map draws, schema `anatomy.codebase/0.4`.

```
node tools/anatomy/anatomy.mjs build --repo <path> --commit <rev> --config <folder> --out <document.json> [--js <document.js>] [--adapter-out <adapter.json>]
```

- `--config` is the config folder, such as `configs/inbox`. It holds `config.json` and, optionally, `descriptions.json`.
- `--js` also writes the document as a script that sets `window.ANATOMY_DATA`, which the Map loads with a script tag.
- `--adapter-out` keeps the adapter document. Without it, the adapter writes into a temporary folder that the build deletes.

The build runs `adapter.command` from `config.json` with no shell, from the folder that holds `tools/` and `adapters/`. It puts the repository, the full commit id, the config folder and the output file in place of `{repo}`, `{commit}`, `{config}` and `{out}`.

It then merges three inputs:

- The adapter document gives the files, their exports and languages, the packages and the links with their evidence.
- The config folder gives the scope, roles, systems, entries, descriptions, features and path names.
- Git gives the commit date, each file's line count and blob size, and each file's history: the last commit that changed it and the number of commits in the 90 days before the commit's date.

The build reads the repository with `git rev-parse`, `git ls-tree`, `git show`, `git cat-file` and `git log`. It reads the `origin` remote's address with `git remote get-url`, for `repo.remote`, and removes any user name or password from it.

Two builds with the same inputs write identical bytes. The inputs are the commit, the config folder, the adapter document and the `origin` address. Every list is sorted by code unit, never by locale, and no field holds the time of the run.

`lib/` has these parts:

- `build-commit.mjs` runs the adapter and the build for one commit. The Map's `tools/since.mjs` calls it for a baseline commit.
- `build.mjs` checks the adapter document and builds the codebase document.
- `git.mjs` reads the commit, the blob sizes and texts, and the history.
- `layout.mjs` groups files into packages and modules, as [Nodes](../../docs/format.md#nodes) describes.
- `not-shown.mjs` builds `repo.notShown`.
- `order.mjs` holds the code-unit comparison.
- `serve.mjs` serves a folder over HTTP for `anatomy serve`.
- `export.mjs` writes the static folder for `anatomy export`.

`anatomy serve` serves the Map in `prototypes/map-inbox/` over HTTP on this machine, at http://127.0.0.1:4173/map.html. The Map's scripts are ES modules, which browsers do not load from a page opened from disk. `--port <n>` picks another port.

```
node tools/anatomy/anatomy.mjs serve [--port <n>]
```

`anatomy export` writes a static folder that shows one repository's Map, for any static host, such as Vercel or GitHub Pages.

```
node tools/anatomy/anatomy.mjs export --data <name> --out <folder>
```

- `--data` names the repository's data in `prototypes/map-inbox/data/`, such as `anatomy` for `data/anatomy.js`. Build it with `anatomy build --js`, and its signature colors with `npm run highlight -- <name>`, first.
- `--out` is a new or empty folder.

The folder holds `index.html`, `map.js`, `shared/` and that repository's data scripts, and nothing else. `index.html` is `map.html` with the repository's data scripts in place of `load-data.js`, so it shows that Map with no `?repo=`. Its title names the repository, and its description is the repository's `tagline`. The folder needs no build step and no server code. To preview it, serve it with any static server, such as `npx serve <folder>`.

To check a document it built, run `node tools/check.mjs --data <document.json> --repo <path> --config <folder>`.
