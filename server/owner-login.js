import { digest, equal, HttpError, json, parseObject, passwordHash, randomToken, rateLimit, readBody } from '../worker/http.js'

const lifetime = 8 * 60 * 60
const cookieName = '__Host-licensify_owner'
const cookie = (value, maxAge) => ({ 'Set-Cookie': cookieName + '=' + value + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' + maxAge })

export function ownerAuth(env) {
  const email = env.LICENSIFY_OWNER_EMAIL?.trim().toLowerCase()
  const [salt, hash, extra] = (env.LICENSIFY_OWNER_PASSWORD_HASH || '').split(':')
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || extra !== undefined ||
      !/^[a-f0-9]{64}$/.test(salt || '') || !/^[a-f0-9]{64}$/.test(hash || '')) return null
  return { email, salt, hash }
}

function sessionToken(request) {
  const token = request.headers.get('cookie')?.split(/;\s*/).find(part => part.startsWith(cookieName + '='))?.slice(cookieName.length + 1)
  return /^[a-f0-9]{64}$/.test(token || '') ? token : ''
}

const credentialVersion = owner => digest(owner.email + ':' + owner.salt + ':' + owner.hash)

export async function hasOwnerSession(request, db, owner) {
  const token = sessionToken(request)
  if (!token || !owner) return false
  const [tokenHash, version] = await Promise.all([digest(token), credentialVersion(owner)])
  const rows = await db.query('SELECT 1 FROM owner_sessions WHERE token_hash = $1 AND credential_version = $2 AND expires_at > $3',
    [tokenHash, version, Date.now()])
  return rows.length === 1
}

export async function ownerAction(request, db, owner, action) {
  if (request.method !== 'POST') throw new HttpError(405, 'Use POST.')
  if (request.headers.get('origin') !== new URL(request.url).origin) throw new HttpError(403, 'Open Krypton Auth to sign in or out.')
  if (action === 'logout') {
    const token = sessionToken(request)
    if (token) await db.query('DELETE FROM owner_sessions WHERE token_hash = $1', [await digest(token)])
    return json({ signedIn: false }, 200, cookie('', 0))
  }
  if (!owner) throw new HttpError(503, 'Owner login is unavailable. Check the deployment configuration.')
  await rateLimit(db, request, 'owner-login', 6)
  const body = parseObject(await readBody(request, 2048))
  const password = typeof body.password === 'string' && body.password.length <= 128 ? body.password : ''
  if (!equal(await passwordHash(password, owner.salt), owner.hash)) throw new HttpError(401, 'The owner password was not accepted.')
  const token = randomToken()
  const [tokenHash, version] = await Promise.all([digest(token), credentialVersion(owner)])
  if (Math.random() < 0.1) await db.query('DELETE FROM owner_sessions WHERE expires_at <= $1', [Date.now()])
  await db.query('INSERT INTO owner_sessions (token_hash, credential_version, expires_at) VALUES ($1, $2, $3)',
    [tokenHash, version, Date.now() + lifetime * 1000])
  return json({ signedIn: true }, 200, cookie(token, lifetime))
}
