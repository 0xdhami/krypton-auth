import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  AnalyticsBars, AppStack, AppWindow, ArrowDownToLine, Check, ChevronLeft,
  ChevronRight, ChevronsUpDown, CircleCheck, CircleHelp, CodeXml, Copy, Ellipsis,
  DeviceChip, FileList, History, KeyRound, LayoutDashboard, Laptop, LicenseTicket, Package, Palette,
  PanelLeft, Plus, RotateCcw, Search, ShieldCheck, Upload, X,
} from './icons'
import { Card } from './upstream/card'
import { Brand } from './components/Brand'
import { emptyWorkspace, statusOf, statuses } from './model'
import { AnalyticsBreakdown, PlatformPage, Portal, SdkExamples } from './features/platform/Platform'
import { EntryLayout, Landing, WorkspaceSignIn } from './features/entry'
import { Analytics, Dashboard } from './features/dashboard/Dashboard'
import { apiPath, portalPath, programPath, tenantId } from './lib/routes'
import { licenseSource, sources, filterKeys } from './features/licenses/filters.js'
import './style.css'

const navigation = [
  ['Workspace', [['dashboard', 'Dashboard', LayoutDashboard], ['analytics', 'Analytics', AnalyticsBars], ['activity', 'Activity log', FileList]]],
  ['Selling', [['licenses', 'License keys', KeyRound], ['customers', 'Customers', FileList], ['resellers', 'Resellers', LicenseTicket], ['stores', 'Stores', AppStack], ['bots', 'Bots', CodeXml], ['support', 'Support inbox', FileList]]],
  ['Your app', [['applications', 'Applications', AppWindow], ['settings', 'App settings', PanelLeft], ['devices', 'Devices', Laptop], ['sessions', 'Sessions', History], ['resets', 'Device resets', RotateCcw], ['rules', 'Access rules', ShieldCheck], ['releases', 'Releases', Upload], ['files', 'Protected files', ArrowDownToLine], ['content', 'Texts & add-ons', FileList]]],
  ['Developer tools', [['api', 'Program API', CodeXml], ['sdk', 'SDK examples', CodeXml], ['developer', 'Developer credentials', KeyRound], ['webhooks', 'Webhooks', Upload], ['mcp', 'Assistant reviews', ShieldCheck], ['team', 'Team access', Package]]],
]
const pages = Object.fromEntries(navigation.flatMap(([, items]) => items.map(item => [item[0], item[1]])))
const stateDescriptions = {
  dashboard: 'Set up applications, manage licenses, and review workspace activity.',
  licenses: 'Issue, import, and manage software license keys.',
  applications: 'Configure the software products you issue licenses for.',
  devices: 'View devices bound to a license and manage access.',
  activity: 'Review license changes and device activations.',
  api: 'Integrate license activation and check-ins into your software.',
  analytics: 'Track activations, sign-ins, key issuance, and usage over time.',
  customers: 'Manage customer sign-in and license redemption.',
  resellers: 'Manage partner balances, prices and purchases.',
  stores: 'Map signed orders to license plans and review delivery.',
  bots: 'Configure authorized Telegram and Discord staff commands.',
  support: 'Reply to conversations from the customer portal.',
  settings: 'Manage licensing policy and app credentials.',
  sessions: 'Review sign-ins and end program sessions.',
  resets: 'Review customer device move requests.',
  rules: 'Control application access by device, IP or country.',
  releases: 'Draft, publish and archive application updates.',
  files: 'Manage files for active licenses and review download traces.',
  content: 'Manage remotely delivered text and the add-on catalog.',
  developer: 'Issue app-scoped read credentials for automation.',
  webhooks: 'Configure signed notifications and review delivery attempts.',
  sdk: 'Copy integration examples for program sign-in and check-ins.',
  mcp: 'Connect assistant tools and approve requested changes.',
  team: 'Grant operators access to specific applications.',
}
const platformPages = new Set(['customers', 'resellers', 'stores', 'bots', 'support', 'settings', 'sessions', 'resets', 'rules', 'releases', 'files', 'content', 'developer', 'webhooks', 'mcp', 'team'])
const restrictedPages = new Set(['resellers', 'stores', 'bots', 'developer', 'webhooks', 'team'])
const fmt = new Intl.NumberFormat()
const bulkLimit = 50
const date = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' })
const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })
function getPage() {
  const route = location.hash.slice(1)
  return Object.hasOwn(pages, route) && (!tenantId || !['team', 'mcp'].includes(route)) ? route : 'dashboard'
}

const appFor = (data, id) => data.applications.find(app => app.id === id)
const dateOr = (value, fallback = '—') => value ? date.format(value) : fallback

function relative(time) {
  const mins = Math.max(0, Math.floor((Date.now() - time) / 60_000))
  if (mins < 1) return 'Just now'
  if (mins < 60) return mins + 'm ago'
  if (mins < 1440) return Math.floor(mins / 60) + 'h ago'
  return Math.floor(mins / 1440) + 'd ago'
}

function Button({ children, variant = 'outline', icon: Icon, ...props }) {
  return <button type="button" className={'btn btn-' + variant} {...props}>{Icon && <Icon size={19} />}{children}</button>
}

function IconButton({ label, icon: Icon, ...props }) {
  return <button type="button" className="icon-button" aria-label={label} title={label} {...props}><Icon size={21} /></button>
}

function AppMark({ app, small = false }) {
  return <span className={'app-mark ' + (app?.color || 'blue') + (small ? ' small' : '')}><Package size={small ? 18 : 23} /></span>
}

function PanelTitle({ icon: Icon, children }) {
  return <h2 className="panel-title">{Icon && <span className="panel-title-icon"><Icon size={19} /></span>}{children}</h2>
}

function Status({ value }) {
  return <span className={'status ' + value.toLowerCase()}><i />{value}</span>
}

function download(filename, value, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([value], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function exportCsv(records, data) {
  const escape = value => {
    const string = String(value ?? '')
    return '"' + (/^[=+\-@\s]/.test(string) ? "'" : '') + string.replaceAll('"', '""') + '"'
  }
  const header = ['License key', 'Application', 'Status', 'Devices', 'Device limit', 'Created', 'Expires', 'Note']
  const rows = records.map(license => [
    license.key, appFor(data, license.appId)?.name, statusOf(license), license.devices.length,
    license.limit, new Date(license.createdAt).toISOString(),
    license.expiresAt ? new Date(license.expiresAt).toISOString() : '', license.note,
  ])
  download('licenses.csv', [header, ...rows].map(row => row.map(escape).join(',')).join('\r\n'), 'text/csv')
}

function LicenseTable({ records, data, open, selected, toggle, togglePage, customers, empty = 'No licenses found.' }) {
  const pageSelected = toggle ? records.filter(license => selected.includes(license.id)).length : 0
  const allSelected = records.length > 0 && pageSelected === records.length
  const partialPage = pageSelected > 0 && !allSelected
  return <div className="table-wrap"><table>
    <thead><tr>{toggle && <th scope="col"><input type="checkbox" aria-label="Select all keys on this page"
      title="Select all keys on this page" checked={allSelected} ref={input => { if (input) input.indeterminate = partialPage }}
      disabled={!records.length || (!allSelected && selected.length + records.length - pageSelected > bulkLimit)}
      onChange={() => togglePage(records.map(license => license.id), allSelected)} /></th>}<th>License key</th><th>Application</th><th>Status</th><th>Devices</th>{customers && <><th>Customer / note</th><th>Issued / source</th></>}<th>Expires</th><th><span className="sr-only">Actions</span></th></tr></thead>
    <tbody>{records.map(license => {
      const app = appFor(data, license.appId)
      const customer = customers?.get(license.customerId)
      return <tr key={license.id}>
        {toggle && <td><input type="checkbox" aria-label={'Select key ending ' + license.key.slice(-4)} checked={selected.includes(license.id)}
          disabled={selected.length === bulkLimit && !selected.includes(license.id)} onChange={() => toggle(license.id)} /></td>}
        <td><button className="key-link" onClick={() => open(license.id)}>{license.key.endsWith('…') ? license.key : <>{license.key.slice(0, Math.min(11, Math.max(0, license.key.length - 8)))}<span>••••</span>{license.key.slice(-4)}</>}</button></td>
        <td><span className="table-app"><AppMark app={app} small />{app?.name}</span></td>
        <td><Status value={statusOf(license)} /></td>
        <td className="muted"><span className="inline-icon"><Laptop size={14} />{license.devices.length} / {license.limit}</span></td>
        {customers && <>
          <td className="license-table-meta">{customer?.username || customer?.email || '—'}{license.note && <small>{license.note}</small>}</td>
          <td className="license-table-meta">{dateOr(license.createdAt)}<small>{sources[licenseSource(license)]}</small></td>
        </>}
        <td className="muted">{dateOr(license.expiresAt, license.duration ? 'On activation' : 'Lifetime')}</td>
        <td><IconButton icon={Ellipsis} label={'Manage ' + license.key.slice(-4)} onClick={() => open(license.id)} /></td>
      </tr>
    })}</tbody>
  </table>{!records.length && <div className="empty"><KeyRound size={22} /><p>{empty}</p></div>}</div>
}

function ActivityList({ events, data }) {
  if (!events.length) return <div className="empty"><History size={22} /><p>No activity yet.</p></div>
  return <div className="event-list">{events.map(event => {
    const Icon = event.type === 'Activation' ? Laptop : event.type.includes('Application') ? Package : KeyRound
    return <div className="event-row" key={event.id}>
      <span className={'event-icon ' + (event.type === 'Activation' ? 'blue' : 'violet')}><Icon size={19} /></span>
      <div className="event-main"><strong>{event.type}</strong><div>{appFor(data, event.appId)?.name || 'Application'} <span>·</span> {event.detail}</div></div>
      <time dateTime={new Date(event.time).toISOString()} title={date.format(event.time)}>{relative(event.time)}</time>
    </div>
  })}</div>
}

function ActivationChart({ points }) {
  const days = points.length
  const counts = points.map(point => point.count)
  const scale = Math.max(4, Math.ceil(Math.max(...counts) / 4) * 4)
  const ticks = [scale, scale * .75, scale * .5, scale * .25, 0]
  const total = counts.reduce((sum, value) => sum + value, 0)
  return <Card className="panel chart-card">
    <div className="panel-heading"><div><PanelTitle>Device activations</PanelTitle><p>First activations by device</p></div>
    </div>
    <div className="chart-total"><strong>{fmt.format(total)}</strong><span>activations in {days} days</span></div>
    <div className="chart">
      <div className="chart-y" aria-hidden="true">{ticks.map(tick => <span key={tick}>{tick}</span>)}</div>
      <div className="plot">
        <div className="gridlines" aria-hidden="true">{ticks.map(tick => <i key={tick} />)}</div>
        {total === 0 && <p className="chart-empty">No device activations in this period</p>}
        <div className="bars" style={{ '--columns': days }}>
          {points.map(({ day: timestamp, count }, index) => {
            const label = days === 7 ? weekday.format(timestamp) : shortDate.format(timestamp)
            const interval = days === 7 ? 1 : Math.ceil(days / 5)
            const show = index === days - 1 || (index % interval === 0 && index <= days - 1 - interval / 2)
            return <div className="bar-slot" key={timestamp}>
              <div className={'bar ' + (index === days - 1 ? 'today' : '')} title={shortDate.format(timestamp) + ' · ' + count + ' activations'} style={{ height: count / scale * 100 + '%' }} />
              {show && <span className="bar-caption">{label}</span>}
            </div>
          })}
        </div>
      </div>
    </div>
  </Card>
}

function WorkspaceInventory({ data, go, filter }) {
  const active = data.licenses.filter(license => statusOf(license) === 'Active')
  const boundDevices = active.reduce((total, license) => total + license.devices.length, 0)
  const items = [
    ['Total licenses', data.licenses.length, LicenseTicket, () => filter('All statuses')],
    ['Active licenses', active.length, ShieldCheck, () => filter('Active')],
    ['Applications', data.applications.length, AppStack, () => go('applications')],
    ['Bound devices', boundDevices, DeviceChip, () => go('devices')],
  ]
  return <Card className="panel workspace-inventory" aria-label="Workspace inventory">{items.map(([label, count, Icon, action]) =>
    <button key={label} type="button" onClick={action}>
      <Icon size={18} /><span>{label}</span><strong>{fmt.format(count)}</strong>
    </button>)}</Card>
}

function RecentLicenses({ data, open, filter }) {
  return (
    <Card className="panel recent">
      <div className="panel-heading"><div><PanelTitle>Recent licenses</PanelTitle><p>Most recently issued keys</p></div><Button onClick={() => filter('All statuses')}>View all licenses</Button></div>
      <LicenseTable records={data.licenses.slice(0, 5)} data={data} open={open} empty="Issue your first license to see it here." />
    </Card>
  )
}

function activationExample(app, workspace) {
  return [
    'curl ' + location.origin + programPath(workspace, '/activate') + ' \\',
    "  -H 'Content-Type: application/json' \\",
    ...(workspace === 'sample' || app?.hasSecret ? ['  -H "Authorization: Bearer $APP_SECRET" \\'] : []),
    "  -d '" + JSON.stringify({ appId: app?.id || 'YOUR_APP_ID', key: 'YOUR_LICENSE_KEY', deviceId: 'YOUR_DEVICE_ID', version: app?.version || '1.0.0' }) + "'",
  ].join('\n')
}

function SetupGuide({ data, go, issue, canIssue, copy, workspace }) {
  const [guideOpen, setGuideOpen] = useState(() => localStorage.getItem('lc-guide') !== 'hidden')
  const hasApp = data.applications.length > 0
  const hasLicense = data.licenses.length > 0
  const hasActivation = data.licenses.some(license => license.activatedAt) ||
    data.events.some(event => event.type === 'Activation')
  const completeCount = [hasApp, hasLicense, hasActivation].filter(Boolean).length
  const steps = [
    [AppWindow, 'Create an application', 'Register the software you want to license.', hasApp, () => go('applications')],
    [KeyRound, 'Generate a license key', 'Choose how long it lasts and how many devices can use it.', hasLicense, canIssue ? () => issue() : () => go('licenses')],
    [CodeXml, 'Activate a device', 'Connect your application to the activation endpoint.', hasActivation, () => go('api')],
  ]
  const request = activationExample(data.applications[0], workspace)
  return <Card className="panel setup-card">
        <div className="setup-content">
          <div className="setup-heading">
            <div><PanelTitle>Get started</PanelTitle><p>{completeCount === 3 ? 'Setup complete' : completeCount + ' of 3 steps complete'}</p></div>
            <Button aria-expanded={guideOpen} aria-controls="setup-guide" onClick={() => {
              localStorage.setItem('lc-guide', guideOpen ? 'hidden' : 'shown')
              setGuideOpen(!guideOpen)
            }}>{guideOpen ? 'Hide guide' : 'Show guide'}</Button>
          </div>
          {guideOpen && <div className="setup-detail" id="setup-guide">
            <ol className="setup-steps">{steps.map(([Icon, title, description, done, action], index) => <li key={title}>
              <span className={'step-marker' + (done ? ' completed' : '')} aria-label={done ? 'Complete' : 'Pending'}>{done ? <Check size={19} /> : index + 1}</span>
              <button onClick={() => action()}><span className="step-icon"><Icon size={21} /></span><span><strong>{title}</strong><small>{description}</small></span></button>
            </li>)}</ol>
            <section className="request-preview" aria-label="Activation request">
              <div className="request-heading"><span className="panel-title-icon"><CodeXml size={20} /></span><div><h3>First activation</h3><p>POST {programPath(workspace, '/activate')}</p></div><IconButton icon={Copy} label="Copy activation example" onClick={() => copy(request)} /></div>
                <pre tabIndex={0}>{'{\n  "appId": "YOUR_APP_ID",\n  "key": "LICENSE_KEY",\n  "deviceId": "DEVICE_ID"\n}'}</pre>
              <div className="request-status"><span><ShieldCheck size={20} />Device binding</span><strong>Enabled</strong></div>
            </section>
          </div>}
        </div>
  </Card>
}

function LoadingView({ page }) {
  const reporting = page === 'analytics'
  return <div className="page-content" aria-busy="true" role="status">
    <span className="sr-only">Loading workspace</span>
    {reporting && <div className="dashboard-metrics" aria-hidden="true">
      {Array.from({ length: 3 }, (_, index) =>
        <div className="metric-button" key={index}><span className="skeleton" /><span className="skeleton figure" /><span className="skeleton subline" /></div>)}
    </div>}
    <Card className={'panel loading-panel' + (reporting ? ' loading-chart' : '')} aria-hidden="true">
      <span className="skeleton" />
      {reporting && <span className="skeleton figure" />}
      <span className="skeleton area" />
    </Card>
  </div>
}

function Field({ label, children }) {
  return <label className="field"><span>{label}</span>{children}</label>
}

function Dialog({ title, description, close, children, side = false }) {
  const ref = useRef(null)
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog ref={ref} className={side ? 'drawer' : 'modal'} onCancel={event => { event.preventDefault(); close() }} onClick={event => { if (event.target === ref.current) close() }}>
    <div className="dialog-inner">
      <div className="dialog-heading"><div><h2>{title}</h2>{description && <p>{description}</p>}</div><IconButton icon={X} label="Close" onClick={close} /></div>
      {children}
    </div>
  </dialog>
}

function ApplicationForm({ app, save, busy }) {
  return <form onSubmit={event => { event.preventDefault(); save(Object.fromEntries(new FormData(event.currentTarget))) }}>
    <Field label="Application name"><input className="control" name="name" placeholder="e.g. Studio Pro" defaultValue={app?.name} maxLength="64" required /></Field>
    <Field label="Description"><textarea className="control" name="description" rows={3} placeholder="What does this application do?" defaultValue={app?.description} maxLength="220" /></Field>
    <div className="dialog-actions"><Button variant="primary" type="submit" disabled={busy}>{app ? 'Save changes' : 'Create application'}</Button></div>
  </form>
}

function IssueForm({ applications, importKeys, save, busy, selectedApp }) {
  return <form onSubmit={event => { event.preventDefault(); save(Object.fromEntries(new FormData(event.currentTarget))) }}>
    <Field label="Application"><select className="control" name="appId" defaultValue={selectedApp || applications[0]?.id} required>{applications.map(app => <option key={app.id} value={app.id}>{app.name}</option>)}</select></Field>
    {importKeys && <Field label="Keys to import"><textarea className="control mono" rows={5} name="keys" required placeholder="Enter one key per line" maxLength={150000} /></Field>}
    <div className="field-row">
      {!importKeys && <Field label="Quantity"><input className="control" type="number" name="count" min={1} max={50} defaultValue={1} required /></Field>}
      <Field label="Device limit"><input className="control" type="number" name="limit" min={1} max={100} defaultValue={1} required /></Field>
      <Field label="Duration"><input className="control" type="number" name="days" min={0} max={3650} defaultValue={30} required /></Field>
      <Field label="Unit"><select className="control" name="units" defaultValue="days"><option value="hours">Hours</option><option value="days">Days</option><option value="weeks">Weeks</option><option value="months">Months</option></select></Field>
    </div>
    <p className="form-hint">Enter 0 for a lifetime license. A timed license starts on its first activation.</p>
    {!importKeys && <div className="field-row">
      <Field label="Key format"><select className="control" name="format" defaultValue="standard"><option value="standard">Standard</option><option value="application">Application pattern</option><option value="custom">Custom</option></select></Field>
      <Field label="Custom pattern"><input className="control mono" name="pattern" placeholder="LIC-########-########-########" maxLength={96} /></Field>
    </div>}
    <Field label="Note"><input className="control" name="note" maxLength={240} placeholder="Optional internal note" /></Field>
    <div className="dialog-actions"><Button icon={importKeys ? Upload : Plus} variant="primary" type="submit" disabled={busy}>{importKeys ? 'Import keys' : 'Generate keys'}</Button></div>
  </form>
}

function LicenseDetail({ license, data, copy, submit, busy, allowTest, readOnly }) {
  const [confirmDelete, setConfirmDelete] = useState(false)
  const app = appFor(data, license.appId)
  const status = statusOf(license)
  const customer = data.platform?.customers?.find(item => item.id === license.customerId)
  const sessions = (data.platform?.sessions || []).filter(session => session.licenseId === license.id)
  const lastSignIn = Math.max(0, ...sessions.map(session => session.createdAt))
  const online = app?.disabled ? 0 : sessions.filter(session => !session.endedAt && status === 'Active' &&
    Date.now() - session.last <= 120_000 && license.devices.some(device => device.id === session.deviceId)).length
  const activity = data.events.filter(event => event.licenseId === license.id).slice(0, 8)
  return <>
    <div className="detail-key"><code>{license.key}</code><IconButton icon={Copy} label="Copy license key" onClick={() => copy(license.key)} /></div>
    <dl className="detail-grid">
      <div><dt>Application</dt><dd>{app?.name}</dd></div><div><dt>Status</dt><dd><Status value={status} /></dd></div>
      <div><dt>Issued</dt><dd>{dateOr(license.createdAt)}</dd></div><div><dt>Expires</dt><dd>{dateOr(license.expiresAt, license.duration ? 'On activation' : 'Lifetime')}</dd></div>
      <div><dt>Activated</dt><dd>{dateOr(license.activatedAt)}</dd></div><div><dt>Device limit</dt><dd>{license.limit}</dd></div>
      <div><dt>Support ID</dt><dd>{license.id.slice(0, 8)}</dd></div><div><dt>Issued by</dt><dd>{license.issuer || 'Console'}</dd></div>
      <div><dt>Source</dt><dd>{sources[licenseSource(license)]}</dd></div>
      <div><dt>Last program sign-in</dt><dd>{lastSignIn ? dateTime.format(lastSignIn) : '—'}</dd></div><div><dt>Recorded sign-ins</dt><dd>{sessions.length}</dd></div>
      <div><dt>Online sessions</dt><dd>{online}</dd></div>
      {customer && <div><dt>Customer</dt><dd>{customer.username}<br />{customer.email}</dd></div>}
    </dl>
    {license.note && <div className="detail-section"><h3>Note</h3><p>{license.note}</p></div>}
    <div className="detail-section"><h3>Bound devices <small>{license.devices.length} / {license.limit}</small></h3>
      {license.devices.length ? license.devices.map(device => <div className="device-row" key={device.id}><Laptop size={17} /><span><strong>{device.id}</strong><small>Last seen {relative(device.last)}</small></span>{!readOnly && <Button disabled={busy} onClick={() => submit('detach', { deviceId: device.id })}>Remove</Button>}</div>) : <p>No devices bound.</p>}
    </div>
    {!readOnly && <div className="detail-section"><h3>Actions</h3><div className="actions">
      <Button disabled={busy} onClick={() => submit(license.pausedAt ? 'resume' : 'pause')}>{license.pausedAt ? 'Resume' : 'Pause'}</Button>
      <Button disabled={busy} onClick={() => submit(license.banned ? 'unban' : 'ban')}>{license.banned ? 'Unban' : 'Ban key'}</Button>
      <Button disabled={busy || !license.devices.length} onClick={() => submit('reset')} icon={RotateCcw}>Reset devices</Button>
      {allowTest && <Button disabled={busy} onClick={() => submit('test', { appId: license.appId, key: license.key, deviceId: 'Sandbox workstation', version: app?.version || '1.0.0' })}>Test activation</Button>}
    </div>
    <form className="inline-form" onSubmit={event => {
      event.preventDefault()
      submit('edit-license', Object.fromEntries(new FormData(event.currentTarget)))
    }}>
      <input className="control" name="note" aria-label="License note" defaultValue={license.note} maxLength={240} placeholder="License note" />
      <input className="control" type="number" name="limit" aria-label="Device limit" min={Math.max(1, license.devices.length)} max="100" defaultValue={license.limit} required />
      <Button type="submit" disabled={busy}>Save</Button>
    </form>
    {license.duration && <form className="inline-form" onSubmit={event => { event.preventDefault(); submit('extend', { days: new FormData(event.currentTarget).get('days') }) }}>
      <input className="control" aria-label="Days to add or remove" type="number" name="days" min="-3650" max="3650" defaultValue="30" required /><Button type="submit" disabled={busy}>Adjust days</Button>
    </form>}
    {confirmDelete ? <div className="confirm"><p>Delete this license and its device bindings?</p><Button variant="danger" disabled={busy} onClick={() => submit('delete')}>Confirm deletion</Button><Button onClick={() => setConfirmDelete(false)}>Cancel</Button></div>
      : <Button variant="danger-text" onClick={() => setConfirmDelete(true)}>Delete license</Button>}
    </div>}
    <div className="detail-section"><h3>Key activity</h3><ActivityList events={activity} data={data} /></div>
  </>
}

function Applications({ data, edit, filter, remove }) {
  if (!data.applications.length) return <Card className="panel empty"><Package size={24} /><p>Create your first application to start issuing keys.</p></Card>
  return <div className="application-grid">{data.applications.map(app => {
    const licenses = data.licenses.filter(license => license.appId === app.id)
    return <Card className="application-card" key={app.id}>
      <div className="application-top"><AppMark app={app} />{edit && <details className="app-action-menu">
        <summary className="icon-button" aria-label={'Manage ' + app.name} title={'Manage ' + app.name}><Ellipsis size={21} /></summary>
        <div className="workspace-options" onClick={event => { event.currentTarget.parentElement.open = false }}>
          <button type="button" onClick={() => edit(app)}>Edit application</button>
          {remove && <button type="button" onClick={() => remove(app)}>Delete application</button>}
        </div>
      </details>}</div>
      <div><h2>{app.name}</h2><p>{app.description || 'Software application'}</p></div>
      <div className="application-meta"><span><strong>{licenses.length}</strong> licenses</span><span><strong>{licenses.filter(license => statusOf(license) === 'Active').length}</strong> active</span></div>
      <Button onClick={() => filter(app.id)}>View licenses</Button>
    </Card>
  })}</div>
}

function Devices({ data, open }) {
  const devices = data.licenses.flatMap(license => license.devices.map(device => ({ device, license }))).sort((a, b) => b.device.last - a.device.last)
  return <Card className="panel">
    <div className="panel-heading"><div><h2>Device bindings</h2><p>{devices.length} bound {devices.length === 1 ? 'device' : 'devices'}</p></div></div>
    <div className="table-wrap"><table><thead><tr><th>Device</th><th>Application</th><th>License status</th><th>Last seen</th><th>License</th></tr></thead>
      <tbody>{devices.map(({ device, license }) => <tr key={license.id + device.id}><td><span className="inline-icon"><Laptop size={16} />{device.id}</span></td><td>{appFor(data, license.appId)?.name}</td><td><Status value={statusOf(license)} /></td><td>{relative(device.last)}</td><td><button className="key-link" onClick={() => open(license.id)}>{license.key.slice(0, 8)}…{license.key.slice(-4)}</button></td></tr>)}</tbody>
    </table>{!devices.length && <div className="empty"><Laptop size={22} /><p>Devices appear after a license is activated.</p></div>}</div>
  </Card>
}

function Integration({ applications, copy, workspace, sites }) {
  const [selected, setSelected] = useState('')
  const id = selected || applications[0]?.id || 'YOUR_APP_ID'
  const sandbox = workspace === 'sample'
  const endpoint = path => programPath(workspace, path)
  const snippet = activationExample(applications.find(app => app.id === id), workspace)
  return <div className="page-content"><div className="integration-grid">
    <Card className="integration-card"><h2>Activate a device</h2>
      <p>Call <code>POST {endpoint('/activate')}</code> when the customer enters a key. Timed licenses start on first activation and the device counts toward the license limit.</p>
      <Field label="Application"><select className="control" value={id} onChange={event => setSelected(event.target.value)}>
        {!applications.length && <option value="YOUR_APP_ID">Create an application to get its ID</option>}
        {applications.map(app => <option key={app.id} value={app.id}>{app.name}</option>)}
      </select></Field>
      <div className="code-block"><pre>{snippet}</pre></div><div><Button icon={Copy} onClick={() => copy(snippet)}>Copy request</Button></div>
    </Card>
    <Card className="integration-card"><h2>Check access</h2><p>Send the same payload to <code>POST {endpoint('/check')}</code> periodically while your app is open. A successful response includes <code>valid</code>, the device ID, and an expiry timestamp in epoch milliseconds or <code>null</code> for lifetime access.</p>
      <p>Stop licensed access after a denial. An expired, paused, banned, or removed license or device returns HTTP 403.</p>
      <h2>{sandbox ? 'Sandbox endpoints' : 'Live endpoints'}</h2>
      <p>{sandbox ? 'These endpoints use Sandbox keys and sessions. Generate an application secret in Sandbox App settings and send it as a bearer credential.' : 'These endpoints use Live keys and sessions. Switch to Sandbox for an isolated test.'}</p>
      {sites && <p>For private Sites, send the Sites service credential from your server in the <code>OAI-Sites-Authorization</code> header.</p>}
    </Card>
  </div><Card className="panel platform-form">
    <h3>Session API</h3>
    <p className="muted">Authenticate with a license key and device ID. Send the returned session token as a bearer credential for heartbeat, content, and sign-out.</p>
    <pre className="code-block">{[
      'sign-in    { appId, key, deviceId, version }',
      'heartbeat  Authorization: Bearer SESSION_TOKEN',
      'content    Authorization: Bearer SESSION_TOKEN',
      ...(!sandbox ? ['download   { releaseId } and the session token'] : []),
      'end        Authorization: Bearer SESSION_TOKEN',
    ].map(route => 'POST ' + endpoint('/v1/') + route).join('\n')}</pre>
    <p className="muted">If the application has a secret, include it as the bearer credential on sign-in. Keep application secrets on a trusted server.</p>
  </Card></div>
}

function App() {
  const workspacePreference = tenantId ? 'lc-workspace-' + tenantId : 'lc-workspace'
  const [page, setPage] = useState(getPage)
  const [workspace, setWorkspace] = useState(() => localStorage.getItem(workspacePreference) === 'sample' ? 'sample' : 'live')
  const [dark, setDark] = useState(() => localStorage.getItem('lc-appearance') !== 'light')
  const [data, setData] = useState(emptyWorkspace)
  const [loaded, setLoaded] = useState(false)
  const [account, setAccount] = useState('Administrator')
  const [menu, setMenu] = useState(false)
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('lc-sidebar') === 'compact')
  const [modal, setModal] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [loadError, setLoadError] = useState('')
  const [loginRequired, setLoginRequired] = useState(false)
  const [passwordLogin, setPasswordLogin] = useState(false)
  const [loginError, setLoginError] = useState('')
  const [accountAccess, setAccountAccess] = useState(null)
  const [role, setRole] = useState('')
  const [grants, setGrants] = useState(null)
  const [selected, setSelected] = useState([])
  const [toast, setToast] = useState('')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('All statuses')
  const [appFilter, setAppFilter] = useState('')
  const [durationFilter, setDurationFilter] = useState('')
  const [issuedFilter, setIssuedFilter] = useState('')
  const [source, setSource] = useState('')
  const [from, setFrom] = useState('')
  const [until, setUntil] = useState('')
  const [oldest, setOldest] = useState(false)
  const [pageSize, setPageSize] = useState(10)
  const [pageIndex, setPageIndex] = useState(0)
  const [eventFilter, setEventFilter] = useState('All events')
  const [logLimit, setLogLimit] = useState(25)
  const [reload, setReload] = useState(0)
  const [dashboardSync, setDashboardSync] = useState({ updatedAt: 0, error: false })
  const workspaceMenu = useRef(null)
  const searchRef = useRef(null)
  const focusSearch = useRef(false)
  const contentRef = useRef(null)
  const sidebarToggle = useRef(null)
  const dashboardRefresh = useRef(null)

  useEffect(() => {
    function onHash() {
      if (location.hash === '#overview') history.replaceState(history.state, '', '#dashboard')
      setPage(getPage())
      setMenu(false)
    }
    if (location.hash === '#overview') onHash()
    function onKey(event) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        openSearch()
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'b') {
        event.preventDefault()
        sidebarToggle.current?.click()
      }
    }
    window.addEventListener('hashchange', onHash)
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('hashchange', onHash); window.removeEventListener('keydown', onKey) }
  }, [])
  useLayoutEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    localStorage.setItem('lc-appearance', dark ? 'dark' : 'light')
  }, [dark])
  useLayoutEffect(() => {
    if (contentRef.current) contentRef.current.scrollTop = 0
  }, [page, workspace])
  useLayoutEffect(() => {
    if (focusSearch.current && searchRef.current) {
      focusSearch.current = false
      searchRef.current.focus()
    }
  }, [page, loaded])
  useEffect(() => {
    const abort = new AbortController()
    localStorage.setItem(workspacePreference, workspace)
    setLoaded(false)
    setLoadError('')
    setLoginRequired(false)
    setAccountAccess(null)
    setData(emptyWorkspace())
    fetch(apiPath('/workspace') + '?workspace=' + workspace, { signal: abort.signal })
      .then(async response => {
        const result = await response.json()
        if (abort.signal.aborted) return
        setPasswordLogin(response.headers.get('X-Licensify-Auth') === 'password')
        if (response.status === 401) setLoginRequired(true)
        if ((response.status === 403 || response.status === 401) && workspace === 'sample') {
          setWorkspace('live')
          return
        }
        if (!response.ok) {
          setAccountAccess(result.accountAccess || null)
          throw new Error(result.error)
        }
        setData(result.data)
        setAccount(result.account)
        setRole(result.role)
        setGrants(result.grants)
        setDashboardSync({ updatedAt: Date.now(), error: false })
        setLoaded(true)
      })
      .catch(error => {
        if (!abort.signal.aborted) setLoadError(error.message || 'Unable to load workspace.')
      })
    return () => abort.abort()
  }, [workspace, reload, workspacePreference])
  useEffect(() => {
    if (!['dashboard', 'analytics'].includes(page) || !loaded || busy || modal) return
    const abort = new AbortController()
    let pending = false
    const refresh = async () => {
      if (document.hidden || pending) return
      pending = true
      try {
        const response = await fetch(apiPath('/workspace') + '?workspace=' + workspace + '&refresh=dashboard', { signal: abort.signal })
        if (abort.signal.aborted) return
        if (response.status === 401 || response.status === 403) {
          setReload(value => value + 1)
          return
        }
        if (!response.ok) throw new Error('Refresh failed')
        const result = await response.json()
        if (abort.signal.aborted) return
        setData(result.data)
        setRole(result.role)
        setGrants(result.grants)
        setDashboardSync({ updatedAt: Date.now(), error: false })
      } catch {
        if (!abort.signal.aborted) setDashboardSync(current => ({ ...current, error: true }))
      } finally { pending = false }
    }
    dashboardRefresh.current = refresh
    const timer = setInterval(refresh, 30_000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      abort.abort()
      dashboardRefresh.current = null
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [page, workspace, loaded, busy, modal])
  useEffect(() => {
    if (!toast) return
    const timeout = setTimeout(() => setToast(''), 3600)
    return () => clearTimeout(timeout)
  }, [toast])
  useEffect(() => { setPageIndex(0) }, [query, status, appFilter, durationFilter, issuedFilter, source, from, until, oldest, pageSize])

  function go(next) {
    location.hash = next
    setPage(next)
    setMenu(false)
  }

  async function ownerLogin(action, password) {
    setBusy(true)
    setLoginError('')
    try {
      const response = await fetch('/api/' + (tenantId ? 'account' : 'owner') + '/' + action, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action === 'login' ? { password } : {}),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error)
      if (tenantId && action === 'logout') { location.replace('/'); return }
      setModal(null)
      setAccount('Administrator')
      setRole('')
      setReload(value => value + 1)
    } catch (error) { setLoginError(error.message) }
    finally { setBusy(false) }
  }
  function openSearch() {
    if (searchRef.current) {
      searchRef.current.focus()
      return
    }
    focusSearch.current = true
    go('licenses')
  }
  function toggleSidebar() {
    if (window.matchMedia('(max-width: 767px)').matches) {
      setMenu(!menu)
    } else {
      setCollapsed(!collapsed)
      if (workspaceMenu.current) workspaceMenu.current.open = false
      localStorage.setItem('lc-sidebar', collapsed ? 'expanded' : 'compact')
    }
  }
  function open(next) {
    setError('')
    setModal(next)
  }
  function chooseWorkspace(next) {
    if (busy) return
    workspaceMenu.current.open = false
    if (next === workspace) return
    setLoaded(false)
    setLoadError('')
    setWorkspace(next)
    setModal(null)
    clearFilters()
    setSelected([])
  }
  function clearFilters() {
    setStatus('All statuses')
    setAppFilter('')
    setDurationFilter('')
    setIssuedFilter('')
    setSource('')
    setFrom('')
    setUntil('')
    setQuery('')
    setPageIndex(0)
  }
  function filterLicenses(nextStatus = 'All statuses', nextApp = '') {
    clearFilters()
    setStatus(nextStatus)
    setAppFilter(nextApp)
    go('licenses')
  }
  async function copy(value) {
    try { await navigator.clipboard.writeText(value); setToast('Copied to clipboard') }
    catch { setToast('Clipboard unavailable. You can select and copy the text.') }
  }
  async function mutate(action, input, { inline = false } = {}) {
    setBusy(true)
    setError('')
    const botSync = ['bot-register', 'bot-disconnect', 'bot-status'].includes(action)
    const endpoint = botSync ? 'bots/' + input.id + '/' + action.slice(4) : action === 'test' ? 'test' : 'manage'
    try {
      const response = await fetch(apiPath('/' + endpoint) + '?workspace=' + workspace, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...input }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error)
      setData(result.data)
      if (action === 'delete') setSelected(current => current.filter(id => id !== input.id))
      if (inline) return result.result
      if (action === 'bulk') { setSelected([]); setModal(null); setToast('Licenses updated'); return }
      if (action === 'generate' || action === 'import') {
        open({ kind: 'issued', ...result.result })
      } else if (['create-app', 'edit-app', 'app-delete', 'delete'].includes(action)) {
        setModal(null)
        setToast({ 'create-app': 'Application created', 'edit-app': 'Application updated', 'app-delete': 'Application deleted', delete: 'License deleted' }[action])
        if (action === 'create-app') go('applications')
      } else {
        setToast(action === 'test' ? 'Device activation verified' : 'License updated')
      }
    } catch (error) {
      if (inline) throw error
      setError(error.message || 'Something went wrong.')
    } finally {
      setBusy(false)
    }
  }
  function issue(importKeys = false) {
    if (data.applications.length) open({ kind: 'issue', importKeys })
    else open({ kind: 'app', fromIssue: true })
  }

  const customers = new Map((data.platform?.customers || []).map(customer => [customer.id, customer]))
  const visible = page === 'licenses' ? filterKeys(data, customers, {
    query, status, appFilter, durationFilter, issuedFilter, source, from, until, oldest,
  }) : []
  const selectedIds = new Set(selected)
  const hiddenSelected = selected.length - visible.filter(license => selectedIds.has(license.id)).length
  const activeIndex = Math.min(pageIndex, Math.max(0, Math.ceil(visible.length / pageSize) - 1))
  const shownLicenses = visible.slice(activeIndex * pageSize, (activeIndex + 1) * pageSize)
  const advanced = Boolean(durationFilter || issuedFilter || source || from || until)
  const filtered = Boolean(query.trim() || status !== 'All statuses' || appFilter || advanced)
  const events = data.events.filter(event => eventFilter === 'All events' || (eventFilter === 'Activations') === (event.type === 'Activation'))
  const modalLicense = modal?.kind === 'license' ? data.licenses.find(license => license.id === modal.id) : null
  const openLicense = id => open({ kind: 'license', id })
  const close = () => { if (!busy) setModal(null) }
  const workspaceName = workspace === 'sample' ? 'Sandbox' : 'Live workspace'
  const writer = role !== 'viewer'
  const canIssue = writer && (!grants || grants.includes('issue'))
  const canExport = writer && (!grants || grants.includes('export'))

  if (!role || loadError) return <EntryLayout><main className="entry-auth"><div className="entry-card">
    <ShieldCheck size={24} className="entry-auth-icon" />
    <h1>{tenantId ? 'Krypton Auth workspace' : 'Admin sign-in'}</h1>
    {!loadError && <p role="status">Checking your sign-in…</p>}
    {loadError && <p role="alert">{loadError}</p>}
    {accountAccess && <p>Signed in as <strong>{accountAccess.email}</strong></p>}
    {loadError && loginRequired && passwordLogin && !tenantId && <form onSubmit={event => {
      event.preventDefault()
      ownerLogin('login', new FormData(event.currentTarget).get('password'))
    }}>
      <Field label="Owner password"><input className="control" name="password" type="password" autoComplete="current-password" required maxLength={128} /></Field>
      {loginError && <p className="error" role="alert">{loginError}</p>}
      <Button variant="primary" type="submit" disabled={busy}>Sign in</Button>
    </form>}
    {loadError && <div className="actions">
      {loginRequired && tenantId && <a className="btn btn-primary" href="/login">Sign in</a>}
      {loginRequired && !passwordLogin && !tenantId && <a className="btn btn-primary" href="/signin-with-chatgpt?return_to=%2Fadmin" target="_top">Sign in with ChatGPT</a>}
      {!loginRequired && <Button icon={RotateCcw} onClick={() => setReload(value => value + 1)}>Retry</Button>}
      {accountAccess && <a className="btn btn-outline" href="/signout-with-chatgpt?return_to=%2Fadmin" target="_top">Switch ChatGPT account</a>}
    </div>}
    {accountAccess && <details><summary>Account access reference</summary>
      <input className="control mono" aria-label="Account access reference" readOnly value={accountAccess.reference} onFocus={event => event.currentTarget.select()} />
      <Button icon={Copy} onClick={() => copy(accountAccess.reference)}>{toast || 'Copy reference'}</Button>
    </details>}
  </div></main></EntryLayout>

  return <div className={'shell' + (menu ? ' menu-open' : '') + (collapsed ? ' compact-sidebar' : '')}>
    <a href="#console-content" className="skip-link" onClick={event => { event.preventDefault(); contentRef.current?.focus() }}>Skip to content</a>
    <header className="topbar">
      <div className="top-left"><button ref={sidebarToggle} type="button" className="icon-button" aria-label="Toggle navigation" aria-controls="console-sidebar" onClick={toggleSidebar}><PanelLeft size={18} /></button><Brand href="#dashboard" />
      </div>
      <div className="top-right">
        <nav className="top-navigation" aria-label="Top navigation">
          <a href="#api">Integration guide</a>
        </nav>
        <button className="top-search" aria-label="Search licenses" onClick={openSearch}><Search size={19} /><span>Search licenses</span><kbd>Ctrl K</kbd></button>
        <IconButton icon={Palette} label={dark ? 'Switch to light mode' : 'Switch to dark mode'} onClick={() => setDark(!dark)} />
        <button className="avatar" aria-label="Account" title={account} onClick={() => open({ kind: 'account' })}>{account.charAt(0).toUpperCase()}</button>
      </div>
    </header>
    <aside className="sidebar" id="console-sidebar">
      <details className="workspace-picker" ref={workspaceMenu}>
        <summary title="Switch workspace" aria-label={'Switch workspace, ' + workspaceName}><span className="workspace-icon"><Package size={16} /></span><span className="workspace-text"><strong>{workspaceName}</strong><small>{workspace === 'sample' ? 'Example data' : 'Production licenses'}</small></span><ChevronsUpDown size={14} /></summary>
        <div className="workspace-options">
          {(role === 'owner' ? ['sample', 'live'] : ['live']).map(value => <button disabled={busy} key={value} onClick={() => chooseWorkspace(value)}>{value === 'live' ? 'Live workspace' : 'Sandbox'} {workspace === value && <Check size={15} />}</button>)}
        </div>
      </details>
      <nav aria-label="Console">
        {navigation.map(([group, items]) => <div className="nav-group" key={group}><span>{group}</span>{items.filter(([id]) => (!tenantId || !['team', 'mcp'].includes(id)) && (role === 'owner' || !restrictedPages.has(id))).map(([id, label, Icon]) =>
          <a href={'#' + id} aria-label={label} title={label} onClick={() => setMenu(false)} aria-current={page === id ? 'page' : undefined} key={id}><Icon size={18} /><span>{label}</span></a>
        )}</div>)}
      </nav>
      <div className="sidebar-foot"><button aria-label="About this console" title="About this console" onClick={() => open({ kind: 'about' })}><CircleHelp size={18} /><span>About this console</span></button></div>
    </aside>
    {menu && <button className="nav-backdrop" aria-label="Close navigation" onClick={() => setMenu(false)} />}
    <main className="content-inset" id="console-content" ref={contentRef} tabIndex={-1}>
      <div className="page-heading"><div><h1>{pages[page]}</h1><p>{stateDescriptions[page]}</p></div>
        <div className="page-actions" aria-busy={!loaded}>
          {page === 'dashboard' && <Button onClick={() => go('analytics')} icon={AnalyticsBars}>View analytics</Button>}
          {['dashboard', 'analytics'].includes(page) && <Button disabled={!loaded || busy || !!modal} onClick={() => dashboardRefresh.current?.()} icon={RotateCcw}>Refresh</Button>}
          {page === 'dashboard' && canIssue && <Button disabled={!loaded} variant="primary" icon={KeyRound} onClick={() => issue()}>Generate license</Button>}
          {page === 'licenses' && canIssue && <Button disabled={!loaded} onClick={() => issue(true)} icon={Upload}>Import</Button>}
          {page === 'licenses' && canIssue && <Button disabled={!loaded} variant="primary" icon={Plus} onClick={() => issue()}>Generate license</Button>}
          {page === 'applications' && role === 'owner' && <Button disabled={!loaded} variant="primary" icon={Plus} onClick={() => open({ kind: 'app' })}>New application</Button>}
        </div>
      </div>
      {!loaded && !loadError && <LoadingView page={page} />}
      {loaded && page === 'dashboard' && <Dashboard key={workspace} data={data} go={go} open={openLicense} refreshStatus={dashboardSync}
        setup={<SetupGuide data={data} go={go} issue={issue} canIssue={canIssue} copy={copy} workspace={workspace} />}
        inventory={<WorkspaceInventory data={data} go={go} filter={filterLicenses} />}
        recentLicenses={<RecentLicenses data={data} open={openLicense} filter={filterLicenses} />}
        renderActivity={events => <ActivityList events={events} data={data} />} />}
      {loaded && page === 'analytics' && <Analytics key={workspace} data={data} go={go} filter={filterLicenses} open={openLicense}
        preferenceKey={'lc-dashboard-' + (tenantId || 'owner') + '-' + workspace} refreshStatus={dashboardSync}
        renderActivations={points => <ActivationChart points={points} />}
        renderBreakdown={(since, now) => <AnalyticsBreakdown data={data} since={since} now={now} />} />}
      {loaded && page === 'licenses' && <Card className="panel">
        <div className="filters license-filter-bar">
          <label className="search-field"><Search size={19} /><input ref={searchRef} aria-label="Search licenses" placeholder="Key, device, customer, or note…" value={query} onChange={event => setQuery(event.target.value)} /></label>
          <select aria-label="Application filter" className="control compact" value={appFilter} onChange={event => setAppFilter(event.target.value)}><option value="">All applications</option>{data.applications.map(app => <option key={app.id} value={app.id}>{app.name}</option>)}</select>
          <select aria-label="Status filter" className="control compact" value={status} onChange={event => setStatus(event.target.value)}>{['All statuses', ...statuses].map(option => <option key={option}>{option}</option>)}</select>
          <Button disabled={!filtered} onClick={clearFilters}>Clear filters</Button>
        </div>
        <details className="license-advanced">
          <summary>More filters{advanced && ' · Active'}</summary>
          <div className="filters">
          <select aria-label="License duration" className="control compact" value={durationFilter} onChange={event => setDurationFilter(event.target.value)}>
            <option value="">All durations</option><option value="lifetime">Lifetime</option><option value="short">Up to 30 days</option><option value="long">Over 30 days</option>
          </select>
          <select aria-label="Issued date" className="control compact" value={issuedFilter} onChange={event => setIssuedFilter(event.target.value)}>
            <option value="">Any issue date</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option>
          </select>
          <select aria-label="Key source" className="control compact" value={source} onChange={event => setSource(event.target.value)}>
            <option value="">All sources</option>{Object.entries(sources).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <label className="license-date">Issued from<input className="control compact" type="date" value={from} max={until || undefined} onChange={event => setFrom(event.target.value)} /></label>
          <label className="license-date">Issued through<input className="control compact" type="date" value={until} min={from || undefined} onChange={event => setUntil(event.target.value)} /></label>
          </div>
        </details>
        <div className="filters license-result-tools">
          <label className="license-date">Sort<select className="control compact" value={oldest ? 'oldest' : 'newest'} onChange={event => setOldest(event.target.value === 'oldest')}>
            <option value="newest">Newest first</option><option value="oldest">Oldest first</option>
          </select></label>
          <label className="license-date">Rows per page<select className="control compact" value={pageSize} onChange={event => setPageSize(Number(event.target.value))}>
            {[10, 25, 50].map(size => <option key={size}>{size}</option>)}
          </select></label>
          {canExport && <><Button icon={ArrowDownToLine} disabled={!visible.length} onClick={() => exportCsv(visible, data)}>Export CSV</Button><Button disabled={!visible.length} onClick={() => download('licenses.txt', visible.map(item => item.key).join('\n'))}>Export TXT</Button></>}
        </div>
        {writer && selected.length > 0 && <div className="filters"><span role="status">{selected.length} selected across pages{hiddenSelected > 0 ? ' · ' + hiddenSelected + ' outside current filters' : ''} · Limit {bulkLimit}</span>{canExport && <Button onClick={() => copy(data.licenses.filter(item => selected.includes(item.id)).map(item => item.key).join('\n'))}>Copy keys</Button>}<Button onClick={() => open({ kind: 'bulk' })}>Bulk action</Button><Button onClick={() => setSelected([])}>Clear</Button></div>}
        <LicenseTable records={shownLicenses} data={data} open={openLicense} selected={selected} customers={customers}
          empty={filtered ? 'No license keys match your filters.' : 'No license keys yet. Generate or import keys to get started.'}
          toggle={writer ? id => setSelected(current => current.includes(id) ? current.filter(value => value !== id) : current.length < bulkLimit ? [...current, id] : current) : undefined}
          togglePage={(ids, clear) => setSelected(current => {
            if (clear) return current.filter(id => !ids.includes(id))
            const next = [...new Set([...current, ...ids])]
            return next.length <= bulkLimit ? next : current
          })} />
        <div className="pagination"><span>{visible.length ? activeIndex * pageSize + 1 : 0}–{Math.min((activeIndex + 1) * pageSize, visible.length)} of {visible.length}</span><div><IconButton label="Previous page" icon={ChevronLeft} disabled={activeIndex === 0} onClick={() => setPageIndex(activeIndex - 1)} /><IconButton label="Next page" icon={ChevronRight} disabled={(activeIndex + 1) * pageSize >= visible.length} onClick={() => setPageIndex(activeIndex + 1)} /></div></div>
      </Card>}
      {loaded && page === 'applications' && <Applications data={data} edit={writer && (!grants || grants.includes('apps')) ? app => open({ kind: 'app', app }) : undefined}
        remove={role === 'owner' ? app => open({ kind: 'app-delete', app }) : undefined} filter={id => filterLicenses('All statuses', id)} />}
      {loaded && page === 'devices' && <Devices data={data} open={openLicense} />}
      {loaded && page === 'activity' && <Card className="panel">
        <div className="panel-heading"><div><h2>Workspace events</h2><p>Most recent {events.length} matching events</p></div>
          <select aria-label="Event type" className="control compact" value={eventFilter} onChange={event => { setEventFilter(event.target.value); setLogLimit(25) }}><option>All events</option><option>Activations</option><option>Management changes</option></select></div>
        <ActivityList events={events.slice(0, logLimit)} data={data} />
        {events.length > logLimit && <div className="pagination"><Button onClick={() => setLogLimit(logLimit + 25)}>Load more</Button></div>}
      </Card>}
      {loaded && page === 'api' && <Integration key={workspace} applications={data.applications} workspace={workspace} sites={!passwordLogin && !tenantId} copy={copy} />}
      {loaded && page === 'sdk' && <SdkExamples key={workspace} applications={data.applications} workspace={workspace} copy={copy} />}
      {loaded && platformPages.has(page) && <PlatformPage key={page + workspace} page={page} data={data} mutate={mutate} busy={busy} role={role} grants={grants} workspace={workspace} reload={() => setReload(reload + 1)} />}
      {loaded && <footer><span>Frontend design and development by <a href="https://github.com/QuantumNous/new-api" target="_blank" rel="noreferrer">New API contributors.</a></span><div className="actions"><a href={portalPath('customer')}>Customer portal</a><a href={portalPath('reseller')}>Reseller portal</a><button onClick={() => open({ kind: 'about' })}>About &amp; source</button></div></footer>}
    </main>
    {modal?.kind === 'app' && <Dialog title={modal.app ? 'Edit application' : 'New application'} description={modal.fromIssue ? 'Create an application before issuing a license.' : 'Set the application name and description.'} close={close}>
      {error && <p className="error" role="alert">{error}</p>}
      <ApplicationForm app={modal.app} busy={busy} save={values => mutate(modal.app ? 'edit-app' : 'create-app', { ...values, id: modal.app?.id })} />
    </Dialog>}
    {modal?.kind === 'app-delete' && <Dialog title="Delete application" description="Only empty applications can be deleted. Disable an application with linked records to retain its history." close={close}>
      {error && <p className="error" role="alert">{error}</p>}
      <form onSubmit={event => {
        event.preventDefault()
        mutate('app-delete', { id: modal.app.id, confirm: new FormData(event.currentTarget).get('confirm') })
      }}>
        <Field label={'Type ' + modal.app.name + ' to confirm'}><input className="control" name="confirm" autoComplete="off" required /></Field>
        <div className="dialog-actions"><Button onClick={close}>Cancel</Button><Button variant="danger" type="submit" disabled={busy}>Delete application</Button></div>
      </form>
    </Dialog>}
    {modal?.kind === 'issue' && <Dialog title={modal.importKeys ? 'Import licenses' : 'Generate licenses'} description={'Issue keys in the ' + workspaceName.toLowerCase() + '.'} close={close}>
      {error && <p className="error" role="alert">{error}</p>}
      <IssueForm applications={data.applications} selectedApp={appFilter} importKeys={modal.importKeys} busy={busy} save={values => mutate(modal.importKeys ? 'import' : 'generate', values)} />
    </Dialog>}
    {modal?.kind === 'issued' && <Dialog title={modal.keys.length ? 'Licenses ready' : 'No new keys'} description={modal.skipped ? modal.skipped + ' duplicate keys skipped.' : 'Copy or download these keys for delivery.'} close={close}>
      {modal.keys.length > 0 && <><textarea aria-label="Issued keys" className="control mono" rows={Math.min(modal.keys.length + 1, 8)} readOnly value={modal.keys.join('\n')} /><div className="dialog-actions"><Button icon={ArrowDownToLine} onClick={() => download('license-keys.txt', modal.keys.join('\n'))}>Download TXT</Button><Button variant="primary" icon={Copy} onClick={() => copy(modal.keys.join('\n'))}>Copy keys</Button></div></>}
    </Dialog>}
    {modalLicense && <Dialog title="License details" description="Manage access, expiration, and device bindings." close={close} side>
      {error && <p className="error" role="alert">{error}</p>}
      <LicenseDetail key={modalLicense.id} license={modalLicense} data={data} copy={copy} busy={busy} readOnly={!writer} allowTest={workspace === 'sample'} submit={(action, values) => mutate(action, { id: modalLicense.id, ...values })} />
    </Dialog>}
    {modal?.kind === 'bulk' && <Dialog title="Apply bulk action" description={hiddenSelected > 0 ? `This changes ${selected.length} selected keys, including ${hiddenSelected} outside the current filters.` : `This changes ${selected.length} selected keys.`} close={close}>
      {error && <p className="error" role="alert">{error}</p>}
      <form onSubmit={event => { event.preventDefault(); const values = Object.fromEntries(new FormData(event.currentTarget)); mutate('bulk', { ...values, ids: selected }) }}>
        <Field label="Action"><select className="control" name="operation">{['pause', 'resume', 'ban', 'unban', 'reset', 'extend', 'delete'].map(action => <option key={action} value={action}>{action === 'extend' ? 'Adjust time' : action}</option>)}</select></Field>
        <Field label="Days to add or remove for time adjustments"><input className="control" name="days" type="number" defaultValue="30" min="-3650" max="3650" /></Field>
        <div className="dialog-actions"><Button variant="primary" type="submit" disabled={busy}>Confirm changes</Button></div>
      </form>
    </Dialog>}
    {modal?.kind === 'about' && <Dialog title="About Krypton Auth" close={close}>
      <div className="about"><p>A licensing dashboard adapted from New API. Frontend design and development by New API contributors.</p>
        <p>New API © QuantumNous and contributors. This modified version is available under the GNU Affero General Public License v3.0 and is provided without warranty. You may redistribute it under the license terms.</p>
        <p>Geist Sans is available under the SIL Open Font License. The interface uses Font Awesome Free solid icons from the ff0l library under CC BY 4.0.</p>
        <div className="legal-links"><a href="https://github.com/QuantumNous/new-api" target="_blank" rel="noreferrer">Original New API project</a><a href="/LICENSE">View license</a><a href="/source.tar.gz" download>Download corresponding source</a><a href="https://ff0l.github.io/ff0l-icon-library/" target="_blank" rel="noreferrer">ff0l icon library</a><a href="/font-awesome-license.txt">Icon license</a><a href="/geist-license.txt">Font license</a></div>
      </div>
    </Dialog>}
    {modal?.kind === 'account' && <Dialog title="Account" close={close}><p className="muted">{account}</p>
      {loginError && <p className="error" role="alert">{loginError}</p>}
      {(passwordLogin || tenantId) && loaded && <Button disabled={busy} onClick={() => ownerLogin('logout')}>Sign out</Button>}
    </Dialog>}
    {toast && <div className="toast" role="status"><CircleCheck size={18} />{toast}</div>}
  </div>
}

const queryParams = new URLSearchParams(location.search)
const portal = queryParams.get('portal')
const path = location.pathname.replace(/\/$/, '') || '/'
let view = <Landing />
if (path === '/admin' || tenantId) view = <App />
if (path === '/login' || path === '/signup') view = <WorkspaceSignIn register={path === '/signup'} />
if ((path === '/' || tenantId) && (portal === 'customer' || portal === 'reseller')) {
  view = <Portal kind={portal} initialApp={queryParams.get('app') || ''} />
}
createRoot(document.getElementById('root')).render(view)
