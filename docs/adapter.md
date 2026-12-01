# The adapter contract

An adapter turns one language's code into an [adapter document](format.md#the-adapter-document). It is a program that an agent writes once for a language. It reads a repository at one commit and writes the files, exports and links it finds there. anatomy does the rest: modules, Git history, descriptions and the checks on features.

An adapter holds no judgement about one repository. What a repository's packages are for, which outside systems it talks to, and what its files do all live in the config. The same adapter, given another repository and its config, must work unchanged.

## Inputs and output

An adapter takes four arguments:

```
<adapter> --repo <path> --commit <rev> --config <folder> --out <file>
```

- `--repo` is the repository's folder.
- `--commit` is any name Git accepts for a commit. The adapter writes the commit's full id in `commit`.
- `--config` is the [config folder](#the-config-folder).
- `--out` is the file to write. The adapter writes nothing else, and nothing inside the repository.

The adapter exits with 0 when it wrote a document, even one with `unseen` entries. It exits with another code, and writes no document, when it cannot read the repository, the commit, the config or its language tool. It also fails when a build fails as a whole, because a document from no build would claim the code has no links. It fails on a setting in `adapter.settings` that it does not know.

## Same inputs, same bytes

Two runs with the same inputs must write identical bytes. The inputs are the commit, the config folder, the adapter's own version, and the versions of the language tools it runs. `adapter.tools` records those versions. The since diff, `prototypes/map-inbox/tools/since.mjs`, depends on this, and the checker tests it.

So an adapter follows these rules:

- Write no time, date, random value, process id, host name, user name or environment variable.
- Write no absolute path. Every path is relative to the repository root.
- Sort every list as [Order and bytes](format.md#order-and-bytes) says.
- Leave nothing to the order of a hash map, a folder listing or tasks that finish in parallel.
- Take the build's settings from the commit and the config only. A committed `go.work` counts. When the commit has none, build each module on its own, as `GOWORK=off` does. The user's environment, such as `GOFLAGS`, `GOWORK` or a global Xcode setting, does not count.
- Use the dependencies the commit vendors, such as a Go `vendor/` folder. Keep that folder out of scope with `exclude`.
- Start each run with no build folder, build cache or index from an earlier run. A cache of downloaded dependencies may be reused, because the lock files fix what it holds.
- Fetch over the network only dependencies that the repository's lock files pin, such as `go.sum` or `Package.resolved`. Fail when one cannot be fetched.

## The config folder

The config folder holds two files that an agent writes and commits with the repository's code. It is `.anatomy/` in the repository. anatomy also keeps the configs of the repositories it shows in `configs/`, such as `configs/inbox/`. For a repository with no config, `anatomy init` writes a first `config.json` from the repository's own files, with the TypeScript adapter's rules.

`config.json` holds the agent's judgement about the repository. `$defs/config` in [the schema](anatomy.schema.json) defines it:

```json
{
  "name": "inbox",
  "title": "Inbox",
  "tagline": "One place for what an agent session needs from you.",
  "url": "https://github.com/example/inbox",
  "include": ["core/", "hooks/mod/"],
  "exclude": ["/dist/", ".test."],
  "generated": ["types/index.d.ts"],
  "packages": { "core": { "role": "shared" } },
  "systems": {
    "ext:github": { "kind": "external", "name": "GitHub CLI", "location": "Outside system", "programs": ["gh"] },
    "ext:react": { "kind": "external", "name": "React", "location": "Library", "imports": ["react", "react-dom"] },
    "store:files": { "kind": "store", "name": "Files on this machine", "location": "On the user's machine", "files": true }
  },
  "entries": { "hooks/compare-page/script.js": "Inlined into hooks/compare-page.html by scripts/build-compare-page.mjs." },
  "notVisible": ["Herdr's calls into a View's methods, which the commit's types do not show."],
  "adapter": {
    "command": ["node", "adapters/typescript/adapter.mjs", "--repo", "{repo}", "--commit", "{commit}", "--config", "{config}", "--out", "{out}"],
    "settings": {}
  }
}
```

- `tagline` is optional: one short line on what the product is, which the Map's header shows beside `title`.
- `note` is optional: a short sentence the header shows after the tagline. Use it to say something a visitor needs about this Map, such as that it shows the tool's own code.
- `url` is optional: the repository's web page, such as `https://github.com/owner/repo`. The Map's header links to it. It holds no user name or password.
- `include` lists files and folders. An entry that names a file matches only that file. An entry that names a folder matches every path under it, and may end in `/`.
- `exclude` lists text. A file is out of scope when `/` followed by its path contains any of it, such as `/dist/`, `.test.` or `_test.go`. So `/tools/` also matches a `tools` folder at the root.
- `generated` lists files a script builds. They are out of scope. When the adapter knows which files one is built from, it links the generated file's importers to those files. Such a link has `via: generated` and is not `inferred`: the importer's statement names the generated file, and the config names its sources. Its evidence is the import line.
- `packages` gives a package its `role`, and an optional `title`. Each key must be a package the codebase document has: a folder the adapter reports, a top-level folder, or `.` for files at the root, as [Nodes](codebase-document.md#nodes) says.
- `systems` defines every data store and outside system a link can name. Each has a `kind` (`store` or `external`), a `name` and a `location`. `imports` lists the library names that reach it, where a trailing `*` matches any rest. `programs` lists the programs that reach it. `files: true` marks the store that reads and writes of local files go to. The TypeScript adapter needs exactly one system with `files: true`, and stops when the config marks none or more than one.
- `entries` names files that something loads in a way the code cannot show, each with its reason.
- `notVisible` says, in sentences, what the code at the commit cannot show.
- `adapter.command` is the program and its arguments. anatomy runs it with no shell, from its own installed folder, and puts the values in place of `{repo}`, `{commit}`, `{config}` and `{out}`. When the program is `node`, anatomy runs the Node that runs anatomy, not the first `node` on `PATH`. So `adapters/typescript/adapter.mjs` names the TypeScript adapter that ships with anatomy, and another adapter needs an absolute path. A config is code that anatomy runs, so anatomy asks before it runs the command in a repository the person did not write.
- `adapter.settings` holds what the adapter needs to know about this repository that its language tool cannot find, such as import aliases, build tags or the target platform. The adapter's README documents each setting. A setting describes the repository. It never patches the adapter's result for one file.

A small `descriptions.json` looks like this. Its keys are node ids from the codebase document, which `anatomy build` writes:

```json
{
  "by": "agent",
  "note": "Written by an agent from reading the code at one commit.",
  "repo": { "intro": "One line on what the product is.", "summary": "A few sentences on how its parts fit together." },
  "titles": { "src/(top level)": "Entry points" },
  "nodes": {
    "src": "The library's source.",
    "src/(top level)": "The files each entry point exports from.",
    "src/vanilla.ts": "Creates a store that holds state and notifies its listeners."
  },
  "features": [
    { "id": "feature:create-store", "name": "Create a store", "summary": "A React hook made from a vanilla store.", "steps": [["src/react.ts", "src/vanilla.ts"]] }
  ]
}
```

`descriptions.json` holds text an agent wrote: `by` and `note`, `repo.intro` and `repo.summary`, `titles` and `nodes` (each keyed by node id), `features`, `pathNames` and `pathsPassedIn`, which name the paths the code reads and writes, and `notShown`, which says why the Map leaves out each folder, keyed by the folder's path. [Nodes](codebase-document.md#nodes) describes how anatomy matches them. Each feature is `{ "id", "name", "summary", "steps": [[from, to], …] }`. Its `id` starts with `feature:` and holds only lower-case letters, digits and hyphens, as in `feature:read-state`. The checker rejects any other id. anatomy merges this file on every build, so an adapter never reads it.
## Reading the code

An adapter reads the commit in one of three ways, and names the way in `source`.

### `git`

The adapter lists files with `git ls-tree -r -z <commit>` and reads each with `git cat-file blob` or `git show <commit>:<path>`. It never opens the repository's working files. A language tool that wants a file system gets one built from these reads, as the TypeScript adapter's compiler does. Use this way when the language tool can parse files given as text.

### `checkout`

The adapter writes the commit's files into a new temporary folder outside the repository and runs its tool there. It deletes the folder when done. Use this way when the tool must read real files, as `go list` does.

Write each file from `git ls-tree -r -z` and `git cat-file blob`. Do not use `git archive`, because it applies `.gitattributes`: it drops files marked `export-ignore`, rewrites `export-subst` text and can change line ends. On a volume that ignores case, two paths that differ only in case cannot both be written. Report both as `file-not-read`.

Never run the tool in the repository's own folder. It may hold uncommitted changes, ignored files and old build output, none of which is the commit.

### `build`

Some languages give links only after a build. Swift is one: files in one module never import each other, so the links are uses of declarations, and an Xcode build's index store records them. A build-based adapter does what `checkout` does, then builds inside the temporary folder:

- Keep every build output, cache and index inside the temporary folder, as with `xcodebuild -derivedDataPath <folder>/derived`.
- Generate project files the repository does not commit, with a pinned version of the generator. Vignette, for example, commits an XcodeGen `project.yml` and no `Package.swift` or Xcode project, so the adapter runs `xcodegen generate` first.
- Read the index with a reader of the format, such as Apple's IndexStoreDB for Swift. Turn each absolute path into a path relative to the temporary folder. Drop every file outside it, such as SDK headers and generated sources in the build folder.
- Record the toolchain's versions in `adapter.tools`, such as Xcode's and Swift's. The same commit built by another toolchain may give other links.
- Read each file once. When several targets compile a file, as a test target often compiles the app's sources, the adapter's README says which target it reads.

## Which files to read

The adapter reads each file in scope that is code in its language. Some files in scope are left out by the build settings, such as a Go file for another platform or behind a build tag. Each goes in `unseen` as `file-not-read`, not in `files`. The adapter finds them by comparing the files in scope with the files the build read. So does a file the tool could not parse, and a file that is not valid UTF-8.

Files in scope that are not code, such as JSON or Markdown, are neither read nor reported. The checker lists them by extension, so a person can confirm that none is code.

A repository can hold several packages, such as several `go.mod` files. The adapter may run its tool once per package or once for the whole repository. Either way, it merges the results into one document, joining links as [Links](links.md) says.

## Where links come from

Symbol indexes and type checkers give `import` links: which file uses a name declared in which file. That covers import statements, and uses of declarations in languages with no imports between files, such as Swift inside a module or Go inside a package.

- A use links to the file that declares the name. A method call through an interface links to the interface's file. The adapter does not guess which type implements it.
- An import of a library that a system's `imports` names is an `import` link to that system. Its `items` are the names used, and its evidence is the import line.
- An import of a library that no system names draws no link and is not reported. The config decides which libraries the Map shows.
- In a language whose imports name a package, such as Go, the import statement gives no link of its own. Each use of a name through it is a `reference` link to the file that declares the name.
- An import whose names are never used, such as Go's `import _ "pkg"`, goes in `unseen` as `link-to-package`.
- A file a statement names that is not code, such as a CSS import or a Go `//go:embed` file, goes in `unseen` as `target-out-of-scope`.

Type checkers do not give the other kinds. A program run, a file read or written, an event handled and a tool call are calls whose arguments matter. So the adapter finds them by scanning the code with the language's parser:

- `call` links come from calls that start a program, matched to a system by `systems.*.programs`. A program no system names goes in `unseen` as `system-not-mapped`.
- `read` and `write` links come from the language's file functions, sent to the store marked `files: true`, with the paths as `items`. The adapter's README lists the functions it counts. Calls through other code, such as a wrapper around `exec.Command`, can hide a program or a path. Name such gaps in the config's `notVisible`.
- `event` links come from a host's event registrations and from manifests that name hooks.
- Tool-call links are `call` links from a file that names an agent tool to the file that handles that tool.

A build-based adapter parses the source for these too, such as with SwiftSyntax, or leaves their kinds out of `scanned`.

Some links rest on a rule and not on a statement. When two files use the same path, for example, the reader gets a `read` link to the writer. The adapter marks each such link `inferred`, lists a line for each side in `evidence`, and describes the rule in its README. A link the rule cannot confirm goes in `unseen` as `link-not-confirmed`.

## What to report as unseen

Each entry in `unseen` has a `kind`, a `detail`, and a `path` and `line` where they apply. `path` is always a file in the commit. Report every case below, and never drop one silently, because the Map's reader trusts that a missing link means no link.

| `kind` | When | `path` and `line` |
| --- | --- | --- |
| `file-not-read` | A file in scope that the adapter did not read as code: the build settings leave it out, the tool could not parse it, or it is not UTF-8. | the file |
| `target-not-found` | A statement names code the adapter cannot find, such as an import it cannot resolve. | the statement |
| `target-out-of-scope` | A statement names a file outside scope or a file that is not code, such as a CSS import, or a package outside the repository. | the statement |
| `link-to-package` | The adapter knows which package a file uses, but not which file. See [the format](format.md#links-to-a-package-and-not-a-file). | the statement |
| `value-not-fixed` | A path, program, address or name that the code builds while it runs, beyond what the adapter can work out. `detail` shows the value, with unknown parts as `<name>`. | the statement |
| `system-not-mapped` | A program that no system in the config names. | the statement |
| `link-not-confirmed` | A rule found a possible link that it could not confirm, or only lines without the name show a link. | the statement |

The adapter does not list the link kinds it skips. `scanned` says which kinds it looks for.

Write one entry per statement, so a path the code builds and reads in two places gives two entries.

## Checking an adapter

`anatomy check` checks a document and the adapter that wrote it. It runs `tools/check.mjs`, which needs only Node, and it reads the repository through `git rev-parse`, `git ls-tree` and `git show`. Its options default as [the anatomy command](../tools/anatomy/README.md#where-it-reads-and-writes) says. In a clone of anatomy, `node tools/check.mjs` takes the same options with no defaults.

To run an adapter and check what it writes:

```
anatomy check --adapter '<command with {out}>' --repo <path> --config <folder>
```

The command is a shell command line, run from the current folder. Fill in the repository, commit and config yourself, and keep `{out}`. A command without `{out}` prints the document on standard output. `--runs` sets how many runs to compare, 2 by default. Each run gets another locale, time zone and temporary folder, so output that depends on them shows up as a difference.

To check a document already written:

```
anatomy check --data <document.json> --repo <path> --config <folder>
```

To check that data is what the adapter writes now, give both. `anatomy check` with no `--adapter` gives both: the config's `adapter.command`, at the data's commit. The checker checks the fresh output on its own, then compares it with the data. Output in the same schema must match the data byte for byte. For a codebase document, the checker runs `anatomy build` on the fresh output, with `--repo` and `--config`, and the result must match the data byte for byte. Only `repo.remote` is left out, because it comes from the clone, not the commit. A failure names the first field that differs.

The exit code is 0 when nothing failed, 1 when a check failed and 2 for a usage error.

The checker confirms these things:

- The document matches the schema, and so does `config.json`.
- Every file is a regular file in the commit, and every `unseen` path too.
- Every file's `language` is in `languages`.
- In a codebase document, each `lines` is the file's line count, each file's id is its path, and each file sits in the module for its folder.
- Every evidence line exists at the commit and holds its `text`. Each link has a line in one of its ends, except an event, and a line that names the other end.
- Lists are sorted, with no repeats, and every link's ends exist and point the way its kind says.
- Every link's kind is in `scanned`, and every system it names is in the config.
- With `--config`, every file read is in scope, and every package the config names holds files the adapter read. Files in scope that were neither read nor reported are counted by extension.
- With `--config`, each `pathNames` and `pathsPassedIn` entry in `descriptions.json` matches a path in links to the files store. The check fails on each entry that matches none and lists it. `anatomy build` does not fail on such an entry, so `prototypes/map-inbox/tools/since.mjs` can still build an older commit.
- In a codebase document, the counts, `undescribed` and the feature step flags match the nodes and links.
- Every run of the adapter writes the same bytes.
- With `--data` and a fresh run, the data is what the adapter and `anatomy build` write now.

An evidence line shows that a link the adapter wrote is real. Nothing in a single document shows a link the adapter missed, and a rerun misses it again. To catch missed links, compare the adapter with a second source, such as the language server's "find references" on a sample of files.

Without a fresh run, the checker does not recompute `git.lastChanged` and `git.commitsIn90Days`. It never reads descriptions for sense.
