import assets from 'virtual:assets'
import api from './index.js'

export default {
  fetch(request, env, ctx) {
    const { pathname } = new URL(request.url)
    if (pathname.startsWith('/api/') || pathname === '/mcp') return api.fetch(request, env, ctx)
    if (/^\/(?:admin|login|signup|w\/[a-f0-9-]{36})\/?$/.test(pathname)) return assets('/', request.method)
    return assets(pathname, request.method)
  },
}
