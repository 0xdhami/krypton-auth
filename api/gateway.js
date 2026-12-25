import { waitUntil } from '@vercel/functions'
import worker from '../worker/index.js'
import { HttpError, json } from '../worker/http.js'
import { hasOwnerSession, ownerAction, ownerAuth } from '../server/owner-login.js'
import { database, objectStorage } from '../server/vercel-storage.js'
import { ensureWorkspaceAccounts, workspaceAccountAction, workspaceSession } from '../server/workspace-accounts.js'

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
      if (!process.env.DATABASE_URL) return json({ error: 'Set DATABASE_URL and initialize the Krypton Auth database.' }, 503, authHeaders)
      bindings ||= { DB: database(process.env.DATABASE_URL), BUCKET: objectStorage(process.env) }
      const scope = url.pathname.match(/^\/api\/w\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\/([a-z0-9/-]+)$/)
      if (url.pathname.startsWith('/api/w/') && !scope) throw new HttpError(404, 'Workspace endpoint not found.')
      if (scope) url.pathname = '/api/' + scope[2]
      const headers = new Headers(original.headers)
      headers.delete('oai-authenticated-user-id')
      headers.delete('oai-authenticated-user-email')
      headers.set('CF-Connecting-IP', headers.get('x-vercel-forwarded-for')?.split(',')[0].trim() || 'local')
      const request = new Request(url, {
        method: original.method, headers,
        ...(original.body && { body: original.body, duplex: 'half' }),
      })
      const owner = ownerAuth(process.env)
      const accountAction = !scope && url.pathname.match(/^\/api\/account\/(register|login|logout)$/)
      if (accountAction) {
        await ensureWorkspaceAccounts(bindings.DB)
        return await workspaceAccountAction(request, bindings.DB, accountAction[1])
      }
      if (!scope && (url.pathname === '/api/owner/login' || url.pathname === '/api/owner/logout')) {
        return await ownerAction(request, bindings.DB, owner, url.pathname.split('/').at(-1))
      }
      const ownerId = 'licensify-password-owner'
      let db = bindings.DB
      let bucket = bindings.BUCKET
      if (scope) {
        const id = scope[1]
        await ensureWorkspaceAccounts(db)
        const account = await workspaceSession(request, db)
        if (account?.id === id) {
          request.headers.set('oai-authenticated-user-id', ownerId)
          request.headers.set('oai-authenticated-user-email', account.email)
        } else if (url.pathname === '/api/workspace') {
          return json({ error: 'Sign in to open this workspace.' }, 401)
        } else if (!(await db.query('SELECT 1 FROM workspace_accounts WHERE id = $1', [id])).length) {
          throw new HttpError(404, 'Workspace endpoint not found.')
        }
        db = { ...db, workspaceKey: key => id + ':' + key }
        if (bucket) {
          const storage = bucket
          bucket = {
            get: key => storage.get(id + '/' + key),
            put: (key, body) => storage.put(id + '/' + key, body),
            delete: key => storage.delete(id + '/' + key),
          }
        }
      } else if (await hasOwnerSession(request, db, owner)) {
        request.headers.set('oai-authenticated-user-id', ownerId)
        request.headers.set('oai-authenticated-user-email', owner.email)
      }
      const response = await worker.fetch(request, {
        DB: db,
        BUCKET: bucket,
        API_PREFIX: scope ? '/api/w/' + scope[1] : '/api',
        CONSOLE_OWNER_SITE_ID: ownerId,
        CONSOLE_VAULT_KEY: process.env.CONSOLE_VAULT_KEY,
        CONSOLE_WEBHOOK_HOSTS: scope ? undefined : process.env.CONSOLE_WEBHOOK_HOSTS,
        UPLOAD_MAX_BYTES: 4 * 1024 * 1024,
        COUNTRY_HEADER: 'x-vercel-ip-country',
      }, { waitUntil })
      if (scope || url.pathname !== '/api/workspace') return response
      if (response.status === 401) return json({ error: 'Sign in with your Krypton Auth owner password.' }, 401, authHeaders)
      const output = new Response(response.body, response)
      output.headers.set('X-Licensify-Auth', 'password')
      return output
    } catch (error) {
      if (!(error instanceof HttpError)) console.error('Krypton Auth request failed', error.name)
      return json({ error: error instanceof HttpError ? error.message : 'Check your database and deployment configuration.' }, error.status || 500, authHeaders)
    }
  },
}
