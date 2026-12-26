import { apiPath, portalPath, programPath } from '../../lib/routes'
import { useState, useEffect } from 'react'
import { Card } from '../../upstream/card'
import { ThemeToggle, SectionTabs } from '../../components/Navigation'
import { Brand } from '../../components/Brand'
import { statusOf } from '../../model'
import { Plus, RotateCcw, Upload } from '../../icons'
import { extraSdkExamples, sdkExtensions } from './sdk-examples'

const date = value => value ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—'
const money = value => new Intl.NumberFormat().format(value)
const field = (name, label, type = 'text', props = {}) => ({ name, label, type, ...props })
const options = values => values.map(value => [value, value])
const applicationField = field('appId', 'Application', 'application', { required: true })
const nameField = field('username', 'Username', 'text', { required: true })
const emailField = field('email', 'Email', 'email', { required: true })
const passwordField = field('password', 'Initial or new password', 'password', { minLength: 12, maxLength: 128 })
const appChoices = data => data.applications.map(app => [app.id, app.name])
const permissionChoices = [
  ['issue', 'Issue and import licenses'], ['adjust', 'Adjust license time'], ['reset', 'Reset devices'],
  ['ban', 'Pause and ban licenses'], ['edit', 'Edit license details'], ['delete', 'Delete licenses'],
  ['export', 'View and export full keys'], ['sessions', 'End sessions'], ['customers', 'Manage customers'],
  ['apps', 'Edit app settings'], ['releases', 'Manage releases'], ['content', 'Manage texts and add-ons'],
  ['rules', 'Manage rules'], ['support', 'Reply to support'],
]
const messageFields = [
  ['welcome', 'Successful sign-in'], ['missing', 'Key not found'], ['banned', 'Banned key'], ['paused', 'Paused key'],
  ['expired', 'Expired key'], ['activate', 'Unrecognized device'], ['deviceLimit', 'Device limit reached'],
  ['blocked', 'Blocked by an access rule'], ['version', 'Update required'], ['sessionEnded', 'Program session ended'],
].map(([name, label]) => field(name, label, 'text', { maxLength: 240 }))

function Action({ children, primary, ...props }) {
  return <button type="button" className={'btn ' + (primary ? 'btn-primary' : 'btn-outline')} {...props}>{children}</button>
}

async function sendFile(path, file) {
  const query = new URLSearchParams({ name: file.name, size: String(file.size) })
  const response = await fetch(path + '?' + query, { method: 'PUT', body: file })
  if (!response.ok) throw new Error((await response.json()).error || 'The upload failed.')
}

function FilePicker({ label, accept, busy, onSelect }) {
  return <label className="btn btn-outline"><Upload size={15} />{busy ? 'Uploading…' : label}
    <input className="sr-only" type="file" accept={accept} disabled={busy} onChange={event => {
      const file = event.currentTarget.files[0]
      event.currentTarget.value = ''
      if (file) onSelect(file)
    }} />
  </label>
}

function ThreadMessages({ thread, path }) {
  return <div className="event-list platform-messages">{thread.messages.map((message, index) => <div key={message.attachment?.id || index}>
    <strong>{message.actor}</strong><time>{date(message.time)}</time>
    {message.attachment ? <p><a href={path + '/' + message.attachment.id}>{message.attachment.name}</a></p> : <p>{message.text}</p>}
  </div>)}</div>
}

function Field({ spec, row, apps }) {
  const { name, label, type, choices, initial, ...attributes } = spec
  const value = row?.[name] ?? initial ?? ''
  const props = { ...attributes, name, className: 'control' }
  return <label className={'field' + (type === 'checkbox' ? ' check-field' : '')}>
    {type !== 'checkbox' && <span>{label}</span>}
    {['application', 'select', 'applications', 'multi'].includes(type)
      ? <select {...props} multiple={type === 'applications' || type === 'multi'} defaultValue={type === 'applications' || type === 'multi' ? (Array.isArray(value) ? value : []) : value}>
        {type === 'application' && <option value="">Choose an application</option>}
        {(type === 'select' || type === 'multi' ? choices : apps).map(([key, display]) => <option key={key} value={key}>{display}</option>)}
      </select>
      : type === 'textarea' ? <textarea {...props} rows={3} defaultValue={value} />
      : type === 'checkbox'
        ? <><input type="checkbox" name={name} defaultChecked={!!value} /><span>{label}</span></>
        : <input {...props} type={type} defaultValue={type === 'password' ? '' : value} />}
  </label>
}

function formValues(form, fields) {
  const data = new FormData(form)
  return Object.fromEntries(fields.map(({ name, type }) => [
    name, type === 'checkbox' ? data.has(name) : ['applications', 'multi'].includes(type) ? data.getAll(name) : data.get(name),
  ]))
}

function RecordForm({ title, fields, row, apps = [], saving, close, submit, label = 'Save' }) {
  return <form className="platform-form" onSubmit={event => { event.preventDefault(); submit(formValues(event.currentTarget, fields)) }}>
    <h3>{title}</h3>
    <div className="platform-fields">{fields.map(spec => <Field spec={spec} key={spec.name} row={row} apps={apps} />)}</div>
    <div className="actions">
      {close && <Action onClick={close}>Cancel</Action>}
      <Action primary type="submit" disabled={saving}>{saving ? 'Saving…' : label}</Action>
    </div>
  </form>
}

function StoreForm({ apps, busy, close, submit }) {
  const [provider, setProvider] = useState('Custom')
  const choices = options(['Custom', 'Stripe', 'SellAuth', 'Shoppex', 'Sell.app'])
  const authentication = provider === 'Custom' ? [field('publicKey', 'Ed25519 public key (hexadecimal)', 'text', { required: true, minLength: 64, maxLength: 64 })] : [
    field('signingSecret', 'Provider signing secret', 'password', { required: true }),
    field('providerAccount', provider === 'Sell.app' ? 'Store slug' : provider === 'Stripe' ? 'Connected account (optional)' : 'Shop ID', 'text', { required: provider !== 'Stripe' }),
    ...(provider === 'SellAuth' ? [field('refundSecret', 'Refund notification signing secret', 'password')] : []),
    ...(['Shoppex', 'Sell.app'].includes(provider) ? [field('providerApiKey', 'Provider API credential', 'password', { required: provider === 'Sell.app' })] : []),
  ]
  return <RecordForm title="Store connection" apps={apps} close={close} saving={busy} row={{ provider }} fields={[
    applicationField, field('provider', 'Provider', 'select', { choices, onChange: event => setProvider(event.target.value) }),
    field('name', 'Store name', 'text', { required: true }), field('product', 'Provider product ID', 'text', { required: true }), field('variant', 'Variant ID (optional)'),
    ...authentication, field('currency', 'Currency code', 'text', { required: true, initial: 'USD', maxLength: 3 }),
    field('amountMinor', 'Unit price in minor units', 'number', { required: true, min: 1 }),
    field('days', 'Days (0 for lifetime)', 'number', { initial: 30, min: 0 }), field('limit', 'Device limit', 'number', { initial: 1, min: 1 }),
  ]} submit={submit} />
}

function BotForm({ apps, busy, close, submit }) {
  const [provider, setProvider] = useState('Telegram')
  return <RecordForm title="Bot connection" apps={apps} saving={busy} close={close} row={{ provider }} fields={[
    applicationField, field('provider', 'Provider', 'select', { choices: options(['Telegram', 'Discord']), onChange: event => setProvider(event.target.value) }),
    field('name', 'Display name'), field('channel', provider === 'Telegram' ? 'Allowed chat ID' : 'Discord server ID', 'text', { required: true }),
    field('users', 'Allowed user IDs, separated by commas'), field('token', 'Bot token', 'password', { required: provider === 'Telegram' }),
    ...(provider === 'Discord' ? [field('client', 'Discord application ID', 'text', { required: true }), field('publicKey', 'Discord public key', 'text', { required: true }), field('roles', 'Allowed role IDs, separated by commas')] : []),
    field('grants', 'Command permissions', 'multi', { choices: permissionChoices.filter(([key]) => ['issue', 'adjust', 'ban', 'delete'].includes(key)) }),
  ]} submit={submit} />
}

function Table({ columns, rows, empty = 'No records yet.' }) {
  const [query, setQuery] = useState('')
  const [offset, setOffset] = useState(0)
  const search = query.trim().toLowerCase()
  const matching = search ? rows.filter(row => Object.values(row).some(value => ['string', 'number'].includes(typeof value) && String(value).toLowerCase().includes(search))) : rows
  const start = Math.min(offset, Math.max(0, Math.floor((matching.length - 1) / 12) * 12))
  return <>
    {rows.length > 0 && <div className="filters"><input className="control" aria-label="Search records" placeholder="Search records" value={query} onChange={event => { setQuery(event.target.value); setOffset(0) }} /></div>}
    {matching.length > 0 && <div className="table-wrap"><table>
      <thead><tr>{columns.map(([name]) => <th key={name}>{name}</th>)}</tr></thead>
      <tbody>{matching.slice(start, start + 12).map((row, index) => <tr key={row.id || index}>
        {columns.map(([name, value]) => <td data-label={name} key={name}>{typeof value === 'function' ? value(row) : row[value] ?? '—'}</td>)}
      </tr>)}</tbody>
    </table></div>}
    {matching.length === 0 && <p className="empty">{search ? 'No matching records.' : empty}</p>}
    {matching.length > 12 && <div className="pagination">
      <span>{start + 1}–{Math.min(start + 12, matching.length)} of {matching.length}</span>
      <div><Action disabled={start === 0} onClick={() => setOffset(start - 12)}>Previous</Action>
        <Action disabled={start + 12 >= matching.length} onClick={() => setOffset(start + 12)}>Next</Action></div>
    </div>}
  </>
}

function stateLabel(data, session) {
  const license = data.licenses.find(item => item.id === session.licenseId)
  if (session.endedAt || !license || statusOf(license) !== 'Active' || !license.devices.some(item => item.id === session.deviceId)) return 'Ended'
  if (data.applications.some(app => app.id === session.appId && app.disabled)) return 'Blocked'
  return Date.now() - session.last > 120_000 ? 'Disconnected' : 'Live'
}
const badgeTone = {
  Active: 'active', Live: 'active', Enabled: 'active', Approved: 'active', Published: 'active',
  Connected: 'active', Online: 'active', Delivered: 'active', Paid: 'active',
  Pending: 'unused', Waiting: 'unused', 'Awaiting setup': 'unused', Unused: 'unused',
  Paused: 'paused', Disabled: 'paused', Disconnected: 'paused',
  Expired: 'expired', Rejected: 'banned', Blocked: 'banned', Revoked: 'banned', Banned: 'banned', Failed: 'banned',
}
const badge = value => <span className={'status ' + (badgeTone[value] || '')}>{value}</span>
const enabled = row => badge(row.enabled ? 'Enabled' : 'Disabled')

export function AnalyticsBreakdown({ data, since, now }) {
  const platform = data.platform || {}
  const inPeriod = timestamp => timestamp >= since && timestamp <= now
  const sessions = (platform.sessions || []).filter(row => inPeriod(row.createdAt))
  const refusals = (platform.refusals || []).filter(row => inPeriod(row.time))
  const customerCount = (platform.customers || []).filter(row => inPeriod(row.createdAt)).length
  const split = labels => Object.entries(labels.reduce((counts, label) => {
    counts[label] = (counts[label] || 0) + 1
    return counts
  }, Object.create(null))).sort((a, b) => b[1] - a[1]).map(([label, count]) => ({ id: label, label, count }))
  const locations = new Map()
  for (const session of sessions) {
    const key = locations.get(session.licenseId) || { countries: new Set(), addresses: new Set() }
    if (session.country && !['XX', 'T1'].includes(session.country)) key.countries.add(session.country)
    if (session.ip) key.addresses.add(session.ip)
    locations.set(session.licenseId, key)
  }
  const applications = new Map(data.applications.map(app => [app.id, app.name]))
  const sharing = data.licenses.flatMap(key => {
    const location = locations.get(key.id)
    if (!location || (location.countries.size < 3 && location.addresses.size < 5)) return []
    return [{ id: key.id, app: applications.get(key.appId), supportId: key.id.slice(0, 8),
      countries: location.countries.size, addresses: location.addresses.size }]
  })
  const tables = [
    ['Sign-ins by country', 'Country is taken from hosting request metadata when available.', split(sessions.map(row => row.country || 'Unknown')), [['Country', 'label'], ['Sign-ins', 'count']]],
    ['Refusals by reason', refusals.length + ' refusals in this period', split(refusals.map(row => row.reason)), [['Reason', 'label'], ['Refusals', 'count']]],
    ['Sharing review', 'Keys seen in three countries or five network addresses during this period.', sharing, [['Support ID', 'supportId'], ['Application', 'app'], ['Countries', 'countries'], ['Addresses', 'addresses']]],
  ]
  return <>
    <Card className="panel analytics-totals">
      {[['Distinct devices', new Set(sessions.map(item => item.deviceId)).size], ['New accounts', customerCount]].map(([label, value]) =>
        <div className="metric-button" key={label}><p>{label}</p><strong>{money(value)}</strong></div>)}
    </Card>
    {tables.map(([title, detail, rows, columns]) => <Card className="panel" key={title}>
      <div className="panel-heading"><div><h2>{title}</h2><p>{detail}</p></div></div>
      <Table rows={rows} columns={columns} />
    </Card>)}
  </>
}

export function PlatformPage({ page, data, mutate, busy, role, grants, workspace, reload }) {
  const [editing, setEditing] = useState(undefined)
  const [panel, setPanel] = useState('')
  const [appId, setAppId] = useState('')
  const [thread, setThread] = useState('')
  const [filter, setFilter] = useState('All')
  const [confirm, setConfirm] = useState('')
  const owner = role === 'owner'
  const writer = role !== 'viewer'
  const p = data.platform || {}
  const apps = appChoices(data)
  const appName = row => apps.find(([id]) => id === row.appId)?.[1] || '—'
  const activeApp = data.applications.find(app => app.id === appId) || data.applications[0]
  const menu = (name, action, disabled = false) => <Action disabled={disabled || busy} onClick={action}>{name}</Action>
  const [oneTime, setOneTime] = useState('')
  const [localError, setLocalError] = useState('')
  const [uploading, setUploading] = useState(false)
  const [reconciling, setReconciling] = useState(false)
  const [storeNotice, setStoreNotice] = useState('')

  async function save(action, values) {
    setLocalError('')
    setOneTime('')
    try {
      const result = await mutate(action, values, { inline: true })
      if (result?.secret) setOneTime(result.secret)
      else if (Array.isArray(result?.keys)) setOneTime(result.keys.join('\n'))
      setEditing(undefined)
      setConfirm('')
    } catch (error) { setLocalError(error.message) }
  }
  async function uploadFile(path, file) {
    setLocalError('')
    setUploading(true)
    try {
      await sendFile(path, file)
      await reload()
    } catch (error) { setLocalError(error.message) }
    finally { setUploading(false) }
  }
  async function reconcileOrder(id) {
    setLocalError('')
    setStoreNotice('')
    setReconciling(true)
    try {
      const response = await fetch(apiPath('/orders/') + id + '/reconcile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error)
      setStoreNotice(result.refunded ? 'Refund recorded. The order’s keys are revoked.' : 'The provider has no full refund for this order.')
      await reload()
    } catch (error) { setLocalError(error.message) }
    finally { setReconciling(false) }
  }
  function header(title, detail, controls) {
    return <div className="panel-heading"><div><h2>{title}</h2>{detail && <p>{detail}</p>}</div><div className="actions">{controls}</div></div>
  }

  function editor(title, action, fields, row) {
    return <RecordForm title={title} fields={fields} row={row} apps={apps} saving={busy}
      close={() => setEditing(undefined)} submit={values => save(action, { ...values, id: row?.id })} />
  }

  function section(title, detail, records, columns, options = {}) {
    return <Card className="panel">
      {header(title, detail, (options.fields || options.form) && writer && (!options.owner || owner)
        ? <Action primary onClick={() => setEditing(null)}><Plus size={16} />{options.label || 'Add record'}</Action> : null)}
      {editing !== undefined && (options.form ? options.form() : options.fields && editor(options.label || title, options.action, options.fields, editing))}
      <Table columns={columns} rows={records || []} empty={options.empty} />
    </Card>
  }

  let body
  if (page === 'customers') {
    body = section('Customer accounts', 'Create accounts and manage customer access by application.', p.customers,
      [['Username', 'username'], ['Email', 'email'], ['Application', appName], ['Access', enabled],
        ['Manage', row => writer && menu('Edit', () => setEditing(row))]],
      { label: 'Customer account', action: 'customer-save', fields: [applicationField, nameField, emailField, passwordField, field('enabled', 'Account enabled', 'checkbox', { initial: true }), field('note', 'Note')] })
  } else if (page === 'sessions') {
    const rows = (p.sessions || []).map(row => ({ ...row, state: stateLabel(data, row) }))
    const appRows = appId ? rows.filter(row => row.appId === appId) : rows
    const sessionStates = ['Live', 'Disconnected', 'Blocked', 'Ended']
    const canEnd = writer && (!grants || grants.includes('sessions'))
    body = <Card className="panel">{header('Program sessions', 'Live sessions expire after two minutes without a check-in.', <>
      <Action disabled={busy} onClick={reload}><RotateCcw size={16} />Refresh</Action>
      <select className="control" value={appId} aria-label="Session application" onChange={event => { setAppId(event.target.value); setConfirm('') }}>
        <option value="">All applications</option>{apps.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
      <select className="control" value={filter} aria-label="Session status" onChange={event => setFilter(event.target.value)}>{['All', ...sessionStates].map(item => <option key={item}>{item}</option>)}</select>
      {canEnd && appId && menu('End all sessions', () => setConfirm(appId), !appRows.some(row => !row.endedAt))}
    </>)}
      <div className="metrics platform-metrics">{sessionStates.map(state =>
        <div className="metric-button" key={state}><p>{state}</p><strong>{money(appRows.filter(row => row.state === state).length)}</strong></div>)}</div>
      {confirm === appId && appId && <div className="confirm"><p>End all sessions for {activeApp?.name}?</p>
        {menu('Confirm end all', () => save('session-end-all', { appId }))}{menu('Cancel', () => setConfirm(''))}
      </div>}
      <Table rows={appRows.filter(row => filter === 'All' || row.state === filter)} columns={[
        ['Device', 'deviceId'], ['Application', appName], ['State', row => badge(row.state)],
        ['Country', 'country'], ['Started', row => date(row.createdAt)], ['Last check-in', row => date(row.last)],
        ['Manage', row => canEnd && row.state === 'Live' && menu('End session', () => save('session-end', { id: row.id }))],
      ]} empty="Sessions appear when your software signs in through the program API." />
    </Card>
  } else if (page === 'resets') {
    body = section('Device reset queue', 'Approve device moves or review self-service resets.', p.resets,
      [['Application', appName], ['Device', 'deviceId'], ['State', row => badge(row.status)], ['Requested', row => date(row.createdAt)],
        ['Review', row => writer && row.status === 'Waiting' && <div className="actions">
          {menu('Approve', () => save('reset-review', { id: row.id, status: 'Approved' }))}
          {menu('Reject', () => save('reset-review', { id: row.id, status: 'Rejected' }))}
        </div>]])
  } else if (page === 'rules') {
    body = section('Access rules', 'Matching allow rules take precedence over block rules.', p.rules,
      [['Application', appName], ['Match', 'kind'], ['Value', 'value'], ['Decision', 'action'], ['Reason', 'reason'], ['Manage', row => writer && menu('Remove', () => save('rule-remove', { id: row.id }))]],
      { label: 'New rule', action: 'rule-save', fields: [applicationField, field('kind', 'Match type', 'select', { choices: options(['Device', 'IP', 'IPv4 range', 'Network ASN', 'Country']) }), field('value', 'Match value', 'text', { required: true }), field('decision', 'Decision', 'select', { choices: options(['Block', 'Allow']) }), field('reason', 'Reason'), field('terminate', 'End matching active sessions', 'checkbox')] })
  } else if (page === 'team' && owner) {
    body = section('Team access', 'Members sign in with the authorized ChatGPT email address. Managers can change records for assigned applications.', p.members,
      [['Email', 'email'], ['Role', 'role'], ['Applications', row => row.apps.map(id => appName({ appId: id })).join(', ')], ['Daily limit', row => row.daily || 'Unlimited'], ['Access', enabled], ['Manage', row => <div className="actions">{menu('Edit', () => setEditing(row))}{row.enabled && menu('Revoke', () => save('member-remove', { id: row.id }))}</div>]],
      { label: 'Grant access', action: 'member-save', fields: [emailField, field('role', 'Role', 'select', { choices: options(['viewer', 'manager']) }), field('apps', 'Applications', 'applications', { required: true }), field('grants', 'Manager permissions', 'multi', { choices: permissionChoices, initial: permissionChoices.map(([key]) => key) }), field('daily', 'Daily key quota (0 for unlimited)', 'number', { initial: 0, min: 0 })] })
  } else if (page === 'resellers' && owner) {
    body = <div className="page-content">
      <SectionTabs label="Reseller settings" tabs={[[ 'Accounts', 'Accounts' ], [ 'Prices', 'Prices' ], [ 'Ledger', 'Credit history' ]]}
        active={panel || 'Accounts'} onSelect={name => { setPanel(name); setEditing(undefined) }} />
      {(panel || 'Accounts') === 'Accounts' && <>
        {section('Reseller accounts', 'The reseller portal shows only the signed-in reseller’s balance, purchases, and keys.', p.resellers,
          [['Name', 'username'], ['Email', 'email'], ['Credits', row => money(row.credits)], ['Access', enabled],
            ['Manage', row => <div className="actions">{menu('Edit', () => setEditing(row))}{menu('Adjust credits', () => setConfirm(row.id))}</div>]],
          { label: 'Reseller account', action: 'reseller-save', fields: [nameField, emailField, passwordField, field('enabled', 'Account enabled', 'checkbox', { initial: true }), field('note', 'Note')] })}
        {confirm && <Card className="panel"><RecordForm title="Adjust reseller credits" fields={[field('amount', 'Credits to add or subtract', 'number', { required: true })]}
          saving={busy} close={() => setConfirm('')} submit={values => save('reseller-credit', { ...values, id: confirm })} /></Card>}
      </>}
      {panel === 'Prices' && section('Reseller prices', 'Prices are charged per issued key.', p.prices,
        [['Plan', 'label'], ['Application', appName], ['Days', row => row.days || 'Lifetime'], ['Devices', 'limit'], ['Credits', 'credits']],
        { label: 'New price', action: 'price-save', fields: [applicationField, field('label', 'Plan name', 'text', { required: true }), field('days', 'Days (0 for lifetime)', 'number', { initial: 30, min: 0 }), field('limit', 'Device limit', 'number', { initial: 1, min: 1 }), field('credits', 'Credits per key', 'number', { initial: 1, min: 1 })] })}
      {panel === 'Ledger' && section('Credit history', 'Purchases and adjustments are recorded with their resulting balances.', p.ledger,
        [['Action', 'type'], ['Application', appName], ['Actor', 'actor'], ['Credits', 'amount'], ['Balance', 'balance'], ['When', row => date(row.time)]])}
    </div>
  } else if (page === 'settings') {
    body = <Card className="panel">{header('Application settings', 'Set version requirements and customer portal behavior.', <select className="control" aria-label="Application" value={activeApp?.id || ''} onChange={event => { setAppId(event.target.value); setConfirm(''); setOneTime('') }}><option value="" disabled>Choose application</option>{apps.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>)}
      {activeApp ? <>
        {workspace === 'live' && <div className="filters"><a className="btn btn-outline" href={portalPath('customer', activeApp.id)}>Open customer portal</a></div>}
        {writer && <RecordForm key={activeApp.id} title="General" row={activeApp} fields={[
          field('version', 'Current version'), field('minimum', 'Minimum version'), field('seller', 'Seller name'), field('keyPattern', 'App key pattern (24+ # placeholders)'),
          field('cooldownHours', 'Device move cooldown (hours)', 'number', { min: 0, initial: 24 }), field('disabled', 'Disable application sign-ins', 'checkbox'),
          field('deviceMoves', 'Allow self-service device moves', 'checkbox'), field('message', 'Application disabled message'), field('portalWelcome', 'Customer portal welcome'),
          field('registration', 'Allow customer registration', 'checkbox'), field('requireKey', 'Require a license at registration', 'checkbox'),
          field('trialDays', 'Trial days (0 for none)', 'number', { min: 0, initial: 0 }), field('trialDevices', 'Trial device limit', 'number', { min: 1, initial: 1 }), field('trialPerAddress', 'Trials per address', 'number', { min: 1, initial: 1 }),
        ]} saving={busy} submit={values => save('app-settings', { ...values, id: activeApp.id })} />}
        {writer && <details className="platform-form"><summary>Program messages</summary>
          <p className="muted">Use <code>{'{app}'}</code>, <code>{'{device}'}</code> and <code>{'{version}'}</code> in a message. Empty fields use the default message.</p>
          <RecordForm key={activeApp.id} title="Sign-in and session messages" row={activeApp.messages} fields={messageFields} saving={busy} submit={values => save('app-messages', { ...values, id: activeApp.id })} />
        </details>}
        {owner && <div className="platform-form"><h3>Application access</h3><p className="muted">{activeApp.hasSecret ? 'A program API secret is configured.' : 'This application has no program API secret.'} App ID <code>{activeApp.id}</code></p>
          <div className="actions">{menu(activeApp.hasSecret ? 'Rotate secret and end sessions' : 'Generate secret', () => setConfirm('secret'))}{menu('Revoke all keys', () => setConfirm('revoke'))}{menu('Delete empty application', () => setConfirm('delete'))}</div>
          {confirm === 'secret' && menu('Confirm new secret', () => save('app-secret', { id: activeApp.id }))}
          {confirm === 'revoke' && <RecordForm title="Confirm app-wide revocation" fields={[field('confirm', 'Type the application name', 'text', { required: true })]} saving={busy} submit={values => save('app-revoke', { ...values, id: activeApp.id })} />}
          {confirm === 'delete' && <RecordForm title="Permanently delete this empty application" label="Delete application" fields={[field('confirm', 'Type the application name', 'text', { required: true })]} saving={busy} close={() => setConfirm('')} submit={values => save('app-delete', { ...values, id: activeApp.id })} />}
        </div>}
      </> : <p className="empty">Create an application first.</p>}
    </Card>
  } else if (page === 'releases') {
    async function upload(event, release) {
      const file = event.target.files[0]
      if (!file) return
      if (workspace !== 'live') { setLocalError('Upload release files in the Live workspace.'); return }
      setUploading(true)
      setLocalError('')
      try {
        const response = await fetch(apiPath('/releases/') + release.id + '/upload?size=' + file.size, { method: 'PUT', headers: { 'Content-Type': 'application/zip' }, body: file })
        if (!response.ok) throw new Error((await response.json()).error)
        reload()
      } catch (error) { setLocalError(error.message) }
      finally { setUploading(false) }
    }
    body = section('Release history', 'Drafts, staged rollouts, and authenticated ZIP downloads.', p.releases,
      [['Version', 'version'], ['Application', appName], ['Channel', 'channel'], ['Status', row => badge(row.status)],
        ['Rollout', row => row.rollout + '%'], ['Downloads', row => row.downloads || 0], ['ZIP', row => row.fileSize ? money(Math.ceil(row.fileSize / 1024)) + ' KB' : '—'],
        ['Manage', row => writer && <div className="actions">
          {row.status === 'Draft' && workspace === 'live' && <label className="btn btn-outline"><Upload size={15} />{uploading ? 'Uploading…' : 'Upload ZIP'}<input className="sr-only" type="file" accept=".zip,application/zip" disabled={uploading} onChange={event => upload(event, row)} /></label>}
          {menu(row.status === 'Draft' ? 'Publish' : 'Archive', () => save('release-status', { id: row.id, status: row.status === 'Draft' ? 'Published' : 'Archived' }), row.status === 'Archived' || (row.status === 'Draft' && !row.fileSize))}
        </div>]],
      { label: 'Draft release', action: 'release-save', fields: [applicationField, field('version', 'Version', 'text', { required: true }), field('channel', 'Channel', 'select', { choices: options(['Stable', 'Beta', 'Alpha']) }), field('rollout', 'Rollout percentage', 'number', { initial: 100, min: 1, max: 100 }), field('notes', 'Release notes', 'textarea'), field('required', 'Required update', 'checkbox')] })
  } else if (page === 'files') {
    body = <div className="page-content">
      {section('Protected files', 'Active licenses can download enabled files. Traceable delivery wraps the original file in a ZIP with a unique reference.', p.files,
        [['Name', 'name'], ['Application', appName], ['Access', enabled], ['Delivery', row => row.marked ? 'Traceable ZIP' : 'Original file'],
          ['Downloads', 'downloads'], ['Manage', row => writer && <div className="actions">
            {workspace === 'live' && <FilePicker label={row.fileSize ? 'Replace file' : 'Upload file'} busy={uploading} onSelect={file => uploadFile(apiPath('/files/') + row.id + '/upload', file)} />}
            {menu(row.enabled ? 'Disable' : 'Enable', () => save('file-toggle', { id: row.id }), !row.fileSize)}
          </div>]],
        { label: 'Add file', action: 'file-save', fields: [applicationField, field('name', 'Name', 'text', { required: true }), field('marked', 'Traceable delivery', 'checkbox')] })}
      {section('Download traces', 'Look up the reference from a delivered ZIP.', p.fileTraces,
        [['Trace reference', 'id'], ['File', row => (p.files || []).find(file => file.id === row.fileId)?.name || row.fileId], ['Account or license ID', 'ownerRef'], ['Downloaded', row => date(row.createdAt)]])}
    </div>
  } else if (page === 'content') {
    body = <div className="page-content">
      <SectionTabs label="Content type" tabs={[[ 'Texts and slides', 'Texts and slides' ], [ 'Add-ons', 'Add-ons' ]]}
        active={panel || 'Texts and slides'} onSelect={name => { setPanel(name); setEditing(undefined) }} />
      {panel !== 'Add-ons'
        ? section('Remote content', 'Enabled content is available to signed-in program sessions.', p.content,
          [['Name', 'name'], ['Application', appName], ['Type', 'kind'], ['Value', row => (row.title || row.value).slice(0, 80)], ['State', enabled], ['Manage', row => writer && <div className="actions">{menu('Edit', () => { setConfirm(''); setEditing(row) })}{row.kind === 'Text' && menu('Set license override', () => { setEditing(undefined); setConfirm(row.id) })}</div>]],
          { label: 'Save text or slide', action: 'content-save', fields: [applicationField, field('name', 'Name', 'text', { required: true }), field('kind', 'Type', 'select', { choices: options(['Text', 'Slide']) }), field('value', 'Text or slide description', 'textarea'), field('title', 'Slide title'), field('image', 'Slide image URL', 'url'), field('link', 'Slide link URL', 'url'), field('position', 'Slide position', 'number', { initial: 0, min: 0, max: 1000 }), field('enabled', 'Enabled', 'checkbox', { initial: true }), field('onSignIn', 'Include on sign-in', 'checkbox')] })
        : section('Add-on catalog', 'Issue single-use keys redeemable in the customer portal.', p.addons, [['Name', 'name'], ['Application', appName], ['Days', row => row.days || 'Permanent'], ['State', enabled], ['Issue', row => writer && menu('Create add-on key', () => save('addon-key', { id: row.id }))]],
          { label: 'Add-on', action: 'addon-save', fields: [applicationField, field('name', 'Name', 'text', { required: true }), field('days', 'Days (0 for permanent)', 'number', { min: 0, initial: 0 })] })}
      {panel !== 'Add-ons' && confirm && <Card className="panel"><RecordForm title="License text override" fields={[
        field('license', 'License support ID', 'text', { required: true }), field('value', 'Override text (leave empty to clear)', 'textarea'),
      ]} saving={busy} close={() => setConfirm('')} submit={values => save('content-override', { ...values, id: confirm })} /></Card>}
    </div>
  } else if (page === 'stores' && owner) {
    body = <div className="page-content">
      {section('Store connections', 'Map signed provider events to an application and an exact unit price.', p.stores,
        [['Store', 'name'], ['Provider', row => row.provider || 'Custom'], ['Application', appName], ['Product', 'product'], ['Charge', row => row.amountMinor + ' ' + row.currency + ' minor units'], ['Enabled', enabled],
          ['Events endpoint', row => <code>{location.origin + apiPath('/stores/') + row.id + '/events'}</code>],
          ['Manage', row => menu(row.enabled ? 'Pause' : 'Enable', () => save('store-toggle', { id: row.id }))]],
        { label: 'Store connection', form: () => <StoreForm apps={apps} busy={busy} close={() => setEditing(undefined)} submit={values => save('store-save', values)} /> })}
      {storeNotice && <p className="portal-notice" role="status">{storeNotice}</p>}
      {section('Order history', 'Duplicate signed events reuse the recorded order. Full refunds revoke its keys.', p.orders,
        [['Order', 'orderId'], ['Application', appName], ['Quantity', 'quantity'], ['Status', 'status'], ['Delivery', 'delivery'], ['Recorded', row => date(row.createdAt)],
          ['Manage', row => row.status === 'Issued' && <div className="actions">
            {menu('View issued keys', () => save('order-reveal', { id: row.id }))}
            {row.delivery === 'Manual' && menu('Mark delivered', () => save('order-delivered', { id: row.id }))}
            {workspace === 'live' && (p.stores || []).some(store => store.id === row.storeId && store.canReconcile) && menu('Check refund', () => reconcileOrder(row.id), reconciling)}
          </div>]])}
      <Card className="panel platform-form"><h3>Provider delivery</h3><p className="muted">SellAuth and Shoppex return keys through dynamic delivery. Stripe and Sell.app issue keys to the order ledger for staff delivery. Each connection needs its own signed webhook configuration.</p></Card>
    </div>
  } else if (page === 'bots' && owner) {
    body = <div className="page-content">
      {section('Telegram and Discord', 'Limit each bot to one application and explicitly allow staff accounts or roles.', p.bots,
        [['Bot', 'name'], ['Application', appName], ['Provider', 'provider'], ['Connection', row => badge(row.enabled ? row.registered || row.lastSeen ? 'Connected' : 'Awaiting setup' : 'Disabled')],
          ['Callback', row => <code>{location.origin + apiPath('/bots/') + row.id + '/updates'}</code>],
          ['Manage', row => <div className="actions">
            {menu('Register', () => save('bot-register', { id: row.id }), !row.enabled || workspace !== 'live')}
            {menu('Check status', () => save('bot-status', { id: row.id }), workspace !== 'live')}
            {menu('Disconnect', () => save(workspace === 'live' ? 'bot-disconnect' : 'bot-disable', { id: row.id }), !row.enabled)}
          </div>]],
        { label: 'Bot connection', form: () => <BotForm apps={apps} busy={busy} close={() => setEditing(undefined)} submit={values => save('bot-save', values)} /> })}
      {section('Bot activity', 'Only authenticated commands from approved staff can change licensing records.', p.botEvents, [['Action', 'action'], ['Staff ID', 'actor'], ['Application', appName], ['Result', row => row.accepted ? 'Accepted' : 'Refused'], ['Time', row => date(row.time)]])}
      <Card className="panel platform-form"><h3>Setup</h3><p className="muted">For Telegram, add the bot to the allowed chat and register the webhook. Issue keys only in a private chat. For Discord, paste the callback in the developer portal, install the application to the configured server, and register the license slash command. Discord responses are private to the staff member.</p></Card>
    </div>
  } else if (page === 'webhooks' && owner) {
    body = <div className="page-content">
      {section('Webhook destinations', 'Use Discord or an approved HTTPS host. Signing secrets are shown at creation.', p.webhooks,
        [['Name', 'name'], ['Application', appName], ['Host', 'host'], ['Topic', 'topic'], ['Access', enabled], ['Manage', row => <div className="actions">
          {menu(row.enabled ? 'Pause' : 'Enable', () => save('webhook-toggle', { id: row.id }))}
          {menu('Queue test', () => save('webhook-test', { id: row.id }), !row.enabled || workspace !== 'live')}
        </div>]],
        { label: 'Webhook destination', action: 'webhook-save', fields: [applicationField, field('name', 'Destination name', 'text', { required: true }), field('url', 'HTTPS endpoint', 'url', { required: true }), field('topic', 'Events', 'select', { choices: options(['All', 'License', 'Security', 'Commerce', 'Content']) })] })}
      {section('Delivery history', 'Due deliveries run when the Live workspace is opened or changed.', p.deliveries,
        [['Event', row => row.event.type], ['Application', appName], ['State', row => badge(row.status)], ['Attempts', 'attempt'], ['HTTP status', 'responseCode'], ['Next attempt', row => date(row.nextAt)]])}
      <div className="actions"><Action disabled={busy} onClick={reload}><RotateCcw size={16} />Refresh delivery status</Action></div>
    </div>
  } else if (page === 'support') {
    const current = (p.threads || []).find(item => item.id === thread)
    const path = apiPath('/support/') + thread
    body = <div className="page-content">
      {section('Support inbox', 'Customers start conversations from their portal.', p.threads,
        [['Conversation', 'subject'], ['Application', appName], ['Messages', row => row.messages.length], ['Manage', row => menu('Open', () => setThread(row.id))]])}
      {current && <Card className="panel">{header(current.subject, appName(current))}
        <ThreadMessages thread={current} path={path} />
        {writer && <RecordForm title="Reply" key={current.messages.length} fields={[field('message', 'Message', 'textarea', { required: true })]} saving={busy} submit={values => save('support-reply', { ...values, id: thread })} />}
        {writer && workspace === 'live' && <FilePicker label="Attach image" accept="image/png,image/jpeg" busy={uploading} onSelect={file => uploadFile(path, file)} />}
      </Card>}
    </div>
  } else if (page === 'developer' && owner) {
    body = <div className="page-content">
      {section('Developer credentials', 'Credentials are application-scoped, read-only, and shown once.', p.credentials,
        [['Name', 'name'], ['Application', appName], ['Access', enabled], ['Manage', row => row.enabled && menu('Revoke', () => save('credential-revoke', { id: row.id }))]],
        { label: 'New credential', action: 'credential-create', fields: [applicationField, field('name', 'Name', 'text', { required: true })] })}
      <Card className="panel platform-form"><h3>Available resources</h3><p className="muted">Send a bearer credential to the application-scoped read endpoints. Rate limit: 120 requests per minute.</p>
        <pre className="code-block">{['applications', 'licenses', 'customers', 'sessions', 'activity'].map(item => 'GET ' + apiPath('/developer/' + item)).join('\n')}</pre></Card>
    </div>
  } else if (page === 'mcp') {
    body = <div className="page-content">
      <Card className="panel platform-form"><h3>Sites connection</h3><p className="muted">Connect this Site’s personal plugin in ChatGPT or Codex. Assistant reads follow the caller’s application access. Requested changes expire after 20 minutes and require approval here.</p><pre className="code-block">{location.origin + '/mcp'}</pre></Card>
      {section('Assistant review queue', 'Review the application and operation before approving.', p.reviews,
        [['Application', appName], ['Requested by', 'actor'], ['Operation', row => row.command.action],
          ['Details', row => row.command.id ? row.command.id.slice(0, 8) + (row.command.days ? ' · ' + row.command.days + ' days' : '') : row.command.count + ' key(s) · ' + row.command.days + ' days'],
          ['Expires', row => date(row.expiresAt)], ['State', row => badge(row.state === 'Pending' && row.expiresAt < Date.now() ? 'Expired' : row.state)],
          ['Decision', row => owner && row.state === 'Pending' && row.expiresAt > Date.now() && <div className="actions">
            {menu('Approve', () => save('review-approve', { id: row.id }))}{menu('Reject', () => save('review-reject', { id: row.id }))}
          </div>]])}
    </div>
  }
  return <div className="page-content">
    {localError && <p className="error" role="alert">{localError}</p>}
    {oneTime && <Card className="panel platform-form"><h3>Copy the issued credential</h3><textarea className="control mono" rows={3} readOnly aria-label="Issued credential" value={oneTime} onFocus={event => event.target.select()} /><div><Action onClick={() => setOneTime('')}>Done</Action></div></Card>}
    {body || <Card className="panel empty">Your role does not have access to this page.</Card>}
  </div>
}

export function SdkExamples({ applications, copy, workspace }) {
  const [language, setLanguage] = useState('Node.js')
  const [app, setApp] = useState('')
  const appId = app || applications[0]?.id || 'APP_ID'
  const endpoint = location.origin + programPath(workspace, '/v1/')
  const generators = {
    'Node.js': () => [
      `const base = ${JSON.stringify(endpoint)};`,
      'async function request(route, token, payload) {',
      '  const response = await fetch(base + route, { method: "POST",',
      '    headers: { "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }) },',
      '    body: JSON.stringify(payload ?? {}) });',
      '  const result = await response.json();',
      '  if (!response.ok) throw new Error(result.error ?? "Request failed");',
      '  return result;',
      '}',
      `const login = await request("sign-in", process.env.APP_SECRET, { appId: ${JSON.stringify(appId)},`,
      '  key: process.env.LICENSE_KEY, deviceId: "STABLE_DEVICE_ID", version: "1.0.0" });',
      'await request("heartbeat", login.token); // Repeat every 30 seconds.',
      'const content = await request("content", login.token);',
      '// On normal exit: await request("end", login.token);',
    ],
    Python: () => [
      'import json, os, urllib.request',
      `base = ${JSON.stringify(endpoint)}`,
      'def request(route, token=None, payload=None):',
      '    headers = {"Content-Type": "application/json"}',
      '    if token: headers["Authorization"] = "Bearer " + token',
      '    req = urllib.request.Request(base + route, json.dumps(payload or {}).encode(), headers)',
      '    with urllib.request.urlopen(req, timeout=10) as response:',
      '        return json.load(response)',
      `login = request("sign-in", os.environ.get("APP_SECRET"), {"appId": ${JSON.stringify(appId)},`,
      '    "key": os.environ["LICENSE_KEY"], "deviceId": "STABLE_DEVICE_ID", "version": "1.0.0"})',
      'request("heartbeat", login["token"])  # Repeat every 30 seconds.',
      'content = request("content", login["token"])',
      '# On normal exit: request("end", login["token"])',
    ],
    'cURL': () => [
      `curl -fsS -X POST '${endpoint}sign-in' \\`,
      '  -H "Authorization: Bearer $APP_SECRET" -H "Content-Type: application/json" \\',
      `  -d '${JSON.stringify({ appId, key: 'LICENSE_KEY', deviceId: 'STABLE_DEVICE_ID', version: '1.0.0' })}'`,
      '# Save the token from the response and check access every 30 seconds.',
      `curl -fsS -X POST '${endpoint}heartbeat' -H "Authorization: Bearer $SESSION_TOKEN"`,
    ],
  }
  const all = { ...generators, ...extraSdkExamples(endpoint, appId) }
  const result = all[language]()
  const source = Array.isArray(result) ? result.join('\n') : result
  function download() {
    const url = URL.createObjectURL(new Blob([source], { type: 'text/plain' }))
    const link = document.createElement('a')
    link.href = url
    link.download = (language === 'Java' ? 'LicenseClient' : 'license-client') + '.' + sdkExtensions[language]
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 0)
  }
  return <Card className="panel platform-form">
    <h3>Program integration examples</h3>
    <p className="muted">Run the examples on a trusted server. Stop licensed access when the API denies a heartbeat.</p>
    {workspace === 'sample' && <p className="muted">Sandbox examples use a separate API path. Set APP_SECRET to the secret generated in Sandbox App settings.</p>}
    <div className="platform-fields">
      <Field spec={field('language', 'Language', 'select', { choices: options(Object.keys(all)), onChange: event => setLanguage(event.target.value) })} row={{ language }} />
      <Field spec={field('app', 'Application', 'select', { choices: (applications.length ? applications : [{ id: 'APP_ID', name: 'Application ID placeholder' }]).map(item => [item.id, item.name]), onChange: event => setApp(event.target.value) })} row={{ app: appId }} />
    </div>
    <pre tabIndex={0} className="code-block">{source}</pre>
    <div className="actions"><Action onClick={() => copy(source)}>Copy example</Action><Action onClick={download}>Download</Action></div>
  </Card>
}

async function portalRequest(kind, operation, payload, signal) {
  const response = await fetch(apiPath('/portal/') + kind + '/' + operation, {
    method: payload ? 'POST' : 'GET', body: payload ? JSON.stringify(payload) : undefined,
    headers: payload ? { 'Content-Type': 'application/json' } : undefined, signal,
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error || 'The portal request failed.')
  return result
}

function PortalSecurity({ view, busy, act, result }) {
  const [tab, setTab] = useState('Account')
  const currentPassword = field('current', 'Current password', 'password', { required: true, autoComplete: 'current-password' })
  const code = field('code', 'Authenticator or recovery code', 'text', { required: true, autoComplete: 'one-time-code', maxLength: 24 })
  const preferences = view.account.preferences || {}
  return <Card className="panel">
    <div className="panel-heading"><div><h2>Account and security</h2><p>{view.account.email}</p></div>
    </div>
    <SectionTabs label="Account settings" tabs={[[ 'Account', 'Profile' ], [ 'Security', 'Security' ], [ 'Browsers', 'Browsers' ]]} active={tab} onSelect={setTab} />
    {tab === 'Account' && <RecordForm title="Profile preferences" row={preferences} fields={[
      field('displayName', 'Display name', 'text', { maxLength: 64 }), field('timeZone', 'Time zone', 'text', { placeholder: 'Europe/London' }),
      field('hour12', 'Use a 12-hour clock', 'checkbox'),
    ]} saving={busy} submit={values => act('preferences', values)} />}
    {tab === 'Security' && <>
      {view.account.twoFactor
        ? <RecordForm title="Disable authenticator" label="Disable authenticator" fields={[currentPassword, code]} saving={busy} submit={values => act('totp-disable', values)} />
        : result?.setupSecret ? <>
          <div className="platform-form"><p>Add this setup key to your authenticator app. It expires in ten minutes.</p>
            <input className="control mono" aria-label="Authenticator setup key" readOnly value={result.setupSecret} onFocus={event => event.target.select()} />
            <div><a className="btn btn-outline" href={result.authUri}>Open authenticator</a></div>
          </div>
          <RecordForm title="Confirm authenticator" label="Confirm" fields={[code]} saving={busy} submit={values => act('totp-confirm', values)} />
        </> : <RecordForm title="Enable authenticator" label="Create setup key" fields={[currentPassword]} saving={busy} submit={values => act('totp-start', values)} />}
      {result?.recoveryCodes && <div className="platform-form"><h3>Save these recovery codes now</h3><textarea readOnly className="control mono" rows={8} aria-label="Recovery codes" value={result.recoveryCodes.join('\n')} /></div>}
      <RecordForm title="Change password" label="Change password" fields={[
        currentPassword, field('password', 'New password', 'password', { minLength: 12, maxLength: 128, required: true, autoComplete: 'new-password' }),
        ...(view.account.twoFactor ? [code] : []),
      ]} saving={busy} submit={values => act('password-change', values)} />
      <details className="platform-form"><summary>Delete your portal account</summary>
        <p className="muted">This ends account access and revokes associated keys. Purchase records are retained for audit.</p>
        <RecordForm title="Confirm account deletion" label="Delete account" fields={[currentPassword, ...(view.account.twoFactor ? [code] : []), field('confirm', 'Type DELETE to confirm', 'text', { required: true })]} saving={busy} submit={values => act('account-delete', values)} />
      </details>
    </>}
    {tab === 'Browsers' && <><Table rows={view.browsers || []} columns={[
      ['Browser', 'label'], ['Country', 'country'], ['Signed in', row => date(row.createdAt)], ['Access', row => row.current ? 'Current browser' : 'Active'],
      ['Manage', row => !row.current && <Action disabled={busy} onClick={() => act('browser-revoke', { id: row.id })}>Sign out</Action>],
    ]} /><div className="filters"><Action disabled={busy} onClick={() => act('browser-revoke', { id: 'others' })}>Sign out other browsers</Action></div></>}
  </Card>
}

export function Portal({ kind, initialApp }) {
  const customer = kind === 'customer'
  const [view, setView] = useState(null)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [stock, setStock] = useState([])
  const [app, setApp] = useState(initialApp)
  const [register, setRegister] = useState(false)
  const [tab, setTab] = useState('keys')
  const tabs = customer
    ? [['keys', 'Licenses'], ['downloads', 'Downloads'], ['addons', 'Add-ons'], ['support', 'Support'], ['account', 'Account']]
    : [['keys', 'License keys'], ['credits', 'Credit history'], ['account', 'Account']]
  const [securityResult, setSecurityResult] = useState(null)
  const title = customer ? 'Customer portal' : 'Reseller portal'
  useEffect(() => {
    const control = new AbortController()
    portalRequest(kind, 'view', undefined, control.signal).then(setView).catch(() => {}).finally(() => {
      if (!control.signal.aborted) setBusy(false)
    })
    return () => control.abort()
  }, [kind])
  async function submit(operation, values) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await portalRequest(kind, operation, values)
      if (operation === 'login') setView(await portalRequest(kind, 'view'))
      else if (operation === 'register') {
        setRegister(false)
        setNotice('Account created. Sign in with your new credentials.')
      }
      else if (operation === 'logout') { setView(null); setStock([]); setSecurityResult(null); setTab('keys') }
      else {
        setView(result.view)
        setSecurityResult(result.result)
        if (result.result?.keys) setStock(result.result.keys)
        setNotice('Saved.')
      }
    } catch (error) { setError(error.message) }
    finally { setBusy(false) }
  }
  const act = (action, values) => submit('action', { action, ...values })
  async function attach(thread, file) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await sendFile(apiPath('/portal/customer/support/') + thread.id, file)
      setView(await portalRequest(kind, 'view'))
      setNotice('Image attached.')
    } catch (failure) { setError(failure.message) }
    finally { setBusy(false) }
  }
  return <div className="portal-shell">
    <header className="topbar"><Brand /><div className="actions"><ThemeToggle />{view && <Action disabled={busy} onClick={() => submit('logout', {})}>Sign out</Action>}</div></header>
    <main className={view ? 'portal-main' : 'portal-main portal-login'}>
      {view && <SectionTabs label={title} tabs={tabs} active={tab} onSelect={setTab} />}
      <div className="page-heading"><div><h1>{title}</h1>{view && <p>{view.app?.portalWelcome || view.account.preferences?.displayName || view.account.username}</p>}</div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}{notice && <p className="portal-notice" role="status">{notice}</p>}
      {view && tab === 'account' && <PortalSecurity view={view} busy={busy} act={act} result={securityResult} />}
      {!view ? <Card className="panel">
        {customer && <SectionTabs label="Customer access" tabs={[[ 'login', 'Sign in' ], [ 'register', 'Create account' ]]}
          active={register ? 'register' : 'login'} onSelect={id => { setError(''); setRegister(id === 'register') }} />}
        <RecordForm key={register ? 'register' : 'login'} title={register ? 'Create a customer account' : 'Sign in'} row={{ appId: app }} fields={[
        ...(customer ? [field('appId', 'Application ID', 'text', { required: true })] : []),
        field('username', register ? 'Username' : 'Username or email', 'text', { required: true, autoComplete: 'username' }),
        ...(register ? [emailField, field('key', 'License key, if required')] : []),
        field('password', 'Password', 'password', { required: true, minLength: register ? 12 : undefined, autoComplete: register ? 'new-password' : 'current-password' }),
        ...(!register ? [field('code', 'Authenticator or recovery code (if enabled)', 'text', { maxLength: 24, autoComplete: 'one-time-code' })] : []),
      ]} label={register ? 'Create account' : 'Sign in'} saving={busy} submit={values => { if (values.appId) setApp(values.appId); submit(register ? 'register' : 'login', values) }} /></Card>
        : tab === 'account' ? null : customer ? <div className="page-content">
          {tab === 'keys' && <>
          <Card className="panel"><RecordForm title="Redeem a key" label="Redeem" fields={[field('key', 'License key', 'text', { required: true })]} saving={busy} submit={values => act('redeem', values)} /></Card>
          <Card className="panel"><div className="panel-heading"><h2>Your licenses</h2></div><Table rows={view.licenses} columns={[
            ['License', 'key'], ['Status', row => badge(row.status)], ['Expiry', row => row.expiresAt ? date(row.expiresAt) : 'Lifetime'],
            ['Devices', row => <div className="actions">{row.devices.map(device => <Action key={device.id} disabled={busy} onClick={() => act('device-reset', { id: row.id, deviceId: device.id })}>Move {device.id}</Action>)}</div>],
          ]} /></Card>
          <Card className="panel"><div className="panel-heading"><h2>Device reset requests</h2></div><Table rows={view.resets} columns={[['Device', 'deviceId'], ['Status', row => badge(row.status)], ['Requested', row => date(row.createdAt)]]} /></Card>
          </>}
          {tab === 'downloads' && <>
          <Card className="panel"><div className="panel-heading"><h2>Available releases</h2></div><Table rows={view.releases.filter(row => row.fileSize)} columns={[['Version', 'version'], ['Channel', 'channel'], ['Download', row => <a className="btn btn-outline" href={apiPath('/portal/customer/download/') + row.id}>Download ZIP</a>]]} /></Card>
          <Card className="panel"><div className="panel-heading"><h2>Protected files</h2></div><Table rows={view.files || []} columns={[
            ['File', 'name'], ['Download', row => <a className="btn btn-outline" href={apiPath('/portal/customer/file/') + row.id}>{row.marked ? 'Download ZIP' : 'Download file'}</a>],
          ]} /></Card>
          </>}
          {tab === 'addons' && <>
          <Card className="panel"><RecordForm title="Redeem an add-on" label="Redeem" fields={[field('key', 'Add-on key', 'text', { required: true })]} saving={busy} submit={values => act('redeem-addon', values)} />
            <Table rows={view.entitlements || []} columns={[['Add-on', 'name'], ['Access', row => badge(row.active ? 'Enabled' : 'Expired')], ['Expiry', row => row.expiresAt ? date(row.expiresAt) : 'Permanent']]} />
          </Card>
          </>}
          {tab === 'support' && <>
          <Card className="panel"><RecordForm title="Contact support" label="Send" fields={[field('subject', 'Subject', 'text', { required: true }), field('message', 'Message', 'textarea', { required: true })]} saving={busy} submit={values => act('support', values)} /></Card>
          {view.threads.map(thread => <Card className="panel" key={thread.id}><div className="panel-heading"><h2>{thread.subject}</h2></div>
            <ThreadMessages thread={thread} path={apiPath('/portal/customer/support/') + thread.id} />
            <RecordForm key={thread.messages.length} title="Reply" label="Send" fields={[field('message', 'Message', 'textarea', { required: true })]} saving={busy} submit={values => act('support', { ...values, id: thread.id })} />
            <FilePicker label="Attach image" accept="image/png,image/jpeg" busy={busy} onSelect={file => attach(thread, file)} />
          </Card>)}
          </>}
        </div> : <div className="page-content">
          {tab === 'keys' && <>
          <Card className="panel"><div className="panel-heading"><h2>{money(view.account.credits)} credits available</h2></div>
            <RecordForm title="Purchase keys" label="Purchase" fields={[field('id', 'Price', 'select', { required: true, choices: [['', 'Choose a price'], ...view.prices.map(price => [price.id, price.label + ' · ' + price.credits + ' credits per key'])] }), field('count', 'Quantity', 'number', { min: 1, max: 50, initial: 1 })]} saving={busy} submit={values => act('buy', values)} />
          </Card>
          {stock.length > 0 && <Card className="panel platform-form"><h3>New keys</h3><textarea className="control mono" readOnly value={stock.join('\n')} aria-label="New keys" /></Card>}
          <Card className="panel"><div className="panel-heading"><h2>Purchased keys</h2></div><Table rows={view.licenses} columns={[['Key', 'key'], ['Application', row => view.apps.find(item => item.id === row.appId)?.name], ['Issued', row => date(row.createdAt)]]} /></Card>
          </>}
          {tab === 'credits' && (
          <Card className="panel"><div className="panel-heading"><h2>Credit ledger</h2></div><Table rows={view.ledger} columns={[['Action', 'type'], ['Credits', 'amount'], ['Balance', 'balance'], ['When', row => date(row.time)]]} /></Card>
          )}
        </div>}
    </main>
  </div>
}
