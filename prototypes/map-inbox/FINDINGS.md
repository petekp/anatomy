# Findings: the Map on Inbox

The Map works on a real repository once it tells type-only imports apart from imports that run. Without that split, its cycle flags were wrong for Inbox. Below: what Inbox showed, what the extractor misses, and which design assumptions held. Inbox is read at commit c553509e.

## What the real data showed

- No Inbox package has a file that other packages import through. Every import between packages goes straight to a file deep inside another, so a package has no exported interface. The page now lists the names other packages import from it instead.
- 1,513 of the 3,832 imports (39%) import only types. Counted with them, 28 pairs of modules import each other. Counted without them, 18 pairs do, and 17 of those sit inside one folder: a folder's own files and a name group split from it (13), or two name groups (4). The one pair across folders is `hooks/mod` ↔ `hooks/pane`. Runtime imports between files form no cycle. That holds for the 2,296 found in the code and for the one dynamic import the extractor inferred. Imports that run follow core's layer order (domain, view, runtime, remote) with no exceptions, as Inbox's `docs/checks.md` requires.
- Folders are large, and file names carry the structure. Modules hold 1 to 42 files, and seven hold 30 or more. Names such as `status-*` and `pane-row-*` group files inside a folder. The extractor splits these into modules. "src (other files)" still names a module in three packages.
- The three host packages and the Herdr look share one dependency rank, so one column per rank made a tall strip.
- Identity marks are near their limit. Core has 154 nodes and the glyph set has 210 figures, so each still gets its own figure. By eye, figures in one hue are hard to tell apart at that count. This was not tested with people.
- 9 of the 74 steps in Inbox's features rest only on type-only imports. Inbox passes its dependencies in as objects at run time, so the code that does the work often imports only the type.

## What the extractor gets wrong or cannot see

- It cannot see dependencies passed in at run time. Files written through an injected `fs` make no edge, so the files the Herdr look and the hosts exchange (published sessions and presses) do not show.
- The Codex tab reaches its server through MCP tool calls (`inbox_view`, `inbox_press`, `inbox_tab_page`). The extractor makes no edge for that.
- Codex declares its hook events in `codex/plugin/hooks/hooks.json`, which is not parsed, so the map shows Codex sending no events. Herdr events are not detected. Subcommands such as `/inbox demo` are not detected either.
- Three of the seven tools have no summary: `record`, `close` and `order_prs`, the tools the agent writes to the inbox with. Functions build their descriptions, so there is no string literal to read.
- What "Files on this machine" holds is shown as raw path expressions.
- `ps`, `sysctl` and `sh` map to no outside system. The extractor lists them under `extraction.programsWithNoSystem`.
- A dynamic `import(url)` in `codex/src/server-main.ts` loads the handler. The extractor sees only its type import.

## Which design assumptions held

- These held: the zoom between canvas and columns, fixed regions, the columns view, and "What depends on this". A frame-by-frame check found no jumps in either direction.
- "What depends on this" held only once it stopped at outside systems. Before that, every file that touches Claude Code looked like a dependent.
- "A package has an interface" failed for Inbox (see above).
- "Hue plus figure identifies a node" is strained at Inbox's size (see above).
- "A module is a folder" and "names are short" failed.
- "One column per rank" failed.
- "Users on the left" failed. On the canvas it put the four hosts first and the shared code in the middle, which hid that every host builds on core. Both views now put what a node depends on at the left and what depends on it at the right.

## Scope

The map covers product code only: `core`, `hooks` (the mod, the pane, `register.tsx` and the compare page), `codex/src`, `herdr/src`, `omp/src` and `types/parts`. It leaves out tests, evals, fuzz runs, scripts, prototypes, docs, videos, `dist` and generated files. Tests import nearly everything, so they would fill every "what depends on this" list.

## Design changes for real data

1. Package hues come from one palette, given out largest package first.
2. Packages are named by what they are ("Shared modules", "Codex plugin"). The folder name shows under the title.
3. Module names are their path inside the package ("src/tab-*", "domain (other files)"), set in monospace. On the canvas a label drops the folder its band already shows and stays on one line.
4. A module's kind line says what it is: "Files named ledger-* in core/domain/", or "Folder hooks/mod/, the files no name group took".
5. Lists separate package and module with " · ". A context line is dropped when it repeats the name.
6. The page adds a "call" link kind and labels type-only imports in neighbor lists.
7. The Interface section lists the tools a file registers. A package that other packages do not import through one file shows the names they import from it.
8. The cycle flag marks only files in a cycle of imports that run. Type-only imports and loops between module groups never flag.
9. "What depends on this" stops at outside systems.
10. The repository's "Outside the code" list holds host programs as well as data. In the columns view it sits on the left with everything else the code uses, because every edge to a host program points from Inbox's code to the host. The canvas puts host programs at the far right instead, because they load Inbox's code (see 11).
11. The canvas puts foundations first. Packages run in dependency order, two to a column, top to bottom and then left to right: Shared types above Shared modules, then Codex plugin above Herdr look, then Claude Code mod above omp extension. Each package sits right of or below every package it uses.
    - Inside a region, modules fill the grid in the same order, reading left to right and top to bottom. Folders are ranked by the imports that run between them, so Shared modules reads domain, view, runtime, remote, which is the order in Inbox's `docs/checks.md`. Each folder with two or more modules starts a band on a new row. Modules that are whole folders share rows outside the bands.
    - Outside the code splits in two. The files and tools the code calls (files on this machine, plugin storage, Git, GitHub CLI) are foundations, so they sit at the far left. The host programs that load Inbox's code (Claude Code, Codex, omp, the Herdr app) use it, so they sit at the far right.
12. Each description ends with "Written by an agent." The canvas lede says the same.
13. Fixes for crashes: the glyph assignment stops looping when a hue runs out of figures. The repository view looked its glyph up under a different key than it was stored.
14. The zoom crossfades without a blank moment. The incoming page fades in over the outgoing one, so no pale frame shows partway through a zoom. On zoom-out, the canvas fades in over the first 120 ms while the columns content fades out until about 300 ms. On zoom-in, the canvas stays until 200 ms and fades out by 400 ms, while the columns content rises in from 140 ms. These timings are in `shared/base.css`.
15. The canvas sets every length on one 8-px grid, written down in README.md's "The grid" section.
    - Type comes in three sizes: 12 px for kickers, key names and band headings, 15 px for labels and summaries, and 32 px for region titles. When zoomed out, labels grow up to 1.9 times, region titles up to 1.4 times, and band headings to the labels' largest size. At Fit on a 1440 × 900 window (37.5%), labels show at 10.7 px.
    - Each article fills a 264 × 128 cell, with 32 px between cells, 64 px of region padding and 64 px between regions. Every cell top lies on a line 224 + 80k px below the canvas top, so rows in neighbouring regions line up or sit exactly half a row apart.
    - Package regions are two cells wide, or three for Shared modules and Shared types above it. Region titles do not wrap. The strip titles share a baseline with the region titles.
    - Each identity mark is one cap height tall, rounded to whole screen pixels. It stands on the label's first baseline, 0.45 of the label's size from it. The text under a label starts under the label, not under the mark.
    - A summary on the canvas shows two lines; the columns view shows it whole. The key names always sit on the cell's last baseline.
    - Measured at 100% and at Fit, 0 of 538 and 0 of 403 positions fall off the grid.
16. Hover links are bundled by region. With one curve per link from cell to cell, an Inbox article with many links sent a dozen curves to one point, across labels and through regions the links had nothing to do with. Now links to another region cross to it as one trunk labelled with the number of articles it reaches, and split only inside that region. Links inside the hovered article's own region run in the gaps between articles. An arrowhead marks the end of a link that is used, and links that import only types are fainter.
17. The columns view reads like the canvas. What the focused node depends on is on the left, the node is in the middle, and what depends on it is on the right. "What depends on this" puts its distance columns to the right of the node, nearest first. The cycle flag stays on the list of what the node depends on.
18. Module names wrapped at Fit: 18 labels took two lines, because a name such as "domain/ledger-*" carries its folder. Now each folder that holds two or more modules sits on a lighter band with the folder's name along its top, and a label drops its folder. No label wraps at Fit or at 100%. Pete chose this design over two others, folder headings and roles.
