import { useState } from 'react'
import { ThemeToggle } from '../components/Navigation'
import { Brand } from '../components/Brand'
import { ArrowDownToLine, KeyRound, Laptop, ShieldCheck } from '../icons'
import './entry.css'

export function EntryLayout({ children, landing = false }) {
  return <div className="entry">
    <header className="entry-header"><Brand />
      <nav aria-label="Main navigation">
        {landing && <div className="home-links"><a href="#workflow">How it works</a><a href="#questions">FAQ</a></div>}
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
  const max = Math.max(...counts)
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
      <div className="preview-bars" aria-hidden="true">
        {counts.map((value, index) => <i key={index} title={value + ' activations'} style={{ height: value / max * 100 + '%' }} />)}
      </div>
      <div className="preview-axis"><span>{days - 1} days ago</span><span>Today</span></div>
    </div>
    <div className="preview-key"><KeyRound size={16} /><code>ATL–••••–7F2C</code><span className="status active"><i />Active</span></div>
  </section>
}

function LicenseDemo() {
  const [connected, setConnected] = useState([true, false])
  const count = connected.filter(Boolean).length
  return <section className="license-demo" id="demo" aria-label="Interactive license example">
    <div className="demo-map">
      <div className="license-print">
        <svg className="engraving" viewBox="0 0 400 240" preserveAspectRatio="none" aria-hidden="true">
          {Array.from({length: 49}, (_, i) => <path key={i}
            d={`M -10 ${156+i*2} C 134 ${255-i*4} 295 ${-68+i*7} 410 ${52+i*3}`} />)}
        </svg>
        <div><KeyRound size={20} />Atlas Studio <span>Pro</span></div>
        <code>ATL–8X4M–7F2C</code>
        <div className="license-stub"><span aria-live="polite">{count} of 2 devices</span>
          <svg viewBox="0 0 96 22" aria-hidden="true">{[0,3,8,10,14,21,24,28,33,35,41,46,50,54,56,63,68,71,76,79,85,90,94].map((x,i)=>
            <rect key={x} x={x} width={[1,3,1,2,4][i%5]} height="22" />)}</svg>
        </div>
      </div>
      {['Desktop','Laptop'].map((name,i) => <div className="demo-device" key={name} data-connected={connected[i]}>
        <svg viewBox="0 0 84 64" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
          <rect x="9" y="5" width="66" height="43" rx="4" />
          <path d={i ? 'M9 48 2 55Q2 59 7 59H77Q82 59 82 55L75 48' : 'M36 48 34 58H50L48 48M25 58H59'} />
          {connected[i] && <path d="m33 26 6 6 12-13" stroke="var(--accent)" strokeWidth="3" />}
        </svg>
        <strong>{name}</strong>
        <button className={'btn ' + (connected[i] ? 'btn-outline' : 'btn-primary')}
          aria-label={(connected[i] ? 'Disconnect ' : 'Connect ') + name}
          onClick={() => setConnected(prev => prev.map((value,j) => j === i ? !value : value))}>
          {connected[i] ? 'Disconnect' : 'Connect'}
        </button>
      </div>)}
    </div>
    <p>Try connecting a device. This demo uses a sample key.</p>
  </section>
}

const questions = [
  ['Can I try a license before giving it to a customer?', 'Yes. Use the Sandbox workspace to test a key and simulate an activation. Live licenses stay separate.'],
  ['What happens when a customer gets a new computer?', 'Review the device reset request in Licenses. Approving it frees a slot so the customer can activate the new computer.'],
  ['Can I offer both timed and lifetime access?', 'Yes. Choose a duration when you generate a key, or issue a lifetime license. You can also pause or revoke access later.'],
]

export function Landing() {
  return <EntryLayout landing>
    <main className="entry-home">
      <section className="entry-hero">
        <h1>Control who can run<br /> your software.</h1>
        <p className="entry-lead">Issue license keys, set device limits and deliver updates to your customers from one workspace.</p>
        <div className="entry-actions">
          <a className="btn btn-primary" href="/signup">Create account <span aria-hidden="true">→</span></a>
          <a className="btn btn-outline" href="#demo">Try the demo</a>
        </div>
      </section>
      <LicenseDemo />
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
