import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { build } from 'esbuild'

const sourceArchive = 'frontend/source.tar.gz'
execFileSync(process.platform === 'win32' ? 'tar.exe' : 'tar', [
  '-czf', sourceArchive, '.gitignore', '.gitattributes', 'LICENSE', 'NOTICE', 'README.md', 'vercel.json', 'api', 'server',
  'package.json', 'package-lock.json', 'index.html', 'vite.config.js',
  'drizzle.config.js', 'db', 'drizzle', 'src', 'worker', 'scripts', 'public', 'tests', 'sdk/krypton-sdk.mjs', 'sdk/krypton_sdk.py', '.env.example',
], { stdio: 'inherit' })

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.gz': 'application/gzip',
}
const files = {}
for (const file of readdirSync('frontend', { recursive: true, withFileTypes: true })) {
  if (!file.isFile()) continue
  const fullPath = path.join(file.parentPath, file.name)
  const route = '/' + path.relative('frontend', fullPath).split(path.sep).join('/')
  files[route] = [readFileSync(fullPath).toString('base64'), types[path.extname(file.name)] || 'application/octet-stream']
}
files['/LICENSE'] = [readFileSync('LICENSE').toString('base64'), 'text/plain; charset=utf-8']
files['/NOTICE'] = [readFileSync('NOTICE').toString('base64'), 'text/plain; charset=utf-8']
copyFileSync('LICENSE', 'frontend/LICENSE')
copyFileSync('NOTICE', 'frontend/NOTICE')
const assetSource = `
const assets = ${JSON.stringify(files)}
export default function asset(route, method) {
  if (method !== 'GET' && method !== 'HEAD') return new Response('Method not allowed', { status: 405 })
  const file = Object.hasOwn(assets, route) ? assets[route] : route === '/' ? assets['/index.html'] : null
  if (!file) return new Response('Not found', { status: 404 })
  const [bytes, type] = file
  const headers = {
    'Content-Type': type,
    'Cache-Control': route.startsWith('/assets/') ? 'private, max-age=31536000, immutable' : 'private, no-cache',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
  }
  if (route === '/source.tar.gz') headers['Content-Disposition'] = 'attachment; filename="krypton-auth-source.tar.gz"'
  return new Response(method === 'HEAD' ? null : Uint8Array.from(atob(bytes), char => char.charCodeAt(0)), { headers })
}
`

await build({
  entryPoints: ['worker/sites.js'],
  outfile: 'dist/server/index.js',
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  bundle: true,
  plugins: [{
    name: 'embedded-assets',
    setup(builder) {
      builder.onResolve({ filter: /^virtual:assets$/ }, () => ({ path: 'assets', namespace: 'embedded' }))
      builder.onLoad({ filter: /^assets$/, namespace: 'embedded' }, () => ({ contents: assetSource, loader: 'js' }))
    },
  }],
})
mkdirSync('dist/.openai', { recursive: true })
writeFileSync('dist/.openai/hosting.json', readFileSync('.openai/hosting.json'))
