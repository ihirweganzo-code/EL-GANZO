import { useState } from 'react'
import { api, INTERESTS, PLANS } from './store'

export default function Admin({ db, refresh }) {
  const [error, setError] = useState('')
  const [pending, setPending] = useState('')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('all')

  const users = (db.users || []).filter(u => u.role === 'user')
  const planOf = u => (Object.hasOwn(PLANS, u.plan) ? u.plan : 'Free')
  const revenue = users.reduce((sum, u) => sum + (PLANS[planOf(u)] || 0), 0)
  const stats = [
    ['Members', users.length],
    ['Messages', (db.msgs || []).length],
    ['Paying members', users.filter(u => planOf(u) !== 'Free').length],
    ['Monthly revenue (demo)', `$${revenue}`],
  ]

  const q = query.trim().toLowerCase()
  const visible = users.filter(u => {
    if (q && !`${u.name} ${u.email}`.toLowerCase().includes(q)) return false
    if (status === 'active') return !u.banned
    if (status === 'suspended') return u.banned
    return true
  })

  const run = async (key, request) => {
    if (pending) return
    setPending(key)
    setError('')
    try {
      await request()
      await refresh()
    } catch (err) {
      setError(err.message)
    } finally {
      setPending('')
    }
  }
  const edit = (id, patch, key) => run(key, () => api(`/users/${id}`, { method: 'PATCH', body: patch }))
  const remove = user => {
    if (!confirm(`Delete ${user.name} and all of their messages?`)) return
    run(`${user.id}:delete`, () => api(`/users/${user.id}`, { method: 'DELETE' }))
  }

  return <>
    <h2>Admin dashboard</h2>
    {error && <div className="alert alert-danger" role="alert">{error}</div>}
    <div className="row g-3 mb-3">{stats.map(([k, v]) => <div className="col-6 col-lg-3" key={k}>
      <div className="panel lift"><div className="display-6">{v}</div><div className="text-muted small">{k}</div></div>
    </div>)}</div>
    <div className="panel mb-3">
      <h4>Popular interests</h4>
      {INTERESTS.map(i => {
        const n = users.filter(u => (u.interests || []).includes(i)).length
        const pct = users.length ? Math.round(n / users.length * 100) : 0
        return <div key={i} className="d-flex align-items-center gap-2 mb-1">
          <span className="interest-label">{i}</span>
          <div className="flex-grow-1"><div className="bar" style={{ width: `${pct}%` }} title={`${n} member${n === 1 ? '' : 's'}`} /></div>
          <span className="small text-muted text-end interest-count">{n}</span>
        </div>
      })}
    </div>
    <div className="panel">
      <div className="d-flex flex-wrap gap-2 justify-content-between align-items-center mb-3">
        <h4 className="mb-0">Members</h4>
        <div className="d-flex flex-wrap gap-2">
          <input className="form-control form-control-sm admin-search" type="search" placeholder="Search name or email"
            aria-label="Search members" value={query} onChange={e => setQuery(e.target.value)} />
          <div className="btn-group btn-group-sm" role="group" aria-label="Filter members">
            {[['all', 'All'], ['active', 'Active'], ['suspended', 'Suspended']].map(([key, label]) =>
              <button key={key} type="button" aria-pressed={status === key}
                className={`btn ${status === key ? 'btn-accent' : 'btn-outline-secondary'}`}
                onClick={() => setStatus(key)}>{label}</button>)}
          </div>
        </div>
      </div>
      <div className="table-responsive">
        <table className="table align-middle mb-0">
          <thead><tr><th>Name</th><th>Email</th><th>Plan</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            {!visible.length && <tr><td colSpan={5} className="text-center text-muted py-4">
              {users.length ? 'No members match your filters.' : 'No members yet.'}
            </td></tr>}
            {visible.map(u => <tr key={u.id}>
              <td>{u.name}</td><td>{u.email}</td>
              <td>
                <select className="form-select form-select-sm" value={planOf(u)} disabled={!!pending}
                  aria-label={`Plan for ${u.name}`}
                  onChange={e => edit(u.id, { plan: e.target.value }, `${u.id}:plan`)}>
                  {Object.keys(PLANS).map(p => <option key={p} value={p}>{p}</option>)}
                </select>
              </td>
              <td><span className={`badge rounded-pill ${u.banned ? 'text-bg-secondary' : 'match'}`}>
                {u.banned ? 'Suspended' : 'Active'}</span></td>
              <td className="text-nowrap">
                <button type="button" className="btn btn-sm btn-outline-secondary me-1" disabled={!!pending}
                  onClick={() => edit(u.id, { banned: !u.banned }, `${u.id}:ban`)}>
                  {pending === `${u.id}:ban` ? 'Saving…' : u.banned ? 'Restore' : 'Suspend'}
                </button>
                <button type="button" className="btn btn-sm btn-outline-danger" disabled={!!pending}
                  onClick={() => remove(u)}>
                  {pending === `${u.id}:delete` ? 'Deleting…' : 'Delete'}
                </button>
              </td>
            </tr>)}
          </tbody>
        </table>
      </div>
    </div>
  </>
}
