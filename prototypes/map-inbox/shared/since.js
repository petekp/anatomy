/* What changed in the shape since a baseline commit: the summary on the repository page, the Since section on a module
   page, and counts and tags on the rows below them. The changes come from data/<repo>-since.js, which tools/since.mjs
   writes. A repository without that file draws exactly as it did. */
import { h } from './dom.js';
import { model, plural, name, isPath } from './nodes.js';
import { state, go, limit, moreButton } from './core.js';

var D = window.ANATOMY_SINCE;
var hasData = !!D && D.repo === model.repo.name && D.to.commit === model.repo.commit;
/* null when the page has no comparison data for this commit. */
export var since = hasData ? sinceSections() : null;

function sinceSections() {
  /* ---------- the baseline ---------- */
  /* The page remembers the commit it last showed, and the one it showed before that. Only the precomputed baseline has
     data, so the page compares with it, and calls it your last look only when it is. The first visit has no record, so
     the baseline stands in for it. */
  var KEY = 'anatomy.shown.' + model.repo.name;
  var shown = null;
  try { shown = JSON.parse(localStorage.getItem(KEY)); } catch (e) { shown = null; }
  if (!shown || typeof shown.now !== 'string') shown = { now: model.repo.commit, before: D.from.commit };
  else if (shown.now !== model.repo.commit) shown = { now: model.repo.commit, before: shown.now };
  try { localStorage.setItem(KEY, JSON.stringify(shown)); } catch (e) { /* A page with no storage still shows the comparison. */ }
  var day = D.from.committedOn.slice(5);
  var heading = (shown.before === D.from.commit ? 'Since you last looked, ' : 'Since ') + day;

  /* ---------- lookups ---------- */
  var gone = new Map(D.gone.map(function (g) { return [g.id, g]; }));
  function at(id) { return D.nodes[id] || {}; }
  function isNew(id) { return at(id).status === 'added'; }
  function linkSet(list) { return new Set(list.map(function (l) { return l.from + ' > ' + l.to; })); }
  var NEW_LINKS = { module: linkSet(D.links.module.added), package: linkSet(D.links.package.added) };

  /* ---------- marks ---------- */
  var SIGN = { added: '+', removed: '−', changed: '~', moved: '»' };
  /* A count in its change's color, sign and digits together, with its words after it in the text color. */
  function count(change, n, words) {
    return h('span.chg', h('b.chg-' + change, SIGN[change] + n), words == null ? null : [' '].concat(words));
  }
  /* A count whose words take its color and weight too, beside a row's name. */
  function wholeCount(change, n, words) { return h('span.chg', h('b.chg-' + change, SIGN[change] + n + ' ' + words)); }
  function tag(text) { return h('span.tag', text); }
  function ref(id) {
    if (!model.byId.has(id)) return h('span' + (gone.has(id) && gone.get(id).kind !== 'package' ? '.mono' : ''), gone.has(id) ? gone.get(id).name : id);
    var link = h('button.link.ref' + (isPath(id) ? '.mono' : ''), { type: 'button', onclick: function () { go(id); } }, name(id));
    return isNew(id) ? h('span.named', link, ' ', tag('New')) : link;
  }
  function files(n) { return n === 1 ? 'file' : 'files'; }

  /* ---------- the counts ---------- */
  function line(key, parts) { return h('div.ln', { 'data-key': key }, parts); }
  /* Counts of parts and links, one to a line, then the exports' counts on one line under their label. */
  function grid(structure, exports) {
    var rows = structure.concat(exports.length ? [line('exports', [h('span.lab', 'Exports'), exports])] : []);
    return rows.length ? h('div.counts', rows) : null;
  }
  function exportCounts(c) {
    c = c || {};
    return ['added', 'removed', 'changed'].filter(function (k) { return c[k]; }).map(function (k) { return count(k, c[k], k); });
  }
  function repoStructure() {
    var c = D.counts, out = [];
    function both(key, group, one, many) {
      if (group.added) out.push(line(key + '+', count('added', group.added, group.added === 1 ? one : many)));
      if (group.removed) out.push(line(key + '-', count('removed', group.removed, group.removed === 1 ? one : many)));
    }
    both('files', c.files, 'file', 'files');
    if (c.files.moved) out.push(line('moved', count('moved', c.files.moved, (c.files.moved === 1 ? 'file' : 'files') + ' moved between modules')));
    both('modules', c.modules, 'module', 'modules');
    both('packages', c.packages, 'package', 'packages');
    both('plinks', c.packageLinks, 'link between packages', 'links between packages');
    both('mlinks', c.moduleLinks, 'link between modules', 'links between modules');
    both('olinks', c.outsideLinks, 'link to outside the code', 'links to outside the code');
    return out;
  }

  /* A module's added and removed links, one line for each module at the other end, in the words of the columns beside it. */
  function linkLines(id) {
    var out = [];
    [['added', D.links.module.added], ['removed', D.links.module.removed]].forEach(function (pair) {
      var byEnd = new Map();
      pair[1].forEach(function (l) {
        var other = l.from === id ? l.to : l.to === id ? l.from : null;
        if (!other || (!state.inferred && l.inferred)) return;
        if (!byEnd.has(other)) byEnd.set(other, { out: false, inc: false });
        byEnd.get(other)[l.from === id ? 'out' : 'inc'] = true;
      });
      byEnd.forEach(function (d, other) {
        var words = d.out && d.inc ? ['links with ', ref(other), ', one each way'] : [d.out ? 'link, depends on ' : 'link, depended on by ', ref(other)];
        out.push(line('link-' + pair[0] + '-' + other, count(pair[0], d.out && d.inc ? 2 : 1, words)));
      });
    });
    return out;
  }
  function moduleStructure(id) {
    var n = at(id), f = n.files || {}, out = [];
    if (f.added) out.push(line('files+', count('added', f.added, files(f.added))));
    if (f.removed) out.push(line('files-', count('removed', f.removed, files(f.removed))));
    function moved(list, dir) {
      var byEnd = new Map();
      list.forEach(function (m) { var end = dir === 'to' ? m.to : m.from; if (!byEnd.has(end)) byEnd.set(end, []); byEnd.get(end).push(m.file); });
      byEnd.forEach(function (fs, end) {
        out.push(line('moved-' + dir + '-' + end, [count('moved', fs.length, [files(fs.length) + (dir === 'to' ? ' moved to ' : ' moved here from '), ref(end)]),
          h('span.names', fs.map(function (x) { return x.split('/').pop(); }).join(', '))]));
      });
    }
    moved(D.moves.filter(function (m) { return m.from === id; }), 'to');
    moved(D.moves.filter(function (m) { return m.to === id; }), 'from');
    return isNew(id) ? out : out.concat(linkLines(id));
  }

  /* ---------- changed exports ---------- */
  /* A changed signature shows the text around each change, cut at a word, and each long change cut in its middle.
     It shows the first few changes and counts the rest. */
  var AROUND = 24, LONGEST = 96, CHANGES_SHOWN = 3;
  function headCut(t, n) { var cut = t.slice(0, n || AROUND), m = cut.match(/^[\s\S]*[\s,;|&(){}<>\[\]]/); return (m ? m[0] : cut).replace(/\s+$/, ''); }
  function tailCut(t, n) { var cut = t.slice(-(n || AROUND)), m = cut.match(/[\s,;|&(){}<>\[\]][\s\S]*$/); return (m ? m[0] : cut).replace(/^\s+/, ''); }
  function headOf(t) { return t.length <= AROUND ? t : headCut(t) + '…'; }
  function tailOf(t) { return t.length <= AROUND ? t : '…' + tailCut(t); }
  function trimChange(t) { return t.length <= LONGEST ? t : headCut(t, LONGEST / 2) + ' … ' + tailCut(t, LONGEST / 2); }
  function sigDiff(runs) {
    var el = h('div.sigdiff'), changes = 0, shown = 0;
    runs.forEach(function (r, i) { if (r[0] !== 0 && (i === 0 || runs[i - 1][0] === 0)) changes++; });
    for (var i = 0; i < runs.length; i++) {
      var r = runs[i], t = r[1];
      if (r[0] !== 0) {
        if (i === 0 || runs[i - 1][0] === 0) {
          if (shown === CHANGES_SHOWN) { el.append(h('span.rest', plural(changes - shown, 'more change', 'more changes'))); break; }
          shown++;
        }
        el.append(h(r[0] > 0 ? 'ins' : 'del', trimChange(t)));
        continue;
      }
      var first = i === 0, last = i === runs.length - 1;
      if (first && last) el.append(t);
      else if (first) el.append(tailOf(t));
      else if (last) el.append(headOf(t));
      else el.append(t.length > AROUND * 2 + 8 ? headCut(t) + ' … ' + tailCut(t) : t);
    }
    return el;
  }
  var ORDER = { removed: 0, changed: 1, added: 2 };
  function exportRows(id) {
    var rows = D.exports.filter(function (x) { return x.module === id; }).sort(function (a, b) { return ORDER[a.change] - ORDER[b.change]; });
    if (!rows.length) return null;
    var lim = limit({ items: rows }, 'since-exports');
    var list = h('div.xrows', { 'data-key': 'since-exports' }, lim.shown.map(function (x) {
      var file = x.file.split('/').pop();
      return h('div.xrow', { 'data-key': x.change + ':' + x.file + '#' + x.name },
        h('b.sign.chg-' + x.change, { title: x.change === 'added' ? 'Added' : x.change === 'removed' ? 'Removed' : 'Changed' }, SIGN[x.change]),
        h('div.hd', h('span.mono.nm' + (x.change === 'removed' ? '.gone' : ''), x.name),
          model.byId.has(x.file) ? h('button.link.file', { type: 'button', onclick: function () { go(x.file); } }, file) : h('span.file', file),
          x.was ? h('span.was', 'was a ' + x.was) : null),
        x.diff ? sigDiff(x.diff) : null);
    }));
    if (lim.rest) list.append(moreButton(lim.rest, lim.expand));
    return list;
  }

  /* ---------- comparing with another commit ---------- */
  /* Only commits with precomputed data can be compared, so the menu lists those. */
  function compare() {
    var button = h('button.link.compare', { type: 'button', 'data-k': 'compare', 'aria-haspopup': 'dialog', popovertarget: 'pop-compare' }, 'Compare with another commit');
    var pop = h('div.pop.compare-pop', { id: 'pop-compare', popover: 'auto', role: 'dialog', 'aria-label': 'Compare with' },
      h('fieldset', h('legend', 'Compare with'),
        h('label.opt', h('input', { type: 'radio', name: 'baseline', value: D.from.commit, checked: true }),
          h('span', day), h('span.mono', D.from.commit.slice(0, 7)))));
    button.style.setProperty('anchor-name', '--pop-compare');
    pop.style.setProperty('position-anchor', '--pop-compare');
    return [button, pop];
  }
  function section(body, extra) {
    return h('section.since', { 'data-key': 'since', 'aria-label': heading }, h('div.head', h('h2', heading), compare()), body, extra);
  }

  return {
    /* The section under the summary: on the repository page, with the written summary, and on a module that changed. */
    section: function (v) {
      if (v.isRoot) {
        var story = D.summary.sentences.length ? h('div.story', { 'data-key': 'story' }, D.summary.sentences.map(function (s, i) {
          return h('p', { 'data-key': 'p' + i }, s.split(/(\[\[[^\]]+\]\])/).map(function (part) {
            var m = part.match(/^\[\[([^\]|]+)(?:\|([^\]]*))?\]\]$/);
            if (!m) return part;
            if (!m[2]) return ref(m[1]);
            var link = h('button.link.ref', { type: 'button', onclick: function () { go(m[1]); } }, m[2]);
            return isNew(m[1]) ? h('span.named', link, ' ', tag('New')) : link;
          }));
        })) : null;
        return section(grid(repoStructure(), exportCounts(D.counts.exports)), story);
      }
      if (!v.id || model.node(v.id).kind !== 'module') return null;
      var structure = moduleStructure(v.id), xs = exportCounts(at(v.id).exports);
      if (!structure.length && !xs.length) return null;
      return section(grid(structure, xs), exportRows(v.id));
    },
    /* Beside a row's name: New for an added part, else its added and removed files, or a file's changed exports. */
    childMarks: function (id) {
      if (isNew(id)) return tag('New');
      var n = at(id), out = [];
      if (model.node(id).kind === 'file') {
        var moved = D.moves.filter(function (m) { return m.file === id; })[0];
        if (moved && moved.to === state.focus) out.push(count('moved', '', 'moved here'));
        var xs = exportCounts(n.exports);
        if (xs.length) out.push(h('span.lab', 'Exports'), xs);
      } else {
        var f = n.files || {};
        if (f.added) out.push(wholeCount('added', f.added, files(f.added)));
        if (f.removed) out.push(wholeCount('removed', f.removed, files(f.removed)));
      }
      return out.length ? h('span.marks', out) : null;
    },
    /* "New link" on a neighbor whose link to the focus is new, at the level both are drawn at. */
    linkTag: function (nbId, dir) {
      var focus = state.focus;
      if (!focus || isNew(focus) || !model.byId.has(nbId)) return null;
      var level = model.node(focus).kind, set = NEW_LINKS[level];
      if (!set) return null;
      var key = dir === 'out' ? focus + ' > ' + nbId : nbId + ' > ' + focus;
      return set.has(key) ? tag('New link') : null;
    }
  };
}
