import { DAY, statusOf } from '../src/model.js'
import { HttpError, digest, equal, integer, mask, passwordHash, randomToken, short } from './http.js'

export const HEARTBEAT_TTL = 120_000
const PORTAL_TTL = 8 * 60 * 60 * 1000
const LIMIT = 500
const collections = ['members', 'customers', 'resellers', 'prices', 'ledger', 'sessions', 'resets', 'rules', 'releases', 'files', 'fileTraces', 'content', 'addons', 'addonKeys', 'entitlements', 'credentials', 'threads', 'portalSessions', 'refusals', 'stores', 'orders', 'webhooks', 'deliveries', 'reviews', 'registrations', 'bots', 'botEvents']
const secrets = new Set(['secretHash', 'passwordHash', 'salt', 'tokenHash', 'storageKey', 'keyHash', 'issuedKeys', 'sealedTarget', 'sealedSecret', 'totpSecret', 'totpPending', 'lastTotp', 'recoveryHashes', 'totpPendingUntil', 'sealedBotToken', 'sealedBotSecret', 'botSecretHash', 'signingVault', 'apiVault', 'refundVault'])
export const grants = ['issue', 'adjust', 'reset', 'ban', 'edit', 'delete', 'export', 'sessions', 'customers', 'apps', 'releases', 'content', 'rules', 'support']
const messageCodes = ['welcome', 'missing', 'banned', 'paused', 'expired', 'activate', 'deviceLimit', 'blocked', 'version', 'sessionEnded']
export const emailOf = value => short(value, 254).normalize('NFKC').toLowerCase()
const rows = data => data.platform

export function prepareWorkspace(data) {
  if (!data.platform) data.platform = {}
  for (const name of collections) if (!data.platform[name]) data.platform[name] = []
  return data
}

export function accessFor(data, request, env) {
  const identity = request.headers.get('oai-authenticated-user-id')
  const email = emailOf(request.headers.get('oai-authenticated-user-email'))
  if (!identity || !email) throw new HttpError(401, 'Sign in with ChatGPT to open the console.')
  const ownerId = env.CONSOLE_OWNER_SITE_ID?.trim()
  const isOwner = ownerId ? equal(identity, ownerId) : email === emailOf(env.CONSOLE_OWNER_EMAIL)
  if (isOwner) return { email, role: 'owner' }
  const member = rows(data).members.find(item => item.email === email && item.enabled)
  if (!member) {
    const error = new HttpError(403, 'Your account is not on the console team.')
    const bytes = new TextEncoder().encode(identity)
    if (bytes.length <= 512) {
      const reference = btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
      error.accountAccess = { email, reference: 'LC-' + reference }
    }
    throw error
  }
  return member
}

export function authorize(access, appId, write = false) {
  if (access.role === 'owner') return
  if (!appId || !access.apps.includes(appId) || (write && (access.role !== 'manager'
    || (typeof write === 'string' && Array.isArray(access.grants) && !access.grants.includes(write))))) {
    throw new HttpError(403, 'Your role does not allow that action.')
  }
}

function safeRecord(record) {
  return Object.fromEntries(Object.entries(record).filter(([key]) => !secrets.has(key)))
}

export function workspaceView(data, access) {
  const owner = access.role === 'owner'
  const visible = item => owner || access.apps.includes(item.appId)
  const platform = {}
  for (const name of collections) {
    if (['portalSessions', 'addonKeys', 'registrations'].includes(name) || (['members', 'resellers', 'prices', 'ledger', 'credentials', 'stores', 'orders', 'webhooks', 'deliveries', 'bots', 'botEvents'].includes(name) && !owner)) continue
    platform[name] = rows(data)[name].filter(visible).map(safeRecord)
  }
  return {
    ...data,
    applications: data.applications.filter(app => owner || access.apps.includes(app.id)).map(safeRecord),
    licenses: data.licenses.filter(visible).map(license => access.role === 'viewer' || (!owner && Array.isArray(access.grants) && !access.grants.includes('export'))
      ? { ...license, key: mask(license.key), note: '' } : license),
    events: data.events.filter(visible),
    platform,
  }
}

export function getRecord(list, id, label = 'Record') {
  const record = list.find(item => item.id === id)
  if (!record) throw new HttpError(404, label + ' not found.')
  return record
}

function append(list, record, label) {
  if (list.length >= LIMIT) throw new HttpError(409, 'This workspace has reached its ' + label + ' limit.')
  const result = { id: crypto.randomUUID(), createdAt: Date.now(), ...record }
  list.unshift(result)
  return result
}

function history(list, record) {
  const item = { id: crypto.randomUUID(), time: Date.now(), ...record }
  list.unshift(item)
  if (list.length > LIMIT) list.length = LIMIT
  return item
}

function text(payload, field, max = 120) {
  const value = short(payload[field], max)
  if (!value) throw new HttpError(400, 'Complete the required fields.')
  return value
}

function cnst(value, options, fallback) {
  return options.includes(value) ? value : fallback
}

function validEmail(value) {
  const email = emailOf(value)
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'Enter a valid email address.')
  return email
}

export async function prepareAction(payload) {
  const next = { ...payload }
  delete next.passwordHash
  delete next.salt
  delete next.secretHash
  delete next.secret
  if (['customer-save', 'reseller-save'].includes(next.action) && payload.password) {
    if (typeof payload.password !== 'string' || payload.password.length < 12 || payload.password.length > 128) {
      throw new HttpError(400, 'Use a password with 12–128 characters.')
    }
    next.salt = randomToken()
    next.passwordHash = await passwordHash(payload.password, next.salt)
  }
  delete next.password
  if (['app-secret', 'credential-create'].includes(next.action)) {
    next.secret = randomToken()
    next.secretHash = await digest(next.secret)
  }
  if (next.action === 'addon-key') {
    next.secret = randomToken()
    next.keyHash = await digest(next.secret)
  }
  if (next.action === 'store-save' && (!next.provider || next.provider === 'Custom')) {
    const value = short(next.publicKey, 64)
    if (!/^[a-f0-9]{64}$/i.test(value)) throw new HttpError(400, 'Enter a 32-byte Ed25519 public key in hexadecimal.')
    try {
      await crypto.subtle.importKey('raw', Uint8Array.from(value.match(/../g), item => parseInt(item, 16)), 'Ed25519', false, ['verify'])
    } catch { throw new HttpError(400, 'The Ed25519 public key is invalid.') }
    next.publicKey = value
  }
  return next
}

export function platformAction(data, payload, access, addEvent) {
  const state = rows(data)
  const { action, id } = payload
  const now = Date.now()
  const ownerActions = ['member-save', 'member-remove', 'reseller-save', 'reseller-credit', 'price-save', 'credential-create', 'credential-revoke', 'app-secret', 'app-revoke', 'app-delete', 'store-save', 'store-toggle', 'order-reveal', 'order-delivered']
  if (ownerActions.includes(action) && access.role !== 'owner') throw new HttpError(403, 'An owner must perform this action.')
  const audit = (type, appId, detail) => addEvent(data, type, appId, detail, now, null, access.email)
  switch (action) {
    case 'member-save': {
      const email = validEmail(payload.email)
      if (!Array.isArray(payload.apps) || !payload.apps.length) throw new HttpError(400, 'Choose at least one application.')
      const apps = [...new Set(payload.apps)].map(appId => getRecord(data.applications, appId, 'Application').id)
      const old = state.members.find(member => member.email === email)
      const capabilities = Array.isArray(payload.grants) ? [...new Set(payload.grants.filter(item => grants.includes(item)))] : grants
      const daily = integer(payload.daily ?? 0, 0, 10_000, 'Daily generation limit')
      const changes = { email, apps, grants: capabilities, daily, role: cnst(payload.role, ['viewer', 'manager'], 'viewer'), enabled: true }
      if (old) Object.assign(old, changes)
      else append(state.members, changes, 'team')
      audit('Team access granted', null, email)
      return {}
    }
    case 'member-remove': {
      const member = getRecord(state.members, id, 'Member')
      member.enabled = false
      audit('Team access revoked', null, member.email)
      return {}
    }
    case 'customer-save':
    case 'reseller-save': {
      const customer = action === 'customer-save'
      const appId = customer ? getRecord(data.applications, payload.appId, 'Application').id : null
      if (customer) authorize(access, appId, 'customers')
      const list = customer ? state.customers : state.resellers
      const email = validEmail(payload.email)
      const username = text(payload, 'username', 64)
      const old = id ? getRecord(list, id) : null
      if (old && customer && old.appId !== appId) throw new HttpError(403, 'Application assignments cannot be changed.')
      if (list.some(item => item.id !== id && item.appId === appId && (item.email === email || item.username.toLowerCase() === username.toLowerCase()))) {
        throw new HttpError(409, 'That email or username already exists.')
      }
      if (!old && !payload.passwordHash) throw new HttpError(400, 'Set an initial password.')
      const fields = { appId, email, username, enabled: payload.enabled !== false, note: short(payload.note, 300) }
      if (payload.passwordHash) Object.assign(fields, { passwordHash: payload.passwordHash, salt: payload.salt })
      if (old) {
        Object.assign(old, fields)
        if (payload.passwordHash || !old.enabled) {
          state.portalSessions = state.portalSessions.filter(session => session.accountId !== old.id)
          for (const session of state.sessions) if (session.customerId === old.id) session.endedAt = now
        }
      } else append(list, { ...fields, credits: 0 }, customer ? 'customer' : 'reseller')
      audit(customer ? 'Customer saved' : 'Reseller saved', appId, username)
      return {}
    }
    case 'reseller-credit': {
      const reseller = getRecord(state.resellers, id, 'Reseller')
      const amount = integer(payload.amount, -1_000_000, 1_000_000, 'Credits')
      if (!amount || reseller.credits + amount < 0 || reseller.credits + amount > 10_000_000) throw new HttpError(400, 'Enter a credit adjustment within the balance limits.')
      reseller.credits += amount
      history(state.ledger, { accountId: id, type: 'Adjustment', amount, balance: reseller.credits, actor: access.email })
      audit('Reseller credits adjusted', null, reseller.username)
      return {}
    }
    case 'price-save': {
      const app = getRecord(data.applications, payload.appId, 'Application')
      append(state.prices, {
        appId: app.id, label: text(payload, 'label', 100), days: integer(payload.days, 0, 3650, 'Days'),
        limit: integer(payload.limit, 1, 100, 'Device limit'), credits: integer(payload.credits, 1, 100_000, 'Price in credits'),
      }, 'price')
      audit('Reseller price added', app.id, app.name)
      return {}
    }
    case 'session-end': {
      const session = getRecord(state.sessions, id, 'Session')
      authorize(access, session.appId, 'sessions')
      session.endedAt = now
      audit('Session ended', session.appId, session.deviceId)
      return {}
    }
    case 'session-end-all': {
      const app = getRecord(data.applications, payload.appId, 'Application')
      authorize(access, app.id, 'sessions')
      for (const session of state.sessions) if (session.appId === app.id && !session.endedAt) session.endedAt = now
      audit('Application sessions ended', app.id, app.name)
      return {}
    }
    case 'reset-review': {
      const reset = getRecord(state.resets, id, 'Reset request')
      authorize(access, reset.appId, 'reset')
      if (reset.status !== 'Waiting' || !['Approved', 'Rejected'].includes(payload.status)) throw new HttpError(409, 'This reset request cannot be updated.')
      if (payload.status === 'Approved') {
        const license = getRecord(data.licenses, reset.licenseId, 'License')
        license.devices = license.devices.filter(device => device.id !== reset.deviceId)
        for (const session of state.sessions) if (session.licenseId === license.id && session.deviceId === reset.deviceId) session.endedAt = now
      }
      Object.assign(reset, { status: payload.status, reviewedAt: now, reviewedBy: access.email })
      audit('Device reset ' + payload.status.toLowerCase(), reset.appId, reset.deviceId)
      return {}
    }
    case 'rule-save': {
      const app = getRecord(data.applications, payload.appId, 'Application')
      authorize(access, app.id, 'rules')
      const kind = cnst(payload.kind, ['Device', 'IP', 'IPv4 range', 'Network ASN', 'Country'], '')
      const value = text(payload, 'value', 128)
      if (!kind || (kind === 'Country' && !/^[a-z]{2}$/i.test(value)) ||
          (kind === 'IPv4 range' && !ipv4Range(value)) || (kind === 'Network ASN' && !/^(?:AS)?[1-9]\d{0,9}$/i.test(value))) {
        throw new HttpError(400, 'Choose a valid match value, such as 192.0.2.0/24 for a range or AS64500 for a network.')
      }
      const rule = append(state.rules, {
        appId: app.id, kind, value: kind === 'Network ASN' ? value.replace(/^AS/i, '') : kind === 'Country' ? value.toUpperCase() : value,
        action: cnst(payload.decision, ['Allow', 'Block'], 'Block'), reason: short(payload.reason, 200), enabled: true,
      }, 'rule')
      if (payload.terminate && rule.action === 'Block') {
        for (const session of state.sessions) {
          if (session.appId === app.id && ruleMatches(rule, session) && isBlocked(state.rules, app.id, session)) session.endedAt = now
        }
      }
      audit('Access rule added', app.id, rule.kind + ' ' + rule.action.toLowerCase())
      return {}
    }
    case 'rule-remove': {
      const rule = getRecord(state.rules, id, 'Rule')
      authorize(access, rule.appId, 'rules')
      state.rules = state.rules.filter(item => item.id !== id)
      audit('Access rule removed', rule.appId, rule.kind)
      return {}
    }
    case 'app-settings': {
      const app = getRecord(data.applications, id, 'Application')
      authorize(access, app.id, 'apps')
      const version = short(payload.version, 32)
      const minimum = short(payload.minimum, 32)
      const keyPattern = short(payload.keyPattern, 96)
      if ([version, minimum].some(value => value && !/^\d{1,5}(\.\d{1,5}){0,3}$/.test(value))) throw new HttpError(400, 'Use numeric versions such as 1.2.3.')
      if (keyPattern && ((keyPattern.match(/#/g)?.length || 0) < 24 || !/^[#A-Za-z0-9_-]{24,96}$/.test(keyPattern))) throw new HttpError(400, 'Use at least 24 # placeholders in the key pattern.')
      Object.assign(app, {
        version, minimum, keyPattern, disabled: !!payload.disabled, deviceMoves: !!payload.deviceMoves,
        cooldownHours: integer(payload.cooldownHours ?? 24, 0, 8760, 'Cooldown in hours'),
        message: short(payload.message, 240),
        seller: short(payload.seller, 100), portalWelcome: short(payload.portalWelcome, 200),
        registration: !!payload.registration, requireKey: !!payload.requireKey,
        trialDays: integer(payload.trialDays ?? 0, 0, 365, 'Trial days'),
        trialDevices: integer(payload.trialDevices ?? 1, 1, 10, 'Trial devices'),
        trialPerAddress: integer(payload.trialPerAddress ?? 1, 1, 100, 'Trials per address'),
      })
      audit('Application settings updated', app.id, app.name)
      return {}
    }
    case 'app-secret': {
      const app = getRecord(data.applications, id, 'Application')
      app.secretHash = payload.secretHash
      app.hasSecret = true
      for (const session of state.sessions) if (session.appId === app.id && !session.endedAt) session.endedAt = now
      audit('Application secret rotated', app.id, app.name)
      return { secret: payload.secret }
    }
    case 'app-messages': {
      const app = getRecord(data.applications, id, 'Application')
      authorize(access, app.id, 'apps')
      app.messages = Object.fromEntries(messageCodes.map(code => {
        const template = short(payload[code], 240)
        if ([...template.matchAll(/\{([^{}]+)\}/g)].some(match => !['app', 'device', 'version'].includes(match[1]))) {
          throw new HttpError(400, 'Use only {app}, {device}, or {version} as message variables.')
        }
        return [code, template]
      }))
      audit('Application messages updated', app.id, app.name)
      return {}
    }
    case 'app-delete': {
      const app = getRecord(data.applications, id, 'Application')
      if (payload.confirm !== app.name) throw new HttpError(400, 'Type the application name to confirm.')
      const resources = ['customers', 'prices', 'sessions', 'resets', 'rules', 'releases', 'files', 'content', 'addons',
        'entitlements', 'credentials', 'threads', 'stores', 'orders', 'webhooks', 'reviews', 'bots']
      if (data.licenses.some(key => key.appId === id) || resources.some(name => state[name].some(item => item.appId === id))) {
        throw new HttpError(409, 'This app has linked records. Disable it in General to retain its history.')
      }
      data.applications = data.applications.filter(item => item.id !== id)
      for (const member of state.members) member.apps = member.apps.filter(appId => appId !== id)
      audit('Application deleted', app.id, app.name)
      return {}
    }
    case 'app-revoke': {
      const app = getRecord(data.applications, id, 'Application')
      if (payload.confirm !== app.name) throw new HttpError(400, 'Type the application name to confirm.')
      for (const license of data.licenses) if (license.appId === app.id) license.banned = true
      for (const session of state.sessions) if (session.appId === app.id && !session.endedAt) session.endedAt = now
      audit('Application licenses revoked', app.id, app.name)
      return {}
    }
    case 'release-save':
    case 'content-save':
    case 'addon-save': {
      const app = getRecord(data.applications, payload.appId, 'Application')
      authorize(access, app.id, action === 'release-save' ? 'releases' : 'content')
      if (action === 'release-save') {
        const version = text(payload, 'version', 32)
        if (!/^\d{1,5}(\.\d{1,5}){0,3}$/.test(version)) throw new HttpError(400, 'Use a numeric version such as 1.2.3.')
        append(state.releases, {
          appId: app.id, version, channel: cnst(payload.channel, ['Stable', 'Beta', 'Alpha'], 'Stable'),
          status: 'Draft', notes: short(payload.notes, 2000), required: !!payload.required,
          rollout: integer(payload.rollout ?? 100, 1, 100, 'Rollout'),
        }, 'release')
      } else if (action === 'content-save') {
        const name = text(payload, 'name', 80)
        const kind = cnst(payload.kind, ['Text', 'Slide'], 'Text')
        const value = kind === 'Text' ? text(payload, 'value', 4000) : short(payload.value, 4000)
        const existing = state.content.find(item => item.appId === app.id && item.name === name && item.kind === kind)
        const changes = { appId: app.id, name, kind, value, enabled: payload.enabled !== false, onSignIn: !!payload.onSignIn }
        if (kind === 'Slide') Object.assign(changes, {
          title: short(payload.title, 120) || name,
          image: httpsLink(payload.image), link: httpsLink(payload.link),
          position: integer(payload.position ?? 0, 0, 1000, 'Slide position'),
        })
        if (existing) Object.assign(existing, changes)
        else append(state.content, changes, 'content')
      } else {
        const name = text(payload, 'name', 80)
        if (state.addons.some(item => item.appId === app.id && item.name === name)) throw new HttpError(409, 'That add-on already exists.')
        append(state.addons, { appId: app.id, name, days: integer(payload.days, 0, 3650, 'Days'), enabled: true }, 'add-on')
      }
      audit('Application content saved', app.id, app.name)
      return {}
    }
    case 'content-override': {
      const content = getRecord(state.content, id, 'Remote content')
      authorize(access, content.appId, 'content')
      const reference = short(payload.license, 128)
      const matches = data.licenses.filter(key => key.appId === content.appId && (key.id === reference || key.id.slice(0, 8) === reference))
      if (matches.length !== 1 || content.kind !== 'Text') throw new HttpError(404, 'Choose a remote text and use an exact license support ID.')
      const license = matches[0]
      license.contentOverrides ||= {}
      const value = short(payload.value, 4000)
      if (value) license.contentOverrides[content.id] = value
      else delete license.contentOverrides[content.id]
      audit('License text override updated', content.appId, content.name, license.id)
      return {}
    }
    case 'release-status': {
      const release = getRecord(state.releases, id, 'Release')
      authorize(access, release.appId, 'releases')
      if (!['Published', 'Archived'].includes(payload.status)) throw new HttpError(400, 'Choose a release status.')
      if (payload.status === 'Published' && !release.storageKey) throw new HttpError(400, 'Upload a ZIP before publishing.')
      release.status = payload.status
      if (payload.status === 'Published') release.publishedAt = now
      audit('Release ' + payload.status.toLowerCase(), release.appId, release.version)
      return {}
    }
    case 'file-save': {
      const app = getRecord(data.applications, payload.appId, 'Application')
      authorize(access, app.id, 'content')
      append(state.files, { appId: app.id, name: text(payload, 'name', 80), marked: !!payload.marked, enabled: false, downloads: 0 }, 'protected file')
      audit('Protected file added', app.id, app.name)
      return {}
    }
    case 'file-toggle': {
      const file = getRecord(state.files, id, 'Protected file')
      authorize(access, file.appId, 'content')
      if (!file.storageKey) throw new HttpError(409, 'Upload the file first.')
      file.enabled = !file.enabled
      audit(file.enabled ? 'Protected file enabled' : 'Protected file disabled', file.appId, file.name)
      return {}
    }
    case 'credential-create': {
      const app = getRecord(data.applications, payload.appId, 'Application')
      append(state.credentials, { name: text(payload, 'name', 100), appId: app.id, secretHash: payload.secretHash, enabled: true, scopes: ['read'] }, 'credential')
      audit('Developer credential created', app.id, app.name)
      return { secret: payload.secret }
    }
    case 'addon-key': {
      const addon = getRecord(state.addons, id, 'Add-on')
      authorize(access, addon.appId, 'content')
      append(state.addonKeys, { appId: addon.appId, addonId: addon.id, keyHash: payload.keyHash, redeemedAt: null }, 'add-on key')
      audit('Add-on key issued', addon.appId, addon.name)
      return { secret: payload.secret }
    }
    case 'store-save': {
      const app = getRecord(data.applications, payload.appId, 'Application')
      const currency = short(payload.currency, 3).toUpperCase()
      if (!/^[A-Z]{3}$/.test(currency)) throw new HttpError(400, 'Enter a three-letter currency code.')
      append(state.stores, {
        appId: app.id, name: text(payload, 'name', 100), product: text(payload, 'product', 100),
        provider: payload.provider || 'Custom', providerAccount: short(payload.providerAccount, 100), variant: short(payload.variant, 100),
        signingVault: payload.signingVault, apiVault: payload.apiVault, refundVault: payload.refundVault, canReconcile: !!payload.apiVault,
        publicKey: payload.publicKey, enabled: true, currency,
        amountMinor: integer(payload.amountMinor, 1, 100_000_000, 'Price in minor units'),
        days: integer(payload.days, 0, 3650, 'Days'), limit: integer(payload.limit, 1, 100, 'Device limit'),
      }, 'store')
      audit('Signed store configured', app.id, app.name)
      return {}
    }
    case 'store-toggle': {
      const store = getRecord(state.stores, id, 'Store')
      store.enabled = !store.enabled
      audit(store.enabled ? 'Store enabled' : 'Store disabled', store.appId, store.name)
      return {}
    }
    case 'order-reveal': {
      const order = getRecord(state.orders, id, 'Order')
      if (order.status !== 'Issued') throw new HttpError(409, 'This order has no deliverable keys.')
      audit('Order keys viewed', order.appId, order.orderId)
      return { keys: order.issuedKeys }
    }
    case 'order-delivered': {
      const order = getRecord(state.orders, id, 'Order')
      if (order.status !== 'Issued' || order.delivery !== 'Manual') throw new HttpError(409, 'This order is not awaiting staff delivery.')
      order.delivery = 'Delivered by staff'
      order.deliveredAt = now
      audit('Order delivery confirmed', order.appId, order.orderId)
      return {}
    }
    case 'credential-revoke': {
      const credential = getRecord(state.credentials, id, 'Credential')
      credential.enabled = false
      audit('Developer credential revoked', credential.appId, credential.name)
      return {}
    }
    case 'support-reply': {
      const thread = getRecord(state.threads, id, 'Conversation')
      authorize(access, thread.appId, 'support')
      if (thread.messages.length >= 200) throw new HttpError(409, 'This conversation is full.')
      thread.messages.push({ text: text(payload, 'message', 2000), actor: 'Support', time: now })
      audit('Support reply added', thread.appId, thread.subject)
      return {}
    }
    default:
      throw new HttpError(400, 'Unknown platform action.')
  }
}

export function appMessage(app, code, fallback, context = {}) {
  const values = { app: app?.name || '', device: context.deviceId || '', version: context.version || '' }
  return (app?.messages?.[code] || fallback).replace(/\{(app|device|version)\}/g, (_, name) => values[name])
}

function ruleMatches(rule, context) {
  if (rule.kind === 'IPv4 range') {
    const range = ipv4Range(rule.value)
    const address = ipv4(context.ip)
    return !!range && address !== null && Math.floor(address / range.size) === Math.floor(range.address / range.size)
  }
  const value = { Device: context.deviceId, IP: context.ip, 'Network ASN': context.asn, Country: context.country }[rule.kind]
  return value === rule.value
}

function ipv4(value = '') {
  const parts = value.split('.')
  if (parts.length !== 4 || parts.some(part => !/^\d{1,3}$/.test(part) || Number(part) > 255)) return null
  return parts.reduce((address, part) => address * 256 + Number(part), 0)
}

function ipv4Range(value) {
  const [host, prefix, ...rest] = value.split('/')
  const address = ipv4(host)
  if (rest.length || address === null || !/^\d{1,2}$/.test(prefix || '') || Number(prefix) > 32) return null
  return { address, size: 2 ** (32 - Number(prefix)) }
}

function isBlocked(rules, appId, context) {
  const matched = rules.filter(rule => rule.enabled && rule.appId === appId && ruleMatches(rule, context))
  return !matched.some(rule => rule.action === 'Allow') && matched.some(rule => rule.action === 'Block')
}

function httpsLink(value) {
  const link = short(value, 512)
  if (!link) return ''
  let url
  try { url = new URL(link) } catch { throw new HttpError(400, 'Enter a valid HTTPS URL.') }
  if (url.protocol !== 'https:' || url.username || url.password) throw new HttpError(400, 'Enter a valid HTTPS URL.')
  return url.href
}

export function clientContent(data, appId, license, signIn = false) {
  return data.platform.content.filter(item => item.appId === appId && item.enabled && (!signIn || item.onSignIn))
    .sort((first, second) => (first.position || 0) - (second.position || 0))
    .map(item => ({ ...item, value: license.contentOverrides?.[item.id] ?? item.value }))
}

function compareVersion(a, b) {
  const left = a.split('.').map(Number), right = b.split('.').map(Number)
  for (let i = 0; i < 4; i++) {
    const order = (left[i] || 0) - (right[i] || 0)
    if (order) return order
  }
  return 0
}

export function inRollout(release, id) {
  let n = 0
  for (const char of id) n = (n * 31 + char.charCodeAt(0)) >>> 0
  return n % 100 < release.rollout
}

export function contextFor(request, payload, env) {
  return {
    deviceId: short(payload.deviceId, 128),
    ip: short(request.headers.get('CF-Connecting-IP'), 64),
    asn: Number.isSafeInteger(request.cf?.asn) ? String(request.cf.asn) : '',
    country: short(request.cf?.country || (env?.COUNTRY_HEADER && request.headers.get(env.COUNTRY_HEADER)), 2).toUpperCase(),
  }
}

export function applyPolicy(data, app, context, version, { allowUpdate = false } = {}) {
  if (app.disabled) throw new HttpError(403, app.message || 'This application is disabled.')
  const enforced = rows(data).releases.filter(release => release.appId === app.id && release.required
    && release.status === 'Published' && release.channel === 'Stable' && inRollout(release, context.deviceId))
  const minimum = enforced.reduce((current, release) => !current || compareVersion(release.version, current) > 0 ? release.version : current, app.minimum)
  if (!allowUpdate && minimum && (!/^\d{1,5}(\.\d{1,5}){0,3}$/.test(version || '') || compareVersion(version, minimum) < 0)) {
    throw new HttpError(403, appMessage(app, 'version', 'Update required. Minimum version is ' + minimum + '.', { ...context, version: minimum }))
  }
  if (isBlocked(rows(data).rules, app.id, context)) {
    throw new HttpError(403, appMessage(app, 'blocked', 'A workspace access rule blocked the request.', context))
  }
}

export function sessionState(data, session, now = Date.now()) {
  const key = data.licenses.find(item => item.id === session.licenseId)
  if (session.endedAt || !key || statusOf(key, now) !== 'Active' || !key.devices.some(device => device.id === session.deviceId)) return 'Ended'
  return now - session.last > HEARTBEAT_TTL ? 'Disconnected' : 'Live'
}

export function createSession(data, license, context, tokenHash, version) {
  const state = rows(data)
  const now = Date.now()
  for (const session of state.sessions) {
    if (session.licenseId === license.id && session.deviceId === context.deviceId && !session.endedAt) session.endedAt = now
  }
  state.sessions = state.sessions.filter((session, index) => index < LIMIT - 1 || sessionState(data, session, now) === 'Live')
  return append(state.sessions, {
    appId: license.appId, licenseId: license.id, customerId: license.customerId || null,
    ...context, tokenHash, last: now, version, endedAt: null,
  }, 'session')
}

export function recordRefusal(data, appId, context, message) {
  if (data.applications.some(app => app.id === appId)) history(rows(data).refusals, { appId, country: context.country, reason: message })
}

export async function portalCredentials(data, kind, payload) {
  const list = kind === 'customer' ? rows(data).customers : rows(data).resellers
  const username = short(payload.username, 254).toLowerCase()
  const account = list.find(item => item.enabled && (!item.appId || item.appId === payload.appId)
    && (item.username.toLowerCase() === username || item.email === username))
  const input = typeof payload.password === 'string' && payload.password.length <= 128 ? payload.password : ''
  const computed = await passwordHash(input, account?.salt || '0'.repeat(64))
  if (!account || !equal(account.passwordHash, computed)) throw new HttpError(401, 'The sign-in details were not accepted.')
  return account
}

export function startPortalSession(data, kind, account, tokenHash, details = {}) {
  const state = rows(data)
  const current = getRecord(kind === 'customer' ? state.customers : state.resellers, account.id)
  if (!current.enabled || !equal(current.passwordHash, account.passwordHash)) throw new HttpError(401, 'Sign in again.')
  state.portalSessions = state.portalSessions.filter(session => session.expiresAt > Date.now())
  append(state.portalSessions, { kind, accountId: current.id, tokenHash, expiresAt: Date.now() + PORTAL_TTL, ...details }, 'portal session')
}

export function registerCustomer(data, payload, ipHash, manage, addEvent) {
  const app = getRecord(data.applications, payload.appId, 'Application')
  if (!app.registration || app.disabled) throw new HttpError(403, 'Registration is unavailable for this application.')
  const key = short(payload.key, 128)
  if (app.requireKey && !key) throw new HttpError(400, 'This application requires a license key at registration.')
  const state = rows(data)
  const email = validEmail(payload.email)
  const scope = { role: 'manager', apps: [app.id], email: 'Customer registration' }
  platformAction(data, { ...payload, action: 'customer-save', appId: app.id, id: undefined, enabled: true }, scope, addEvent)
  const account = state.customers.find(item => item.appId === app.id && item.email === email)
  if (key) portalAction(data, 'customer', account, { action: 'redeem', key }, manage, addEvent)
  else if (app.trialDays) {
    const seen = state.registrations.filter(item => item.appId === app.id && item.ipHash === ipHash)
    if (seen.length >= app.trialPerAddress) throw new HttpError(403, 'The trial allowance for this address has been used.')
    const trial = manage(data, { action: 'generate', appId: app.id, count: 1, limit: app.trialDevices, days: app.trialDays, note: 'Registration trial' }, 'Customer registration')
    portalAction(data, 'customer', account, { action: 'redeem', key: trial.keys[0] }, manage, addEvent)
    append(state.registrations, { appId: app.id, ipHash }, 'trial registration')
  }
}

export function portalAccount(data, kind, tokenHash) {
  const state = rows(data)
  const session = state.portalSessions.find(item => item.kind === kind && item.tokenHash === tokenHash && item.expiresAt > Date.now())
  const account = session && (kind === 'customer' ? state.customers : state.resellers).find(item => item.id === session.accountId && item.enabled)
  if (!account) throw new HttpError(401, 'Sign in to the portal.')
  return account
}

export function portalView(data, kind, account) {
  const s = rows(data)
  if (kind === 'reseller') {
    return {
      account: { ...safeRecord(account), twoFactor: !!account.totpSecret },
      prices: s.prices.filter(price => data.applications.some(app => app.id === price.appId && !app.disabled)),
      apps: data.applications.map(app => ({ id: app.id, name: app.name })),
      ledger: s.ledger.filter(item => item.accountId === account.id).map(({ actor, ...item }) => item),
      licenses: data.licenses.filter(license => license.resellerId === account.id).map(({ id, key, appId, createdAt }) => ({ id, key, appId, createdAt })),
    }
  }
  const app = getRecord(data.applications, account.appId, 'Application')
  const licenses = data.licenses.filter(item => item.customerId === account.id)
  const eligible = licenses.some(item => statusOf(item) === 'Active')
  return {
    account: { ...safeRecord(account), twoFactor: !!account.totpSecret },
    app: { name: app.name, portalWelcome: app.portalWelcome, deviceMoves: app.deviceMoves },
    licenses: licenses.map(({ id, key, expiresAt, devices, ...rest }) => ({
      id, key: mask(key), expiresAt, devices: devices.map(({ id: deviceId, last }) => ({ id: deviceId, last })),
      status: statusOf({ id, key, expiresAt, devices, ...rest }),
    })),
    resets: s.resets.filter(item => item.accountId === account.id),
    threads: s.threads.filter(item => item.accountId === account.id),
    entitlements: s.entitlements.filter(item => item.accountId === account.id).map(item => ({
      id: item.id, name: s.addons.find(addon => addon.id === item.addonId)?.name || 'Add-on',
      expiresAt: item.expiresAt, active: !item.expiresAt || item.expiresAt > Date.now(),
    })),
    releases: eligible ? s.releases.filter(item => item.appId === app.id && item.status === 'Published' && inRollout(item, account.id)).map(safeRecord) : [],
    files: eligible ? s.files.filter(item => item.appId === app.id && item.enabled).map(safeRecord) : [],
  }
}

export function portalAction(data, kind, account, payload, manage, addEvent) {
  const state = rows(data)
  const now = Date.now()
  if (kind === 'reseller' && payload.action === 'buy') {
    const price = getRecord(state.prices, payload.id, 'Price')
    const app = getRecord(data.applications, price.appId, 'Application')
    if (app.disabled) throw new HttpError(403, 'This application is disabled.')
    const quantity = integer(payload.count, 1, 50, 'Quantity')
    const cost = price.credits * quantity
    if (account.credits < cost) throw new HttpError(409, 'Insufficient reseller credits.')
    const result = manage(data, { action: 'generate', appId: price.appId, count: quantity, days: price.days, limit: price.limit, note: 'Reseller purchase' })
    if (result.keys.length !== quantity) throw new HttpError(409, 'Retry this purchase.')
    const issued = new Set(result.keys)
    for (const license of data.licenses) if (issued.has(license.key)) license.resellerId = account.id
    account.credits -= cost
    history(state.ledger, { type: 'Purchase', accountId: account.id, actor: account.username, appId: app.id, priceId: price.id, quantity, amount: -cost, balance: account.credits })
    return result
  }
  if (kind !== 'customer') throw new HttpError(400, 'Unknown reseller action.')
  const app = getRecord(data.applications, account.appId, 'Application')
  if (app.disabled) throw new HttpError(403, 'This application is disabled.')
  switch (payload.action) {
    case 'redeem-addon': {
      const key = state.addonKeys.find(item => item.appId === app.id && item.keyHash === payload.keyHash && !item.redeemedAt)
      const addon = key && state.addons.find(item => item.id === key.addonId && item.enabled)
      if (!addon) throw new HttpError(403, 'That add-on key cannot be redeemed.')
      const old = state.entitlements.find(item => item.addonId === addon.id && item.accountId === account.id)
      if (old) {
        if (old.expiresAt && addon.days) old.expiresAt = Math.max(now, old.expiresAt) + addon.days * DAY
        if (!addon.days) old.expiresAt = null
      } else append(state.entitlements, { appId: app.id, addonId: addon.id, accountId: account.id, expiresAt: addon.days ? now + addon.days * DAY : null }, 'add-on entitlement')
      key.redeemedAt = now
      addEvent(data, 'Add-on redeemed', app.id, addon.name, now, null, account.username)
      return {}
    }
    case 'redeem': {
      const license = data.licenses.find(item => item.appId === app.id && item.key === payload.key)
      if (!license || license.customerId || !['Unused', 'Active'].includes(statusOf(license))) throw new HttpError(403, 'That key cannot be redeemed.')
      license.customerId = account.id
      if (!license.activatedAt) {
        license.activatedAt = now
        license.expiresAt = license.duration ? now + license.duration : null
      }
      addEvent(data, 'License redeemed', app.id, mask(license.key), now, license.id, account.username)
      return {}
    }
    case 'device-reset': {
      const license = getRecord(data.licenses, payload.id, 'License')
      if (license.customerId !== account.id || !license.devices.some(device => device.id === payload.deviceId)) throw new HttpError(403, 'This device is not on your account.')
      if (state.resets.some(item => item.licenseId === license.id && item.deviceId === payload.deviceId && item.status === 'Waiting')) {
        throw new HttpError(409, 'This device already has a pending request.')
      }
      const cooldown = (app.cooldownHours ?? 24) * 3_600_000
      const self = app.deviceMoves && (!license.lastSelfReset || now - license.lastSelfReset >= cooldown)
      append(state.resets, {
        appId: app.id, accountId: account.id, licenseId: license.id, deviceId: payload.deviceId,
        status: self ? 'Self-service' : 'Waiting',
      }, 'reset request')
      if (self) {
        license.lastSelfReset = now
        license.devices = license.devices.filter(device => device.id !== payload.deviceId)
        for (const session of state.sessions) if (session.licenseId === license.id && session.deviceId === payload.deviceId) session.endedAt = now
      }
      addEvent(data, self ? 'Device moved' : 'Device reset requested', app.id, mask(license.key), now, license.id, account.username)
      return { immediate: !!self }
    }
    case 'support': {
      const message = text(payload, 'message', 2000)
      if (payload.id) {
        const thread = getRecord(state.threads, payload.id, 'Conversation')
        if (thread.accountId !== account.id) throw new HttpError(403, 'This conversation is private.')
        if (thread.messages.length >= 200) throw new HttpError(409, 'This conversation is full.')
        thread.messages.push({ actor: 'Customer', text: message, time: now })
      } else append(state.threads, {
        appId: app.id, accountId: account.id, subject: text(payload, 'subject', 120),
        messages: [{ actor: 'Customer', text: message, time: now }],
      }, 'support conversation')
      return {}
    }
    default:
      throw new HttpError(400, 'Unknown customer action.')
  }
}

export function acceptOrder(data, store, event, manage, addEvent) {
  const app = getRecord(data.applications, store.appId, 'Application')
  const orderId = text(event, 'orderId', 100)
  const eventId = text(event, 'eventId', 100)
  const orders = rows(data).orders
  const existing = orders.find(item => item.storeId === store.id && item.orderId === orderId)
  if (event.type === 'refund') {
    const matched = orders.filter(item => item.storeId === store.id && (item.orderId === orderId || item.parentId === event.parentId))
    if (!matched.length) throw new HttpError(409, 'Paid event has not been recorded.')
    if (matched.every(item => item.status === 'Refunded')) return { duplicate: true, status: 'Refunded' }
    if (orders.some(item => item.storeId === store.id && (item.eventId === eventId || item.refundEventId === eventId))) throw new HttpError(409, 'Event ID already used.')
    const revoked = new Set()
    for (const item of matched) {
      item.status = 'Refunded'
      item.refundEventId = eventId
      for (const key of item.issuedKeys) revoked.add(key)
    }
    for (const key of data.licenses) if (revoked.has(key.key)) {
      key.banned = true
      for (const session of rows(data).sessions) if (session.licenseId === key.id) session.endedAt = Date.now()
    }
    addEvent(data, 'Store refund received', app.id, orderId, Date.now())
    return { status: 'Refunded' }
  }
  if (event.type !== 'paid' || event.product !== store.product || event.currency !== store.currency) throw new HttpError(400, 'The order does not match the configured product.')
  if (existing) return { duplicate: true, status: existing.status, ...(existing.status === 'Issued' && existing.eventId === eventId ? { keys: existing.issuedKeys } : {}) }
  if (orders.some(item => item.storeId === store.id && (item.eventId === eventId || item.refundEventId === eventId))) throw new HttpError(409, 'Event ID already used.')
  if (!store.enabled || app.disabled) throw new HttpError(403, 'Order processing is disabled.')
  const quantity = integer(event.quantity, 1, 50, 'Quantity')
  if (event.amountMinor !== quantity * store.amountMinor) throw new HttpError(400, 'The paid amount does not match the configured price.')
  const result = manage(data, { action: 'generate', appId: app.id, count: quantity, days: store.days, limit: store.limit, note: 'Store order ' + orderId }, 'Signed store')
  if (result.keys.length !== quantity) throw new HttpError(409, 'Try the event again.')
  append(orders, {
    appId: app.id, storeId: store.id, eventId, orderId, parentId: short(event.parentId, 100) || orderId,
    quantity, status: 'Issued', issuedKeys: result.keys, delivery: event.delivery || 'API', buyer: short(event.buyer, 254),
  }, 'order ledger')
  addEvent(data, 'Store order issued', app.id, orderId, Date.now())
  return { status: 'Issued', keys: result.keys }
}
