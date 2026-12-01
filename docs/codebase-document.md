# The codebase document

A codebase document has the schema `anatomy.codebase/0.4`. `anatomy build` writes it, and the Map draws it. [The data format](format.md) says how it relates to the adapter document, and what "Adapter", "Config" and "anatomy" mean in the From column.

## Top level

| Field | From | Meaning |
| --- | --- | --- |
| `schema` | anatomy | Always `anatomy.codebase/0.4`. |
| `repo` | mixed | The repository and commit. See below. |
| `descriptions.by`, `descriptions.note` | Config | Who wrote the descriptions, and when. |
| `nodes` | mixed | Packages, modules, files, data stores and outside systems. |
| `links` | Adapter | The links, as [Links](links.md) describes. |
| `features` | Config, checked by anatomy | The features. |
| `extraction` | mixed | How the data was made and what it leaves out. |

## `repo`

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

## What the Map leaves out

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

## Nodes

Every node has `id`, `kind`, `name` and `summary`. `kind` is `package`, `module`, `file`, `store` or `external`. A file sits in a module and a module sits in a package, through `parent`. Data stores and outside systems have no parent.

A file's package is the nearest folder above it that the adapter's `packages` lists, other than the root. A file with no such folder belongs to its top-level folder, so a repository with one `package.json` at its root still gets a package for each top-level folder. A file at the root belongs to the package `.`, titled "top level", in the module `(top level)`, whose `path` and `folder` are `.`.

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
| `lines` | file | anatomy | The file's number of lines at the commit, as [Words](format.md#words) defines a line. |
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

## Exports

`exports` lists the top-level declarations in the file that another file can use. In TypeScript these are the exported names. In Go they are every top-level declaration, because other files in the package use them without an import. In Swift they are every top-level declaration that is not `private` or `fileprivate`. Methods, fields and enum cases are not listed. They appear in their type's `signature`. Declarations no other file can name, such as Go's `init` and `_`, are not listed either.

| Field | From | Meaning |
| --- | --- | --- |
| `name` | Adapter | The declared name. |
| `kind` | Adapter | `function` for something callable. `class` for a class. `type` for a type with no value at run time, such as an interface, a struct or a type alias. `const` for a constant whose value the signature shows. `value` for any other value. |
| `signature` | Adapter | The declaration's type in the file's language, such as `(path: string) => Promise<string>`. For a type, it is the definition's text after the name. The since diff compares it as text. Leave it out when the language tool gives none. |
| `from` | Adapter | The file that declares the name, when this file re-exports a declaration from another file. A type alias is a declaration of its own and has no `from`. |

List each name once. When a name has several declarations in the file, such as overloaded Swift functions, give the first one's signature.

Both documents sort exports by name, and the checker requires it.


## Features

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

## `extraction`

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
| `pathNamesUnused` | anatomy | Names in the config whose patterns match no path. When no link reaches the files store, it holds every name. `anatomy check` fails on each pattern in `pathNames` or `pathsPassedIn` that matches no path, so data that passes the check has this list empty. |
| `unseen` | Adapter | Copied from the adapter document. |

`extraction` has no other fields. What an adapter could not see goes in `unseen`, whatever the language.
