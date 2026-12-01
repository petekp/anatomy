# anatomy's data format

anatomy draws a codebase from one JSON document per commit. This page describes that document and the smaller one an adapter writes. [The codebase document](codebase-document.md) lists the fields of the first, and [Links](links.md) the links both documents hold. [`anatomy.schema.json`](anatomy.schema.json) is the schema for both, and for the config file. [Checking an adapter](adapter.md#checking-an-adapter) says how to run `tools/check.mjs` against them.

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
| `links[]` | The links, as [Links](links.md) describes. Every link carries `evidence`. |
| `unseen[]` | What the adapter could not turn into data, as [What to report as unseen](adapter.md#what-to-report-as-unseen) lists. |

A file belongs to the package whose folder is the nearest one above it. When packages nest, as a `go.mod` inside another module's folder does, the inner one holds its files. The codebase document groups files a little differently, as [Nodes](codebase-document.md#nodes) says.

Each entry in `files` has these fields:

| Field | Meaning |
| --- | --- |
| `path` | The file's path. |
| `language` | The file's language, in lowercase, such as `typescript`, `go` or `swift`. |
| `exports` | The names the file declares for other files, as [Exports](codebase-document.md#exports) describes. |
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

[The codebase document](codebase-document.md) lists its fields: the repository, the nodes and their exports, the features and how the data was made. Its links are as [Links](links.md) describes.

## Fields shaped by TypeScript

These fields were designed for TypeScript. Each says what changes for another language.

- `exports[].signature` is TypeScript type text. Another language writes its own declaration text. The Map's highlighter, `anatomy highlight`, colors the signatures of `typescript` and `javascript` files and leaves other languages' plain. The since diff strips `//` and `/* */` comments only in languages that write comments that way, by each file's `language`.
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
