import { HttpError, hex } from './http.js'

export const encoder = new TextEncoder()
const decoder = new TextDecoder()
export const bytesFromHex = value => Uint8Array.from(value.match(/../g) || [], pair => parseInt(pair, 16))

async function vaultKey(env) {
  if (!/^[a-f0-9]{64}$/i.test(env.CONSOLE_VAULT_KEY || '')) throw new HttpError(503, 'Integration vault is unavailable.')
  return crypto.subtle.importKey('raw', bytesFromHex(env.CONSOLE_VAULT_KEY), 'AES-GCM', false, ['encrypt', 'decrypt'])
}

export async function seal(env, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await vaultKey(env), encoder.encode(value))
  return hex(iv) + ':' + hex(ciphertext)
}

export async function unseal(env, sealed) {
  const [iv, payload] = sealed.split(':')
  return decoder.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytesFromHex(iv) }, await vaultKey(env), bytesFromHex(payload)))
}

export async function hmac(secret, value, algorithm = 'SHA-256') {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: algorithm }, false, ['sign'])
  return hex(await crypto.subtle.sign('HMAC', key, encoder.encode(value)))
}
