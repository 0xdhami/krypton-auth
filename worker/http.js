export class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

export const short = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : ''
export const mask = key => key.slice(0, Math.min(8, Math.floor(key.length / 2))) + '…'

export function json(body, status = 200, extraHeaders = {}) {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extraHeaders },
  })
}

export function integer(value, min, max, label) {
  const parsed = Number(value)
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new HttpError(400, label + ' must be between ' + min + ' and ' + max + '.')
  }
  return parsed
}

const encoder = new TextEncoder()
export const hex = bytes => Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
export const randomToken = () => hex(crypto.getRandomValues(new Uint8Array(32)))
export const digest = async value => hex(await crypto.subtle.digest('SHA-256', encoder.encode(value)))

export async function passwordHash(password, salt) {
  const base = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits'])
  return hex(await crypto.subtle.deriveBits({
    name: 'PBKDF2', hash: 'SHA-256', salt: encoder.encode(salt), iterations: 600_000,
  }, base, 256))
}

export function equal(a, b) {
  if (!a || !b || a.length !== b.length) return false
  let difference = 0
  for (let index = 0; index < a.length; index++) difference |= a.charCodeAt(index) ^ b.charCodeAt(index)
  return difference === 0
}

export async function readBody(request, max = 180_000) {
  const reader = request.body?.getReader()
  if (!reader) throw new HttpError(400, 'Send a JSON object.')
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let text = ''
  let length = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      length += value.byteLength
      if (length > max) throw new HttpError(413, 'Request is too large.')
      text += decoder.decode(value, { stream: true })
    }
    return text + decoder.decode()
  } catch (error) {
    await reader.cancel().catch(() => {})
    if (error instanceof HttpError) throw error
    throw new HttpError(400, 'The body must be valid UTF-8.')
  }
}

export function parseObject(text) {
  try {
    const value = JSON.parse(text)
    if (value && typeof value === 'object' && !Array.isArray(value)) return value
  } catch {}
  throw new HttpError(400, 'Send a JSON object.')
}

export async function rateLimit(db, request, scope, limit, identity = request.headers.get('CF-Connecting-IP') || 'local') {
  const id = await digest(scope + ':' + identity)
  const window = Math.floor(Date.now() / 60_000)
  const result = await db.prepare(
    'INSERT INTO rate_windows (id, "window", hits) VALUES (?, ?, 1) ON CONFLICT(id) DO UPDATE SET hits = CASE WHEN rate_windows."window" = excluded."window" THEN rate_windows.hits + 1 ELSE 1 END, "window" = excluded."window" RETURNING hits'
  ).bind(id, window).first()
  if (result.hits > limit) throw new HttpError(429, 'Too many requests. Try again in a minute.')
  if (result.hits === 1 && Math.random() < 0.01) {
    await db.prepare('DELETE FROM rate_windows WHERE "window" < ?').bind(window - 1440).run()
  }
}
