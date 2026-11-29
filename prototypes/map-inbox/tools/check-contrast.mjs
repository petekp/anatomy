// Checks that every text color on the Map meets 4.5:1 against each surface it sits on, and that marks and
// lines that carry meaning meet 3:1, in light and dark. Links between nodes are exempt: they take their marks' colors exactly.
// Run with: npm run check:contrast. Add -- --all to print every pair's margin even when some fail.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

/* ---------- colors ---------- */
function splitArgs(s) {
  const out = []; let depth = 0, cur = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}
function oklchToRgb(L, C, H) {
  const h = (H * Math.PI) / 180, a = C * Math.cos(h), b = C * Math.sin(h);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ ** 3, m = m_ ** 3, s = s_ ** 3;
  const lin = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  const outOfGamut = lin.some((v) => v < -0.02 || v > 1.02);
  return { rgb: lin.map((v) => Math.min(1, Math.max(0, v))), outOfGamut };
}
const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
/* Returns { rgb: [r, g, b] in sRGB 0..1, alpha }. */
function parse(str) {
  str = str.trim();
  let m;
  if ((m = str.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i))) {
    let h = m[1]; if (h.length === 3) h = h.replace(/./g, (x) => x + x);
    return { rgb: [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255), alpha: 1 };
  }
  if ((m = str.match(/^rgba?\(([^)]*)\)$/))) {
    const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    return { rgb: p.slice(0, 3).map((v) => v / 255), alpha: p.length > 3 ? p[3] : 1 };
  }
  if ((m = str.match(/^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/))) {
    const o = oklchToRgb(+m[1], +m[2], +m[3]);
    /* A tint near white can sit just past sRGB. The browser clips it, and so does this check, but only by a hair. */
    if (o.outOfGamut) throw new Error(str + ' is well outside sRGB, so the clipped color this check reads may differ from the screen');
    return { rgb: o.rgb.map(toGamma), alpha: 1 };
  }
  throw new Error('Cannot read the color ' + str);
}
function over(top, bottom) {
  const a = top.alpha;
  return { rgb: top.rgb.map((c, i) => c * a + bottom.rgb[i] * (1 - a)), alpha: 1 };
}
const lum = (c) => { const [r, g, b] = c.rgb.map(toLinear); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
function ratio(fg, bg) {
  const solid = fg.alpha < 1 ? over(fg, bg) : fg;
  const a = lum(solid), b = lum(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/* ---------- where the colors come from ---------- */
const SCHEMES = ['light', 'dark'];
const lightDark = (v) => {
  const m = v.match(/^light-dark\((.*)\)$/s);
  if (!m) return [v, v];
  const [l, d] = splitArgs(m[1]);
  return [l, d];
};
/* The custom properties in base.css. */
const base = read('shared/base.css');
const rootBody = base.match(/:root\s*\{([\s\S]*?)\n\}/)[1];
const VARS = {};
for (const m of rootBody.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)) {
  const [l, d] = lightDark(m[2].trim());
  if (/^(#|rgba?\(|oklch\()/.test(l)) VARS[m[1]] = [l, d];
}
/* The mark colors in marks.js: each package's hue, its region's tint and its band heading's shade. */
const marks = read('shared/marks.js');
const PALETTE = JSON.parse(marks.match(/var PALETTE = (\[[^\]]*\])/)[1].replace(/'/g, '"'));
const NEUTRAL = marks.match(/var NEUTRAL = '([^']+)'/)[1];
const INK = marks.match(/var INK = '([^']+)'/)[1];
const INK_DARK = marks.match(/INK_DARK = '([^']+)'/)[1];
const DARK_L = +marks.match(/var DARK_L = ([\d.]+)/)[1];
const withLC = (c, l, maxC) => c.replace(/oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)/, (_, _L, C, H) => 'oklch(' + l + ' ' + Math.min(+C, maxC) + ' ' + H + ')');
function body(name) { return marks.match(new RegExp('function ' + name + '\\(id\\) \\{([\\s\\S]*?)\\n\\}'))[1]; }
function formula(name) {
  const b = body(name);
  const ink = b.match(/if \(c === INK\) return lightDark\(([^;]*)\);/)[1];
  const inkPair = ink === 'INK, INK_DARK' ? [INK, INK_DARK] : splitArgs(ink).map((s) => s.replace(/'/g, ''));
  const m = b.match(/return lightDark\(withLC\(c, ([\d.]+), ([\d.]+)\), withLC\(c, ([\d.]+), ([\d.]+)\)\);/);
  return (c) => (c === INK ? inkPair : [withLC(c, +m[1], +m[2]), withLC(c, +m[3], +m[4])]);
}
const hue = (c) => (c === INK ? [INK, INK_DARK] : [c, withLC(c, DARK_L, Infinity)]);
if (!/return lightDark\(c, withLC\(c, DARK_L, Infinity\)\);/.test(body('hue'))) throw new Error('marks.js hue() changed: update this check');
const tint = formula('tint'), shade = formula('shade');
/* The region behind outside systems and data stores, in map.js. */
const OUTSIDE_FILL = lightDark(read('map.js').match(/var OUTSIDE_FILL = '([^']+)'/)[1]);

/* ---------- surfaces ---------- */
/* Each surface is a list of layers, bottom first. A name is a base.css property; tint(...) and band(...) are a package's region. */
/* Packages take the palette's hues in order of size, so the output names each by its hue. */
const HUE_NAMES = { 255: 'blue', 155: 'green', 35: 'red', 305: 'purple', 78: 'yellow', 205: 'cyan' };
const hueName = (c) => { const h = +c.match(/([\d.]+)\)$/)[1]; return HUE_NAMES[h] || 'hue ' + h; };
const PACKAGES = PALETTE.map((c) => ({ name: 'the ' + hueName(c) + ' package', c })).concat([{ name: 'neutral', c: NEUTRAL }]);
function surfaces(scheme) {
  const i = SCHEMES.indexOf(scheme);
  const v = (n) => parse(VARS[n][i]);
  const S = {
    bg: v('bg'), paper: v('paper'), wash: v('wash'), rule: v('rule'), 'button-press': v('button-press'),
    'seg-hover on wash': over(v('seg-hover'), v('wash')),
    'outside region': parse(OUTSIDE_FILL[i]), 'hover on outside region': over(v('hover'), parse(OUTSIDE_FILL[i])),
    ink: v('ink'), ink4: v('ink4'),
    'chg-add-tint': v('chg-add-tint'), 'chg-remove-tint': v('chg-remove-tint'),
  };
  for (const p of PACKAGES) {
    const t = parse(tint(p.c)[i]);
    S['region of ' + p.name] = t;
    S['band of ' + p.name] = over(v('band'), t);
    S['hover on region of ' + p.name] = over(v('hover'), t);
    S['hover on band of ' + p.name] = over(v('hover'), over(v('band'), t));
  }
  return S;
}
const REGIONS = PACKAGES.flatMap((p) => ['region of ', 'band of ', 'hover on region of ', 'hover on band of '].map((k) => k + p.name));
/* Where canvas text sits: a package region, a band inside it, the outside region, and each of them under a pointed-at card.
   A package past the sixth gets the neutral color, so its region is listed too. */
const CANVAS = ['bg', ...REGIONS, 'outside region', 'hover on outside region'];

/* ---------- every pair the page draws ---------- */
/* fg names a base.css property, or mark/shade of a package. need is 4.5 for text and 3 for a mark or a line that carries
   meaning. Each pair names where the page draws it. A new color, or a color on a new surface, must be added here. */
const PAIRS = [
  { fg: 'ink', on: ['bg', 'wash', 'paper', 'seg-hover on wash', ...CANVAS], need: 4.5, where: 'titles and names; a row while pointed at (wash); buttons, menu and segments; card titles; also the focus ring, chosen tab underline, search field underline and a switch that is on, held to the text ratio' },
  { fg: 'ink2', on: ['bg', 'wash', 'paper', ...CANVAS], need: 4.5, where: 'summaries, crumbs, tabs, link details; segments on their track (wash); menu text (paper); card summaries; link counts on the canvas' },
  { fg: 'ink3', on: ['bg', 'wash', 'paper', ...CANVAS], need: 4.5, where: 'facts, headings, uses lines, search notes; Search field and its key (paper); card kickers, key lines and region labels' },
  { fg: 'ink4', on: ['bg'], need: 4.5, where: 'column counts, separators in facts and crumbs, the search placeholder' },
  { fg: 'warn', on: ['bg', 'wash'], need: 4.5, where: 'cycle tags and flags, including in a row while pointed at' },
  { fg: 'tk-type', on: ['bg'], need: 4.5, where: 'type words in signatures' },
  { fg: 'tk-string', on: ['bg'], need: 4.5, where: 'string words in signatures' },
  { fg: 'tk-literal', on: ['bg'], need: 4.5, where: 'literal words in signatures' },
  { fg: 'chg-add', on: ['bg', 'wash'], need: 4.5, where: 'since a baseline: an added count, sign and digits, and the New tag, also in a row while pointed at (wash)' },
  { fg: 'ink', on: ['chg-add-tint'], need: 4.5, where: 'since a baseline: added parts of a signature on their tint' },
  { fg: 'chg-remove', on: ['bg', 'wash'], need: 4.5, where: 'since a baseline: a removed count and the sign of a removed export, also in a row while pointed at (wash)' },
  { fg: 'ink2', on: ['chg-remove-tint'], need: 4.5, where: 'since a baseline: removed parts of a signature on their tint' },
  { fg: 'chg-change', on: ['bg', 'wash'], need: 4.5, where: 'since a baseline: a changed count and the sign of a changed export, also in a row while pointed at (wash)' },
  { fg: 'shade', of: 'own', on: ['band of'], need: 4.5, where: 'a band heading, such as domain/, in its package color' },
  { fg: 'mark', of: 'own', on: ['region of', 'band of', 'hover on region of', 'hover on band of'], need: 3, where: 'marks on the canvas, in their package region' },
  { fg: 'mark', of: 'all', on: ['bg', 'wash'], need: 3, where: 'marks in the columns view and in search' },
  { fg: 'mark', of: 'neutral', on: ['outside region', 'hover on outside region'], need: 3, where: 'marks of outside systems and data stores on the canvas' },
  { fg: 'ink4', on: ['paper'], need: 4.5, where: 'a switch that is off, and the Search field border while pointed at. Lines, held to 4.5:1 like all faint grey' },
  { fg: 'knob', on: ['ink4'], need: 3, where: 'the knob of a switch that is off' },
  { fg: 'knob-on', on: ['ink'], need: 3, where: 'the knob of a switch that is on' },
  { fg: 'warn', on: ['paper', 'wash'], need: 3, where: 'the dot on Options when a setting changed, at rest and pointed at' },
];
/* Colors drawn without a contrast requirement, and why. A base.css color in neither list fails the check. */
const EXEMPT = {
  bg: 'a surface', paper: 'a surface', wash: 'a surface', 'button-press': 'a pressed button, which lasts only while the pointer is down', band: 'a surface layer', hover: 'a surface layer',
  press: 'a pressed card, which lasts only while the pointer is down', 'seg-hover': 'a surface layer',
  rule: 'dividers and button outlines. A control is also told apart by its text and fill. A pressed row uses it as a surface, which lasts only while the pointer is down',
  'shadow-near': 'shadow', 'shadow-far': 'shadow', 'knob-shadow': 'shadow',
};
/* Drawing the table does not check, and why. Opacity and the chosen segment's fill are not colors in base.css. */
const NOT_CHECKED = [
  'cards dimmed to 0.22 opacity while another card is pointed at, on purpose',
  'a card body fading in between zoom 0.44 and 0.69, a transition',
  'the paper fill of the chosen segment on its wash track, about 1.1:1. Bolder type also marks the chosen segment',
];

/* ---------- run ---------- */
const results = [];
const used = new Set();
for (const scheme of SCHEMES) {
  const i = SCHEMES.indexOf(scheme), S = surfaces(scheme);
  for (const pair of PAIRS) {
    const fgs = [];
    if (pair.fg === 'mark' || pair.fg === 'shade') {
      const f = pair.fg === 'mark' ? hue : shade;
      const list = pair.of === 'neutral' ? PACKAGES.filter((p) => p.c === NEUTRAL) : PACKAGES;
      for (const p of list) fgs.push({ name: pair.fg + ' of ' + p.name, c: parse(f(p.c)[i]), own: p.name });
      if (pair.of === 'all') fgs.push({ name: pair.fg + ' of the repo and features', c: parse(hue(INK)[i]) });
    } else {
      if (!VARS[pair.fg]) throw new Error('base.css has no --' + pair.fg);
      used.add(pair.fg);
      fgs.push({ name: pair.fg, c: parse(VARS[pair.fg][i]) });
    }
    for (const fg of fgs) {
      const ons = pair.of === 'own' ? pair.on.map((s) => s + ' ' + fg.own) : pair.on;
      for (const on of ons) {
        if (!S[on]) throw new Error('No surface named ' + on);
        if (VARS[on]) used.add(on);
        const r = ratio(fg.c, S[on]);
        results.push({ scheme, fg: fg.name, on, need: pair.need, ratio: r, margin: r - pair.need, where: pair.where });
      }
    }
  }
}
for (const n of ['hover', 'press', 'seg-hover', 'band']) used.add(n);
const unlisted = Object.keys(VARS).filter((n) => !used.has(n) && !EXEMPT[n]);
/* Every color a stylesheet draws must come from a base.css property, so no color escapes the table. */
const undefinedVars = new Set();
const COLOR_PROPS = /(?:^|[;{\s])((?:caret-|accent-|scrollbar-|text-decoration-|stop-)?color|background(?:-color)?|border(?:-[a-z]+)*|outline(?:-color)?|stroke|fill|box-shadow)\s*:([^;}]*)/g;
const LITERAL = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch|color-mix)\(/i;
for (const f of readdirSync(join(ROOT, 'shared')).filter((f) => f.endsWith('.css'))) {
  const css = read('shared/' + f).replace(/\/\*[\s\S]*?\*\//g, '');
  const body = f === 'base.css' ? css.replace(/:root\s*\{[^}]*\}/g, '') : css;
  for (const decl of body.matchAll(COLOR_PROPS)) {
    for (const m of decl[2].matchAll(/var\(--([a-z0-9-]+)\)/g)) if (!(m[1] in VARS)) undefinedVars.add(f + ': --' + m[1]);
    if (LITERAL.test(decl[2])) undefinedVars.add(f + ': ' + decl[1] + ':' + decl[2].trim());
  }
}

const fmt = (r) => r.scheme.padEnd(5) + '  ' + r.ratio.toFixed(3).padStart(6) + ' / ' + String(r.need).padEnd(3) + '  ' + (r.margin >= 0 ? '+' : '') + r.margin.toFixed(3).padStart(6) + '  ' + r.fg + ' on ' + r.on;
const failing = results.filter((r) => r.margin < 0);
if (failing.length || unlisted.length || undefinedVars.size) {
  if (failing.length) { console.log(failing.length + ' pairs fail:'); failing.sort((a, b) => a.margin - b.margin).forEach((r) => console.log('  ' + fmt(r) + '  (' + r.where + ')')); }
  if (unlisted.length) console.log('Colors in base.css that no pair or exemption lists: ' + unlisted.map((n) => '--' + n).join(', '));
  if (undefinedVars.size) console.log('Colors used in a stylesheet but not read by this check: ' + [...undefinedVars].join(', '));
  if (process.argv.includes('--all')) { console.log('Every pair, lowest margin first:'); results.sort((a, b) => a.margin - b.margin).forEach((r) => console.log('  ' + fmt(r))); }
  console.log('Not checked: ' + NOT_CHECKED.join('; ') + '.');
  process.exit(1);
}
console.log(results.length + ' pairs pass. Lowest margins first:');
results.sort((a, b) => a.margin - b.margin).forEach((r) => console.log('  ' + fmt(r)));
console.log('Not checked: ' + NOT_CHECKED.join('; ') + '.');
