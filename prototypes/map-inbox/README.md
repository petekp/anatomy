# anatomy Map of Inbox

Run `node tools/anatomy/anatomy.mjs serve` from the folder that holds `tools/`, and open http://127.0.0.1:4173/map.html. The page's scripts are ES modules, and browsers do not load modules from a page opened from disk. `--port <n>` picks another port.

The page draws the Map with real data: the Inbox repository at commit c553509e, read by the TypeScript adapter and built by `anatomy build`. `?repo=munari` draws Munari at commit e86432ce, and `?repo=anatomy` draws this repository. Any other `?repo=<name>` draws `data/<name>.js`, so a Map built for another repository opens the same way. Everything is plain HTML, CSS and JavaScript, with system fonts and no requests beyond the server on this machine.

## What is on the page

The canvas shows Inbox's six packages as regions, each with its modules inside. A module is a folder, or a group of files in one folder that share a name prefix, such as `domain/status-*`. Packages run in dependency order, two to a column, so each sits right of or below the packages it uses. Inside a region, modules fill a grid in the same order, so the ones it builds on come first. The files and tools the code calls sit in a strip at the far left. The host programs that run the code sit in a strip at the far right. Click any article to zoom into the columns view. It reads the same way as the canvas. What the node depends on is on the left, under "Depends on". The node is in the middle, and what depends on it is on the right, under "Depended on by". A tab in its header switches to "What depends on this", which lists everything that depends on the node, in columns that run outward to the right, nearest first.

An agent wrote every description on the page. The owner of Inbox has not reviewed them.

## Showing links on hover

Hovering or focusing an article on the canvas shows what it uses and what uses it, while the zoom is below 80%. From 80%, labels are at their reading size and many links would run off screen, so hovering draws no links and dims nothing. Once the camera settles past 80%, links that were showing fade out, and they return when the zoom drops below it again. Links to another region leave the hovered article's region together and cross to that region as one trunk. The trunk is labelled with the number of articles it reaches, gets heavier with that number, and splits only inside the region. From 80%, hovering or focusing an article whose kicker, summary or key names are cut off opens it in place. It grows downward over its neighbors, on the paper color with a ring and a shadow, and shows the whole summary and every key name. The articles it covers fade to 22%, as articles out of focus do. A wrapped line of key names never ends on a separator. Its key names sit 24 px below the summary's last baseline, and the article stays a whole number of 8 px units tall. Below 80% an article never opens, because its text is too small to read there. Links inside the hovered article's own region run in the gaps between articles and rows, so a line never crosses a label or a region title. A line turns only to get around an article or a label, or to move from one gap to another, and it ends with one straight approach into the article. A small arrowhead marks the end of a link that is used, links that import only types are fainter, and inferred links are dashed. The code is in `shared/links.js`.

The trunks keep an article with many links in other regions calm to read. They give up the weight of each single link: every branch inside a region is drawn the same, whatever the number of imports and calls behind it.

Links take their color from the marks at their two ends, on the canvas and in the columns view. A link holds the mark color of the article at its start for the first 40% of the way between its ends. It blends over the middle fifth and holds the mark color of the article at its end for the last 40%. A short blend keeps colors far apart on the wheel, such as blue and yellow, from turning grey along most of the link. An arrowhead takes the color of the article it points into. The colors come from `hue` in `shared/marks.js`, so they follow the light or dark setting with the marks. A link between two articles of one package keeps that package's color all along. A link to an outside system or a data store is grey at that end, like its mark. In the columns view, a side's curves cross the focus column's edge side by side, 4 px apart and centered on the title's mark. Where 4 px would run past one line of the title, they sit closer, but never under 2 px apart. From the edge each curve runs straight on toward the focus for 48 px and fades out over that stretch, so it reads as reaching into the focus. The fade changes opacity only, along a smoothstep, so neither of its ends shows as an edge. A curve stops 8 px short of any title text or mark in its way. When that leaves less than 48 px, the fade starts outside the column, so it is always 48 px long. On the "Depends on" side the title's mark sits on the column's edge, so those curves fade out just before it. A curve is drawn at 35% opacity, and at 80% while its neighbor is pointed at, the same as a canvas wire. In dark it is drawn at 70%, and at 100% while pointed at. A 1 px line of the same color reads fainter on a dark page: at 35% its APCA contrast is about Lc 9 in dark and Lc 26 in light. At 70% it is about Lc 27, so the two schemes match while the colors stay exactly the marks'.

## Inferred links

The adapter states most links from a statement that names the other file, such as an import. It infers the rest from a rule, such as two files that use the same file path. `adapters/typescript/README.md` lists the rules. The page shows an inferred link wherever it shows a link:

- On the canvas, a hover link is dashed when every link between the two articles is inferred. A trunk to another region is dashed only when every article it reaches is linked that way.
- In the columns view, the curve to a neighbor is dashed when every link to it is inferred, and a line under its name says how it was found, such as "Inferred from a shared file path". A neighbor with stated and inferred links keeps a solid curve, and its hover detail counts the inferred ones, as in "1 of 3 links inferred from a shared file path".
- "What depends on this" uses the same line under each name whose links to the column before it are all inferred.
- "Reads and writes" names how an inferred read or write was found.

The "Inferred links" switch under Options in the columns view hides them in every view above, the canvas included. The canvas has no control of its own for it. A feature's steps are written by an agent, not found by the adapter, so they stay. The choice is kept in the address as `?inferred=hidden`, so it survives a reload and every route. Hiding them leaves the layout alone: the map places packages and modules by every link, shown or not.

## Files on this machine

"Files on this machine" stands for the files and folders the code reads and writes outside the repository. On a package or module page, its row lists the names of those paths that the most files use, with "reads", "writes" or "reads and writes" beside each. Five names show, then "N more", which opens the rest. On a file page, the row lists each path the file uses, under its name. A path that the caller passes in sits under "Paths passed in by callers". A path no name covers sits under "Not named yet".

The names come from `pathNames` on the files store's node, which an agent wrote in the config's `descriptions.json`. A repo with no names shows a count on package and module pages, as in "reads 35 paths and writes 28, in 23 files", and the list of paths on a file page. Munari's code reads and writes no files through these calls, so its pages have no such row.

## Files nothing imports

A file page warns "Nothing in the repository imports this file." only when the file may be unused. That means no file imports it, and nothing runs it: no build, host manifest or other step. It also has no export its package publishes, and it is not a global declaration file. A global declaration file is a `.d.ts` with no top-level import or export, whose declarations need no import. The adapter records both facts: `entry` with its reason for a file something runs, and `global` for a global declaration file. The Inbox config's `entries` adds one file the adapter cannot find on its own, `hooks/compare-page/script.js`, which `scripts/build-compare-page.mjs` inlines into the compare page. Tests, scripts and config files are outside the config's scope, so they never appear on the map. At commit c553509e, no file gets the warning.

## Folder bands

Inside a package region, each folder that holds two or more modules sits on a lighter band, with the folder's name along the band's top edge. A module's label drops its folder, so "domain/ledger-*" reads "ledger-*" on the "domain/" band. The heading is set in a darker shade of the package's hue. Modules that are a whole folder, such as "runtime", stay off the bands. Labels never wrap. A name too long for its cell ends in an ellipsis and shows in full on hover.

## The columns view's header

The columns view opens with a header of two rows. The first holds Overview, which returns to the canvas, then the trail, Options and Search. The trail names each article above this one as an underlined link and ends with this one's name in plain, darker text. The second row holds tabs for the views of the article in focus: Neighbors and What depends on this. Options opens a menu with grouping and the inferred-links switch. A dot on Options marks a setting that differs from its default, and hovering the button names it. The canvas has a lighter bar: the repository's name and Search on one line. Each package's region names it with its mark and title, and clicking that title opens the package. It has no zoom buttons. Pinching or scrolling with Ctrl held zooms at the pointer. Plus and minus zoom by 1.3 times around the window's centre, and 0 fits the map to the window. Dragging, scrolling and the arrow keys move the map. The code is in `shared/header.js` and `shared/header.css`.

When the config gives a `tagline` or a `url`, both views also show what the repository is and where its code lives. The repository's name, its tagline and a "Copy agent prompt" button start a row at the top left. The code host's mark, which links to `url`, sits at the row's right end. On the canvas this row is the bar, and the mark comes before Search. In the columns view it is a new first row of the header, so everything in it sits where it sits on the canvas. A config's `note`, such as anatomy's "This Map shows anatomy's own code.", follows the tagline in the same style. A tagline too long for the line ends in an ellipsis and shows in full on hover. A Map whose config gives neither, such as Inbox's, shows only its name, as before.

"Copy agent prompt" puts a prompt on the clipboard that a visitor pastes into their coding agent. It tells the agent to get anatomy, follow `docs/skill/SKILL.md` on the repository it runs in, build and check the data, and open the Map. For a language with no adapter, it tells the agent to write one, as the skill says, or to stop and name the language. The text is in `shared/agent-prompt.js`. The button says "Copied" with a check for 1.6 s, in the same box, so nothing beside it moves. It is a bordered button in the style of Options, with an icon and a label, because no icon alone says "agent prompt". The code host's mark is an icon alone, because the mark is familiar and its tooltip names the host.

The header sits on the grid of the columns below it:

- It has the stage's three columns: 190 px to 1fr at the sides and 420 to 600 px in the middle, 104 px apart, inside 32 px margins and a 1440 px maximum width. Overview starts column 1, the trail and the tabs fill column 2, and Search ends column 3.
- Rows are 32 px, the height of every control. The first starts 16 px from the top, the second 16 px below it, and the columns start 40 px below the last row.
- The header stays at the top while the page scrolls. It spans the window, with margins that keep its columns on the stage's grid. Its background is the page's color. A 16 px strip below it fades to clear, so content scrolling under it dissolves instead of being cut at a hard edge. The strip takes no clicks. The header is 48 px tall, or 96 px with tabs. Focus and scrolling stop 8 px below the strip, so `scroll-padding-top` is 72 px, or 120 px with tabs. A header with the repository's tagline or link has a first row for them, 32 px tall and 16 px from the top, and its other rows move 48 px down. It is then 96 px tall, or 144 px with tabs, and `scroll-padding-top` is 120 px, or 168 px.
- The first row's name, tagline and code mark are 16 px lines, centred on the 32 px "Copy agent prompt" button, whose label shares their baseline. The name, tagline and button are 16 px apart, as on the canvas. The code mark takes clicks 8 px around it.
- A tab is a 28 px box with its text 8 px in, so the first tab's text starts at the column's edge. The chosen tab's 2 px underline sits on the tabs' 1 px rule, and it slides to a newly chosen tab.
- Options opens 8 px below its button with their right edges aligned. It has 16 px of padding and 16 px between its settings.
- "What depends on this" lays its content on two columns. The header keeps its three there, so it does not move when the view changes.
- In "What depends on this", each distance column is as wide as its longest name, rounded up to whole 8 px units, and at least 200 px. Columns are 40 px apart. A name never wraps, and its context lines wrap within the column. When the columns are wider than the view, the row scrolls sideways. An edge with more columns beyond it fades over 48 px, or 12% of the row when that is less, and an edge with nothing beyond it does not fade. The width rule uses `calc-size()`. A browser without it sizes each column to its longest name, with no rounding and no minimum.

Tab moves through Overview, the trail, Options, Search and the tabs. Esc closes one thing at a time: Search, then the Options menu, then a view other than Neighbors, then the columns view. After you change the view or a setting in the header, keyboard focus stays on the control you used, and Options stays open while you change its settings.

## Only what changes moves

A change that keeps the same article in focus updates the columns view in place: grouping, the inferred-links switch, the tabs, "N more" and opening a signature. An element that stays keeps its DOM node and does not fade, move or redraw. An element whose place changes slides there over 320 ms. One that arrives fades in, and one that leaves fades out where it was. The chosen tab's underline and the chosen grouping slide to the new choice, and a link curve that stays bends to its new ends. Repeated items carry a `data-key`, such as a neighbor's id, so the update can tell an item that stays from a new one. The code is `shared/morph.js`. A new focus and the zoom between the canvas and the columns view still run as view transitions. With reduced motion, the page changes without movement.

## The Interface section

A file's Interface section lists what it exports. A module's or package's section lists the names other code imports from it, in the same form. The section has no heading of its own: its first kind heading, such as "Functions 4" or "Types 5", starts it. On a module or package, one sentence above that heading says which names are listed, because a list of a module's functions would otherwise read as all of them. Names are grouped under these kind headings. Within a group, the name the most files import comes first, with ties in alphabetical order. The number after a name counts the files that import it.

A signature that lays out on one line with no doc comment, or that holds only a doc comment, shows in full and wraps when it is long. Any other signature shows one cleaned line at rest. Comments are removed, an object type shows its field and method names, and a destructured parameter shows the names it takes. An index signature or a mapped type keeps its key, as in `{ [k: string] }`. An object type written out after those names is left out, so `({ repo, commit }: { repo: string; commit: string })` reads `({ repo, commit })`. A named type stays, as in `({ a, b }: Options)`. A function with more than two parameters shows the first two and "…". That signature opens in place when you click it or press Enter or Space on it. Opened, it is laid out over several lines: parameters and fields one to a line, nested types and type arguments, such as those of `Pick<…>`, indented 2 characters, and each doc comment as a sentence above its field. A member starts its own line whether or not a ";" or "," comes before it, as in `{ a: A b(): B }`, and "readonly", "get" or "set" stays on the line of the name after it. A doc comment inside a field's type, such as one above each variant of a union, goes under that field, indented one more step, with the variant it describes. A quoted string stays in one piece, so a comma or bracket inside it does not start a line. Clicking the opened layout closes it. The code is `exportRow`, `readable` and `structure` in `shared/columns.js`.

A signature that opens shows how much it holds at the end of its name line, such as "3 params", "6 fields" or "9 lines", with a small down arrow. The count names the parameters of a function or the fields of an object type when there are two or more. Variants laid out under a field count as part of that field. Otherwise it counts the lines the opened layout shows, doc comments included. It is set in 12 px muted gray. On hover it fills like a header tab, and when the signature opens the arrow turns over. A signature shown in full has no count and no pointer cursor. Of 2,756 signatures, 912 open. A count was chosen over a bare disclosure arrow because it also says how much is hidden. It sits at the right so that every name still starts at the column's left edge.

A file in an import cycle is flagged. A cycle here is a set of two or more files that each reach every other through imports that run. One file that imports itself is a cycle too. Inferred imports count while "Show inferred links" is on. Type-only imports are left out, because TypeScript erases them. Loops between module groups are not flagged. The focus column names the files in the loop on each of those files' pages and on their modules' pages. In "Depends on", a "cycle" tag marks a neighbor when an import to it is part of the loop. Its tooltip names the files. Inbox at c553509e has no such cycle, so no page shows one.

A short label beside a name never wraps or shrinks. The name beside it wraps instead. This holds for the "cycle" tag on a neighbor, the file count on a part, the counts and kind words under a title, and the signature count. A path under a title can still wrap.

Signatures are colored by token, closed and opened alike. Types are slate, quoted strings olive, and literal values such as `null`, `true` and numbers plum. Field and parameter names are dark gray. Keywords and punctuation keep the signature's own color, muted gray on a closed row and dark gray when opened. The three hues sit between the package marks' hues at under half their chroma, so a type does not read as a package. Every token color has at least 4.5:1 contrast on the page and on the wash. Shiki tokenizes each signature when the data is built, and `data/inbox-highlight.js` keeps one letter per word for the token's kind. The page splits a signature into the same words and colors each word it shows by its letter.

The page follows the system's light or dark setting, with no toggle. Each color in `shared/base.css` is a `light-dark()` pair, so every rule is written once. In dark, each package mark in `shared/marks.js` keeps its hue and chroma at lightness 0.68. That gives 4.5:1 or more against the page, its region, its band and the wash. A region's tint is lightness 0.235, and a band heading 0.8 with chroma at most 0.07. A folder band shows the page through its region in both schemes. It is white at 50% in light and the page color at 80% in dark, so it stays within 1.01:1 of the page. Dark token colors sit at lightness 0.74 to 0.75, with 4.5:1 or more on the page and the wash. The faint gray used for separators, the search placeholder and column-heading counts stays below 4.5:1 in both schemes.

The section sits on the grid:

- Names, signatures and kind headings start at the middle column's left edge, and the count ends at its right edge. The count stands on the name's baseline.
- A row is 56 px: 8 px of padding, a 24 px name line, a 16 px signature line, 7 px of padding and a 1 px rule. Each extra line of a wrapped signature adds 16 px. A name with no signature makes a 40 px row. A kind heading is 24 px tall, 24 px below the group before it. On a module or package, the sentence above the first kind heading is a 16 px line, 16 px above it.
- Routes, messages, commands, tools and screens follow the exports in their own rows, which keep the columns view's usual row style and are not on this grid.
- Opened, code lines are 16 px and doc comments 20 px, with 8 px above each doc comment.

## What changed since you last looked

The repository page and each changed part's page show what changed in the code's shape since a baseline commit. On Inbox the baseline is `ae6201ee` from 11-20, and the Map draws `c553509e` from 11-27. A repository with no comparison data, such as Munari, shows no change marks, and its pages look as they did before.

The repository page has a section above its package list. It counts the files, moved files, modules, links and exports that changed, then gives a few sentences that link to the changed parts. An agent wrote those sentences for this pair of commits. A module page has the same counts for that module, followed by its changed exports, when anything in it changed. A module where nothing changed gets no section. Package and file pages get no section, but their rows in a page's list of parts carry the marks below.

Each count is a sign and a number in the change's color, then words in the text color. Beside a row's name, a file count such as "+3 files" takes the color and weight whole. A green "+37" means added, a red "−4" removed and an amber "~11" changed. "»" marks moved files, in the text color, because a move is neither an addition nor a removal. The signs never sit on a package mark, so their hues are not read as a package. A part that did not exist at the baseline carries a green "New" tag. A neighbor whose link to the focus is new carries "New link". A removed export is struck through. In a changed signature, removed text is struck through on a red tint and added text sits on a green tint. A signature shows its first three changes, with about 24 characters of kept text around each, and "N more changes" after them. A change longer than 96 characters is cut at a word in its middle. Comment-only changes to a signature do not count as changes.

The page keeps the commit it showed last and the one before that in `localStorage`, under `anatomy.shown.<repo>`. Only the baseline has comparison data, so the page always compares with it. The heading reads "Since you last looked, 11-20" while the commit shown before is the baseline, and "Since 11-20" otherwise. "Compare with another commit" opens a menu that lists the one commit there is data for.

The section sits on the grid:

- It starts 40 px below the content above it. Its heading line is 24 px.
- The counts start 8 px below the heading. Every line of counts or sentences is 24 px, and paragraphs are 8 px apart. The export counts sit 8 px below the other counts.
- A tag is 16 px tall and sits inside its line, so it never makes a line taller.
- The changed exports follow the counts after 16 px. A row is 8 px of padding, a 24 px name line, a 16 px line per line of signature, 7 px of padding and a 1 px rule. So rows are 40, 56 or 72 px, growing in 16 px steps.

The code is `shared/since.js` and `shared/since.css`. The change colors are `light-dark()` pairs in `shared/base.css`, and `npm run check:contrast` checks each one on the page and on the wash.

## Not on the Map

The repository page ends with a list of the code the Map leaves out. It comes from `repo.notShown` in the data, which `anatomy build` writes. Languages the adapter does not read come first, such as Shell or Swift. Then come tests, then folders and loose files out of scope, largest first. Each row gives the reason the part is left out, the number of files and their size in KB or MB, counted in powers of 1,000. A folder's reason comes from `notShown` in the config's `descriptions.json`. A language reads "The Map does not read this language", tests read "Tests, fixtures and mocks", and a folder with no reason reads "Left out by the config". A folder shows as a path in the monospace face. Loose files read "Other files in" and their folder.

The list shows six rows and an "N more" button. A repository with no such code shows no section.

The section sits on the grid:

- Its heading starts 48 px below the last package's text and is 24 px tall, like "Since you last looked".
- Column headings, "Code", "Reason", "Files" and "Size", start 8 px below the heading, on a 16 px line in 12.5 px medium.
- The rows start 8 px below the column headings. Each row is 24 px, and the first row after the languages sits 8 px lower.
- The name, the reason, the file count and the size are four columns of a CSS grid, 24 px apart. The reason is 12.5 px muted gray on the name's baseline and never wraps. The counts align right in tabular figures, on the name's baseline. The table is only as wide as its longest row.
- A name too long for the column ends in an ellipsis, and its tooltip gives it whole.
- "N more" sits 8 px below the last row, on a 24 px line.

The code is `notShownSection` in `shared/columns.js`, with its styles at the end of `shared/columns.css`.

## The grid

Every length on the canvas comes from this section. Lengths are in canvas pixels, which equal screen pixels at 100%. The base unit is 8 px, and every length is a whole number of units, except the few type-relative offsets listed under Type.

Columns:

- A cell is 264 px wide (33 units). That holds about 13 monospace characters at Fit, enough for every module label once it drops its folder.
- Cells in the left strip are 400 px wide (50 units), the narrowest that holds "Claude Code plugin storage" on one line at Fit.
- The gutter between cells is 32 px (4 units).
- A package region is two cells wide, or three when it holds more than eight modules. Only Shared modules does, with twelve. In two columns its three folders would make its column of regions 320 px taller than any other, and Fit would shrink every label. Shared types, above it, takes the same width so the two line up.

Rows:

- A cell is 128 px tall (16 units), and the row gap equals the gutter, 32 px. Rows repeat every 160 px.
- A region's title takes its first row. Its first plain row starts 224 px below the region's top: 64 of padding and one 160-px row.
- A band starts one gutter (32 px) below the row or band above it. Cells after a band start one region padding (64 px) below its bottom edge, so they read as outside it. A region that ends in a band ends one band inset (32 px) below it, as it does beside it. In regions without bands, every cell top lies on a line 224 + 160k px below the region's top.

Regions and bands:

- Region padding is 64 px, two gutters. Regions are 64 px apart.
- A band's edge is one gutter (32 px) inside the region's edge, so it falls halfway through the region's padding. The band keeps one gutter beside its cells and 16 px below them. A cell's last line of text sits 16 px above the cell's bottom, so the band ends one gutter below that text.
- A band's top edge is 80 px (half a row) above its first cell. The heading's baseline sits 40 px below that edge, and the first cell starts 40 px below the baseline. At 100%, about 31 px separate the edge from the heading's capitals, close to the band's 32 px side padding. About 45 px separate the heading from the first label's capitals, so the heading stands apart from the row it names. At Fit the heading grows to label size. Its capitals sit about 19 px below the edge and 43 px above the first label's capitals. At both zooms the heading sits nearer the band's edge than its first row, so it reads as the band's label. Its baseline is 56 px above the first label's at 100% and 64 px at Fit. Rows of labels are 160 px apart, so the heading never looks like one more row.
- A band heading's color has 6.2:1 contrast with the band in Shared modules and 6.5:1 in Claude Code mod, the two packages with bands. Every package's shade clears 5.8:1 against its own band. Module labels are 17.6:1, so the heading stays quieter than the labels it names.
- Each corner radius is half the padding inside it: 32 px for a region (64 of padding), 16 for a band (32 beside its cells) and 8 for a card's hover background. The hover background reaches 16 px beside a cell and 8 px above and below it.

Type, as size over line height:

- 12/16 px: kickers and key names. Band headings are 12 px at 100%, on one line, in the package's hue darkened to oklch lightness 0.48 with chroma at most 0.1. On a dark page it is lightened to 0.8 with chroma at most 0.07.
- 15/24 px: module labels and summaries.
- 32 px: region titles. They are one line, so they have no line height.
- As the camera zooms out from 80% to 42%, labels grow to 1.9 times their size and region titles to 1.4 times. Band headings grow from 12 px to the labels' largest size, 28.5 px, and differ from the labels in color and by the folder's trailing slash. All three reach their largest size at the same zoom, so Fit (37.5% on a 1440 × 900 window) shows them at their largest.
- A module label's first baseline sits 16 px below its cell's top at 100% and 24 px at Fit. A region title's baseline, and the strip titles beside it, sit 24 px below the top at 100% and 32 px at Fit. Between the two zooms, baselines move with the type size.
- Below a label at 100%, the kicker, the two summary lines and the key names sit on baselines 24 px apart: 40, 64, 88 and 112 px below the cell's top. The key names stay on 112 under a one-line summary too. Data stores and outside systems have no key names.
- An identity mark is 0.85 of its label's font size tall, about 1.2 times the label's cap height, rounded to an even number of screen pixels. A figure has four rows of cells, so on a 2x screen each row then covers whole device pixels. Its width follows its figure. Its center sits at the middle of the capitals of the label's first line, rounded to whole device pixels on a 2x screen. A figure's filled rows are centered in its box, so a figure with empty top or bottom rows is centered on what it draws. On the canvas it sits at the cell's left edge, with 0.45 of the label's size between it and the text, and the text below the label starts where the label starts.
- The same rule sizes every mark in both views: the neighbor lists, the parts and features of the focus, reads and writes and search. A mark is shorter than its line, so it does not change a row's height. The focus title follows the rule at its own size. Its mark stands left of the title, centered on the capitals of the title's first line, 0.85 of the title's font size tall: 40 px beside a 46 px title and 28 px beside a 32 px code title. It is 0.45 of the title's font size from the title, 20.7 px and 14.4 px, the same ratio as on the canvas. The mark and the title travel together when the canvas zooms to the columns view.
- Under the focus title, one line in 12.5 px muted text says only what the title, its mark and the trail do not show. On a file, that is its path and its length in lines. On a module, it is the file-name rule or folder and the number of files. On a package, it is its role and the number of files. A muted bullet separates the parts. The kind is named only where nothing else shows it: "Feature", "Data store" and "Outside system".
- A feature's mark is a staircase of six cells in ink, a route through the code. Every node's figure is mirrored left to right, so the lopsided staircase never matches one.

Columns view:

- In a feature's path through the code, each package heading's baseline sits 40 px (5 units) above the baseline of its first file's name.
- A page's list of parts starts with a heading that names and counts them: "Packages" on the repository page, "Modules" on a package and "Files" on a module. It has the style of the Interface section's kind headings, such as "Functions 2". Its 16 px line, 7 px of padding and 1 px rule make 24 px (3 units). It sits in the section's 44 px gap below the summary, and the first part starts right under its rule, as an Interface row does.

Canvas bar:

- The bar's line is 16 px tall and starts 16 px from the top. The canvas starts 8 px below it, at 40 px. With a tagline or link, the bar's row holds the 32 px "Copy agent prompt" button, so it is 32 px tall and the canvas starts at 56 px. Its items are 24 px apart, and the name, tagline and button 16 px apart. The line box sits on the grid here, as in the columns view's header.

Camera:

- Fit picks the largest zoom, at or below what fits the window, at which 8 canvas px make a whole number of screen pixels. The camera moves in whole screen pixels. So every edge falls on a pixel at 100% and at Fit.

Hover links:

- A link inside a region runs 16 px (half a gutter) from the cells, halfway through a band's padding. A link between regions runs 32 px from the region's edge.
- A link ends 8 px from the mark at 100% and 16 px at Fit, level with the mark's centre.
- Ports and lanes sit on whole screen pixels, and a line an odd number of pixels wide is drawn half a pixel over, so a 1-px link fills one row of pixels at 100%.

## Where the data comes from

`data/inbox.json` is the codebase document `anatomy build` writes, and `data/inbox.js` is the same data as a script that `map.html` loads before the modules run. `load-data.js` picks which repository's scripts to load from `?repo=`. `data/munari.json` and `data/munari.js` are the same for Munari, and `data/anatomy.json` and `data/anatomy.js` for this repository. To rebuild them, run this from the folder that holds `tools/`:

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
node tools/anatomy/anatomy.mjs export --data anatomy --out <folder>
```

The build runs each config's adapter, which reads the repository through Git only, so its working tree does not matter. Run `npm ci` in `adapters/typescript` once first.

`data/inbox-highlight.js`, `data/munari-highlight.js` and `data/anatomy-highlight.js` hold the signature colors. Rebuild them after the data, from this folder:

```
npm install
npm run highlight
npm run highlight -- munari
npm run highlight -- anatomy
```

The script is `tools/highlight.mjs`. It runs shiki, pinned in `package.json` as a development dependency, with its JavaScript regex engine. The page itself loads no package.

`shared/fade.css` holds the edge fades of the scrolling row in "What depends on this". It is built from tw-fade and Tailwind CSS, pinned in `package.json`, for the classes the page uses, with no Tailwind preflight or other styles. Rebuild it with `npm run fade` after changing those classes in `tools/fade.mjs`.

`data/inbox-since.js` holds what changed between the baseline and the commit the Map draws. Rebuild it after the data, from this folder:

```
node tools/since.mjs --repo ~/Code/inbox --baseline ae6201ee --config ../../configs/inbox \
  --data data/inbox.json --summary ../../configs/inbox/since-ae6201ee.json --out data/inbox-since.js
```

It builds the baseline's codebase document with the same config and adapter, through Git only, and compares it with `data/inbox.json`. With `--baseline-data <document.json>` in place of `--repo`, `--baseline` and `--config`, it reads a baseline document already built. `since-ae6201ee.json` holds the sentences an agent wrote about the two commits, which the output marks `by: agent`. Two runs with the same inputs write identical bytes.

## Identity marks

Each node has one mark, drawn the same way on the canvas, in the columns view and in search results. Hue always encodes the package. Colour is one of the few attributes that guide visual search (Treisman & Gelade 1980; Wolfe & Horowitz 2004). It stays reliable only with a handful of well-separated hues (Healey 1996; Ware 2012). Hue and shape behave as separable dimensions, so a reader can attend to one without the other getting in the way (Garner & Felfoldy 1970; Ware 2012).

So shape carries a second channel. Each node gets a figure, a mirrored 3×4 pattern picked from its path. No two nodes in the same package share a figure, so hue and figure together belong to one node. Distinct generated icons helped people find and remember files in VisualIDs (Lewis et al. 2004). People hold a great deal of object detail in long-term visual memory, at least for photographs of real objects (Brady et al. 2008). Whether that carries over to small abstract figures is untested here.

Marks stay small and quiet, so the names stay the strongest thing on the page. Healey & Enns (2012) survey the perception research behind these choices. `FINDINGS.md` lists each design change real data needed and why.

Sources:

- Brady, T. F., Konkle, T., Alvarez, G. A., & Oliva, A. (2008). Visual long-term memory has a massive storage capacity for object details. PNAS 105(38).
- Garner, W. R., & Felfoldy, G. L. (1970). Integrality of stimulus dimensions in various types of information processing. Cognitive Psychology 1(3).
- Healey, C. G. (1996). Choosing effective colours for data visualization. IEEE Visualization '96.
- Healey, C. G., & Enns, J. T. (2012). Attention and visual memory in visualization and computer graphics. IEEE TVCG 18(7).
- Lewis, J. P., Rosenholtz, R., Fong, N., & Neumann, U. (2004). VisualIDs: automatic distinctive icons for desktop interfaces. ACM TOG 23(3), SIGGRAPH 2004.
- Treisman, A., & Gelade, G. (1980). A feature-integration theory of attention. Cognitive Psychology 12(1).
- Ware, C. (2012). Information Visualization: Perception for Design, 3rd ed. Morgan Kaufmann.
- Wolfe, J. M., & Horowitz, T. S. (2004). What attributes guide the deployment of visual attention and how do they do it? Nature Reviews Neuroscience 5.
