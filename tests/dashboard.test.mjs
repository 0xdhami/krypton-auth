import assert from 'node:assert/strict'
import test from 'node:test'
import { dashboardData } from '../src/features/dashboard/dashboard-model.js'
import { DAY } from '../src/model.js'

test('dashboard metrics use the selected period and count only eligible live sessions', () => {
  const now = new Date(2026, 11, 25, 12).getTime()
  const apps = [{ id: 'primary' }, { id: 'disabled', disabled: true }]
  const key = (id, appId, expiresAt = null, detail = {}) => ({
    id, appId, expiresAt, createdAt: now - DAY, activatedAt: now - DAY,
    devices: [{ id: 'pc' }], ...detail,
  })
  const license = key('license', 'primary', now + DAY)
  const blocked = key('blocked', 'disabled')
  const banned = key('banned', 'primary', now + DAY, { banned: true })
  const session = (id, license, detail = {}) => ({
    id, appId: license.appId, licenseId: license.id, deviceId: 'pc',
    createdAt: now - 60_000, last: now - 30_000, ...detail,
  })
  const data = {
    applications: apps, licenses: [license, blocked, banned], events: [
      { id: 'activation', type: 'Activation', time: now - DAY },
      { id: 'revoked', type: 'License banned', time: now - DAY },
    ],
    platform: {
      sessions: [
        session('online', license, { country: 'US' }),
        session('ended', license, { country: 'CA', endedAt: now - 3_000 }),
        session('stale', license, { country: 'GB', last: now - 120_001 }),
        session('blocked', blocked),
        session('banned', banned),
        session('detached', license, { deviceId: 'detached' }),
        session('previous', license, { createdAt: now - 8 * DAY, last: now - 8 * DAY }),
      ],
      resets: [{ status: 'Waiting', createdAt: now - DAY }],
      refusals: [{ id: 'refused', reason: 'Application disabled', time: now - DAY }],
    },
  }
  const stats = dashboardData(data, 7, now)
  assert.deepEqual(stats.live.map(item => item.id), ['online'])
  assert.equal(stats.metrics.signins.count, 6)
  assert.equal(stats.metrics.signins.previous, 1)
  assert.equal(stats.metrics.expiring.count, 1)
  assert.equal(stats.metrics.active.periodCount, 1)
  assert.equal(stats.metrics.resets.count, 1)
  assert.deepEqual(stats.flagged.map(item => [item.license.id, item.countries]), [['license', 3]])
  assert.deepEqual(stats.activity.filter(item => item.important).map(item => item.type), ['License banned', 'Sign-in refused'])
  assert.equal(stats.mostUsed[0].count, 4)
  assert.equal(dashboardData(data, 14, now).metrics.signins.count, 7)
})
