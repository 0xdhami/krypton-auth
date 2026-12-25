import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Activity, AppWindow, ArrowDownToLine, BookOpen, Check, ChevronDown, ChevronLeft,
  ChevronRight, ChevronsUpDown, CircleCheck, CircleHelp, CodeXml, Copy, Ellipsis,
  History, KeyRound, LayoutDashboard, Laptop, Menu, Moon, Package, PanelLeft,
  Plus, RotateCcw, Search, ShieldCheck, Sun, Upload, X,
} from 'lucide-react'
import { Card } from './upstream/card'
import { DAY, emptyWorkspace, statusOf, statuses } from './model'
import '@fontsource-variable/public-sans'
import './style.css'

const navigation = [
  ['Workspace', [['dashboard', 'Dashboard', LayoutDashboard], ['licenses', 'Licenses', KeyRound], ['applications', 'Applications', AppWindow]]],
  ['Monitoring', [['devices', 'Devices', Laptop], ['activity', 'Activity log', History]]],
  ['Developer', [['api', 'API & integration', CodeXml]]],
]
const pages = Object.fromEntries(navigation.flatMap(([, items]) => items.map(item => [item[0], item[1]])))
const stateDescriptions = {
  dashboard: 'Monitor your licenses, applications, and device activity.',
  licenses: 'Issue, import, and manage software license keys.',
  applications: 'Configure the software products you issue licenses for.',
  devices: 'View devices bound to a license and manage access.',
  activity: 'Review license changes and device activations.',
  api: 'Integrate license activation and check-ins into your software.',
}
const fmt = new Intl.NumberFormat()
const date = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' })
const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })
const today = () => { const day = new Date(); day.setHours(0, 0, 0, 0); return day.getTime() }
const getPage = () => Object.hasOwn(pages, location.hash.slice(1)) ? location.hash.slice(1) : 'dashboard'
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
  return <button type="button" className={'btn ' + variant} {...props}>{Icon && <Icon size={16} />}{children}</button>
}

function IconButton({ label, icon: Icon, ...props }) {
  return <button type="button" className="icon-button" aria-label={label} title={label} {...props}><Icon size={17} /></button>
}

function AppMark({ app, small = false }) {
  return <span className={'app-mark ' + (app?.color || 'blue') + (small ? ' small' : '')}><Package size={small ? 15 : 20} /></span>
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

function LicenseTable({ records, data, open, empty = 'No licenses found.' }) {
  return <div className="table-wrap"><table>
    <thead><tr><th>License key</th><th>Application</th><th>Status</th><th>Devices</th><th>Expires</th><th><span className="sr-only">Actions</span></th></tr></thead>
    <tbody>{records.map(license => {
      const app = appFor(data, license.appId)
      return <tr key={license.id}>
        <td><button className="key-link" onClick={() => open(license.id)}>{license.key.slice(0, 11)}<span>••••</span>{license.key.slice(-4)}</button></td>
        <td><span className="table-app"><AppMark app={app} small />{app?.name}</span></td>
        <td><Status value={statusOf(license)} /></td>
        <td className="muted"><span className="inline-icon"><Laptop size={14} />{license.devices.length} / {license.limit}</span></td>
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
      <span className={'event-icon ' + (event.type === 'Activation' ? 'blue' : 'violet')}><Icon size={16} /></span>
      <div className="event-main"><strong>{event.type}</strong><div>{appFor(data, event.appId)?.name || 'Application'} <span>·</span> {event.detail}</div></div>
      <time dateTime={new Date(event.time).toISOString()} title={date.format(event.time)}>{relative(event.time)}</time>
    </div>
  })}</div>
}

function ActivationChart({ events }) {
  const [range, setRange] = useState('7')
  const days = Number(range)
  const start = today() - (days - 1) * DAY
  const counts = Array.from({ length: days }, () => 0)
  for (const event of events) {
    const index = Math.floor((event.time - start) / DAY)
    if (event.type === 'Activation' && index >= 0 && index < days) counts[index]++
  }
  const scale = Math.max(4, Math.ceil(Math.max(...counts) / 4) * 4)
  const ticks = [scale, scale * .75, scale * .5, scale * .25, 0]
  return <Card className="panel chart-card">
    <div className="panel-heading"><div><h2>Activation trend</h2><p>New device activations over time</p></div>
      <select className="control compact" aria-label="Activation date range" value={range} onChange={event => setRange(event.target.value)}><option value="7">Last 7 days</option><option value="14">Last 14 days</option><option value="30">Last 30 days</option></select>
    </div>
    <div className="chart">
      <div className="chart-y" aria-hidden="true">{ticks.map(tick => <span key={tick}>{tick}</span>)}</div>
      <div className="plot">
        <div className="gridlines" aria-hidden="true">{ticks.map(tick => <i key={tick} />)}</div>
        <div className="bars" style={{ '--columns': days }}>
          {counts.map((count, index) => {
            const timestamp = start + index * DAY
            const label = days === 7 ? weekday.format(timestamp) : shortDate.format(timestamp)
            const show = index % (days === 30 ? 5 : days === 14 ? 2 : 1) === 0 || index === days - 1
            return <div className="bar-slot" key={timestamp}>
              <div className={'bar ' + (index === days - 1 ? 'today' : '')} title={shortDate.format(timestamp) + ' · ' + count + ' activations'} style={{ height: count / scale * 100 + '%' }} />
              {show && <span className="bar-caption">{label}</span>}
            </div>
          })}
        </div>
      </div>
    </div>
    <div className="chart-footer"><span><i />Device activations</span><strong>{counts.reduce((sum, value) => sum + value, 0)} total</strong></div>
  </Card>
}

function Dashboard({ data, go, open, filter }) {
  const active = data.licenses.filter(license => statusOf(license) === 'Active')
  const devices = active.reduce((sum, license) => sum + license.devices.length, 0)
  const apps = data.applications.length
  const cards = [
    ['Total licenses', data.licenses.length, KeyRound, 'blue', 'Across all applications', () => filter('All statuses')],
    ['Active licenses', active.length, CircleCheck, 'emerald', 'Currently valid licenses', () => filter('Active')],
    ['Applications', apps, AppWindow, 'violet', 'Products with licensing enabled', () => go('applications')],
    ['Bound devices', devices, Laptop, 'blue', 'On active licenses', () => go('devices')],
  ]
  return <>
    <div className="metrics">{cards.map(([label, count, Icon, color, detail, click]) =>
      <Card className="metric" key={label}><button className="metric-button" onClick={click}>
        <div className="metric-top"><span>{label}</span><span className={'metric-icon ' + color}><Icon size={17} /></span></div>
        <strong>{fmt.format(count)}</strong><p>{detail}</p>
      </button></Card>
    )}</div>
    <div className="dashboard-grid">
      <ActivationChart events={data.events} />
      <Card className="panel activity-card">
        <div className="panel-heading"><div><h2>Recent activity</h2><p>Latest changes in this workspace</p></div><IconButton icon={History} label="Open activity log" onClick={() => go('activity')} /></div>
        <ActivityList events={data.events.slice(0, 5)} data={data} />
      </Card>
    </div>
    <Card className="panel recent">
      <div className="panel-heading"><div><h2>Recent licenses</h2><p>Most recently issued license keys</p></div><Button onClick={() => filter('All statuses')}>View all licenses</Button></div>
      <LicenseTable records={data.licenses.slice(0, 5)} data={data} open={open} empty="Issue your first license to see it here." />
    </Card>
  </>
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
      <Field label="Duration (days)"><input className="control" type="number" name="days" min={0} max={3650} defaultValue={30} required /></Field>
    </div>
    <p className="form-hint">Enter 0 for a lifetime license. A timed license starts on its first activation.</p>
    <Field label="Note"><input className="control" name="note" maxLength={240} placeholder="Optional internal note" /></Field>
    <div className="dialog-actions"><Button icon={importKeys ? Upload : Plus} variant="primary" type="submit" disabled={busy}>{importKeys ? 'Import keys' : 'Generate keys'}</Button></div>
  </form>
}

function LicenseDetail({ license, data, copy, submit, busy, allowTest }) {
  const [confirmDelete, setConfirmDelete] = useState(false)
  const app = appFor(data, license.appId)
  const status = statusOf(license)
  return <>
    <div className="detail-key"><code>{license.key}</code><IconButton icon={Copy} label="Copy license key" onClick={() => copy(license.key)} /></div>
    <dl className="detail-grid">
      <div><dt>Application</dt><dd>{app?.name}</dd></div><div><dt>Status</dt><dd><Status value={status} /></dd></div>
      <div><dt>Issued</dt><dd>{dateOr(license.createdAt)}</dd></div><div><dt>Expires</dt><dd>{dateOr(license.expiresAt, license.duration ? 'On activation' : 'Lifetime')}</dd></div>
      <div><dt>Activated</dt><dd>{dateOr(license.activatedAt)}</dd></div><div><dt>Device limit</dt><dd>{license.limit}</dd></div>
    </dl>
    {license.note && <div className="detail-section"><h3>Note</h3><p>{license.note}</p></div>}
    <div className="detail-section"><h3>Bound devices <small>{license.devices.length} / {license.limit}</small></h3>
      {license.devices.length ? license.devices.map(device => <div className="device-row" key={device.id}><Laptop size={17} /><span><strong>{device.id}</strong><small>Last seen {relative(device.last)}</small></span><Button disabled={busy} onClick={() => submit('detach', { deviceId: device.id })}>Remove</Button></div>) : <p>No devices bound.</p>}
    </div>
    <div className="detail-section"><h3>Actions</h3><div className="actions">
      <Button disabled={busy} onClick={() => submit(license.pausedAt ? 'resume' : 'pause')}>{license.pausedAt ? 'Resume' : 'Pause'}</Button>
      <Button disabled={busy} onClick={() => submit(license.banned ? 'unban' : 'ban')}>{license.banned ? 'Unban' : 'Ban key'}</Button>
      <Button disabled={busy || !license.devices.length} onClick={() => submit('reset')} icon={RotateCcw}>Reset devices</Button>
      {allowTest && <Button disabled={busy} onClick={() => submit('test', { appId: license.appId, key: license.key, deviceId: 'Sandbox workstation' })}>Test activation</Button>}
    </div>
    {license.duration && <form className="inline-form" onSubmit={event => { event.preventDefault(); submit('extend', { days: new FormData(event.currentTarget).get('days') }) }}>
      <input className="control" aria-label="Days to add" type="number" name="days" min="1" max="3650" defaultValue="30" required /><Button type="submit" disabled={busy}>Add days</Button>
    </form>}
    {confirmDelete ? <div className="confirm"><p>Delete this license and its device bindings?</p><Button variant="danger" disabled={busy} onClick={() => submit('delete')}>Confirm deletion</Button><Button onClick={() => setConfirmDelete(false)}>Cancel</Button></div>
      : <Button variant="danger-text" onClick={() => setConfirmDelete(true)}>Delete license</Button>}
    </div>
  </>
}

function Applications({ data, edit, filter }) {
  if (!data.applications.length) return <Card className="panel empty"><Package size={24} /><p>Create your first application to start issuing keys.</p></Card>
  return <div className="application-grid">{data.applications.map(app => {
    const licenses = data.licenses.filter(license => license.appId === app.id)
    return <Card className="application-card" key={app.id}>
      <div className="application-top"><AppMark app={app} /><IconButton icon={Ellipsis} label={'Edit ' + app.name} onClick={() => edit(app)} /></div>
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

function Integration({ applications, copy }) {
  const [selected, setSelected] = useState('')
  const id = selected || applications[0]?.id || 'YOUR_APP_ID'
  const snippet = [
    'curl ' + location.origin + '/api/activate \\',
    "  -H 'Content-Type: application/json' \\",
    '  -H "OAI-Sites-Authorization: Bearer $SITES_SERVICE_TOKEN" \\',
    "  -d '" + JSON.stringify({ appId: id, key: 'YOUR_LICENSE_KEY', deviceId: 'YOUR_DEVICE_ID' }) + "'",
  ].join('\n')
  return <div className="integration-grid">
    <Card className="integration-card"><h2>Activate a device</h2>
      <p>Call <code>POST /api/activate</code> when the customer enters a key. Timed licenses start on first activation and the device counts toward the license limit.</p>
      <Field label="Application"><select className="control" value={id} onChange={event => setSelected(event.target.value)}>
        {!applications.length && <option value="YOUR_APP_ID">Create a live application to get its ID</option>}
        {applications.map(app => <option key={app.id} value={app.id}>{app.name}</option>)}
      </select></Field>
      <div className="code-block"><pre>{snippet}</pre></div><div><Button icon={Copy} onClick={() => copy(snippet)}>Copy request</Button></div>
    </Card>
    <Card className="integration-card"><h2>Check access</h2><p>Send the same payload to <code>POST /api/check</code> periodically while your app is open. A successful response includes <code>valid</code>, the device ID, and an expiry timestamp in epoch milliseconds or <code>null</code> for lifetime access.</p>
      <p>Stop licensed access after a denial. An expired, paused, banned, or removed license or device returns HTTP 403.</p>
      <h2>Private Site access</h2><p>Send requests through your application server using the Sites service credential for this Site. Store the credential on the server and pass individual customer keys and stable, app-generated device IDs in request bodies.</p>
      <p>Both endpoints validate licenses from the Live workspace.</p>
    </Card>
  </div>
}

function App() {
  const [page, setPage] = useState(getPage)
  const [workspace, setWorkspace] = useState(() => localStorage.getItem('lc-workspace') === 'live' ? 'live' : 'sample')
  const [dark, setDark] = useState(() => localStorage.getItem('lc-theme') === 'dark')
  const [data, setData] = useState(emptyWorkspace)
  const [loaded, setLoaded] = useState(false)
  const [account, setAccount] = useState('Administrator')
  const [menu, setMenu] = useState(false)
  const [modal, setModal] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [loadError, setLoadError] = useState('')
  const [toast, setToast] = useState('')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('All statuses')
  const [appFilter, setAppFilter] = useState('')
  const [pageIndex, setPageIndex] = useState(0)
  const [eventFilter, setEventFilter] = useState('All events')
  const [logLimit, setLogLimit] = useState(25)
  const [reload, setReload] = useState(0)
  const workspaceMenu = useRef(null)
  const searchRef = useRef(null)

  useEffect(() => {
    function onHash() { setPage(getPage()); setMenu(false) }
    function onKey(event) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        location.hash = 'licenses'
        requestAnimationFrame(() => searchRef.current?.focus())
      }
    }
    window.addEventListener('hashchange', onHash)
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('hashchange', onHash); window.removeEventListener('keydown', onKey) }
  }, [])
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    localStorage.setItem('lc-theme', dark ? 'dark' : 'light')
  }, [dark])
  useEffect(() => {
    const abort = new AbortController()
    localStorage.setItem('lc-workspace', workspace)
    setLoaded(false)
    setLoadError('')
    setData(emptyWorkspace())
    fetch('/api/workspace?workspace=' + workspace, { signal: abort.signal })
      .then(async response => {
        const result = await response.json()
        if (!response.ok) throw new Error(result.error)
        setData(result.data)
        setAccount(result.account)
        setLoaded(true)
      })
      .catch(error => {
        if (!abort.signal.aborted) setLoadError(error.message || 'Unable to load workspace.')
      })
    return () => abort.abort()
  }, [workspace, reload])
  useEffect(() => {
    if (!toast) return
    const timeout = setTimeout(() => setToast(''), 3600)
    return () => clearTimeout(timeout)
  }, [toast])
  useEffect(() => { setPageIndex(0) }, [query, status, appFilter])

  function go(next) {
    location.hash = next
    setPage(next)
    setMenu(false)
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
    setStatus('All statuses')
    setAppFilter('')
    setQuery('')
  }
  function filterLicenses(nextStatus = 'All statuses', nextApp = '') {
    setStatus(nextStatus)
    setAppFilter(nextApp)
    setQuery('')
    go('licenses')
  }
  async function copy(value) {
    try { await navigator.clipboard.writeText(value); setToast('Copied to clipboard') }
    catch { setToast('Clipboard unavailable. You can select and copy the text.') }
  }
  async function mutate(action, input) {
    setBusy(true)
    setError('')
    const endpoint = action === 'test' ? 'test' : 'manage'
    try {
      const response = await fetch('/api/' + endpoint + '?workspace=' + workspace, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...input }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error)
      setData(result.data)
      if (action === 'generate' || action === 'import') {
        open({ kind: 'issued', ...result.result })
      } else if (['create-app', 'edit-app', 'delete'].includes(action)) {
        setModal(null)
        setToast({ 'create-app': 'Application created', 'edit-app': 'Application updated', delete: 'License deleted' }[action])
        if (action === 'create-app') go('applications')
      } else {
        setToast(action === 'test' ? 'Device activation verified' : 'License updated')
      }
    } catch (error) {
      setError(error.message || 'Something went wrong.')
    } finally {
      setBusy(false)
    }
  }
  function issue(importKeys = false) {
    if (data.applications.length) open({ kind: 'issue', importKeys })
    else open({ kind: 'app', fromIssue: true })
  }

  const visible = data.licenses.filter(license => {
    const search = query.trim().toLowerCase()
    const values = [license.key, license.note, appFor(data, license.appId)?.name || '', ...license.devices.map(device => device.id)]
    return (!appFilter || license.appId === appFilter)
      && (status === 'All statuses' || statusOf(license) === status)
      && (!search || values.some(value => value.toLowerCase().includes(search)))
  })
  const activeIndex = Math.min(pageIndex, Math.max(0, Math.ceil(visible.length / 10) - 1))
  const shownLicenses = visible.slice(activeIndex * 10, activeIndex * 10 + 10)
  const events = data.events.filter(event => eventFilter === 'All events' || (eventFilter === 'Activations') === (event.type === 'Activation'))
  const modalLicense = modal?.kind === 'license' ? data.licenses.find(license => license.id === modal.id) : null
  const openLicense = id => open({ kind: 'license', id })
  const close = () => { if (!busy) setModal(null) }
  const workspaceName = workspace === 'sample' ? 'Sandbox' : 'Live workspace'

  return <div className={'shell ' + (menu ? 'menu-open' : '')}>
    <header className="topbar">
      <div className="top-left"><IconButton icon={PanelLeft} label={menu ? 'Close navigation' : 'Toggle navigation'} onClick={() => setMenu(!menu)} /><a className="brand" href="#dashboard">
        <span className="brand-mark"><ShieldCheck size={20} strokeWidth={2.2} /></span><strong>License Console</strong></a>
      </div>
      <div className="top-right">
        <button className="top-search" onClick={() => { go('licenses'); requestAnimationFrame(() => searchRef.current?.focus()) }}><Search size={15} /><span>Search licenses</span><kbd>Ctrl K</kbd></button>
        <IconButton icon={dark ? Sun : Moon} label={dark ? 'Switch to light mode' : 'Switch to dark mode'} onClick={() => setDark(!dark)} />
        <div className="header-divider" />
        <span className="avatar" title={account}>{account.charAt(0).toUpperCase()}</span>
      </div>
    </header>
    <aside className="sidebar">
      <details className="workspace-picker" ref={workspaceMenu}>
        <summary><span className="workspace-icon"><Package size={17} /></span><span><strong>{workspaceName}</strong><small>{workspace === 'sample' ? 'Example data' : 'Production licenses'}</small></span><ChevronsUpDown size={14} /></summary>
        <div className="workspace-options">
          {['sample', 'live'].map(value => <button disabled={busy} key={value} onClick={() => chooseWorkspace(value)}>{value === 'live' ? 'Live workspace' : 'Sandbox'} {workspace === value && <Check size={15} />}</button>)}
        </div>
      </details>
      <nav aria-label="Console">
        {navigation.map(([group, items]) => <div className="nav-group" key={group}><span>{group}</span>{items.map(([id, label, Icon]) =>
          <a href={'#' + id} onClick={() => setMenu(false)} aria-current={page === id ? 'page' : undefined} key={id}><Icon size={17} />{label}</a>
        )}</div>)}
      </nav>
      <div className="sidebar-foot"><a href="#api"><BookOpen size={17} />Integration guide</a><button onClick={() => open({ kind: 'about' })}><CircleHelp size={17} />About this console</button></div>
    </aside>
    {menu && <button className="nav-backdrop" aria-label="Close navigation" onClick={() => setMenu(false)} />}
    <main>
      <div className="breadcrumbs"><span>Console</span><ChevronRight size={13} /><strong>{pages[page]}</strong></div>
      <div className="page-heading"><div><h1>{pages[page]}</h1><p>{stateDescriptions[page]}</p></div>
        {loaded && <div className="page-actions">
          {page === 'dashboard' && <Button onClick={() => go('activity')} icon={History}>View activity</Button>}
          {page === 'licenses' && <Button onClick={() => issue(true)} icon={Upload}>Import</Button>}
          {['dashboard', 'licenses'].includes(page) && <Button variant="primary" icon={Plus} onClick={() => issue()}>Generate license</Button>}
          {page === 'applications' && <Button variant="primary" icon={Plus} onClick={() => open({ kind: 'app' })}>New application</Button>}
        </div>}
      </div>
      {loadError && <Card className="panel failed"><p role="alert">{loadError}</p><Button icon={RotateCcw} onClick={() => setReload(reload + 1)}>Retry</Button></Card>}
      {!loaded && !loadError && <Card className="panel loading" role="status">Loading workspace…</Card>}
      {loaded && page === 'dashboard' && <Dashboard data={data} go={go} open={openLicense} filter={filterLicenses} />}
      {loaded && page === 'licenses' && <Card className="panel">
        <div className="filters">
          <label className="search-field"><Search size={16} /><input ref={searchRef} aria-label="Search licenses" placeholder="Search license keys…" value={query} onChange={event => setQuery(event.target.value)} /></label>
          <select aria-label="Application filter" className="control compact" value={appFilter} onChange={event => setAppFilter(event.target.value)}><option value="">All applications</option>{data.applications.map(app => <option key={app.id} value={app.id}>{app.name}</option>)}</select>
          <select aria-label="Status filter" className="control compact" value={status} onChange={event => setStatus(event.target.value)}>{['All statuses', ...statuses].map(option => <option key={option}>{option}</option>)}</select>
          <Button icon={ArrowDownToLine} disabled={!visible.length} onClick={() => exportCsv(visible, data)}>Export CSV</Button>
        </div>
        <LicenseTable records={shownLicenses} data={data} open={openLicense} />
        <div className="pagination"><span>{visible.length ? activeIndex * 10 + 1 : 0}–{Math.min((activeIndex + 1) * 10, visible.length)} of {visible.length}</span><div><IconButton label="Previous page" icon={ChevronLeft} disabled={activeIndex === 0} onClick={() => setPageIndex(activeIndex - 1)} /><IconButton label="Next page" icon={ChevronRight} disabled={(activeIndex + 1) * 10 >= visible.length} onClick={() => setPageIndex(activeIndex + 1)} /></div></div>
      </Card>}
      {loaded && page === 'applications' && <Applications data={data} edit={app => open({ kind: 'app', app })} filter={id => filterLicenses('All statuses', id)} />}
      {loaded && page === 'devices' && <Devices data={data} open={openLicense} />}
      {loaded && page === 'activity' && <Card className="panel">
        <div className="panel-heading"><div><h2>Workspace events</h2><p>Most recent {events.length} matching events</p></div>
          <select aria-label="Event type" className="control compact" value={eventFilter} onChange={event => { setEventFilter(event.target.value); setLogLimit(25) }}><option>All events</option><option>Activations</option><option>Management changes</option></select></div>
        <ActivityList events={events.slice(0, logLimit)} data={data} />
        {events.length > logLimit && <div className="pagination"><Button onClick={() => setLogLimit(logLimit + 25)}>Load more</Button></div>}
      </Card>}
      {loaded && page === 'api' && <Integration applications={workspace === 'live' ? data.applications : []} copy={copy} />}
      <footer><span>Frontend design and development by <a href="https://github.com/QuantumNous/new-api" target="_blank" rel="noreferrer">New API contributors.</a></span><button onClick={() => open({ kind: 'about' })}>About &amp; source</button></footer>
    </main>
    {modal?.kind === 'app' && <Dialog title={modal.app ? 'Edit application' : 'New application'} description={modal.fromIssue ? 'Create an application before issuing a license.' : 'Set the application name and description.'} close={close}>
      {error && <p className="error" role="alert">{error}</p>}
      <ApplicationForm app={modal.app} busy={busy} save={values => mutate(modal.app ? 'edit-app' : 'create-app', { ...values, id: modal.app?.id })} />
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
      <LicenseDetail key={modalLicense.id} license={modalLicense} data={data} copy={copy} busy={busy} allowTest={workspace === 'sample'} submit={(action, values) => mutate(action, { id: modalLicense.id, ...values })} />
    </Dialog>}
    {modal?.kind === 'about' && <Dialog title="About License Console" close={close}>
      <div className="about"><p>A licensing dashboard adapted from New API. Frontend design and development by New API contributors.</p>
        <p>New API © QuantumNous and contributors. This modified version is available under the GNU Affero General Public License v3.0 and is provided without warranty. You may redistribute it under the license terms.</p>
        <div className="legal-links"><a href="https://github.com/QuantumNous/new-api" target="_blank" rel="noreferrer">Original New API project</a><a href="/LICENSE">View license</a><a href="/source.tar.gz" download>Download corresponding source</a></div>
      </div>
    </Dialog>}
    {toast && <div className="toast" role="status"><CircleCheck size={18} />{toast}</div>}
  </div>
}

createRoot(document.getElementById('root')).render(<App />)
