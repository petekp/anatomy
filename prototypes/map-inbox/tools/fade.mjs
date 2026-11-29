import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { compile } from 'tailwindcss'

/* Writes shared/fade.css: tw-fade's edge fades for the classes the page uses, with no Tailwind preflight, theme or other utilities. */
const OUT = 'shared/fade.css'
const CLASSES = ['fade-x']
const INPUT = '@import "tw-fade";\n@tailwind utilities;\n'

const require = createRequire(import.meta.url)
const compiler = await compile(INPUT, {
  base: process.cwd(),
  async loadStylesheet(id, base) {
    const file = require.resolve(id, { paths: [base] })
    return { path: file, base: path.dirname(file), content: readFileSync(file, 'utf8') }
  },
  async loadModule() { throw new Error('tw-fade needs no JavaScript plugin') },
})
const version = JSON.parse(readFileSync(require.resolve('tw-fade/package.json'), 'utf8')).version
const css = '/* Built by npm run fade from tw-fade ' + version + ' for: ' + CLASSES.join(', ') + '. */\n' + compiler.build(CLASSES)
writeFileSync(OUT, css)
console.log(OUT + ': ' + Buffer.byteLength(css) + ' bytes')
