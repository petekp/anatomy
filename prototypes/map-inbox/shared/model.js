/* Anatomy prototypes: the codebase model shared by all three pages.
   Input is the codebase document anatomy build writes (docs/format.md), here data/inbox.json. Everything above file level is rolled up from file-level links here. */

var KINDS = {
  'import': { label: 'Imports', one: 'import', many: 'imports', color: '#6f7d8c' },
  'http': { label: 'HTTP', one: 'HTTP call', many: 'HTTP calls', color: '#2467d6' },
  'ws': { label: 'WebSocket', one: 'WebSocket link', many: 'WebSocket links', color: '#7a45d1' },
  'call': { label: 'Calls', one: 'call', many: 'calls', color: '#7c6a12' },
  'read': { label: 'Reads', one: 'read', many: 'reads', color: '#0b8a78' },
  'write': { label: 'Writes', one: 'write', many: 'writes', color: '#cf6a00' },
  'event': { label: 'Events', one: 'event', many: 'events', color: '#c22f86' }
};
var KIND_ORDER = ['import', 'http', 'ws', 'call', 'read', 'write', 'event'];
var SEP = ' => ';

function build(data) {
  var m = { data: data, repo: data.repo, byId: new Map(), kids: new Map(), tops: [], leaves: [], allEdges: [], edges: [], out: new Map(), inc: new Map(), caps: [] };
  data.nodes.forEach(function (n) {
    m.byId.set(n.id, n);
    m.kids.set(n.id, []);
  });
  data.nodes.forEach(function (n) {
    if (n.parent) m.kids.get(n.parent).push(n.id); else m.tops.push(n.id);
    if (n.kind === 'file' || n.kind === 'store' || n.kind === 'external') { m.leaves.push(n.id); m.out.set(n.id, []); m.inc.set(n.id, []); }
  });
  data.links.forEach(function (e, i) {
    var edge = { i: i, from: e.from, to: e.to, kind: e.kind, items: e.items || [], via: e.via, inferred: !!e.inferred, typeOnly: !!e.typeOnly };
    m.allEdges.push(edge);
  });
  /* Every query reads edges, out and inc, so hiding inferred links here hides them everywhere. allEdges keeps them all. */
  m.showInferred = function (show) {
    m.edges = show ? m.allEdges : m.allEdges.filter(function (e) { return !e.inferred; });
    m.out.forEach(function (_, k) { m.out.set(k, []); m.inc.set(k, []); });
    m.edges.forEach(function (e) { m.out.get(e.from).push(e); m.inc.get(e.to).push(e); });
    m._usage = m._surface = m._fileCycles = m._cycleOf = null;
  };
  m.showInferred(true);
  data.features.forEach(function (c) {
    var cap = { id: c.id, kind: 'feature', name: c.name, title: c.name, summary: c.summary, steps: c.steps };
    m.caps.push(cap); m.byId.set(cap.id, cap);
  });

  m.node = function (id) { return m.byId.get(id); };
  m.level = function (id) {
    var k = m.byId.get(id).kind;
    return k === 'feature' ? 0 : k === 'module' ? 2 : k === 'file' ? 3 : 1;
  };
  m.isLeaf = function (id) { var k = m.byId.get(id).kind; return k === 'file' || k === 'store' || k === 'external'; };
  m.ancestors = function (id) { var a = []; var n = m.byId.get(id); while (n) { a.push(n.id); n = n.parent ? m.byId.get(n.parent) : null; } return a; };
  m.contains = function (a, b) { return m.ancestors(b).indexOf(a) >= 0; };
  m.top = function (id) { var a = m.ancestors(id); return a[a.length - 1]; };
  /* The ancestor of a node at a level. A node with no ancestor that deep (a store at file level) is returned itself. */
  m.at = function (id, level) {
    var a = m.ancestors(id);
    for (var i = a.length - 1; i >= 0; i--) if (m.level(a[i]) >= level) return a[i];
    return id;
  };
  /* Like at(), but never returns a node that contains focusId: it steps down until the two are separate. */
  m.atOutside = function (leaf, level, focusId) {
    var a = m.ancestors(leaf);
    for (var i = a.length - 1; i >= 0; i--) if (m.level(a[i]) >= level && !m.contains(a[i], focusId)) return a[i];
    return leaf;
  };
  function isCode(id) { return m.byId.get(id).kind === 'file'; }
  var leafCache = new Map();
  m.leavesUnder = function (id) {
    if (leafCache.has(id)) return leafCache.get(id);
    var out = [];
    if (m.byId.get(id).kind !== 'feature') (function walk(x) { if (m.isLeaf(x)) out.push(x); else m.kids.get(x).forEach(walk); })(id);
    leafCache.set(id, out); return out;
  };
  m.label = function (id) { var n = m.byId.get(id); return n.title || n.name; };
  m.longLabel = function (id) {
    var n = m.byId.get(id);
    if (n.kind === 'file') return n.path;
    if (n.kind === 'module') return m.byId.get(m.top(id)).name + '/' + n.title;
    return m.label(id);
  };
  m.kindLabel = function (id) {
    var n = m.byId.get(id);
    if (n.kind === 'package') return ({ app: 'App', service: 'Service', library: 'Library', cli: 'Command-line tool', shared: 'Shared modules', host: 'Host adapter', look: 'Look', types: 'Type declarations' })[n.role] || 'Package';
    return ({ module: 'Module', file: 'File', store: 'Data store', external: 'Outside system', feature: 'Feature' })[n.kind];
  };

  /* Roll file-level edges up to whatever is visible. mapFn takes a leaf id and returns the visible node id, or null to drop it. */
  m.rollup = function (mapFn, kinds, keep) {
    var map = new Map();
    m.edges.forEach(function (e) {
      if (kinds && !kinds.has(e.kind)) return;
      if (keep && !keep(e)) return;
      var a = mapFn(e.from), b = mapFn(e.to);
      if (!a || !b || a === b) return;
      var key = a + SEP + b;
      var g = map.get(key);
      if (!g) { g = { key: key, from: a, to: b, count: 0, kinds: {}, edges: [], inferred: true }; map.set(key, g); }
      g.count++; g.kinds[e.kind] = (g.kinds[e.kind] || 0) + 1; g.edges.push(e); if (!e.inferred) g.inferred = false;
    });
    return Array.from(map.values());
  };
  m.edgesBetween = function (a, b, kinds) {
    var inB = new Set(m.leavesUnder(b)); var out = [];
    m.leavesUnder(a).forEach(function (l) { m.out.get(l).forEach(function (e) { if (inB.has(e.to) && (!kinds || kinds.has(e.kind))) out.push(e); }); });
    return out;
  };
  /* Direct neighbours of a node, grouped at a level. */
  m.neighbors = function (id, level, kinds) {
    var inside = new Set(m.leavesUnder(id));
    var res = { out: new Map(), inc: new Map() };
    function add(map, other, e) {
      var key = m.atOutside(other, level, id);
      var g = map.get(key); if (!g) { g = { id: key, count: 0, kinds: {}, edges: [] }; map.set(key, g); }
      g.count++; g.kinds[e.kind] = (g.kinds[e.kind] || 0) + 1; g.edges.push(e);
    }
    inside.forEach(function (l) {
      m.out.get(l).forEach(function (e) { if (!inside.has(e.to) && (!kinds || kinds.has(e.kind))) add(res.out, e.to, e); });
      m.inc.get(l).forEach(function (e) { if (!inside.has(e.from) && (!kinds || kinds.has(e.kind))) add(res.inc, e.from, e); });
    });
    return { out: Array.from(res.out.values()), inc: Array.from(res.inc.values()) };
  };
  /* Everything that transitively depends on a node (dir 'inc') or that it depends on (dir 'out'). */
  m.closure = function (id, dir, kinds) {
    var dist = new Map(); var used = new Set(); var queue = [];
    m.leavesUnder(id).forEach(function (l) { dist.set(l, 0); queue.push(l); });
    while (queue.length) {
      var x = queue.shift();
      (dir === 'inc' ? m.inc : m.out).get(x).forEach(function (e) {
        if (kinds && !kinds.has(e.kind)) return;
        if (e.via === 'reexport') return;
        var y = dir === 'inc' ? e.from : e.to;
        /* A host program that sends events into the code, or a store it reads, does not depend on the code. */
        if (dir === 'inc' && !isCode(y)) return;
        used.add(e.i);
        if (!dist.has(y)) { dist.set(y, dist.get(x) + 1); queue.push(y); }
      });
    }
    return { dist: dist, edges: used };
  };
  function usage() {
    if (m._usage) return m._usage;
    var u = new Map();
    m.edges.forEach(function (e) {
      if (e.kind !== 'import' || e.via === 'reexport') return;
      e.items.forEach(function (s) { var k = e.to + '#' + s; if (!u.has(k)) u.set(k, []); u.get(k).push(e.from); });
    });
    m._usage = u; return u;
  }
  /* The interface a node offers. A file offers its exports. A module or a package offers the names code outside it imports. */
  m.iface = function (id) {
    var n = m.byId.get(id); var res = { exports: [], routes: [], commands: [], messages: [], pages: [], tools: [], basis: '' };
    if (n.kind === 'feature' || n.kind === 'store' || n.kind === 'external') return res;
    var u = usage();
    var files = m.leavesUnder(id).map(function (l) { return m.byId.get(l); }).filter(function (f) { return f.kind === 'file'; });
    files.forEach(function (f) {
      ['routes', 'commands', 'messages', 'pages', 'tools'].forEach(function (k) { (f[k] || []).forEach(function (x) { res[k].push(Object.assign({ file: f.id }, x)); }); });
      (f.exports || []).forEach(function (x) {
        if (x.from) { if (n.kind !== 'file') return; }
        var users = (u.get((x.from || f.id) + '#' + x.name) || []);
        var outside = users.filter(function (w) { return !m.contains(id, w); });
        var item = Object.assign({ file: x.from || f.id, users: users.length, outsideUsers: outside.length }, x);
        if (n.kind === 'file') res.exports.push(item);
        else if ((n.kind === 'module' || n.kind === 'package') && outside.length) res.exports.push(item);
      });
    });
    res.basis = n.kind === 'file' ? '' : n.kind === 'module' ? 'Code outside this module imports these names from it.' : 'Code in other packages imports these names from this one.';
    return res;
  };
  /* Everything code outside the repository can depend on, plus what packages export to each other. */
  m.surface = function () {
    if (m._surface) return m._surface;
    var items = [];
    m.tops.forEach(function (t) {
      var p = m.byId.get(t); if (p.kind !== 'package') return;
      var f = m.iface(t);
      var external = p.audience === 'public';
      f.exports.forEach(function (x) { items.push({ tier: external ? 'outside' : 'workspace', type: 'export', owner: t, file: x.file, name: x.name, kind: x.kind, signature: x.signature, tag: x.tag, users: x.outsideUsers }); });
      f.routes.forEach(function (x) { items.push({ tier: 'outside', type: 'route', owner: t, file: x.file, name: x.method + ' ' + x.path, summary: x.summary }); });
      f.messages.forEach(function (x) { items.push({ tier: 'outside', type: 'message', owner: t, file: x.file, name: x.name, summary: x.summary, direction: x.direction }); });
      f.commands.forEach(function (x) { items.push({ tier: 'outside', type: 'command', owner: t, file: x.file, name: x.usage, summary: x.summary }); });
    });
    m._surface = items; return items;
  };
  m.storeUse = function (id) {
    var res = new Map();
    m.leavesUnder(id).forEach(function (l) {
      m.out.get(l).forEach(function (e) {
        if (e.kind !== 'read' && e.kind !== 'write') return;
        if (!res.has(e.to)) res.set(e.to, { read: new Set(), write: new Set(), edges: [] });
        res.get(e.to).edges.push(e);
        e.items.forEach(function (s) { res.get(e.to)[e.kind].add(s); });
      });
    });
    return res;
  };
  m.stats = function (id) {
    var files = m.leavesUnder(id).map(function (l) { return m.byId.get(l); }).filter(function (f) { return f.kind === 'file'; });
    var s = { files: files.length, lines: 0, commits: 0, last: '' };
    files.forEach(function (f) { s.lines += f.lines; s.commits += f.git.commitsIn90Days; if (f.git.lastChanged > s.last) s.last = f.git.lastChanged; });
    return s;
  };
  /* Structural oddities a tool can detect without being told the intended architecture. */
  m.flags = function (id) {
    var n = m.byId.get(id); var out = [];
    if (n.kind === 'file') {
      var users = m.inc.get(id).filter(function (e) { return e.via !== 'reexport'; });
      if (!users.length && !n.entry && !n.global) out.push({ text: 'Nothing in the repository imports this file.', ids: [] });
    }
    if (n.kind !== 'feature') {
      var deep = [];
      m.leavesUnder(id).forEach(function (l) { m.out.get(l).forEach(function (e) { if (e.via === 'deep') deep.push(e); }); });
      deep.forEach(function (e) { out.push({ text: m.byId.get(e.from).name + ' imports ' + e.items.join(', ') + ' from inside ' + m.byId.get(m.top(e.to)).name + ', past its entry file. That name is not part of the package\'s interface.', ids: [e.from, e.to] }); });
    }
    if (n.kind === 'module' || n.kind === 'file') {
      m.fileCyclesUnder(id).forEach(function (c) { out.push({ text: 'Import cycle between files: ' + c.join(', ') + '.', ids: c.filter(function (f) { return f !== id; }) }); });
    }
    return out;
  };
  /* Files that load one another when the code runs: each strongly connected component, of two or more files or one file
     that imports itself, among the imports between files that are not type-only. TypeScript erases type-only imports.
     A reference link, as between files of one Go or Swift package, needs no import, so it does not make a cycle. */
  function runsBetweenFiles(e) { return e.kind === 'import' && !e.typeOnly && e.via !== 'reference' && m.byId.get(e.from).kind === 'file' && m.byId.get(e.to).kind === 'file'; }
  m.fileCycles = function () {
    if (m._fileCycles) return m._fileCycles;
    var next = new Map();
    m.edges.forEach(function (e) { if (!runsBetweenFiles(e)) return; if (!next.has(e.from)) next.set(e.from, []); next.get(e.from).push(e.to); });
    var index = new Map(), low = new Map(), stack = [], onStack = new Set(), out = [];
    function visit(v) {
      index.set(v, index.size); low.set(v, index.get(v)); stack.push(v); onStack.add(v);
      (next.get(v) || []).forEach(function (w) {
        if (!index.has(w)) { visit(w); low.set(v, Math.min(low.get(v), low.get(w))); }
        else if (onStack.has(w)) low.set(v, Math.min(low.get(v), index.get(w)));
      });
      if (low.get(v) !== index.get(v)) return;
      var c = [], w;
      do { w = stack.pop(); onStack.delete(w); c.push(w); } while (w !== v);
      if (c.length > 1 || (next.get(v) || []).indexOf(v) >= 0) out.push(c.sort());
    }
    Array.from(next.keys()).sort().forEach(function (v) { if (!index.has(v)) visit(v); });
    m._cycleOf = new Map();
    out.forEach(function (c) { c.forEach(function (f) { m._cycleOf.set(f, c); }); });
    m._fileCycles = out; return out;
  };
  /* The file cycles that hold a file under id. */
  m.fileCyclesUnder = function (id) {
    m.fileCycles();
    var out = [];
    m.leavesUnder(id).forEach(function (l) { var c = m._cycleOf.get(l); if (c && out.indexOf(c) < 0) out.push(c); });
    return out;
  };
  /* The files in the cycles that any of these edges is part of: a runtime import between two files of one cycle. */
  m.cycleFilesAlong = function (edges) {
    m.fileCycles();
    var out = [];
    edges.forEach(function (e) {
      var c = runsBetweenFiles(e) && m._cycleOf.get(e.from);
      if (c && c === m._cycleOf.get(e.to)) c.forEach(function (f) { if (out.indexOf(f) < 0) out.push(f); });
    });
    return out;
  };
  /* Dependency layers among sibling nodes: rank 0 depends on rank 1 and so on. Edges that close a cycle are ignored.
     opts.keep(edge) limits which edges count. opts.owner(leafId) maps a leaf to one of ids, or null, in place of its ancestor in ids. */
  m.ranks = function (ids, opts) {
    opts = opts || {};
    var set = new Set(ids);
    var owner = opts.owner || function (leaf) { var a = m.ancestors(leaf); for (var i = 0; i < a.length; i++) if (set.has(a[i])) return a[i]; return null; };
    var succ = new Map(), pred = new Map();
    ids.forEach(function (id) { succ.set(id, new Set()); pred.set(id, new Set()); });
    /* All edges, hidden or not, so a layout built from ranks stays put when inferred links are hidden. */
    m.allEdges.forEach(function (e) { if (opts.keep && !opts.keep(e)) return; var a = owner(e.from), b = owner(e.to); if (a && b && a !== b) { succ.get(a).add(b); pred.get(b).add(a); } });
    var state = new Map(); var back = new Set();
    function dfs(u) { state.set(u, 1); succ.get(u).forEach(function (v) { if (state.get(v) === 1) back.add(u + SEP + v); else if (!state.has(v)) dfs(v); }); state.set(u, 2); }
    ids.filter(function (id) { return !pred.get(id).size; }).concat(ids).forEach(function (id) { if (!state.has(id)) dfs(id); });
    var rank = new Map();
    function r(v) {
      if (rank.has(v)) return rank.get(v);
      var best = 0; pred.get(v).forEach(function (u) { if (!back.has(u + SEP + v)) best = Math.max(best, r(u) + 1); });
      rank.set(v, best); return best;
    }
    ids.forEach(r);
    return { rank: rank, succ: succ, pred: pred };
  };
  m.capsThrough = function (id) {
    var inside = new Set(m.leavesUnder(id));
    return m.caps.filter(function (c) { return c.steps.some(function (s) { return inside.has(s.from) || inside.has(s.to); }); });
  };
  m.capSet = function (capId) {
    var c = m.byId.get(capId); var nodes = new Set(); var edges = new Set();
    c.steps.forEach(function (s) {
      nodes.add(s.from); nodes.add(s.to);
      m.out.get(s.from).forEach(function (e) { if (e.to === s.to) edges.add(e.i); });
      m.out.get(s.to).forEach(function (e) { if (e.to === s.from) edges.add(e.i); });
    });
    return { nodes: nodes, edges: edges };
  };
  m.search = function (q) {
    q = q.trim().toLowerCase(); if (!q) return [];
    var hits = [];
    m.byId.forEach(function (n) {
      var name = (n.title || n.name).toLowerCase(); var score = -1;
      if (name === q || n.name.toLowerCase() === q) score = 0;
      else if (name.indexOf(q) === 0 || n.name.toLowerCase().indexOf(q) === 0) score = 1;
      else if (name.indexOf(q) > 0 || (n.path || '').toLowerCase().indexOf(q) >= 0) score = 2;
      if (score >= 0) hits.push({ id: n.id, score: score + m.level(n.id) * 0.1, text: m.longLabel(n.id), sub: m.kindLabel(n.id) });
      if (n.kind === 'file' && !n.entry) (n.exports || []).forEach(function (x) {
        if (x.name.toLowerCase().indexOf(q) === 0) hits.push({ id: n.id, score: 1.5, text: x.name, sub: 'exported by ' + m.longLabel(n.id) });
      });
    });
    hits.sort(function (a, b) { return a.score - b.score || a.text.length - b.text.length; });
    return hits.slice(0, 12);
  };
  return m;
}

export { KINDS, KIND_ORDER, build };
