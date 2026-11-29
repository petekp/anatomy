# anatomy's data format

anatomy draws a codebase from one JSON document per commit. This page describes that document and the smaller one an adapter writes. [`anatomy.schema.json`](anatomy.schema.json) is the schema for both, and for the config file. [Checking an adapter](adapter.md#checking-an-adapter) says how to run `tools/check.mjs` against them.

## Two documents

An adapter document has the schema `anatomy.adapter/0.2`. An adapter writes one for one commit. It holds the files the adapter read, their exports, the links between them, and what the adapter could not see.

A codebase document has the schema `anatomy.codebase/0.4`. The Map in `prototypes/map-inbox/` draws it. `anatomy build`, in `tools/anatomy/`, builds it from three inputs: the adapter document, the config folder an agent writes, and the repository's Git history. [Its README](../tools/anatomy/README.md) says how to run it.

Each field below says where its value comes from.

- "Adapter" means the adapter reads it from the code.
- "Config" means an agent wrote it in the config folder.
- "anatomy" means anatomy works it out from the other two and from Git.

A reader rejects a document whose `schema` it does not know, and a field it does not know. Any change to the fields raises the version.

## Words

- A *link* says that one part of the code depends on another, or on something outside the code. Both documents keep links in a field named `links`.
- A *leaf* is a node that a link can join: a file, a data store or an outside system.
- A *system* is a data store or an outside system that the config defines. Its id is `store:` or `ext:` and lowercase words joined by `-`, such as `store:files` or `ext:github`.
- A *feature* is something a person does with the product, written as a route of steps through the code. The codebase document keeps features in a field named `features`.
- *Scope* is the set of files the config's `include`, `exclude` and `generated` select.
- A *file* is a regular file in the commit's tree, Git mode `100644` or `100755`. Symlinks and submodules are not files and are never in scope.
- A *path* is a file's path exactly as `git ls-tree -z` gives it, read as UTF-8, with no Unicode normalization.
- A *line* is text up to a `\n`. A `\r` just before the `\n` is part of the line ending. A lone `\r`, U+2028 and U+2029 do not end a line. Lines count from 1, and an empty file has no lines. A file that is not valid UTF-8 has no lines, so an adapter cannot read it.

## The adapter document

| Field | Meaning |
| --- | --- |
| `schema` | Always `anatomy.adapter/0.2`. |
| `adapter.name`, `adapter.version` | The adapter's name, such as `go`, and its version. Change the version whenever a change to the adapter can change its output. |
| `adapter.tools` | Each language tool the output depends on, with its exact version, such as `{"go": "1.24.2"}`. |
| `commit` | The full 40-character id of the commit the adapter read. |
| `source` | How the adapter read the code: `git`, `checkout` or `build`. [Reading the code](adapter.md#reading-the-code) defines each. |
| `scanned` | The kinds of link the adapter looks for, from `import`, `call`, `read`, `write` and `event`. A kind left out is unseen in every file. |
| `languages` | The languages the adapter reads, in lowercase, such as `typescript`. Every file's `language` is one of them. anatomy counts code in any other language under `repo.notShown`. |
| `packages[].path` | A folder the language's build files mark as a package, such as one holding a `package.json`, a `go.mod` or a `Package.swift`. `.` is the repository root. List every package folder that holds a file in scope. |
| `files[]` | Each file in scope that the adapter read as code, with the fields below. |
| `links[]` | The links, as [Links](#links) describes. Every link carries `evidence`. |
| `unseen[]` | What the adapter could not turn into data, as [What to report as unseen](adapter.md#what-to-report-as-unseen) lists. |

A file belongs to the package whose folder is the nearest one above it. When packages nest, as a `go.mod` inside another module's folder does, the inner one holds its files. The codebase document groups files a little differently, as [Nodes](#nodes) says.

Each entry in `files` has these fields:

| Field | Meaning |
| --- | --- |
| `path` | The file's path. |
| `language` | The file's language, in lowercase, such as `typescript`, `go` or `swift`. |
| `exports` | The names the file declares for other files, as [Exports](#exports) describes. |
| `entry`, `entryReason` | `entry` is `true` when a language rule or a build file marks this file as where a program starts. Examples are Go's `package main` with `func main`, Swift's `@main`, and a `bin` entry in `package.json`. `entryReason` says which rule. |
| `global` | `true` when the file's declarations are visible to every file without an import, as in a TypeScript declaration file with no import or export. The Map does not flag such a file as unused. |
| `tools` | Tools the file registers with an agent host, such as MCP tools: `name`, `summary` and, when the description is built from names the adapter could not resolve, `summaryUnresolved`. |
| `commands` | Commands the file registers, such as slash commands: `usage`, `summary`, and for a subcommand `subcommandOf` and `handledIn`. |

### Order and bytes

Sort every list by comparing strings by code unit, as JavaScript's `<` does, never by locale.

- `packages` and `files` by `path`.
- `links` by `from`, then `to`, `kind`, `via`, and `typeOnly` with absent first.
- `unseen` by `kind`, then `path` with absent first, `line` with absent first, and `detail`.
- `exports` by `name`.
- `evidence` by `path`, then `line`, then `text`.
- `scanned`, `languages` and every link's `items` as strings.

No list holds the same entry twice. Write UTF-8 JSON with `\n` line ends and a final newline. Keep one layout, so the same data always gives the same bytes. The TypeScript adapter and `anatomy build` write `JSON.stringify(document, null, 1)` and a newline, with keys in the order this page lists them.

## The codebase document

### Top level

| Field | From | Meaning |
| --- | --- | --- |
| `schema` | anatomy | Always `anatomy.codebase/0.4`. |
| `repo` | mixed | The repository and commit. See below. |
| `descriptions.by`, `descriptions.note` | Config | Who wrote the descriptions, and when. |
| `nodes` | mixed | Packages, modules, files, data stores and outside systems. |
| `links` | Adapter | The links. |
| `features` | Config, checked by anatomy | The features. |
| `extraction` | mixed | How the data was made and what it leaves out. |

### `repo`

| Field | From | Meaning |
| --- | --- | --- |
| `name` | Config | A short lowercase name, used in file names and storage keys. |
| `title` | Config | The product's name as people write it. |
| `tagline` | Config | One short line on what the product is, which the Map's header shows. Absent when the config gives none. |
| `note` | Config | A short sentence the Map's header shows after the tagline, such as which code this Map shows. Absent when the config gives none. |
| `intro` | Config | What the product does, for the Map's first page. |
| `summary`, `summaryBy` | Config | How the code is arranged. `summaryBy` is `agent` when an agent wrote it. |
| `remote` | anatomy | The `origin` remote's address, with any credentials removed. |
| `url` | Config | The repository's web page, such as its GitHub page, which the Map's header links to. Absent when the config gives none. |
| `commit` | anatomy | The commit's full id. |
| `committedOn` | anatomy | The commit's committer date, as `YYYY-MM-DD`. |
| `files` | anatomy | The number of file nodes. |
| `notShown` | anatomy | The code the Map leaves out, in parts. See [What the Map leaves out](#what-the-map-leaves-out). |

### What the Map leaves out

`repo.notShown` lists code in the commit that no file node holds. anatomy builds it from the commit's tree, the scope, the adapter's `languages` and the files the adapter read. Each part has a `kind`, a number of `files`, and their total `bytes` from the Git blob sizes.

| `kind` | The part holds | Field that names it |
| --- | --- | --- |
| `language` | Code in a language that is not in the adapter's `languages`, such as Go or Shell. | `name` |
| `tests` | Test files outside scope, such as `.test.` files and `__tests__/` folders. | none |
| `folder` | Code in a folder with no file on the Map. The folder is the shallowest one with none. | `path` |
| `files` | Code outside scope in a folder that holds files on the Map, directly or below. | `path`, `.` for the root |

A `folder` or `files` part can also have a `reason`: why the Map leaves it out, such as "Built from omp/src, which is on the Map". It comes from `notShown` in `descriptions.json`, keyed by the part's `path`. `reasonBy` is `agent` when an agent wrote it. A key that matches no part is not used.

`language` parts come first, then the rest. Each group is sorted by `bytes`, largest first. `node_modules`, generated files, and files that are not code, such as Markdown or images, are not counted.

`notShown` and the adapter's `unseen` cover different files. `notShown` counts files the adapter never read: they are outside scope, or in a language no adapter reads. `unseen` lists gaps inside the files an adapter was meant to read: a file it could not read, or a statement it could not turn into a link. A file in scope that the adapter could not read goes in `unseen` as `file-not-read`. anatomy leaves it out of `notShown`, so no file is counted twice.

### Nodes

Every node has `id`, `kind`, `name` and `summary`. `kind` is `package`, `module`, `file`, `store` or `external`. A file sits in a module and a module sits in a package, through `parent`. Data stores and outside systems have no parent.

A file's package is the nearest folder above it that the adapter's `packages` lists, other than the root. A file with no such folder belongs to its top-level folder, so a repository with one `package.json` at its root still gets a package for each top-level folder.

| Field | Kinds | From | Meaning |
| --- | --- | --- | --- |
| `id` | all | anatomy | A package's folder, a module's id, a file's path, or a system's id from the config. |
| `name` | all | anatomy, or config for a system | The last part of the path, or the system's name. |
| `title`, `titleBy` | package, module, system | Config, else anatomy | The label the Map shows. `titleBy` is `agent` when an agent named the node. |
| `pathTitle` | module | anatomy | The title anatomy would give a module that an agent renamed. |
| `summary`, `summaryBy` | all | Config | One line on what the node is for. It is an empty string when nobody wrote one. |
| `role` | package | Config | What the package is for: `app`, `service`, `library`, `cli`, `shared`, `host`, `look` or `types`. It is `package` when the config gives none. |
| `path` | package, module, file | Adapter for a package, anatomy for the rest | The path in the repository. A module of files that share a name prefix has the folder, the prefix and a `*`, such as `codex/src/hook-*`. |
| `parent` | module, file | anatomy | The package that holds a module, or the module that holds a file. |
| `folder`, `grouping` | module | anatomy | The folder the module's files are in, `.` for the root. `grouping` is `folder` for a whole folder and `prefix` for files in it whose names share a prefix. |
| `lines` | file | anatomy | The file's number of lines at the commit, as [Words](#words) defines a line. |
| `language` | file | Adapter | The file's language, as in the adapter document. |
| `exports` | file | Adapter | See [Exports](#exports). |
| `git.lastChanged` | file | anatomy | The date of the latest commit, up to this one, that changed the file. It is an empty string when the history has none. |
| `git.commitsIn90Days` | file | anatomy | The number of commits that changed the file in the 90 days before the commit's date. |
| `global`, `entry`, `tools`, `commands` | file | Adapter | As in the adapter document. |
| `entryReason` | file | Config, else adapter | The config's `entries` marks files that something loads in a way the code cannot show. When the config names a file, its reason replaces the adapter's. |
| `location` | store, external | Config | Where the system lives, such as `Host program`, `Outside system`, `Library` or `On the user's machine`. |
| `resources` | store | anatomy | Up to 40 of the paths or keys the code uses in the store, gathered from the links' `items`. |
| `pathNames` | store | Config, matched by anatomy | On the store marked `files: true`. Each entry is a `name` an agent gave a group of paths, such as "Saved sessions", with `by: "agent"` and the `paths` it matched. A name that matched no path is left out. |
| `pathsPassedIn` | store | Config, matched by anatomy | On the same store. `by: "agent"` and the `paths` a function is given by its caller, such as `<path>`, which no name fits. |

The config's patterns come from `pathNames` and `pathsPassedIn` in `descriptions.json`. anatomy matches them against every path in the `items` of links to the files store. A `*` in a pattern matches any run of characters. Each path lands in exactly one place: under one name, in `pathsPassedIn`, or in `extraction.pathsNotNamed`. A path that two patterns match stops the build. Names do not change which links are drawn.

anatomy forms modules from folders. A folder with more than 20 files is split by file-name prefix. Files that share a first word before a `-`, such as `tab-`, become their own module when there are at least three, and at least two of them have more after the prefix. The rest stay in the folder's module. When 60 percent or more of the folder's files share one first word, as `mod-` does in `hooks/mod`, the modules form on the second word instead, as `mod-tab-`. A module that still holds more than 20 files splits again on its next word. A file's name here is its name without the extension, and without `.d.ts`.

### Exports

`exports` lists the top-level declarations in the file that another file can use. In TypeScript these are the exported names. In Go they are every top-level declaration, because other files in the package use them without an import. In Swift they are every top-level declaration that is not `private` or `fileprivate`. Methods, fields and enum cases are not listed. They appear in their type's `signature`. Declarations no other file can name, such as Go's `init` and `_`, are not listed either.

| Field | From | Meaning |
| --- | --- | --- |
| `name` | Adapter | The declared name. |
| `kind` | Adapter | `function` for something callable. `class` for a class. `type` for a type with no value at run time, such as an interface, a struct or a type alias. `const` for a constant whose value the signature shows. `value` for any other value. |
| `signature` | Adapter | The declaration's type in the file's language, such as `(path: string) => Promise<string>`. For a type, it is the definition's text after the name. The since diff compares it as text. Leave it out when the language tool gives none. |
| `from` | Adapter | The file that declares the name, when this file re-exports a declaration from another file. A type alias is a declaration of its own and has no `from`. |

List each name once. When a name has several declarations in the file, such as overloaded Swift functions, give the first one's signature.

Both documents sort exports by name, and the checker requires it.

### Links

Each link joins two leaves: `from` acts on `to`. In the adapter document, a leaf is a file listed in `files` or a system id from the config. A link never joins a leaf to itself.

| Field | From | Meaning |
| --- | --- | --- |
| `from`, `to` | Adapter | The two ends. `from` is a file, except for an event. |
| `kind` | Adapter | One of the kinds below. The Map also knows `http` and `ws`, which no adapter writes yet. |
| `via` | Adapter | How the adapter found the link, in lowercase words and digits. |
| `items` | Adapter | What passes along the link: the names used, the program run, the paths, event names or tool names. Names are bare, without a package prefix. A part of a value the code does not fix is written `<name>`, as in `<appHome>/inbox`. |
| `typeOnly` | Adapter | `true` when every statement behind the link uses only types, which the language removes before the code runs. The Map draws such links fainter and leaves them out of import cycles. Languages with no such statements never set it. |
| `inferred` | Adapter | `true` when the link rests on a rule, such as two files using the same path, and not on a statement that names the other end. The Map draws it dashed and can hide it. |
| `url` | Adapter | For a dynamic import, the address it loads. |
| `evidence` | Adapter | The lines that show the link. Required in an adapter document. See [Evidence](#evidence). |

| `kind` | `from` | `to` | Meaning |
| --- | --- | --- | --- |
| `import` | file | file or system | `from` uses code declared in `to`. That is an import statement, or a reference to a declaration in a language with no imports between files. A library a system's `imports` names is a system end. |
| `call` | file | system or file | `from` runs a program, or calls an agent tool that `to` handles. |
| `read`, `write` | file | system or file | `from` reads or writes data at `to`. A link to another file is a shared path: `from` reads what `to` writes. |
| `event` | system | file | `to` handles events that `from` sends. |

Use these `via` values where they fit, so links from different adapters read the same:

- `import` for an import statement that names a file or a system's library.
- `type import` for an import of types only.
- `reexport` for a statement that passes on another file's names.
- `dynamic import` for an import that runs while the program runs.
- `reference` for a use of a declaration with no import statement, as in Go and Swift.
- `program` for a program the code runs.
- `file api` for a read or write through the language's file functions.
- `shared path` for an inferred link between a reader and a writer of one path.

An adapter lists any other values it writes in its README. [The TypeScript adapter's list](../adapters/typescript/README.md) shows the range.

The adapter merges the statements behind one link. Two statements make one link when they share `from`, `to`, `kind`, `via` and `typeOnly`. The link's `items` and `evidence` hold what both statements show. The merged link is `inferred` only when every statement behind it is.

#### Evidence

Each entry in `evidence` names one line at the commit:

```json
{ "path": "core/domain/gh.ts", "line": 42, "text": "'./run-program.ts'" }
```

- `path` is the file that holds the line. At least one entry is in `from` or `to`. An event's lines may all be in a manifest, such as a hook configuration.
- `line` counts from 1, as [Words](#words) defines a line.
- `text` appears on that line exactly. It names the other end: an item, the target file's name, or a name the system's `imports` or `programs` lists. Write a name or a path without its quotes.

Give each item one entry: the first line in `from` where the item's name appears. A link with no items gets the line of its first statement. An inferred link lists one line for each side of its rule. A shared path, for example, lists the line that writes the path and the line that reads it.

Some references have no name on their line, such as an implicit initializer in Swift. Leave such a line out. A link that only such lines show goes in `unseen` as `link-not-confirmed`.

The checker confirms that each line exists and holds its text. That shows a link the adapter wrote is real. It does not show a link the adapter missed. [Checking an adapter](adapter.md#checking-an-adapter) says what does.

`anatomy build` copies each link's evidence into the codebase document. There `evidence` is optional, so a codebase document built some other way still validates, and the checker reports how many links lack it.

### Features

`features` holds the features an agent wrote in `descriptions.json`.

| Field | From | Meaning |
| --- | --- | --- |
| `id` | Config | `feature:` and a short name, such as `feature:ask`. |
| `name` | Config | What the person does, such as "Answer what the agent asked". |
| `summary`, `summaryBy` | Config | How it works, in a few sentences. |
| `steps[].from`, `steps[].to` | Config | One step of the route, as two node ids. |
| `steps[].typeOnly` | anatomy | Every link behind the step uses only types. |
| `steps[].reversed` | anatomy | Only a link from `to` back to `from` backs the step. |
| `steps[].unbacked` | anatomy | No link backs the step. |

A step is backed when a link joins its two nodes in either direction. In Inbox at commit `c553509e`, 65 of the 74 steps join two files. So features need links between files, not only between packages.

### `extraction`

| Field | From | Meaning |
| --- | --- | --- |
| `tool` | anatomy | The program that wrote the document. |
| `adapter`, `source`, `scanned`, `languages` | Adapter | Copied from the adapter document. |
| `scope.include`, `scope.exclude`, `scope.generated` | Config | What is in scope. |
| `counts` | anatomy | The number of packages, modules, files and links, and links by `kind` and by `via`. |
| `undescribed` | anatomy | Nodes with no summary. |
| `unbackedSteps`, `stepsBackedOnlyInReverse`, `stepsBackedOnlyByTypeImports` | anatomy | Feature steps with each flag, as `<feature id>: <from> > <to>`. |
| `notVisible` | Config | What the code at the commit cannot show, in sentences. |
| `pathsNotNamed` | anatomy | Paths in links to the files store that no pattern in the config matches. It is empty when no link reaches the files store. |
| `pathNamesUnused` | anatomy | Names in the config whose patterns match no path. When no link reaches the files store, it holds every name. |
| `unseen` | Adapter | Copied from the adapter document. |

`extraction` has no other fields. What an adapter could not see goes in `unseen`, whatever the language.

## Fields shaped by TypeScript

These fields were designed for TypeScript. Each says what changes for another language.

- `exports[].signature` is TypeScript type text. Another language writes its own declaration text. The Map's highlighter, `prototypes/map-inbox/tools/highlight.mjs`, colors the signatures of `typescript` and `javascript` files and leaves other languages' plain. The since diff strips `//` and `/* */` comments only in languages that write comments that way, by each file's `language`.
- `exports[].kind` has TypeScript's five kinds, and a TypeScript `enum` is `type`. In Go, `func` is `function`, a named type is `type`, `const` is `const` and `var` is `value`. In Swift, `func` is `function`, `class` and `actor` are `class`, `struct`, `enum`, `protocol` and `typealias` are `type`, `let` is `const` and `var` is `value`.
- `typeOnly` exists because TypeScript removes type-only imports. Go and Swift never set it.
- `global` describes TypeScript declaration files. In Swift, every file in a module sees every other file's declarations without an import. The adapter links them through references, so it does not set `global`.
- `url` belongs to JavaScript's dynamic import.
- Most `via` values are the TypeScript adapter's own.
- The prefix split of large folders looks for `-` in file names. Go and Swift files rarely use one, so their large folders stay whole.
- In Go and Swift, files in one package refer to each other freely. Those `reference` links form cycles that are normal in these languages, so the Map leaves `via: reference` links out of its import cycles.

## Links to a package and not a file

Some tools see only which package a file uses. `go list` gives each package's imports, for example, with no file or line. A link in this format joins two leaves, so it cannot point at a package.

An adapter must not spread such a link over every file in the package, because that invents links. It records each one under `unseen` with the kind `link-to-package`. The Map then loses these things:

- Feature steps between files. In Inbox, 65 of 74 steps join two files.
- A file's list of the files it uses and the files that use it.
- Import cycles between files.
- The flag that says nothing in the repository imports a file. The Map would raise it on files that are in use.
- The count of users for each export.
- The links between modules and packages that the missing file links would add up to.

The better route is a tool that resolves each name to its declaration, such as `go/packages` with type information. It gives the file and line of every use. Allowing a link to end at a module would need a change to the Map and to this schema.
