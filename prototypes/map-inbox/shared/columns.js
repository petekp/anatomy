/* Draws the columns view into #columns-mode. */
import { h, svg } from './dom.js';
import { model, plural, list } from './nodes.js';
import { state, go, limit, moreButton, downArrow, vt } from './core.js';
import * as morph from './morph.js';
import { mark, linkStroke } from './marks.js';
import { header } from './header.js';
import { since } from './since.js';

var root, stage, focusId, pairs = [];

function neighborItem(nb, side) {
  var detail = nb.plain ? nb.summary : [nb.kindText, nb.items.length ? list(nb.items, 3) : null, nb.inferred ? null : nb.found].filter(Boolean).join(' · ');
  var usesFileInCycle = nb.dir === 'out' && !!nb.cycle && nb.cycle.length > 0;
  var cyc = usesFileInCycle ? h('span.cycle', { title: 'Import cycle between files: ' + nb.cycle.join(', ') }, 'cycle') : null;
  var el = h('button.nb', { type: 'button', 'data-key': nb.id, onclick: function () { go(nb.id); } },
    h('span.n' + (nb.mono ? '.mono' : ''), mark(nb.id, nb.mono ? 13.5 : 15.5), vt(h('span.t', nb.name), nb.id, side === 'left' ? 'nb-left' : 'nb-right'), cyc, since ? since.linkTag(nb.id, nb.dir) : null),
    nb.firstOfRun ? h('span.c', nb.context) : null,
    nb.inferred ? h('span.c.how', nb.found.charAt(0).toUpperCase() + nb.found.slice(1)) : null,
    h('span.d', detail));
  return el;
}
function side(cls, s, key, noLines) {
  var col = h('section.side.' + cls, { 'data-key': key });
  if (!s) return col;
  col.append(h('h2', s.title, h('small', String(s.items.length))));
  var lim = limit(s, key);
  lim.shown.forEach(function (nb) { var el = neighborItem(nb, cls); col.append(el); if (!noLines) pairs.push({ el: el, id: nb.id, side: cls, inferred: nb.inferred }); });
  if (lim.rest) col.append(moreButton(lim.rest, lim.expand));
  return col;
}
/* The Interface section: exports grouped by kind, most used first, each with its signature on one line.
   A signature with more to show opens to one field per line. */
var KINDS = [
  { kind: 'function', heading: 'Functions' }, { kind: 'class', heading: 'Classes' }, { kind: 'type', heading: 'Types' },
  { kind: 'const', heading: 'Constants' }, { kind: 'value', heading: 'Values' }];
function byUse(a, b) { return (b.outsideUsers || 0) - (a.outsideUsers || 0) || a.name.localeCompare(b.name); }
function useCount(x) { var n = x.outsideUsers || 0; return h('span.uses', { title: n + (n === 1 ? ' file imports' : ' files import') + ' this name' }, String(n)); }

/* A destructured parameter, such as "{ a, b }" in "({ a, b }: { a: A; b: B })", names the fields it takes, so its names stay
   and an object type written out after it is left out: "({ a, b })". A named type stays: "({ a, b }: Options)". */
function patternAt(s, i, before) {
  if ((s[i] !== '{' && s[i] !== '[') || !/[(,]\s*$/.test(before)) return null;
  var end = groupEnd(s, i), colon = /^\s*(\??)\s*:\s*/.exec(s.slice(end));
  if (!colon) return null;
  var names = [], depth = 0, from = i + 1;
  for (var j = i + 1; j < end - 1; j++) {
    if (isQuote(s[j])) { j = quoteEnd(s, j) - 1; continue; }
    if ('{(['.indexOf(s[j]) >= 0) depth++; else if ('})]'.indexOf(s[j]) >= 0) depth--;
    else if (s[j] === ',' && depth === 0) { names.push(s.slice(from, j)); from = j + 1; }
  }
  names.push(s.slice(from, end - 1));
  names = names.map(function (n) { return n.replace(/\s+/g, ' ').trim(); }).filter(Boolean);
  var typeAt = end + colon[0].length, inlineType = s[typeAt] === '{';
  return { text: s[i] + ' ' + names.join(', ') + ' ' + s[end - 1] + colon[1], next: inlineType ? groupEnd(s, typeAt) : typeAt, typed: !inlineType };
}
function groupEnd(s, i) {
  for (var j = i, depth = 0; j < s.length; j++) {
    if (isQuote(s[j])) { j = quoteEnd(s, j) - 1; continue; }
    if ('{(['.indexOf(s[j]) >= 0) depth++;
    else if ('})]'.indexOf(s[j]) >= 0 && --depth === 0) return j + 1;
  }
  return s.length;
}
/* A signature for reading: comments removed, each object type shown as its member names, and "=>" as an arrow. The arrow is
   swapped in first, so the ">" of "=>" never closes a bracket. An index signature or a mapped type keeps its brackets, as in
   "{ [k: string] }". */
function readable(sig) {
  var s = sig.replace(/\/\*[\s\S]*?(\*\/|$)/g, ' ').replace(/\/\/[^\n]*/g, ' ').replace(/\s*=>\s*/g, ' → ').replace(/\s+/g, ' ').trim();
  var out = '', i = 0;
  while (i < s.length) {
    if (isQuote(s[i])) { var e = quoteEnd(s, i); out += s.slice(i, e); i = e; continue; }
    var pattern = patternAt(s, i, out);
    if (pattern) { out += pattern.text + (pattern.typed ? ': ' : ''); i = pattern.next; continue; }
    if (s[i] !== '{') { out += s[i++]; continue; }
    var depth = 0, j = i, names = [], start = true;
    for (; j < s.length; j++) {
      var ch = s[j];
      if (isQuote(ch)) {
        var qe = quoteEnd(s, j);
        var isKey = depth === 1 && (start ? /^\??\s*:/ : /^\??:/).test(s.slice(qe));
        if (isKey && names.indexOf(s.slice(j, qe)) < 0) names.push(s.slice(j, qe));
        start = false; j = qe - 1; continue;
      }
      var ro = start && /^readonly\s+(?=['"`[])/.exec(s.slice(j));
      if (ro) { j += ro[0].length - 1; continue; }
      if (depth === 1 && ch === '[' && (start || computedKeyAt(s, j))) {
        var key = s.slice(j, groupEnd(s, j));
        if (names.indexOf(key) < 0) names.push(key);
        start = false; j += key.length - 1; continue;
      }
      if ('{([<'.indexOf(ch) >= 0) { depth++; if (depth === 1) { start = true; continue; } }
      else if ('})]>'.indexOf(ch) >= 0) { depth--; if (depth === 0) break; }
      if (depth === 1 && (ch === ';' || ch === ',')) { start = true; continue; }
      if (depth !== 1) continue;
      var prev = s[j - 1] || ' ';
      if (/[\w$]/.test(ch) && !/[\w$]/.test(prev)) {
        var m = start ? /^(?:readonly\s+)?([A-Za-z_$][\w$]*|\d+)\??\s*[:(<]/.exec(s.slice(j)) : /^(?!import\()([A-Za-z_$][\w$]*)\??(?::(?!:)|\()/.exec(s.slice(j)) || genericMethod(s, j);
        if (m && names.indexOf(m[1]) < 0) names.push(m[1]);
      }
      if (/\S/.test(ch)) start = false;
    }
    out += '{ ' + names.join('; ') + ' }';
    i = j + 1;
  }
  out = out.replace(/\(\s*(?:\|\s*)?/g, '(').replace(/^\|\s*/, '').replace(/\s+/g, ' ').trim();
  return shortParams(out);
}
/* A computed key, such as "[queueKey]: Queue", written after a member's type with no separator between them. A "[" right after a
   type, as in "string[]", or after ":" or "|", starts a type, not a key. */
function computedKeyAt(s, j) {
  var before = s.slice(0, j);
  return /\s$/.test(before) && /[\w$)\]}>'"`]$/.test(before.trimEnd()) && /^\??\s*[:(]/.test(s.slice(groupEnd(s, j)));
}
/* A member written without a separator before it, such as "run<T>(key: string): T" after "count: number", is a generic method
   when its type parameters are followed by "(". A type such as "Promise<T>" is not followed by one. */
function genericMethod(s, j) {
  var m = /^([A-Za-z_$][\w$]*)\??</.exec(s.slice(j));
  return m && s[angleEnd(s, j + m[0].length - 1)] === '(' ? m : null;
}
/* The index just past the ">" that closes the "<" at i. The ">" of "=>" closes nothing. */
function angleEnd(s, i) {
  for (var k = i + 1, depth = 1; k < s.length && depth; k++) {
    if (s[k] === '<') depth++; else if (s[k] === '>' && s[k - 1] !== '=') depth--;
  }
  return k;
}
/* A function's parameters past the second become "…", so its return type stays in view. */
function shortParams(s) {
  if (s[0] !== '(') return s;
  var depth = 0, commas = [], end = -1;
  for (var i = 0; i < s.length; i++) {
    var ch = s[i];
    if ('{([<'.indexOf(ch) >= 0) depth++;
    else if ('})]>'.indexOf(ch) >= 0) { depth--; if (depth === 0) { end = i; break; } }
    else if (ch === ',' && depth === 1) commas.push(i);
  }
  if (end < 0 || commas.length < 2) return s;
  return s.slice(0, commas[1]) + ', …' + s.slice(end);
}

function otherRows(f) {
  var rows = [];
  function row(name, kind, text) { return h('div.row', { 'data-key': kind + ':' + name }, h('div.hd', h('span.mono', name), h('small', kind)), text ? h('div.txt', text) : null); }
  f.routes.forEach(function (r) { rows.push(row(r.method + ' ' + r.path, 'route', r.summary)); });
  f.messages.forEach(function (r) { rows.push(row(r.name, 'message, ' + r.direction, r.summary)); });
  f.commands.forEach(function (r) { rows.push(row(r.usage, 'command', r.summary)); });
  f.tools.forEach(function (r) { rows.push(row(r.name, 'tool', r.summary)); });
  f.pages.forEach(function (r) { rows.push(row(r.path, 'screen', r.summary)); });
  return rows;
}
function warnTag(x) { return x.tag ? h('span.warn', ' ' + x.tag) : null; }

/* A quiet heading per kind, most used first, with the number of files that import each name. */
function groupedRows(f) {
  var rows = [];
  KINDS.forEach(function (k) {
    var xs = f.exports.filter(function (x) { return x.kind === k.kind; }).sort(byUse);
    if (!xs.length) return;
    rows.push(h('h3.kindhead', { 'data-key': 'kind:' + k.kind }, k.heading, h('span.n', String(xs.length))));
    xs.forEach(function (x) { rows.push(exportRow(x)); });
  });
  var rest = f.exports.filter(function (x) { return !KINDS.some(function (k) { return k.kind === x.kind; }); });
  rest.sort(byUse).forEach(function (x) { rows.push(exportRow(x)); });
  return rows;
}

/* A signature laid out for reading when its row is opened: each parameter and field on its own line, nested types indented,
   and each doc comment shown as a sentence above the field it describes. A group short enough stays on one line. */
var INLINE_MAX = 56;
var CLOSERS = { '{': '}', '(': ')', '[': ']', '<': '>' };
/* A quoted string is one piece of text: brackets, commas and colons inside it do not shape the layout. */
function quoteEnd(s, i) { var k = i + 1; while (k < s.length && s[k] !== s[i]) k += s[k] === '\\' ? 2 : 1; return Math.min(k + 1, s.length); }
function isQuote(c) { return c === '"' || c === "'" || c === '`'; }
/* An item is a member, parameter or type argument. A member also starts where the signature has no separator before it, as in
   "a: A b(): B", when its name, a quoted key or a "[key]" follows the end of a type. Its modifiers, such as "readonly", stay with
   its name. Items left with no text, such as the space after a final ";", are dropped, and a doc comment there stays as a doc.
   A doc comment inside a member's type, such as one above each variant of a union, starts an item marked "part": a part of the
   member before it, laid out under it and not counted. */
var MEMBER_NAME = /^(?:[A-Za-z_$][\w$]*|\d+(?:\.\d+)?|'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")\??(?:\s*:(?!:)|\()/;
var MODIFIERS = /^\s*(?:(?:readonly|get|set)\s+)+$/;
var TYPE_GOES_ON = /(?:[:|&<(,;{=?]|=>|(?:^|[^\w$.])(?:extends|keyof|typeof|infer|is|asserts|new|abstract|in|as|unique|readonly))\s*$/;
function filled(it) { return it.some(function (p) { return typeof p !== 'string' || p.trim(); }); }
function parseSig(sig) {
  var root = { items: [[]] }, stack = [root], i = 0;
  function top() { return stack[stack.length - 1]; }
  function item() { var g = top(); return g.items[g.items.length - 1]; }
  function text(t) { var it = item(); if (typeof it[it.length - 1] === 'string') it[it.length - 1] += t; else it.push(t); }
  function next() { top().items.push([]); }
  /* A call signature, "(x): T" or "<T>(x: T): T", and a construct signature, "new (x): T", start a member too. */
  function nameAt(j) {
    var k = j + /^(?:(?:readonly|get|set)\s+)*/.exec(sig.slice(j))[0].length;
    if (sig[k] === '[') return /^\??\s*[:(]/.test(sig.slice(groupEnd(sig, k)));
    if (sig[k] === '(' || /^new\s*[(<]/.test(sig.slice(k))) return true;
    if (sig[k] === '<') return sig[angleEnd(sig, k)] === '(';
    return MEMBER_NAME.test(sig.slice(k)) || !!genericMethod(sig, k);
  }
  function memberStarts() {
    var it = item();
    if (top().open !== '{' || !/\s/.test(sig[i - 1] || ' ') || !filled(it) || TYPE_GOES_ON.test(sig.slice(0, i))) return false;
    if (it.every(function (p) { return typeof p === 'string'; }) && MODIFIERS.test(it.join(''))) return false;
    return nameAt(i);
  }
  function insideType(after) {
    var j = after;
    while (true) { j += /^\s*/.exec(sig.slice(j))[0].length; if (sig.slice(j, j + 2) !== '/*') break; var e = sig.indexOf('*/', j + 2); j = e < 0 ? sig.length : e + 2; }
    if (j >= sig.length || '})]>;,'.indexOf(sig[j]) >= 0) return false;
    return TYPE_GOES_ON.test(sig.slice(0, i)) || !nameAt(j);
  }
  function tidy(g) {
    g.items = g.items.filter(function (it) { return filled(it) || it.doc; });
    g.items.forEach(function (it) {
      if (!filled(it)) it.length = 0;
      it.forEach(function (p) { if (typeof p !== 'string') tidy(p); });
    });
  }
  while (i < sig.length) {
    var ch = sig[i], rest = sig.slice(i);
    if (rest.indexOf('/*') === 0) {
      var end = sig.indexOf('*/', i + 2), body = sig.slice(i + 2, end < 0 ? sig.length : end);
      var doc = body.replace(/^\*+/, '').replace(/(^|\s)\*(?=\s)/g, ' ').replace(/\s+/g, ' ').trim();
      if (filled(item())) { var part = stack.length > 1 && insideType(end < 0 ? sig.length : end + 2); next(); if (part) item().part = true; }
      if (doc) { item().doc = (item().doc ? item().doc + ' ' : '') + doc; }
      i = end < 0 ? sig.length : end + 2; continue;
    }
    if (rest.indexOf('=>') === 0) { text(' → '); i += 2; continue; }
    if (memberStarts()) next();
    if (ch === '"' || ch === "'" || ch === '`') { var q = quoteEnd(sig, i); text(sig.slice(i, q)); i = q; continue; }
    if ('{([<'.indexOf(ch) >= 0) {
      var g = { open: ch, close: CLOSERS[ch], items: [[]], pattern: top().open === '(' && !filled(item()) && !!patternAt(sig, i, '(') };
      item().push(g); stack.push(g); i++; continue;
    }
    if ('})]>'.indexOf(ch) >= 0 && stack.length > 1) { top().closed = true; stack.pop(); i++; continue; }
    if ((ch === ';' || ch === ',') && stack.length > 1 && (top().open === '{' || ch === ',')) { i++; next(); continue; }
    text(ch); i++;
  }
  tidy(root);
  return root;
}
function clean(t) { return t.replace(/\s+/g, ' '); }
function flat(parts) {
  return parts.map(function (p) {
    if (typeof p === 'string') return p;
    var inner = p.items.map(function (it) { return flat(it).trim(); }).filter(Boolean);
    var pad = p.open === '{' ? ' ' : '';
    return p.open + pad + inner.join(p.open === '{' && !p.pattern ? '; ' : ', ') + (p.closed ? pad + p.close : '');
  }).join('');
}
function prepared(sig) { return sig.replace(/\(\s*\|/g, '('); }
function structure(sig, words) {
  var lines = [], cur = null, indent = 0;
  function line() { cur = { indent: indent, parts: [] }; lines.push(cur); }
  function emit(t) { if (!cur) line(); cur.parts.push(t); }
  function parts(ps) {
    ps.forEach(function (p) {
      if (typeof p === 'string') { emit(clean(p)); return; }
      var inline = clean(flat([p]));
      var documented = p.items.some(function (it) { return it.doc; });
      if ((inline.length <= INLINE_MAX || p.pattern) && p.closed && !documented) { emit(inline); return; }
      var items = p.items.filter(function (it) { return it.length || it.doc; });
      /* A group with one member, such as a function's single parameter, opens and closes on the lines of that member. */
      if (items.length === 1 && !items[0].doc) {
        emit(p.open); parts(items[0]);
        if (p.open === '{' && p.closed && !/\s$/.test(cur.parts[cur.parts.length - 1])) emit(' ');
      }
      else {
        emit(p.open); indent++;
        items.forEach(function (it) {
          if (it.part) indent++;
          if (it.doc) lines.push({ indent: indent, doc: it.doc });
          line(); parts(it);
          if (it.part) indent--;
        });
        indent--;
        if (p.closed) line();
      }
      if (p.closed) emit(p.close);
    });
  }
  var root = parseSig(prepared(sig));
  root.items.filter(function (it) { return it.length || it.doc; }).forEach(function (it, k) {
    if (it.doc) lines.push({ indent: 0, doc: it.doc });
    if (k > 0 || it.doc) line();
    parts(it);
  });
  var box = h('div.sig.tree');
  lines.forEach(function (l) {
    if (l.doc) { box.append(h('div.doc', { style: '--in:' + l.indent }, l.doc)); return; }
    var t = l.parts.join('').replace(/^\s+|\s+$/g, '');
    if (!t) return;
    box.append(h('div.ln', { style: '--in:' + l.indent }, painted(t, words)));
  });
  return box;
}
/* Signature colors. data/inbox-highlight.js gives each word of a signature a letter for its kind of token, from shiki at build
   time, and SIG_WORD splits the signature into the same words. A shown word takes the letter of the next same word in the
   signature, since reading layouts keep the signature's word order and only leave words out. */
var SIG_WORD = /"(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?|`(?:[^`\\]|\\.)*`?|[A-Za-z_$][\w$]*|\d[\w.]*/g;
var SIG_COMMENT = /\/\*[\s\S]*?(\*\/|$)|\/\/[^\n]*/g;
function sigWords(x) {
  var letters = (window.SIGNATURE_WORDS || {})[x.file + '#' + x.name];
  if (!letters) return null;
  var blanked = x.signature.replace(SIG_COMMENT, function (m) { return ' '.repeat(m.length); });
  return { words: blanked.match(SIG_WORD) || [], letters: letters, at: 0 };
}
function painted(text, w) {
  if (!w) return text;
  var out = [], last = 0, m;
  SIG_WORD.lastIndex = 0;
  while ((m = SIG_WORD.exec(text))) {
    var k = w.words.indexOf(m[0], w.at);
    if (k >= 0) w.at = k + 1; else k = w.words.indexOf(m[0]);
    var kind = k < 0 ? 'v' : w.letters[k];
    if (kind === 'v') continue;
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push(h('span.tk-' + kind, m[0]));
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
/* How much an opened signature shows. A function counts its parameters, and an object type counts its fields, when there are
   two or more. Any other signature counts the lines it opens to, its
   doc comments included. */
function openedSize(sig, laid) {
  var items = parseSig(prepared(sig)).items.filter(function (it) { return it.length; });
  var parts = items.length === 1 ? items[0].filter(function (p) { return typeof p !== 'string' || p.trim(); }) : [];
  var group = parts[0] && typeof parts[0] !== 'string' && parts[0].closed ? parts[0] : null;
  var isFunction = group && group.open === '(' && parts.length === 2 && /^\s*→/.test(parts[1]);
  var isObject = group && group.open === '{' && parts.length === 1;
  var n = group ? group.items.filter(function (it) { return it.length && !it.part; }).length : 0;
  if (isFunction && n > 1) return plural(n, 'param', 'params');
  if (isObject && n > 1) return plural(n, 'field', 'fields');
  return plural(laid.querySelectorAll('.ln, .doc').length, 'line', 'lines');
}
/* An export: its name, how many files import it, and its signature. A signature that lays out on one line, or holds only a comment,
   shows in full. A longer
   one shows on one line, cleaned for reading, and the whole row opens it: a cue at the end of the name line says how much it
   holds, and its arrow turns when open. */
function exportRow(x) {
  var hd = [h('span.mono', x.name), warnTag(x), useCount(x)];
  var key = { 'data-key': 'export:' + x.name };
  if (!x.signature) return h('div.row.x', key, h('div.hd', hd));
  var short = readable(x.signature), laid = structure(x.signature, sigWords(x));
  var lines = laid.querySelectorAll('.ln');
  var docs = laid.querySelectorAll('.doc');
  var onlyComments = !lines.length && docs.length > 0, fitsOneLine = lines.length <= 1 && !docs.length;
  if (fitsOneLine || onlyComments) {
    var whole = lines.length ? lines[0].textContent : onlyComments ? Array.prototype.map.call(docs, function (d) { return d.textContent; }).join(' ') : short;
    return h('div.row.x', key, h('div.hd', hd), h('div.sig.whole', lines.length ? painted(whole, sigWords(x)) : whole));
  }
  var summary = h('summary', h('div.hd', hd, h('span.cue', h('span.size', openedSize(x.signature, laid)), downArrow())), h('span.sig.one', painted(short, sigWords(x))));
  return h('div.row.x', key, h('details.sigd', summary, h('div', { title: 'Close', onclick: function () { this.parentNode.open = false; } }, laid)));
}

function ifaceSection(f) {
  if (!f) return null;
  var rows = groupedRows(f).concat(otherRows(f));
  if (!rows.length) return null;
  return h('div.sec.iface', { 'data-key': 'interface' }, f.basis ? h('p.note', f.basis) : null, rows);
}

/* What the Map leaves out, on the repository page: code in languages the extractor does not read, then code it reads that
   is outside the scope. Each row gives why the part is left out, its number of files and their size. */
var NOT_SHOWN_ROWS = 6;
function size(bytes) {
  var kb = bytes / 1000, mb = kb / 1000;
  if (kb < 1000) return Math.max(1, Math.round(kb)) + ' KB';
  return (mb < 10 ? mb.toFixed(1) : Math.round(mb).toLocaleString('en-US')) + ' MB';
}
function notShownName(p) {
  if (p.kind === 'language') return h('span.nm', p.name);
  if (p.kind === 'tests') return h('span.nm', 'Tests');
  if (p.kind === 'folder') return h('span.nm.mono', { title: p.path + '/' }, p.path + '/');
  return p.path ? h('span.nm', { title: 'Other files in ' + p.path + '/' }, 'Other files in ', h('span.mono', p.path + '/')) : h('span.nm', 'Other top-level files');
}
/* Why a part is left out. A folder's reason comes from the data; a language's and the tests' follow from their kind. */
var LEFT_OUT_BECAUSE = { language: 'The Map does not read this language', tests: 'Tests, fixtures and mocks' };
function notShownSection() {
  var parts = model.repo.notShown || [];
  if (!parts.length) return null;
  var lim = limit({ items: parts }, 'not-shown', NOT_SHOWN_ROWS);
  return h('div.notshown', { 'data-key': 'not-shown' }, h('h2', 'Not on the Map'),
    h('div.rows', h('div.head', { 'data-key': 'head' }, h('span', 'Code'), h('span', 'Reason'), h('span.num', 'Files'), h('span.num', 'Size')),
      lim.shown.map(function (p, i) {
        var firstAfterLanguages = i > 0 && p.kind !== 'language' && lim.shown[i - 1].kind === 'language';
        return h('div.part' + (firstAfterLanguages ? '.after-languages' : ''), { 'data-key': p.kind + ':' + (p.name || p.path || '') },
          notShownName(p), h('span.why', p.reason || LEFT_OUT_BECAUSE[p.kind] || 'Left out by the config'),
          h('span.num', p.files.toLocaleString('en-US')), h('span.num', size(p.bytes)));
      })),
    lim.rest ? moreButton(lim.rest, lim.expand) : null);
}

function kindText(kinds) { return kinds.length === 2 ? 'reads and writes' : kinds[0] === 'read' ? 'reads' : 'writes'; }
function storePaths(s) {
  if (!s.named && s.paths) {
    return h('ul.plist', s.paths.map(function (x) { return h('li', { 'data-key': x.p }, h('span.p', x.p), h('span.kind', kindText(x.kinds))); }));
  }
  if (!s.named) {
    var parts = [];
    if (s.reads) parts.push('reads ' + plural(s.reads, 'path', 'paths'));
    if (s.writes) parts.push('writes ' + (s.reads ? s.writes : plural(s.writes, 'path', 'paths')));
    return h('div.count', parts.join(' and ') + ', in ' + plural(s.files, 'file', 'files'));
  }
  if (s.isFile) {
    return s.groups.map(function (g) {
      return h('div.grp' + (g.unnamed ? '.unnamed' : ''), { 'data-key': g.name },
        h('div.top', h('span.name', g.name), h('span.kind', kindText(g.kinds))),
        h('ul.list', g.paths.map(function (p) { return h('li', { 'data-key': p }, p); })));
    });
  }
  var rows = s.groups.map(function (g) {
    return h('li' + (g.unnamed ? '.unnamed' : ''), { 'data-key': g.name }, h('span.name', { title: g.name }, g.name), h('span.kind', kindText(g.kinds)));
  });
  if (s.rest) rows.push(h('li.more-row', { 'data-key': 'more' }, moreButton(s.rest, s.expand)));
  return h('ul.names', rows);
}

function focusColumn(v) {
  var col = h('section.focus');
  var facts = v.facts.length ? h('div.facts', v.facts.reduce(function (out, f, i) {
    if (i) out.push(h('span.sep', { 'aria-hidden': 'true' }, '·'));
    out.push(h('span' + (f.mono ? '.mono' : '') + (f.short ? '.short' : ''), f.text));
    return out;
  }, [])) : null;
  col.append(h('div.titlerow' + (v.mono ? '.mono' : ''), mark(v.id, v.mono ? 32 : 46), vt(h('h1' + (v.mono ? '.mono' : ''), v.name), v.id), facts));
  col.append(h('p.sum', v.summary));
  if (v.upstream) return col;
  var sinceSection = since && since.section(v); if (sinceSection) col.append(sinceSection);
  v.notes.forEach(function (t) { col.append(h('p.flag', t)); });
  if (v.steps) {
    col.append(h('div.sec', { 'data-key': 'steps' }, v.steps.map(function (g) {
      return h('div.step-part', { 'data-key': g.id }, h('button.link', { type: 'button', onclick: function () { go(g.id); } }, mark(g.id, 15), g.name),
        g.files.map(function (f) { return h('button.step', { type: 'button', 'data-key': f.id, onclick: function () { go(f.id); } }, h('span.mono', f.name), h('span.s', f.summary)); }));
    })));
  }
  if (v.children.length) {
    col.append(h('div.sec', { 'data-key': 'contents' }, h('h2.kindhead', { 'data-key': 'heading' }, v.partsHeading, h('span.n', String(v.children.length))), v.children.map(function (c) {
      var el = h('button.child', { type: 'button', 'data-key': c.id, onclick: function () { go(c.id); } },
        h('span.hd', mark(c.id, c.mono ? 14 : 16.5), vt(h('b' + (c.mono ? '.mono' : ''), c.name), c.id, 'inner'), c.files != null ? h('small', plural(c.files, 'file', 'files')) : null, since ? since.childMarks(c.id) : null),
        h('span.s', c.summary), c.flag ? h('span.flag', c.flag) : null);
      return el;
    })));
  }
  if (v.isRoot) { var notShown = notShownSection(); if (notShown) col.append(notShown); }
  var iface = ifaceSection(v.iface); if (iface) col.append(iface);
  if (v.rw.length) {
    col.append(h('div.sec.rw', { 'data-key': 'rw' }, v.rw.map(function (r) {
      var link = h('button.link', { type: 'button', onclick: function () { go(r.id); } }, mark(r.id, 15), r.name);
      var found = r.found ? h('div.txt.found', r.found.charAt(0).toUpperCase() + r.found.slice(1)) : null;
      if (r.paths) return h('div.row.paths', { 'data-key': r.id }, link, storePaths(r.paths), found);
      return h('div.row', { 'data-key': r.id }, link,
        r.read.length ? h('div.txt', 'reads ', h('span.mono', r.read.join(', '))) : null,
        r.write.length ? h('div.txt', 'writes ', h('span.mono', r.write.join(', '))) : null,
        found);
    })));
  }
  if (v.caps.length) col.append(h('div.sec.caps', { 'data-key': 'caps' }, h('h2', 'Features that pass through it'), v.caps.map(function (c) { return h('button.link', { type: 'button', 'data-key': c.id, onclick: function () { go(c.id); } }, mark(c.id, 15), c.name); })));
  return col;
}

/* One curve from each neighbor's mark to the focus title. A side's curves cross the focus column's edge side by side, centered on
   the title's mark and within one line's height, unless that would put them under 2 px apart. From that edge each runs straight
   on toward the focus and fades out over its last REACH px. It stops GAP px short of any title text in its way. When the text
   leaves no room, the whole fade moves out of the column, so it always ends GAP px before the text. A curve that stays bends to
   its new ends, one that arrives fades in, and one that leaves fades out. */
var REACH = 48, GAP = 8;
/* Opacity along the fade follows smoothstep, so neither the fade's start nor its end shows as an edge. */
var FADE = [[0, 1], [0.25, 0.84375], [0.5, 0.5], [0.75, 0.15625], [1, 0]];
function fadeMask(svgEl, side, from, to) {
  var id = 'links-fade-' + side, mask = svgEl.querySelector('#' + id);
  if (!mask) {
    var grad = svg('linearGradient', { id: id + '-ramp', gradientUnits: 'userSpaceOnUse' });
    FADE.forEach(function (s) { grad.append(svg('stop', { offset: s[0], 'stop-color': '#fff', 'stop-opacity': s[1] })); });
    mask = svg('mask', { id: id, maskUnits: 'userSpaceOnUse', x: -1e5, y: -1e5, width: 2e5, height: 2e5 });
    mask.append(svg('rect', { x: -1e5, y: -1e5, width: 2e5, height: 2e5, fill: 'url(#' + id + '-ramp)' }));
    svgEl.prepend(grad, mask);
  }
  var ramp = svgEl.querySelector('#' + id + '-ramp');
  ramp.setAttribute('x1', from); ramp.setAttribute('x2', to); ramp.setAttribute('y1', 0); ramp.setAttribute('y2', 0);
  return 'url(#' + id + ')';
}
function drawLines(focusEl, animate) {
  var svgEl = stage.querySelector(':scope > svg.links');
  if (!svgEl) { svgEl = svg('svg', { class: 'links', 'aria-hidden': 'true' }); stage.append(svgEl); }
  var old = new Map();
  svgEl.querySelectorAll('path').forEach(function (p) { old.set(p.getAttribute('data-key'), p); });
  svgEl.querySelectorAll('linearGradient').forEach(function (g) { if (g._path && !g._path.isConnected) g.remove(); });
  var motion = animate && !morph.still();
  var o = stage.getBoundingClientRect(), fr = focusEl.getBoundingClientRect();
  var h1 = focusEl.querySelector('h1'), titleRow = focusEl.querySelector('.titlerow'), titleMark = titleRow.querySelector('.mark').getBoundingClientRect();
  var ty = titleMark.top + titleMark.height / 2 - o.top, lineHeight = Math.round(parseFloat(getComputedStyle(h1).lineHeight));
  var titleInk = [titleMark], walker = document.createTreeWalker(titleRow, NodeFilter.SHOW_TEXT), range = document.createRange();
  while (walker.nextNode()) { range.selectNodeContents(walker.currentNode); titleInk.push.apply(titleInk, Array.from(range.getClientRects())); }
  pairs.forEach(function (p) {
    var m = p.el.querySelector('.mark').getBoundingClientRect();
    p.markY = m.top + m.height / 2 - o.top;
    p.markRect = m;
  });
  var ends = {};
  ['left', 'right'].forEach(function (side) {
    var list = pairs.filter(function (p) { return p.side === side; }).sort(function (a, b) { return a.markY - b.markY; });
    if (!list.length) return;
    var gap = list.length > 1 ? Math.max(2, Math.min(4, Math.floor(lineHeight / (list.length - 1)))) : 0;
    list.forEach(function (p, i) { p.endY = ty + (i - (list.length - 1) / 2) * gap; });
    /* inward is the direction from this side's neighbors toward the focus. */
    var inward = side === 'left' ? 1 : -1, edge = (side === 'left' ? fr.left : fr.right) - o.left;
    var top = list[0].endY + o.top - 1, bottom = list[list.length - 1].endY + o.top + 1;
    var stop = edge + inward * REACH;
    titleInk.forEach(function (r) {
      if (r.bottom < top || r.top > bottom) return;
      var near = (side === 'left' ? r.left : r.right) - o.left - inward * GAP;
      if ((stop - near) * inward > 0) stop = near;
    });
    var curveEnd = (stop - edge) * inward < 0 ? stop : edge;
    ends[side] = { curveEnd: curveEnd, stop: stop, mask: fadeMask(svgEl, side, stop - inward * REACH, stop) };
  });
  pairs.forEach(function (p) {
    var m = p.markRect, y = p.markY, ey = p.endY, end = ends[p.side], x1, x2 = end.curveEnd;
    x1 = p.side === 'left' ? m.right - o.left + 8 : m.left - o.left - 8;
    var dx = (x2 - x1) * 0.55;
    var d = 'M' + x1 + ',' + y + ' C' + (x1 + dx) + ',' + y + ' ' + (x2 - dx) + ',' + ey + ' ' + x2 + ',' + ey + ' L' + end.stop + ',' + ey;
    var key = p.side + ':' + p.id, path = old.get(key);
    if (path) {
      old.delete(key);
      var was = path.getAttribute('d');
      path.setAttribute('d', d);
      if (motion && was !== d && CSS.supports('d', 'path("M0,0")')) morph.track(path.animate([{ d: 'path("' + was + '")' }, { d: 'path("' + d + '")' }], morph.moveTiming()));
    } else {
      path = svg('path', { d: d, 'data-key': key });
      svgEl.append(path);
      if (motion) morph.fadeIn(path);
    }
    path.setAttribute('mask', end.mask);
    path.classList.toggle('inferred', !!p.inferred);
    linkStroke(path, p.id, focusId, { x: x1, y: y }, { x: x2, y: ey });
    p.el._path = path;
    if (!p.el._linked) {
      p.el._linked = true;
      var on = function () { this._path.classList.add('on'); }, off = function () { this._path.classList.remove('on'); };
      p.el.addEventListener('pointerenter', on); p.el.addEventListener('pointerleave', off);
      p.el.addEventListener('focus', on); p.el.addEventListener('blur', off);
    }
  });
  old.forEach(function (path) {
    if (motion) morph.fadeOut(path);
    else { path.remove(); if (path._gradient) path._gradient.remove(); }
  });
}

function buildStage(v) {
  var el = h('main.stage' + (v.upstream ? '.up' : ''));
  focusId = v.id;
  var focusEl = focusColumn(v);
  if (v.upstream) {
    var row = h('div.uprow.fade-x');
    if (!v.upstream.cols.length) row.append(h('section.side.right', h('p.note', 'Nothing in the repository depends on ' + v.name + '.')));
    v.upstream.cols.forEach(function (c) { row.append(side('right', { title: c.title, items: c.items }, 'up' + c.d, c.d > 1)); });
    el.append(focusEl, row);
  } else {
    el.append(side('left', v.left, 'inc'), focusEl, side('right', v.right, 'out'));
  }
  return el;
}
function focusOf(st) { return st.querySelector(':scope > section.focus'); }

function render(v) {
  morph.settle();
  pairs = [];
  if (!root) {
    root = document.getElementById('columns-mode');
    root.classList.add('columns-page');
  }
  root.textContent = '';
  stage = buildStage(v);
  root.append(header(v), stage);
  drawLines(focusOf(stage));
}
/* The same article in focus, with a setting or view changed: the page is updated in place. */
function update(v) {
  if (!root || !stage || !stage.isConnected) { render(v); return; }
  pairs = [];
  var next = h('div', header(v), buildStage(v));
  morph.update(root, next, function (kept) {
    pairs.forEach(function (p) { p.el = kept.get(p.el) || p.el; });
    stage = root.querySelector(':scope > main.stage');
    drawLines(focusOf(stage), true);
  });
}
/* The view does not depend on the window's width, so a resize only redraws the curves. */
var t; window.addEventListener('resize', function () { clearTimeout(t); t = setTimeout(function () { if (stage && stage.isConnected && state.mode === 'columns') drawLines(focusOf(stage)); }, 120); });
export { render, update };
export { settle } from './morph.js';
