import { useState } from 'react'
import { ArrowDownToLine, KeyRound, Laptop, ShieldCheck } from '../icons'
import './entry.css'

function HomeBrand() {
  return <a className="brand" href="/">
    <span className="brand-mark" aria-hidden="true"><span /><span /></span>
    <strong>Licensify</strong>
  </a>
}

export function EntryLayout({ children, landing = false }) {
  return <div className="entry dark">
    <header className="entry-header"><HomeBrand />
      <nav aria-label="Main navigation">
        <a href="/login" className="entry-link">Sign in</a>
        <a href="/signup" className="btn btn-primary">{landing ? 'Create account' : 'Sign up'}</a>
      </nav>
    </header>
    {children}
    <footer className="entry-footer"><HomeBrand /><a href="/admin">Admin access</a></footer>
  </div>
}

const features = [
  { Icon: KeyRound, name: 'License keys', detail: 'Issue, renew, or revoke keys for each software product.' },
  { Icon: Laptop, name: 'Device access', detail: 'Set activation limits and manage devices and active sessions.' },
  { Icon: ArrowDownToLine, name: 'Software delivery', detail: 'Publish releases and share protected files with licensed customers.' },
]

export function Landing() {
  return <EntryLayout landing>
    <main className="entry-home">
      <section className="entry-hero">
        <p className="entry-kicker">Software licensing for developers</p>
        <h1>Manage licenses for the software you ship.</h1>
        <p className="entry-lead">Issue keys, manage activations, and deliver updates from your own Licensify workspace.</p>
        <div className="entry-actions">
          <a className="btn btn-primary" href="/signup">Create an account</a>
          <a className="btn btn-outline" href="/login">Sign in</a>
        </div>
      </section>
      <section className="entry-features" aria-label="Licensify features">
        {features.map(({ Icon, name, detail }) => <article key={name}>
          <Icon size={20} /><h2>{name}</h2><p>{detail}</p>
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
      <h1>{register ? 'Create your account' : 'Sign in to Licensify'}</h1>
      <p>{register ? 'Start with a private workspace for your applications.' : 'Open your licensing workspace.'}</p>
      <form onSubmit={submit}>
        <label className="field">Email address<input className="control" name="email" type="email" autoComplete="username" required maxLength={254} /></label>
        <label className="field">Password<input className="control" name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} required minLength={register ? 12 : undefined} maxLength={128} aria-describedby={register ? 'signup-password-hint' : undefined} /></label>
        {register && <p id="signup-password-hint" className="entry-hint">Use at least 12 characters.</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Please wait…' : register ? 'Create account' : 'Sign in'}</button>
      </form>
      <p className="entry-switch">{register ? 'Already have an account?' : 'New to Licensify?'} <a href={register ? '/login' : '/signup'}>{register ? 'Sign in' : 'Create an account'}</a></p>
    </div></main>
  </EntryLayout>
}
