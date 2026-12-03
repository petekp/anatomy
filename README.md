# anatomy

anatomy draws a map of a codebase: its packages, modules and files, the links between them, and the outside systems they reach. It is for engineers who direct coding agents. The Map helps you find the part of the code you mean, and see what a change to it would touch.

See it on anatomy's own code at https://anatomy.pete.design.

## What the Map shows

The Map has two views. The canvas shows each package as a region with its modules inside. Packages run in dependency order, so each sits right of or below the packages it uses. Click a module to open the columns view. Files are not on the canvas, so open a file from its module's columns view. What a module or file depends on is on the left, and what depends on it is on the right.

An agent writes the one-line description of each part, and the Map marks each description as written by an agent. anatomy reads the code at one Git commit, so the Map shows the last commit and never your uncommitted changes. It writes only in an `.anatomy/` folder in your repository.

## Try it on your repository

anatomy reads TypeScript and JavaScript today. For another language, an agent can write an adapter by following [the skill](docs/skill/SKILL.md). You need Git and Node 22 or later. anatomy is tested on Node 22 and Node 26.

anatomy is the npm package `@petepetrash/anatomy`. Its command is `anatomy`, and `npx` runs it without installing it.

### With your coding agent

1. Open https://anatomy.pete.design and press "Copy agent prompt".
2. Paste the prompt into a coding agent that runs in your repository.

The agent runs anatomy with `npx`. It writes a config with descriptions of your code, builds and checks the data, and serves the Map on your machine. An agent that cannot keep a server running gives you the command to run instead.

### By hand

These steps draw your repository with no descriptions. Run them in a terminal, in your repository. anatomy reads its last commit, so it needs at least one.

```
npx --yes @petepetrash/anatomy init
npx --yes @petepetrash/anatomy build
npx --yes @petepetrash/anatomy check
npx --yes @petepetrash/anatomy highlight
npx --yes @petepetrash/anatomy serve
```

The last command keeps running. Open http://127.0.0.1:4173/ in your browser, and press Ctrl-C in the terminal when you are done.

- `init` writes a first `.anatomy/config.json` from your repository's files at its last commit.
- `build` writes the data into `.anatomy/data/`. That folder holds a `.gitignore`, so Git ignores the data. It counts the nodes with no description. Until you write descriptions, that is every node.
- `check` checks the data against the schema and the repository. It runs the adapter again, builds the data again from its output, and fails when that differs from the data. It also fails on each `pathNames` or `pathsPassedIn` entry in `descriptions.json` that matches no path in the data, and lists it. Its last line starts "No check failed" when the data is sound.
- `highlight` colors the signatures. Without it, the Map draws them without colors.
- `serve` serves the Map on this machine. `--port <n>` picks another port than 4173.
- `export --out <folder>` writes the Map into a new folder, for any static host. It is optional.

Commit `.anatomy/config.json` and `.anatomy/descriptions.json` with your code. Add `--help` to any command for its options.

To add descriptions and features, write `.anatomy/descriptions.json` as "4. Write the config" in [the skill](docs/skill/SKILL.md) says, and build again. The skill is written for an agent, and a person can follow it too. `anatomy docs` prints where the skill and the other docs are in the installed package.

### Work on anatomy itself

Clone this repository and run `npm ci` at its root. It installs the pinned `typescript` and `shiki` packages. Run the command as `node tools/anatomy/anatomy.mjs`. [AGENTS.md](AGENTS.md) says how the repository is laid out, how to check a change and the rules for committing to it, for a person or a coding agent.

## Docs

Start with the skill if you want to set anatomy up on a repository. Start with the data format if you want to write an adapter.

- [The contract](docs/README.md) says what anatomy owns, what an adapter owns and what a config owns.
- [The data format](docs/format.md) describes the adapter document and the codebase document, field by field.
- [The adapter contract](docs/adapter.md) gives an adapter's inputs and output, the config folder, and how to run the checker.
- [The skill](docs/skill/SKILL.md) is the list of steps an agent follows to write an adapter and a config.
- [The TypeScript adapter](adapters/typescript/README.md) says how it reads TypeScript and JavaScript, and lists its settings.
- [The anatomy command](tools/anatomy/README.md) says what each command does and where it reads and writes.
- [The Map](prototypes/map-inbox/README.md) describes the page and its design.

The repository also holds Maps of two other projects by the same author. Inbox gathers what an agent session needs from the person into one place beside the conversation. Munari draws live HTML in three.js scenes. `map.html` draws Inbox when the address has no `?repo=`, and Munari with `?repo=munari`.

## License

MIT. See [LICENSE](LICENSE).
