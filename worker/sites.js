import assets from 'virtual:assets'
import api from './index.js'

export default {
  fetch(request, env, ctx) {
    const { pathname } = new URL(request.url)
    if (pathname.startsWith('/api/') || pathname === '/mcp') return api.fetch(request, env, ctx)
    return assets(pathname, request.method)
  },
}
