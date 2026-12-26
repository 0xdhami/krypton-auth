import { DAY, statusOf } from '../../model.js'

export const sources = {
  generated: 'Generated', imported: 'Imported', store: 'Store', reseller: 'Reseller',
  trial: 'Registration trial', unknown: 'Unknown',
}

export function licenseSource(license) {
  if (license.resellerId) return 'reseller'
  if (Object.hasOwn(sources, license.source)) return license.source
  if (license.issuer === 'Signed store') return 'store'
  if (license.issuer === 'Customer registration') return 'trial'
  return 'unknown'
}

function localDate(value, offset) {
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(0)
  date.setFullYear(year, month - 1, day + offset)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

export function filterKeys(data, customers, filters, now = Date.now()) {
  const { query, status, appFilter, durationFilter, issuedFilter, source, from, until, oldest } = filters
  const search = query.trim().toLowerCase()
  const start = Math.max(from ? localDate(from, 0) : -Infinity, issuedFilter ? now - Number(issuedFilter) * DAY : -Infinity)
  const end = until ? localDate(until, 1) : Infinity
  const apps = new Map(data.applications.map(app => [app.id, app.name]))
  return data.licenses.filter(license => {
    if ((appFilter && license.appId !== appFilter) || (status !== 'All statuses' && statusOf(license, now) !== status)) return false
    const duration = !license.duration ? 'lifetime' : license.duration <= 30 * DAY ? 'short' : 'long'
    if ((durationFilter && duration !== durationFilter) || (source && licenseSource(license) !== source)) return false
    if (license.createdAt < start || license.createdAt >= end) return false
    if (!search) return true
    const customer = customers.get(license.customerId)
    const values = [license.id, license.key, license.note, apps.get(license.appId), customer?.username, customer?.email,
      ...license.devices.map(device => device.id)]
    return values.some(value => typeof value === 'string' && value.toLowerCase().includes(search))
  }).sort((a, b) => oldest ? a.createdAt - b.createdAt : b.createdAt - a.createdAt)
}
