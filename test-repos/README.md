# Test repositories

`npm run test-repos` runs two scripts in turn. `check-package.mjs` checks the npm package first, as [The npm package](#the-npm-package) says. Then `run.mjs` runs anatomy on public TypeScript and JavaScript repositories, each at a pinned commit, with no hand-written config. It shows whether anatomy works on repositories it was not written for, and when a known failure gets fixed.

```
npm run test-repos
```

For each repository in `repos.json`, it clones the pinned commit, runs `anatomy init`, `build` and `check`, and compares the built Map with what the list expects. `check` builds the Map again and compares the bytes, so a run also shows that `build` writes the same data each time. It prints one line per repository and exits with 0 when every one gives its expected result, and 1 otherwise. The same run happens in CI, under Node 22 and 26, on pull requests to `main` that touch `adapters/`, `tools/`, `docs/anatomy.schema.json`, `test-repos/`, `package.json`, `package-lock.json`, `prototypes/map-inbox/map.html`, `prototypes/map-inbox/map.js`, `prototypes/map-inbox/shared/` or `.github/workflows/test-repos.yml`.

`node test-repos/run.mjs` runs only the repositories, and takes these options:

- `--only <name,name>` runs only the repositories with these names.
- `--cache <folder>` puts the clones and runs elsewhere. The default is `.scratch/test-repos/`, which Git ignores.

The cache holds `clones/<name>/`, a shallow clone of the one pinned commit, with no working files, because anatomy reads the commit through Git. A clone already at its commit is reused. To run from a clean cache, delete the folder first. `runs/<name>/` holds the config `init` wrote, the built data and a log for each step, and `results.json` holds the last run's results, for the repositories that run chose.

To run the repositories under Node 22, with npm's cache inside `.scratch/`:

```
npm_config_cache=.scratch/npm-cache npx --yes -p node@22 node test-repos/run.mjs
```

## The npm package

`check-package.mjs` checks that the package npm would publish holds every file anatomy loads. `npm run check-package` runs it alone.

```
npm run check-package
```

It runs `npm pack` and fails when the packed file list holds a path under any `node_modules/` folder or a file Git does not track. It installs the tarball into a new temporary folder, and runs the installed `anatomy` from there. It runs `--version`, `--help`, each command's `--help` and `docs`, and checks that each path `docs` prints exists. It writes a small Git repository of three TypeScript files, and runs `init`, `build`, `check` and `highlight` in it. Then it runs `export` and `serve`, and follows the Map's page through every script, stylesheet and import, in the exported folder and from the server. It prints one line per step and exits with 0 when every step passes, and 1 otherwise. It deletes the temporary folder, unless `--keep` is given.

The install takes its packages from npm's cache when it can, so it needs the network only on a machine that has not installed them.

## repos.json

Each entry has these fields:

- `name` names the repository's folders in the cache. `anatomy init` names the config after the folder.
- `url` and `commit` are the GitHub repository and the full commit id.
- `shape` says what the repository tests, such as a workspace or an import alias.
- `pass` is what a sound Map of it has. `minFiles` is the least number of files on the Map. `links` lists links the Map must have, from file to file, and `noLinks` lists links it must not have. A link may list `items`, names the link must carry and the file it points to must export. `exports` lists files and the export `names` each must list. `roles` lists packages and the `role` each must have. A file named in `links`, `noLinks` or `exports` must be a file on the Map, and a `names` or `items` list must not be empty. The run fails an entry that breaks either rule, because it would check nothing. Each says in `shows` which statement in the code gives it. `maxUnseen` caps the number of `unseen` entries of a kind, such as `target-not-found`.
- `expect` is `pass` or `fail`. A repository passes when `init`, `build` and `check` exit with 0 and the Map meets `pass`.
- A known failure has `expect: "fail"`, `knownFailure`, which says what anatomy gets wrong, and `failsAt`. `failsAt` is the first step that exits with an error, such as `check`, or `map` when every step succeeds and the Map does not meet `pass`. The run matches the list only when it fails at that point. So the run reports a known failure that anatomy has fixed, or one that now fails at another step. It does not compare why a step failed. When a step fails after `build`, the run still lists what the Map misses, so a fix to that step can show the next failure.

To add a repository, choose one with a shape the list does not cover. Read its code at the commit, and write its `pass` before you run anatomy on it, from imports you have read. Commit the entry before the first run, so the history shows the expectation came first. When the run disagrees, check the code again before changing the entry. If anatomy is wrong, keep the entry, and mark it a known failure.
