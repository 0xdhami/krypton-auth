import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import worker from '../dist/server/index.js'
import { createHmac } from 'node:crypto'
import { totp } from '../worker/account.js'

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
    get: async key => files.has(key) ? { body: files.get(key), size: files.get(key).byteLength, arrayBuffer: async () => files.get(key) } : null,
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

  async function call(path, { body, raw, signedHeaders = {}, expected = 200, email = owner, identity = email, token, cookie, method, binary, background = false } = {}) {
    const headers = { origin, 'CF-Connecting-IP': '192.0.2.10', ...signedHeaders }
    if (email) Object.assign(headers, { 'oai-authenticated-user-id': identity, 'oai-authenticated-user-email': email })
    if (cookie) headers.Cookie = cookie
    if (token) headers.Authorization = 'Bearer ' + token
    if (body || raw) headers['Content-Type'] = 'application/json'
    if (binary) headers['Content-Type'] = 'application/zip'
    const pending = []
    const response = await worker.fetch(new Request(origin + path, {
      headers, method: method || (body || raw ? 'POST' : 'GET'), body: binary || raw || (body ? JSON.stringify(body) : undefined),
    }), env, background ? { waitUntil: promise => pending.push(promise) } : undefined)
    await Promise.all(pending)
    if (binary || response.headers.has('Content-Disposition') || response.headers.get('Content-Type') === 'application/zip') {
      assert.equal(response.status, expected, path + (response.ok ? '' : ' ' + await response.text()))
      return response
    }
    if (response.headers.get('Content-Type')?.startsWith('text/plain')) {
      const text = await response.text()
      assert.equal(response.status, expected, text)
      return { text }
    }
    const json = await response.json()
    if (expected !== null) assert.equal(response.status, expected, path + ' ' + JSON.stringify(json))
    return { ...json, httpStatus: response.status, cookie: response.headers.get('Set-Cookie')?.split(';')[0] }
  }
  const manage = (action, body, expected = 200, email = owner) => call('/api/manage', { body: { action, ...body }, expected, email })
  const createApp = async name => (await manage('create-app', { name })).data.applications.find(app => app.name === name).id
  const issue = async (appId, options = {}) => (await manage('generate', { appId, days: 30, count: 1, limit: 1, ...options })).result.keys[0]
  const portal = (kind, operation, body, cookie, expected = 200) => call('/api/portal/' + kind + '/' + operation, { body, cookie, expected, email: null })
  return { call, manage, issue, createApp, portal, sqlite, env }
}

test('owner access can be bound to the browser account across email changes', async () => {
  const { call, env } = fixture()
  const identity = 'fixture-site-account'
  const email = 'browser@example.test'
  const denied = await call('/api/workspace', { identity, email, expected: 403 })
  assert.deepEqual(denied.accountAccess, { email, reference: 'LC-' + Buffer.from(identity).toString('base64url') })
  assert.equal((await call('/api/workspace', { email: null, expected: 401 })).accountAccess, undefined)
  env.CONSOLE_OWNER_SITE_ID = identity
  assert.equal((await call('/api/workspace', { identity, email })).role, 'owner')
  assert.equal((await call('/api/workspace', { identity, email: 'changed@example.test' })).role, 'owner')
  await call('/api/workspace', { expected: 403 })
})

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

test('Sandbox activation and sessions enforce app policy without touching Live', async () => {
  const { call, createApp, issue, manage } = fixture()
  const sandbox = (action, body) => call('/api/manage?workspace=sample', { body: { action, ...body } })
  const app = (await sandbox('create-app', { name: 'Sandbox policy fixture' })).data.applications.find(app => app.name === 'Sandbox policy fixture')
  const key = (await sandbox('generate', { appId: app.id, count: 1, days: 1, limit: 1 })).result.keys[0]
  const credentials = { appId: app.id, key, version: '1.0.0', deviceId: 'sandbox-fixture' }
  const program = (route, options) => call('/api/sandbox/' + route, { email: null, ...options })
  await program('activate', { body: credentials, expected: 401 })
  const secret = (await sandbox('app-secret', { id: app.id })).result.secret
  await program('activate', { body: credentials, token: secret })
  assert.equal((await program('check', { body: credentials, token: secret })).valid, true)
  const { token } = await program('v1/sign-in', { body: credentials, token: secret })
  await program('v1/heartbeat', { body: {}, token })
  await call('/api/v1/heartbeat', { body: {}, token, email: null, expected: 403 })
  await call('/api/activate?workspace=sample', { body: credentials, token: secret, email: null, expected: 404 })
  await sandbox('app-settings', { id: app.id, disabled: true })
  const preview = await call('/api/test?workspace=sample', { body: credentials, expected: 403 })
  assert.equal(preview.error, 'This application is disabled.')
  assert.equal((await program('v1/sign-in', { body: credentials, token: secret, expected: 403 })).error, preview.error)
  await program('check', { body: credentials, token: secret, expected: 403 })
  await program('v1/heartbeat', { body: {}, token, expected: 403 })
  await sandbox('app-settings', { id: app.id, disabled: false })
  await sandbox('session-end-all', { appId: app.id })
  await program('v1/heartbeat', { body: {}, token, expected: 403 })
  const liveApp = await createApp('Live policy fixture')
  const livePayload = { ...credentials, appId: liveApp, key: await issue(liveApp) }
  await manage('app-settings', { id: liveApp, disabled: true })
  assert.equal((await call('/api/v1/sign-in', { body: livePayload, email: null, expected: 403 })).error, preview.error)
  assert.equal((await call('/api/workspace')).data.platform.sessions.length, 0)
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
    await call('/api/workspace?refresh=dashboard', { background: true })
    assert.equal(captured.length, 0)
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

test('authenticator codes cannot be replayed and recovery codes work once', async () => {
  const { call, manage, createApp, portal } = fixture()
  const appId = await createApp('Authenticator app')
  await manage('customer-save', { appId, username: 'buyer', email: 'buyer@example.test', password })
  const login = { appId, username: 'buyer', password }
  const { cookie } = await portal('customer', 'login', login)
  const enrollment = (await portal('customer', 'action', { action: 'totp-start', current: password }, cookie)).result
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  const bits = Array.from(enrollment.setupSecret, char => alphabet.indexOf(char).toString(2).padStart(5, '0')).join('')
  const secret = Array.from(bits.match(/.{8}/g), byte => parseInt(byte, 2).toString(16).padStart(2, '0')).join('')
  const current = Math.floor(Date.now() / 30_000)
  assert.equal(await totp(Buffer.from('12345678901234567890').toString('hex'), 1), '287082')
  const used = await totp(secret, current)
  const confirmation = await portal('customer', 'action', { action: 'totp-confirm', code: used }, cookie)
  assert.equal(confirmation.result.recoveryCodes.length, 8)
  assert.ok(!JSON.stringify(await call('/api/workspace')).includes(enrollment.setupSecret))
  await portal('customer', 'login', login, null, 401)
  await portal('customer', 'login', { ...login, code: used }, null, 401)
  const recovery = confirmation.result.recoveryCodes[0]
  const other = await portal('customer', 'login', { ...login, code: recovery })
  await portal('customer', 'login', { ...login, code: recovery }, null, 401)
  assert.equal((await portal('customer', 'view', null, other.cookie)).browsers.length, 2)
  await portal('customer', 'action', { action: 'browser-revoke', id: 'others' }, cookie)
  await portal('customer', 'view', null, other.cookie, 401)
})

const sign = (secret, raw) => createHmac('sha256', secret).update(raw).digest('hex')

test('Stripe verifies signed paid events and applies only complete refunds', async () => {
  const { call, manage, createApp } = fixture()
  const appId = await createApp('Stripe fixture')
  const secret = 'whsec_fixture_only_000'
  const row = (await manage('store-save', { provider:'Stripe', appId, name:'Stripe', product:'test-pro', currency:'USD', amountMinor:1200, days:30, limit:1, signingSecret:secret })).data.platform.stores[0]
  assert.ok(!JSON.stringify(row).includes(secret))
  const path = '/api/stores/' + row.id + '/events'
  const send = (event, expected = 200) => {
    const raw = JSON.stringify(event), time = Math.floor(Date.now() / 1000)
    return call(path, { raw, expected, signedHeaders: { 'Stripe-Signature':'t=' + time + ',v1=' + sign(secret, time + '.' + raw) } })
  }
  const checkout = status => ({ id:'evt_fixture', type:'checkout.session.completed', data:{ object: {
    mode:'payment', payment_status:status, payment_intent:'pi_fixture_1', amount_total:1200, currency:'usd',
    metadata:{ license_product:'test-pro', license_quantity:'1' },
  } } })
  await send(checkout('unpaid'))
  assert.equal((await call('/api/workspace')).data.licenses.length, 0)
  await send(checkout('paid'))
  await send(checkout('paid'))
  await send({ id:'evt_part',type:'charge.refunded',data:{object:{refunded:false,payment_intent:'pi_fixture_1'}} })
  assert.equal((await call('/api/workspace')).data.licenses[0].banned, false)
  await send({ id:'evt_full',type:'charge.refunded',data:{object:{refunded:true,payment_intent:'pi_fixture_1'}} })
  const state = (await call('/api/workspace')).data
  assert.equal(state.licenses.length, 1)
  assert.equal(state.licenses[0].banned, true)
})

test('SellAuth and Shoppex deliver stable license keys on signed retries', async () => {
  const { call, manage, createApp } = fixture()
  const appId = await createApp('Dynamic delivery')
  const secret = 'fixture-merchant-secret'
  const mapping = async provider => (await manage('store-save', {
    provider, appId, name:provider, providerAccount:'10001', product:'prod-1', variant:'var-1',
    currency:'USD', amountMinor:1200, days:30, limit:1, signingSecret:secret,
  })).data.platform.stores[0].id
  const sa = await mapping('SellAuth')
  const rawSellAuth = JSON.stringify({ event:'INVOICE.ITEM.DELIVER-DYNAMIC', unique_id:'sa-invoice', shop_id:10001,
    status:'completed', paid:'12.00', currency:'USD', item:{id:'line-1',product_id:'prod-1',variant_id:'var-1',quantity:1,total_price:'12.00'} })
  const sendSellAuth = () => call('/api/stores/' + sa + '/events', { raw:rawSellAuth, signedHeaders:{'X-Signature':sign(secret,rawSellAuth)} })
  assert.equal((await sendSellAuth()).text, (await sendSellAuth()).text)
  const sx = await mapping('Shoppex')
  const rawShoppex = JSON.stringify({ shop:{id:10001},invoice:{uniqid:'sx-invoice',status:'COMPLETED',currency:'USD'},
    product:{type:'DYNAMIC'},line_item:{id:'line-2',product_id:'prod-1',variant_id:'var-1',quantity:1,total:'12.00'} })
  const time = Math.floor(Date.now()/1000)
  const sendShoppex = () => call('/api/stores/' + sx + '/events', { raw:rawShoppex, signedHeaders:{
    'X-Shoppex-Delivery-Id':'delivery-1','X-Shoppex-Idempotency-Key':'delivery-1','X-Shoppex-Timestamp':String(time),
    'X-Shoppex-Signature-V2':'v1,t=' + time + ',h=' + sign(secret,'delivery-1.' + time + '.' + rawShoppex),
  } })
  assert.deepEqual((await sendShoppex()).data.dynamic_response.keys, (await sendShoppex()).data.dynamic_response.keys)
  assert.equal((await call('/api/workspace')).data.licenses.length, 2)
})

test('Telegram honors verified actor scope and does not execute a retried command twice', async () => {
  const { call, manage, createApp } = fixture()
  const appId = await createApp('Telegram fixture')
  const configured = await manage('bot-save', { provider:'Telegram', appId, name:'Fixture bot', token:'123456:fixtureonly000000000000000', users:'10001', channel:'10001', grants:['issue'] })
  const id = configured.result.id
  let webhookSecret
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url, options) => {
    assert.equal(new URL(url).hostname, 'api.telegram.org')
    if (url.endsWith('/setWebhook')) webhookSecret = JSON.parse(options.body).secret_token
    return Response.json({ ok:true, result:{ username:'fixture_bot' } })
  }
  try { await call('/api/bots/' + id + '/register', { body:{} }) }
  finally { globalThis.fetch = originalFetch }
  assert.ok(webhookSecret)
  const send = (sender, number, secret = webhookSecret, expected = 200) => call('/api/bots/' + id + '/updates', {
    email:null, signedHeaders:{'X-Telegram-Bot-Api-Secret-Token':secret}, expected,
    body:{update_id:number,message:{date:Math.floor(Date.now()/1000),text:'/create 30 1',from:{id:sender},chat:{id:10001,type:'private'}}},
  })
  await send(10001, 1, 'wrong-secret', 401)
  await send(10002, 2)
  assert.equal((await call('/api/workspace')).data.licenses.length, 0)
  assert.equal((await send(10001, 3)).method, 'sendMessage')
  assert.equal((await send(10001, 3)).ok, true)
  assert.equal((await call('/api/workspace')).data.licenses.length, 1)
})

test('Discord verifies the raw interaction and sends authorized results privately', async () => {
  const { call, manage, createApp } = fixture()
  const appId = await createApp('Discord fixture')
  const { privateKey, publicKey } = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])
  const client = '100000000000001', guild = '100000000000002', role = '100000000000003'
  const { result: { id } } = await manage('bot-save', { provider: 'Discord', appId, client, channel: guild, roles: role, grants: ['issue'],
    publicKey: Buffer.from(await crypto.subtle.exportKey('raw', publicKey)).toString('hex') })
  const send = async (body, expected = 200, tamper = false) => {
    const raw = JSON.stringify(body), time = String(Math.floor(Date.now() / 1000))
    const signature = Buffer.from(await crypto.subtle.sign('Ed25519', privateKey, Buffer.from(time + raw))).toString('hex')
    return call('/api/bots/' + id + '/updates', { email: null, raw: tamper ? raw + ' ' : raw, expected, signedHeaders: {
      'X-Signature-Timestamp': time, 'X-Signature-Ed25519': signature,
    } })
  }
  assert.equal((await send({ type: 1, application_id: client })).type, 1)
  const event = { type: 2, id: '100000000000004', application_id: client, guild_id: guild,
    member: { user: { id: '100000000000005' }, roles: [role] },
    data: { name: 'license', options: [{ name: 'action', value: 'create' }] } }
  await send(event, 401, true)
  await send({ ...event, guild_id: '100000000000006' })
  assert.equal((await call('/api/workspace')).data.licenses.length, 0)
  assert.equal((await send(event)).data.flags, 64)
  await send(event)
  assert.equal((await call('/api/workspace')).data.licenses.length, 1)
})

test('private protected files are attributed and support attachments stay in their thread', async () => {
  const { call, manage, createApp, issue, portal } = fixture()
  const appId = await createApp('Resources')
  const otherApp = await createApp('Other resources')
  const key = await issue(appId)
  await manage('customer-save', { appId, username: 'fixture', email: 'customer@example.test', password })
  const { cookie } = await portal('customer', 'login', { appId, username: 'fixture', password })
  const { data } = await manage('file-save', { appId, name: 'Asset', marked: true })
  const id = data.platform.files[0].id
  const contents = Buffer.from('original content')
  await call('/api/files/' + id + '/upload?name=original.bin&size=' + contents.length, { method: 'PUT', binary: contents })
  await manage('file-toggle', { id })
  await portal('customer', 'file/' + id, undefined, cookie, 403)
  await portal('customer', 'action', { action: 'redeem', key }, cookie)
  const download = await portal('customer', 'file/' + id, undefined, cookie)
  const archive = Buffer.from(await download.arrayBuffer())
  assert.equal(archive.readUInt32LE(), 0x04034b50)
  assert.ok(archive.includes(contents))
  const trace = download.headers.get('X-License-Trace')
  assert.ok(trace && archive.includes(trace))
  assert.equal((await call('/api/workspace')).data.platform.fileTraces[0].id, trace)
  const outsider = await call('/api/v1/sign-in', { email: null, body: { appId: otherApp, key: await issue(otherApp), deviceId: 'other-pc' } })
  await call('/api/v1/file', { email: null, token: outsider.token, body: { fileId: id }, expected: 403 })
  const thread = (await portal('customer', 'action', { action: 'support', subject: 'File question', message: 'Here is my screen.' }, cookie)).view.threads[0]
  const path = '/api/portal/customer/support/' + thread.id
  const png = Buffer.from('89504e470d0a1a0a11223344', 'hex')
  await call(path + '?name=screen.png&size=' + png.length, { email: null, cookie, method: 'PUT', binary: png })
  const { threads } = await portal('customer', 'view', undefined, cookie)
  const attachment = threads[0].messages.at(-1).attachment
  assert.ok(attachment.id)
  const retrieved = await call('/api/support/' + thread.id + '/' + attachment.id)
  assert.deepEqual(Buffer.from(await retrieved.arrayBuffer()), png)
  await call(path + '/' + attachment.id, { email: null, expected: 401 })
})

test('application messages, range precedence and license text overrides apply to program sessions', async () => {
  const { call, manage, issue, createApp } = fixture()
  const appId = await createApp('Rules fixture')
  await manage('app-messages', { id: appId, welcome: 'Welcome to {app}', blocked: '{device} is blocked' })
  const key = await issue(appId)
  await manage('rule-save', { appId, kind: 'IPv4 range', value: '192.0.2.0/24' })
  const login = { appId, key, deviceId: 'fixture PC' }
  assert.equal((await call('/api/v1/sign-in', { body: login, expected: 403 })).error, 'fixture PC is blocked')
  await manage('rule-save', { appId, kind: 'Device', value: 'fixture PC', decision: 'Allow' })
  const response = await manage('content-save', { appId, name: 'banner', value: 'Default', onSignIn: true })
  await manage('content-override', { id: response.data.platform.content[0].id, license: response.data.licenses[0].id.slice(0, 8), value: 'Custom' })
  const session = await call('/api/v1/sign-in', { body: login })
  assert.equal(session.message, 'Welcome to Rules fixture')
  assert.equal(session.content[0].value, 'Custom')
  await manage('app-delete', { id: appId, confirm: 'Rules fixture' }, 409)
  const empty = await createApp('Empty fixture')
  await manage('app-delete', { id: empty, confirm: 'wrong' }, 400)
  assert.ok(!(await manage('app-delete', { id: empty, confirm: 'Empty fixture' })).data.applications.some(app => app.id === empty))
})

test('Sell.app verifies the delivery and reconciles the current refund state without reissuing', async () => {
  const { call, manage, createApp } = fixture()
  const appId = await createApp('Sell.app fixture')
  const secret = 'fixture-webhook-secret'
  const { data } = await manage('store-save', { appId, provider: 'Sell.app', name: 'Fixture store', providerAccount: 'fixture',
    providerApiKey: 'fixture-api-token', signingSecret: secret, product: '77', variant: '91', currency: 'USD', amountMinor: 900, days: 30, limit: 1 })
  const mapping = data.platform.stores[0]
  const raw = JSON.stringify({ id: 'delivery-001', event: 'order.completed', data: { id: 1042 } })
  const timestamp = String(Math.floor(Date.now() / 1000))
  const webhookId = 'integration-event'
  const signed = createHmac('sha256', secret).update(webhookId + '.' + timestamp + '.' + raw).digest('base64')
  const send = () => call('/api/stores/' + mapping.id + '/events', { email: null, raw, signedHeaders: {
    'webhook-id': webhookId, 'webhook-timestamp': timestamp, 'webhook-signature': 'v1,' + signed,
  } })
  const transport = globalThis.fetch
  let refunded = 0
  globalThis.fetch = async (url, init) => {
    assert.equal(url, 'https://sell.app/api/v2/orders/1042')
    assert.equal(init.headers['X-STORE'], 'fixture')
    return Response.json({ data: { id: 1042, status: 'COMPLETED', totals: {
      currency: 'USD', refund_currency: 'USD', total_cents: 900, refunded_total_cents: refunded,
    }, line_items: [{ product_id: 77, product_variant_id: 91, quantity: 1, currency: 'USD', status: 'COMPLETED', total_cents: 900 }] } })
  }
  try {
    await send()
    await send()
    const order = (await call('/api/workspace')).data.platform.orders[0]
    assert.equal(order.delivery, 'Manual')
    const reconcile = () => call('/api/orders/' + order.id + '/reconcile', { body: {} })
    refunded = 450
    assert.equal((await reconcile()).refunded, false)
    refunded = 900
    assert.equal((await reconcile()).refunded, true)
    const current = (await call('/api/workspace')).data
    assert.equal(current.licenses.length, 1)
    assert.equal(current.licenses[0].banned, true)
    assert.equal(current.platform.orders[0].status, 'Refunded')
  } finally { globalThis.fetch = transport }
})
