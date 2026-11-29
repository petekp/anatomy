# anatomy

anatomy draws a map of a codebase: its packages, modules and files, the links between them, and the outside systems they reach. It is for engineers who direct coding agents. The Map helps you find the part of the code you mean, and see what a change to it would touch.

See it on anatomy's own code at https://anatomy.pete.design.

## What the Map shows

The Map has two views. The canvas shows each package as a region with its modules inside. Packages run in dependency order, so each sits right of or below the packages it uses. Click a module or file to open the columns view. What it depends on is on the left, and what depends on it is on the right.

An agent writes the one-line description of each part, and the Map marks each description as written by an agent. anatomy reads the code at one Git commit, so the Map shows the last commit and never your uncommitted changes. It writes nothing in your repository.

## Try it on your repository

anatomy reads TypeScript and JavaScript today. For another language, an agent can write an adapter by following [the skill](docs/skill/SKILL.md). You need Git and Node. anatomy is tested on Node 26.

### With your coding agent

1. Open https://anatomy.pete.design and press "Copy agent prompt".
2. Paste the prompt into a coding agent that runs in your repository.

The agent clones anatomy into a folder outside your repository. It writes a config folder with descriptions of your code, builds and checks the data, and serves the Map on your machine.

### By hand

These steps draw your repository with no descriptions. Run them in a terminal.

- Replace `<your repo>` with the path to your Git repository. anatomy reads its last commit, so it needs at least one.
- Replace `<name>` with your repository's folder name in lower case, using only letters, digits and `-`. For `~/code/My_App`, use `my-app`.

```
git clone https://github.com/petekp/anatomy
cd anatomy
(cd adapters/typescript && npm ci)
node adapters/typescript/derive-config.mjs --repo <your repo> --commit HEAD --out configs/<name>
node tools/anatomy/anatomy.mjs build --repo <your repo> --commit HEAD --config configs/<name> \
  --out prototypes/map-inbox/data/<name>.json --js prototypes/map-inbox/data/<name>.js
node tools/check.mjs --data prototypes/map-inbox/data/<name>.json --repo <your repo> --config configs/<name>
node tools/anatomy/anatomy.mjs serve
```

The last command keeps running. Open http://127.0.0.1:4173/map.html?repo=<name> in your browser, and press Ctrl-C in the terminal when you are done.

- `derive-config.mjs` writes a first `configs/<name>/config.json` from your repository's files. Set its `name` to `<name>` if your folder's name needed changing.
- The build counts the nodes with no description. Until you write descriptions, that is every node.
- The check's last line says "No check failed" when the data is sound.
- To color the signatures, run `npm ci` and then `npm run highlight -- <name>` in `prototypes/map-inbox`. Without this step, the Map draws the signatures without colors.

To add descriptions and features, write `configs/<name>/descriptions.json` as "4. Write the config" in [the skill](docs/skill/SKILL.md) says, and build again. The skill is written for an agent, and a person can follow it too.

## Docs

Start with the skill if you want to set anatomy up on a repository. Start with the data format if you want to write an adapter.

- [The contract](docs/README.md) says what anatomy owns, what an adapter owns and what a config owns.
- [The data format](docs/format.md) describes the adapter document and the codebase document, field by field.
- [The adapter contract](docs/adapter.md) gives an adapter's inputs and output, the config folder, and how to run the checker.
- [The skill](docs/skill/SKILL.md) is the list of steps an agent follows to write an adapter and a config.
- [The TypeScript adapter](adapters/typescript/README.md) says how it reads TypeScript and JavaScript, and lists its settings.
- [anatomy build, serve and export](tools/anatomy/README.md) says how to build data, serve the Map, and write a folder for a static host.
- [The Map](prototypes/map-inbox/README.md) describes the page and its design.

The repository also holds Maps of two other projects by the same author. Inbox gathers what an agent session needs from the person into one place beside the conversation. Munari draws live HTML in three.js scenes. `map.html` draws Inbox when the address has no `?repo=`, and Munari with `?repo=munari`.

## License

MIT. See [LICENSE](LICENSE).
