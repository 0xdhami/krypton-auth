import { useEffect, useId, useMemo, useState } from 'react'
import { statusOf, statuses } from '../../model'
import { ActivationPlot } from '../../components/ActivationPlot'
import { ArrowUpRight, Activity, AnalyticsBars, KeyRound, RotateCcw, ShieldCheck } from '../../icons'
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
  signins: 'Program sign-ins', issued: 'Keys issued', resets: 'Device reset requests',
}
const metricIcons = { signins: Activity, issued: KeyRound, resets: RotateCcw }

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

function useDashboardPreference(key, fallback, restore) {
  const [value, setValue] = useState(() => {
    try {
      return restore(JSON.parse(localStorage.getItem(key)))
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

function ReportingMetric({ id, metric, days, navigate }) {
  const Icon = metricIcons[id]
  const count = id === 'resets' ? metric.periodCount : metric.count
  const delta = count - metric.previous
  const detail = id === 'resets' ? 'Requests in ' + days + ' days'
    : delta === 0 ? 'Same as previous period' : (delta > 0 ? '+' : '−') + display(Math.abs(delta)) + ' vs previous period'
  return <Card className="panel dashboard-metric">
    <div className="dashboard-metric-top"><button type="button" className="dashboard-metric-link" onClick={navigate}>
      <span>{metricLabels[id]}</span><strong>{display(count)}</strong>
    </button><span className="metric-icon"><Icon size={17} /></span></div>
    <div className="dashboard-metric-foot"><span>{detail}</span><MiniTrend points={metric.trend} name={metricLabels[id]} /></div>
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

function OnlineSessions({ stats, appName, open, go, now }) {
  return <Card className="panel">
      <div className="panel-heading"><div><h2>Online now</h2><p>{display(stats.live.length)} active sessions</p></div>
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
}

function MostUsedLicenses({ stats, appName, open, days, now }) {
  return <Card className="panel">
      <div className="panel-heading"><div><h2>Most-used licenses</h2><p>Recorded sign-ins in the last {days} days</p></div></div>
      {stats.mostUsed.length ? <ol className="dashboard-rows">{stats.mostUsed.map(({ license, count, last }, index) => <li key={license.id}>
        <span className="dashboard-rank" aria-hidden="true">{index + 1}</span>
        <div><button type="button" className="dashboard-key" onClick={() => open(license.id)}>{appName(license.appId)} · {license.id.slice(0, 8)}</button>
          <small>Last sign-in {dateTime(last, now)}</small></div>
        <span className="dashboard-row-count">{display(count)}<span className="sr-only"> sign-ins</span></span>
      </li>)}</ol> : <p className="dashboard-empty">No program sign-ins in this period.</p>}
    </Card>
}

const nameFor = (data, id) => data.applications.find(app => app.id === id)?.name || 'Application'

export function Analytics({ data, go, filter, open, preferenceKey, refreshStatus, renderActivations, renderBreakdown }) {
  const [days, setDays] = useDashboardPreference(preferenceKey + '-range', 14, value => dashboardRanges.includes(value) ? value : 14)
  const [visible, setVisible] = useDashboardPreference(preferenceKey + '-cards', metricIds, value => {
    const selected = Array.isArray(value) ? metricIds.filter(id => value.includes(id)) : []
    return selected.length ? selected : metricIds
  })
  const settingsId = useId()
  const now = Date.now()
  const stats = dashboardData(data, days, now)
  const routes = { signins: () => go('sessions'), issued: () => filter('All statuses'), resets: () => go('resets') }
  return <div className="page-content licensing-analytics">
    <div className="dashboard-toolbar">
      <div className="dashboard-meta"><AnalyticsBars size={18} /><span>{refreshStatus.error ? 'Refresh unavailable. Showing last loaded data.' :
        refreshStatus.updatedAt ? 'Updated ' + clock.format(refreshStatus.updatedAt) : 'Workspace metrics'}</span></div>
      <div className="actions">
        <div className="range-select" role="group" aria-label="Analytics date range">{dashboardRanges.map(option =>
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
    {renderActivations(stats.metrics.active.trend)}
    <div className="dashboard-metrics">{metricIds.filter(id => visible.includes(id)).map(id =>
      <ReportingMetric key={id} id={id} metric={stats.metrics[id]} days={days} navigate={routes[id]} />)}</div>
    <MostUsedLicenses stats={stats} appName={id => nameFor(data, id)} open={open} days={days} now={now} />
    {renderBreakdown(stats.periodStart, now)}
  </div>
}

const expirationDays = 14

function ActivitySummary({ metrics }) {
  const [series, setSeries] = useState('active')
  const choices = [['active', 'Activations'], ['signins', 'Sign-ins'], ['issued', 'Keys issued']]
  const points = metrics[series].trend
  const total = points.reduce((sum, item) => sum + item.count, 0)
  const name = choices.find(([key]) => key === series)[1]
  return <Card className="panel summary-chart">
    <div className="panel-heading">
      <h2>Usage</h2>
      <a className="text-action" href="#analytics">Analytics <ArrowUpRight size={15} /></a>
    </div>
    <div className="summary-controls">
      <strong aria-live="polite">{display(total)}<span className="sr-only"> {name}</span></strong>
      <span>Last {points.length} days</span>
      <select className="control" aria-label="Usage metric" value={series} onChange={event => setSeries(event.target.value)}>
        {choices.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </div>
    <ActivationPlot key={series} points={points} labelText={name.toLowerCase()} />
  </Card>
}

function LicenseMix({ licenses, filter, now }) {
  const counts = statuses.map(name => [name, 0])
  const totals = new Map(counts)
  for (const license of licenses) {
    const name = statusOf(license, now)
    totals.set(name, totals.get(name) + 1)
  }
  const total = licenses.length
  return <Card className="panel license-mix">
    <div className="panel-heading"><h2>License status</h2></div>
    {total ? <>
      <div className="mix-bar" aria-hidden="true">{[...totals].map(([name, count]) => count > 0 &&
        <span key={name} className={name.toLowerCase()} style={{ flex: count }} />)}</div>
      <div className="mix-rows">{[...totals].map(([name, count]) =>
        <button type="button" key={name} onClick={() => filter(name)}>
          <i className={name.toLowerCase()} />{name}<strong>{display(count)}</strong>
          <span>{Math.round(100 * count / total)}%</span>
        </button>)}</div>
    </> : <p className="dashboard-empty">License status appears after you issue a key.</p>}
  </Card>
}

export function Dashboard({ data, filter, go, open, refreshStatus, setup, inventory, recentLicenses, renderActivity }) {
  const [importantOnly, setImportantOnly] = useState(false)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10_000)
    return () => clearInterval(timer)
  }, [])
  const stats = useMemo(() => dashboardData(data, expirationDays, now), [data, now])
  const appName = id => nameFor(data, id)
  const gettingStarted = !data.applications.length || !data.licenses.some(license => license.activatedAt)
  const activity = (importantOnly ? stats.activity.filter(event => event.important) : stats.activity).slice(0, 8)
  return <div className="page-content operations-dashboard">
    {refreshStatus.error && <p role="status" className="dashboard-meta">Refresh unavailable. Showing last loaded data.</p>}
    {inventory}
    <DashboardAlerts flagged={stats.flagged} waiting={stats.waiting} open={open} go={go} appName={appName} />
    {gettingStarted && setup}
    <div className="dashboard-summary">
      <ActivitySummary metrics={stats.metrics} />
      <LicenseMix licenses={data.licenses} filter={filter} now={now} />
    </div>
    <div className="dashboard-workload">
      <OnlineSessions stats={stats} appName={appName} open={open} go={go} now={now} />
      <Card className="panel">
        <div className="panel-heading"><div><h2>Upcoming expirations</h2><p>Next {expirationDays} days</p></div></div>
        {stats.expiring.length ? <ul className="dashboard-rows dashboard-expirations">{stats.expiring.slice(0, 5).map(license => <li key={license.id}>
          <button type="button" className="dashboard-key" onClick={() => open(license.id)}>{appName(license.appId)} · {license.id.slice(0, 8)}</button>
          <time dateTime={new Date(license.expiresAt).toISOString()}>{fullDate.format(license.expiresAt)}</time>
        </li>)}</ul> : <p className="dashboard-empty">No licenses expire in the next {expirationDays} days.</p>}
        {stats.expiring.length > 5 && <p className="dashboard-empty">Showing the 5 soonest of {display(stats.expiring.length)} expirations.</p>}
      </Card>
    </div>
    {!gettingStarted && setup}
    {recentLicenses}
    <Card className="panel dashboard-activity">
      <div className="panel-heading"><div><h2>Workspace activity</h2><p>Latest license and device changes</p></div>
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
