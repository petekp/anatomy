# The TypeScript adapter

This adapter reads TypeScript and JavaScript at one Git commit and writes an [adapter document](../../docs/format.md#the-adapter-document), schema `anatomy.adapter/0.2`. [The adapter contract](../../docs/adapter.md) says what any adapter must do. This page says how this one does it.

```
node adapters/typescript/adapter.mjs --repo <path> --commit <rev> --config <folder> --out <file>
```

It parses with the `typescript` package, TypeScript 7, which anatomy's `package.json` pins. In a clone of anatomy, run `npm ci` at the root once. The adapter records its version in `adapter.tools`. It reads nothing from the repository's own `node_modules`.

The adapter reads the commit with `git rev-parse`, `git ls-tree` and `git show`, so `source` is `git`. It never opens the repository's working files and writes only `--out`. Its compiler runs on a file system built from those reads.

`languages` is `javascript` and `typescript`. A file is `javascript` when its name ends in `.js`, `.jsx`, `.mjs` or `.cjs`, and `typescript` when it ends in `.ts`, `.tsx`, `.mts` or `.cts`. `scanned` holds all five kinds.

## Settings

`adapter.settings` in `config.json` holds these keys. Every key is optional. The adapter stops on a key it does not know, or a value of the wrong type.

| Setting | Type | Meaning |
| --- | --- | --- |
| `extensions` | list | The file name endings to read. The default is all eight: `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs` and `.cjs`. A code file in scope with another ending goes in `unseen` as `file-not-read`. |
| `aliases` | object | Import names mapped to paths in the repository, such as a workspace package's name. A key that ends in `/` stands for every path under it. With `aliases`, the adapter does not resolve imports by tsconfig and workspace, as [How imports resolve](#how-imports-resolve) describes. |
| `generatedFrom` | object | For a file in the config's `generated`, the file or folder it is built from. Importers of the generated file link to the part that declares each name. |
| `entrySources` | list | Build scripts, and hook manifests a host reads. A `.ts` or `.tsx` file in scope that one names as a string gets `entry`. A dynamic import of a bundle a build script writes links to the bundle's source. |
| `installedFolders` | list | Folders an install copies whole, such as a plugin folder. A path the code builds by going up from its own folder, as with `dirname`, stays inside the repository while it stays inside such a folder. |
| `programVariables` | object | Keys are `<file>#<variable>`, values a program name. A program run through that variable links to the program's system as an inferred link. |
| `engine` | object | `global` names the object a host gives a plugin, such as Claude Code's `$`, and `system` the system it reaches. Calls on it are `host api` links. |
| `events` | list | Event registrations: `callee`, such as `pi.on`, the `system` that sends the events, and optionally the `package` the rule applies to. |
| `commands` | list | Command registrations: `callee`, and where the `name` and `summary` come from, as an argument index (`arg`) or a property (`prop`). |
| `filePrograms` | object | Programs that read or write files, such as `rm`, each with `read` or `write`. A run of one is a link to the files store. |
| `hookManifests` | list | Host manifests that name hook files: `manifest`, `root`, `rootVariable`, `system` and `eventField`, the field that holds the event's name. |
| `eventStreams` | list | Programs whose output is a stream of events: `program`, `subcommand`, `field` and `system`. |

`configs/inbox/config.json` uses most of them, and `configs/munari/config.json` uses `extensions` and `aliases`.

## How links are found

Every link has a `via`:

| `via` | Found from | Inferred |
| --- | --- | --- |
| `import`, `type import`, `reexport` | an import or export statement, `import x = require(…)`, or a CommonJS `require(…)` call | no |
| `generated` | an import of a generated file, sent to the part that declares the name | no |
| `dynamic import` | `import(x)`, with `x` a literal, or a URL that names a bundle a build script writes | for a bundle |
| `file api` | a call to Node's or Bun's file functions, whether the file imports or requires the module | no |
| `host api` | a call on the engine's global | no |
| `program` | a program started with an argument list | when `programVariables` names it, or a shell runs it as `$0` |
| `injected fs path` | a path passed to a file operation on an object or function the file was given, such as `files.write(path, text)` | yes |
| `file helper` | a path passed to a function from another file in scope that is named for a file operation, such as `readState(folder)` | yes |
| `shared path` | a file that reads a path another file writes | yes |
| `event registration` | a call that `events` names | yes |
| `event handler` | a handler set on a host's element, such as `.on_click(…)` | yes |
| `hook config` | a hook event in a host's manifest, sent to the files that test the event's name | yes |
| `event stream` | a program that `eventStreams` names, with the event types the file tests | yes |
| `mcp tool` | a call that names an agent tool, through a function that sends the MCP request `tools/call`, to the file that switches on that tool's name | yes |

A `require('<name>')` call is an `import` link. Its items are the names a destructuring takes, as in `const { a } = require('./x')`, or the property read from the result, as in `require('./x').a`. A require whose result is used whole has the item `*`, and one run only for its effect has none.

Two paths are the same place for `shared path` when their first parts name the same value, such as `appHome`. They must also share at least two fixed folder or file names at the same depths, and every other part must be able to hold the same text. A folder that a file lists or watches matches the files written inside it. Only writes that put data at a path count. A read of a name with a random part reads the file the same code wrote, so it links to nothing.

`lib/links.mjs` holds the rules that link files without an import. It writes a line for each side of a rule in `evidence`. When the tool-call, hook, event-stream or subcommand rule finds a possible link it cannot confirm, it writes a `link-not-confirmed` entry in `unseen`.

A path the code builds from values it does not fix is written with each unknown part as `<name>`. A path with no fixed part at all goes in `unseen` as `value-not-fixed`, once for each statement. So do a program named by a variable that `programVariables` does not name, a program that a `child_process` function, imported or required by name or as the module, is given as any other expression the code does not fix, such as `argv[0]` in `execFileSync(argv[0], args)`, a dynamic import or a `require` of a name the adapter cannot resolve, and a tool summary built from unknown names.

## How imports resolve

A config with `aliases` resolves names through them. Without `aliases`, `lib/import-rules.mjs` resolves each import the way the package that holds the importing file does.

- Each file is governed by the nearest `tsconfig.json` above it that includes it. Failing that, any tsconfig that includes it governs it, and then the nearest one above it. A tsconfig is read with its `extends` chain, which can be a path, a package name or a list.
- An import is tried against that tsconfig's `paths`, then its `baseUrl`, then the workspace's packages. A name that matches none of them is an outside library. A library a system's `imports` names links to that system. Any other library draws no link.
- Workspace packages come from `workspaces` in any `package.json` and from any `pnpm-workspace.yaml`. An import of a package's subpath follows its `exports`, including `*` patterns. Only the `types`, `import`, `node` and `default` conditions count, and the first target Git holds wins. A package with no `exports` uses `types`, `module`, `main` or `index`.
- An import that names an output file also tries its sources and declaration files, as TypeScript does: `.ts`, `.tsx` and `.d.ts` for `.js`, `.mts` and `.d.mts` for `.mjs`, `.cts` and `.d.cts` for `.cjs`, and `.tsx` for `.jsx`.
- An import from a JavaScript file tries declaration files last, because Node loads the JavaScript file a declaration file describes. So `require('./config')` goes to `config/index.js` when the folder also holds `index.d.ts`. An import from a TypeScript file goes to `index.d.ts`, as TypeScript resolves it.
- A workspace package's `exports`, or its `types`, `module` or `main`, can name build output that Git does not hold, such as `dist/index.mjs`. Then the import goes to the file the output is built from, when the package shows it. The adapter tries the package's `source` field and its `types` field when Git holds that file. Then it tries the same path under `src/` with a source extension, and `src/index` for the package's root. When none of them exists, the import goes in `unseen` as `target-not-found`, and `detail` names the output the commit does not hold.
- An import that starts with `#` follows the `imports` field of the nearest `package.json` above the importing file, with the same conditions as `exports`. A target that names a package resolves as an import of that package.
- A `paths` target that Git does not hold leaves the import unresolved if its folder exists in the repository. Otherwise the name is tried as a package.
- tsconfig and `package.json` files are parsed as JSONC by `lib/jsonc.mjs`. A file that cannot be read is named on stderr and skipped.

An import that names a file in the repository outside scope, or a file that is not code, goes in `unseen` as `target-out-of-scope`. One that names nothing Git holds is `target-not-found`.

The compiler that prints signatures gets only the written `aliases` as `paths`. So with no `aliases`, a type imported from another package can print as `any` or as a bare name. Types from outside libraries print as `any`, because the adapter does not read `node_modules`.

## Packages and exports

`packages` lists each folder with a `package.json` that holds a file the adapter read, the nearest one above the file. `.` is the repository's root.

`exports` lists each exported name with its `kind` and its type as TypeScript prints it. An `enum` is `type`, and its signature lists its members. A signature written in the source, such as an interface's, is joined onto one line. Its `//` comments are dropped, because each one ends at a line break, and its `/* */` comments stay. An interface's signature starts at the `{` of its body. A declaration file with no top-level import or export is `global`, because its declarations need no import.

A CommonJS file lists the names that its top-level statements set on the object `module.exports` holds when the file ends. `exports.x = …` and `module.exports.x = …` list `x`. A variable that holds that object, as in `var app = exports = module.exports = {}`, lists the names set on it, as in `app.get = …`. `module.exports = { a, b }` lists each key of the object literal, and a spread adds nothing. Any other `module.exports = …`, such as a function, a class or a name, lists `default`. A replacement drops what was set before it: `exports.a = 1` and then `module.exports = { b }` lists only `b`, and `exports.a = 1` after `module.exports = fn` lists nothing, because `exports` still holds the old object. `module.exports = module.exports || {}` lists nothing. A function or class the file declares and then assigns to `module.exports` holds the object too, so `f.x = …` lists `x`. Parentheses and TypeScript wrappers (`as`, `satisfies`, `<T>` and `!`) around `exports`, `module.exports` or the assigned value change nothing, so `(module.exports as any).a = …`, `exports!.a = …` and `module.exports = { a } as any` list `a`. A name set with `||=`, `??=` or `&&=`, as in `exports.a ||= …`, is listed, and one of those on `exports` or `module.exports` itself, such as `module.exports ||= fn`, lists nothing and changes nothing, because both already hold an object. A name set through an element access, as in `exports['a-b'] = …`, is not listed. A file with an `import` or `export` statement lists nothing from `module` or `exports`, and neither does a file that declares its own.

## A config for a new repository

`derive-config.mjs` writes a first `config.json` for a repository that has none, from its files at one commit:

```
anatomy init [--repo <path>] [--commit <rev>] [--config <folder>]
```

`anatomy init` runs `node adapters/typescript/derive-config.mjs --repo <path> --commit <rev> --out <folder>`, with the repository, `HEAD` and `.anatomy/` by default. It stops when the folder has a `config.json` already.

- `name` is the repository's folder name in lower case, with each run of characters other than letters and digits as one `-`. `title` is the name with a capital first letter.
- `include` is the folders each `tsconfig.json` covers. A tsconfig that lists only `files` adds nothing, because those files are entry points and not where the code is. When there is no tsconfig, or one covers the root, it is each top-level folder that holds code, and each code file at the root, listed by its own path, except a tool's config such as `next.config.mjs`. Those files form the package `.`.
- `exclude` leaves out tests, among them the type tests `tsd` runs from `test-d/` folders and `.test-d.` files, fixtures, mocks, evals, instruments, tools, scripts, examples and `dist` folders. `lib/scope.mjs` lists the patterns. `include` lists none of those folders either.
- `generated` lists files whose first three lines say a script built, generated or wrote them. `generatedFrom` holds the file each names as its source.
- `entrySources` comes from `node`, `bun` or `tsx` commands in each package's `scripts.build`, and from the hooks file of each Claude Code plugin. `installedFolders` holds each folder with a plugin manifest, such as `.claude-plugin/plugin.json`.
- Package roles are `types` for a package of declaration files and `cli` for one with `bin`. Then a package with `exports` is a `library`, one with a `dev` script an `app`, one with `main` a `library` and one with a `build` script an `app`. Other packages get no role.
- `systems` holds only the files store. An agent adds the outside systems, `entries`, `notVisible` and `descriptions.json`.

## What it cannot read

- Code in other languages, such as Python, Go, Swift or Shell. `anatomy build` counts it under `repo.notShown`.
- Calls through a dependency passed in, such as `deps.store.save()`. Nothing names the file that implements it, so no link is drawn. Only a path handed to such an object's file operation is followed, as `injected fs path`.
- CommonJS exports set anywhere but a top-level statement, such as inside a function, a block or a loop (`app[method] = …`), or through `Object.assign` or `Object.defineProperty`.
- An import of a subpath under a name `aliases` lists, such as `@munari/core/internal`, goes in `unseen` as `target-not-found`.
