import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const files = new Map([
  ['/', 'index.html'], ['/demo/', 'demo/index.html'], ['/demo.mjs', 'demo.mjs'],
  ['/flow.mjs', 'flow.mjs'], ['/study-ui.mjs', 'study-ui.mjs'], ['/styles.css', 'styles.css'],
  ['/demo-material.mjs', 'demo-material.mjs']
])
export function createDemoServer() {
  return createServer(async (req, res) => {
    const { pathname } = new URL(req.url, 'http://localhost')
    if (pathname === '/demo' && req.method === 'GET') return res.writeHead(308, { Location: '/demo/' }).end()
    const file = files.get(pathname)
    if (!file || req.method !== 'GET') return res.writeHead(404).end()
    const type = file.endsWith('.mjs') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html'
    try {
      const body = await readFile(new URL(`../dist/${file}`, import.meta.url))
      res.writeHead(200, { 'Content-Type': `${type}; charset=utf-8`, 'X-Content-Type-Options': 'nosniff' }).end(body)
    } catch {
      res.writeHead(503).end('Run npm run build first.')
    }
  })
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.DEMO_PORT ?? 4173)
  createDemoServer().listen(port, '127.0.0.1', () => console.log(`Local: http://127.0.0.1:${port}/`))
}
