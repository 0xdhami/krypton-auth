import { ActivationPlot } from '../components/ActivationPlot'
import { useRef, useState } from 'react'
import { ThemeToggle } from '../components/Navigation'
import { Brand } from '../components/Brand'
import { AppWindow, OverviewTiles, Plus, Copy, ArrowDownToLine, KeyRound, Laptop, ShieldCheck } from '../icons'
import './entry.css'
import './landing/font.css'
import './landing/home.css'

const links = [['workflow', 'How it works'], ['api', 'Developer API'], ['questions', 'FAQ']]

function HomeLinks() {
  const items = links.map(([id, title]) => <a key={id} href={'#' + id}>{title}</a>)
  return <>
    <div className="home-links">{items}</div>
    <button className="home-menu-toggle" popoverTarget="home-menu">Menu</button>
    <div id="home-menu" popover="auto" onClick={event => {
      if (event.target.closest('a')) event.currentTarget.hidePopover()
    }}><a href="#demo">Demo</a>{items}<a href="/login">Sign in</a></div>
  </>
}

export function EntryLayout({ children, landing = false }) {
  return <div className="entry">
    <header className="entry-header"><Brand />
      <nav aria-label="Main navigation">
        {landing && <HomeLinks />}
        <ThemeToggle />
        {landing && <a href="/login" className="entry-link">Sign in</a>}
        {landing && <a href="/signup" className="btn btn-primary">Create account</a>}
      </nav>
    </header>
    {children}
    <footer className="entry-footer"><Brand /><a href="/admin">Admin access</a></footer>
  </div>
}

const exampleCounts = [6, 12, 10, 13, 9, 17, 11, 8, 15, 11, 18, 21, 13, 10, 16, 24, 14, 13, 22, 25, 20, 14, 19, 28, 17, 25, 32, 26, 35, 31]

function ActivationHistory() {
  const [days, setDays] = useState(30)
  const counts = exampleCounts.slice(-days)
  const points = counts.map((count, i) => {
    const day = new Date()
    return { count, day: day.setDate(day.getDate() - days + i + 1) }
  })
  return <section className="home-activity">
    <div>
      <h2>Track activations</h2>
      <p>See how many devices activated Atlas Studio each day. Select a point for the daily count.</p>
    </div>
    <div className="preview-body">
      <div className="preview-heading">
        <span>Atlas Studio · Sample data</span>
        <div className="range-select" role="group" aria-label="Preview date range">
          {[7, 30].map(n => <button key={n} aria-pressed={days === n} onClick={() => setDays(n)}>{n}d</button>)}
        </div>
      </div>
      <p aria-live="polite"><strong>{counts.reduce((sum, n) => sum + n, 0)}</strong> in the last {days} days</p>
      <ActivationPlot key={days} points={points} />
    </div>
  </section>
}

const screens = [
  ['Overview', OverviewTiles], ['Licenses', KeyRound], ['Sessions', Laptop],
  ['Applications', AppWindow], ['Delivery', ArrowDownToLine],
]
const sampleLists = {
  Sessions: [['Device', 'Application', 'Last check-in'], ['Studio PC', 'Atlas Studio', 'Just now'], ['MacBook Air', 'Orbit Desktop', '12s ago'], ['Office PC', 'Atlas Studio', '28s ago'], ['ThinkPad', 'Flux CLI', '42s ago']],
  Applications: [['Application', 'Version', 'Active keys'], ['Atlas Studio', '2.4.0', '724'], ['Orbit Desktop', '1.8.1', '412'], ['Flux CLI', '3.0.2', '148']],
  Delivery: [['Release', 'Version', 'Published'], ['Atlas Studio', '2.4.0', 'Today'], ['Flux CLI', '3.0.2', 'Yesterday'], ['Orbit Desktop', '1.8.1', '3 days ago'], ['Atlas Studio', '2.3.0', 'Last week']],
}
const initialKeys = [
  ['ATL–7F2C', 'Atlas Studio', 'Active'], ['ORB–8X4M', 'Orbit Desktop', 'Unused'],
  ['FLX–5K9T', 'Flux CLI', 'Active'], ['ATL–3R2Y', 'Atlas Studio', 'Paused'],
]
const stats = [
  ['Active keys', '1,284', '0,23 9,20 18,21 27,13 36,16 45,11 54,13 63,6 72,8 81,4 90,5 100,1'],
  ['Online now', '86', '0,17 9,12 18,17 27,8 36,13 45,9 54,16 63,10 72,14 81,6 90,11 100,4'],
  ['Applications', '3', '0,22 32,22 32,13 74,13 74,4 100,4'],
]

function ConsoleDemo() {
  const licensesTab = useRef(null)
  const [page, setPage] = useState('Overview')
  const [issued, setIssued] = useState(0)
  const keys = Array.from({length: Math.min(issued, 4)}, (_, i) =>
    ['ATL–' + (1000 + issued - i), 'Atlas Studio', 'Unused']).concat(initialKeys)
  const [columns, ...rows] = sampleLists[page] || [['Key', 'Application', 'Status'], ...keys.slice(0,4)]
  return <section className="console-demo" id="demo" aria-label="Interactive workspace demo" tabIndex={-1}>
    <div className="demo-title"><span><AppWindow size={16} /> Demo workspace</span></div>
    <div className="demo-shell">
      <nav aria-label="Demo navigation">{screens.map(([label, Icon]) =>
        <button key={label} ref={label === 'Licenses' ? licensesTab : null} aria-pressed={page === label} onClick={() => setPage(label)}>
          <Icon size={16} />{label === 'Applications' ? <><span className="demo-long">Applications</span><span className="demo-short">Apps</span></> : label}
        </button>)}</nav>
      <div className="demo-content" key={page}>
        <div className="demo-heading"><h2>{page === 'Licenses' ? 'Latest keys' : page}</h2>
          {!sampleLists[page] && <button className="btn btn-primary" onClick={() => setIssued(n => n + 1)}><Plus size={13} /> New key</button>}
        </div>
        {page === 'Overview' && <div className="demo-stats">{stats.map(([title, number, points]) =>
          <div key={title}>{title}<strong>{number}</strong>
            <svg viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
              <polygon points={`0,30 ${points} 100,30`} fill="currentColor" fillOpacity=".1"/>
              <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
            </svg>
          </div>)}</div>}
        {page === 'Overview' && <button className="demo-recent" onClick={() => {
          licensesTab.current.focus({ preventScroll: true })
          setPage('Licenses')
        }}>Recent licenses <span>View licenses</span></button>}
        <table aria-label={page === 'Overview' ? 'Recent licenses' : page}>
          <thead><tr>{columns.map(name => <th key={name}>{name}</th>)}</tr></thead>
          <tbody>{rows.map(row => <tr key={row.join('-')}>{row.map((text,i) =>
            <td key={i} data-column={columns[i]}>{columns[i] === 'Status' ? <span data-state={text}>{text}</span> : text}</td>)}</tr>)}</tbody>
        </table>
        <p role="status">{!sampleLists[page] && issued ? 'Sample key ' + keys[0][0] + ' created.' : 'Sample data only. Changes reset on reload.'}</p>
      </div>
    </div>
  </section>
}

function LicenseExample() {
  const [duration, setDuration] = useState(30)
  const [connected, setConnected] = useState(['Desktop'])
  const full = connected.length >= 2
  const expiry = new Date(Date.now() + duration * 86400000)
  return <div className="license-example" id="workflow">
    <section className="home-term">
      <div>
        <h2>Set the license period</h2>
        <p>A timed license starts when the first device activates. Try a term for the sample Atlas Studio key.</p>
      </div>
      <div className="term-control">
        <div className="term-choices" role="group" aria-label="Sample license duration">
          {[7, 30, 0].map(days => <button key={days} aria-pressed={duration === days}
            onClick={() => setDuration(days)}>{days ? days + ' days' : 'Lifetime'}</button>)}
        </div>
        <p aria-live="polite">If activated today, the license <strong>{duration
          ? 'expires on ' + expiry.toLocaleDateString('en', { month: 'long', day: 'numeric', year: 'numeric' })
          : 'has no expiry date'}</strong>.</p>
      </div>
    </section>
    <section className="home-devices">
      <div>
        <h2>Limit devices per key</h2>
        <p>This sample key allows two devices. Try adding a laptop, then free a slot for a different computer.</p>
      </div>
      <div className="device-example">
        <div className="device-title"><span>Atlas Studio · {duration ? duration + ' days' : 'Lifetime'}</span>
          <strong role="status">{connected.length} of 2 devices</strong></div>
        {['Desktop','Laptop','Work PC'].map(name => {
          const active = connected.includes(name)
          const action = active ? 'Disconnect' : 'Connect'
          return <div className="device-row" key={name}>
            <Laptop size={18} /><span>{name}</span>
            <button className={'btn ' + (active ? 'btn-outline' : 'btn-primary')} disabled={!active && full}
              aria-label={action + ' ' + name}
              onClick={() => setConnected(active ? connected.filter(item => item !== name) : [...connected, name])}>
              {action}
            </button>
          </div>
        })}
        <p>{full ? 'Both slots are in use. Disconnect a device to add another.' : 'Only the sample license changes.'}</p>
      </div>
    </section>
  </div>
}

function ReleaseHistory() {
  const [app, setApp] = useState('Atlas Studio')
  const releases = sampleLists.Delivery.slice(1).filter(([name]) => name === app)
  return <section className="home-releases">
    <div>
      <h2>Deliver updates</h2>
      <p>Publish releases for licensed customers. Choose a sample app to see its most recent versions.</p>
    </div>
    <div className="release-list">
      <label>Application
        <select className="control" value={app} onChange={event => setApp(event.target.value)}>
          {sampleLists.Applications.slice(1).map(([name]) => <option key={name}>{name}</option>)}
        </select>
      </label>
      <ul aria-live="polite">{releases.map(([,version,date]) =>
        <li key={version}><strong>Version {version}</strong><span>{date}</span></li>)}</ul>
    </div>
  </section>
}

function IntegrationPreview() {
  const [action, setAction] = useState('activate')
  const [copied, setCopied] = useState('')
  const snippet = [
    'curl ' + location.origin + '/api/sandbox/' + action + ' \\',
    '  -H "Authorization: Bearer $APP_SECRET" \\',
    "  -H 'Content-Type: application/json' \\",
    "  -d '{",
    '    "appId": "YOUR_APP_ID",',
    '    "key": "YOUR_LICENSE_KEY",',
    '    "deviceId": "YOUR_DEVICE_ID",',
    '    "version": "1.0.0"',
    "  }'",
  ].join('\n')
  return <section className="home-workflow" id="api">
    <div><h2>Connect your app</h2>
      <p>Start in Sandbox. Create an application, generate a test key and set <code>APP_SECRET</code> on your server.</p>
      <p>{action === 'activate' ? 'Activate the device when your customer enters a key. For timed licenses, this starts the clock.' :
        'Check the same key and device while the app is running. If access is denied, stop the licensed features.'}</p>
      <a className="entry-link" href="/signup">Set up a workspace</a>
    </div>
    <div className="request-example">
      <div>{['activate','check'].map(name => <button key={name} aria-pressed={name === action}
        onClick={() => { setAction(name); setCopied('') }}>{name === 'activate' ? 'Activate' : 'Check access'}</button>)}
        <button onClick={async () => {
          try { await navigator.clipboard.writeText(snippet); setCopied('Copied') }
          catch { setCopied('Select text') }
        }}><Copy size={14} />{copied || 'Copy'}</button>
      </div>
      <pre><code>{snippet}</code></pre>
    </div>
  </section>
}

const questions = [
  ['How do I add licensing to an existing app?', 'Create an application in your workspace. Use the Program API or SDKs under Integrations to activate a device and check access.'],
  ['When does a timed license start?', 'You can issue keys in advance. The timer starts when a device first activates the key.'],
  ['Can I try a license before giving it to a customer?', 'Yes. Use the Sandbox workspace to test a key and simulate an activation. Live licenses stay separate.'],
  ['What happens when a customer gets a new computer?', 'Review the device reset request in Licenses. Approving it frees a slot so the customer can activate the new computer.'],
  ['Can I offer both timed and lifetime access?', 'Yes. Choose a duration when you generate a key, or issue a lifetime license. You can also pause or revoke access later.'],
]

export function Landing() {
  return <EntryLayout landing>
    <main className="entry-home">
      <section className="entry-hero">
        <h1 className="ts-title">Software <span>licensing</span></h1>
        <div>
          <p className="entry-lead">Issue license keys, limit devices and deliver app updates from one workspace.</p>
          <div className="entry-actions">
            <a className="ts-button" href="/signup">Create account</a>
            <a href="#demo">Explore demo</a>
          </div>
        </div>
      </section>
      <div className="home-demo"><ConsoleDemo /></div>
      <LicenseExample />
      <ActivationHistory />
      <ReleaseHistory />
      <section className="home-environments">
        <h2>Sandbox or live?</h2>
        <dl>
          <div><dt>Sandbox</dt><dd>Issue a test key and simulate an activation. Your changes stay separate from customer licenses.</dd></div>
          <div><dt>Live workspace</dt><dd>Issue keys for paying customers. Pausing a license here affects the customer’s next access check.</dd></div>
        </dl>
      </section>
      <IntegrationPreview />
      <section className="home-faq" id="questions">
        <h2>Common questions</h2>
        <div>{questions.map(([title, answer]) => <details key={title}>
          <summary>{title}</summary><p>{answer}</p>
        </details>)}</div>
      </section>
    </main>
  </EntryLayout>
}


export function WorkspaceSignIn({ register }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event) {
    event.preventDefault()
    const { email, password } = Object.fromEntries(new FormData(event.currentTarget))
    setError('')
    setBusy(true)
    try {
      const response = await fetch('/api/account/' + (register ? 'register' : 'login'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error)
      location.replace('/w/' + result.workspace)
    } catch (failure) { setError(failure.message); setBusy(false) }
  }
  return <EntryLayout>
    <main className="entry-auth"><div className="entry-card">
      <ShieldCheck size={24} className="entry-auth-icon" />
      <h1>{register ? 'Create your account' : 'Sign in to Krypton Auth'}</h1>
      <p>{register ? 'Start with a private workspace for your applications.' : 'Open your licensing workspace.'}</p>
      <form onSubmit={submit}>
        <label className="field">Email address<input className="control" name="email" type="email" autoComplete="username" required maxLength={254} /></label>
        <label className="field">Password<input className="control" name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} required minLength={register ? 12 : undefined} maxLength={128} aria-describedby={register ? 'signup-password-hint' : undefined} /></label>
        {register && <p id="signup-password-hint" className="entry-hint">Use at least 12 characters.</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Please wait…' : register ? 'Create account' : 'Sign in'}</button>
      </form>
      <p className="entry-switch">{register ? 'Already have an account?' : 'New to Krypton Auth?'} <a href={register ? '/login' : '/signup'}>{register ? 'Sign in' : 'Create an account'}</a></p>
    </div></main>
  </EntryLayout>
}
