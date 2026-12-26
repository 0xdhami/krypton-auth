import { useEffect, useId, useMemo, useState } from 'react'
import { Activity, AnalyticsBars, AppWindow, Check, CodeXml, History, KeyRound, Laptop, RotateCcw, ShieldCheck } from '../../icons'
import { Card } from '../../upstream/card'
import { dashboardData, dashboardRanges, metricIds } from './dashboard-model'
import './dashboard.css'

const numbers = new Intl.NumberFormat()
const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })
const fullDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })
const display = count => numbers.format(count)
const metricLabels = {
  active: 'Active licenses', online: 'Online sessions', signins: 'Program sign-ins',
  issued: 'Keys issued', expiring: 'Expiring licenses', resets: 'Pending device resets',
}
const metricIcons = { active: ShieldCheck, online: Laptop, signins: Activity, issued: KeyRound, expiring: History, resets: RotateCcw }

function timeAgo(time, now) {
  const minutes = Math.max(0, Math.floor((now - time) / 60_000))
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return relative.format(-minutes, 'minute')
  if (minutes < 1440) return relative.format(-Math.floor(minutes / 60), 'hour')
  return relative.format(-Math.floor(minutes / 1440), 'day')
}

function dateTime(time, now) {
  return <time dateTime={new Date(time).toISOString()} title={fullDate.format(time)}>{timeAgo(time, now)}</time>
}

function useDashboardPreference(key, fallback, validate) {
  const [value, setValue] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key))
      return validate(saved) ? saved : fallback
    } catch { return fallback }
  })
  useEffect(() => { try { localStorage.setItem(key, JSON.stringify(value)) } catch {} }, [key, value])
  return [value, setValue]
}

function MiniTrend({ points, name }) {
  const max = Math.max(1, ...points.map(point => point.count))
  return <div className="dashboard-trend" role="img" aria-label={name + ', ' + display(points.reduce((sum, point) => sum + point.count, 0)) + ' total'}>
    {points.map(({ day, count }) => <span key={day} title={shortDate.format(day) + ' · ' + display(count)}
      className={count ? 'has-value' : ''} style={{ '--bar-size': (count / max) * 100 + '%' }} />)}
  </div>
}

function DashboardCard({ id, metric, lastSignIn, now, days, navigate, expanded, controls }) {
  const Icon = metricIcons[id]
  const delta = metric.count - metric.previous
  const trendLabels = {
    active: 'Device activations', signins: 'Daily program sign-ins', issued: 'Daily key issuance',
    expiring: 'Scheduled expirations', resets: 'Device reset requests',
  }
  const detail = {
    active: display(metric.periodCount || 0) + ' device activations in ' + days + ' days',
    online: lastSignIn ? 'Last sign-in ' + timeAgo(lastSignIn, now).toLowerCase() : 'No program sign-ins yet',
    signins: delta === 0 ? 'Same as previous period' : (delta > 0 ? '+' : '−') + display(Math.abs(delta)) + ' vs previous period',
    issued: delta === 0 ? 'Same as previous period' : (delta > 0 ? '+' : '−') + display(Math.abs(delta)) + ' vs previous period',
    expiring: 'Due in the next ' + days + ' calendar days',
    resets: display(metric.periodCount || 0) + ' requests in ' + days + ' days',
  }[id]
  return <Card className="panel dashboard-metric">
    <div className="dashboard-metric-top"><button type="button" className="dashboard-metric-link" aria-expanded={expanded} aria-controls={controls} onClick={navigate}>
      <span>{metricLabels[id]}</span><strong>{display(metric.count)}</strong>
    </button><span className="metric-icon"><Icon size={17} /></span></div>
    <div className="dashboard-metric-foot"><span>{detail}</span>{metric.trend && <MiniTrend points={metric.trend} name={trendLabels[id]} />}</div>
  </Card>
}

function DashboardSetup({ data, go, issue, canIssue, hasProgramSignIn }) {
  const steps = [
    [AppWindow, 'Add an application', data.applications.length > 0, () => go('applications')],
    [KeyRound, 'Issue a license', data.licenses.length > 0, canIssue ? () => issue() : () => go('licenses')],
    [CodeXml, 'Sign in from your program', hasProgramSignIn, () => go('api')],
  ]
  const done = steps.filter(([, , complete]) => complete).length
  if (done === steps.length) return null
  return <Card className="panel dashboard-setup">
    <div className="panel-heading"><h2>Get started</h2><p>{done} of {steps.length} complete</p></div>
    <ol>{steps.map(([Icon, label, complete, navigate]) => <li key={label}>
      <button type="button" onClick={navigate}><span className={complete ? 'dashboard-step-done' : 'metric-icon'}>
        {complete ? <Check size={17} /> : <Icon size={17} />}
      </span><span>{label}<span className="sr-only">{complete ? ' (complete)' : ' (pending)'}</span></span></button>
    </li>)}</ol>
  </Card>
}

function DashboardAlerts({ flagged, waiting, open, go, appName }) {
  if (!flagged.length && !waiting) return null
  return <section className="dashboard-alerts" aria-label="Needs attention">
    {waiting > 0 && <div className="dashboard-alert dashboard-reset-alert">
      <RotateCcw size={19} /><div><strong>{display(waiting)} device {waiting === 1 ? 'reset needs' : 'resets need'} review</strong><p>Review pending requests from customers.</p></div>
      <button type="button" className="btn btn-outline" onClick={() => go('resets')}>Review requests</button>
    </div>}
    {flagged.length > 0 && <div className="dashboard-alert">
      <ShieldCheck size={19} /><div><strong>{display(flagged.length)} {flagged.length === 1 ? 'key shows' : 'keys show'} unusual sign-in locations</strong><p>Review the last 7 days of activity before taking action.</p>
        <details><summary>Show flagged keys</summary><ul>{flagged.map(({ license, countries, addresses }) => <li key={license.id}>
          <button type="button" className="dashboard-key" onClick={() => open(license.id)}>{appName(license.appId)} · {license.id.slice(0, 8)}</button>
          <span>{countries} {countries === 1 ? 'country' : 'countries'} · {addresses} {addresses === 1 ? 'address' : 'addresses'}</span>
        </li>)}</ul></details>
      </div>
    </div>}
  </section>
}

function DashboardWorkload({ stats, appName, open, go, days, now }) {
  return <div className="dashboard-workload">
    <Card className="panel">
      <div className="panel-heading"><div><h2>Online now</h2><p>{display(stats.live.length)} active program sessions</p></div>
        <button type="button" className="btn btn-outline" onClick={() => go('sessions')}>View sessions</button>
      </div>
      {stats.live.length ? <ul className="dashboard-rows">{stats.live.slice(0, 5).map(session => <li key={session.id}>
        <span className="dashboard-online-dot" aria-hidden="true" />
        <div><button type="button" className="dashboard-key" onClick={() => open(session.licenseId)}>{session.deviceId}</button>
          <small>{appName(session.appId)}{session.country && ' · ' + session.country}</small></div>
        {dateTime(session.last, now)}
      </li>)}</ul> : <div className="dashboard-empty">
        <p>No active program sessions.</p>{stats.lastSignIn > 0 && <small>Last sign-in {dateTime(stats.lastSignIn, now)}</small>}
      </div>}
    </Card>
    <Card className="panel">
      <div className="panel-heading"><div><h2>Most-used licenses</h2><p>Recorded sign-ins in the last {days} days</p></div>
        <button type="button" className="btn btn-outline" onClick={() => go('analytics')}>View analytics</button>
      </div>
      {stats.mostUsed.length ? <ol className="dashboard-rows">{stats.mostUsed.map(({ license, count, last }, index) => <li key={license.id}>
        <span className="dashboard-rank" aria-hidden="true">{index + 1}</span>
        <div><button type="button" className="dashboard-key" onClick={() => open(license.id)}>{appName(license.appId)} · {license.id.slice(0, 8)}</button>
          <small>Last sign-in {dateTime(last, now)}</small></div>
        <span className="dashboard-row-count">{display(count)}<span className="sr-only"> sign-ins</span></span>
      </li>)}</ol> : <p className="dashboard-empty">No program sign-ins in this period.</p>}
    </Card>
  </div>
}

export function Dashboard({ data, go, filter, open, issue, canIssue, preferenceKey, refreshStatus, renderActivity }) {
  const [days, setDays] = useDashboardPreference(preferenceKey + '-range', 14, value => dashboardRanges.includes(value))
  const [visible, setVisible] = useDashboardPreference(preferenceKey + '-cards', metricIds, value => Array.isArray(value) &&
    value.length > 0 && new Set(value).size === value.length && value.every(id => metricIds.includes(id)))
  const [importantOnly, setImportantOnly] = useState(false)
  const [showExpiring, setShowExpiring] = useState(false)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10_000)
    return () => clearInterval(timer)
  }, [])
  const settingsId = useId()
  const expiringId = useId()
  const stats = useMemo(() => dashboardData(data, days, now), [data, days, now])
  const appName = id => data.applications.find(app => app.id === id)?.name || 'Application'
  const routes = {
    active: () => filter('Active'), online: () => go('sessions'), signins: () => go('analytics'),
    issued: () => filter('All statuses'), expiring: () => setShowExpiring(value => !value), resets: () => go('resets'),
  }
  const activity = (importantOnly ? stats.activity.filter(event => event.important) : stats.activity).slice(0, 8)
  return <div className="page-content operations-dashboard">
    <DashboardAlerts flagged={stats.flagged} waiting={stats.waiting} open={open} go={go} appName={appName} />
    <div className="dashboard-toolbar">
      <div className="dashboard-meta"><AnalyticsBars size={18} /><span>{refreshStatus.error ? 'Refresh unavailable. Showing last loaded data.' :
        refreshStatus.updatedAt ? 'Updated ' + clock.format(refreshStatus.updatedAt) : 'Workspace metrics'}</span></div>
      <div className="actions">
        <div className="range-select" role="group" aria-label="Dashboard date range">{dashboardRanges.map(option =>
          <button type="button" aria-label={'Last ' + option + ' days'} aria-pressed={days === option} key={option} onClick={() => setDays(option)}>{option}d</button>)}</div>
        <details className="dashboard-settings"><summary className="btn btn-outline" aria-controls={settingsId}>Customize metrics</summary>
          <div className="dashboard-settings-panel" id={settingsId}>
            {metricIds.map(id => <label key={id}><input type="checkbox" checked={visible.includes(id)}
              disabled={visible.length === 1 && visible[0] === id}
              onChange={event => setVisible(event.target.checked ? [...visible, id] : visible.filter(item => item !== id))} />{metricLabels[id]}</label>)}
            <button type="button" className="btn btn-outline" onClick={() => setVisible(metricIds)}>Show all metrics</button>
          </div>
        </details>
      </div>
    </div>
    <div className="dashboard-metrics">{metricIds.filter(id => visible.includes(id)).map(id =>
      <DashboardCard key={id} id={id} metric={stats.metrics[id]} lastSignIn={stats.lastSignIn} now={now} days={days} navigate={routes[id]}
        expanded={id === 'expiring' ? showExpiring : undefined} controls={id === 'expiring' && showExpiring ? expiringId : undefined} />)}</div>
    {visible.includes('expiring') && showExpiring && <Card className="panel" id={expiringId}>
      <div className="panel-heading"><div><h2>Upcoming expirations</h2><p>Active licenses ending in the next {days} calendar days</p></div>
        <button type="button" className="btn btn-outline" onClick={() => setShowExpiring(false)}>Hide expirations</button>
      </div>
      {stats.expiring.length ? <ul className="dashboard-rows dashboard-expirations">{stats.expiring.slice(0, 10).map(license => <li key={license.id}>
        <button type="button" className="dashboard-key" onClick={() => open(license.id)}>{appName(license.appId)} · {license.id.slice(0, 8)}</button>
        <time dateTime={new Date(license.expiresAt).toISOString()}>{fullDate.format(license.expiresAt)}</time>
      </li>)}</ul> : <p className="dashboard-empty">No active licenses expire in this window.</p>}
      {stats.expiring.length > 10 && <p className="dashboard-empty">Showing the 10 soonest expirations.</p>}
    </Card>}
    <DashboardSetup data={data} go={go} issue={issue} canIssue={canIssue} hasProgramSignIn={stats.hasProgramSignIn} />
    <DashboardWorkload stats={stats} appName={appName} open={open} go={go} days={days} now={now} />
    <Card className="panel dashboard-activity">
      <div className="panel-heading"><div><h2>Workspace activity</h2><p>Recent events from retained records</p></div>
        <div className="actions">
          <div className="range-select dashboard-activity-filter" role="group" aria-label="Activity filter">
            <button type="button" aria-pressed={!importantOnly} onClick={() => setImportantOnly(false)}>All</button>
            <button type="button" aria-pressed={importantOnly} onClick={() => setImportantOnly(true)}>Important</button>
          </div>
          <button type="button" className="btn btn-outline" onClick={() => go('activity')}>Activity log</button>
        </div>
      </div>
      {activity.length > 0 ? renderActivity(activity) : <p className="dashboard-empty">{importantOnly ? 'No important events recorded.' : 'No activity recorded yet.'}</p>}
    </Card>
  </div>
}
