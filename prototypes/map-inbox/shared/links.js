/* Draws what a hovered article uses and what uses it. Lines run only in the gaps between articles and regions, and a line
   turns only to move from one gap to another. A small arrowhead marks the end of a link that is used, links that
   import only types are fainter, and links the extractor inferred are dashed. */
import { svg } from './dom.js';
import { hue, linkStroke } from './marks.js';

/* The middle of the 32 px gaps between cells and rows, and of the 64 px gaps between regions, in map.html's grid. */
var GUTTER = 16, REGION_GUTTER = 32;

export function Links(api) {
  var world = api.world, wires = api.wires;
  var drawn = [];

  function scale() { return new DOMMatrix(getComputedStyle(world).transform).a || 1; }
  /* The same factor as --zf in canvas.css, so lines and arrowheads grow with the labels. */
  function zf() { return Math.min(1.9, Math.max(1, 0.8 / scale())); }
  /* An article's box, its mark and the end of its label's first line, in world coordinates. */
  function geom(id) {
    var el = api.cards.get(id), p = api.pos.get(id), z = api.size(id), s = scale(), wr = world.getBoundingClientRect();
    var mk = el.querySelector('.head .mark').getBoundingClientRect();
    var range = document.createRange(); range.selectNodeContents(el.querySelector('.title'));
    var rects = Array.from(range.getClientRects()), first = rects[0], right = first.right;
    rects.forEach(function (r) { if (Math.abs(r.top - first.top) < 2) right = Math.max(right, r.right); });
    return { id: id, x: p.x, y: p.y, w: z.w, h: z.h,
      ml: (Math.round(mk.left) - wr.left) / s, cy: (Math.floor((mk.top + mk.bottom) / 2) - wr.top) / s, lr: (Math.round(right) - wr.left) / s };
  }
  function regions() { return Array.from(world.querySelectorAll('.region')).map(function (r) { return { x: r.offsetLeft, y: r.offsetTop, w: r.offsetWidth, h: r.offsetHeight }; }); }
  function regionOf(g, all) { return all.find(function (r) { return g.x > r.x && g.x < r.x + r.w && g.y > r.y && g.y < r.y + r.h; }); }
  /* A port sits a little off the mark or the label's end, so an arrowhead there does not touch the text. */
  function port(g, side) { var d = 8 + 8 * (zf() - 1) / 0.9; return side === 'l' ? { x: g.ml - d, y: g.cy } : { x: g.lr + d, y: g.cy }; }
  function gutter(g, side) { return side === 'l' ? g.x - GUTTER : g.x + g.w + GUTTER; }
  function entries(l) {
    var out = [];
    l.out.forEach(function (v, k) { out.push({ id: k, uses: true, n: v.n, types: v.types, inferred: v.inferred }); });
    l.inc.forEach(function (v, k) { out.push({ id: k, uses: false, n: v.n, types: v.types, inferred: v.inferred }); });
    return out;
  }

  /* An orthogonal line through the given corners, each rounded with the same radius. Two corners share the segment between them,
     so each may use half of it; a corner next to an end may use the whole segment. */
  function ortho(pts, radius) {
    var q = [];
    pts.forEach(function (p) { var last = q[q.length - 1]; if (!last || Math.abs(last.x - p.x) > 0.5 || Math.abs(last.y - p.y) > 0.5) q.push(p); });
    q = q.filter(function (b, i) { if (!i || i === q.length - 1) return true; var a = q[i - 1], c = q[i + 1]; return !((Math.abs(a.x - b.x) < 0.5 && Math.abs(b.x - c.x) < 0.5) || (Math.abs(a.y - b.y) < 0.5 && Math.abs(b.y - c.y) < 0.5)); });
    var d = 'M' + q[0].x + ',' + q[0].y;
    for (var i = 1; i < q.length - 1; i++) {
      var a = q[i - 1], b = q[i], c = q[i + 1];
      var r = Math.min(radius, Math.hypot(b.x - a.x, b.y - a.y) / (i === 1 ? 1 : 2), Math.hypot(c.x - b.x, c.y - b.y) / (i === q.length - 2 ? 1 : 2));
      var t1 = toward(b, a, r), t2 = toward(b, c, r);
      d += ' L' + t1.x + ',' + t1.y + ' Q' + b.x + ',' + b.y + ' ' + t2.x + ',' + t2.y;
    }
    var e = q[q.length - 1];
    return d + ' L' + e.x + ',' + e.y;
  }
  function toward(from, to, r) { var l = Math.hypot(to.x - from.x, to.y - from.y) || 1; return { x: from.x + (to.x - from.x) * r / l, y: from.y + (to.y - from.y) * r / l }; }

  /* Drawing. A line draws itself in from its start; it undraws and fades when it leaves. */
  /* Ports and lanes sit on whole screen pixels. A stroke an odd number of pixels wide is moved half a pixel so it fills whole pixels instead of blurring across two. */
  function onPixels(p, width) {
    var s = scale(), half = Math.round(width * s) % 2 ? 0.5 / s : 0;
    if (half) p.setAttribute('transform', 'translate(' + half + ' ' + half + ')');
  }
  /* A dashed line cannot also draw itself in with a dash, so it fades in. Round caps lengthen each dash by the line's width,
     so the gap grows with the width and stays 3 px at 100%. */
  function line(d, width, opts) {
    opts = opts || {};
    var z = zf(), dash = opts.dashed ? ';stroke-dasharray:' + (2 * z).toFixed(2) + ' ' + ((3 + width) * z).toFixed(2) : '';
    var p = svg('path', { d: d, class: (opts.dashed ? 'dash' : 'draw') + (opts.faint ? ' faint' : ''), style: 'stroke-width:' + (width * z).toFixed(2) + 'px' + dash + (opts.delay ? ';transition-delay:' + opts.delay + 'ms' : '') });
    if (!opts.dashed) p.setAttribute('pathLength', 1);
    onPixels(p, width * zf()); wires.append(p); drawn.push(p);
    var g = linkStroke(p, opts.from, opts.to, opts.start, opts.end);
    if (g) drawn.push(g);
    return p;
  }
  /* An arrowhead at a port, pointing into the article: side is the side of the article the port is on. It takes the article's color. */
  function arrow(pt, side, faint, id) {
    var k = 3.4 * zf(), dir = side === 'l' ? 1 : -1;
    var p = svg('path', { d: 'M' + (pt.x - dir * k * 1.2) + ',' + (pt.y - k) + ' L' + pt.x + ',' + pt.y + ' L' + (pt.x - dir * k * 1.2) + ',' + (pt.y + k), class: 'head' + (faint ? ' faint' : ''), style: 'stroke-width:' + (1.2 * zf()).toFixed(2) + 'px' });
    onPixels(p, 1.2 * zf()); wires.append(p); drawn.push(p); p.style.stroke = hue(id); return p;
  }
  /* A trunk's count sits just above the trunk, a little before its turn. Trunks into two regions stacked in one column end side by side,
     so a count that would cover another moves just below its own trunk, and then further back along it. */
  var counts = [];
  function count(text, x, y0, dir) {
    var z = zf(), t = svg('text', { x: x, y: y0 - 6 * z, class: 'count', 'text-anchor': 'middle', style: 'font-size:' + (12 * z).toFixed(1) + 'px' });
    t.textContent = text; wires.append(t); drawn.push(t); counts.push({ t: t, x: x, y0: y0, dir: dir }); return t;
  }
  function separateCounts() {
    var z = zf(), placed = [];
    function overlaps(b) { return placed.some(function (p) { return b.x < p.x + p.width + 2 * z && p.x < b.x + b.width + 2 * z && b.y < p.y + p.height && p.y < b.y + b.height; }); }
    counts.sort(function (a, b) { return a.y0 - b.y0; }).forEach(function (c) {
      var back = -c.dir * (c.t.getBBox().width + 8 * z), spots = [[0, -6 * z], [0, 15 * z], [back, -6 * z], [back, 15 * z]];
      var free = spots.find(function (s) {
        c.t.setAttribute('x', c.x + s[0]); c.t.setAttribute('y', c.y0 + s[1]);
        return !overlaps(c.t.getBBox());
      }) || spots[0];
      c.t.setAttribute('x', c.x + free[0]); c.t.setAttribute('y', c.y0 + free[1]);
      placed.push(c.t.getBBox());
    });
    counts = [];
  }
  function reveal() {
    wires.getBoundingClientRect();
    drawn.forEach(function (p) { if (!p.classList.contains('in')) p.classList.add('in'); });
  }
  function hide() {
    drawn.forEach(function (p) { p.classList.remove('in'); setTimeout(function () { p.remove(); }, 420); });
    drawn = []; counts = [];
  }

  function radius() { return 8 * zf(); }
  /* The x of the vertical run beside a port: the gap the line prefers, moved out if needed so the last turn into the port
     keeps the full radius. */
  function turnX(pt, side, prefer) { return side === 'l' ? Math.min(prefer, pt.x - radius()) : Math.max(prefer, pt.x + radius()); }
  /* True when nothing sits between the article and its region's edge on that side, in the article's row,
     so a line can run straight from its label to the gap outside the region. */
  function rowClear(g, side, R) {
    var clear = true;
    api.pos.forEach(function (p, k) {
      if (k === g.id || Math.abs(p.y - g.y) > 1 || p.x < R.x || p.x > R.x + R.w) return;
      if (side === 'l' ? p.x < g.x : p.x > g.x) clear = false;
    });
    var s = scale(), wr = world.getBoundingClientRect();
    world.querySelectorAll('.label').forEach(function (el) {
      var r = el.getBoundingClientRect(), x = (r.left - wr.left) / s, y0 = (r.top - wr.top) / s, y1 = (r.bottom - wr.top) / s;
      if (g.cy < y0 || g.cy > y1 || x < R.x || x > R.x + R.w) return;
      if (side === 'l' ? x < g.x : x > g.x + g.w) clear = false;
    });
    return clear;
  }
  /* Of the gaps above and below an article's row, the one nearer y. */
  function channelToward(g, y) { var above = g.y - GUTTER, below = g.y + g.h + GUTTER; return Math.abs(y - above) <= Math.abs(y - below) ? above : below; }
  /* The y nearest to y where a horizontal run from x0 to x1 crosses no article and no title. Rows in different regions
     need not line up, so a gap between rows in one region can cross an article in another. */
  function lane(y, x0, x1) {
    var lo = Math.min(x0, x1), hi = Math.max(x0, x1), s = scale(), wr = world.getBoundingClientRect(), boxes = [];
    api.pos.forEach(function (p, k) { var z = api.size(k); if (p.x + z.w + GUTTER > lo && p.x - GUTTER < hi) boxes.push({ y0: p.y - 8, y1: p.y + z.h + 8 }); });
    world.querySelectorAll('.label').forEach(function (el) {
      var r = el.getBoundingClientRect(), x = (r.left - wr.left) / s, w = r.width / s;
      if (x + w > lo && x < hi) boxes.push({ y0: (r.top - wr.top) / s - 4, y1: (r.bottom - wr.top) / s + 4 });
    });
    function clear(c) { return boxes.every(function (b) { return c <= b.y0 || c >= b.y1; }); }
    if (clear(y)) return y;
    var best = null;
    boxes.forEach(function (b) { [b.y0 - GUTTER / 2, b.y1 + GUTTER / 2].forEach(function (c) { if (clear(c) && (best === null || Math.abs(c - y) < Math.abs(best - y))) best = c; }); });
    return best === null ? y : best;
  }

  function show(id, l) {
    counts = [];
    var H = geom(id), all = regions(), RH = regionOf(H, all);
    var groups = new Map();
    entries(l).forEach(function (e) {
      var G = geom(e.id), R = regionOf(G, all);
      var key = R === RH ? 'inside' : all.indexOf(R);
      if (!groups.has(key)) groups.set(key, { region: R, members: [] });
      groups.get(key).members.push({ g: G, e: e });
    });
    groups.forEach(function (grp, key) {
      if (key === 'inside') grp.members.forEach(function (m) { inside(H, m.g, m.e); });
      else across(H, RH, grp.region, grp.members);
    });
    separateCounts();
    reveal();
  }
  /* A link to an article in the same region. Two articles in one row join with a straight line. Otherwise the line runs
     down the gap beside them and turns once into each port. */
  function inside(H, G, e) {
    var hs = G.x > H.x + 1 ? 'r' : 'l', gs = G.x > H.x + 1 ? 'l' : G.x < H.x - 1 ? 'r' : 'l';
    var a = port(H, hs), b = port(G, gs), pts;
    if (Math.abs(a.y - b.y) < 1) pts = [a, b];
    else {
      var x;
      if (hs === gs) x = Math.min(gutter(H, 'l'), a.x - radius(), b.x - radius());
      else {
        var lo = Math.min(a.x, b.x) + radius(), hi = Math.max(a.x, b.x) - radius();
        x = lo <= hi ? Math.max(lo, Math.min(hi, gutter(H, hs))) : (a.x + b.x) / 2;
      }
      pts = [a, { x: x, y: a.y }, { x: x, y: b.y }, b];
    }
    line(ortho(pts, radius()), 1, { faint: e.types, dashed: e.inferred, from: H.id, to: G.id, start: a, end: b });
    if (e.uses) arrow(b, gs, e.types, G.id); else arrow(a, hs, e.types, H.id);
  }
  /* Links to another region share one trunk, weighted and labelled with the number of articles it reaches.
     The trunk leaves the hovered article straight along its row when nothing is in the way, or along the gap above or below
     its row. It runs down the gap beside the other region, and a branch leaves it for each article: straight along that
     article's row when nothing is in the way, or along the gap above or below its row and down the gap beside it. */
  function across(H, RH, G, members) {
    var stacked = !(G.x >= RH.x + RH.w || G.x + G.w <= RH.x);
    var side = stacked ? (H.x + H.w / 2 < RH.x + RH.w / 2 ? 'l' : 'r') : G.x > RH.x ? 'r' : 'l';
    var enter = stacked ? side : side === 'r' ? 'l' : 'r';
    var X = enter === 'l' ? G.x - REGION_GUTTER : G.x + G.w + REGION_GUTTER;
    var outX = side === 'l' ? RH.x - REGION_GUTTER : RH.x + RH.w + REGION_GUTTER;
    var a = port(H, side), r = radius();
    var meanY = members.reduce(function (s, m) { return s + m.g.cy; }, 0) / members.length;
    var clearOut = rowClear(H, side, RH), straightOut = clearOut && Math.abs(outX - X) < 1;
    var trunk = [a], y0 = a.y;
    if (!straightOut) {
      var turnAt = clearOut ? outX : turnX(a, side, gutter(H, side));
      y0 = lane(channelToward(H, meanY), turnAt, X);
      /* A lane closer than two corners to a port's own height would only make a small S-bend, so run at the port's height instead. */
      var straightAt = (clearOut ? [a.y] : []).concat(members.filter(function (m) { return rowClear(m.g, enter, G); }).map(function (m) { return port(m.g, enter).y; }));
      var near = straightAt.filter(function (y) { return Math.abs(y - y0) < 2 * r && lane(y, turnAt, X) === y; });
      near.sort(function (p, q) { return Math.abs(p - y0) - Math.abs(q - y0); });
      if (near.length) y0 = near[0];
      if (clearOut && y0 === a.y) trunk = [a];
      else trunk.push({ x: turnAt, y: a.y }, { x: turnAt, y: y0 });
    }
    var dir = X > trunk[trunk.length - 1].x ? 1 : -1;
    var J = { x: X - dir * r, y: y0 };
    trunk.push(J);
    var n = members.length, allTypes = members.every(function (m) { return m.e.types; }), allInferred = members.every(function (m) { return m.e.inferred; });
    /* The articles in one region share its package's mark color, so the trunk ends in it. */
    var there = members[0].g.id;
    line(ortho(trunk, r), Math.min(4.5, 1 + 0.5 * (n - 1)), { faint: allTypes, dashed: allInferred, from: H.id, to: there, start: a, end: J });
    count(String(n), J.x - dir * 12 * zf(), y0, dir);
    members.forEach(function (m) {
      var b = port(m.g, enter), pts = [J, { x: X, y: y0 }];
      if (rowClear(m.g, enter, G)) pts.push({ x: X, y: b.y }, b);
      else {
        var gm = turnX(b, enter, gutter(m.g, enter)), yc = lane(channelToward(m.g, y0), X, gm);
        pts.push({ x: X, y: yc }, { x: gm, y: yc }, { x: gm, y: b.y }, b);
      }
      line(ortho(pts, r), 1, { faint: m.e.types, dashed: m.e.inferred, delay: 160, from: there, to: m.g.id, start: J, end: b });
      if (m.e.uses) arrow(b, enter, m.e.types, m.g.id);
    });
    if (members.some(function (m) { return !m.e.uses; })) arrow(a, side, false, H.id);
  }

  return { show: show, hide: hide };
}
