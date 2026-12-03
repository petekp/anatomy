# Links

Both documents keep their links in a field named `links`, with the fields below. [The data format](format.md) describes the two documents, and [Words](format.md#words) defines a leaf and a line.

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

## Evidence

Each entry in `evidence` names one line at the commit:

```json
{ "path": "core/domain/gh.ts", "line": 42, "text": "'./run-program.ts'" }
```

- `path` is the file that holds the line. At least one entry is in `from` or `to`. An event's lines may all be in a manifest, such as a hook configuration.
- `line` counts from 1, as [Words](format.md#words) defines a line.
- `text` appears on that line exactly. It names the other end: an item, the target file's name, a name the code imports the target file by, or a name the system's `imports` or `programs` lists. An `index` file is also named by its folder's name, as `require('./config')` names `config/index.js`. Write a name or a path without its quotes.

In JavaScript and TypeScript, code can import a file by a name other than its path. The checker reads three such names at the commit. The first is the `name` in the nearest `package.json` above `to` that has one, as in `import color from "@changesets/color"`. The second is a key of `imports` in the `package.json` nearest above `from`, as `#supports-color`. The third is a key of `compilerOptions.paths` in a `tsconfig*.json` or `jsconfig*.json` file in a folder that holds `from`, or in a file one of those extends. A key counts only when one of its targets leads to `to`: it names `to` with or without its extension, or a folder that holds it, or the package that holds it by that package's `name`, or with a `*` it starts as `to` does. A key counts up to its first `*`. For a link to a system, a key of `imports` counts when its target is a library the system's `imports` lists. A variable counts when the config's `adapter.settings.programVariables` maps `<from>#<variable>` to a program the system's `programs` lists, because no line of the code names that program. These names matter most for a default import, whose item, `default`, never appears on its line.

Give each item one entry: the first line in `from` where the item's name appears. A link with no items gets the line of its first statement. An inferred link lists one line for each side of its rule. A shared path, for example, lists the line that writes the path and the line that reads it.

Some references have no name on their line, such as an implicit initializer in Swift. Leave such a line out. A link that only such lines show goes in `unseen` as `link-not-confirmed`.

The checker confirms that each line exists and holds its text. That shows a link the adapter wrote is real. It does not show a link the adapter missed. [Checking an adapter](adapter.md#checking-an-adapter) says what does.

`anatomy build` copies each link's evidence into the codebase document. There `evidence` is optional, so a codebase document built some other way still validates, and the checker reports how many links lack it.
