import { useState } from 'react'
import { INTERESTS } from './store'

export default function Auth({ onAuth }) {
  const [reg, setReg] = useState(true)
  const [f, setF] = useState({ name: '', email: '', password: '' })
  const [picked, setPicked] = useState([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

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
        <h2>{reg ? 'Create account' : 'Log in'}</h2>
        <p className="text-muted small">{reg ? 'It takes less than a minute.' : 'Welcome back to Kindred.'}</p>
        {reg && field('name', 'text', 'Name', { autoComplete: 'name', maxLength: 60 })}
        {field('email', 'email', 'Email', { autoComplete: 'email', maxLength: 254 })}
        {field('password', 'password', 'Password', {
          autoComplete: reg ? 'new-password' : 'current-password',
          maxLength: 200,
          minLength: reg ? 8 : undefined,
        })}
        {reg && <p className="small text-muted">Use at least 8 characters.</p>}
        {error && <div className="alert alert-danger py-2" role="alert">{error}</div>}
        <button type="submit" className="btn btn-accent w-100" disabled={busy}>
          {busy ? 'Please wait…' : reg ? 'Create account' : 'Log in'}
        </button>
        <button type="button" className="btn btn-link w-100" onClick={() => { setReg(!reg); setError('') }}>
          {reg ? 'I already have an account' : 'I need an account'}
        </button>
      </form>
    </div>
  </div>
}
