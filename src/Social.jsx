import { useEffect, useRef, useState } from 'react'
import { api, dayKey, INTERESTS, LIMIT } from './store'

const others = (db, me) => (db.users || []).filter(u => u.role === 'user' && u.id !== me.id && !u.banned)

export function Discover({ db, me, chat }) {
  const [filter, setFilter] = useState('All')
  const myInterests = me.interests || []
  const shared = u => (u.interests || []).filter(i => myInterests.includes(i))
  const everyone = others(db, me)
  const list = everyone
    .filter(u => filter === 'All' || (u.interests || []).includes(filter))
    .sort((a, b) => shared(b).length - shared(a).length || a.name.localeCompare(b.name))

  return <>
    <h2>People you might click with</h2>
    <p className="text-muted">Members are sorted by how many interests you share.</p>
    <div className="d-flex flex-wrap gap-2 mb-3" role="group" aria-label="Filter by interest">
      {['All', ...INTERESTS].map(i =>
        <button key={i} type="button" aria-pressed={filter === i} className={`chip ${filter === i ? 'on' : ''}`}
          onClick={() => setFilter(i)}>{i}</button>)}
    </div>
    {!everyone.length ? <div className="panel text-center py-5">
      <h4>No other members yet</h4>
      <p className="text-muted mb-0">Invite a friend to join Kindred and start matching.</p>
    </div> : !list.length ? <div className="panel text-center py-5">
      <h4>Nobody matches “{filter}” yet</h4>
      <p className="text-muted mb-0">Try another interest filter.</p>
    </div> :
    <div className="row g-3">{list.map(u => {
      const count = shared(u).length
      return <div className="col-md-6 col-lg-4" key={u.id}>
        <div className="panel tilt3d d-flex flex-column">
          <div className="d-flex align-items-start justify-content-between gap-2 mb-2">
            <h4 className="mb-0">{u.name}</h4>
            <span className={`badge rounded-pill ${count ? 'match' : 'text-bg-secondary'}`}>{count} shared</span>
          </div>
          <p className="small text-muted">{count ? `You both like ${shared(u).slice(0, 3).join(', ')}.` : 'No shared interests yet — maybe you will find something new.'}</p>
          <div className="mb-3 d-flex flex-wrap gap-1">{(u.interests || []).map(i => <span key={i}
            className={`badge ${myInterests.includes(i) ? 'match' : 'text-bg-secondary'}`}>{i}</span>)}</div>
          <button type="button" className="btn btn-accent w-100 mt-auto" onClick={() => chat(u.id)}>Message {u.name}</button>
        </div>
      </div>
    })}</div>}
  </>
}

export function Chat({ db, me, peer, setPeer, pushMessage, upgrade }) {
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const end = useRef(null)
  const people = others(db, me)
  const other = people.find(u => u.id === peer)
  const thread = peer
    ? db.msgs.filter(m => (m.from === me.id && m.to === peer) || (m.to === me.id && m.from === peer))
      .slice().sort((a, b) => a.at - b.at)
    : []
  const plan = Object.hasOwn(LIMIT, me.plan) ? me.plan : 'Free'
  const limit = LIMIT[plan] ?? LIMIT.Free
  const today = db.msgs.filter(m => m.from === me.id && dayKey(m.at) === dayKey(Date.now())).length
  const full = today >= limit
  const remaining = Number.isFinite(limit) ? Math.max(0, limit - today) : null

  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }) }, [thread.length, peer])
  useEffect(() => { setError('') }, [peer])

  async function send(e) {
    e.preventDefault()
    const value = text.trim()
    if (!value || full || busy || !other) return
    setBusy(true)
    setError('')
    try {
      const msg = await api('/messages', { method: 'POST', body: { to: peer, text: value } })
      pushMessage(msg)
      setText('')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return <div className="row g-3">
    <div className="col-md-4">
      <div className="panel people-panel">
        <h4 className="px-2 pt-2 mb-2">People</h4>
        {!people.length ? <p className="text-muted px-2 mb-2">No members are available right now.</p> :
          <div className="people list-group list-group-flush">{people.map(u =>
            <button key={u.id} type="button"
              className={`list-group-item list-group-item-action rounded ${peer === u.id ? 'active' : ''}`}
              onClick={() => setPeer(u.id)}>{u.name}</button>)}</div>}
      </div>
    </div>
    <div className="col-md-8">
      <div className="panel d-flex flex-column">
        {!peer ? <div className="text-center py-5 my-auto">
          <h4>Pick someone to talk to</h4>
          <p className="text-muted mb-0">Choose a member from the list to start chatting.</p>
        </div> : !other ? <div className="alert alert-warning mb-0" role="status">
          That member is no longer available. Pick someone else from the list.
        </div> : <>
          <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-2">
            <h4 className="mb-0">{other.name}</h4>
            <span className="small text-muted">
              {remaining === null ? 'Unlimited messages' : `${remaining} of ${limit} messages left today`}
            </span>
          </div>
          <div className="thread" aria-live="polite">
            {!thread.length && <p className="text-muted">Say hello to {other.name}.</p>}
            {thread.map(m => <div key={m.id} className={`msg ${m.from === me.id ? 'mine' : ''}`}>
              <span className="msg-text">{m.text}</span>
              <small>{new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small>
            </div>)}
            <div ref={end} />
          </div>
          {error && <div className="alert alert-danger py-2" role="alert">{error}</div>}
          {full ? <button type="button" className="btn btn-accent w-100" onClick={upgrade}>
            Daily limit reached. See plans
          </button> : <>
            <form className="input-group" onSubmit={send}>
              <input className="form-control" value={text} maxLength={500} placeholder={`Message ${other.name}`}
                aria-label={`Message ${other.name}`} onChange={e => { setText(e.target.value); if (error) setError('') }} />
              <button type="submit" className="btn btn-accent" disabled={busy || !text.trim()}>
                {busy ? 'Sending…' : 'Send'}
              </button>
            </form>
            <div className="small text-muted text-end mt-1">{text.length}/500</div>
          </>}
        </>}
      </div>
    </div>
  </div>
}
