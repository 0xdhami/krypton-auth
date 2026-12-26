import { ActivationPlot } from '../components/ActivationPlot'
import { CrystalMark } from './CrystalMark'
import { useState } from 'react'
import { ThemeToggle } from '../components/Navigation'
import { Brand } from '../components/Brand'
import { AppWindow, LayoutDashboard, Plus, Copy, ArrowDownToLine, KeyRound, Laptop, ShieldCheck } from '../icons'
import './entry.css'

export function EntryLayout({ children, landing = false }) {
  return <div className="entry">
    <header className="entry-header"><Brand />
      <nav aria-label="Main navigation">
        {landing && <div className="home-links"><a href="#tour">Demo</a><a href="#workflow">How it works</a><a href="#api">Developer API</a><a href="#questions">FAQ</a></div>}
        <ThemeToggle />
        {landing && <a href="/login" className="entry-link">Sign in</a>}
        {landing && <a href="/signup" className="btn btn-primary">Create account</a>}
      </nav>
    </header>
    {children}
    <footer className="entry-footer"><Brand /><a href="/admin">Admin access</a></footer>
  </div>
}

const features = [
  { Icon: KeyRound, name: 'Issue a key', detail: 'Choose an application, a license duration and a device limit.' },
  { Icon: Laptop, name: 'Activate a device', detail: 'Your app checks the key with Krypton Auth when your customer opens it.' },
  { Icon: ArrowDownToLine, name: 'Deliver updates', detail: 'Publish new releases and share protected files with licensed customers.' },
]

const exampleCounts = [6, 12, 10, 13, 9, 17, 11, 8, 15, 11, 18, 21, 13, 10, 16, 24, 14, 13, 22, 25, 20, 14, 19, 28, 17, 25, 32, 26, 35, 31]

function WorkspacePreview() {
  const [days, setDays] = useState(30)
  const counts = exampleCounts.slice(-days)
  const points = counts.map((count, i) => {
    const day = new Date()
    return { count, day: day.setDate(day.getDate() - days + i + 1) }
  })
  return <section className="preview" aria-label="Example workspace">
    <div className="preview-top"><span>Example workspace</span><span>Atlas Studio</span></div>
    <div className="preview-body">
      <div className="preview-heading">
        <h2>Device activations</h2>
        <div className="range-select" role="group" aria-label="Preview date range">
          {[7, 30].map(n => <button key={n} aria-pressed={days === n} onClick={() => setDays(n)}>{n}d</button>)}
        </div>
      </div>
      <p aria-live="polite"><strong>{counts.reduce((sum, n) => sum + n, 0)}</strong> in the last {days} days</p>
      <ActivationPlot key={days} points={points} />
    </div>
    <div className="preview-key"><KeyRound size={16} /><code>ATL–••••–7F2C</code><span className="status active"><i />Active</span></div>
  </section>
}

const screens = [
  ['Overview', LayoutDashboard], ['Licenses', KeyRound], ['Sessions', Laptop],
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
  const [page, setPage] = useState('Overview')
  const [issued, setIssued] = useState(0)
  const keys = Array.from({length: Math.min(issued, 4)}, (_, i) =>
    ['ATL–' + (1000 + issued - i), 'Atlas Studio', 'Unused']).concat(initialKeys).slice(0,4)
  const [columns, ...rows] = sampleLists[page] || [['Key', 'Application', 'Status'], ...keys]
  return <section className="console-demo" id="demo" aria-label="Interactive workspace demo" tabIndex={-1}>
    <div className="demo-title"><span><AppWindow size={16} /> Atlas Studio</span><span>Demo workspace</span></div>
    <div className="demo-shell">
      <nav aria-label="Demo navigation">{screens.map(([label, Icon]) =>
        <button key={label} aria-pressed={page === label} onClick={() => setPage(label)}>
          <Icon size={16} />{label === 'Applications' ? <><span className="demo-long">Applications</span><span className="demo-short">Apps</span></> : label}
        </button>)}</nav>
      <div className="demo-content" key={page}>
        <div className="demo-heading"><h2>{page}</h2>
          {!sampleLists[page] && <button className="btn btn-primary" onClick={() => setIssued(n => n + 1)}><Plus size={13} /> New key</button>}
        </div>
        {page === 'Overview' && <div className="demo-stats">{stats.map(([title, number, points]) =>
          <div key={title}>{title}<strong>{number}</strong>
            <svg viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
              <polygon points={`0,30 ${points} 100,30`} fill="currentColor" fillOpacity=".1"/>
              <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
            </svg>
          </div>)}</div>}
        {page === 'Overview' && <button className="demo-recent" onClick={() => setPage('Licenses')}>Recent licenses <span>View all →</span></button>}
        <table aria-label={page === 'Overview' ? 'Recent licenses' : page}>
          <thead><tr>{columns.map(name => <th key={name}>{name}</th>)}</tr></thead>
          <tbody>{rows.map(row => <tr key={row.join('-')}>{row.map((text,i) =>
            <td key={i}>{columns[i] === 'Status' ? <span data-state={text}>{text}</span> : text}</td>)}</tr>)}</tbody>
        </table>
        <p role="status">{!sampleLists[page] && issued ? 'Sample key ' + keys[0][0] + ' created for Atlas Studio.' : 'Explore the tabs using sample data.'}</p>
      </div>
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
    <div><h2>Connect your app to Krypton Auth</h2>
      <p>Start in Sandbox. Create an application, generate a test key and set <code>APP_SECRET</code> on your server.</p>
      <p>{action === 'activate' ? 'Activate the device when your customer enters a key. For timed licenses, this starts the clock.' :
        'Check the same key and device while the app is running. If access is denied, stop the licensed features.'}</p>
      <a className="entry-link" href="/signup">Set up a workspace →</a>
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
  ['How do I add licensing to an existing app?', 'Create an application in your workspace. Use the Program API or SDK examples under Integrations to activate a device and check access.'],
  ['When does a timed license start?', 'The first successful device activation starts the timer. You can generate keys in advance without using up the license period.'],
  ['Can I try a license before giving it to a customer?', 'Yes. Use the Sandbox workspace to test a key and simulate an activation. Live licenses stay separate.'],
  ['What happens when a customer gets a new computer?', 'Review the device reset request in Licenses. Approving it frees a slot so the customer can activate the new computer.'],
  ['Can I offer both timed and lifetime access?', 'Yes. Choose a duration when you generate a key, or issue a lifetime license. You can also pause or revoke access later.'],
]

export function Landing() {
  return <EntryLayout landing>
    <main className="entry-home">
      <section className="entry-hero">
        <div>
          <p className="home-kicker"><KeyRound size={17} />Software licensing</p>
          <h1>Krypton <span>Auth</span></h1>
        <p className="entry-lead">Issue license keys, set device limits and deliver updates to your customers from one workspace.</p>
        <div className="entry-actions">
          <a className="btn btn-primary" href="/signup">Create account <span aria-hidden="true">→</span></a>
          <a className="btn btn-outline" href="#tour"><LayoutDashboard size={17} /> Explore demo</a>
        </div>
        </div>
        <CrystalMark />
      </section>
      <section className="home-tour" id="tour">
        <div>
          <h2>Explore the workspace</h2>
          <p>Try creating a license key, checking active sessions or browsing releases. The demo uses sample data and runs in your browser.</p>
        </div>
        <ConsoleDemo />
      </section>
      <section id="workflow" className="home-workflow">
        <div>
          <h2>From purchase to first launch</h2>
          <div className="entry-features">
            {features.map(({ Icon, name, detail }) => <article key={name}>
              <Icon size={18} /><h3>{name}</h3><p>{detail}</p>
            </article>)}
          </div>
        </div>
        <WorkspacePreview />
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
