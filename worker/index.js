import { emptyWorkspace, sampleWorkspace, statusOf, DAY } from '../src/model.js'
import assets from 'virtual:assets'

const MAX_LICENCES = 10_000
const MAX_EVENTS = 500
const DAY_LIMIT = 3650

class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function json(body, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } })
}

const short = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : ''
const mask = key => key.slice(0, 8) + '…'

function integer(value, min, max, label) {
  const parsed = Number(value)
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new HttpError(400, label + ' must be between ' + min + ' and ' + max + '.')
  }
  return parsed
}

function newKey() {
  const random = crypto.getRandomValues(new Uint8Array(16))
  const hex = Array.from(random, number => number.toString(16).padStart(2, '0')).join('').toUpperCase()
  return 'LIC-' + hex.match(/.{8}/g).join('-')
}

function addEvent(data, type, appId, detail, time, licenseId = null) {
  data.events.unshift({ id: crypto.randomUUID(), type, appId, detail, time, licenseId })
  data.events.length = Math.min(data.events.length, MAX_EVENTS)
}

async function readWorkspace(db, id) {
  const row = await db.prepare('SELECT revision, data FROM workspaces WHERE id = ?').bind(id).first()
  if (row) return { revision: row.revision, data: JSON.parse(row.data) }
  return { revision: 0, data: id === 'sample' ? sampleWorkspace() : emptyWorkspace() }
}

async function updateWorkspace(db, id, edit) {
  for (let tries = 0; tries < 8; tries++) {
    const { revision, data } = await readWorkspace(db, id)
    const result = edit(data)
    const serialized = JSON.stringify(data)
    if (serialized.length > 1_600_000) throw new HttpError(409, 'This workspace has reached its storage limit.')
    const update = await db.prepare(
      'INSERT INTO workspaces (id, revision, data) VALUES (?, 1, ?) ON CONFLICT(id) DO UPDATE SET revision = revision + 1, data = excluded.data WHERE revision = ?'
    ).bind(id, serialized, revision).run()
    if (update.meta.changes === 1) return { data, result }
  }
  throw new HttpError(409, 'Workspace changed during this request. Please retry.')
}

function findApp(data, id) {
  const app = data.applications.find(application => application.id === id)
  if (!app) throw new HttpError(404, 'Application not found.')
  return app
}

function manage(data, payload) {
  const { action } = payload
  const now = Date.now()
  if (action === 'create-app' || action === 'edit-app') {
    const name = short(payload.name, 64)
    if (!name) throw new HttpError(400, 'Enter an application name.')
    const description = short(payload.description, 220)
    if (action === 'edit-app') {
      const app = findApp(data, payload.id)
      Object.assign(app, { name, description })
      addEvent(data, 'Application updated', app.id, app.name, now)
      return
    }
    if (data.applications.length >= 500) throw new HttpError(409, 'This workspace has reached its application limit.')
    const colors = ['blue', 'violet', 'emerald']
    const app = { id: crypto.randomUUID(), name, description, color: colors[data.applications.length % colors.length], createdAt: now }
    data.applications.push(app)
    addEvent(data, 'Application created', app.id, app.name, now)
    return
  }
  if (action === 'generate' || action === 'import') {
    const app = findApp(data, payload.appId)
    const days = integer(payload.days, 0, DAY_LIMIT, 'Duration in days')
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
      candidates = Array.from({ length: integer(payload.count, 1, 50, 'Quantity') }, newKey)
    }
    const keys = []
    for (const key of candidates) {
      if (existing.has(key)) continue
      existing.add(key)
      keys.push(key)
    }
    if (data.licenses.length + keys.length > MAX_LICENCES) throw new HttpError(409, 'This workspace has reached its license limit.')
    const added = keys.map(key => ({
      id: crypto.randomUUID(), key, appId: app.id, note, duration: days ? days * DAY : null,
      limit, createdAt: now, activatedAt: null, expiresAt: null, banned: false, pausedAt: null, devices: [],
    }))
    data.licenses.unshift(...added)
    if (keys.length) addEvent(data, action === 'import' ? 'Licenses imported' : 'License issued', app.id, keys.length + (keys.length === 1 ? ' license' : ' licenses'), now)
    return { keys, skipped: candidates.length - keys.length }
  }

  const license = data.licenses.find(item => item.id === payload.id)
  if (!license) throw new HttpError(404, 'License not found.')
  let event
  switch (action) {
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
      const extension = integer(payload.days, 1, DAY_LIMIT, 'Days to add') * DAY
      if (!license.duration) throw new HttpError(400, 'This is a lifetime license.')
      if (!license.activatedAt) license.duration += extension
      else license.expiresAt = Math.max(license.pausedAt || now, license.expiresAt) + extension
      event = 'License extended'
      break
    }
    case 'delete':
      data.licenses = data.licenses.filter(item => item.id !== license.id)
      event = 'License deleted'
      break
    default:
      throw new HttpError(400, 'Unknown action.')
  }
  addEvent(data, event, license.appId, mask(license.key), now, license.id)
}

function checkLicense(data, payload, activate) {
  const { appId, key } = payload
  const deviceId = short(payload.deviceId, 129)
  if (!deviceId || deviceId.length > 128) throw new HttpError(400, 'Provide a device ID of 1–128 characters.')
  const license = data.licenses.find(item => item.key === key && item.appId === appId)
  if (!license) throw new HttpError(403, 'License could not be verified.')
  const now = Date.now()
  const status = statusOf(license, now)
  if (['Banned', 'Expired', 'Paused'].includes(status)) throw new HttpError(403, 'License is ' + status.toLowerCase() + '.')
  const device = license.devices.find(item => item.id === deviceId)
  if (!device && !activate) throw new HttpError(403, 'Activate this device first.')
  if (!device && license.devices.length >= license.limit) throw new HttpError(403, 'Device limit reached.')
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
  const reader = request.body?.getReader()
  if (!reader) throw new HttpError(400, 'Send a JSON object.')
  const decoder = new TextDecoder()
  let text = ''
  let length = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    length += value.byteLength
    if (length > 180_000) {
      await reader.cancel()
      throw new HttpError(413, 'Request is too large.')
    }
    text += decoder.decode(value, { stream: true })
  }
  text += decoder.decode()
  try {
    const value = JSON.parse(text)
    if (value && typeof value === 'object' && !Array.isArray(value)) return value
  } catch {}
  throw new HttpError(400, 'Send a JSON object.')
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    const { pathname } = url
    const { method } = request
    if (!pathname.startsWith('/api/')) return assets(pathname, method)

    try {
      const identity = request.headers.get('oai-authenticated-user-id')
      const workspace = url.searchParams.get('workspace') === 'sample' ? 'sample' : 'live'

      // Sites authenticates the owner or the service credential before dispatch.
      // Every console route still requires the signed-in owner identity.
      if (pathname === '/api/activate' || pathname === '/api/check') {
        if (method !== 'POST') throw new HttpError(405, 'Use POST.')
        const payload = await readPayload(request)
        const { result } = await updateWorkspace(env.DB, 'live', data => checkLicense(data, payload, pathname === '/api/activate'))
        return json(result)
      }
      if (!identity) throw new HttpError(401, 'Sign in to manage licenses.')
      if (pathname === '/api/workspace' && method === 'GET') {
        const { data } = await readWorkspace(env.DB, workspace)
        return json({ data, account: request.headers.get('oai-authenticated-user-email') || 'Administrator' })
      }
      if (method === 'POST' && (pathname === '/api/manage' || pathname === '/api/test')) {
        if (request.headers.get('origin') !== url.origin) throw new HttpError(403, 'Open the console to make this change.')
        const payload = await readPayload(request)
        const edit = pathname === '/api/manage' ? data => manage(data, payload) : data => checkLicense(data, payload, true)
        return json(await updateWorkspace(env.DB, workspace, edit))
      }
      throw new HttpError(404, 'Endpoint not found.')
    } catch (error) {
      if (!(error instanceof HttpError)) console.error(error.message)
      return json({ error: error instanceof HttpError ? error.message : 'Unable to complete this request.', valid: false }, error.status || 500)
    }
  },
}
