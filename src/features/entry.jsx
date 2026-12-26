import { useState } from 'react'
import { ThemeToggle } from '../components/Navigation'
import { Brand } from '../components/Brand'
import { ArrowDownToLine, KeyRound, Laptop, ShieldCheck } from '../icons'
import './entry.css'

export function EntryLayout({ children, landing = false }) {
  return <div className="entry">
    <header className="entry-header"><Brand />
      <nav aria-label="Main navigation">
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
  { Icon: KeyRound, name: 'License keys', detail: 'Renew, pause or revoke a key for any application.' },
  { Icon: Laptop, name: 'Device access', detail: 'Set device limits and review reset requests.' },
  { Icon: ArrowDownToLine, name: 'Software delivery', detail: 'Publish releases and share protected files.' },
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

export function Landing() {
  return <EntryLayout landing>
    <main className="entry-home">
      <section className="entry-hero">
        <div>
          <h1>Licensing for the software you ship</h1>
          <p className="entry-lead">Issue license keys, see which devices are active, and deliver updates to your customers.</p>
          <div className="entry-actions">
            <a className="btn btn-primary" href="/signup">Create account</a>
            <a className="btn btn-outline" href="/login">Sign in</a>
          </div>
        </div>
        <WorkspacePreview />
      </section>
      <section className="entry-features" aria-label="Krypton Auth features">
        {features.map(({ Icon, name, detail }) => <article key={name}>
          <Icon size={18} /><h2>{name}</h2><p>{detail}</p>
        </article>)}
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
