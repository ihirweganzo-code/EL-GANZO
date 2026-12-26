import { useEffect, useState } from 'react'
import { useApp, PLANS } from './store'
import Auth from './Auth.jsx'
import { Discover, Chat } from './Social.jsx'
import Admin from './Admin.jsx'

const PLAN_COPY = {
  Free: '10 messages a day',
  Plus: '100 messages a day',
  Pro: 'Unlimited messages',
}

export default function App() {
  const { ready, me, db, connected, loadError, authenticate, logout, setPlan, refresh, pushMessage } = useApp()
  const [page, setPage] = useState('home')
  const [peer, setPeer] = useState(null)
  const [error, setError] = useState('')
  const [planBusy, setPlanBusy] = useState('')

  const meId = me?.id
  useEffect(() => { setPage('home'); setPeer(null); setError(''); setPlanBusy('') }, [meId])

  const go = key => { setError(''); setPage(key) }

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
          {links.map(([k, label]) => <button key={k} type="button" onClick={() => go(k)}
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
      {error && <div className="alert alert-danger" role="alert">{error}</div>}
      {!me ? <Auth onAuth={authenticate} /> :
       me.role === 'admin' ? <Admin db={db} me={me} refresh={refresh} /> :
       page === 'chat' ? <Chat db={db} me={me} peer={peer} setPeer={setPeer} pushMessage={pushMessage} upgrade={() => go('plans')} /> :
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
       </> :
       <Discover db={db} me={me} chat={id => { setError(''); setPeer(id); setPage('chat') }} />}
    </main>
    <footer className="container text-center small text-muted pb-4">Kindred demo · plans are simulated</footer>
  </>
}
