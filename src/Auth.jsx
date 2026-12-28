import { useState } from 'react'
import { api, INTERESTS } from './store'

function Hero() {
  return <div className="col-lg-7">
    <div className="hero-wrap">
      <div className="hero-copy">
        <h1 className="hero">Find your people through the things you love.</h1>
        <p className="lead">Tap the interests that sound like you, then make an account.</p>
      </div>
      <div className="cube-scene" aria-hidden="true">
        <div className="cube-stage">
          <div className="orbit" />
          <div className="cube">
            <span className="cube-face front">K</span>
            <span className="cube-face back">I</span>
            <span className="cube-face right">T</span>
            <span className="cube-face left">M</span>
            <span className="cube-face top">F</span>
            <span className="cube-face bottom">G</span>
          </div>
        </div>
      </div>
    </div>
  </div>
}

function ForgotPassword({ onBack }) {
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState('')

  async function submit(e) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    setSent('')
    try {
      const data = await api('/auth/forgot-password', {
        method: 'POST',
        body: { email: email.trim().toLowerCase() },
      })
      setSent(data.message || 'If that email is registered, we sent a password reset link. Check your inbox.')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return <div className="row g-4 align-items-center">
    <Hero />
    <div className="col-lg-5">
      <form className="panel" onSubmit={submit}>
        <h2>Forgot password</h2>
        <p className="text-muted small">Enter your account email and we will send you a reset link.</p>
        <div className="mb-2">
          <label className="form-label" htmlFor="auth-forgot-email">Email</label>
          <input id="auth-forgot-email" className="form-control" type="email" placeholder="Email" required
            autoComplete="email" maxLength={254} value={email} onChange={e => { setEmail(e.target.value); if (error) setError('') }} />
        </div>
        {sent && <div className="alert alert-success py-2" role="status">{sent}</div>}
        {error && <div className="alert alert-danger py-2" role="alert">{error}</div>}
        <button type="submit" className="btn btn-accent w-100" disabled={busy}>
          {busy ? 'Sending…' : 'Send reset link'}
        </button>
        <button type="button" className="btn btn-link w-100" onClick={onBack}>Back to log in</button>
      </form>
    </div>
  </div>
}

export function ResetPassword({ token, onAuth, onDone }) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e) {
    e.preventDefault()
    if (busy) return
    setError('')
    if (password.length < 8) {
      setError('Password must be at least 8 characters.')
      return
    }
    if (password !== confirm) {
      setError('The passwords do not match.')
      return
    }
    setBusy(true)
    try {
      await onAuth('/auth/reset-password', { token, password })
      onDone()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return <div className="row g-4 align-items-center">
    <Hero />
    <div className="col-lg-5">
      <form className="panel" onSubmit={submit}>
        <h2>Choose a new password</h2>
        <p className="text-muted small">Your reset link can only be used once.</p>
        <div className="mb-2">
          <label className="form-label" htmlFor="reset-password">New password</label>
          <input id="reset-password" className="form-control" type="password" placeholder="New password" required
            autoComplete="new-password" minLength={8} maxLength={200}
            value={password} onChange={e => { setPassword(e.target.value); if (error) setError('') }} />
        </div>
        <div className="mb-2">
          <label className="form-label" htmlFor="reset-confirm">Confirm password</label>
          <input id="reset-confirm" className="form-control" type="password" placeholder="Confirm password" required
            autoComplete="new-password" minLength={8} maxLength={200}
            value={confirm} onChange={e => { setConfirm(e.target.value); if (error) setError('') }} />
        </div>
        <p className="small text-muted">Use at least 8 characters.</p>
        {error && <div className="alert alert-danger py-2" role="alert">{error}</div>}
        <button type="submit" className="btn btn-accent w-100" disabled={busy}>
          {busy ? 'Saving…' : 'Save new password'}
        </button>
        <button type="button" className="btn btn-link w-100" onClick={onDone}>Back to log in</button>
      </form>
    </div>
  </div>
}

export default function Auth({ onAuth, verifyNotice, resetToken, onResetDone }) {
  const [reg, setReg] = useState(true)
  const [forgot, setForgot] = useState(false)
  const [f, setF] = useState({ name: '', email: '', password: '' })
  const [picked, setPicked] = useState([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  if (resetToken) {
    return <ResetPassword token={resetToken} onAuth={onAuth} onDone={onResetDone} />
  }
  if (forgot) {
    return <ForgotPassword onBack={() => { setForgot(false); setError('') }} />
  }

  const toggle = i => {
    setError('')
    setPicked(p => (p.includes(i) ? p.filter(x => x !== i) : [...p, i]))
  }
  const update = (key, value) => {
    if (error) setError('')
    setF({ ...f, [key]: value })
  }

  async function submit(e) {
    e.preventDefault()
    if (busy) return
    setError('')
    if (reg && !picked.length) {
      setError('Pick at least one interest to create your account.')
      return
    }
    setBusy(true)
    try {
      if (!reg) {
        await onAuth('/auth/login', { email: f.email.trim().toLowerCase(), password: f.password })
      } else {
        await onAuth('/auth/register', {
          name: f.name.trim(),
          email: f.email.trim().toLowerCase(),
          password: f.password,
          interests: picked,
        })
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const field = (key, type, label, { autoComplete, maxLength, minLength } = {}) => <div className="mb-2">
    <label className="form-label" htmlFor={`auth-${key}`}>{label}</label>
    <input id={`auth-${key}`} className="form-control" type={type} placeholder={label} required
      autoComplete={autoComplete} maxLength={maxLength} minLength={minLength}
      value={f[key]} onChange={e => update(key, e.target.value)} />
  </div>

  return <div className="row g-4 align-items-center">
    <div className="col-lg-7">
      <div className="hero-wrap">
        <div className="hero-copy">
          <h1 className="hero">Find your people through the things you love.</h1>
          <p className="lead">Tap the interests that sound like you, then make an account.</p>
        </div>
        <div className="cube-scene" aria-hidden="true">
          <div className="cube-stage">
            <div className="orbit" />
            <div className="cube">
              <span className="cube-face front">K</span>
              <span className="cube-face back">I</span>
              <span className="cube-face right">T</span>
              <span className="cube-face left">M</span>
              <span className="cube-face top">F</span>
              <span className="cube-face bottom">G</span>
            </div>
          </div>
        </div>
      </div>
      <div className="bubbles" role="group" aria-label="Interests">
        {INTERESTS.map((i, n) => <button key={i} type="button" aria-pressed={picked.includes(i)}
          style={{ animationDelay: `${n * -0.7}s` }} className={`bubble ${picked.includes(i) ? 'on' : ''}`}
          onClick={() => { toggle(i); setReg(true) }}>{i}</button>)}
      </div>
      <p className="small text-muted mb-0">
        {picked.length ? `${picked.length} interest${picked.length === 1 ? '' : 's'} selected` : 'Pick at least one interest to sign up.'}
      </p>
    </div>
    <div className="col-lg-5">
      <form className="panel" onSubmit={submit}>
        {verifyNotice && <div className={`alert alert-${verifyNotice.state === 'ok' ? 'success' : verifyNotice.state === 'error' ? 'danger' : 'info'} py-2`} role="status">
          {verifyNotice.message}
        </div>}
        <h2>{reg ? 'Create account' : 'Log in'}</h2>
        <p className="text-muted small">{reg ? 'It takes less than a minute.' : 'Welcome back to Kindred.'}</p>
        {reg && field('name', 'text', 'Name', { autoComplete: 'name', maxLength: 60 })}
        {field('email', 'email', 'Email', { autoComplete: 'email', maxLength: 254 })}
        {field('password', 'password', 'Password', {
          autoComplete: reg ? 'new-password' : 'current-password',
          maxLength: 200,
          minLength: reg ? 8 : undefined,
        })}
        {reg && <p className="small text-muted">Use at least 8 characters. We will email you a verification link.</p>}
        {error && <div className="alert alert-danger py-2" role="alert">{error}</div>}
        <button type="submit" className="btn btn-accent w-100" disabled={busy}>
          {busy ? 'Please wait…' : reg ? 'Create account' : 'Log in'}
        </button>
        {!reg && <button type="button" className="btn btn-link w-100" onClick={() => { setForgot(true); setError('') }}>
          Forgot password?
        </button>}
        <button type="button" className="btn btn-link w-100" onClick={() => { setReg(!reg); setError('') }}>
          {reg ? 'I already have an account' : 'I need an account'}
        </button>
      </form>
    </div>
  </div>
}
