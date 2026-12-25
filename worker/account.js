import { HttpError, digest, equal, hex, passwordHash, randomToken, short } from './http.js'
import { bytesFromHex, seal, unseal } from './vault.js'

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const step = 30_000

function base32(bytes) {
  let bits = 0, word = 0, result = ''
  for (const byte of bytes) {
    word = (word << 8) | byte
    bits += 8
    while (bits >= 5) {
      bits -= 5
      result += alphabet[(word >>> bits) & 31]
    }
  }
  if (bits) result += alphabet[(word << (5 - bits)) & 31]
  return result
}

export async function totp(secret, counter) {
  const key = await crypto.subtle.importKey('raw', bytesFromHex(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign'])
  const data = new DataView(new ArrayBuffer(8))
  data.setBigUint64(0, BigInt(counter))
  const signature = new DataView(await crypto.subtle.sign('HMAC', key, data))
  const offset = signature.getUint8(19) & 15
  return String((signature.getUint32(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}

async function verifyTotp(env, encrypted, code, now = Date.now()) {
  if (!/^\d{6}$/.test(code)) return null
  const secret = await unseal(env, encrypted)
  const counter = Math.floor(now / step)
  for (const offset of [0, -1, 1]) {
    if (equal(await totp(secret, counter + offset), code)) return counter + offset
  }
  return null
}

export async function verifySecondFactor(env, account, code) {
  if (!account.totpSecret) return null
  const input = short(code, 64)
  const counter = await verifyTotp(env, account.totpSecret, input)
  if (counter !== null) return { state: account.totpSecret, counter }
  const recovery = /^[a-f0-9]{24}$/i.test(input) ? await digest(input.toLowerCase()) : ''
  if (recovery && account.recoveryHashes?.some(hash => equal(hash, recovery))) return { state: account.totpSecret, recovery }
  throw new HttpError(401, 'Enter a valid authenticator or recovery code.')
}

export function consumeSecondFactor(account, proof) {
  if (!account.totpSecret && !proof) return
  if (!proof || account.totpSecret !== proof.state) throw new HttpError(401, 'Security settings changed. Sign in again.')
  if (proof.recovery) {
    const old = account.recoveryHashes.length
    account.recoveryHashes = account.recoveryHashes.filter(hash => !equal(hash, proof.recovery))
    if (old === account.recoveryHashes.length) throw new HttpError(401, 'That recovery code was already used.')
  } else {
    if (proof.counter <= (account.lastTotp ?? -1)) throw new HttpError(401, 'That code was already used. Wait for a new code.')
    account.lastTotp = proof.counter
  }
}

export function portalSessionSummary(data, account, kind, currentHash) {
  return data.platform.portalSessions.filter(item => item.accountId === account.id && item.kind === kind && item.expiresAt > Date.now())
    .map(({ id, tokenHash, label, country, createdAt, expiresAt }) => ({
      id, label: label || 'Browser', country, createdAt, expiresAt, current: tokenHash === currentHash,
    }))
}

async function currentPassword(account, value) {
  const input = typeof value === 'string' && value.length <= 128 ? value : ''
  if (!equal(await passwordHash(input, account.salt), account.passwordHash)) throw new HttpError(403, 'Current password was not accepted.')
}

export async function prepareSecurity(action, env, payload, account) {
  const proof = { passwordHash: account.passwordHash }
  if (action === 'totp-start' || action === 'totp-disable' || action === 'password-change' || action === 'account-delete') {
    await currentPassword(account, payload.current)
    if (account.totpSecret) proof.second = await verifySecondFactor(env, account, payload.code)
  }
  if (action === 'totp-start') {
    if (account.totpSecret) throw new HttpError(409, 'Turn off the existing authenticator before replacing it.')
    const secret = crypto.getRandomValues(new Uint8Array(20))
    const value = base32(secret)
    return { ...proof, pending: await seal(env, hex(secret)), value, uri: 'otpauth://totp/' + encodeURIComponent('License Console:' + account.email) + '?secret=' + value + '&issuer=License%20Console&algorithm=SHA1&digits=6&period=30' }
  }
  if (action === 'totp-confirm') {
    if (!account.totpPending || account.totpPendingUntil < Date.now()) throw new HttpError(409, 'Start enrollment again.')
    const counter = await verifyTotp(env, account.totpPending, short(payload.code, 8))
    if (counter === null) throw new HttpError(400, 'The authenticator code was not accepted.')
    const codes = Array.from({ length: 8 }, () => randomToken().slice(0, 24))
    return { ...proof, pending: account.totpPending, counter, codes, hashes: await Promise.all(codes.map(digest)) }
  }
  if (action === 'password-change') {
    if (typeof payload.password !== 'string' || payload.password.length < 12 || payload.password.length > 128) {
      throw new HttpError(400, 'Use a new password with 12–128 characters.')
    }
    const salt = randomToken()
    return { ...proof, salt, newHash: await passwordHash(payload.password, salt) }
  }
  if (action === 'account-delete' && payload.confirm !== 'DELETE') throw new HttpError(400, 'Type DELETE to confirm.')
  return proof
}

export function securityAction(data, kind, account, currentHash, action, payload, proof) {
  const sessions = data.platform.portalSessions
  if (action === 'browser-revoke') {
    data.platform.portalSessions = sessions.filter(session => !(session.accountId === account.id && session.kind === kind &&
      (payload.id === 'others' ? session.tokenHash !== currentHash : session.id === payload.id)))
    return {}
  }
  if (action === 'preferences') {
    const timeZone = short(payload.timeZone, 80)
    if (timeZone) {
      try { new Intl.DateTimeFormat('en', { timeZone }) } catch { throw new HttpError(400, 'Use a valid IANA time zone, such as Europe/London.') }
    }
    account.preferences = { displayName: short(payload.displayName, 64), timeZone, hour12: !!payload.hour12 }
    return {}
  }
  if (!equal(account.passwordHash, proof.passwordHash)) throw new HttpError(409, 'Security settings changed. Re-enter your password.')
  if (proof.second) consumeSecondFactor(account, proof.second)
  if (action === 'totp-start') {
    account.totpPending = proof.pending
    account.totpPendingUntil = Date.now() + 10 * 60_000
    return { setupSecret: proof.value, authUri: proof.uri }
  }
  if (action === 'totp-confirm') {
    if (!equal(account.totpPending, proof.pending) || account.totpPendingUntil < Date.now()) throw new HttpError(409, 'Start enrollment again.')
    account.totpSecret = proof.pending
    account.lastTotp = proof.counter
    account.recoveryHashes = proof.hashes
    delete account.totpPending
    delete account.totpPendingUntil
  } else if (action === 'totp-disable') {
    if (!proof.second) throw new HttpError(409, 'No authenticator is enabled.')
    delete account.totpSecret
    delete account.totpPending
    delete account.totpPendingUntil
    delete account.lastTotp
    delete account.recoveryHashes
  } else if (action === 'password-change') {
    account.passwordHash = proof.newHash
    account.salt = proof.salt
  } else if (action === 'account-delete') {
    const now = Date.now()
    account.enabled = false
    account.email = account.id + '@deleted.invalid'
    account.username = 'Deleted account ' + account.id.slice(0, 8)
    account.note = ''
    account.deletedAt = now
    delete account.preferences
    delete account.passwordHash
    delete account.salt
    delete account.totpSecret
    delete account.recoveryHashes
    delete account.totpPending
    delete account.totpPendingUntil
    delete account.lastTotp
    // Retain order and license audit records while removing customer-supplied conversations.
    data.platform.threads = data.platform.threads.filter(thread => thread.accountId !== account.id)
    for (const session of data.platform.sessions) if (session.customerId === account.id && !session.endedAt) session.endedAt = now
    for (const license of data.licenses) if (license.customerId === account.id) {
      license.banned = true
      license.devices = []
    }
  } else throw new HttpError(400, 'Unknown security action.')
  data.platform.portalSessions = sessions.filter(session => session.accountId !== account.id || session.kind !== kind ||
    (action !== 'account-delete' && session.tokenHash === currentHash))
  if (action === 'password-change' || action === 'totp-confirm' || action === 'totp-disable') {
    for (const session of data.platform.sessions) if (session.customerId === account.id && !session.endedAt) session.endedAt = Date.now()
  }
  return action === 'totp-confirm' ? { recoveryCodes: proof.codes } : {}
}
