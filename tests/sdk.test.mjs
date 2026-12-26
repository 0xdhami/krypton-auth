import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openSession } from '../sdk/krypton-sdk.mjs'

const configuration = {
  endpoint: 'https://example.test/api/sandbox/v1/',
  appId: 'studio', key: 'license', deviceId: 'installation', version: '1.0.0', appSecret: 'secret',
}

const flush = () => new Promise(resolve => setImmediate(resolve))

test('checks in automatically and revokes access on the first refusal', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let checks = 0
  const requests = t.mock.method(globalThis, 'fetch', async (url, options) => {
    const route = url.pathname.split('/').at(-1)
    if (route === 'sign-in') return Response.json({ valid: true, token: 'session' })
    assert.equal(options.headers.Authorization, 'Bearer session')
    assert.equal(options.body, undefined)
    return ++checks === 1
      ? Response.json({ valid: true })
      : new Response(null, { status: 403 })
  })
  const session = await openSession(configuration)
  const [signIn, options] = requests.mock.calls[0].arguments
  assert.equal(signIn.href, configuration.endpoint + 'sign-in')
  assert.equal(options.redirect, 'error')
  assert.equal(options.headers.Authorization, 'Bearer secret')
  assert.deepEqual(JSON.parse(options.body), {
    appId: 'studio', key: 'license', deviceId: 'installation', version: '1.0.0',
  })

  t.mock.timers.tick(29_999)
  assert.equal(requests.mock.callCount(), 1)
  t.mock.timers.tick(1)
  await flush()
  assert.equal(session.signal.aborted, false)
  t.mock.timers.tick(30_000)
  await flush()
  assert.throws(() => session.signal.throwIfAborted(), /403/)
  await session.close()
  t.mock.timers.tick(60_000)
  assert.equal(requests.mock.callCount(), 3)
})

test('fails closed on transport errors and successful HTTP replies that deny access', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const check of [
    () => { throw new TypeError('Offline') },
    () => Response.json({ valid: false }),
    () => new Response('not JSON'),
  ]) {
    const fetch = t.mock.method(globalThis, 'fetch', async url =>
      url.pathname.endsWith('/sign-in') ? Response.json({ valid: true, token: 'session' }) : check())
    const session = await openSession(configuration)
    t.mock.timers.tick(30_000)
    await flush()
    assert.equal(session.signal.aborted, true)
    fetch.mock.restore()
  }
})

test('close disables access immediately, sends end once, and cancels future checks', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const fetch = t.mock.method(globalThis, 'fetch', async url =>
    url.pathname.endsWith('/sign-in') ? Response.json({ valid: true, token: 'session' }) : Response.json({ valid: false }))
  const session = await openSession(configuration)
  const closing = session.close()
  assert.equal(session.signal.aborted, true)
  assert.equal(session.close(), closing)
  await closing
  t.mock.timers.tick(60_000)
  assert.deepEqual(fetch.mock.calls.map(call => call.arguments[0].href), [
    configuration.endpoint + 'sign-in',
    configuration.endpoint + 'end',
  ])
})
