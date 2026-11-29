/* State, routing, view data, search and the transitions between the canvas and the columns view.
   A page calls start({ columns, canvas, onVisit }). The hash is "#map/<id>" for the canvas
   and "#focus/<id>" for the columns view, so links and the Back button work in both. */
import { KINDS, KIND_ORDER } from './model.js';
import { h } from './dom.js';
import { model, REPO, plural, name, isPath, CTX, context, facts, list, capSteps } from './nodes.js';
import { mark } from './marks.js';

var LIMIT = 12;
var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
var state = { mode: null, focus: null, tool: null, mapAt: null, grain: 0, showAll: {} };
var page = null, vtUsed = new Set(), vtIds = new Map(), busy = null;
/* ?inferred=hidden hides links the extractor inferred. It is a query parameter, so it outlives every route in the hash. */
state.inferred = new URLSearchParams(location.search).get('inferred') !== 'hidden';
model.showInferred(state.inferred);

function kindText(kinds, edges) {
  var types = (edges || []).filter(function (e) { return e.kind === 'import' && e.typeOnly; }).length;
  return KIND_ORDER.filter(function (k) { return kinds[k]; }).map(function (k) {
    if (k === 'import' && types === kinds[k]) return plural(kinds[k], 'type import', 'type imports');
    return plural(kinds[k], KINDS[k].one, KINDS[k].many) + (k === 'import' && types ? ' (' + types + ' only types)' : '');
  }).join(' · ');
}
/* How the extractor found an inferred link, in plain words. adapters/typescript/README.md gives each rule. */
var FOUND = { 'shared path': 'a shared file path', 'injected fs path': 'a path passed to a file object', 'file helper': 'a file helper call', program: 'a program it starts', 'mcp tool': 'an MCP tool call', 'event registration': 'an event registration', 'event handler': 'an event handler', 'hook config': 'a hook in a manifest', 'event stream': 'an event stream', 'dynamic import': 'a bundle loaded at run time' };
/* '' when every edge was stated in the code. */
function foundBy(edges) {
  var inferred = edges.filter(function (e) { return e.inferred; });
  if (!inferred.length) return '';
  var how = []; inferred.forEach(function (e) { var w = FOUND[e.via] || e.via; if (how.indexOf(w) < 0) how.push(w); });
  return (inferred.length === edges.length ? 'inferred from ' : inferred.length + ' of ' + plural(edges.length, 'link', 'links') + ' inferred from ') + (how.length === 2 ? how.join(' and ') : list(how, 3));
}
var NAMES_SHOWN = 5;
function storePaths(id, store, use) {
  var sn = model.node(store);
  if (!sn.pathNames) return null;
  var isFile = model.node(id).kind === 'file';
  var byPath = new Map();
  use.edges.forEach(function (e) {
    e.items.forEach(function (p) {
      if (!byPath.has(p)) byPath.set(p, { p: p, kinds: [], files: new Set() });
      var x = byPath.get(p);
      if (x.kinds.indexOf(e.kind) < 0) x.kinds.push(e.kind);
      x.files.add(e.from);
    });
  });
  var paths = Array.from(byPath.values()).sort(function (a, b) { return a.p < b.p ? -1 : a.p > b.p ? 1 : 0; });
  function kindsOf(list) { return ['read', 'write'].filter(function (k) { return list.some(function (x) { return x.kinds.indexOf(k) >= 0; }); }); }
  if (!sn.pathNames.length) {
    if (isFile) return { named: false, paths: paths.map(function (x) { return { p: x.p, kinds: kindsOf([x]) }; }) };
    var files = new Set(); paths.forEach(function (x) { x.files.forEach(function (f) { files.add(f); }); });
    return { named: false, reads: paths.filter(function (x) { return x.kinds.indexOf('read') >= 0; }).length,
      writes: paths.filter(function (x) { return x.kinds.indexOf('write') >= 0; }).length, files: files.size };
  }
  var nameOf = new Map();
  sn.pathNames.forEach(function (n) { n.paths.forEach(function (p) { nameOf.set(p, { name: n.name, rank: 0 }); }); });
  (sn.pathsPassedIn ? sn.pathsPassedIn.paths : []).forEach(function (p) { nameOf.set(p, { name: 'Paths passed in by callers', rank: 1 }); });
  var groups = new Map();
  paths.forEach(function (x) {
    var n = nameOf.get(x.p) || { name: 'Not named yet', rank: 2 };
    if (!groups.has(n.name)) groups.set(n.name, { name: n.name, unnamed: n.rank > 0, rank: n.rank, items: [], files: new Set() });
    var g = groups.get(n.name); g.items.push(x); x.files.forEach(function (f) { g.files.add(f); });
  });
  var list = Array.from(groups.values()).sort(function (a, b) {
    return a.rank - b.rank || b.files.size - a.files.size || b.items.length - a.items.length || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  }).map(function (g) { return { name: g.name, unnamed: g.unnamed, kinds: kindsOf(g.items), paths: g.items.map(function (x) { return x.p; }) }; });
  if (isFile) return { named: true, isFile: true, groups: list };
  var k = state.focus + ' paths ' + store;
  var fits = list.length <= NAMES_SHOWN + 1 || state.showAll[k];
  return { named: true, groups: fits ? list : list.slice(0, NAMES_SHOWN), rest: fits ? 0 : list.length - NAMES_SHOWN,
    expand: function () { state.showAll[k] = true; rerender(); } };
}
function allInferred(edges) { return edges.length > 0 && edges.every(function (e) { return e.inferred; }); }
function itemsOf(edges) {
  var seen = []; edges.forEach(function (e) { (e.items || []).forEach(function (s) { if (seen.indexOf(s) < 0) seen.push(s); }); });
  return seen;
}
function grainLevel() { return state.grain || Math.max(1, state.focus ? model.level(state.focus) : 1); }

function relContext(id) {
  var c = context(id); var n = model.node(id);
  if (c === name(id)) return '';
  if (!state.focus || (n.kind !== 'module' && n.kind !== 'file')) return c;
  var shared = name(model.top(state.focus));
  if (model.top(id) !== model.top(state.focus)) return c;
  return c === shared ? '' : c.indexOf(shared + CTX) === 0 ? c.slice(shared.length + CTX.length) : c;
}
function neighbor(g, dir) {
  return { id: g.id, name: name(g.id), context: relContext(g.id), mono: isPath(g.id), count: g.count, kinds: g.kinds, edges: g.edges,
    dir: dir, cycle: model.cycleFilesAlong(g.edges), kindText: kindText(g.kinds, g.edges), items: itemsOf(g.edges), summary: model.node(g.id).summary,
    inferred: allInferred(g.edges), found: foundBy(g.edges) };
}
function runs(items) {
  var order = [];
  items.forEach(function (nb) { if (order.indexOf(nb.context) < 0) order.push(nb.context); });
  var out = [];
  order.forEach(function (ctx) { items.forEach(function (nb) { if (nb.context === ctx) out.push(nb); }); });
  out.forEach(function (nb, i) { nb.firstOfRun = !!nb.context && (i === 0 || out[i - 1].context !== nb.context); });
  return out;
}
function merge(groups) {
  var out = { count: 0, kinds: {}, edges: [] };
  groups.forEach(function (g) { out.count += g.count; out.edges = out.edges.concat(g.edges); Object.keys(g.kinds).forEach(function (k) { out.kinds[k] = (out.kinds[k] || 0) + g.kinds[k]; }); });
  return out;
}

/* Everything the columns view needs to draw one node in focus. */
function view(id) {
  var v = { id: id, isRoot: !id, name: name(id), facts: facts(id), mono: isPath(id), children: [], notes: [], rw: [], caps: [] };
  if (!id) {
    var pk = model.tops.filter(function (t) { return model.node(t).kind === 'package'; });
    v.summary = model.repo.intro + ' ' + model.repo.summary; v.summaryBy = model.repo.summaryBy;
    v.trail = [];
    v.children = children(pk); v.partsHeading = partsHeading(pk);
    var ends = model.tops.filter(function (t) { return model.node(t).kind !== 'package'; });
    v.left = { title: 'Outside the code', items: runs(ends.map(function (t) {
      var m = merge(model.neighbors(t, 1).inc); m.id = t; return neighbor(m, 'out');
    })) };
    v.right = { title: 'Features', items: model.caps.map(function (c) { return { id: c.id, name: c.name, plain: true, summary: c.summary, dir: 'inc' }; }) };
    return v;
  }
  var n = model.node(id);
  v.summary = n.summary; v.summaryBy = n.summaryBy; v.path = n.kind === 'feature' ? null : n.path;
  if (n.kind === 'feature') {
    v.trail = []; v.steps = capSteps(n);
    return v;
  }
  v.trail = model.ancestors(id).slice(1).reverse().map(function (a) { return { id: a, name: name(a) }; });
  var kids = model.kids.get(id) || [];
  if (kids.length) { v.children = children(kids); v.partsHeading = partsHeading(kids); }
  if (n.kind === 'package' || n.kind === 'module' || n.kind === 'file') v.iface = model.iface(id);
  model.storeUse(id).forEach(function (use, store) { v.rw.push({ id: store, name: name(store), read: Array.from(use.read), write: Array.from(use.write), inferred: allInferred(use.edges), found: foundBy(use.edges), paths: storePaths(id, store, use) }); });
  v.notes = model.flags(id).map(function (f) { return f.text; });
  v.caps = model.capsThrough(id).map(function (c) { return { id: c.id, name: c.name }; });
  var nb = model.neighbors(id, grainLevel());
  function sorted(arr, dir) { return runs(arr.slice().sort(function (a, b) { return b.count - a.count; }).map(function (g) { return neighbor(g, dir); })); }
  v.left = { title: 'Depends on', items: sorted(nb.out, 'out') };
  v.right = { title: 'Depended on by', items: sorted(nb.inc, 'inc') };
  v.tools = true;
  if (state.tool && state.tool.kind === 'up') v.upstream = upstream(id);
  return v;
}
/* Everything that depends on the focus, directly or through others, grouped by how many steps away it is.
   Steps are counted between nodes at the level neighbours are grouped by. */
function upstream(id) {
  var lvl = grainLevel(), own = new Set(model.leavesUnder(id));
  function where(l) { return own.has(l) ? id : model.atOutside(l, lvl, id); }
  var cl = model.closure(id, 'inc'), users = new Map(), kinds = new Map(), between = new Map();
  cl.edges.forEach(function (i) {
    var e = model.allEdges[i], a = where(e.from), b = where(e.to);
    if (a === b) return;
    if (!users.has(b)) users.set(b, new Set()); users.get(b).add(a);
    var k = a + ' > ' + b, g = kinds.get(k) || {}; g[e.kind] = (g[e.kind] || 0) + 1; kinds.set(k, g);
    if (!between.has(k)) between.set(k, []); between.get(k).push(e);
  });
  var dist = new Map([[id, 0]]), queue = [id], maxD = 0;
  while (queue.length) {
    var x = queue.shift();
    (users.get(x) || []).forEach(function (y) { if (!dist.has(y)) { dist.set(y, dist.get(x) + 1); maxD = Math.max(maxD, dist.get(y)); queue.push(y); } });
  }
  var size = new Map();
  cl.dist.forEach(function (_, l) { if (!own.has(l)) { var w = where(l); size.set(w, (size.get(w) || 0) + 1); } });
  var cols = [];
  for (var d = 1; d <= maxD; d++) {
    var ids = []; dist.forEach(function (v, n) { if (v === d) ids.push(n); });
    ids.sort(function (a, b) { return (size.get(b) || 0) - (size.get(a) || 0); });
    cols.push({ d: d, title: d === 1 ? '1 step away' : d + ' steps away', items: runs(ids.map(function (n) {
      var nearer = [], edges = [];
      dist.forEach(function (v, m) { if (v === d - 1 && users.get(m) && users.get(m).has(n)) { nearer.push(name(m)); edges = edges.concat(between.get(n + ' > ' + m) || []); } });
      var found = foundBy(edges);
      return { id: n, name: name(n), context: relContext(n), mono: isPath(n), plain: true, summary: 'depends on ' + list(nearer, 3), inferred: allInferred(edges), found: found };
    })) });
  }
  return { cols: cols, total: dist.size - 1 };
}
/* The heading over a page's list of parts names the one kind it holds. view() lists only packages at the root, and tools/check.mjs
   requires a module's parent to be a package and a file's to be a module. */
var PARTS_HEADING = { package: 'Packages', module: 'Modules', file: 'Files' };
function partsHeading(ids) { return PARTS_HEADING[model.node(ids[0]).kind]; }
function children(ids) {
  return ids.map(function (k) {
    var kn = model.node(k);
    return { id: k, name: name(k), mono: isPath(k), summary: kn.summary, files: kn.kind === 'file' ? null : model.stats(k).files, flag: (model.flags(k)[0] || {}).text || null };
  });
}
function limit(side, key, max) {
  var k = state.focus + ' ' + key + ' ' + grainLevel(), cap = max || LIMIT;
  if (side.items.length <= cap || state.showAll[k]) return { shown: side.items, rest: 0 };
  return { shown: side.items.slice(0, cap), rest: side.items.length - cap, expand: function () { state.showAll[k] = true; rerender(); } };
}
var ICON_DOWN = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 6.5 8 10l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function downArrow() { var a = h('span.arrow'); a.innerHTML = ICON_DOWN; return a; }
/* The button under a cut list that shows the rest of it. */
function moreButton(rest, expand) { return h('button.more', { type: 'button', onclick: expand }, rest + ' more', downArrow()); }

/* ---------- routing ---------- */
function parseHash() {
  var raw = decodeURIComponent(location.hash.slice(1));
  if (raw.indexOf('focus/') === 0) {
    var parts = raw.slice(6).split('|'), id = parts[0], tool = null;
    if (parts[1] === 'up') tool = { kind: 'up' };
    return { mode: 'columns', focus: id && model.byId.has(id) ? id : null, tool: id ? tool : null };
  }
  var at = raw.indexOf('map/') === 0 ? raw.slice(4) : '';
  return { mode: 'canvas', at: at === REPO || model.byId.has(at) ? at : null };
}
function go(id) { location.hash = 'focus/' + (id ? encodeURIComponent(id) : ''); }
function setTool(t) {
  var base = 'focus/' + (state.focus ? encodeURIComponent(state.focus) : '');
  location.hash = base + (t ? '|' + t.kind : '');
}
function toMap(id) { location.hash = 'map/' + (id === null ? REPO : id ? encodeURIComponent(id) : ''); }
window.addEventListener('hashchange', onRoute);

function onRoute() {
  var r = parseHash();
  var prev = { mode: state.mode, focus: state.focus };
  state.mode = r.mode;
  if (r.mode === 'columns') { state.focus = r.focus; state.tool = r.tool; } else state.mapAt = r.at;
  if (r.mode === 'columns' && (prev.mode !== 'columns' || prev.focus !== state.focus) && page.onVisit) page.onVisit(state.focus, prev);
  show(prev);
}

/* ---------- drawing and transitions ---------- */
function vtName(id) { var key = id || REPO; if (!vtIds.has(key)) vtIds.set(key, 'n' + vtIds.size); return vtIds.get(key); }
function vt(el, id, cls) {
  var key = id || REPO;
  if (vtUsed.has(key)) return el;
  vtUsed.add(key); el.style.viewTransitionName = vtName(id);
  if (cls) el.style.viewTransitionClass = cls;
  return el;
}
var roots = {};
function drawColumns(inPlace) {
  vtUsed = new Set();
  roots.canvas.hidden = true; roots.columns.hidden = false;
  document.documentElement.dataset.mode = 'columns';
  (inPlace ? page.update : page.columns)(view(state.focus));
}
function drawCanvas() {
  roots.columns.hidden = true; roots.canvas.hidden = false;
  document.documentElement.dataset.mode = 'canvas';
}
function still() { return reducedMotion.matches || !document.startViewTransition; }
function transition(kind, update) {
  if (busy) busy.skipTransition();
  if (page.settle) page.settle();
  if (still()) { update(); return null; }
  var html = document.documentElement;
  html.dataset.vt = kind;
  var t = document.startViewTransition(update); busy = t;
  var ignore = function () {};
  t.ready.catch(ignore); t.updateCallbackDone.catch(ignore);
  t.finished.catch(ignore).then(function () { if (busy === t) { busy = null; delete html.dataset.vt; if (page.canvas) page.canvas.clearTarget(); } });
  return t;
}
function setOrigin(pt) {
  var s = document.documentElement.style;
  s.setProperty('--ox', Math.round(pt.x) + 'px'); s.setProperty('--oy', Math.round(pt.y) + 'px');
}
function show(prev) {
  var canvas = page.canvas;
  if (!prev.mode) {
    if (state.mode === 'columns') drawColumns(); else { drawCanvas(); canvas.enter(state.mapAt, false); }
    return;
  }
  if (prev.mode === 'columns' && state.mode === 'columns') {
    if (prev.focus === state.focus) { rerender(); return; }
    var before = roles();
    transition('focus', function () { drawColumns(); keepRoles(before); window.scrollTo(0, 0); });
    return;
  }
  if (prev.mode === 'canvas' && state.mode === 'canvas') { canvas.enter(state.mapAt, true); return; }
  if (state.mode === 'columns') {
    if (!still()) { var o = canvas.markTarget(state.focus); if (o) setOrigin(o); }
    transition('zoom-in', function () { drawColumns(); window.scrollTo(0, 0); });
    return;
  }
  var target = state.mapAt || prev.focus || REPO;
  transition('zoom-out', function () {
    drawCanvas();
    var o = canvas.enter(target === REPO ? null : target, false, still() ? null : vtName(prev.focus));
    if (o) setOrigin(o);
  });
}
/* A name travels between two renders of the columns view only when it keeps its role, or when it becomes
   or stops being the focus. Anything else would cross the page through other text, so it fades instead. */
function roleOf(el) { return el.tagName === 'H1' ? 'focus' : el.style.viewTransitionClass || ''; }
function roles() {
  var m = new Map();
  roots.columns.querySelectorAll('[style*="view-transition-name"]').forEach(function (el) { m.set(el.style.viewTransitionName, roleOf(el)); });
  return m;
}
function keepRoles(before) {
  roots.columns.querySelectorAll('[style*="view-transition-name"]').forEach(function (el) {
    var was = before.get(el.style.viewTransitionName), now = roleOf(el);
    if (was !== undefined && was !== now && was !== 'focus' && now !== 'focus') el.style.viewTransitionName = 'none';
  });
}
/* A change that keeps the focus updates the page in place: only what changes moves or fades. */
function rerender() { if (busy) busy.skipTransition(); drawColumns(true); }

/* ---------- view settings ---------- */
var LEVELS = { 1: 'part', 2: 'module', 3: 'file' };
/* Hides or shows inferred links in both views. The columns view's Options menu sets it, and the address keeps it. */
function setInferred(show) {
  if (show === state.inferred) return;
  state.inferred = show; model.showInferred(show);
  var url = new URL(location.href);
  if (show) url.searchParams.delete('inferred'); else url.searchParams.set('inferred', 'hidden');
  history.replaceState(history.state, '', url);
  if (page.canvas && page.canvas.relink) page.canvas.relink();
  if (state.mode === 'columns') rerender();
}
/* ---------- search ---------- */
var searchEl = null, searchOpener = null;
function openSearch(from) {
  var opener = searchEl ? searchOpener : from || (document.activeElement === document.body ? null : document.activeElement);
  closeSearch(false);
  searchOpener = opener;
  document.querySelectorAll('.pop:popover-open').forEach(function (p) { p.hidePopover(); });
  var input = h('input', { type: 'search', placeholder: 'Find a part, module, file or exported name', 'aria-label': 'Search the codebase', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'go' });
  var results = h('div.results');
  var hits = [], active = 0, current = null;
  function paint(fresh) {
    var ol = h('ol', { role: 'listbox' });
    if (!hits.length && input.value.trim()) ol.append(h('li.none', 'Nothing matches.'));
    hits.forEach(function (hit, i) {
      ol.append(h('li', h('button' + (i === active ? '.on' : ''), { type: 'button', role: 'option', 'aria-selected': String(i === active), onclick: function () { choose(i); } },
        mark(hit.id, isPath(hit.id) && hit.text.indexOf('/') >= 0 ? 14 : 15), h('span.t' + (isPath(hit.id) && hit.text.indexOf('/') >= 0 ? '.mono' : ''), hit.text), h('small', hit.sub))));
    });
    if (!fresh && current) {
      current.querySelectorAll('button').forEach(function (b, i) { b.classList.toggle('on', i === active); b.setAttribute('aria-selected', String(i === active)); });
      return;
    }
    if (current) { var old = current; old.classList.add('leaving'); old.addEventListener('animationend', function () { old.remove(); }); }
    results.append(ol); current = ol;
  }
  function choose(i) { var hit = hits[i]; closeSearch(!hit); if (hit) go(hit.id); }
  input.addEventListener('input', function () {
    hits = model.search(input.value);
    active = 0; paint(true);
  });
  input.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown') { active = Math.min(hits.length - 1, active + 1); paint(false); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { active = Math.max(0, active - 1); paint(false); e.preventDefault(); }
    else if (e.key === 'Enter') choose(active);
    else if (e.key === 'Escape') { e.stopPropagation(); closeSearch(); }
  });
  searchEl = h('div.search', { role: 'dialog', 'aria-label': 'Search' }, h('div.panel', input, results));
  searchEl.addEventListener('click', function (e) { if (e.target === searchEl) closeSearch(); });
  document.body.append(searchEl);
  searchEl.getBoundingClientRect();
  searchEl.classList.add('open');
  input.focus();
}
/* Focus returns to the control that opened Search, unless a result was chosen and the page moves on. */
function closeSearch(returnFocus) {
  if (!searchEl) return;
  var el = searchEl, opener = searchOpener; searchEl = null; searchOpener = null;
  if (returnFocus !== false && opener && opener.isConnected) opener.focus({ preventScroll: true });
  el.classList.remove('open');
  var done = function () { el.remove(); };
  if (still()) done(); else { el.addEventListener('transitionend', done, { once: true }); setTimeout(done, 400); }
}
document.addEventListener('keydown', function (e) {
  var active = document.activeElement, typing = !!active && (active.tagName === 'TEXTAREA' || (active.tagName === 'INPUT' && active.type !== 'checkbox'));
  if (e.key === '/' && !typing) { e.preventDefault(); openSearch(); }
  else if (e.key === 'Escape' && searchEl) closeSearch();
  else if (e.key === 'Escape' && document.querySelector(':popover-open')) return;
  else if (e.key === 'Escape' && state.mode === 'columns' && !typing) { if (state.tool) setTool(null); else toMap(state.focus || null); }
});
/* Pinching out in the columns view goes back to the canvas. Browser zoom by pinch is turned off on these pages. */
var pinch = 0, pinchTimer;
window.addEventListener('wheel', function (e) {
  if (!e.ctrlKey) return;
  e.preventDefault();
  if (state.mode !== 'columns') return;
  pinch += e.deltaY; clearTimeout(pinchTimer); pinchTimer = setTimeout(function () { pinch = 0; }, 260);
  if (pinch > 70) { pinch = 0; toMap(state.focus || null); }
}, { passive: false });

function setGrain(L) { state.grain = L === Math.max(1, model.level(state.focus)) ? 0 : L; rerender(); }
function start(p) {
  page = p;
  roots.canvas = document.getElementById('canvas-mode'); roots.columns = document.getElementById('columns-mode');
  onRoute();
}

export { state, go, toMap, setTool, limit, moreButton, downArrow, vt, LEVELS, grainLevel, setGrain, setInferred, openSearch, start };
