import assets from 'virtual:assets'
import api from './index.js'

export default {
  fetch(request, env, ctx) {
    const { pathname } = new URL(request.url)
    if (pathname.startsWith('/api/') || pathname === '/mcp') return api.fetch(request, env, ctx)
    if (pathname === '/admin' || pathname === '/admin/') return assets('/', request.method)
    return assets(pathname, request.method)
  },
}
