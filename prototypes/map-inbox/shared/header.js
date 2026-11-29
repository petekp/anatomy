/* The columns view's top header, on the stage's three columns. The first row says where you are: the way back to
   the overview, the trail, Options and Search. The second row holds tabs for the views of the article in focus. */
import { h } from './dom.js';
import { model } from './nodes.js';
import { AGENT_PROMPT } from './agent-prompt.js';
import { state, go, toMap, setTool, LEVELS, grainLevel, setGrain, setInferred, openSearch } from './core.js';

var VIEWS = [
  { key: 'nb', label: 'Neighbors', about: 'What it depends on and what depends on it.' },
  { key: 'up', label: 'What depends on this', about: 'Everything that depends on it, nearest first.' }
];
var ICON_SEARCH = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10.5 10.5 14 14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
var ICON_BACK = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3.5 5.5 8l4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
var ICON_DOWN = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 6.5 8 10l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
var ICON_GITHUB = '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z"/></svg>';
var ICON_OUT = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 4.5h6v6M11.5 4.5 4.5 11.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
var ICON_COPY = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10.5 3.5V3A1.5 1.5 0 0 0 9 1.5H4A1.5 1.5 0 0 0 2.5 3v5A1.5 1.5 0 0 0 4 9.5h.5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';
var ICON_CHECK = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5 6.5 11.5 12.5 4.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
var INFERRED_ABOUT = 'Links the extractor inferred from a rule, such as a shared file path, rather than read from a statement that names the other file.';

function icon(svgText) { var s = h('span.ic'); s.innerHTML = svgText; return s; }

/* The repository's web page, named by its host. */
var HOSTS = { 'github.com': 'GitHub', 'gitlab.com': 'GitLab', 'codeberg.org': 'Codeberg' };
function codeHost() { var host = new URL(model.repo.url).hostname.replace(/^www\./, ''); return HOSTS[host] || host; }
/* The repository's name, what it is and the agent prompt button, then a link to its code. They show when the config gives
   a tagline, a note or a url: on the canvas's bar, and on a first row of the columns view's header. */
export function hasIdentity() { return !!(model.repo.tagline || model.repo.note || model.repo.url); }
export function identity() {
  var description = [model.repo.tagline, model.repo.note].filter(Boolean).join(' ');
  return h('div.ident', { 'data-k': 'ident' }, h('span.name', model.repo.title),
    description ? h('span.tagline', { title: description }, description) : null,
    hasIdentity() ? copyPromptButton() : null);
}
export function siteLinks() {
  var host = model.repo.url ? codeHost() : null;
  return h('div.site', { 'data-k': 'site' },
    host ? h('a.code', { href: model.repo.url, rel: 'noopener', 'aria-label': 'Code on ' + host, title: 'Code on ' + host }, icon(host === 'GitHub' ? ICON_GITHUB : ICON_OUT)) : null);
}
/* Copies the agent prompt, and says "Copied" in its place for a moment. Both labels share one grid cell, so the button
   keeps the width of the longer one and nothing beside it moves. */
var COPIED_FOR = 1600;
function copyPromptButton() {
  var b = h('button.btn.copy', { type: 'button', title: 'Copy a prompt to paste into your coding agent. It sets anatomy up on the repository you run it in.' },
    h('span.labels', h('span.idle', icon(ICON_COPY), 'Copy agent prompt'), h('span.done', { 'aria-hidden': 'true' }, icon(ICON_CHECK), 'Copied')),
    h('span.vh', { 'aria-live': 'polite' }));
  var timer = null;
  b.addEventListener('click', function () {
    copyText(AGENT_PROMPT).then(function () {
      b.classList.add('copied'); b.querySelector('[aria-live]').textContent = 'Copied';
      clearTimeout(timer);
      timer = setTimeout(function () { b.classList.remove('copied'); b.querySelector('[aria-live]').textContent = ''; }, COPIED_FOR);
    });
  });
  return b;
}
/* The Clipboard API needs a secure page. On any other page, copy through a selected text area. */
function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
  var area = h('textarea', { readonly: '', style: 'position: fixed; opacity: 0; pointer-events: none' });
  area.value = text; document.body.append(area); area.select();
  var copied = document.execCommand('copy'); area.remove();
  return copied ? Promise.resolve() : Promise.reject(new Error('The browser refused to copy.'));
}

function hasTools() { return !!state.focus && model.node(state.focus).kind !== 'feature'; }
function toolKey() { return state.tool ? state.tool.kind : 'nb'; }
function chooseView(key) { setTool(key === 'nb' ? null : { kind: key }); }

function back() {
  return h('button.btn.back', { type: 'button', 'data-k': 'back', title: 'Back to the overview', onclick: function () { toMap(state.focus || null); } }, icon(ICON_BACK), 'Overview');
}
function searchField() {
  return h('button.field', { type: 'button', 'data-k': 'search', 'aria-label': 'Search', onclick: function (e) { openSearch(e.currentTarget); } }, icon(ICON_SEARCH), h('span.ph', 'Search'), h('kbd', '/'));
}
/* Where you are: each article above this one is a link, and this one is plain text. */
function crumbs(v) {
  var el = h('nav.crumbs', { 'aria-label': 'Where you are' });
  var chain = [{ id: null, name: model.repo.title }].concat(v.trail || []);
  if (!v.isRoot) chain.push({ id: v.id, name: v.name, here: true });
  chain.forEach(function (c, i) {
    if (i) el.append(h('span.sep', { 'aria-hidden': 'true' }, '/'));
    var here = c.here || (v.isRoot && i === 0);
    var shrinks = here || (c.id && model.node(c.id).kind === 'module');
    el.append(here ? h('span.here' + (shrinks ? '.shrink' : ''), { 'aria-current': 'page', title: c.name }, c.name)
      : h('a.crumb' + (shrinks ? '.shrink' : ''), { href: '#focus/' + (c.id ? encodeURIComponent(c.id) : ''), title: c.name, onclick: function (e) { e.preventDefault(); go(c.id); } }, c.name));
  });
  return el;
}
/* Tabs for the views of this article. The chosen tab's underline slides to a new tab. */
function tabs() {
  return h('nav.tabs', { 'aria-label': 'Show' }, VIEWS.map(function (o) {
    var on = toolKey() === o.key;
    return h('button.tab' + (on ? '.on' : ''), { type: 'button', 'data-k': 'tab-' + o.key, 'aria-pressed': String(on), title: o.about, onclick: function () { if (!on) chooseView(o.key); } },
      h('span.tx', o.label), on ? h('span.ind', { 'data-glide': 'tab', style: 'view-transition-name: tab-view' }) : null);
  }));
}
/* Grouping, as a segmented control: a sunk track with the chosen level raised. */
function grainControl() {
  var chosen = grainLevel();
  return h('div.segfield', h('span.lab', { id: 'lab-grain' }, 'Group by'),
    h('div.seg', { role: 'group', 'aria-labelledby': 'lab-grain' }, [1, 2, 3].map(function (L) {
      var on = L === chosen;
      return h('button' + (on ? '.on' : ''), { type: 'button', 'data-k': 'grain-' + L, 'aria-pressed': String(on), onclick: function () { if (!on) setGrain(L); } },
        on ? h('span.ind', { 'data-glide': 'grain' }) : null, h('span.tx', LEVELS[L][0].toUpperCase() + LEVELS[L].slice(1)));
    })));
}
/* A switch. The thumb slides first, then the page redraws with the links shown or hidden. */
function inferredSwitch() {
  var input = h('input', { type: 'checkbox', role: 'switch', 'data-k': 'inferred' });
  input.checked = state.inferred;
  input.addEventListener('change', function () { var on = input.checked, still = window.matchMedia('(prefers-reduced-motion: reduce)').matches; setTimeout(function () { setInferred(on); }, still ? 0 : 180); });
  return h('div.described', h('label.switch', input, h('span', 'Inferred links')), h('p.about', INFERRED_ABOUT));
}
/* Options: a popover anchored under its button. A setting inside it updates the page in place, so it stays open. */
function options() {
  var changed = [hasTools() && state.grain ? 'grouping' : null, state.inferred ? null : 'inferred links hidden'].filter(Boolean);
  var button = h('button.btn.opts' + (changed.length ? '.changed' : ''), { type: 'button', 'data-k': 'options', 'aria-haspopup': 'dialog', popovertarget: 'pop-options' }, 'Options', icon(ICON_DOWN));
  button.append(h('span.dot' + (changed.length ? '.on' : ''), { 'aria-hidden': 'true' }));
  if (changed.length) { button.title = 'Changed: ' + changed.join(', '); button.append(h('span.vh', ' (changed: ' + changed.join(', ') + ')')); }
  var pop = h('div.pop', { id: 'pop-options', popover: 'auto', role: 'dialog', 'aria-label': 'Options' }, hasTools() ? grainControl() : null, inferredSwitch());
  pop.addEventListener('toggle', function (e) {
    var a = document.activeElement, focusLost = !a || a === document.body || pop.contains(a);
    if (e.newState === 'closed' && focusLost && button.isConnected) button.focus({ preventScroll: true });
  });
  button.style.setProperty('anchor-name', '--pop-options');
  pop.style.setProperty('position-anchor', '--pop-options');
  return [button, pop];
}

export function header(v) {
  var el = h('header.pagehead');
  if (hasIdentity()) { el.classList.add('has-ident'); el.append(h('div.r0', identity(), siteLinks())); }
  el.append(h('div.c1', back()), h('div.c2', crumbs(v)), h('div.c3', options(), searchField()));
  if (hasTools()) el.append(h('div.c2.r2', tabs()));
  return el;
}
