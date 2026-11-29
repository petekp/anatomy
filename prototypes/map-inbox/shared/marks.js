/* Identity marks. Every node gets one small mark that looks the same wherever the node appears:
   on the canvas, in the columns view and in search. In all three systems the hue names
   the package. What the shape encodes differs by system:
   - "kind":      the shape names the kind of node (package, module, file, store, outside system, feature).
   - "glyph":     the shape is a figure generated from the node's path, so every node has its own.
   - "skyline":   the shape is drawn from the node's own data: the sizes of the files or modules inside it. */
import { svg } from './dom.js';
import { model, REPO, kindOf, capSteps } from './nodes.js';

/* One hue per package, given out largest package first. */
var PALETTE = ['oklch(0.56 0.13 255)', 'oklch(0.55 0.11 155)', 'oklch(0.58 0.15 35)', 'oklch(0.50 0.14 305)', 'oklch(0.632 0.13 78)', 'oklch(0.56 0.09 205)'];
var HUES = {};
model.tops.filter(function (t) { return model.node(t).kind === 'package'; })
  .map(function (t) { return { id: t, files: model.leavesUnder(t).length }; })
  .sort(function (a, b) { return b.files - a.files || (a.id < b.id ? -1 : 1); })
  .forEach(function (p, i) { if (i < PALETTE.length) HUES[p.id] = PALETTE[i]; });
var NEUTRAL = 'oklch(0.52 0.012 75)';
var INK = '#141413', INK_DARK = '#ecebe6';
/* On a dark page each mark keeps its hue and chroma at one lightness: 4.5:1 or more against the page, its region, its band and the wash. */
var DARK_L = 0.68;
function lightDark(light, dark) { return 'light-dark(' + light + ', ' + dark + ')'; }
function withLC(c, l, maxC) {
  return c.replace(/oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)/, function (_, _L, C, H) { return 'oklch(' + l + ' ' + Math.min(+C, maxC) + ' ' + H + ')'; });
}
/* The mark's color on a light page. */
function base(id) {
  var k = kindOf(id);
  if (k === 'repo' || k === 'feature') return INK;
  return HUES[model.top(id)] || NEUTRAL;
}
function hue(id) {
  var c = base(id);
  if (c === INK) return lightDark(INK, INK_DARK);
  return lightDark(c, withLC(c, DARK_L, Infinity));
}
function tint(id) {
  var c = base(id);
  if (c === INK) return lightDark('oklch(0.96 0 0)', 'oklch(0.235 0 0)');
  return lightDark(withLC(c, 0.965, 0.018), withLC(c, 0.235, 0.012));
}

/* The package's hue for text on its own band: 5.8:1 or more in every package on a light page, and 8.9:1 or more on a dark one. */
function shade(id) {
  var c = base(id);
  if (c === INK) return lightDark(INK, INK_DARK);
  return lightDark(withLC(c, 0.48, 0.1), withLC(c, 0.8, 0.07));
}

function box(w, hgt, size) {
  var s = svg('svg', { class: 'mark', viewBox: '0 0 ' + w + ' ' + hgt, width: (size * w / hgt).toFixed(1), height: size, 'aria-hidden': 'true' });
  s.dataset.w = (w / hgt).toFixed(3);
  return s;
}

var FEATURE_CELLS = [[0, 0], [1, 0], [1, 1], [2, 1], [2, 2], [3, 2]];
/* A figure's cells are 2.6 units tall on rows 3 units apart. inkShift moves the filled rows down so they are centered in the
   12-unit box, whatever rows a figure leaves empty, so centering the box centers what is drawn. */
var CELL = 2.6, ROW = 3;
function inkShift(rows) {
  var top = Math.min.apply(null, rows) * ROW, bottom = Math.max.apply(null, rows) * ROW + CELL;
  return 6 - (top + bottom) / 2;
}

/* ---- kind: shape by kind of node ---- */
function kindMark(id, size) {
  var k = kindOf(id), c = hue(id), s = box(12, 12, size);
  var add = function (tag, a) { s.append(svg(tag, a)); };
  if (k === 'package') add('rect', { x: 1, y: 1, width: 10, height: 10, rx: 1.6, fill: c });
  else if (k === 'module') add('circle', { cx: 6, cy: 6, r: 5.2, fill: c });
  else if (k === 'file') add('rect', { x: 2.6, y: 0.6, width: 6.8, height: 10.8, rx: 1.2, fill: c });
  else if (k === 'store') { add('rect', { x: 0.8, y: 1.6, width: 10.4, height: 3.8, rx: 1, fill: c }); add('rect', { x: 0.8, y: 6.6, width: 10.4, height: 3.8, rx: 1, fill: c }); }
  else if (k === 'external') add('circle', { cx: 6, cy: 6, r: 4.4, fill: 'none', stroke: c, 'stroke-width': 1.8 });
  /* A feature is a route through the code: cells that step down from left to right. No node's figure is lopsided like this. */
  else if (k === 'feature') {
    var dy = inkShift(FEATURE_CELLS.map(function (rc) { return rc[0]; }));
    FEATURE_CELLS.forEach(function (rc) { add('rect', { x: 1.5 + rc[1] * ROW, y: dy + rc[0] * ROW, width: CELL, height: CELL, rx: 0.7, fill: c }); });
  }
  else { add('rect', { x: 1, y: 1, width: 10, height: 10, rx: 1.6, fill: 'none', stroke: c, 'stroke-width': 1.6 }); add('rect', { x: 3.9, y: 3.9, width: 4.2, height: 4.2, rx: 0.6, fill: c }); }
  return s;
}

/* ---- glyph: a mirrored 3 x 4 figure from a hash of the node's id ---- */
function hash(str) { var x = 2166136261; for (var i = 0; i < str.length; i++) { x ^= str.charCodeAt(i); x = Math.imul(x, 16777619); } return x >>> 0; }
/* The figures that are dense enough to read at 10px: at least four filled cells and one in the middle column. */
function gridOf(code) {
  var g = [];
  for (var r = 0; r < 4; r++) { var side = (code >> (r * 2)) & 1, mid = (code >> (r * 2 + 1)) & 1; g.push([side, mid, side]); }
  return g;
}
function readable(g) { return g.reduce(function (a, row) { return a + row[0] * 2 + row[1]; }, 0) >= 4 && g.some(function (row) { return row[1]; }); }
var glyphOf = null;
/* Each node starts at the figure its hash picks and moves to the next free one, so no two nodes of the same hue share a figure. */
function assignGlyphs() {
  var figures = [];
  for (var code = 0; code < 256; code++) { var g = gridOf(code); if (readable(g)) figures.push(g); }
  var ids = [REPO].concat(Array.from(model.byId.keys()).filter(function (id) { return kindOf(id) !== 'feature'; }).sort());
  var taken = new Map();
  glyphOf = new Map();
  ids.forEach(function (id) {
    var group = hue(id), used = taken.get(group);
    if (!used) { used = new Set(); taken.set(group, used); }
    var i = hash(id === REPO ? 'repo' : id) % figures.length;
    if (used.size >= figures.length) used.clear();
    while (used.has(i)) i = (i + 1) % figures.length;
    used.add(i); glyphOf.set(id, figures[i]);
  });
}
function cells(id) {
  if (!glyphOf) assignGlyphs();
  return glyphOf.get(id == null ? REPO : id);
}
function glyphMark(id, size) {
  var c = hue(id), s = box(12, 12, size), g = cells(id);
  var k = kindOf(id);
  if (k === 'feature') return kindMark(id, size);
  var dy = inkShift(g.map(function (row, r) { return row.some(Boolean) ? r : null; }).filter(function (r) { return r !== null; }));
  g.forEach(function (row, r) { row.forEach(function (on, col) { if (on) s.append(svg('rect', { x: 1.5 + col * ROW, y: dy + r * ROW, width: CELL, height: CELL, rx: 0.7, fill: c })); }); });
  return s;
}

/* ---- skyline: bars drawn from the node's contents ---- */
function filesOf(id) { return model.leavesUnder(id).map(function (l) { return model.node(l); }).filter(function (n) { return n.kind === 'file'; }); }
function barsFor(id) {
  var k = kindOf(id);
  if (k === 'repo') return model.tops.filter(function (t) { return model.node(t).kind === 'package'; }).map(function (t) { return filesOf(t).length; });
  if (k === 'package') return (model.kids.get(id) || []).map(function (m) { return filesOf(m).reduce(function (a, f) { return a + f.lines; }, 0); });
  if (k === 'module') return (model.kids.get(id) || []).map(function (f) { return model.node(f).lines; });
  if (k === 'feature') return capSteps(model.node(id)).map(function (g) { return g.files.length || 1; });
  return null;
}
function skylineMark(id, size) {
  var k = kindOf(id), c = hue(id);
  if (k === 'store' || k === 'external') return kindMark(id, size);
  var own = null, bars;
  if (k === 'file') { own = (model.kids.get(model.node(id).parent) || []).indexOf(id); bars = barsFor(model.node(id).parent); }
  else bars = barsFor(id);
  if (!bars || !bars.length) bars = [1];
  bars = bars.slice(0, 12);
  var max = Math.max.apply(null, bars) || 1, n = bars.length;
  var bw = 2.2, gap = 0.9, w = Math.max(6, n * bw + (n - 1) * gap), s = box(w, 12, size);
  bars.forEach(function (v, i) {
    var hgt = Math.max(1.6, 12 * Math.sqrt(v / max));
    s.append(svg('rect', { x: i * (bw + gap), y: 12 - hgt, width: bw, height: hgt, rx: 0.5, fill: c, opacity: own === null || own === i ? 1 : 0.28 }));
  });
  return s;
}

var SYSTEMS = { kind: kindMark, glyph: glyphMark, skyline: skylineMark };
/* A mark is 0.85 of its label's font size tall, rounded to an even number of pixels, so each of a glyph's four rows
   covers whole device pixels on a 2x screen. mark() takes the label's font size. */
function markHeight(labelSize) { return 2 * Math.round(0.85 * labelSize / 2); }
var markOf = null;
function useMarks(system) { markOf = SYSTEMS[system]; }
function mark(id, labelSize) { return markOf(id === null ? REPO : id, markHeight(labelSize || 13)); }
/* A link's stroke holds the mark color of the node at its start for the first 40%, blends over the middle fifth, and holds
   the mark color of the node at its end for the last 40%. Colors far apart on the wheel turn grey halfway, so the blend stays short.
   The gradient runs along the straight line between the two ends, in the path's own coordinates, so it also works on a straight path. */
var BLEND = [[0, 0], [0.4, 0], [0.5, 0.5], [0.6, 1], [1, 1]];
var gradients = 0;
function linkStroke(path, fromId, toId, start, end) {
  var a = hue(fromId), b = hue(toId), g = path._gradient;
  if (a === b) {
    if (g) { g.remove(); path._gradient = null; }
    path.style.stroke = a;
    return null;
  }
  if (!g) {
    g = svg('linearGradient', { id: 'link-gradient-' + (++gradients), gradientUnits: 'userSpaceOnUse' });
    BLEND.forEach(function (s) { g.append(svg('stop', { offset: s[0] })); });
    g._path = path; path._gradient = g;
    path.parentNode.insertBefore(g, path);
  }
  g.setAttribute('x1', start.x); g.setAttribute('y1', start.y); g.setAttribute('x2', end.x); g.setAttribute('y2', end.y);
  var mid = 'color-mix(in oklab, ' + a + ', ' + b + ')';
  Array.from(g.children).forEach(function (stop, i) { var t = BLEND[i][1]; stop.style.stopColor = t === 0 ? a : t === 1 ? b : mid; });
  path.style.stroke = 'url(#' + g.id + ')';
  return g;
}
export { useMarks, mark, hue, tint, shade, linkStroke };
