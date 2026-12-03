# Working on anatomy

anatomy draws a map of a codebase from one Git commit. [README.md](README.md) says what it does for a user. [docs/README.md](docs/README.md) says what anatomy, an adapter and a config each own.

## Layout

- `tools/anatomy/` is the `anatomy` command, the package's `bin`. [Its README](tools/anatomy/README.md) lists each command and where it reads and writes.
- `tools/check.mjs` is the checker that `anatomy check` runs. It imports its other parts from `tools/check-*.mjs`.
- `adapters/typescript/` is the TypeScript and JavaScript adapter. Its `derive-config.mjs` is what `anatomy init` runs.
- `docs/` holds the data format, the JSON Schema, the adapter contract and the skill. They ship in the npm package.
- `configs/` holds the hand-written configs of the Maps this repository shows: anatomy itself, Inbox and Munari.
- `prototypes/map-inbox/` is the Map page. Its `data/` folder holds the built data the page and anatomy.pete.design draw.
- `test-repos/` is a set of public repositories that anatomy runs on with no hand-written config. Its `check-package.mjs` checks the npm package.

## Setup

anatomy needs Git and Node 22 or later, and is tested on Node 22 and 26. Run `npm ci` at the root once. There is no build step: run the command as `node tools/anatomy/anatomy.mjs <command>`.

## Checking a change

The repository has no unit tests. These two commands show that a change is sound. Run both after any change to `adapters/`, `tools/`, `docs/anatomy.schema.json`, `package.json`, or the Map files the npm package ships: `prototypes/map-inbox/map.html`, `map.js` and `shared/`.

```
node tools/anatomy/anatomy.mjs check --repo . --config configs/anatomy --data prototypes/map-inbox/data/anatomy.json
npm run test-repos
```

- The first checks anatomy's own committed data against the schema and the repository. It fails on each `pathNames` or `pathsPassedIn` entry in `configs/anatomy/descriptions.json` that matches no path in the data. It also runs the adapter again on the data's commit, runs `anatomy build` on that output, and compares the result with the committed data byte for byte. So it fails when the data is out of date, and names the first field that differs. It passes when its last line says "No check failed" and it exits with 0. Rebuild the data after any change to code on anatomy's own Map, as the next section says.
- The second first checks the npm package. It packs the package, installs it into a temporary folder, and runs every command of the installed anatomy on a small Git repository. It fails when the package misses a file that a command or the Map's page loads. Then it runs `init`, `build` and `check` on each repository in `test-repos/repos.json`, at a pinned commit, and compares each result with what the list expects. It exits with 0 when the package check passes and every repository gives its expected result. The first run clones the repositories, and takes about two minutes. It also runs in CI, under Node 22 and 26, on pull requests to `main` that touch `adapters/`, `tools/`, `docs/anatomy.schema.json`, `test-repos/`, `package.json`, `package-lock.json`, `prototypes/map-inbox/map.html`, `prototypes/map-inbox/map.js`, `prototypes/map-inbox/shared/` or `.github/workflows/test-repos.yml`. [test-repos/README.md](test-repos/README.md) says how to read and extend it.

For a change to the Map page, [its README](prototypes/map-inbox/README.md) describes the design it must keep.

## Rules

- Rebuild anatomy's own Map data last, in a commit of its own, whenever a change touches `adapters/typescript/`, `tools/`, `prototypes/map-inbox/` or `configs/anatomy/`. Commit the code first, then run these from the root, with that commit's hash:

  ```
  node tools/anatomy/anatomy.mjs build --repo . --commit <hash> --config configs/anatomy --out prototypes/map-inbox/data/anatomy.json --js prototypes/map-inbox/data/anatomy.js
  node tools/anatomy/anatomy.mjs highlight --data prototypes/map-inbox/data/anatomy.json
  ```

  Commit what changed in `prototypes/map-inbox/data/` with the message "anatomy's own Map data, built at <hash>". The data leaves out its own folder, so it can describe the commit just before it. If you rebase, rebuild afterward, so the hash names a commit on the branch. [DATA.md](prototypes/map-inbox/DATA.md) says how to rebuild the Inbox and Munari data.
- A push to `main` deploys anatomy.pete.design, through Vercel and `vercel.json`. Work on a branch and open a pull request.
- Change the docs with the behavior. A field goes in the schema and in [docs/format.md](docs/format.md) or a page it links to, [docs/codebase-document.md](docs/codebase-document.md) or [docs/links.md](docs/links.md). Any change to the fields raises the schema version. A rule of the adapter contract goes in [docs/adapter.md](docs/adapter.md), and an adapter's rule or setting goes in its README.
- An adapter writes the same bytes for the same inputs. [The adapter contract](docs/adapter.md#same-inputs-same-bytes) lists what that rules out, and `anatomy check` tests it.
- Change `VERSION` in `adapters/typescript/lib/read-commit.mjs` whenever a change to the adapter can change its output. The adapter writes it into every document, so the version tells a reader which adapter built the data.
- The maintainer sets the version in `package.json` and publishes to npm.
