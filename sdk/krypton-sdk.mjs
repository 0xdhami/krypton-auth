const HEARTBEAT_MS = 30_000
const REQUEST_TIMEOUT_MS = 10_000

export async function openSession({ endpoint, appId, key, deviceId, version, appSecret }) {
  const base = new URL(endpoint)
  if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash) {
    throw new Error('Provide an HTTPS Program API base URL.')
  }
  if (!base.pathname.endsWith('/')) base.pathname += '/'
  if (![appId, key, deviceId, version].every(value => typeof value === 'string' && value.trim())) {
    throw new Error('Provide the application ID, license key, installation ID, and app version.')
  }

  async function post(route, token, body) {
    const response = await fetch(new URL(route, base), {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: {
        ...(token && { Authorization: 'Bearer ' + token }),
        ...(body && { 'Content-Type': 'application/json' }),
      },
      body: JSON.stringify(body),
    })
    if (!response.ok) throw new Error('Licensing request failed (HTTP ' + response.status + ').')
    return response.json()
  }

  const login = await post('sign-in', appSecret, { appId, key, deviceId, version })
  if (login?.valid !== true || typeof login.token !== 'string' || !login.token.trim()) {
    throw new Error('The license session was not granted.')
  }

  const access = new AbortController()
  let timer
  let pending
  let closing
  function schedule() {
    timer = setTimeout(() => { pending = heartbeat() }, HEARTBEAT_MS)
    timer.unref()
  }
  async function heartbeat() {
    try {
      const reply = await post('heartbeat', login.token)
      if (reply?.valid !== true) throw new Error('License heartbeat refused.')
    } catch (error) {
      if (!access.signal.aborted) access.abort(error)
      return
    }
    if (!access.signal.aborted) schedule()
  }
  schedule()

  return {
    signal: access.signal,
    close() {
      if (closing) return closing
      if (access.signal.aborted) return Promise.resolve()
      clearTimeout(timer)
      closing = Promise.resolve(pending).then(() => post('end', login.token)).then(() => {})
      access.abort(new Error('License session closed.'))
      return closing
    },
  }
}
