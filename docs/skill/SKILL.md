---
name: anatomy-adapter
description: Write an anatomy adapter for a language, and the config folder for a repository, so anatomy can draw that repository. Use when a repository's language has no adapter yet, or when setting anatomy up on a new repository.
---

# Write an anatomy adapter

anatomy draws a codebase from data an adapter writes. Read [the data format](../format.md) and [the adapter contract](../adapter.md) before you start. They are the whole contract. Run each `anatomy` command below as `npx --yes @petepetrash/anatomy <command>`, from the repository's root, and add `--help` for its options. `anatomy docs` prints where these files are. The TypeScript adapter in the package's `adapters/typescript/` meets the contract for one language. Do not copy its rules, which are specific to TypeScript.

## 1. Check whether you need an adapter

If an adapter for the language exists, skip to step 4. Otherwise, choose the language tool it will run. It must give, for each use of a name, the file and line of the use and the file that declares the name. A type checker, a compiler's index or a language server's library does this. A tool that knows only which package a file imports loses most of the Map, as [the format](../format.md#links-to-a-package-and-not-a-file) explains.

## 2. Write the adapter

Write a program that takes `--repo`, `--commit`, `--config` and `--out` and writes an adapter document. Follow these rules from the contract:

- Read the commit through Git, or from its files written out of Git into a temporary folder. Never read the working tree.
- Give every link at least one evidence line, with text that appears on that line.
- Scan the code for program runs, file reads and writes, events and tool calls, or leave those kinds out of `scanned`.
- Report everything you could not see under `unseen`, with the kinds the contract lists.
- Take build settings from the commit and `adapter.settings`, never from your own environment.
- Write the same bytes on every run. Sort by code unit, and write no times or absolute paths.
- Put nothing about one repository in the adapter's code. Repository facts go in `adapter.settings`.

Write a README beside the adapter. List its `via` values, its inferred rules and its settings.

## 3. Check the adapter

Run it through the checker on a real repository until nothing fails. The command runs from the current folder, so give the adapter's path, the repository, the commit and the config folder in it:

```
anatomy check --adapter '<command with {out}>' --config <folder>
```

Open five files in an editor and compare their links with what the code shows. The checker catches links you invented, but not links you missed.

## 4. Write the config

Write `config.json` and `descriptions.json` in the config folder, `.anatomy/` in the repository, as [the contract](../adapter.md#the-config-folder) shows. For a TypeScript or JavaScript repository, `anatomy init` writes a first `.anatomy/config.json` to start from. Both files belong in Git with the code.

- Run `anatomy build` once first. The document it writes lists every node id, and `extraction.undescribed` lists the ones with no description yet. Keys in `descriptions.json` are these ids.
- Set `include` and `exclude` so scope holds the product's code. Leave out tests, build output and generated files.
- Give each package a `role`.
- Define each outside system and data store the code reaches, and the library and program names that reach it. `anatomy init` adds only the files store. A library with no system draws no link. Run the adapter, then read `unseen` for `system-not-mapped` entries.
- Name entry files the code cannot show in `entries`, each with its reason.
- Write one line for each package, module and file on what it is for, from reading the code.
- Write the product's features, each as a route of steps from node to node. Every step must join two nodes that a link joins. The build lists each step no link backs.

Then build the codebase document and check it:

```
anatomy build
anatomy check
```

The build writes the document into `.anatomy/data/`, which Git ignores. The check reruns the adapter and compares. Fix what it reports and build again until its last line says "No check failed". Then run `anatomy highlight` to color the signatures, and `anatomy serve` to see the Map.

## 5. Report what is left

Tell the person which `unseen` entries remain, how many links the adapter found by each `via`, and what `notVisible` says.
