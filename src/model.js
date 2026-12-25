export const DAY = 86_400_000
export const statuses = ['Active', 'Unused', 'Expired', 'Paused', 'Banned']

export function statusOf(license, now = Date.now()) {
  if (license.banned) return 'Banned'
  if (license.pausedAt) return 'Paused'
  if (!license.activatedAt) return 'Unused'
  if (license.expiresAt && license.expiresAt <= now) return 'Expired'
  return 'Active'
}

export function emptyWorkspace() {
  return { applications: [], licenses: [], events: [] }
}

export function sampleWorkspace(now = Date.now()) {
  const applications = [
    { id: 'studio', name: 'Studio Pro', description: 'Professional creative toolkit', createdAt: now - 62 * DAY, color: 'blue' },
    { id: 'orbit', name: 'Orbit Desktop', description: 'Desktop workspace for teams', createdAt: now - 40 * DAY, color: 'violet' },
    { id: 'flux', name: 'Flux CLI', description: 'Developer automation tools', createdAt: now - 21 * DAY, color: 'emerald' },
  ]
  const rows = [
    ['STP-84M2-K9QW-7XNA', 0, 'Active', 30, 1, 'Studio Pro annual renewal'],
    ['ORB-P6T8-3JRX-N4KD', 1, 'Active', 0, 2, 'Team subscription'],
    ['FLX-7NQ3-V2MP-8YWH', 2, 'Unused', 30, 1, 'December onboarding'],
    ['STP-J4VK-9M2T-Q6XR', 0, 'Active', 90, 1, 'Partner seat'],
    ['ORB-5XWP-D8KN-2TVQ', 1, 'Expired', 14, 1, 'Trial access'],
    ['FLX-6R9J-W3HT-M8PV', 2, 'Paused', 30, 1, 'Support requested a pause'],
    ['STP-3D7M-X8ZA-P5WQ', 0, 'Banned', 0, 2, 'Revoked by administrator'],
    ['ORB-T5XA-P6VQ-W2KJ', 1, 'Unused', 30, 2, 'New team seat'],
    ['FLX-M4J6-T7QN-X9AR', 2, 'Active', 0, 1, 'Lifetime license'],
    ['STP-W8MP-X6DA-R2ZV', 0, 'Active', 30, 1, 'Design team'],
    ['STP-K5RF-TG6J-Q29D', 0, 'Unused', 7, 1, 'Evaluation'],
    ['ORB-P57N-X38V-D2TW', 1, 'Active', 30, 3, 'Operations team'],
  ]
  const licenses = rows.map(([key, app, status, length, limit, note], i) => {
    const createdAt = now - (i + 1) * DAY * 1.7
    const activatedAt = status === 'Unused' ? null : createdAt + DAY
    return {
      id: 'sample-' + i, key, appId: applications[app].id, note,
      duration: length ? length * DAY : null, limit, createdAt, activatedAt,
      expiresAt: !activatedAt || !length ? null : status === 'Expired' ? now - DAY * 2 : activatedAt + length * DAY,
      banned: status === 'Banned', pausedAt: status === 'Paused' ? now - DAY : null,
      devices: activatedAt ? Array.from({ length: i === 1 ? 2 : 1 }, (_, j) => ({
        id: ['Workstation', 'Laptop'][j] + '-' + (100 + i), first: activatedAt,
        last: now - DAY * ((i * 2 + j) % 7) - 3_600_000,
      })) : [],
    }
  })
  const events = Array.from({ length: 7 }, (_, day) => {
    const total = [4, 7, 5, 9, 6, 8, 11][day]
    return Array.from({ length: total }, (_, i) => {
      const license = licenses[[0, 1, 3, 8, 9, 11][i % 6]]
      return { id: 'event-' + day + '-' + i, type: 'Activation', appId: license.appId, licenseId: license.id, time: now - (6 - day) * DAY - i * 180000, detail: license.key.slice(0, 8) + '…' }
    })
  }).flat().sort((a, b) => b.time - a.time)
  events.splice(1, 0, {id:'example-issued', type:'License issued', appId:'studio', detail:'1 license', time: now - 90000})
  return { applications, licenses, events }
}
