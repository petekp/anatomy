// Serves a folder over HTTP on this machine, so a browser can load the Map's ES modules. Browsers refuse module scripts
// from file:// pages. route, when given, answers an address before the folder does: it returns { html }, { file } for a
// file outside the folder, or null.
import { createReadStream, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize, sep } from 'node:path'

const HOST = '127.0.0.1'
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
}

export function serve({ folder, port, route = () => null, onListening, onError }) {
  const root = normalize(folder + sep)
  const server = createServer((req, res) => {
    const path = pathOf(req.url)
    if (path === null) return send(res, 400, 'Bad request')
    let answer
    try { answer = route(path) } catch (err) { return send(res, 500, err.message) }
    if (answer?.html !== undefined) { res.writeHead(200, { 'content-type': TYPES['.html'], 'cache-control': 'no-store' }); return res.end(answer.html) }
    let target = answer?.file ?? normalize(join(root, path))
    if (!answer?.file && !target.startsWith(root)) return send(res, 403, 'Forbidden')
    let stat = statOrNull(target)
    if (stat && stat.isDirectory()) { target = join(target, 'index.html'); stat = statOrNull(target) }
    if (!stat || !stat.isFile()) return send(res, 404, 'Not found')
    const stream = createReadStream(target)
    stream.on('error', () => { if (res.headersSent) res.destroy(); else send(res, 500, 'Could not read the file') })
    stream.on('open', () => {
      res.writeHead(200, { 'content-type': TYPES[extname(target)] || 'application/octet-stream', 'cache-control': 'no-store' })
      stream.pipe(res)
    })
    res.on('close', () => stream.destroy())
  })
  server.on('error', onError)
  server.listen(port, HOST, () => onListening(`http://${HOST}:${server.address().port}`))
  return server
}

function pathOf(url) {
  try { return decodeURIComponent(new URL(url, 'http://host').pathname) } catch { return null }
}

function statOrNull(path) {
  try { return statSync(path) } catch { return null }
}

function send(res, status, text) {
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' })
  res.end(text)
}
