import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import worker from '../dist/server/index.js'

const origin = 'https://console.example.test'
const owner = 'owner@example.test'
const password = 'Example-only password 123'

function fixture() {
  const sqlite = new DatabaseSync(':memory:')
  const dir = new URL('../drizzle/', import.meta.url)
  for (const file of readdirSync(dir).filter(name => name.endsWith('.sql')).sort()) {
    sqlite.exec(readFileSync(new URL(file, dir), 'utf8'))
  }
  const db = { prepare(sql) {
    const statement = sqlite.prepare(sql)
    return { bind(...args) { return {
      first: async () => statement.get(...args),
      run: async () => ({ meta: statement.run(...args) }),
    } } }
  } }
  const files = new Map()
  const bucket = {
    put: async (key, stream) => { files.set(key, await new Response(stream).arrayBuffer()) },
    get: async key => files.has(key) ? { body: files.get(key), size: files.get(key).byteLength } : null,
    delete: async key => { files.delete(key) },
  }
  globalThis.FixedLengthStream ??= class extends TransformStream {
    constructor(length) {
      let bytes = 0
      super({
        transform(chunk, controller) { bytes += chunk.byteLength; controller.enqueue(chunk) },
        flush() { assert.equal(bytes, length) },
      })
    }
  }
  const env = { DB: db, BUCKET: bucket, CONSOLE_OWNER_EMAIL: owner, CONSOLE_VAULT_KEY: 'a1'.repeat(32), CONSOLE_WEBHOOK_HOSTS: 'receiver.example.test' }

  async function call(path, { body, expected = 200, email = owner, token, cookie, method, binary, background = false } = {}) {
    const headers = { origin, 'CF-Connecting-IP': '192.0.2.10' }
    if (email) Object.assign(headers, { 'oai-authenticated-user-id': email, 'oai-authenticated-user-email': email })
    if (cookie) headers.Cookie = cookie
    if (token) headers.Authorization = 'Bearer ' + token
    if (body) headers['Content-Type'] = 'application/json'
    if (binary) headers['Content-Type'] = 'application/zip'
    const pending = []
    const response = await worker.fetch(new Request(origin + path, {
      headers, method: method || (body ? 'POST' : 'GET'), body: binary || (body ? JSON.stringify(body) : undefined),
    }), env, background ? { waitUntil: promise => pending.push(promise) } : undefined)
    await Promise.all(pending)
    if (binary || response.headers.get('Content-Type') === 'application/zip') {
      assert.equal(response.status, expected, path + (response.ok ? '' : ' ' + await response.text()))
      return response
    }
    const json = await response.json()
    if (expected !== null) assert.equal(response.status, expected, path + ' ' + JSON.stringify(json))
    return { ...json, httpStatus: response.status, cookie: response.headers.get('Set-Cookie')?.split(';')[0] }
  }
  const manage = (action, body, expected = 200, email = owner) => call('/api/manage', { body: { action, ...body }, expected, email })
  const createApp = async name => (await manage('create-app', { name })).data.applications.find(app => app.name === name).id
  const issue = async (appId, options = {}) => (await manage('generate', { appId, days: 30, count: 1, limit: 1, ...options })).result.keys[0]
  const portal = (kind, operation, body, cookie, expected = 200) => call('/api/portal/' + kind + '/' + operation, { body, cookie, expected, email: null })
  return { call, manage, issue, createApp, portal, sqlite }
}

test('owner, scoped viewer and manager access are enforced on the server', async () => {
  const { call, manage, issue, createApp } = fixture()
  const appId = await createApp('First app')
  const other = await createApp('Other app')
  const key = await issue(appId)
  await issue(other)
  await call('/api/workspace', { email: null, expected: 401 })
  await call('/api/workspace', { email: 'stranger@example.test', expected: 403 })
  await manage('member-save', { email: 'reader@example.test', apps: [appId], role: 'viewer' })
  const reader = await call('/api/workspace', { email: 'reader@example.test' })
  assert.deepEqual(reader.data.applications.map(app => app.id), [appId])
  assert.equal(reader.data.licenses.length, 1)
  assert.notEqual(reader.data.licenses[0].key, key)
  await manage('generate', { appId, days: 1, count: 1, limit: 1 }, 403, 'reader@example.test')
  await manage('member-save', { email: 'manager@example.test', apps: [appId], role: 'manager' })
  await manage('generate', { appId, days: 1, count: 1, limit: 1 }, 200, 'manager@example.test')
  await manage('generate', { appId: other, days: 1, count: 1, limit: 1 }, 403, 'manager@example.test')
  await manage('member-save', { email: 'limited@example.test', apps: [appId], role: 'manager', grants: ['issue'], daily: 1 })
  const limited=await manage('generate', { appId, days: 1, count: 1, limit: 1 }, 200, 'limited@example.test')
  assert.equal(limited.result.keys.length, 1)
  assert.ok(!JSON.stringify(limited.data).includes(limited.result.keys[0]))
  await manage('generate', { appId, days: 1, count: 1, limit: 1 }, 409, 'limited@example.test')
  await manage('rule-save', { appId, kind: 'Device', value: 'example' }, 403, 'limited@example.test')
  const secret = (await manage('credential-create', { appId, name: 'API client' })).result.secret
  const output = await call('/api/developer/applications', { email: null, token: secret })
  assert.deepEqual(output.items.map(app => app.id), [appId])
})

test('program sign-in, forced updates, device limits, invalid keys and session termination', async () => {
  const { call, manage, issue, createApp } = fixture()
  const appId = await createApp('Program')
  const key = await issue(appId)
  const body = { appId, key, deviceId: 'device-a', version: '1.0' }
  const program = (route, payload, token, expected = 200) => call('/api/v1/' + route, { body: payload, email: null, token, expected })
  await manage('app-settings', { id: appId, minimum: '2.0' })
  await program('sign-in', body, null, 403)
  body.version = '2.0'
  const appSecret = (await manage('app-secret', { id: appId })).result.secret
  await program('sign-in', body, null, 401)
  const login = await program('sign-in', body, appSecret)
  assert.equal(login.valid, true)
  await program('sign-in', { ...body, deviceId: 'device-b' }, appSecret, 403)
  await program('heartbeat', {}, login.token)
  const state = (await call('/api/workspace')).data
  assert.ok(!JSON.stringify(state).includes(login.token))
  await manage('session-end', { id: state.platform.sessions[0].id })
  await program('heartbeat', {}, login.token, 403)
  const id = state.licenses[0].id
  await manage('pause', { id })
  await program('sign-in', body, appSecret, 403)
  await manage('resume', { id })
  await manage('extend', { id, days: -31 })
  await program('sign-in', body, appSecret, 403)
  await manage('extend', { id, days: 30 })
  await manage('ban', { id })
  await program('sign-in', body, appSecret, 403)
})

test('customer redemption is isolated and resets preserve cooldown', async () => {
  const { call, manage, issue, createApp, portal } = fixture()
  const appId = await createApp('Customer portal app')
  const otherApp = await createApp('Other app')
  await manage('app-settings', { id: appId, deviceMoves: true, cooldownHours: 24 })
  await manage('customer-save', { appId, username: 'customer', email: 'buyer@example.test', password })
  const foreignKey = await issue(otherApp)
  const key = await issue(appId)
  const { cookie } = await portal('customer', 'login', { appId, username: 'customer', password })
  await portal('customer', 'action', { action: 'redeem', key: foreignKey }, cookie, 403)
  const redemption = await portal('customer', 'action', { action: 'redeem', key }, cookie)
  await portal('customer', 'action', { action: 'redeem', key }, cookie, 403)
  const id = redemption.view.licenses[0].id
  await call('/api/activate', { body: { appId, key, deviceId: 'old-device' }, email: null })
  const first = await portal('customer', 'action', { action: 'device-reset', id, deviceId: 'old-device' }, cookie)
  assert.equal(first.result.immediate, true)
  await call('/api/activate', { body: { appId, key, deviceId: 'new-device' }, email: null })
  const second = await portal('customer', 'action', { action: 'device-reset', id, deviceId: 'new-device' }, cookie)
  assert.equal(second.result.immediate, false)
  assert.equal(second.view.resets[0].status, 'Waiting')
  await manage('reset-review', { id: second.view.resets[0].id, status: 'Approved' })
  const addon = (await manage('addon-save', { appId, name: 'Extra export', days: 10 })).data.platform.addons[0]
  const addonKey = (await manage('addon-key', { id: addon.id })).result.secret
  const redeemed = await portal('customer', 'action', { action: 'redeem-addon', key: addonKey }, cookie)
  assert.equal(redeemed.view.entitlements[0].active, true)
  await portal('customer', 'action', { action: 'redeem-addon', key: addonKey }, cookie, 403)
})

test('reseller credit deduction and issuance are atomic under competing purchases', async () => {
  const { manage, createApp, portal } = fixture()
  const appId = await createApp('Resold application')
  const id = (await manage('reseller-save', { username: 'partner', email: 'partner@example.test', password })).data.platform.resellers[0].id
  await manage('reseller-credit', { id, amount: 10 })
  const price = (await manage('price-save', { appId, label: 'Offer', days: 14, limit: 1, credits: 8 })).data.platform.prices[0]
  const { cookie } = await portal('reseller', 'login', { username: 'partner', password })
  const buy = () => portal('reseller', 'action', { action: 'buy', id: price.id, count: 1 }, cookie, null)
  const result = await Promise.all([buy(), buy()])
  assert.deepEqual(result.map(item => item.httpStatus).sort(), [200, 409])
  const view = result.find(item => item.httpStatus === 200).view
  assert.equal(view.account.credits, 2)
  assert.equal(view.licenses.length, 1)
  const reread = await portal('reseller', 'view', null, cookie)
  assert.equal(reread.ledger.filter(row => row.type === 'Purchase').length, 1)
})

test('signed store events are verified, deduplicated and refunded', async () => {
  const { call, manage, createApp } = fixture()
  const appId = await createApp('Store app')
  const pair = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])
  const publicKey = Buffer.from(await crypto.subtle.exportKey('raw', pair.publicKey)).toString('hex')
  const id = (await manage('store-save', { appId, name: 'Mock storefront', product: 'test-plan', currency: 'USD', amountMinor: 500, days: 10, limit: 1, publicKey })).data.platform.stores[0].id
  const signed = async eventObject => {
    const event = JSON.stringify(eventObject), timestamp = Math.floor(Date.now() / 1000)
    const data = Buffer.from(id + '.' + timestamp + '.' + event)
    const signature = Buffer.from(await crypto.subtle.sign('Ed25519', pair.privateKey, data)).toString('hex')
    return { event, timestamp, signature }
  }
  const path = '/api/stores/' + id + '/events'
  const body = await signed({ type: 'paid', eventId: 'event-1', orderId: 'order-1', product: 'test-plan', currency: 'USD', quantity: 1, amountMinor: 500 })
  await call(path, { body: { ...body, signature: '00'.repeat(64) }, expected: 403 })
  const paid = await call(path, { body })
  const duplicate = await call(path, { body })
  assert.deepEqual(paid.keys, duplicate.keys)
  assert.equal(duplicate.duplicate, true)
  await call(path, { body: await signed({ type: 'refund', eventId: 'event-2', orderId: 'order-1' }) })
  const { data } = await call('/api/workspace')
  assert.equal(data.licenses.length, 1)
  assert.equal(data.licenses[0].banned, true)
})

test('release bytes remain behind customer entitlement and preview drafts cannot be downloaded', async () => {
  const { call, manage, issue, createApp, portal } = fixture()
  const appId = await createApp('Downloads app')
  await manage('customer-save', { appId, username: 'member', email: 'member@example.test', password })
  const key = await issue(appId)
  const { cookie } = await portal('customer', 'login', { appId, username: 'member', password })
  const draft = (await manage('release-save', { appId, version: '1.2.0' })).data.platform.releases[0]
  const path = '/api/portal/customer/download/' + draft.id
  const zip = Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0, 0])
  await call('/api/releases/' + draft.id + '/upload?size=' + zip.length, { method: 'PUT', binary: zip })
  await call(path, { cookie, expected: 403 })
  await manage('release-status', { id: draft.id, status: 'Published' })
  await call(path, { cookie, expected: 403 })
  await portal('customer', 'action', { action: 'redeem', key }, cookie)
  const response = await call(path, { cookie })
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), zip)
  const { token } = await call('/api/v1/sign-in', { body: { appId, key, deviceId: 'member-device' }, email: null })
  const direct = await call('/api/v1/download', { body: { releaseId: draft.id }, token, email: null })
  assert.deepEqual(new Uint8Array(await direct.arrayBuffer()), zip)
})

test('assistant changes require a live and explicit owner decision', async () => {
  const { call, manage, createApp } = fixture()
  const appId = await createApp('Assistant integration')
  const rpc = (method, params, email = owner) => call('/mcp', { email, body: { jsonrpc: '2.0', id: 1, method, params } })
  assert.deepEqual((await rpc('server/discover')).result.supportedVersions, ['2026-07-28'])
  const params = { name: 'request_license_action', arguments: { appId, action: 'generate', quantity: 2 } }
  assert.equal((await rpc('tools/call', params, 'unknown@example.test')).result.isError, true)
  const queued = JSON.parse((await rpc('tools/call', params)).result.content[0].text)
  assert.equal(queued.state, 'Pending')
  assert.equal((await call('/api/workspace')).data.licenses.length, 0)
  const approved = await manage('review-approve', { id: queued.reviewId })
  assert.equal(approved.result.keys.length, 2)
  await manage('review-approve', { id: queued.reviewId }, 409)
})

test('signed outgoing webhooks retain event IDs across backed-off delivery attempts', async () => {
  const { call, manage, createApp, sqlite } = fixture()
  const appId = await createApp('Notifier')
  const { result, data } = await manage('webhook-save', { appId, name: 'Test receiver', topic: 'All', url: 'https://receiver.example.test/w' })
  const { id } = data.platform.webhooks[0]
  assert.ok(!JSON.stringify(data).includes(result.secret))
  await manage('webhook-test', { id })
  const original = globalThis.fetch
  const captured = []
  globalThis.fetch = async (url, request) => {
    assert.equal(url.hostname, 'receiver.example.test')
    assert.equal(request.redirect, 'error')
    const { headers, body } = request
    const key = await crypto.subtle.importKey('raw', Buffer.from(result.secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'])
    const signature = Buffer.from(headers['X-License-Signature'].slice(3), 'hex')
    assert.ok(await crypto.subtle.verify('HMAC', key, signature, Buffer.from(headers['X-License-Timestamp'] + '.' + body)))
    captured.push(headers['X-License-Event'])
    return new Response(null, { status: captured.length === 1 ? 503 : 204 })
  }
  try {
    await call('/api/workspace', { background: true })
    const first = (await call('/api/workspace')).data.platform.deliveries[0]
    assert.equal(first.status, 'Queued')
    assert.ok(first.nextAt > Date.now())
    await call('/api/workspace', { background: true })
    assert.equal(captured.length, 1)
    const state = JSON.parse(sqlite.prepare('SELECT data FROM workspaces WHERE id = ?').get('live').data)
    state.platform.deliveries[0].nextAt = 0
    sqlite.prepare('UPDATE workspaces SET data = ? WHERE id = ?').run(JSON.stringify(state), 'live')
    await call('/api/workspace', { background: true })
    assert.equal(captured[0], captured[1])
    assert.equal((await call('/api/workspace')).data.platform.deliveries[0].status, 'Delivered')
  } finally { globalThis.fetch = original }
})
