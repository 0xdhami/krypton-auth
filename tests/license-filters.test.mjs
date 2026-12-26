import assert from 'node:assert/strict'
import test from 'node:test'
import { filterKeys, licenseSource } from '../src/features/licenses/filters.js'
import { mask } from '../worker/http.js'

test('key source uses recorded provenance and recognizes legacy store, trial, and reseller keys', () => {
  assert.equal(licenseSource({ source: 'imported' }), 'imported')
  assert.equal(licenseSource({ issuer: 'Signed store' }), 'store')
  assert.equal(licenseSource({ issuer: 'Customer registration' }), 'trial')
  assert.equal(licenseSource({ resellerId: 'partner' }), 'reseller')
  assert.equal(licenseSource({ issuer: 'owner@example.test' }), 'unknown')
})

test('key filters combine customer search, source, and inclusive local issue dates', () => {
  const key = (id, year, month, day, hour, source = 'imported') => ({
    id, appId: 'app', source, customerId: 'customer', devices: [],
    createdAt: new Date(year, month - 1, day, hour).getTime(),
  })
  const data = { applications: [{ id: 'app', name: 'Desktop app' }], licenses: [
    key('late', 2025, 3, 9, 23), key('outside', 2025, 3, 10, 0),
    key('early', 2025, 3, 9, 0), key('generated', 2025, 3, 9, 12, 'generated'),
    key('previous', 2025, 3, 8, 23),
  ] }
  const customers = new Map([['customer', { username: 'Riley', email: 'riley@example.test' }]])
  const filters = { query: ' RILEY@ ', status: 'Unused', source: 'imported', from: '2025-03-09', until: '2025-03-09' }
  assert.deepEqual(filterKeys(data, customers, filters).map(key => key.id), ['late', 'early'])
  assert.deepEqual(filterKeys(data, customers, { ...filters, oldest: true }).map(key => key.id), ['early', 'late'])
})

test('masking hides part of the shortest accepted imported keys', () => {
  assert.equal(mask('ABCDEFGH'), 'ABCD…')
  assert.equal(mask('LIC-12345678-12345678-12345678'), 'LIC-1234…')
})
