/* Builds the page's elements. h('tag.class', attrs, ...children) makes an HTML element and svg(tag, attrs) an SVG one. */
function h(tag) {
  var parts = tag.split('.'); var el = document.createElement(parts[0] || 'div');
  parts.slice(1).forEach(function (c) { if (c) el.classList.add(c); });
  var rest = Array.prototype.slice.call(arguments, 1);
  if (rest.length && rest[0] && typeof rest[0] === 'object' && !(rest[0] instanceof Node) && !Array.isArray(rest[0])) {
    var attrs = rest.shift();
    Object.keys(attrs).forEach(function (k) {
      var val = attrs[k];
      if (val == null || val === false) return;
      if (k.slice(0, 2) === 'on' && typeof val === 'function') { if (!el._on) el._on = {}; el._on[k.slice(2)] = val; el.addEventListener(k.slice(2), dispatch); }
      else if (k === 'class') String(val).split(' ').forEach(function (c) { if (c) el.classList.add(c); });
      else if (k === 'text') el.textContent = val;
      else el.setAttribute(k, val === true ? '' : val);
    });
  }
  (function add(list) {
    list.forEach(function (c) {
      if (c == null || c === false) return;
      if (Array.isArray(c)) add(c);
      else el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
    });
  })(rest);
  return el;
}
/* Handlers given to h() are looked up when the event fires, so an in-place update can hand a kept node the new ones. */
function dispatch(e) { var f = this._on && this._on[e.type]; if (f) return f.call(this, e); }
function svg(tag, attrs) {
  var el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  Object.keys(attrs || {}).forEach(function (k) { el.setAttribute(k, attrs[k]); });
  return el;
}

export { h, dispatch, svg };
