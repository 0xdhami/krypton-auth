import { digest, equal, HttpError, json, parseObject, passwordHash, randomToken, rateLimit, readBody } from '../worker/http.js'

const lifetime = 8 * 60 * 60
const name = '__Host-licensify_workspace'
const cookie = (value, age) => ({ 'Set-Cookie': name + '=' + value + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' + age })

let migration
export function ensureWorkspaceAccounts(db) {
  migration ||= db.query(`CREATE TABLE IF NOT EXISTS workspace_accounts (
    id UUID PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    salt TEXT NOT NULL,
    password_hash TEXT NOT NULL
  )`).then(() => db.query(`CREATE TABLE IF NOT EXISTS workspace_account_sessions (
    token_hash TEXT PRIMARY KEY,
    account_id UUID NOT NULL REFERENCES workspace_accounts(id) ON DELETE CASCADE,
    expires_at BIGINT NOT NULL
  )`)).catch(error => { migration = undefined; throw error })
  return migration
}

function sessionToken(request) {
  const token = request.headers.get('cookie')?.split(/;\s*/).find(part => part.startsWith(name + '='))?.slice(name.length + 1)
  return /^[a-f0-9]{64}$/.test(token || '') ? token : ''
}

export async function workspaceSession(request, db) {
  const token = sessionToken(request)
  if (!token) return null
  const [account] = await db.query(`SELECT accounts.id, accounts.email
    FROM workspace_account_sessions sessions JOIN workspace_accounts accounts ON accounts.id = sessions.account_id
    WHERE sessions.token_hash = $1 AND sessions.expires_at > $2`, [await digest(token), Date.now()])
  return account || null
}

export async function workspaceAccountAction(request, db, action) {
  if (request.method !== 'POST') throw new HttpError(405, 'Use POST.')
  if (request.headers.get('origin') !== new URL(request.url).origin) throw new HttpError(403, 'Open Krypton Auth to manage your sign-in.')
  if (action === 'logout') {
    const token = sessionToken(request)
    if (token) await db.query('DELETE FROM workspace_account_sessions WHERE token_hash = $1', [await digest(token)])
    return json({ signedIn: false }, 200, cookie('', 0))
  }
  const register = action === 'register'
  await rateLimit(db, request, 'workspace-' + action, register ? 4 : 8)
  const body = parseObject(await readBody(request, 2048))
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  const password = typeof body.password === 'string' && body.password.length <= 128 ? body.password : ''
  if (email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'Enter a valid email address.')
  let id
  if (register) {
    if (password.length < 12) throw new HttpError(400, 'Use at least 12 characters for your password.')
    const salt = randomToken()
    const [account] = await db.query(`INSERT INTO workspace_accounts (id, email, salt, password_hash)
      VALUES ($1, $2, $3, $4) ON CONFLICT (email) DO NOTHING RETURNING id`, [crypto.randomUUID(), email, salt, await passwordHash(password, salt)])
    if (!account) throw new HttpError(409, 'An account with this email already exists. Sign in instead.')
    id = account.id
  } else {
    await rateLimit(db, request, 'workspace-login-email', 12, email)
    const [account] = await db.query('SELECT id, salt, password_hash FROM workspace_accounts WHERE email = $1', [email])
    const hash = await passwordHash(password, account?.salt || '0'.repeat(64))
    if (!account || !equal(hash, account.password_hash)) throw new HttpError(401, 'The email or password was not accepted.')
    id = account.id
  }
  const token = randomToken()
  if (Math.random() < 0.1) await db.query('DELETE FROM workspace_account_sessions WHERE expires_at <= $1', [Date.now()])
  await db.query('INSERT INTO workspace_account_sessions (token_hash, account_id, expires_at) VALUES ($1, $2, $3)',
    [await digest(token), id, Date.now() + lifetime * 1000])
  return json({ workspace: id }, register ? 201 : 200, cookie(token, lifetime))
}
