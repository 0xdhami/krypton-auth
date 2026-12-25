import { HttpError, hex, randomToken, short } from './http.js'
import { authorize, getRecord } from './platform.js'

const encoder = new TextEncoder()
const decoder = new TextDecoder()
const bytes = value => Uint8Array.from(value.match(/../g), pair => parseInt(pair, 16))
const attempts = [0, 60_000, 5 * 60_000, 30 * 60_000, 2 * 60 * 60_000]

async function vaultKey(env) {
  if (!/^[a-f0-9]{64}$/i.test(env.CONSOLE_VAULT_KEY || '')) throw new HttpError(503, 'Integration vault is unavailable.')
  return crypto.subtle.importKey('raw', bytes(env.CONSOLE_VAULT_KEY), 'AES-GCM', false, ['encrypt', 'decrypt'])
}

async function seal(env, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await vaultKey(env), encoder.encode(value))
  return hex(iv) + ':' + hex(ciphertext)
}

async function unseal(env, sealed) {
  const [iv, payload] = sealed.split(':')
  return decoder.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(iv) }, await vaultKey(env), bytes(payload)))
}

function targetFor(input, env) {
  let url
  try { url = new URL(input) } catch { throw new HttpError(400, 'Enter a valid HTTPS webhook URL.') }
  const discord = url.hostname === 'discord.com' && /^\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+$/.test(url.pathname)
  const allowed = (env.CONSOLE_WEBHOOK_HOSTS || '').toLowerCase().split(',').map(host => host.trim())
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash || (!discord && !allowed.includes(url.hostname))) {
    throw new HttpError(400, 'Use a Discord webhook or a workspace-approved HTTPS host.')
  }
  if (discord && url.search) throw new HttpError(400, 'Use the base Discord webhook URL without a query string.')
  return { url, discord }
}

const topics = {
  License: /^(License|Application licenses revoked|Licenses imported)/,
  Security: /^(Access rule|Session ended|Device reset)/,
  Commerce: /^(Store|Reseller)/,
  Content: /^(Release|Application content)/,
}

export async function prepareWebhook(payload, env) {
  if (payload.action !== 'webhook-save') return payload
  const { url, discord } = targetFor(short(payload.url, 1400), env)
  const secret = randomToken()
  const name = short(payload.name, 100)
  const topic = payload.topic === 'All' || Object.hasOwn(topics, payload.topic) ? payload.topic : 'All'
  if (!name) throw new HttpError(400, 'Enter a webhook name.')
  return {
    action: payload.action, appId: payload.appId, name, topic, discord, host: url.hostname,
    sealedTarget: await seal(env, url.toString()), sealedSecret: await seal(env, secret), secret,
  }
}

function queueJob(data, hook, event) {
  const list = data.platform.deliveries
  if (list.length >= 500) {
    const oldestTerminal = list.findLastIndex(job => ['Delivered', 'Failed'].includes(job.status))
    if (oldestTerminal < 0) {
      data.platform.deliveryOverflow = (data.platform.deliveryOverflow || 0) + 1
      return false
    }
    list.splice(oldestTerminal, 1)
  }
  list.unshift({
    id: crypto.randomUUID(), webhookId: hook.id, appId: hook.appId, createdAt: Date.now(),
    status: 'Queued', attempt: 0, nextAt: Date.now(), event: {
      eventId: event.id, type: event.type, appId: event.appId, time: event.time,
    },
  })
  return true
}

export function enqueueEvent(data, event) {
  for (const hook of data.platform?.webhooks || []) {
    if (hook.enabled && hook.appId === event.appId && (hook.topic === 'All' || topics[hook.topic]?.test(event.type))) queueJob(data, hook, event)
  }
}

export function webhookAction(data, payload, access) {
  if (access.role !== 'owner') throw new HttpError(403, 'Only the owner can manage webhook destinations.')
  const list = data.platform.webhooks
  if (payload.action === 'webhook-save') {
    const app = getRecord(data.applications, payload.appId, 'Application')
    authorize(access, app.id, true)
    if (list.length >= 50) throw new HttpError(409, 'This workspace has reached its webhook limit.')
    const { name, topic, host, discord, sealedTarget, sealedSecret } = payload
    list.unshift({ id: crypto.randomUUID(), appId: app.id, name, topic, host, discord, sealedTarget, sealedSecret, enabled: true, failures: 0 })
    return { secret: payload.secret }
  }
  const hook = getRecord(list, payload.id, 'Webhook')
  if (payload.action === 'webhook-toggle') {
    hook.enabled = !hook.enabled
    if (hook.enabled) hook.failures = 0
  } else if (payload.action === 'webhook-test') {
    if (!hook.enabled) throw new HttpError(409, 'Enable the destination before testing.')
    if (!queueJob(data, hook, { id: crypto.randomUUID(), type: 'Test', appId: hook.appId, time: Date.now() })) {
      throw new HttpError(409, 'The delivery queue is full.')
    }
  } else throw new HttpError(400, 'Unknown webhook action.')
  return {}
}

function due(data, now) {
  return data.platform.deliveries.findLast(job => job.nextAt <= now &&
    (job.status === 'Queued' || (job.status === 'Sending' && job.claimUntil <= now)) &&
    data.platform.webhooks.some(hook => hook.id === job.webhookId && hook.enabled))
}

export async function deliverDue(env, readWorkspace, updateWorkspace, transport = fetch) {
  for (let n = 0; n < 3; n++) {
    if (!due((await readWorkspace(env.DB, 'live')).data, Date.now())) return
    const { result: claim } = await updateWorkspace(env.DB, 'live', data => {
      const now = Date.now()
      const job = due(data, now)
      if (!job) return null
      job.status = 'Sending'
      job.claimUntil = now + 30_000
      job.claimId = crypto.randomUUID()
      return { job, hook: data.platform.webhooks.find(hook => hook.id === job.webhookId) }
    })
    if (!claim) return
    const { job, hook } = claim
    let status
    let delivered = false
    try {
      const { url, discord } = targetFor(await unseal(env, hook.sealedTarget), env)
      const secret = await unseal(env, hook.sealedSecret)
      const timestamp = Math.floor(Date.now() / 1000)
      const body = JSON.stringify(discord ? {
        content: 'License Console · ' + job.event.type + '\nEvent: ' + job.event.eventId,
        allowed_mentions: { parse: [] },
      } : job.event)
      const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
      const signature = hex(await crypto.subtle.sign('HMAC', key, encoder.encode(timestamp + '.' + body)))
      const response = await transport(url, {
        method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(7000),
        headers: {
          'Content-Type': 'application/json', 'X-License-Event': job.event.eventId,
          'X-License-Timestamp': String(timestamp), 'X-License-Signature': 'v1=' + signature,
        },
      })
      status = response.status
      delivered = response.ok
      await response.body?.cancel()
    } catch { status = null }
    await updateWorkspace(env.DB, 'live', data => {
      const current = data.platform.deliveries.find(item => item.id === job.id)
      const destination = data.platform.webhooks.find(item => item.id === hook.id)
      if (!current || current.claimId !== job.claimId) return
      current.attempt++
      current.responseCode = status
      current.status = delivered ? 'Delivered' : current.attempt < attempts.length ? 'Queued' : 'Failed'
      current.nextAt = current.status === 'Queued' ? Date.now() + attempts[current.attempt] : null
      delete current.claimId
      delete current.claimUntil
      if (destination) {
        destination.failures = delivered ? 0 : destination.failures + 1
        if (destination.failures >= attempts.length) destination.enabled = false
      }
    })
  }
}
