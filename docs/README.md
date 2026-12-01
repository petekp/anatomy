# anatomy's contract

anatomy shows the shape of a codebase: its packages, modules and files, the links between them, and the outside systems they reach. It reads each language through an adapter. These pages say what an adapter must write, so an agent can write one for a new language without reading anatomy's code.

- [The data format](format.md) describes the adapter document and the codebase document the Map draws, field by field. It says which fields come from the adapter, the config or anatomy. [The codebase document](codebase-document.md) and [Links](links.md) hold the rest of the fields.
- [The schema](anatomy.schema.json) is the JSON Schema for both documents and for `config.json`.
- [The adapter contract](adapter.md) gives an adapter's inputs and output, the config folder, how to read code through Git or a build, and what to report as unseen. It ends with how to run the checker.
- [The skill](skill/SKILL.md) is the short list of steps an agent follows to write an adapter and its config.

anatomy owns the format, the checker in `tools/check.mjs`, the Map, the since diff and the skill. Each language's adapter owns how that language is read. The config folder owns every judgement about one repository: its scope, its packages' roles, its outside systems, its entry files and its descriptions.

The TypeScript adapter in `adapters/typescript/` writes the adapter document for TypeScript and JavaScript. `anatomy build` in `tools/anatomy/` runs a config's adapter and builds the codebase document. Each has a README that says how to run it.
