/* Variant B. A fixed map: each package is a region, always in the same place, with its modules inside.
   Marks: hue is the package, and no two nodes in a package share a figure. */
import { model, name } from './shared/nodes.js';
import { start } from './shared/core.js';
import { useMarks, tint, shade } from './shared/marks.js';
import { render, update, settle } from './shared/columns.js';
import { Canvas } from './shared/canvas.js';

document.title = 'anatomy · Map of ' + model.repo.title;

useMarks('glyph');

var packages = model.tops.filter(function (t) { return model.node(t).kind === 'package'; });
var ends = model.tops.filter(function (t) { return model.node(t).kind !== 'package'; });
/* Outside the code splits by direction of use. Host programs load Inbox's code, so they sit right of the packages they run.
   Files and tools the code calls are foundations, so they sit at the far left. */
var hostPrograms = ends.filter(function (t) { return model.node(t).location === 'Host program'; });
var usedOutside = ends.filter(function (t) { return hostPrograms.indexOf(t) < 0; });
function runs(e) { return e.kind === 'import' && !e.typeOnly; }

/* Foundations first: packages in order of dependency rank, two to a column, top to bottom and then left to right.
   So each package sits right of or below every package it imports. Type imports count here, since Shared types holds only types.
   File reads and writes between packages do not count: they run both ways, between programs that load the code side by side. */
var pRank = model.ranks(packages, { keep: function (e) { return e.kind === 'import'; } }).rank;
var ordered = packages.slice().sort(function (a, b) { return pRank.get(b) - pRank.get(a); });
var columns = [], PER_COLUMN = 2;
for (var i = 0; i < ordered.length; i += PER_COLUMN) columns.push(ordered.slice(i, i + PER_COLUMN));

/* A region's modules in reading order, foundations first. Folders are ranked by the imports that run between them,
   so core reads domain, view, runtime, remote. Inside a folder, modules are ranked the same way. */
function inLayers(p) {
  var mods = model.kids.get(p).slice();
  var folderOf = new Map(mods.map(function (m) { return [m, model.node(m).folder || '']; }));
  var folders = Array.from(new Set(mods.map(function (m) { return folderOf.get(m); })));
  var fRank = model.ranks(folders, { keep: runs, owner: function (leaf) { return model.top(leaf) === p ? folderOf.get(model.at(leaf, 2)) || null : null; } }).rank;
  folders.sort(function (a, b) { return fRank.get(b) - fRank.get(a) || a.localeCompare(b); });
  return [].concat.apply([], folders.map(function (f) {
    var inFolder = mods.filter(function (m) { return folderOf.get(m) === f; });
    var mRank = model.ranks(inFolder, { keep: runs }).rank;
    return inFolder.sort(function (a, b) {
      return mRank.get(b) - mRank.get(a) || (model.node(b).grouping === 'folder') - (model.node(a).grouping === 'folder') || name(a).localeCompare(name(b));
    });
  }));
}

/* A module's folder inside its package: 'domain' for core/domain, '' for the package's own folder. */
function folderIn(id) {
  var folder = model.node(id).folder || '', p = model.top(id);
  return folder === p ? '' : folder.slice(p.length + 1);
}
/* A module's name without its folder, which its band or its region already shows. */
function nameInFolder(id) {
  var full = name(id), folder = folderIn(id);
  if (!folder) return full;
  if (full.indexOf(folder + '/') === 0 || full.indexOf(folder + ' ') === 0) return full.slice(folder.length + 1);
  return full;
}

/* A region's modules as groups in reading order. Each folder that holds two or more modules is a band,
   titled with the folder. Modules that are whole folders form a group with no band.
   A region whose modules share one folder has a single group and no band. */
function groupsOf(p) {
  var ids = inLayers(p), groups = [];
  ids.forEach(function (id) {
    var folder = folderIn(id);
    var shared = ids.filter(function (o) { return folderIn(o) === folder; }).length > 1;
    var last = groups[groups.length - 1];
    if (last && last.band === shared && (!shared || last.title === folder + '/')) last.ids.push(id);
    else groups.push({ band: shared, title: shared ? folder + '/' : null, ids: [id] });
  });
  if (groups.length < 2) groups.forEach(function (g) { g.band = false; g.title = null; });
  return groups;
}

function display(id) { return { label: model.node(id).kind === 'module' ? nameInFolder(id) : name(id) }; }

/* The grid. README.md's "The grid" section explains each length. */
var CELL_W = 264, STRIP_CELL_W = 400, CELL_H = 128, GUTTER = 32, PAD = 64, REGION_GAP = 64;
var ROW = CELL_H + GUTTER, HALF_ROW = ROW / 2;
var BAND_INSET = 32, BAND_HEAD = 80, BAND_FOOT = 16;
var MAX_MODULES_IN_TWO_COLUMNS = 8;
function gridWidth(cols) { return cols * CELL_W + (cols - 1) * GUTTER; }
var OUTSIDE_FILL = 'light-dark(oklch(0.965 0.004 75), oklch(0.245 0.003 75))';

var canvas = Canvas({
  display: display,
  build: function (c) {
    function strip(ids, title, x, cellW) {
      c.label(title, x + PAD, PAD).style.width = cellW + 'px';
      ids.forEach(function (id, i) { c.place(id, x + PAD, PAD + (i + 1) * ROW).style.width = cellW + 'px'; });
      var h = PAD + (ids.length + 1) * ROW - GUTTER + PAD;
      c.region({ x: x, y: 0, w: cellW + PAD * 2, h: h, fill: OUTSIDE_FILL });
      return x + cellW + PAD * 2 + REGION_GAP;
    }
    /* Places a package's title and its groups from the region's top-left corner, and returns the region's height.
       Each group starts a new row. A band starts one gutter below what is above it. Cells after a band start
       one region padding below it, and a region that ends in a band ends one band inset below it. */
    function packageRegion(p, x, y, w, cols) {
      var left = x + PAD, bottom = y + PAD + CELL_H, afterBand = false;
      c.place(p, left, y + PAD, 'lead').style.width = gridWidth(cols) + 'px';
      groupsOf(p).forEach(function (g) {
        var rows = Math.ceil(g.ids.length / cols), top;
        if (g.band) {
          var bandTop = bottom + GUTTER, bandHeight = BAND_HEAD + rows * ROW - GUTTER + BAND_FOOT;
          c.band({ x: x + BAND_INSET, y: bandTop, w: w - BAND_INSET * 2, h: bandHeight });
          c.label(g.title, left, bandTop, 'group').style.color = shade(p);
          top = bandTop + BAND_HEAD;
          bottom = bandTop + bandHeight;
        } else {
          top = bottom + (afterBand ? PAD : GUTTER);
          bottom = top + rows * ROW - GUTTER;
        }
        g.ids.forEach(function (id, k) { c.place(id, left + (k % cols) * (CELL_W + GUTTER), top + Math.floor(k / cols) * ROW); });
        afterBand = g.band;
      });
      return bottom + (afterBand ? BAND_INSET : PAD) - y;
    }
    var x = usedOutside.length ? strip(usedOutside, 'Files and tools', 0, STRIP_CELL_W) : 0;
    columns.forEach(function (ps) {
      var many = ps.some(function (p) { return model.kids.get(p).length > MAX_MODULES_IN_TWO_COLUMNS; });
      var cols = many ? 3 : 2, w = gridWidth(cols) + PAD * 2, y = 0;
      ps.forEach(function (p) {
        var height = packageRegion(p, x, y, w, cols);
        c.region({ x: x, y: y, w: w, h: height, fill: tint(p) });
        y += height + REGION_GAP;
      });
      x += w + REGION_GAP;
    });
    if (hostPrograms.length) strip(hostPrograms, 'Programs that run it', x, CELL_W);
  }
});
start({ columns: render, update: update, settle: settle, canvas: canvas });
