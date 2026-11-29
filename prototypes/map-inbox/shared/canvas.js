/* The canvas engine: articles at world positions, a camera, panning, zooming and hover wires.
   A page builds the layout by calling place(), region() and label(), and may rebuild it later.
   Camera moves run through the Web Animations API, so they can be paused and inspected frame by frame. */
import { h, svg } from './dom.js';
import { model, REPO, name, kindOf, isPath, kicker, keyNames } from './nodes.js';
import { state, go, openSearch } from './core.js';
import { identity, siteLinks, hasIdentity } from './header.js';
import { mark } from './marks.js';
import { Links } from './links.js';

var MIN = 0.16, MAX = 1.5;

export function Canvas(opts) {
  var root = document.getElementById('canvas-mode');
  var viewport = h('div.viewport', { role: 'application', 'aria-label': 'Overview canvas. Drag or scroll to move. Pinch or press plus and minus to zoom, and 0 to fit the map to the window.' });
  var world = h('div.world');
  var wires = svg('svg', { class: 'wires', width: 1, height: 1 });
  var under = svg('svg', { class: 'trailwires', width: 1, height: 1 });
  world.append(under, wires);
  viewport.append(world);
  var cam = { x: 0, y: 0, s: 1 }, saved = null, built = false, anim = null;
  var cards = new Map(), pos = new Map(), bounds = null;
  var owner = null, links = null;

  var bar = h('header.bar', identity(), h('span.grow'), hasIdentity() ? siteLinks() : null,
    h('button.link', { type: 'button', onclick: function (e) { openSearch(e.currentTarget); } }, 'Search ', h('kbd', '/')));
  root.append(bar);
  root.append(viewport);

  /* ---------- articles ---------- */
  function card(id, cls) {
    if (cards.has(id)) return cards.get(id);
    var nodeId = id === REPO ? null : id;
    var k = kindOf(nodeId);
    var markEl = mark(nodeId, 15);
    markEl.style.setProperty('--mw', markEl.dataset.w || 1);
    var keys = keyNames(nodeId);
    var shown = opts.display && nodeId ? opts.display(nodeId) : null;
    var title = shown ? h('h3.title.one-line' + (isPath(nodeId) ? '.mono' : ''), { title: name(nodeId) }, shown.label) : h('h3.title' + (isPath(nodeId) ? '.mono' : ''), labelText(nodeId));
    var el = h('a.card' + (cls ? '.' + cls : ''), { href: '#focus/' + (nodeId ? encodeURIComponent(nodeId) : ''), 'data-id': id, draggable: 'false' },
      h('div.head', markEl, title),
      h('div.body',
        h('p.kick', kicker(nodeId)),
        h('p.sum', k === 'repo' ? model.repo.summary : model.node(nodeId).summary),
        keys.length ? h('p.keys', keyLine(keys)) : null));
    el.addEventListener('click', function (e) { if (moved) { e.preventDefault(); return; } e.preventDefault(); go(nodeId); });
    el.addEventListener('pointerenter', function () { hovered = id; light(id); openCut(el); });
    el.addEventListener('pointerleave', function () { hovered = null; light(null); closeCut(); });
    el.addEventListener('focus', function () { hovered = id; light(id); ensureVisible(id); openCut(el); });
    el.addEventListener('blur', function () { hovered = null; light(null); closeCut(); });
    cards.set(id, el); world.append(el);
    return el;
  }
  /* At reading zoom, pointing at or focusing an article whose kicker, summary or key names are cut opens it over its
     neighbors to show them whole. */
  function openCut(el) {
    if (cam.s < READING_ZOOM - 0.001) return;
    var cut = !!el.querySelector('.keys .rest') || Array.prototype.some.call(el.querySelectorAll('.kick, .sum, .keys'), function (t) {
      return t.scrollWidth > t.clientWidth + 1 || t.scrollHeight > t.clientHeight + 1;
    });
    el.classList.toggle('open', cut);
    if (!cut) return;
    var r = { l: el.offsetLeft, t: el.offsetTop, r: el.offsetLeft + el.offsetWidth, b: el.offsetTop + el.offsetHeight };
    cards.forEach(function (c) {
      var overlaps = c !== el && c.offsetLeft < r.r && c.offsetLeft + c.offsetWidth > r.l && c.offsetTop < r.b && c.offsetTop + c.offsetHeight > r.t;
      if (overlaps) c.classList.add('covered');
    });
  }
  function closeCut() { world.querySelectorAll('.card.open, .card.covered').forEach(function (c) { c.classList.remove('open', 'covered'); }); }
  /* Six key names, each after the first with its separator, so a wrapped line in an open article never ends on one. */
  function keyLine(keys) {
    var out = [keys[0]];
    keys.slice(1, 6).forEach(function (k) { out.push(' ', h('span.k', '· ' + k)); });
    if (keys.length > 6) out.push(h('span.rest', ' ', h('span.k', '· ' + (keys.length - 6) + ' more')));
    return out;
  }
  /* A path breaks only after a slash or before "(other files)", so no part of a name is left alone on a line. */
  function labelText(nodeId) {
    var label = name(nodeId);
    if (!isPath(nodeId)) return label;
    var out = [];
    label.split(/(?<=\/)|(?= \()/).forEach(function (part, i) {
      if (i) out.push(part.charAt(0) === ' ' ? ' ' : document.createElement('wbr'));
      out.push(h('span.part', part.replace(/^ /, '')));
    });
    return out;
  }
  function place(id, x, y, cls) { var el = card(id, cls); pos.set(id, { x: x, y: y }); el.style.left = x + 'px'; el.style.top = y + 'px'; return el; }
  function size(id) { var el = cards.get(id); return { w: el.offsetWidth - 32, h: el.offsetHeight - 16 }; }
  function remove(id) { var el = cards.get(id); if (el) el.remove(); cards.delete(id); pos.delete(id); }
  function region(r) {
    var el = h('div.region', { style: 'left:' + r.x + 'px;top:' + r.y + 'px;width:' + r.w + 'px;height:' + r.h + 'px;background:' + r.fill });
    world.insertBefore(el, world.firstChild); return el;
  }
  function label(text, x, y, cls) { var el = h('div.label' + (cls ? '.' + cls : ''), { style: 'left:' + x + 'px;top:' + y + 'px' }, h('span', text)); world.append(el); return el; }
  /* A shaded band behind a group of articles, above the region fill and below the articles. */
  function band(r) {
    var el = h('div.band', { style: 'left:' + r.x + 'px;top:' + r.y + 'px;width:' + r.w + 'px;height:' + r.h + 'px' });
    world.insertBefore(el, under); return el;
  }
  function measure() {
    var b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    pos.forEach(function (p, id) { var s = size(id); b.x0 = Math.min(b.x0, p.x); b.y0 = Math.min(b.y0, p.y); b.x1 = Math.max(b.x1, p.x + s.w); b.y1 = Math.max(b.y1, p.y + s.h); });
    world.querySelectorAll('.region').forEach(function (r) { b.x0 = Math.min(b.x0, r.offsetLeft); b.y0 = Math.min(b.y0, r.offsetTop); b.x1 = Math.max(b.x1, r.offsetLeft + r.offsetWidth); b.y1 = Math.max(b.y1, r.offsetTop + r.offsetHeight); });
    bounds = b; links = null; owner = null;
  }

  /* ---------- the camera ---------- */
  function css(c) { return 'translate(' + c.x + 'px,' + c.y + 'px) scale(' + c.s + ')'; }
  /* The camera moves in whole device pixels, so an edge on the 8-px grid stays on a pixel. */
  function snap(c) {
    var px = 1 / (window.devicePixelRatio || 1);
    return { x: Math.round(c.x / px) * px, y: Math.round(c.y / px) * px, s: c.s };
  }
  function apply(c) {
    cam = snap(c);
    world.style.transform = css(cam); world.style.setProperty('--s', cam.s);
    if (cam.s < READING_ZOOM - 0.001) closeCut();
    redrawSoon();
  }
  function settle() {
    if (!anim) return;
    var m = new DOMMatrix(getComputedStyle(world).transform);
    anim.cancel(); anim = null;
    apply({ x: m.e, y: m.f, s: m.a });
  }
  function fly(to, ms) {
    settle();
    to = snap(clampCam(to));
    if (!ms || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { apply(to); return; }
    var from = { x: cam.x, y: cam.y, s: cam.s };
    apply(to);
    anim = world.animate([{ transform: css(from), '--s': from.s }, { transform: css(to), '--s': to.s }], { duration: ms, easing: 'cubic-bezier(0.2, 0, 0, 1)' });
    anim.onfinish = function () { anim = null; };
  }
  function vsize() { return { w: viewport.clientWidth, h: viewport.clientHeight }; }
  function fitCam() {
    var v = vsize(), pad = 56;
    var bw = bounds.x1 - bounds.x0, bh = bounds.y1 - bounds.y0;
    var s = Math.max(MIN, Math.min(1, Math.min((v.w - pad * 2) / bw, (v.h - pad * 2) / bh)));
    /* Fit rounds the zoom down so that 8 canvas pixels make a whole number of device pixels. */
    var step = 1 / (8 * (window.devicePixelRatio || 1));
    if (s < 1) s = Math.max(MIN, Math.floor(s / step) * step);
    return { s: s, x: (v.w - bw * s) / 2 - bounds.x0 * s, y: Math.max(pad * 0.6, (v.h - bh * s) / 2) - bounds.y0 * s };
  }
  function clampCam(c) {
    var v = vsize(), s = Math.max(MIN, Math.min(MAX, c.s)), m = 120;
    var x = Math.min(v.w - m - bounds.x0 * s, Math.max(m - bounds.x1 * s, c.x));
    var y = Math.min(v.h - m - bounds.y0 * s, Math.max(m - bounds.y1 * s, c.y));
    return { x: x, y: y, s: s };
  }
  function zoomAt(f, px, py, ms) {
    var s = Math.max(MIN, Math.min(MAX, cam.s * f)); f = s / cam.s;
    fly({ s: s, x: px - (px - cam.x) * f, y: py - (py - cam.y) * f }, ms);
  }
  function zoomBy(f) { var v = vsize(); zoomAt(f, v.w / 2, v.h / 2, 280); }
  function centerOn(id, s) {
    var p = pos.get(id), z = size(id), v = vsize();
    return clampCam({ s: s, x: v.w / 2 - (p.x + z.w / 2) * s, y: v.h * 0.45 - (p.y + z.h / 2) * s });
  }
  function visible(id, c) {
    var p = pos.get(id), z = size(id), v = vsize();
    var x = c.x + p.x * c.s, y = c.y + p.y * c.s;
    return x > 16 && y > 8 && x + z.w * c.s < v.w - 16 && y + z.h * c.s < v.h - 8;
  }
  function ensureVisible(id) { if (!visible(id, cam)) fly(centerOn(id, Math.max(cam.s, 0.7)), 360); }

  /* ---------- input ---------- */
  var drag = null, moved = false;
  viewport.addEventListener('pointerdown', function (e) {
    if (e.button !== 0) return;
    var c = e.target.closest('.card');
    drag = { x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y, card: c && opts.draggable ? c : null, id: c && c.dataset.id, start: c && pos.get(c.dataset.id) };
    moved = false;
  });
  window.addEventListener('pointermove', function (e) {
    if (!drag) return;
    var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!moved && Math.hypot(dx, dy) < 4) return;
    if (!moved) { moved = true; settle(); viewport.classList.add('panning'); light(null); drag.cx = cam.x; drag.cy = cam.y; }
    if (drag.card) { place(drag.id, drag.start.x + dx / cam.s, drag.start.y + dy / cam.s); links = null; if (opts.onMove) opts.onMove(); }
    else apply({ x: drag.cx + dx, y: drag.cy + dy, s: cam.s });
  });
  window.addEventListener('pointerup', function () {
    if (!drag) return;
    var wasCard = drag.card, id = drag.id;
    drag = null; viewport.classList.remove('panning');
    if (moved && wasCard && opts.onDrop) { measure(); opts.onDrop(id, pos.get(id)); }
    setTimeout(function () { moved = false; }, 0);
  });
  var pinchIn = 0, pinchTimer;
  viewport.addEventListener('wheel', function (e) {
    e.preventDefault();
    if (state.mode !== 'canvas') return;
    settle();
    var r = viewport.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
    if (e.ctrlKey) {
      var f = Math.exp(-e.deltaY * 0.012);
      if (cam.s >= MAX - 0.001 && f > 1) {
        pinchIn += -e.deltaY; clearTimeout(pinchTimer); pinchTimer = setTimeout(function () { pinchIn = 0; }, 260);
        var c = e.target.closest && e.target.closest('.card');
        if (pinchIn > 60 && c) { pinchIn = 0; c.click(); }
        return;
      }
      zoomAt(f, px, py, 0);
    } else apply(clampCam({ x: cam.x - e.deltaX, y: cam.y - e.deltaY, s: cam.s }));
  }, { passive: false });
  document.addEventListener('keydown', function (e) {
    if (state.mode !== 'canvas' || /INPUT|TEXTAREA/.test(document.activeElement && document.activeElement.tagName)) return;
    var step = 120;
    if (e.key === '+' || e.key === '=') zoomBy(1.3);
    else if (e.key === '-' || e.key === '_') zoomBy(1 / 1.3);
    else if (e.key === '0') fly(fitCam(), 520);
    else if (e.key === 'ArrowLeft') fly({ x: cam.x + step, y: cam.y, s: cam.s }, 200);
    else if (e.key === 'ArrowRight') fly({ x: cam.x - step, y: cam.y, s: cam.s }, 200);
    else if (e.key === 'ArrowUp') fly({ x: cam.x, y: cam.y + step, s: cam.s }, 200);
    else if (e.key === 'ArrowDown') fly({ x: cam.x, y: cam.y - step, s: cam.s }, 200);
    else return;
    e.preventDefault();
  });

  /* ---------- hover links: what this article uses and what uses it ---------- */
  function ownerOf(leaf) {
    if (!owner) owner = new Map();
    if (owner.has(leaf)) return owner.get(leaf);
    var a = model.ancestors(leaf), found = null;
    for (var i = 0; i < a.length; i++) if (cards.has(a[i])) { found = a[i]; break; }
    owner.set(leaf, found); return found;
  }
  /* For each article, the articles it uses (out) and that use it (inc), each with the number of links behind it
     whether every one of them imports only types, and whether every one was inferred. */
  function linksFor(id) {
    if (!links) {
      links = new Map();
      var side = function (x) { if (!links.has(x)) links.set(x, { out: new Map(), inc: new Map() }); return links.get(x); };
      var bump = function (m, k, types, inferred) { var v = m.get(k) || { n: 0, types: true, inferred: true }; v.n++; v.types = v.types && types; v.inferred = v.inferred && inferred; m.set(k, v); };
      var add = function (a, b, types, inferred) { if (!a || !b || a === b) return; bump(side(a).out, b, types, inferred); bump(side(b).inc, a, types, inferred); };
      model.edges.forEach(function (e) { add(ownerOf(e.from), ownerOf(e.to), !!e.typeOnly, !!e.inferred); });
      model.caps.forEach(function (c) { if (!cards.has(c.id)) return; c.steps.forEach(function (s) { add(c.id, ownerOf(s.from), false, false); add(c.id, ownerOf(s.to), false, false); }); });
      if (cards.has(REPO)) model.tops.forEach(function (t) { if (cards.has(t)) add(REPO, t, false, false); });
    }
    return links.get(id) || { out: new Map(), inc: new Map() };
  }
  /* From 80%, where labels reach their reading size, pointing at or focusing an article draws no links and dims nothing. */
  var READING_ZOOM = 0.8;
  var lit = null, hovered = null, design = null; /* hovered: the article pointed at or focused */
  function light(id) {
    if (id && cam.s >= READING_ZOOM - 0.001) id = null;
    if (lit === id) return;
    lit = id;
    world.querySelectorAll('.card.lit, .card.hot').forEach(function (c) { c.classList.remove('lit', 'hot'); });
    if (design) design.hide();
    if (!id || drag) { world.classList.remove('dim'); return; }
    var l = linksFor(id);
    if (!l.out.size && !l.inc.size) return;
    world.classList.add('dim');
    cards.get(id).classList.add('hot');
    l.out.forEach(function (_, b) { cards.get(b).classList.add('lit'); });
    l.inc.forEach(function (_, a) { cards.get(a).classList.add('lit'); });
    design.show(id, l);
  }
  var reshow = null;
  /* After the camera settles, the article pointed at or focused is lit again, or left plain from READING_ZOOM up. */
  function redrawSoon() {
    if (!hovered && !lit) return;
    clearTimeout(reshow);
    reshow = setTimeout(function () { var id = hovered; light(null); light(id); }, 160);
  }

  /* ---------- entering and leaving ---------- */
  function cardFor(nodeId) {
    if (nodeId === null || nodeId === REPO) return cards.has(REPO) ? REPO : null;
    var a = model.byId.has(nodeId) ? model.ancestors(nodeId) : [];
    for (var i = 0; i < a.length; i++) if (cards.has(a[i])) return a[i];
    return null;
  }
  function originOf(id) {
    var p = pos.get(id), z = size(id), r = viewport.getBoundingClientRect();
    return { x: cam.x + (p.x + z.w / 2) * cam.s, y: cam.y + (p.y + 16) * cam.s, top: r.top };
  }
  var api = {
    world: world, viewport: viewport, under: under, wires: wires, place: place, size: size, remove: remove, region: region, band: band, label: label, measure: measure, cards: cards, pos: pos,
    fit: function () { fly(fitCam(), 0); },
    relink: function () { links = null; world.classList.remove('dim'); var id = lit; lit = null; light(id); },
    /* Show the canvas. With a target, the camera keeps the reader's last view if the target's article is in it,
       and otherwise centres on it. With vtName, that article is the one the columns view's focus turns into. */
    enter: function (target, animate, transitionName) {
      if (!built) { opts.build(api); measure(); apply(saved || fitCam()); built = true; }
      else if (opts.refresh) { if (opts.refresh(api)) measure(); }
      var id = target === undefined || target === null ? cardFor(null) : cardFor(target);
      if (id) {
        var next = saved && visible(id, saved) ? saved : centerOn(id, Math.max(saved ? saved.s : 0, 0.62));
        if (animate) fly(next, 520); else apply(next);
      } else if (saved) apply(saved);
      if (id && transitionName) api.markTarget(target, transitionName);
      return id ? originOf(id) : null;
    },
    markTarget: function (nodeId) {
      var id = cardFor(nodeId); if (!id) return null;
      settle(); light(null);
      saved = { x: cam.x, y: cam.y, s: cam.s };
      cards.get(id).classList.add('target');
      return originOf(id);
    },
    clearTarget: function () { cards.forEach(function (el) { el.classList.remove('target'); }); },
    camera: function () { return cam; }
  };
  design = Links(api);
  window.addEventListener('resize', function () { if (built && state.mode === 'canvas') apply(clampCam(cam)); });
  return api;
}
