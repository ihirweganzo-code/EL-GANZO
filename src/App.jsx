import { useEffect, useState } from 'react'
import { useApp, PLANS, api } from './store'
import Auth from './Auth.jsx'
import { Discover, Chat } from './Social.jsx'
import Admin from './Admin.jsx'

const PLAN_COPY = {
  Free: '10 messages a day',
  Plus: '100 messages a day',
  Pro: 'Unlimited messages',
}

const readRoute = () => {
  if (typeof window === 'undefined') return {}
  const params = new URLSearchParams(window.location.search)
  const token = params.get('token') || ''
  const path = window.location.pathname
  if (path === '/verify' && token) return { verifyToken: token }
  if (path === '/reset' && token) return { resetToken: token }
  return {}
}

export default function App() {
  const { ready, me, db, connected, loadError, authenticate, logout, setPlan, setNotifyEmail, refresh, pushMessage } = useApp()
  const [route] = useState(readRoute)
  const [page, setPage] = useState('home')
  const [peer, setPeer] = useState(null)
  const [error, setError] = useState('')
  const [planBusy, setPlanBusy] = useState('')
  const [resetToken, setResetToken] = useState(route.resetToken || '')
  const [verifyNotice, setVerifyNotice] = useState(route.verifyToken
    ? { state: 'pending', message: 'Verifying your email address…' }
    : null)
  const [resend, setResend] = useState({ busy: false, message: '', error: '' })
  const [notifyBusy, setNotifyBusy] = useState(false)

  const meId = me?.id
  useEffect(() => { setPage('home'); setPeer(null); setError(''); setPlanBusy(''); setResend({ busy: false, message: '', error: '' }) }, [meId])

  useEffect(() => {
    if (!route.verifyToken) return undefined
    let cancelled = false
    window.history.replaceState({}, '', '/')
    api('/auth/verify-email', { method: 'POST', body: { token: route.verifyToken } })
      .then(() => { if (!cancelled) setVerifyNotice({ state: 'ok', message: 'Email verified! You can now log in.' }) })
      .catch(err => { if (!cancelled) setVerifyNotice({ state: 'error', message: err.message }) })
    return () => { cancelled = true }
  }, [route.verifyToken])

  if (!ready) {
    return <div className="container py-5 text-center">
      <div className="spinner-border" role="status" aria-hidden="true" />
      <p className="mt-3 mb-0">Loading Kindred…</p>
    </div>
  }

  const links = !me ? [] : me.role === 'admin' ? [['home', 'Dashboard']] :
    [['home', 'Discover'], ['chat', 'Messages'], ['plans', 'Subscription']]

  const choosePlan = async plan => {
    if (planBusy) return
    setError('')
    setPlanBusy(plan)
    try { await setPlan(plan) } catch (err) { setError(err.message) } finally { setPlanBusy('') }
  }

  const toggleNotify = async value => {
    if (notifyBusy) return
    setError('')
    setNotifyBusy(true)
    try { await setNotifyEmail(value) } catch (err) { setError(err.message) } finally { setNotifyBusy(false) }
  }

  const resendVerification = async () => {
    if (resend.busy) return
    setResend({ busy: true, message: '', error: '' })
    try {
      const data = await api('/auth/resend-verification', { method: 'POST' })
      setResend({ busy: false, message: data.message || 'Verification email sent.', error: '' })
    } catch (err) {
      setResend({ busy: false, message: '', error: err.message })
    }
  }

  const clearReset = () => {
    setResetToken('')
    if (typeof window !== 'undefined') window.history.replaceState({}, '', '/')
  }

  return <>
    <nav className="navbar navbar-dark top py-2">
      <div className="container flex-wrap gap-2">
        <span className="navbar-brand brand mb-0">
          <span className="logo-3d" aria-hidden="true"><i>K</i><i>K</i></span>
          Kindred
        </span>
        <div className="d-flex align-items-center gap-2 flex-wrap">
          {me && <span className={`live ${connected ? '' : 'off'}`} title={connected ? 'Real-time updates are connected' : 'Trying to reconnect'}>
            <i aria-hidden="true" />{connected ? 'Live' : 'Reconnecting…'}</span>}
          {links.map(([k, label]) => <button key={k} type="button" onClick={() => { setError(''); setPage(k) }}
            className={`btn btn-sm ${page === k ? 'btn-light' : 'btn-outline-light'}`}>{label}</button>)}
          {me && <button type="button" className="btn btn-sm btn-accent" onClick={() => { setError(''); logout() }}>
            Log out ({me.name})</button>}
        </div>
      </div>
    </nav>
    <main key={page + (me?.id || '')} className="container py-4 enter">
      {loadError && <div className="alert alert-warning d-flex align-items-center justify-content-between gap-3" role="status">
        <span>{loadError}</span>
        <button type="button" className="btn btn-sm btn-outline-dark" onClick={() => refresh().catch(() => {})}>Retry</button>
      </div>}
      {verifyNotice && <div className={`alert alert-${verifyNotice.state === 'ok' ? 'success' : verifyNotice.state === 'error' ? 'danger' : 'info'} d-flex align-items-center justify-content-between gap-3`} role="status">
        <span>{verifyNotice.message}</span>
        {verifyNotice.state !== 'pending' && <button type="button" className="btn btn-sm btn-outline-dark" onClick={() => setVerifyNotice(null)}>Dismiss</button>}
      </div>}
      {error && <div className="alert alert-danger" role="alert">{error}</div>}
      {me && me.role === 'user' && me.emailVerified === false &&
        <div className="alert alert-info d-flex flex-wrap align-items-center justify-content-between gap-2" role="status">
          <span>
            Verify your email ({me.email}) so you can recover your account and get message notifications.
            {resend.message && <strong className="d-block">{resend.message}</strong>}
            {resend.error && <strong className="d-block text-danger">{resend.error}</strong>}
          </span>
          <button type="button" className="btn btn-sm btn-outline-dark" disabled={resend.busy} onClick={resendVerification}>
            {resend.busy ? 'Sending…' : 'Resend verification email'}
          </button>
        </div>}
      {resetToken ? <Auth onAuth={authenticate} resetToken={resetToken} onResetDone={clearReset} /> :
       !me ? <Auth onAuth={authenticate} /> :
       me.role === 'admin' ? <Admin db={db} me={me} refresh={refresh} /> :
       page === 'chat' ? <Chat db={db} me={me} peer={peer} setPeer={setPeer} pushMessage={pushMessage} upgrade={() => { setError(''); setPage('plans') }} /> :
       page === 'plans' ? <>
         <h2>Choose your plan</h2>
         <p className="text-muted">Demo checkout: no card is needed and no money moves.</p>
         <div className="row g-3">{Object.entries(PLANS).map(([p, price]) => <div className="col-md-4" key={p}>
           <div className={`panel tilt3d text-center d-flex flex-column ${me.plan === p ? 'chosen' : ''}`}>
             <h3>{p}</h3>
             <p className="display-5 mb-1">${price}<small className="fs-6">/month</small></p>
             <p className="text-muted flex-grow-1">{PLAN_COPY[p]}</p>
             <button type="button" className="btn btn-accent w-100" disabled={me.plan === p || !!planBusy}
               onClick={() => choosePlan(p)}>
               {planBusy === p ? 'Switching…' : me.plan === p ? 'Current plan' : `Switch to ${p}`}</button>
           </div>
         </div>)}</div>
         <div className="panel mt-3 d-flex flex-wrap align-items-center justify-content-between gap-3">
           <div>
             <h4 className="mb-1">Email notifications</h4>
             <p className="small text-muted mb-0">Get an email when someone messages you while you are away.</p>
           </div>
           <div className="form-check form-switch mb-0">
             <input className="form-check-input" type="checkbox" role="switch" id="notify-email"
               checked={me.notifyEmail !== false} disabled={notifyBusy}
               onChange={e => toggleNotify(e.target.checked)} />
             <label className="form-check-label small" htmlFor="notify-email">
               {me.notifyEmail !== false ? 'On' : 'Off'}
             </label>
           </div>
         </div>
       </> :
       <Discover db={db} me={me} chat={id => { setError(''); setPeer(id); setPage('chat') }} />}
    </main>
    <footer className="container text-center small text-muted pb-4">Kindred demo · plans are simulated</footer>
  </>
}
