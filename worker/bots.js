import { HttpError, digest, equal, integer, json, mask, parseObject, randomToken, readBody, short } from './http.js'
import { getRecord, grants } from './platform.js'
import { bytesFromHex, encoder, seal, unseal } from './vault.js'
import { statusOf } from '../src/model.js'

const operations = ['status', 'stats', 'lookup', 'create', 'ban', 'unban', 'time', 'delete']
const commands = operations.map(name => ({ command: name, description: ({
  status: 'Check the licensing bot', stats: 'Show license counts', lookup: 'Look up a support ID',
  create: 'Create a license with days and a device limit', ban: 'Ban a key by support ID',
  unban: 'Unban a key by support ID', time: 'Add or remove days from a key', delete: 'Delete a key with confirmation',
})[name] }))

function ids(value) {
  const list = short(value, 1500).split(/[\s,]+/).filter(Boolean)
  if (list.length > 50 || list.some(id => !/^-?\d{4,24}$/.test(id))) throw new HttpError(400, 'Enter numeric account or role IDs.')
  return [...new Set(list)]
}

export async function prepareBot(payload, env) {
  if (payload.action !== 'bot-save') return payload
  const provider = payload.provider
  if (provider !== 'Telegram' && provider !== 'Discord') throw new HttpError(400, 'Choose a bot provider.')
  const token = short(payload.token, 200)
  const users = ids(payload.users)
  const roles = provider === 'Discord' ? ids(payload.roles) : []
  const channel = short(payload.channel, 25)
  const client = short(payload.client, 25)
  const publicKey = short(payload.publicKey, 64)
  if ((!users.length && !roles.length) || !/^-?\d{4,24}$/.test(channel)) throw new HttpError(400, 'Enter the allowed chat or guild and staff IDs.')
  if (provider === 'Telegram' && !/^\d{5,16}:[A-Za-z0-9_-]{20,100}$/.test(token)) throw new HttpError(400, 'Enter a valid Telegram bot token.')
  if (provider === 'Discord' && (!/^\d{12,24}$/.test(client) || !/^[a-f0-9]{64}$/i.test(publicKey) || (token && !/^[A-Za-z0-9._-]{25,200}$/.test(token)))) {
    throw new HttpError(400, 'Enter the Discord application ID and public key, with a valid token if supplied.')
  }
  const secret = randomToken()
  return {
    action: payload.action, appId: payload.appId, provider, users, roles, channel, client, publicKey,
    name: short(payload.name, 70) || provider, sealedBotToken: token ? await seal(env, token) : null,
    sealedBotSecret: await seal(env, secret), botSecretHash: await digest(secret),
    grants: Array.isArray(payload.grants) ? payload.grants.filter(item => grants.includes(item)) : [],
  }
}

export function botAction(data, payload, access) {
  if (access.role !== 'owner') throw new HttpError(403, 'Only the owner can configure bots.')
  if (payload.action === 'bot-disable') {
    const item = getRecord(data.platform.bots, payload.id, 'Bot')
    item.enabled = false
    item.registered = false
    return {}
  }
  if (payload.action !== 'bot-save') throw new HttpError(400, 'Unknown bot operation.')
  const { name, provider, users, roles, channel, client, publicKey, sealedBotToken, sealedBotSecret, botSecretHash, grants, appId } = payload
  getRecord(data.applications, appId, 'Application')
  if (data.platform.bots.length >= 50) throw new HttpError(409, 'Bot limit reached.')
  if (data.platform.bots.some(bot => bot.enabled && bot.provider === provider && (provider === 'Telegram' ? bot.channel === channel : bot.client === client && bot.channel === channel))) {
    throw new HttpError(409, 'Disable the existing connection before adding a replacement.')
  }
  const id = crypto.randomUUID()
  data.platform.bots.unshift({
    id, appId, name, provider, users, roles, channel, client, publicKey,
    sealedBotToken, sealedBotSecret, botSecretHash, grants, enabled: true,
    registered: false, createdAt: Date.now(),
  })
  return { id, endpoint: '/api/bots/' + id + '/updates' }
}

async function telegram(env, bot, method, payload = {}) {
  const token = await unseal(env, bot.sealedBotToken)
  const response = await fetch('https://api.telegram.org/bot' + token + '/' + method, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    redirect: 'error', signal: AbortSignal.timeout(6000),
  })
  const result = await response.json()
  if (!response.ok || !result.ok) throw new HttpError(502, 'Telegram did not accept the operation. Check the bot token and permissions.')
  return result.result
}

export async function synchronizeBot(env, bot, origin, operation) {
  const callback = origin + (env.API_PREFIX || '/api') + '/bots/' + bot.id + '/updates'
  if (bot.provider === 'Telegram') {
    if (operation === 'disconnect') {
      await telegram(env, bot, 'deleteWebhook')
      return { registered: false }
    }
    if (operation === 'status') {
      const info = await telegram(env, bot, 'getWebhookInfo')
      return { registered: info.url === callback }
    }
    const account = await telegram(env, bot, 'getMe')
    await telegram(env, bot, 'setWebhook', {
      url: callback, secret_token: await unseal(env, bot.sealedBotSecret),
      allowed_updates: ['message'], drop_pending_updates: false,
    })
    await telegram(env, bot, 'setMyCommands', { commands })
    return { registered: true, handle: short(account.username, 64) }
  }
  if (operation !== 'register') return { registered: operation === 'disconnect' ? false : !!bot.registered }
  if (!bot.sealedBotToken) throw new HttpError(400, 'Supply a Discord bot token to register the slash command.')
  const token = await unseal(env, bot.sealedBotToken)
  const response = await fetch('https://discord.com/api/v10/applications/' + bot.client + '/guilds/' + bot.channel + '/commands', {
    method: 'POST', headers: { Authorization: 'Bot ' + token, 'Content-Type': 'application/json' }, redirect: 'error',
    signal: AbortSignal.timeout(6000), body: JSON.stringify({
      name: 'license', description: 'Manage the application licensing workspace',
      options: [
        { name: 'action', description: 'License action', type: 3, required: true, choices: commands.map(item => ({ name: item.command, value: item.command })) },
        { name: 'reference', description: 'Support ID for key actions or days for create', type: 3 },
        { name: 'value', description: 'Days for time, device limit for create, or confirm for delete', type: 3 },
      ],
    }),
  })
  if (!response.ok) throw new HttpError(502, 'Discord did not accept the command registration. Check the token and installation scope.')
  await response.body?.cancel()
  return { registered: true }
}

export async function readBotUpdate(request, bot) {
  if (bot.provider === 'Telegram') {
    const header = request.headers.get('X-Telegram-Bot-Api-Secret-Token')
    if (!header || !equal(await digest(header), bot.botSecretHash)) throw new HttpError(401, 'The bot secret was not accepted.')
    const body = parseObject(await readBody(request))
    const message = body.message || {}
    const actor = String(message.from?.id || '')
    if (String(message.chat?.id) !== bot.channel || !bot.users.includes(actor) || message.from?.is_bot || message.sender_chat
      || !Number.isInteger(message.date) || Math.abs(Date.now() / 1000 - message.date) > 300
      || !Number.isSafeInteger(body.update_id)) {
      return null
    }
    const [label, ref, value] = short(message.text, 300).split(/\s+/)
    const [command, handle] = label.replace(/^\//, '').split('@')
    if (!label.startsWith('/') || !operations.includes(command) || (handle && bot.handle && handle.toLowerCase() !== bot.handle.toLowerCase())) return null
    return { eventId: String(body.update_id), actor, command, ref, value, private: message.chat.type === 'private', chat: message.chat.id }
  }
  const time = request.headers.get('X-Signature-Timestamp')
  const signature = request.headers.get('X-Signature-Ed25519')
  if (!/^\d{9,12}$/.test(time || '') || Math.abs(Date.now() / 1000 - Number(time)) > 300 || !/^[a-f0-9]{128}$/i.test(signature || '')) {
    throw new HttpError(401, 'Invalid Discord signature.')
  }
  const raw = await readBody(request)
  const key = await crypto.subtle.importKey('raw', bytesFromHex(bot.publicKey), 'Ed25519', false, ['verify'])
  if (!await crypto.subtle.verify('Ed25519', key, bytesFromHex(signature), encoder.encode(time + raw))) throw new HttpError(401, 'Invalid Discord signature.')
  const body = parseObject(raw)
  if (body.application_id !== bot.client) throw new HttpError(403, 'Interaction is outside this application.')
  if (body.type === 1) return { ping: true }
  const actor = String(body.member?.user?.id || '')
  const authorized = bot.users.includes(actor) || (Array.isArray(body.member?.roles) && body.member.roles.some(role => bot.roles.includes(role)))
  if (body.type !== 2 || body.guild_id !== bot.channel || body.data?.name !== 'license' || !/^\d{12,24}$/.test(body.id || '')
    || !actor || body.member.user.bot || !authorized) return null
  const values = Object.fromEntries((Array.isArray(body.data.options) ? body.data.options : []).map(option => [option.name, option.value]))
  if (!operations.includes(values.action)) return null
  return { eventId: body.id, actor, command: values.action, ref: values.reference, value: values.value, private: true }
}

function messageFor(data, bot, event, manageAuthorized) {
  const app = getRecord(data.applications, bot.appId, 'Application')
  if (event.command === 'status') return app.name + ' licensing bot is online.'
  const keys = data.licenses.filter(license => license.appId === app.id)
  if (event.command === 'stats') return app.name + ' · ' + keys.length + ' issued · ' + keys.filter(item => statusOf(item) === 'Active').length + ' active'
  const access = { role: 'manager', apps: [app.id], grants: bot.grants, email: bot.provider + ':' + event.actor }
  if (event.command === 'create') {
    if (!event.private) throw new HttpError(403, 'Issue keys in a private chat or through an ephemeral slash response.')
    const days = integer(event.ref ?? 30, 0, 3650, 'Days')
    const limit = integer(event.value ?? 1, 1, 100, 'Devices')
    return manageAuthorized(data, { action: 'generate', appId: app.id, days, limit, count: 1 }, access).keys[0]
  }
  const ref = short(event.ref, 128)
  const matches = keys.filter(item => ref && (item.id.slice(0, 8) === ref || item.key === ref))
  if (matches.length !== 1) throw new HttpError(404, 'Use the exact short support ID shown in the console.')
  const license = matches[0]
  if (event.command === 'lookup') return mask(license.key) + ' · ' + statusOf(license) + ' · ' + license.devices.length + '/' + license.limit + ' devices'
  if (event.command === 'delete' && event.value !== 'confirm') throw new HttpError(400, 'Supply confirm explicitly to delete this key.')
  manageAuthorized(data, {
    action: event.command === 'time' ? 'extend' : event.command, id: license.id,
    days: event.command === 'time' ? integer(event.value, -3650, 3650, 'Days') : undefined,
  }, access)
  return 'License updated · ' + license.id.slice(0, 8)
}

export function applyBotUpdate(data, bot, event, manageAuthorized) {
  const current = getRecord(data.platform.bots, bot.id, 'Bot')
  if (!current.enabled || current.botSecretHash !== bot.botSecretHash) return { text: 'Connection disabled.' }
  const now = Date.now()
  current.lastSeen = now
  if (event.ping) return { ping: true }
  if (data.platform.botEvents.some(item => item.botId === bot.id && item.eventId === event.eventId)) return { duplicate: true }
  // Refuse bursts that would overflow replay tracking within the signature window.
  data.platform.botEvents = data.platform.botEvents.filter(item => item.time >= now - 12 * 60_000)
  if (data.platform.botEvents.length >= 800) throw new HttpError(429, 'Bot activity limit reached. Retry later.')
  let result
  try { result = { text: messageFor(data, current, event, manageAuthorized), accepted: true } }
  catch (error) {
    if (!(error instanceof HttpError)) throw error
    result = { text: error.message, accepted: false }
  }
  data.platform.botEvents.unshift({ id: crypto.randomUUID(), appId: bot.appId, botId: bot.id, eventId: event.eventId, actor: event.actor, action: event.command, time: now, accepted: result.accepted })
  return result
}

export function botResponse(bot, event, result) {
  if (bot.provider === 'Telegram') {
    if (!event || result.duplicate) return json({ ok: true })
    return json({ method: 'sendMessage', chat_id: event.chat, text: result.text })
  }
  if (result.ping) return json({ type: 1 })
  return json({ type: 4, data: {
    content: result.duplicate ? 'This request was already processed.' : result.text || 'This account cannot use the licensing command.',
    flags: 64, allowed_mentions: { parse: [] },
  } })
}
