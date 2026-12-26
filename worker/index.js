import { emptyWorkspace, sampleWorkspace, statusOf, DAY } from '../src/model.js'
import { HttpError, digest, equal, integer, json, mask, parseObject, randomToken, rateLimit, readBody, short } from './http.js'
import {
  acceptOrder, accessFor, appMessage, applyPolicy, authorize, clientContent, contextFor, createSession, getRecord, platformAction,
  portalAccount, portalAction, portalCredentials, portalView, prepareAction, prepareWorkspace,
  inRollout, recordRefusal, registerCustomer, sessionState, startPortalSession, workspaceView,
} from './platform.js'
import { deliverDue, enqueueEvent, hasDueWebhooks, prepareWebhook, webhookAction } from './webhooks.js'
import { consumeSecondFactor, portalSessionSummary, prepareSecurity, securityAction, verifySecondFactor } from './account.js'
import { applyBotUpdate, botAction, botResponse, prepareBot, readBotUpdate, synchronizeBot } from './bots.js'
import { prepareStore, providerOrder, reconcileRefund } from './providers.js'
import { attachmentResponse, boundedUpload, fileName, imageFormat, markedArchive } from './files.js'

const MAX_LICENCES = 10_000
const MAX_EVENTS = 500
const DAY_LIMIT = 3650

function newKey(pattern) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const slots = pattern.match(/#/g)?.length || 0
  if (slots < 24 || !/^[#A-Za-z0-9_-]{24,96}$/.test(pattern)) {
    throw new HttpError(400, 'Use at least 24 # symbols in a key pattern, with letters, numbers, dashes or underscores.')
  }
  const random = crypto.getRandomValues(new Uint8Array(slots))
  let index = 0
  return pattern.replaceAll('#', () => alphabet[random[index++] & 31])
}

function addEvent(data, type, appId, detail, time, licenseId = null, actor = null) {
  const event = { id: crypto.randomUUID(), type, appId, detail, time, licenseId, actor }
  data.events.unshift(event)
  enqueueEvent(data, event)
  data.events.length = Math.min(data.events.length, MAX_EVENTS)
}

async function readWorkspace(db, id) {
  const key = db.workspaceKey ? db.workspaceKey(id) : id
  const row = await db.prepare('SELECT revision, data FROM workspaces WHERE id = ?').bind(key).first()
  if (row) return { revision: row.revision, data: prepareWorkspace(JSON.parse(row.data)) }
  const data = prepareWorkspace(id === 'sample' ? sampleWorkspace() : emptyWorkspace())
  if (id === 'sample') {
    const now = Date.now()
    const active = data.licenses.filter(key => statusOf(key, now) === 'Active')
    data.platform.sessions = active.slice(0, 5).map((key, index) => ({
      id: 'demo-session-' + index, appId: key.appId, licenseId: key.id, deviceId: key.devices[0].id,
      country: ['US', 'CA', 'DE'][index % 3], ip: '192.0.2.' + (10 + index),
      createdAt: now - (index + 2) * 240_000, last: now - index * 33_000, endedAt: index === 4 ? now - 60_000 : null,
    }))
    data.platform.resets = active.slice(0, 2).map((key, index) => ({
      id: 'demo-reset-' + index, appId: key.appId, licenseId: key.id, deviceId: key.devices[0].id,
      status: index ? 'Rejected' : 'Waiting', createdAt: now - (index + 1) * 3_600_000,
    }))
  }
  return { revision: 0, data }
}

async function updateWorkspace(db, id, edit) {
  const key = db.workspaceKey ? db.workspaceKey(id) : id
  for (let tries = 0; tries < 8; tries++) {
    const { revision, data } = await readWorkspace(db, id)
    const result = edit(data)
    const serialized = JSON.stringify(data)
    if (serialized.length > 1_600_000) throw new HttpError(409, 'This workspace has reached its storage limit.')
    const update = await db.prepare(
      'INSERT INTO workspaces (id, revision, data) VALUES (?, 1, ?) ON CONFLICT(id) DO UPDATE SET revision = workspaces.revision + 1, data = excluded.data WHERE workspaces.revision = ?'
    ).bind(key, serialized, revision).run()
    if (update.meta.changes === 1) return { data, result }
  }
  throw new HttpError(409, 'Workspace changed during this request. Please retry.')
}

function findApp(data, id) {
  const app = data.applications.find(application => application.id === id)
  if (!app) throw new HttpError(404, 'Application not found.')
  return app
}

function manage(data, payload, actor = null) {
  const { action } = payload
  const now = Date.now()
  if (action === 'create-app' || action === 'edit-app') {
    const name = short(payload.name, 64)
    if (!name) throw new HttpError(400, 'Enter an application name.')
    const description = short(payload.description, 220)
    if (action === 'edit-app') {
      const app = findApp(data, payload.id)
      Object.assign(app, { name, description })
      addEvent(data, 'Application updated', app.id, app.name, now, null, actor)
      return
    }
    if (data.applications.length >= 500) throw new HttpError(409, 'This workspace has reached its application limit.')
    const colors = ['blue', 'violet', 'emerald']
    const app = { id: crypto.randomUUID(), name, description, color: colors[data.applications.length % colors.length], createdAt: now }
    data.applications.push(app)
    addEvent(data, 'Application created', app.id, app.name, now, null, actor)
    return
  }
  if (action === 'generate' || action === 'import') {
    const app = findApp(data, payload.appId)
    const days = integer(payload.days, 0, DAY_LIMIT, 'Duration in days')
    const duration = payload.units && days ? days * ({ hours: 3_600_000, days: DAY, weeks: 7 * DAY, months: 30 * DAY }[payload.units] || DAY) : days * DAY
    if (duration > DAY_LIMIT * DAY) throw new HttpError(400, 'License duration exceeds the limit.')
    const limit = integer(payload.limit, 1, 100, 'Device limit')
    const note = short(payload.note, 240)
    const existing = new Set(data.licenses.map(license => license.key))
    let candidates
    if (action === 'import') {
      candidates = typeof payload.keys === 'string' ? payload.keys.trim().split(/\s+/) : []
      if (!candidates.length || candidates.length > 1000 || candidates.some(key => !/^[A-Za-z0-9_-]{8,128}$/.test(key))) {
        throw new HttpError(400, 'Provide 1–1,000 keys, each 8–128 letters, numbers, dashes, or underscores.')
      }
    } else {
      const pattern = payload.format === 'custom' ? short(payload.pattern, 96) :
        payload.format === 'application' && app.keyPattern ? app.keyPattern : 'LIC-########-########-########'
      candidates = Array.from({ length: integer(payload.count, 1, 50, 'Quantity') }, () => newKey(pattern))
    }
    const keys = []
    for (const key of candidates) {
      if (existing.has(key)) continue
      existing.add(key)
      keys.push(key)
    }
    if (data.licenses.length + keys.length > MAX_LICENCES) throw new HttpError(409, 'This workspace has reached its license limit.')
    const source = action === 'import' ? 'imported' : actor === 'Signed store' ? 'store' : actor === 'Customer registration' ? 'trial' : 'generated'
    const added = keys.map(key => ({
      id: crypto.randomUUID(), key, appId: app.id, note, duration: duration || null, issuer: actor, source,
      limit, createdAt: now, activatedAt: null, expiresAt: null, banned: false, pausedAt: null, devices: [],
    }))
    data.licenses.unshift(...added)
    if (keys.length) addEvent(data, action === 'import' ? 'Licenses imported' : 'License issued', app.id, keys.length + (keys.length === 1 ? ' license' : ' licenses'), now, null, actor)
    return { keys, skipped: candidates.length - keys.length }
  }

  const license = data.licenses.find(item => item.id === payload.id)
  if (!license) throw new HttpError(404, 'License not found.')
  let event
  switch (action) {
    case 'edit-license':
      license.note = short(payload.note, 240)
      license.limit = integer(payload.limit, Math.max(1, license.devices.length), 100, 'Device limit')
      event = 'License edited'
      break
    case 'pause':
      if (!license.pausedAt) license.pausedAt = now
      event = 'License paused'
      break
    case 'resume':
      if (license.pausedAt && license.expiresAt) license.expiresAt += now - license.pausedAt
      license.pausedAt = null
      event = 'License resumed'
      break
    case 'ban':
    case 'unban':
      license.banned = action === 'ban'
      event = license.banned ? 'License banned' : 'License unbanned'
      break
    case 'reset':
      license.devices = []
      event = 'Devices reset'
      break
    case 'detach':
      license.devices = license.devices.filter(device => device.id !== payload.deviceId)
      event = 'Device removed'
      break
    case 'extend': {
      const extension = integer(payload.days, -DAY_LIMIT, DAY_LIMIT, 'Time adjustment in days') * DAY
      if (!license.duration) throw new HttpError(400, 'This is a lifetime license.')
      if (!extension) throw new HttpError(400, 'Enter a nonzero time adjustment.')
      if (!license.activatedAt) license.duration = Math.max(3_600_000, license.duration + extension)
      else license.expiresAt = (extension > 0 ? Math.max(license.pausedAt || now, license.expiresAt) : license.expiresAt) + extension
      event = extension > 0 ? 'License extended' : 'License time reduced'
      break
    }
    case 'delete':
      data.licenses = data.licenses.filter(item => item.id !== license.id)
      event = 'License deleted'
      break
    default:
      throw new HttpError(400, 'Unknown action.')
  }
  if (['ban', 'reset', 'pause', 'delete', 'detach'].includes(action)) {
    for (const session of data.platform.sessions) {
      if (session.licenseId === license.id && (action !== 'detach' || session.deviceId === payload.deviceId)) session.endedAt = now
    }
  }
  addEvent(data, event, license.appId, mask(license.key), now, license.id, actor)
}

function checkLicense(data, payload, activate) {
  const { appId, key } = payload
  const deviceId = short(payload.deviceId, 129)
  if (!deviceId || deviceId.length > 128) throw new HttpError(400, 'Provide a device ID of 1–128 characters.')
  const license = data.licenses.find(item => item.key === key && item.appId === appId)
  const app = findApp(data, appId)
  const context = { deviceId, version: short(payload.version, 32) }
  if (!license) throw new HttpError(403, appMessage(app, 'missing', 'License could not be verified.', context))
  const now = Date.now()
  const status = statusOf(license, now)
  if (['Banned', 'Expired', 'Paused'].includes(status)) throw new HttpError(403, appMessage(app, status.toLowerCase(), 'License is ' + status.toLowerCase() + '.', context))
  const device = license.devices.find(item => item.id === deviceId)
  if (!device && !activate) throw new HttpError(403, appMessage(app, 'activate', 'Activate this device first.', context))
  if (!device && license.devices.length >= license.limit) throw new HttpError(403, appMessage(app, 'deviceLimit', 'Device limit reached.', context))
  if (!license.activatedAt) {
    license.activatedAt = now
    license.expiresAt = license.duration ? now + license.duration : null
  }
  if (device) {
    device.last = now
  } else {
    license.devices.push({ id: deviceId, first: now, last: now })
    addEvent(data, 'Activation', license.appId, mask(license.key), now, license.id)
  }
  return { valid: true, expiresAt: license.expiresAt, deviceId }
}

async function readPayload(request) {
  return parseObject(await readBody(request))
}

const standardActions = new Set(['create-app', 'edit-app', 'generate', 'import', 'edit-license', 'pause', 'resume', 'ban', 'unban', 'reset', 'detach', 'extend', 'delete'])
const licenseGrants = {
  'create-app': 'apps', 'edit-app': 'apps', generate: 'issue', import: 'issue', 'edit-license': 'edit',
  pause: 'ban', resume: 'ban', ban: 'ban', unban: 'ban', reset: 'reset', detach: 'reset', extend: 'adjust', delete: 'delete',
}

function manageAuthorized(data, payload, access) {
  if (payload.action?.startsWith('bot-')) return botAction(data, payload, access)
  if (payload.action?.startsWith('webhook-')) return webhookAction(data, payload, access)
  if (payload.action === 'review-approve' || payload.action === 'review-reject') {
    if (access.role !== 'owner') throw new HttpError(403, 'Only the owner can decide assistant requests.')
    const review = getRecord(data.platform.reviews, payload.id, 'Review')
    if (review.state !== 'Pending' || review.expiresAt <= Date.now()) throw new HttpError(409, 'The request was decided or expired.')
    const requester = review.actor === access.email ? access : data.platform.members.find(member => member.email === review.actor && member.enabled)
    if (payload.action === 'review-approve' && !requester) throw new HttpError(403, 'The requester no longer has team access.')
    const result = payload.action === 'review-approve' ? manageAuthorized(data, review.command, requester) : {}
    review.state = payload.action === 'review-approve' ? 'Approved' : 'Rejected'
    review.decidedAt = Date.now()
    addEvent(data, 'Assistant review ' + review.state.toLowerCase(), review.appId, review.command.action, review.decidedAt, null, access.email)
    return result
  }
  if (payload.action === 'bulk') {
    if (!Array.isArray(payload.ids) || payload.ids.length < 1 || payload.ids.length > 50 || !['pause', 'resume', 'ban', 'unban', 'reset', 'extend', 'delete'].includes(payload.operation)) {
      throw new HttpError(400, 'Select 1–50 licenses and a supported action.')
    }
    for (const id of new Set(payload.ids)) manageAuthorized(data, { ...payload, action: payload.operation, id }, access)
    return { count: new Set(payload.ids).size }
  }
  if (!standardActions.has(payload.action)) return platformAction(data, payload, access, addEvent)
  let appId = payload.appId
  if (payload.action === 'create-app') appId = null
  else if (payload.action === 'edit-app') appId = getRecord(data.applications, payload.id, 'Application').id
  else if (!['generate', 'import'].includes(payload.action)) appId = getRecord(data.licenses, payload.id, 'License').appId
  authorize(access, appId, licenseGrants[payload.action])
  const result = manage(data, payload, access.email)
  if (['generate', 'import'].includes(payload.action) && access.role !== 'owner' && access.daily) {
    const day = Math.floor(Date.now() / DAY)
    const issued = (access.issueDay === day ? access.issuedToday : 0) + result.keys.length
    if (issued > access.daily) throw new HttpError(409, 'Your daily license issuance quota has been reached.')
    Object.assign(access, { issueDay: day, issuedToday: issued })
  }
  return result
}

async function botRoute(request, env, url, id, operation) {
  if (request.method !== 'POST') throw new HttpError(405, 'Use POST.')
  await rateLimit(env.DB, request, 'bot:' + operation, 120)
  const { data } = await readWorkspace(env.DB, 'live')
  const bot = getRecord(data.platform.bots, id, 'Bot')
  if (operation === 'updates') {
    if (!bot.enabled) throw new HttpError(403, 'Connection is disabled.')
    const event = await readBotUpdate(request, bot)
    if (!event) return botResponse(bot, null, {})
    const { result } = await updateWorkspace(env.DB, 'live', current => applyBotUpdate(current, bot, event, manageAuthorized))
    return botResponse(bot, event, result)
  }
  sameOrigin(request, url)
  const access = accessFor(data, request, env)
  if (access.role !== 'owner') throw new HttpError(403, 'Only the owner can change bot connections.')
  const result = await synchronizeBot(env, bot, url.origin, operation)
  const { data: updated } = await updateWorkspace(env.DB, 'live', current => {
    const record = getRecord(current.platform.bots, id, 'Bot')
    if (record.botSecretHash !== bot.botSecretHash) throw new HttpError(409, 'The bot connection changed.')
    Object.assign(record, result, { checkedAt: Date.now() })
    if (operation === 'disconnect') record.enabled = false
    addEvent(current, 'Bot connection ' + operation, bot.appId, bot.name, Date.now(), null, access.email)
  })
  return json({ data: workspaceView(updated, access), result })
}

const mcpTools = [
  {
    name: 'process_due_webhooks', description: 'Owner-only delivery worker for already-configured webhooks. Sends only queued events whose retry time has arrived.',
    inputSchema: { type: 'object', properties: { dryRun: { type: 'boolean', description: 'Check for due work without sending any requests.' } }, additionalProperties: false },
  },
  {
    name: 'licensing_summary', description: 'Read counts for an authorized application, without customer records or license keys.',
    annotations: { readOnlyHint: true },
    inputSchema: { type: 'object', properties: { appId: { type: 'string' } }, required: ['appId'], additionalProperties: false },
  },
  {
    name: 'request_license_action', description: 'Queue a licensing change for explicit owner review. Does not execute the change.',
    inputSchema: { type: 'object', properties: {
      appId: { type: 'string' }, action: { enum: ['generate', 'extend', 'pause', 'reset', 'ban'] }, licenseId: { type: 'string' },
      days: { type: 'integer', minimum: 0, maximum: DAY_LIMIT }, quantity: { type: 'integer', minimum: 1, maximum: 50 },
      deviceLimit: { type: 'integer', minimum: 1, maximum: 100 },
    }, required: ['appId', 'action'], additionalProperties: false },
  },
]

async function mcpRoute(request, env) {
  if (request.method !== 'POST') throw new HttpError(405, 'Use POST.')
  await rateLimit(env.DB, request, 'mcp', 80)
  const rpc = await readPayload(request)
  const reply = result => json({ jsonrpc: '2.0', id: rpc.id ?? null, result })
  const failure = (code, message) => json({ jsonrpc: '2.0', id: rpc.id ?? null, error: { code, message } })
  if (rpc.jsonrpc !== '2.0') return failure(-32600, 'Invalid JSON-RPC request.')
  if (rpc.method === 'server/discover') return reply({ supportedVersions: ['2026-07-28'], capabilities: { tools: {} } })
  if (rpc.method === 'tools/list') return reply({ tools: mcpTools })
  if (rpc.method !== 'tools/call') return failure(-32601, 'Unknown method.')
  const output = (record, isError = false) => reply({ isError, content: [{ type: 'text', text: JSON.stringify(record) }] })
  try {
    const args = rpc.params?.arguments ?? {}
    const name = rpc.params?.name
    const { data } = await readWorkspace(env.DB, 'live')
    const access = accessFor(data, request, env)
    if (name === 'process_due_webhooks') {
      if (access.role !== 'owner') throw new HttpError(403, 'Only the owner can run the webhook worker.')
      if (args.dryRun === true) return output({ due: hasDueWebhooks(data) })
      return output({ processed: await deliverDue(env, readWorkspace, updateWorkspace) })
    }
    const app = findApp(data, args.appId)
    authorize(access, app.id, name === 'request_license_action' ? licenseGrants[args.action] || true : false)
    if (name === 'licensing_summary') {
      const keys = data.licenses.filter(item => item.appId === app.id)
      return output({ app: app.name, appId: app.id, licenses: keys.length, active: keys.filter(item => statusOf(item) === 'Active').length,
        online: data.platform.sessions.filter(item => item.appId === app.id && sessionState(data, item) === 'Live').length })
    }
    if (name !== 'request_license_action' || !['generate', 'extend', 'pause', 'reset', 'ban'].includes(args.action)) {
      throw new HttpError(400, 'Unknown or unsupported tool action.')
    }
    let command
    if (args.action === 'generate') command = {
      action: 'generate', appId: app.id, days: integer(args.days ?? 30, 0, DAY_LIMIT, 'Duration'),
      count: integer(args.quantity ?? 1, 1, 50, 'Quantity'), limit: integer(args.deviceLimit ?? 1, 1, 100, 'Device limit'),
    }
    else {
      const license = getRecord(data.licenses, args.licenseId, 'License')
      if (license.appId !== app.id) throw new HttpError(403, 'The license is outside the selected application.')
      command = { action: args.action, id: license.id, ...(args.action === 'extend' ? { days: integer(args.days ?? 30, 1, DAY_LIMIT, 'Days') } : {}) }
    }
    const { result } = await updateWorkspace(env.DB, 'live', current => {
      const actor = accessFor(current, request, env)
      authorize(actor, app.id, licenseGrants[command.action])
      const now = Date.now()
      const list = current.platform.reviews
      if (list.length >= 250) {
        const index = list.findLastIndex(item => item.state !== 'Pending' || item.expiresAt <= now)
        if (index < 0) throw new HttpError(409, 'The owner review queue is full.')
        list.splice(index, 1)
      }
      const review = { id: crypto.randomUUID(), appId: app.id, actor: actor.email, command, state: 'Pending', createdAt: now, expiresAt: now + 20 * 60_000 }
      list.unshift(review)
      addEvent(current, 'Assistant review requested', app.id, command.action, now, null, actor.email)
      return review
    })
    return output({ reviewId: result.id, state: result.state, expiresAt: result.expiresAt })
  } catch (error) {
    return output({ error: error instanceof HttpError ? error.message : 'The tool request failed.' }, true)
  }
}

const portalCookie = (env, kind, value, age) => ({
  'Set-Cookie': 'lc_' + kind + '=' + value + '; Path=' + (env.API_PREFIX || '/api') + '/portal/' + kind + '; Secure; HttpOnly; SameSite=Lax; Max-Age=' + age,
})

function requestToken(request) {
  return request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/i)?.[1] || ''
}

function sameOrigin(request, url) {
  if (request.headers.get('origin') !== url.origin) throw new HttpError(403, 'Open the console or portal to make this change.')
}

async function downloadRelease(env, release) {
  const object = env.BUCKET && release.storageKey && await env.BUCKET.get(release.storageKey)
  if (!object) throw new HttpError(404, 'Release ZIP not found.')
  await updateWorkspace(env.DB, 'live', current => {
    const record = current.platform.releases.find(item => item.id === release.id)
    if (record) record.downloads = (record.downloads || 0) + 1
  })
  return new Response(object.body, { headers: {
    'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="release-' + release.version + '.zip"',
    'Content-Length': String(object.size), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
  } })
}

async function protectedDownload(env, file, appId, ownerRef) {
  if (file.appId !== appId || !file.enabled || !file.storageKey) throw new HttpError(403, 'This file is unavailable to your account.')
  const object = await env.BUCKET?.get(file.storageKey)
  if (!object) throw new HttpError(404, 'Protected file not found.')
  const trace = file.marked ? crypto.randomUUID() : null
  await updateWorkspace(env.DB, 'live', current => {
    const entry = getRecord(current.platform.files, file.id, 'Protected file')
    if (!entry.enabled || entry.storageKey !== file.storageKey) throw new HttpError(409, 'The file has changed. Refresh and retry.')
    entry.downloads += 1
    if (trace) {
      current.platform.fileTraces.unshift({ id: trace, appId, fileId: file.id, ownerRef, createdAt: Date.now() })
      current.platform.fileTraces = current.platform.fileTraces.slice(0, 1000)
    }
  })
  if (!trace) return attachmentResponse(object.body, file.filename)
  return attachmentResponse(markedArchive(file.filename, await object.arrayBuffer(), trace, appId),
    file.filename + '.zip', 'application/zip', { 'X-License-Trace': trace })
}

async function uploadProtected(request, url, env, id) {
  sameOrigin(request, url)
  await rateLimit(env.DB, request, 'file-upload', 15)
  if (!env.BUCKET) throw new HttpError(503, 'Protected file storage is unavailable.')
  const { data } = await readWorkspace(env.DB, 'live')
  const record = getRecord(data.platform.files, id, 'Protected file')
  authorize(accessFor(data, request, env), record.appId, 'content')
  const filename = fileName(url.searchParams.get('name'))
  const bytes = await boundedUpload(request, url.searchParams.get('size'), env.UPLOAD_MAX_BYTES || 10 * 1024 * 1024)
  const objectKey = 'protected/' + record.appId + '/' + id + '/' + crypto.randomUUID()
  await env.BUCKET.put(objectKey, bytes)
  try {
    const { result: previous } = await updateWorkspace(env.DB, 'live', current => {
      const file = getRecord(current.platform.files, id, 'Protected file')
      const access = accessFor(current, request, env)
      authorize(access, file.appId, 'content')
      const old = file.storageKey
      Object.assign(file, { storageKey: objectKey, filename, fileSize: bytes.length })
      addEvent(current, 'Protected file uploaded', file.appId, file.name, Date.now(), null, access.email)
      return old
    })
    if (previous) await env.BUCKET.delete(previous).catch(() => {})
  } catch (error) {
    await env.BUCKET.delete(objectKey).catch(() => {})
    throw error
  }
  return json({ uploaded: true })
}

async function supportAttachment(request, url, env, threadId, attachmentId, cookieHash = null) {
  if (!env.BUCKET) throw new HttpError(503, 'Attachment storage is unavailable.')
  await rateLimit(env.DB, request, 'support-attachment', 50)
  const resolve = data => {
    const thread = getRecord(data.platform.threads, threadId, 'Conversation')
    if (cookieHash) {
      if (portalAccount(data, 'customer', cookieHash).id !== thread.accountId) throw new HttpError(403, 'This conversation is private.')
    } else authorize(accessFor(data, request, env), thread.appId, request.method === 'PUT' ? 'support' : false)
    return thread
  }
  const { data } = await readWorkspace(env.DB, 'live')
  const thread = resolve(data)
  const path = 'support/' + thread.appId + '/' + threadId + '/'
  if (request.method === 'GET' && attachmentId) {
    const attachment = thread.messages.find(message => message.attachment?.id === attachmentId)?.attachment
    if (!attachment) throw new HttpError(404, 'Attachment not found.')
    const object = await env.BUCKET.get(path + attachmentId)
    if (!object) throw new HttpError(404, 'Attachment not found.')
    return attachmentResponse(object.body, attachment.name, attachment.type)
  }
  if (request.method !== 'PUT' || attachmentId) throw new HttpError(405, 'Use PUT to upload a picture.')
  sameOrigin(request, url)
  const bytes = await boundedUpload(request, url.searchParams.get('size'), env.UPLOAD_MAX_BYTES || 5 * 1024 * 1024)
  const attachment = { id: crypto.randomUUID(), name: fileName(url.searchParams.get('name')), type: imageFormat(bytes), size: bytes.length }
  await env.BUCKET.put(path + attachment.id, bytes)
  try {
    await updateWorkspace(env.DB, 'live', current => {
      const conversation = resolve(current)
      if (conversation.messages.length >= 200) throw new HttpError(409, 'This conversation is full.')
      conversation.messages.push({ actor: cookieHash ? 'Customer' : 'Support', attachment, time: Date.now() })
    })
  } catch (error) {
    await env.BUCKET.delete(path + attachment.id).catch(() => {})
    throw error
  }
  return json({ uploaded: true })
}

async function portalRoute(request, env, url, kind, operation) {
  const method = request.method
  if (method === 'POST') sameOrigin(request, url)
  await rateLimit(env.DB, request, 'portal:' + kind + ':' + operation.split('/')[0], ['register', 'login'].includes(operation) ? 10 : 90)
  if (operation === 'register' && kind === 'customer' && method === 'POST') {
    const raw = await readPayload(request)
    const { data } = await readWorkspace(env.DB, 'live')
    const app = findApp(data, raw.appId)
    if (!app.registration || app.disabled) throw new HttpError(403, 'Registration is unavailable for this application.')
    const payload = await prepareAction({ ...raw, action: 'customer-save' })
    const ipHash = await digest((request.headers.get('CF-Connecting-IP') || 'local') + ':' + app.id)
    await updateWorkspace(env.DB, 'live', current => registerCustomer(current, payload, ipHash, manage, addEvent))
    return json({ registered: true }, 201)
  }
  if (operation === 'login' && method === 'POST') {
    const payload = await readPayload(request)
    const { data } = await readWorkspace(env.DB, 'live')
    const account = await portalCredentials(data, kind, payload)
    const proof = await verifySecondFactor(env, account, payload.code)
    const token = randomToken()
    const tokenHash = await digest(token)
    await updateWorkspace(env.DB, 'live', current => {
      const record = getRecord(kind === 'customer' ? current.platform.customers : current.platform.resellers, account.id)
      consumeSecondFactor(record, proof)
      startPortalSession(current, kind, account, tokenHash, {
        label: short(request.headers.get('user-agent'), 100),
        country: short(request.cf?.country, 2),
      })
    })
    return json({ signedIn: true }, 200, portalCookie(env, kind, token, 28800))
  }
  const token = request.headers.get('Cookie')?.split(/;\s*/).find(cookie => cookie.startsWith('lc_' + kind + '='))?.split('=')[1]
  if (!token || !/^[a-f0-9]{64}$/.test(token)) throw new HttpError(401, 'Sign in to the portal.')
  const tokenHash = await digest(token)
  const supportMatch = operation.match(/^support\/([a-z0-9-]+)(?:\/([a-z0-9-]+))?$/)
  if (supportMatch && kind === 'customer') return supportAttachment(request, url, env, supportMatch[1], supportMatch[2], tokenHash)
  if (operation.startsWith('file/') && kind === 'customer' && method === 'GET') {
    const { data } = await readWorkspace(env.DB, 'live')
    const account = portalAccount(data, kind, tokenHash)
    const app = findApp(data, account.appId)
    if (app.disabled || !data.licenses.some(key => key.customerId === account.id && key.appId === app.id && statusOf(key) === 'Active')) {
      throw new HttpError(403, 'An active license is required.')
    }
    return protectedDownload(env, getRecord(data.platform.files, operation.slice(5), 'Protected file'), app.id, account.id)
  }
  if (operation === 'logout' && method === 'POST') {
    await updateWorkspace(env.DB, 'live', data => {
      data.platform.portalSessions = data.platform.portalSessions.filter(session => session.tokenHash !== tokenHash)
    })
    return json({ signedIn: false }, 200, portalCookie(env, kind, '', 0))
  }
  if (operation === 'view' && method === 'GET') {
    const { data } = await readWorkspace(env.DB, 'live')
    const account = portalAccount(data, kind, tokenHash)
    return json({ ...portalView(data, kind, account), browsers: portalSessionSummary(data, account, kind, tokenHash) })
  }
  if (operation.startsWith('download/') && kind === 'customer' && method === 'GET') {
    const id = operation.slice('download/'.length)
    const { data } = await readWorkspace(env.DB, 'live')
    const account = portalAccount(data, kind, tokenHash)
    const release = getRecord(data.platform.releases, id, 'Release')
    const app = findApp(data, account.appId)
    if (app.disabled || release.appId !== account.appId || release.status !== 'Published' || !inRollout(release, account.id)
      || !data.licenses.some(license => license.customerId === account.id && license.appId === account.appId && statusOf(license) === 'Active')) {
      throw new HttpError(403, 'This release is unavailable to your account.')
    }
    return downloadRelease(env, release)
  }
  if (operation === 'action' && method === 'POST') {
    const payload = await readPayload(request)
    const security = ['totp-start', 'totp-confirm', 'totp-disable', 'password-change', 'account-delete', 'browser-revoke', 'preferences'].includes(payload.action)
    let proof
    if (security) {
      const { data } = await readWorkspace(env.DB, 'live')
      proof = await prepareSecurity(payload.action, env, payload, portalAccount(data, kind, tokenHash))
    }
    if (payload.action === 'redeem-addon') payload.keyHash = await digest(short(payload.key, 128))
    const { data, result } = await updateWorkspace(env.DB, 'live', current => {
      const account = portalAccount(current, kind, tokenHash)
      if (security) return securityAction(current, kind, account, tokenHash, payload.action, payload, proof)
      return portalAction(current, kind, account, payload, manage, addEvent)
    })
    if (payload.action === 'account-delete') return json({ view: null, result }, 200, portalCookie(env, kind, '', 0))
    const account = portalAccount(data, kind, tokenHash)
    return json({ view: { ...portalView(data, kind, account), browsers: portalSessionSummary(data, account, kind, tokenHash) }, result })
  }
  throw new HttpError(404, 'Portal endpoint not found.')
}

async function uploadRelease(request, url, env, id) {
  if (!env.BUCKET) throw new HttpError(503, 'Release file storage is unavailable.')
  sameOrigin(request, url)
  await rateLimit(env.DB, request, 'upload', 12)
  const { data } = await readWorkspace(env.DB, 'live')
  const access = accessFor(data, request, env)
  const release = getRecord(data.platform.releases, id, 'Release')
  authorize(access, release.appId, 'releases')
  if (release.status !== 'Draft') throw new HttpError(409, 'Only drafts accept ZIP uploads.')
  const size = integer(request.headers.get('Content-Length') || url.searchParams.get('size'), 4, env.UPLOAD_MAX_BYTES || 95 * 1024 * 1024, 'ZIP size in bytes')
  if (!request.body || request.headers.get('Content-Type') !== 'application/zip') throw new HttpError(415, 'Send a ZIP file.')
  const expected = [0x50, 0x4b, 0x03, 0x04]
  const fixed = typeof FixedLengthStream === 'function' ? new FixedLengthStream(size) : new TransformStream()
  const reader = request.body.getReader()
  const writer = fixed.writable.getWriter()
  async function writeZip() {
    let checked = 0
    let received = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      received += value.byteLength
      if (received > size) throw new HttpError(413, 'Upload exceeds its declared size.')
      for (let i = 0; i < value.length && checked < expected.length; i++, checked++) {
        if (value[i] !== expected[checked]) throw new HttpError(415, 'The uploaded data is not a ZIP archive.')
      }
      await writer.write(value)
    }
    if (received !== size || checked !== expected.length) throw new HttpError(400, 'Upload size did not match.')
    await writer.close()
  }
  const key = 'releases/' + release.appId + '/' + release.id + '/' + crypto.randomUUID()
  try {
    await Promise.all([writeZip(), env.BUCKET.put(key, fixed.readable)])
    const { result: previous } = await updateWorkspace(env.DB, 'live', current => {
      const record = getRecord(current.platform.releases, id, 'Release')
      authorize(accessFor(current, request, env), record.appId, 'releases')
      if (record.status !== 'Draft') throw new HttpError(409, 'This release is no longer a draft.')
      const oldKey = record.storageKey
      Object.assign(record, { storageKey: key, fileSize: size })
      addEvent(current, 'Release ZIP uploaded', record.appId, record.version, Date.now(), null, access.email)
      return oldKey
    })
    if (previous) await env.BUCKET.delete(previous).catch(() => {})
  } catch (error) {
    await Promise.allSettled([reader.cancel(), writer.abort()])
    await env.BUCKET.delete(key).catch(() => {})
    if (error instanceof HttpError) throw error
    throw new HttpError(400, 'ZIP upload failed. Check the format and retry.')
  }
  return json({ uploaded: true })
}

function requireAppCredential(app, suppliedHash, workspace) {
  if (workspace === 'sample' && !app.secretHash) throw new HttpError(401, 'Generate an application secret in Sandbox settings first.')
  if (app.secretHash && !equal(app.secretHash, suppliedHash)) throw new HttpError(401, 'Application credential was not accepted.')
}

async function clientRoute(request, env, operation, workspace) {
  if (request.method !== 'POST') throw new HttpError(405, 'Use POST.')
  await rateLimit(env.DB, request, 'client:' + operation, operation === 'sign-in' ? 30 : 120)
  const payload = ['sign-in', 'download', 'file'].includes(operation) ? await readPayload(request) : {}
  const requestSecret = requestToken(request)
  const providedHash = requestSecret ? await digest(requestSecret) : ''
  if (operation === 'sign-in') {
    const context = contextFor(request, payload, env)
    const token = randomToken()
    const sessionHash = await digest(token)
    const account = payload.username ? await portalCredentials((await readWorkspace(env.DB, workspace)).data, 'customer', payload) : null
    const proof = account ? await verifySecondFactor(env, account, payload.code) : null
    const { result } = await updateWorkspace(env.DB, workspace, data => {
      const app = findApp(data, payload.appId)
      requireAppCredential(app, providedHash, workspace)
      try {
        applyPolicy(data, app, context, payload.version)
        if (account) {
          const current = getRecord(data.platform.customers, account.id, 'Customer')
          if (!current.enabled || !equal(current.passwordHash, account.passwordHash)) throw new HttpError(403, 'Customer access has changed.')
          consumeSecondFactor(current, proof)
        }
        const entitled = account ? data.licenses.filter(item => item.appId === app.id && item.customerId === account.id && statusOf(item) === 'Active') : []
        const key = account ? (entitled.find(item => item.devices.some(device => device.id === context.deviceId)) ||
          entitled.find(item => item.devices.length < item.limit))?.key : payload.key
        const validation = checkLicense(data, { ...payload, key }, true)
        const license = data.licenses.find(item => item.appId === app.id && item.key === key)
        createSession(data, license, context, sessionHash, short(payload.version, 32))
        const content = clientContent(data, app.id, license, true)
        return { ...validation, token, heartbeatAfter: 30, content, message: appMessage(app, 'welcome', '', { ...context, version: short(payload.version, 32) }) }
      } catch (error) {
        if (!(error instanceof HttpError) || error.status !== 403) throw error
        recordRefusal(data, app.id, context, error.message)
        return { valid: false, error: error.message }
      }
    })
    return json(result, result.valid ? 200 : 403)
  }
  if (!providedHash) throw new HttpError(401, 'A program session token is required.')
  if (operation === 'download' || operation === 'file') {
    const { data } = await readWorkspace(env.DB, 'live')
    const session = data.platform.sessions.find(item => equal(item.tokenHash, providedHash))
    if (!session || sessionState(data, session) !== 'Live') throw new HttpError(403, appMessage(data.applications.find(item => item.id === session?.appId), 'sessionEnded', 'Session ended. Sign in again.', session))
    const app = findApp(data, session.appId)
    applyPolicy(data, app, contextFor(request, session, env), session.version, { allowUpdate: operation === 'download' })
    if (operation === 'file') return protectedDownload(env, getRecord(data.platform.files, payload.fileId, 'Protected file'), app.id, session.customerId || session.licenseId)
    const release = getRecord(data.platform.releases, payload.releaseId, 'Release')
    if (release.appId !== app.id || release.status !== 'Published' || !inRollout(release, session.deviceId)) {
      throw new HttpError(403, 'This release is unavailable to your session.')
    }
    return downloadRelease(env, release)
  }
  const { result } = await updateWorkspace(env.DB, workspace, data => {
    const session = data.platform.sessions.find(item => equal(item.tokenHash, providedHash))
    if (!session || sessionState(data, session) !== 'Live') throw new HttpError(403, appMessage(data.applications.find(item => item.id === session?.appId), 'sessionEnded', 'Session ended. Sign in again.', session))
    const app = findApp(data, session.appId)
    applyPolicy(data, app, contextFor(request, session, env), session.version)
    if (operation === 'end') session.endedAt = Date.now()
    else session.last = Date.now()
    const license = getRecord(data.licenses, session.licenseId, 'License')
    if (operation === 'content') {
      const addons = session.customerId ? data.platform.entitlements.filter(item => item.appId === app.id
        && item.accountId === session.customerId && (!item.expiresAt || item.expiresAt > Date.now()))
        .map(item => data.platform.addons.find(addon => addon.id === item.addonId && addon.enabled)?.name).filter(Boolean) : []
      return {
        valid: true, content: clientContent(data, app.id, license), addons,
        releases: data.platform.releases.filter(item => item.appId === app.id && item.status === 'Published' && inRollout(item, session.deviceId))
          .map(({ id, version, channel, notes, required }) => ({ id, version, channel, notes, required })),
        files: data.platform.files.filter(item => item.appId === app.id && item.enabled)
          .map(({ id, name, filename, fileSize, marked }) => ({ id, name, filename, fileSize, marked })),
      }
    }
    return { valid: operation !== 'end', expiresAt: license.expiresAt }
  })
  return json(result)
}

async function storeRoute(request, env, id) {
  if (request.method !== 'POST') throw new HttpError(405, 'Use POST.')
  await rateLimit(env.DB, request, 'signed-store', 60)
  const raw = await readBody(request)
  const { data } = await readWorkspace(env.DB, 'live')
  const store = getRecord(data.platform.stores, id, 'Store')
  if (store.provider && store.provider !== 'Custom') {
    const event = await providerOrder(store, request.headers, raw, env)
    if (!event) return json({ received: true })
    const { result } = await updateWorkspace(env.DB, 'live', current => {
      const selected = getRecord(current.platform.stores, id, 'Store')
      if (selected.signingVault !== store.signingVault) throw new HttpError(403, 'The signing configuration changed.')
      return acceptOrder(current, selected, event, manage, addEvent)
    })
    if (event.delivery === 'SellAuth' || event.delivery === 'Shoppex') {
      if (!result.keys?.length) throw new HttpError(409, 'This order does not have deliverable keys.')
      if (event.delivery === 'SellAuth') return new Response(result.keys.join('\n'), { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } })
      return json({ data: { service_text: result.keys.join('\n'), dynamic_response: { keys: result.keys }, deliveryType: 'DYNAMIC', count: result.keys.length } })
    }
    return json({ received: true, status: result.status, duplicate: !!result.duplicate })
  }
  const payload = parseObject(raw)
  const { event, signature, timestamp } = payload
  if (typeof event !== 'string' || event.length > 6000 || !/^[a-f0-9]{128}$/i.test(signature || '')
    || !Number.isInteger(timestamp) || Math.abs(Date.now() / 1000 - timestamp) > 300) throw new HttpError(400, 'Invalid signed event envelope.')
  const bytes = value => Uint8Array.from(value.match(/../g), pair => parseInt(pair, 16))
  const publicKey = await crypto.subtle.importKey('raw', bytes(store.publicKey), 'Ed25519', false, ['verify'])
  const valid = await crypto.subtle.verify('Ed25519', publicKey, bytes(signature), new TextEncoder().encode(id + '.' + timestamp + '.' + event))
  if (!valid) throw new HttpError(403, 'Order signature was not accepted.')
  let decoded
  try { decoded = JSON.parse(event) } catch { throw new HttpError(400, 'Invalid order data.') }
  if (!decoded || typeof decoded !== 'object' || Array.isArray(decoded)) throw new HttpError(400, 'Invalid order data.')
  const { result } = await updateWorkspace(env.DB, 'live', current => {
    const selected = getRecord(current.platform.stores, id, 'Store')
    if (selected.publicKey !== store.publicKey) throw new HttpError(403, 'The signing configuration changed.')
    return acceptOrder(current, selected, decoded, manage, addEvent)
  })
  return json(result)
}

async function checkOrderRefund(request, env, url, id) {
  if (request.method !== 'POST') throw new HttpError(405, 'Use POST.')
  sameOrigin(request, url)
  await rateLimit(env.DB, request, 'store-reconcile', 12)
  const { data } = await readWorkspace(env.DB, 'live')
  const access = accessFor(data, request, env)
  if (access.role !== 'owner') throw new HttpError(403, 'Only the owner can reconcile orders.')
  const order = getRecord(data.platform.orders, id, 'Order')
  const store = getRecord(data.platform.stores, order.storeId, 'Store')
  if (order.status === 'Refunded') return json({ refunded: true })
  if (!await reconcileRefund(store, order, env)) return json({ refunded: false })
  const parentId = order.parentId || order.orderId
  await updateWorkspace(env.DB, 'live', current => {
    const currentStore = getRecord(current.platform.stores, store.id, 'Store')
    if (currentStore.apiVault !== store.apiVault) throw new HttpError(409, 'The store configuration changed. Refresh and retry.')
    acceptOrder(current, currentStore, { type: 'refund', eventId: 'provider-refund:' + order.id, orderId: parentId, parentId }, manage, addEvent)
  })
  return json({ refunded: true })
}

async function developerRoute(request, env, resource) {
  if (request.method !== 'GET') throw new HttpError(405, 'Use GET.')
  await rateLimit(env.DB, request, 'developer', 120)
  const token = requestToken(request)
  if (!token) throw new HttpError(401, 'A developer bearer credential is required.')
  const tokenHash = await digest(token)
  const { data } = await readWorkspace(env.DB, 'live')
  const credential = data.platform.credentials.find(item => item.enabled && equal(item.secretHash, tokenHash))
  if (!credential) throw new HttpError(403, 'Credential was not accepted.')
  const appId = credential.appId
  const view = workspaceView(data, { role: 'viewer', apps: [appId] })
  return json({
    resource, items: {
      applications: view.applications, licenses: view.licenses,
      customers: view.platform.customers.map(({ id, username, enabled }) => ({ id, username, enabled })),
      sessions: view.platform.sessions.map(({ id, createdAt, last, endedAt }) => ({ id, createdAt, last, endedAt })),
      activity: view.events,
    }[resource],
  })
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url)
    const { pathname } = url
    const { method } = request

    try {
      if (pathname === '/mcp') return await mcpRoute(request, env)
      const workspace = url.searchParams.get('workspace') === 'sample' ? 'sample' : 'live'
      const portalMatch = pathname.match(/^\/api\/portal\/(customer|reseller)\/(login|register|logout|view|action|download\/[a-z0-9-]+|file\/[a-z0-9-]+|support\/[a-z0-9-]+(?:\/[a-z0-9-]+)?)$/)
      if (portalMatch) return await portalRoute(request, env, url, portalMatch[1], portalMatch[2])
      const releaseMatch = pathname.match(/^\/api\/releases\/([a-z0-9-]+)\/upload$/)
      if (releaseMatch && method === 'PUT') return await uploadRelease(request, url, env, releaseMatch[1])
      const fileMatch = pathname.match(/^\/api\/files\/([a-z0-9-]+)\/upload$/)
      if (fileMatch && method === 'PUT') return await uploadProtected(request, url, env, fileMatch[1])
      const supportMatch = pathname.match(/^\/api\/support\/([a-z0-9-]+)(?:\/([a-z0-9-]+))?$/)
      if (supportMatch) return await supportAttachment(request, url, env, supportMatch[1], supportMatch[2])
      const clientMatch = pathname.match(/^\/api\/(sandbox\/)?v1\/(sign-in|heartbeat|end|content|download|file)$/)
      if (clientMatch) {
        const [, sandbox, operation] = clientMatch
        if (sandbox && ['download', 'file'].includes(operation)) throw new HttpError(404, 'File downloads are available in Live.')
        return await clientRoute(request, env, operation, sandbox ? 'sample' : 'live')
      }
      const developerMatch = pathname.match(/^\/api\/developer\/(applications|licenses|customers|sessions|activity)$/)
      if (developerMatch) return await developerRoute(request, env, developerMatch[1])
      const storeMatch = pathname.match(/^\/api\/stores\/([a-z0-9-]+)\/events$/)
      if (storeMatch) return await storeRoute(request, env, storeMatch[1])
      const orderMatch = pathname.match(/^\/api\/orders\/([a-z0-9-]+)\/reconcile$/)
      if (orderMatch) return await checkOrderRefund(request, env, url, orderMatch[1])
      const botMatch = pathname.match(/^\/api\/bots\/([a-z0-9-]+)\/(updates|register|disconnect|status)$/)
      if (botMatch) return await botRoute(request, env, url, botMatch[1], botMatch[2])

      const legacyMatch = pathname.match(/^\/api\/(sandbox\/)?(activate|check)$/)
      if (legacyMatch) {
        if (method !== 'POST') throw new HttpError(405, 'Use POST.')
        await rateLimit(env.DB, request, 'legacy-license', 120)
        const payload = await readPayload(request)
        const token = requestToken(request)
        const tokenHash = token ? await digest(token) : ''
        const [, sandbox, operation] = legacyMatch
        const target = sandbox ? 'sample' : 'live'
        const { result } = await updateWorkspace(env.DB, target, data => {
          const app = findApp(data, payload.appId)
          requireAppCredential(app, tokenHash, target)
          applyPolicy(data, app, contextFor(request, payload, env), payload.version)
          return checkLicense(data, payload, operation === 'activate')
        })
        return json(result)
      }
      const { data: live } = await readWorkspace(env.DB, 'live')
      const access = accessFor(live, request, env)
      if (workspace === 'sample' && access.role !== 'owner') throw new HttpError(403, 'Switch to the Live workspace to view your applications.')
      if (pathname === '/api/workspace' && method === 'GET') {
        const data = workspace === 'live' ? live : (await readWorkspace(env.DB, workspace)).data
        if (workspace === 'live' && url.searchParams.get('refresh') !== 'dashboard' && data.platform.deliveries.length) {
          ctx?.waitUntil(deliverDue(env, readWorkspace, updateWorkspace).catch(() => {}))
        }
        return json({ data: workspaceView(data, access), account: access.email, role: access.role, grants: access.grants ?? null })
      }
      if (method === 'POST' && (pathname === '/api/manage' || pathname === '/api/test')) {
        sameOrigin(request, url)
        await rateLimit(env.DB, request, 'console', 120)
        const payload = await prepareBot(await prepareWebhook(await prepareAction(await prepareStore(await readPayload(request), env)), env), env)
        if (pathname === '/api/test' && workspace !== 'sample') throw new HttpError(403, 'Activation tests are available in Sandbox.')
        const { data, result } = await updateWorkspace(env.DB, workspace, current => {
          const writer = workspace === 'live' ? accessFor(current, request, env) : access
          if (pathname === '/api/manage') return manageAuthorized(current, payload, writer)
          const app = findApp(current, payload.appId)
          applyPolicy(current, app, contextFor(request, payload, env), payload.version)
          return checkLicense(current, payload, true)
        })
        if (workspace === 'live' && data.platform.deliveries.length) ctx?.waitUntil(deliverDue(env, readWorkspace, updateWorkspace).catch(() => {}))
        return json({ data: workspaceView(data, access), result })
      }
      throw new HttpError(404, 'Endpoint not found.')
    } catch (error) {
      if (!(error instanceof HttpError)) console.error('Krypton Auth route failed', error.name)
      const result = { error: error instanceof HttpError ? error.message : 'Unable to complete this request.', valid: false }
      if (pathname === '/api/workspace' && method === 'GET' && error.accountAccess) result.accountAccess = error.accountAccess
      return json(result, error.status || 500)
    }
  },
}
