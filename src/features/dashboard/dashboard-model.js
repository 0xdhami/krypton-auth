import { DAY, statusOf } from '../../model.js'

export const dashboardRanges = [7, 14, 30]
export const metricIds = ['active', 'online', 'signins', 'issued', 'expiring', 'resets']

function midnight(time, offset = 0) {
  const day = new Date(time)
  day.setHours(0, 0, 0, 0)
  day.setDate(day.getDate() + offset)
  return day.getTime()
}

function daysStarting(today, length, offset) {
  return Array.from({ length }, (_, index) => midnight(today, offset + index))
}

function trend(days, items, timestamp) {
  const counts = new Map(days.map(day => [day, 0]))
  for (const item of items) {
    const day = midnight(timestamp(item))
    if (counts.has(day)) counts.set(day, counts.get(day) + 1)
  }
  return [...counts].map(([day, count]) => ({ day, count }))
}

const total = points => points.reduce((sum, { count }) => sum + count, 0)
const importantEvent = /\b(refused|banned|paused|revoked|removed|deleted|ended|blocked|requested|rejected|refund(?:ed)?|failed)\b/i

export function dashboardData(data, days, now = Date.now()) {
  const timeDays = daysStarting(now, days, 1 - days)
  const previousDays = daysStarting(now, days, 1 - days * 2)
  const futureDays = daysStarting(now, days, 0)
  const platform = data.platform || {}
  const sessions = (platform.sessions || []).filter(session => session.createdAt <= now)
  const resets = (platform.resets || []).filter(request => request.createdAt <= now)
  const currentlyActive = data.licenses.filter(license => statusOf(license, now) === 'Active')
  const appsById = new Map(data.applications.map(app => [app.id, app]))
  const keysById = new Map(data.licenses.map(key => [key.id, key]))
  const activeById = new Map(currentlyActive.map(license => [license.id, license]))
  const since = timeDays[0]
  const recentSessions = sessions.filter(session => session.createdAt >= since)
  const live = sessions.filter(session => {
    const app = appsById.get(session.appId)
    const license = activeById.get(session.licenseId)
    return app && !app.disabled && !session.endedAt && session.last <= now && now - session.last <= 120_000 &&
      license?.devices.some(device => device.id === session.deviceId)
  }).sort((a, b) => b.last - a.last)
  const lastSignIn = sessions.reduce((last, session) => Math.max(last, session.createdAt), 0)
  const expiring = currentlyActive.filter(license => license.expiresAt > now && license.expiresAt < midnight(now, days))
  const issued = data.licenses.filter(license => license.createdAt <= now)
  const signIns = trend(timeDays, recentSessions, session => session.createdAt)
  const issuedKeys = trend(timeDays, issued, license => license.createdAt)
  const resetRequests = trend(timeDays, resets, request => request.createdAt)
  const waiting = resets.filter(request => request.status === 'Waiting').length
  const used = new Map()
  for (const session of recentSessions) {
    const license = keysById.get(session.licenseId)
    if (!license) continue
    const key = used.get(license.id) || { license, count: 0, last: 0 }
    key.count++
    key.last = Math.max(key.last, session.createdAt)
    used.set(license.id, key)
  }
  const sharing = new Map()
  for (const session of sessions) {
    if (session.createdAt < now - 7 * DAY || !keysById.has(session.licenseId)) continue
    const locations = sharing.get(session.licenseId) || { countries: new Set(), addresses: new Set() }
    if (session.country && !['XX', 'T1'].includes(session.country)) locations.countries.add(session.country)
    if (session.ip) locations.addresses.add(session.ip)
    sharing.set(session.licenseId, locations)
  }
  const flagged = [...sharing].filter(([, item]) => item.countries.size >= 3 || item.addresses.size >= 5)
    .map(([id, item]) => ({ license: keysById.get(id), countries: item.countries.size, addresses: item.addresses.size }))
  const activity = [
    ...data.events.map(event => ({ ...event, important: importantEvent.test(event.type) })),
    ...sessions.map(session => ({ id: 'session-' + session.id, type: 'Program sign-in', detail: session.country || 'Session started', appId: session.appId, licenseId: session.licenseId, time: session.createdAt })),
    ...(platform.refusals || []).map(event => ({ ...event, id: 'refusal-' + event.id, type: 'Sign-in refused', detail: event.reason, important: true })),
  ].filter(event => event.time <= now).sort((a, b) => b.time - a.time)
  const activated = trend(timeDays, data.events.filter(event => event.type === 'Activation' && event.time <= now), event => event.time)
  return {
    metrics: {
      active: { count: currentlyActive.length, trend: activated, periodCount: total(activated) },
      online: { count: live.length },
      signins: { count: total(signIns), trend: signIns, previous: total(trend(previousDays, sessions, session => session.createdAt)) },
      issued: { count: total(issuedKeys), trend: issuedKeys, previous: total(trend(previousDays, issued, license => license.createdAt)) },
      expiring: { count: expiring.length, trend: trend(futureDays, expiring, license => license.expiresAt) },
      resets: { count: waiting, trend: resetRequests, periodCount: total(resetRequests) },
    },
    live, lastSignIn, flagged, activity, waiting, expiring: expiring.sort((a, b) => a.expiresAt - b.expiresAt),
    mostUsed: [...used.values()].sort((a, b) => b.count - a.count || b.last - a.last || a.license.id.localeCompare(b.license.id)).slice(0, 5),
    hasProgramSignIn: sessions.length > 0,
  }
}
