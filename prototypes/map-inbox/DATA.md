# Where the data comes from

`data/inbox.json` is the codebase document `anatomy build` writes, and `data/inbox.js` is the same data as a script that `map.html` loads before the modules run. `load-data.js` picks which repository's scripts to load from `?repo=`, when `node tools/anatomy/anatomy.mjs serve` serves this folder. `data/munari.json` and `data/munari.js` are the same for Munari, and `data/anatomy.json` and `data/anatomy.js` for this repository. To rebuild them, run this from the folder that holds `tools/`:

```
node tools/anatomy/anatomy.mjs build --repo ~/Code/inbox --commit c553509e --config configs/inbox \
  --out prototypes/map-inbox/data/inbox.json --js prototypes/map-inbox/data/inbox.js
node tools/anatomy/anatomy.mjs build --repo ~/Code/munari --commit e86432ce --config configs/munari \
  --out prototypes/map-inbox/data/munari.json --js prototypes/map-inbox/data/munari.js
node tools/anatomy/anatomy.mjs build --repo . --commit <commit> --config configs/anatomy \
  --out prototypes/map-inbox/data/anatomy.json --js prototypes/map-inbox/data/anatomy.js
```

anatomy's own data leaves out `prototypes/map-inbox/data/`, so a commit can hold the data built from the commit before it.

To put one repository's Map on a static host, write its folder with `anatomy export`, as [its README](../../tools/anatomy/README.md) says. anatomy.pete.design shows anatomy's own Map, from this command:

```
node tools/anatomy/anatomy.mjs export --data prototypes/map-inbox/data/anatomy.json --out <folder>
```

The build runs each config's adapter, which reads the repository through Git only, so its working tree does not matter. Run `npm ci` at the repository's root once first.

`data/inbox-highlight.js`, `data/munari-highlight.js` and `data/anatomy-highlight.js` hold the signature colors. Rebuild them after the data, from the folder that holds `tools/`:

```
node tools/anatomy/anatomy.mjs highlight --data prototypes/map-inbox/data/inbox.json
node tools/anatomy/anatomy.mjs highlight --data prototypes/map-inbox/data/munari.json
node tools/anatomy/anatomy.mjs highlight --data prototypes/map-inbox/data/anatomy.json
```

`anatomy highlight` runs shiki, pinned in the root `package.json`, with its JavaScript regex engine. The page itself loads no package.

`shared/fade.css` holds the edge fades of the scrolling row in "What depends on this". It is built from tw-fade and Tailwind CSS, pinned in this folder's `package.json`, for the classes the page uses, with no Tailwind preflight or other styles. Rebuild it with `npm ci` and then `npm run fade`, in this folder, after changing those classes in `tools/fade.mjs`.

`data/inbox-since.js` holds what changed between the baseline and the commit the Map draws. Rebuild it after the data, from this folder:

```
node tools/since.mjs --repo ~/Code/inbox --baseline ae6201ee --config ../../configs/inbox \
  --data data/inbox.json --summary ../../configs/inbox/since-ae6201ee.json --out data/inbox-since.js
```

It builds the baseline's codebase document with the same config and adapter, through Git only, and compares it with `data/inbox.json`. With `--baseline-data <document.json>` in place of `--repo`, `--baseline` and `--config`, it reads a baseline document already built. `since-ae6201ee.json` holds the sentences an agent wrote about the two commits, which the output marks `by: agent`. Two runs with the same inputs write identical bytes.
