/* The codebase this page draws, and the words the page uses for its nodes. A data script loaded before the modules sets
   window.ANATOMY_DATA to the codebase document that anatomy build writes. */
import { build } from './model.js';

export var model = build(window.ANATOMY_DATA);
export var REPO = '@repo';

function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

/* ---------- names and descriptions ---------- */
function name(id) {
  if (!id || id === REPO) return model.repo.title;
  var n = model.node(id);
  if (n.kind === 'module' && n.rootFiles) return model.node(n.parent).name + ' entry';
  return n.title || n.name;
}
function kindOf(id) { return !id || id === REPO ? 'repo' : model.node(id).kind; }
/* File names and module names are paths, so both are set in the monospace face. */
function isPath(id) { var k = kindOf(id); return k === 'file' || k === 'module'; }
var ROLE = { app: 'App', service: 'Service', library: 'Library', cli: 'Command-line tool', shared: 'Shared modules', host: 'Host adapter', look: 'Look', types: 'Type declarations' };
var CTX = ' · ';
function context(id) {
  var n = model.node(id);
  if (n.kind === 'module') return name(model.top(id));
  if (n.kind === 'file') { var p = model.node(n.parent); return name(model.top(id)) + (p.rootFiles ? '' : CTX + name(p.id)); }
  if (n.kind === 'package') return ROLE[n.role] || 'Package';
  if (n.kind === 'store') return 'Data store';
  if (n.kind === 'external') return 'Outside system';
  return '';
}
/* A folder module that shares its folder with name groups, such as status-*, holds the files none of them took. */
function holdsLeftovers(n) {
  return n.grouping === 'folder' && (model.kids.get(n.parent) || []).some(function (m) { return m !== n.id && model.node(m).folder === n.folder; });
}
function kindLine(id) {
  if (!id || id === REPO) return 'Repository · ' + plural(model.repo.files, 'file', 'files');
  var n = model.node(id);
  if (n.kind === 'package') return (ROLE[n.role] || 'Package') + (n.audience === 'public' ? ', published as ' + n.npm : '') + ' · ' + plural(model.stats(id).files, 'file', 'files');
  if (n.kind === 'module') return (n.grouping === 'prefix' ? 'Files named ' + n.path.split('/').pop() + ' in ' + n.folder + '/' : n.grouping === 'folder' ? (holdsLeftovers(n) ? 'Other files in ' : 'Folder ') + n.folder + '/' : 'Module in ' + name(model.top(id))) + ' · ' + plural(model.stats(id).files, 'file', 'files');
  if (n.kind === 'file') return 'File · ' + plural(n.lines, 'line', 'lines');
  if (n.kind === 'store') return 'Data store · ' + (n.location || '');
  if (n.kind === 'external') return 'Outside system';
  if (n.kind === 'feature') return 'Feature';
  return '';
}
/* The line under the focus title. It says what the title, its mark and the trail do not: a file's path and length, a
   module's folder or file-name rule, a package's role, and a size. A kind is named only where the title does not show it. */
function facts(id) {
  function text(t) { return { text: t }; }
  function code(t) { return { text: t, mono: true }; }
  function label(t) { return { text: t, short: true }; }
  if (!id || id === REPO) return [label(plural(model.repo.files, 'file', 'files'))];
  var n = model.node(id), out = [], shown = n.path && n.path !== n.name && n.kind !== 'module' ? code(n.path) : null;
  if (n.kind === 'feature') return [label('Feature')];
  if (n.kind === 'file') return [shown, label(plural(n.lines, 'line', 'lines'))].filter(Boolean);
  if (n.kind === 'module') {
    if (n.grouping === 'prefix') out.push(text('Files named ' + n.path.split('/').pop() + ' in ' + n.folder + '/'));
    else if (n.grouping === 'folder') out.push(holdsLeftovers(n) ? text('Other files in ' + n.folder + '/') : code(n.folder + '/'));
    return out.concat(label(plural(model.stats(id).files, 'file', 'files')));
  }
  if (n.kind === 'package') {
    var role = roleWord(id), published = n.audience === 'public' ? 'published as ' + n.npm : null;
    var says = role ? role + (published ? ', ' + published : '') : published && published.charAt(0).toUpperCase() + published.slice(1);
    return [shown, says ? text(says) : null, label(plural(model.stats(id).files, 'file', 'files'))].filter(Boolean);
  }
  if (n.kind === 'store') return [label('Data store'), shown, n.location ? text(n.location) : null].filter(Boolean);
  if (n.kind === 'external') return [label('Outside system'), shown].filter(Boolean);
  return [shown].filter(Boolean);
}
/* A short line for an article on the canvas: where it lives and how big it is. */
/* A package's role, unless its name already says it, as "Look" does for Herdr look. */
function roleWord(id) {
  var role = ROLE[model.node(id).role];
  return role && name(id).toLowerCase().indexOf(role.toLowerCase()) < 0 ? role : null;
}
function kicker(id) {
  var k = kindOf(id);
  if (k === 'repo') return 'Repository · ' + plural(model.repo.files, 'file', 'files');
  var n = model.node(id);
  if (k === 'package') return [roleWord(id), plural(model.stats(id).files, 'file', 'files')].filter(Boolean).join(' · ');
  if (k === 'module') return plural(model.stats(id).files, 'file', 'files');
  if (k === 'file') return context(id) + ' · ' + plural(n.lines, 'line', 'lines');
  if (k === 'store') return 'Data store' + (n.location ? ' · ' + n.location : '');
  return kindLine(id);
}
/* The few names that say what a node offers, most used first. */
function keyNames(id) {
  var k = kindOf(id);
  if (k === 'repo') return model.tops.filter(function (t) { return model.node(t).kind === 'package'; }).map(name);
  var n = model.node(id);
  if (k === 'store' || k === 'external') return [];
  if (k === 'feature') return capSteps(n).map(function (g) { return g.name; });
  var f = model.iface(id);
  var names = f.exports.slice().sort(function (a, b) { return (b.outsideUsers || 0) - (a.outsideUsers || 0); }).map(function (x) { return x.name; });
  f.routes.forEach(function (r) { names.push(r.method + ' ' + r.path); });
  f.commands.forEach(function (r) { names.push(r.usage.split(' ').slice(0, 2).join(' ')); });
  var seen = []; names.forEach(function (x) { if (seen.indexOf(x) < 0) seen.push(x); });
  if (!seen.length) seen = (model.kids.get(id) || []).map(name);
  return seen;
}

function list(items, max) {
  max = max || 4;
  if (items.length <= max) return items.join(', ');
  return items.slice(0, max).join(', ') + ' and ' + (items.length - max) + ' more';
}
function capSteps(c) {
  var order = [], files = new Map();
  c.steps.forEach(function (s) { [s.from, s.to].forEach(function (x) {
    var t = model.top(x); if (!files.has(t)) { files.set(t, []); order.push(t); }
    if (files.get(t).indexOf(x) < 0) files.get(t).push(x);
  }); });
  return order.map(function (t) { return { id: t, name: name(t), files: files.get(t).filter(function (f) { return f !== t; }).map(function (f) { return { id: f, name: name(f), summary: model.node(f).summary }; }) }; });
}

export { plural, name, kindOf, isPath, CTX, context, facts, kicker, keyNames, list, capSteps };
