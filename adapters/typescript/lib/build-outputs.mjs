// Which source file each bundle a build script writes comes from. Reads esbuild calls of the form
// entryPoints: <name of an object of 'bundle': 'src/file.ts'>, outdir: '<folder>', outExtension: { '.js': '<ext>' }.
// A build that names its entry points another way gives no outputs here.
import { byCodeUnit, lineIndex } from './evidence.mjs'

const SOURCE = /\.[cm]?[jt]sx?$/
const CALL_WINDOW = 600

/* byOutput and bySource map bundles and sources to each other. lineOf gives, for each bundle, the build script's line that names its source. */
export function buildOutputs(source, scripts) {
  const byOutput = new Map()
  const lineOf = new Map()
  for (const script of scripts) {
    if (!source.files.includes(script) || !/\.[cm]?[jt]s$/.test(script)) continue
    const dir = script.split('/').slice(0, -1).join('/')
    const text = source.read(script) ?? ''
    const index = lineIndex(text)
    const objects = new Map()
    for (const m of text.matchAll(/const\s+(\w+)\s*=\s*\{([^{}]*)\}/g)) {
      const body = m.index + m[0].indexOf('{') + 1
      const pairs = [...m[2].matchAll(/(?:'([\w.-]+)'|"([\w.-]+)"|([\w$]+))\s*:\s*['"]([\w./-]+)['"]/g)]
        .map(p => [p[1] ?? p[2] ?? p[3], p[4], body + p.index + p[0].lastIndexOf(p[4])])
      if (pairs.length && pairs.every(([, file]) => SOURCE.test(file))) objects.set(m[1], pairs)
    }
    for (const m of text.matchAll(/entryPoints:\s*(\w+)\s*,/g)) {
      const pairs = objects.get(m[1])
      if (!pairs) continue
      const call = text.slice(m.index, m.index + CALL_WINDOW).split(/entryPoints:/)[1]
      const outdir = call.match(/outdir:\s*['"]([\w./-]+)['"]/)
      if (!outdir) continue
      const ext = call.match(/outExtension:\s*\{\s*['"]\.js['"]\s*:\s*['"]([\w.]+)['"]/)?.[1] ?? '.js'
      for (const [name, file, at] of pairs) {
        const output = normalize(`${dir}/${outdir[1]}/${name}${ext}`)
        byOutput.set(output, normalize(`${dir}/${file}`))
        lineOf.set(output, { path: script, line: index.lineOf(at), text: file })
      }
    }
  }
  const sorted = new Map([...byOutput].sort((a, b) => byCodeUnit(a[0], b[0])))
  return { byOutput: sorted, bySource: new Map([...sorted].map(([out, src]) => [src, out])), lineOf }
}

function normalize(path) {
  const out = []
  for (const seg of path.split('/')) {
    if (seg === '.' || seg === '') continue
    if (seg === '..') out.pop()
    else out.push(seg)
  }
  return out.join('/')
}
