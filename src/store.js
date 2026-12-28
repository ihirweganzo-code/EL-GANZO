import { useCallback, useEffect, useRef, useState } from 'react'
import { io } from 'socket.io-client'

export const INTERESTS = ['Football', 'Gaming', 'Technology', 'Music', 'Programming', 'Anime']
export const PLANS = { Free: 0, Plus: 5, Pro: 12 }
export const LIMIT = { Free: 10, Plus: 100, Pro: Infinity }
export const dayKey = value => new Date(value).toISOString().slice(0, 10)

const EMPTY_DB = { users: [], msgs: [] }
const SESSION_EVENT = 'kindred:session-expired'

let token = (() => {
  try { return sessionStorage.getItem('token') } catch { return null }
})()

export const getToken = () => token

export function setToken(value) {
  token = value || null
  try {
    if (token) sessionStorage.setItem('token', token)
    else sessionStorage.removeItem('token')
  } catch { /* ignore storage errors */ }
}

export async function api(path, { method = 'GET', body } = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 20000)
  let res
  try {
    res = await fetch('/api' + path, {
      method,
      signal: controller.signal,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch (err) {
    if (err?.name === 'AbortError') throw new Error('The server took too long to respond. Please try again.')
    throw new Error('Cannot reach the server. Check your connection and try again.')
  } finally {
    clearTimeout(timer)
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const message = data.error || `Request failed (${res.status})`
    const error = new Error(message)
    error.status = res.status
    if (!path.startsWith('/auth/') && token
      && (res.status === 401 || (res.status === 403 && /suspended|log in/i.test(message)))) {
      setToken(null)
      if (typeof window !== 'undefined') window.dispatchEvent(new Event(SESSION_EVENT))
    }
    throw error
  }
  return data
}

let socket = null

function connectSocket(handlers) {
  if (socket) {
    socket.removeAllListeners()
    socket.disconnect()
  }
  const current = io({
    auth: { token },
    reconnection: true,
    reconnectionDelay: 500,
    reconnectionDelayMax: 5000,
  })
  socket = current
  let connectedOnce = false
  const refresh = () => {
    try { Promise.resolve(handlers.refresh?.()).catch(() => {}) } catch { /* ignore */ }
  }

  current.on('connect', () => {
    handlers.connection?.(true)
    if (connectedOnce) refresh()
    connectedOnce = true
  })
  current.on('disconnect', () => handlers.connection?.(false))
  current.on('connect_error', err => {
    handlers.connection?.(false)
    if (err?.message === 'Unauthorized') refresh()
  })
  current.on('message', msg => handlers.message?.(msg))
  current.on('refresh', refresh)

  return () => {
    current.removeAllListeners()
    current.disconnect()
    if (socket === current) socket = null
  }
}

export function useApp() {
  const [ready, setReady] = useState(false)
  const [me, setMe] = useState(null)
  const [db, setDb] = useState(EMPTY_DB)
  const [connected, setConnected] = useState(false)
  const [loadError, setLoadError] = useState('')
  const loadSeq = useRef(0)

  const load = useCallback(async () => {
    const seq = ++loadSeq.current
    if (!getToken()) {
      setMe(null)
      setDb(EMPTY_DB)
      setLoadError('')
      return
    }
    try {
      const state = await api('/state')
      if (seq !== loadSeq.current) return
      setMe(state.me)
      setDb({ users: state.users || [], msgs: state.msgs || [] })
      setLoadError('')
    } catch (err) {
      if (seq !== loadSeq.current) return
      if (err.status === 401 || err.status === 403) {
        setToken(null)
        setMe(null)
        setDb(EMPTY_DB)
        setLoadError('')
      } else {
        setLoadError(err.message)
      }
      throw err
    }
  }, [])

  useEffect(() => {
    const expired = () => {
      loadSeq.current += 1
      setToken(null)
      setMe(null)
      setDb(EMPTY_DB)
      setConnected(false)
      setLoadError('')
    }
    window.addEventListener(SESSION_EVENT, expired)
    return () => window.removeEventListener(SESSION_EVENT, expired)
  }, [])

  useEffect(() => {
    let active = true
    load().catch(() => {}).finally(() => { if (active) setReady(true) })
    return () => { active = false }
  }, [load])

  const meId = me?.id
  const pushMessage = useCallback(msg => {
    if (!msg?.id) return
    setDb(d => (d.msgs.some(m => m.id === msg.id) ? d : { ...d, msgs: [...d.msgs, msg] }))
  }, [])

  useEffect(() => {
    if (!meId) {
      setConnected(false)
      return undefined
    }
    return connectSocket({ message: pushMessage, refresh: load, connection: setConnected })
  }, [meId, load, pushMessage])

  const authenticate = useCallback(async (path, body) => {
    const data = await api(path, { method: 'POST', body })
    setToken(data.token)
    await load()
  }, [load])

  const logout = useCallback(async () => {
    try { await api('/auth/logout', { method: 'POST' }) } catch { /* session is discarded locally anyway */ }
    loadSeq.current += 1
    setToken(null)
    setMe(null)
    setDb(EMPTY_DB)
    setConnected(false)
    setLoadError('')
  }, [])

  const setPlan = useCallback(async plan => {
    await api('/me/plan', { method: 'PATCH', body: { plan } })
    await load()
  }, [load])

  const setNotifyEmail = useCallback(async notifyEmail => {
    await api('/me/notifications', { method: 'PATCH', body: { notifyEmail } })
    await load()
  }, [load])

  return { ready, me, db, connected, loadError, authenticate, logout, setPlan, setNotifyEmail, refresh: load, pushMessage }
}
