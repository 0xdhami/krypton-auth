import { waitUntil } from '@vercel/functions'
import worker from '../worker/index.js'
import { HttpError, json } from '../worker/http.js'
import { hasOwnerSession, ownerAction, ownerAuth } from '../server/owner-login.js'
import { database, objectStorage } from '../server/vercel-storage.js'

const authHeaders = { 'X-Licensify-Auth': 'password' }
let bindings

export default {
  async fetch(original) {
    try {
      const url = new URL(original.url)
      if (url.pathname === '/api/gateway') {
        const routes = url.searchParams.getAll('__licensify_route')
        if (routes.length !== 1 || !/^[a-z0-9-]+(?:\/[a-z0-9-]+)*$/.test(routes[0])) return json({ error: 'Endpoint not found.' }, 404)
        url.pathname = '/api/' + routes[0]
      }
      url.searchParams.delete('__licensify_route')
      if (!process.env.DATABASE_URL) return json({ error: 'Set DATABASE_URL and initialize the Licensify database.' }, 503, authHeaders)
      bindings ||= { DB: database(process.env.DATABASE_URL), BUCKET: objectStorage(process.env) }
      const headers = new Headers(original.headers)
      headers.delete('oai-authenticated-user-id')
      headers.delete('oai-authenticated-user-email')
      headers.set('CF-Connecting-IP', headers.get('x-vercel-forwarded-for')?.split(',')[0].trim() || 'local')
      const request = new Request(url, {
        method: original.method, headers,
        ...(original.body && { body: original.body, duplex: 'half' }),
      })
      const owner = ownerAuth(process.env)
      if (url.pathname === '/api/owner/login' || url.pathname === '/api/owner/logout') {
        return await ownerAction(request, bindings.DB, owner, url.pathname.split('/').at(-1))
      }
      const ownerId = 'licensify-password-owner'
      if (await hasOwnerSession(request, bindings.DB, owner)) {
        request.headers.set('oai-authenticated-user-id', ownerId)
        request.headers.set('oai-authenticated-user-email', owner.email)
      }
      const response = await worker.fetch(request, {
        ...bindings,
        CONSOLE_OWNER_SITE_ID: ownerId,
        CONSOLE_VAULT_KEY: process.env.CONSOLE_VAULT_KEY,
        CONSOLE_WEBHOOK_HOSTS: process.env.CONSOLE_WEBHOOK_HOSTS,
        UPLOAD_MAX_BYTES: 4 * 1024 * 1024,
        COUNTRY_HEADER: 'x-vercel-ip-country',
      }, { waitUntil })
      if (url.pathname !== '/api/workspace') return response
      if (response.status === 401) return json({ error: 'Sign in with your Licensify owner password.' }, 401, authHeaders)
      const output = new Response(response.body, response)
      output.headers.set('X-Licensify-Auth', 'password')
      return output
    } catch (error) {
      if (!(error instanceof HttpError)) console.error('Licensify request failed', error.name)
      return json({ error: error instanceof HttpError ? error.message : 'Check your database and deployment configuration.' }, error.status || 500, authHeaders)
    }
  },
}
