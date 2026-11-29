/* Updates the columns view in place from a freshly built copy of it. An element that stays keeps its DOM node, and does
   not fade or redraw. An element that moves slides from its old box to its new one. An element that arrives fades in, and
   one that leaves fades out where it was. An element marked data-glide slides from where its namesake was, without fading. */
import { dispatch } from './dom.js';

var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
var running = [], ghosts = [];

function still() { return reducedMotion.matches; }
function cssTime(name) { return parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || 0; }
function ease() { return getComputedStyle(document.documentElement).getPropertyValue('--ease').trim() || 'ease'; }
function track(a) { running.push(a); return a; }
function moveTiming() { return { duration: cssTime('--t-move'), easing: ease() }; }
/* Arrivals start fading in as leavers finish fading out, so a list that is replaced is never empty and barely overprints. */
function fadeIn(el) { if (!still()) track(el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, delay: 60, easing: 'linear', fill: 'backwards' })); }
function fadeOut(el) {
  if (still()) { el.remove(); return; }
  ghosts.push(el);
  track(el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 100, easing: 'linear', fill: 'forwards' })).onfinish = function () { el.remove(); };
}
/* Ends the last update's motion at once, so a new update or a view transition starts from settled boxes. */
function settle() {
  running.forEach(function (a) { try { a.finish(); } catch (e) { /* an animation whose node left the page */ } });
  ghosts.forEach(function (g) { g.remove(); });
  running = []; ghosts = [];
}

/* The live SVG of links is redrawn by its owner, not by this update. */
function unmanaged(n) { return n.nodeType === 1 && n.matches('svg.links'); }
function keyOf(n, counts) {
  var base = n.nodeType === 3 ? '#text' : n.nodeType !== 1 ? '#' + n.nodeType
    : n.getAttribute('data-key') || n.getAttribute('data-k') || n.tagName + '.' + (n.classList[0] || '');
  var i = counts[base] || 0; counts[base] = i + 1;
  return base + '#' + i;
}
function sameKind(a, b) { return a.nodeType === b.nodeType && (a.nodeType !== 1 || a.tagName === b.tagName); }
/* Whether a disclosure is open belongs to the reader, so an update leaves it as it is. */
function readerOwned(el, attr) { return attr === 'open' && el.tagName === 'DETAILS'; }
function syncAttributes(live, next) {
  for (var i = live.attributes.length - 1; i >= 0; i--) {
    var a = live.attributes[i].name;
    if (!next.hasAttribute(a) && !readerOwned(live, a)) live.removeAttribute(a);
  }
  for (var j = 0; j < next.attributes.length; j++) {
    var b = next.attributes[j];
    if (!readerOwned(live, b.name) && live.getAttribute(b.name) !== b.value) live.setAttribute(b.name, b.value);
  }
  if (live.tagName === 'INPUT') { live.checked = next.checked; live.value = next.value; }
  if (next._on) Object.keys(next._on).forEach(function (type) { live.addEventListener(type, dispatch); });
  live._on = next._on;
}
function morphElement(live, next, ctx) {
  ctx.kept.set(next, live);
  syncAttributes(live, next);
  morphChildren(live, next, ctx);
}
function morphChildren(live, next, ctx) {
  var old = new Map(), counts = {};
  Array.prototype.forEach.call(live.childNodes, function (n) { if (!unmanaged(n)) old.set(keyOf(n, counts), n); });
  counts = {};
  var want = Array.prototype.slice.call(next.childNodes).map(function (n) {
    var k = keyOf(n, counts), o = old.get(k);
    if (o && sameKind(o, n)) {
      old.delete(k);
      if (n.nodeType === 1) morphElement(o, n, ctx);
      else if (o.data !== n.data) { o.data = n.data; ctx.textChanged.add(live); }
      return o;
    }
    if (n.nodeType === 1) ctx.entered.push(n); else if (n.data.trim()) ctx.textChanged.add(live);
    return n;
  });
  old.forEach(function (o) {
    if (o.nodeType === 1) ctx.exited.push({ node: o, parent: live });
    else if (o.data.trim()) ctx.textChanged.add(live);
    o.remove();
  });
  var cur = live.firstChild;
  want.forEach(function (n) {
    if (n === cur) { cur = cur.nextSibling; return; }
    if (live.moveBefore && n.parentNode === live) live.moveBefore(n, cur); else live.insertBefore(n, cur);
  });
}

/* Boxes are in page coordinates, so a scroll the browser makes when the page gets shorter is not taken for movement. */
function box(el) { var r = el.getBoundingClientRect(); return { left: r.left + scrollX, top: r.top + scrollY, width: r.width, height: r.height }; }
/* How far an element slides on one axis. One that grew or shrank with one edge in place stays where it is, so it does not
   carry its children or anything anchored to it past their places. */
function shift(start, size, start2, size2) {
  var near = start - start2, far = start + size - (start2 + size2);
  return Math.abs(near) < 0.5 || Math.abs(far) < 0.5 ? 0 : near;
}
function shown(r) { return r.width > 0 || r.height > 0; }
function onScreen(r) { return shown(r) && r.top < scrollY + innerHeight && r.top + r.height > scrollY; }
function elements(root) {
  return Array.prototype.filter.call(root.querySelectorAll('*'), function (el) { return !el.closest('svg.links'); });
}

/* live: the element on the page. next: a new element of the same kind whose children are the view as it should now be.
   afterChange(kept) runs once the children match, before anything is measured; kept maps each new node to the live node
   that took its place. */
function update(live, next, afterChange) {
  settle();
  var before = new Map();
  elements(live).forEach(function (el) { before.set(el, box(el)); });
  var ctx = { kept: new Map(), entered: [], exited: [], textChanged: new Set() };
  morphChildren(live, next, ctx);
  if (afterChange) afterChange(ctx.kept);
  if (still()) return;

  var moved = new Map();
  elements(live).forEach(function (el) {
    var b = before.get(el); if (!b) return;
    var a = box(el); moved.set(el, { b: b, a: a, dx: shift(b.left, b.width, a.left, a.width), dy: shift(b.top, b.height, a.top, a.height) });
  });
  function parentShift(el) {
    for (var p = el.parentElement; p && p !== live; p = p.parentElement) { var m = moved.get(p); if (m) return m; }
    return { dx: 0, dy: 0 };
  }

  var gliding = new Map();
  ctx.exited.forEach(function (x) { var g = x.node.getAttribute('data-glide'); if (g) gliding.set(g, before.get(x.node)); });
  var timing = moveTiming();
  moved.forEach(function (m, el) {
    var s = parentShift(el), dx = m.dx - s.dx, dy = m.dy - s.dy;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
    if (!onScreen(m.b) && !onScreen(m.a)) return;
    track(el.animate([{ translate: dx + 'px ' + dy + 'px' }, { translate: '0 0' }], timing));
  });
  ctx.entered.forEach(function (el) {
    var g = el.getAttribute('data-glide'), from = g && gliding.get(g);
    if (from) {
      var a = box(el), s = parentShift(el);
      if (!a.width || !a.height) return;
      track(el.animate([
        { transformOrigin: '0 0', translate: (from.left - a.left - s.dx) + 'px ' + (from.top - a.top - s.dy) + 'px', scale: (from.width / a.width) + ' ' + (from.height / a.height) },
        { transformOrigin: '0 0', translate: '0 0', scale: '1 1' }], timing));
      return;
    }
    fadeIn(el);
  });
  /* A leaving element goes back into its old parent, out of the flow, and is placed where it was on screen. It is placed
     after the slides start, because a sliding parent is the box it is positioned in. */
  var leaving = ctx.exited.filter(function (x) { var b = before.get(x.node); return !x.node.hasAttribute('data-glide') && b && onScreen(b); });
  leaving.forEach(function (x) {
    var b = before.get(x.node), g = x.node;
    g.setAttribute('data-ghost', ''); g.setAttribute('aria-hidden', 'true'); g.inert = true;
    [g].concat(Array.prototype.slice.call(g.querySelectorAll('[style*="view-transition-name"]'))).forEach(function (e) { e.style.viewTransitionName = 'none'; });
    g.style.cssText += ';position:absolute;left:0;top:0;margin:0;pointer-events:none;box-sizing:border-box;width:' + b.width + 'px;height:' + b.height + 'px';
    x.parent.append(g);
  });
  leaving.map(function (x) { return box(x.node); }).forEach(function (at, i) {
    var g = leaving[i].node, b = before.get(g);
    g.style.left = (b.left - at.left) + 'px';
    g.style.top = (b.top - at.top) + 'px';
    fadeOut(g);
  });
  ctx.textChanged.forEach(function (el) { if (el.isConnected && !el.firstElementChild) fadeIn(el); });
}

export { update, settle, track, fadeIn, fadeOut, still, moveTiming };
