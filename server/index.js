import 'dotenv/config'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import compression from 'compression'
import express from 'express'
import { Server } from 'socket.io'
import {
  INTERESTS, LIMIT, PLANS, RESET_TTL, VERIFY_TTL, getSession, hashPassword, hashPasswordAsync,
  hashToken, newToken, newUserAsync, publicUser, readDb, seed, verifyPasswordAsync, writeDb,
} from './db.js'
import {
  mailConfigured, sendMessageNotificationEmail, sendPasswordResetEmail, sendVerificationEmail,
  sendWelcomeEmail,
} from './mailer.js'

const PORT = Number(process.env.PORT) || 3001
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const DUMMY_HASH = hashPassword('not-a-real-password')

seed()

const app = express()
app.disable('x-powered-by')
app.use(compression())
app.use(express.json({ limit: '100kb' }))

const server = createServer(app)
const io = new Server(server)

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data:",
    "connect-src 'self' ws: wss:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '))
  next()
})

const asyncRoute = handler => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next)

const clean = value => (typeof value === 'string' ? value.trim() : '')
const tokenFrom = req => {
  const header = req.headers.authorization
  if (typeof header !== 'string') return ''
  const match = /^Bearer\s+(.+)$/i.exec(header.trim())
  return match ? match[1].trim() : ''
}
const dayKey = value => new Date(value).toISOString().slice(0, 10)
const todayCount = (db, userId) => {
  const today = dayKey(Date.now())
  return db.msgs.filter(m => m.from === userId && dayKey(m.at) === today).length
}

const rateBuckets = new Map()
function rateLimit({ windowMs, max, message }) {
  const timer = setInterval(() => {
    const now = Date.now()
    for (const [key, entry] of rateBuckets) {
      if (entry.resetAt <= now) rateBuckets.delete(key)
    }
  }, windowMs)
  timer.unref?.()
  return (req, res, next) => {
    const now = Date.now()
    const key = `${req.ip || req.socket.remoteAddress || 'unknown'}:${req.method}:${req.path}`
    const entry = rateBuckets.get(key)
    if (!entry || entry.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs })
      return next()
    }
    entry.count += 1
    if (entry.count > max) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((entry.resetAt - now) / 1000))))
      return res.status(429).json({ error: message })
    }
    next()
  }
}
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 100, message: 'Too many attempts. Please wait and try again.' })
const messageLimiter = rateLimit({ windowMs: 60 * 1000, max: 300, message: 'You are sending messages too quickly. Please slow down.' })
const emailLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 10, message: 'Too many emails requested. Please wait and try again.' })

io.use((socket, next) => {
  const db = readDb()
  const token = typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : ''
  const session = getSession(db, token)
  const user = session && db.users.find(u => u.id === session.userId && !u.banned)
  if (!user) return next(new Error('Unauthorized'))
  socket.userId = user.id
  socket.token = token
  next()
})
io.on('connection', socket => {
  socket.join('user:' + socket.userId)
})

function disconnectToken(token) {
  for (const socket of io.sockets.sockets.values()) {
    if (socket.token === token) socket.disconnect(true)
  }
}
const emitRefresh = () => io.emit('refresh')

const recentNotifications = new Map()
const NOTIFY_COOLDOWN = 10 * 60 * 1000
function notifyOfflineRecipient(target, sender, msg) {
  if (target.notifyEmail === false || !target.email) return
  const room = io.sockets.adapter.rooms.get('user:' + target.id)
  if (room && room.size > 0) return
  const now = Date.now()
  if (now - (recentNotifications.get(target.id) || 0) < NOTIFY_COOLDOWN) return
  recentNotifications.set(target.id, now)
  if (recentNotifications.size > 1000) {
    for (const [id, at] of recentNotifications) {
      if (now - at >= NOTIFY_COOLDOWN) recentNotifications.delete(id)
    }
  }
  sendMessageNotificationEmail(target, sender, msg).catch(() => {})
}

function auth(req, res, next) {
  const db = readDb()
  const token = tokenFrom(req)
  const session = getSession(db, token)
  const user = session && db.users.find(u => u.id === session.userId)
  if (!user) return res.status(401).json({ error: 'Please log in.' })
  if (user.banned) return res.status(403).json({ error: 'This account is suspended. Contact an admin.' })
  req.user = user
  req.token = token
  next()
}

function adminOnly(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admins only.' })
  next()
}

app.get('/api/health', (req, res) => {
  res.json({ ok: true, name: 'Kindred', uptime: Math.round(process.uptime()), time: Date.now() })
})

app.post('/api/auth/register', authLimiter, asyncRoute(async (req, res) => {
  const name = clean(req.body?.name).slice(0, 60)
  const email = clean(req.body?.email).toLowerCase().slice(0, 254)
  const password = req.body?.password
  const interests = Array.isArray(req.body?.interests)
    ? [...new Set(req.body.interests.filter(i => INTERESTS.includes(i)))]
    : []
  if (!name || !interests.length) return res.status(400).json({ error: 'Enter your name and pick at least one interest.' })
  if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Enter a valid email address.' })
  if (typeof password !== 'string' || password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' })
  if (password.length > 200) return res.status(400).json({ error: 'Password is too long.' })

  if (readDb().users.some(u => u.email === email)) {
    return res.status(409).json({ error: 'That email is already registered. Log in instead.' })
  }
  const user = await newUserAsync({ name, email, password, interests })
  const verifyToken = newToken()
  user.emailTokenHash = hashToken(verifyToken)
  user.emailTokenAt = Date.now()

  const db = readDb()
  if (db.users.some(u => u.email === email)) {
    return res.status(409).json({ error: 'That email is already registered. Log in instead.' })
  }
  const token = newToken()
  db.users.push(user)
  db.tokens[token] = { userId: user.id, at: Date.now() }
  writeDb(db)
  emitRefresh()
  const [verification, welcome] = await Promise.all([
    sendVerificationEmail(user, verifyToken),
    sendWelcomeEmail(user),
  ])
  res.status(201).json({
    token,
    me: publicUser(user),
    verificationSent: Boolean(verification?.ok),
    mailConfigured,
    welcomeSent: Boolean(welcome?.ok),
  })
}))

app.post('/api/auth/verify-email', authLimiter, (req, res) => {
  const raw = clean(req.body?.token)
  if (!raw || raw.length > 256) {
    return res.status(400).json({ error: 'This verification link is invalid or has expired.' })
  }
  const db = readDb()
  const hash = hashToken(raw)
  const user = db.users.find(u => u.emailTokenHash && u.emailTokenHash === hash)
  if (!user || !user.emailTokenAt || Date.now() - user.emailTokenAt > VERIFY_TTL) {
    return res.status(400).json({ error: 'This verification link is invalid or has expired.' })
  }
  user.emailVerified = true
  user.emailTokenHash = ''
  user.emailTokenAt = 0
  writeDb(db)
  emitRefresh()
  res.json({ ok: true, me: publicUser(user) })
})

app.post('/api/auth/resend-verification', emailLimiter, auth, asyncRoute(async (req, res) => {
  const db = readDb()
  const user = db.users.find(u => u.id === req.user.id)
  if (!user) return res.status(401).json({ error: 'Please log in.' })
  if (user.emailVerified) return res.status(400).json({ error: 'Your email is already verified.' })
  if (!mailConfigured) {
    return res.status(503).json({ error: 'Email delivery is not configured. Add RESEND_API_KEY to the server environment.' })
  }
  const verifyToken = newToken()
  user.emailTokenHash = hashToken(verifyToken)
  user.emailTokenAt = Date.now()
  writeDb(db)
  const result = await sendVerificationEmail(user, verifyToken)
  if (!result.ok) return res.status(502).json({ error: 'Could not send the verification email. Please try again later.' })
  res.json({ ok: true, message: `Verification email sent to ${user.email}.` })
}))

app.post('/api/auth/forgot-password', emailLimiter, asyncRoute(async (req, res) => {
  const email = clean(req.body?.email).toLowerCase().slice(0, 254)
  if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Enter a valid email address.' })
  const generic = {
    ok: true,
    mailConfigured,
    message: mailConfigured
      ? 'If that email is registered, we sent a password reset link. Check your inbox.'
      : 'Email delivery is not configured yet. Add RESEND_API_KEY on the server to send reset emails.',
  }
  const db = readDb()
  const user = db.users.find(u => u.email === email)
  if (!user || user.banned) return res.json(generic)
  if (!mailConfigured) return res.status(503).json({ error: generic.message })

  const resetToken = newToken()
  user.resetTokenHash = hashToken(resetToken)
  user.resetTokenAt = Date.now()
  writeDb(db)
  const result = await sendPasswordResetEmail(user, resetToken)
  if (!result.ok) return res.status(502).json({ error: 'Could not send the reset email. Please try again later.' })
  res.json(generic)
}))

app.post('/api/auth/reset-password', authLimiter, asyncRoute(async (req, res) => {
  const raw = clean(req.body?.token)
  const password = req.body?.password
  if (!raw || raw.length > 256) {
    return res.status(400).json({ error: 'This reset link is invalid or has expired.' })
  }
  if (typeof password !== 'string' || password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters.' })
  }
  if (password.length > 200) return res.status(400).json({ error: 'Password is too long.' })

  const db = readDb()
  const hash = hashToken(raw)
  const user = db.users.find(u => u.resetTokenHash && u.resetTokenHash === hash)
  if (!user || !user.resetTokenAt || Date.now() - user.resetTokenAt > RESET_TTL) {
    return res.status(400).json({ error: 'This reset link is invalid or has expired.' })
  }
  if (user.banned) return res.status(403).json({ error: 'This account is suspended. Contact an admin.' })

  const hashed = await hashPasswordAsync(password)
  const fresh = readDb()
  const current = fresh.users.find(u => u.id === user.id)
  if (!current || current.resetTokenHash !== hash) {
    return res.status(400).json({ error: 'This reset link is invalid or has expired.' })
  }
  current.password = hashed
  current.resetTokenHash = ''
  current.resetTokenAt = 0
  for (const [token, session] of Object.entries(fresh.tokens)) {
    if (session.userId === current.id) delete fresh.tokens[token]
  }
  const token = newToken()
  fresh.tokens[token] = { userId: current.id, at: Date.now() }
  writeDb(fresh)
  io.in('user:' + current.id).disconnectSockets(true)
  emitRefresh()
  res.json({ token, me: publicUser(current) })
}))

app.post('/api/auth/login', authLimiter, asyncRoute(async (req, res) => {
  const email = clean(req.body?.email).toLowerCase().slice(0, 254)
  const password = req.body?.password
  if (!EMAIL_RE.test(email) || typeof password !== 'string' || !password || password.length > 200) {
    return res.status(401).json({ error: 'Email or password is incorrect.' })
  }
  const db = readDb()
  const user = db.users.find(u => u.email === email)
  const ok = await verifyPasswordAsync(password, user?.password || DUMMY_HASH)
  if (!user || !ok) return res.status(401).json({ error: 'Email or password is incorrect.' })

  const fresh = readDb()
  const current = fresh.users.find(u => u.id === user.id)
  if (!current) return res.status(401).json({ error: 'Email or password is incorrect.' })
  if (current.banned) return res.status(403).json({ error: 'This account is suspended. Contact an admin.' })

  const token = newToken()
  fresh.tokens[token] = { userId: current.id, at: Date.now() }
  writeDb(fresh)
  res.json({ token, me: publicUser(current) })
}))

app.post('/api/auth/logout', (req, res) => {
  const token = tokenFrom(req)
  if (token) {
    const db = readDb()
    if (db.tokens[token]) {
      delete db.tokens[token]
      writeDb(db)
    }
    disconnectToken(token)
  }
  res.json({ ok: true })
})

app.get('/api/state', auth, (req, res) => {
  const db = readDb()
  const user = db.users.find(u => u.id === req.user.id)
  if (!user) return res.status(401).json({ error: 'Please log in.' })
  if (user.banned) return res.status(403).json({ error: 'This account is suspended. Contact an admin.' })

  if (user.role === 'admin') {
    return res.json({
      me: publicUser(user),
      users: db.users.map(publicUser),
      msgs: db.msgs.map(({ id, from, to }) => ({ id, from, to })),
    })
  }
  res.json({
    me: publicUser(user),
    users: db.users
      .filter(u => u.role === 'user' && u.id !== user.id && !u.banned)
      .map(({ id, name, interests, plan }) => ({ id, name, interests, plan })),
    msgs: db.msgs.filter(m => m.from === user.id || m.to === user.id),
  })
})

app.patch('/api/me/plan', auth, (req, res) => {
  const plan = req.body?.plan
  if (!Object.hasOwn(PLANS, plan)) return res.status(400).json({ error: 'Unknown plan.' })
  const db = readDb()
  const user = db.users.find(u => u.id === req.user.id)
  if (!user) return res.status(401).json({ error: 'Please log in.' })
  if (user.plan === plan) return res.json({ me: publicUser(user) })
  user.plan = plan
  writeDb(db)
  emitRefresh()
  res.json({ me: publicUser(user) })
})

app.patch('/api/me/notifications', auth, (req, res) => {
  const notifyEmail = req.body?.notifyEmail
  if (typeof notifyEmail !== 'boolean') {
    return res.status(400).json({ error: 'Provide notifyEmail as true or false.' })
  }
  const db = readDb()
  const user = db.users.find(u => u.id === req.user.id)
  if (!user) return res.status(401).json({ error: 'Please log in.' })
  user.notifyEmail = notifyEmail
  writeDb(db)
  emitRefresh()
  res.json({ me: publicUser(user) })
})

app.post('/api/messages', messageLimiter, auth, (req, res) => {
  const to = clean(req.body?.to)
  const text = clean(req.body?.text)
  if (!text) return res.status(400).json({ error: 'Write a message first.' })
  if (text.length > 500) return res.status(400).json({ error: 'Messages are limited to 500 characters.' })

  const db = readDb()
  const sender = db.users.find(u => u.id === req.user.id)
  const target = db.users.find(u => u.id === to)
  if (!sender || !target || target.role !== 'user' || target.id === sender.id || target.banned) {
    return res.status(404).json({ error: 'That member is not available.' })
  }
  const plan = Object.hasOwn(LIMIT, sender.plan) ? sender.plan : 'Free'
  if (todayCount(db, sender.id) >= LIMIT[plan]) {
    return res.status(429).json({ error: 'Daily limit reached. See plans to send more.' })
  }
  const msg = { id: randomUUID(), from: sender.id, to, text, at: Date.now() }
  db.msgs.push(msg)
  writeDb(db)
  io.to('user:' + msg.from).to('user:' + msg.to).emit('message', msg)
  notifyOfflineRecipient(target, sender, msg)
  res.status(201).json(msg)
})

app.patch('/api/users/:id', auth, adminOnly, (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {}
  const { plan, banned } = body
  if (plan !== undefined && !Object.hasOwn(PLANS, plan)) return res.status(400).json({ error: 'Unknown plan.' })
  if (banned !== undefined && typeof banned !== 'boolean') return res.status(400).json({ error: 'Invalid status.' })
  if (plan === undefined && banned === undefined) return res.status(400).json({ error: 'Nothing to update.' })

  const db = readDb()
  const user = db.users.find(u => u.id === req.params.id)
  if (!user || user.role !== 'user') return res.status(404).json({ error: 'Member not found.' })
  if (plan !== undefined) user.plan = plan
  if (banned !== undefined) {
    user.banned = banned
    if (banned) {
      for (const [token, session] of Object.entries(db.tokens)) {
        if (session.userId === user.id) delete db.tokens[token]
      }
    }
  }
  writeDb(db)
  if (banned) io.in('user:' + user.id).disconnectSockets(true)
  emitRefresh()
  res.json({ user: publicUser(user) })
})

app.delete('/api/users/:id', auth, adminOnly, (req, res) => {
  const db = readDb()
  const user = db.users.find(u => u.id === req.params.id)
  if (!user || user.role !== 'user') return res.status(404).json({ error: 'Member not found.' })
  db.users = db.users.filter(u => u.id !== user.id)
  db.msgs = db.msgs.filter(m => m.from !== user.id && m.to !== user.id)
  for (const [token, session] of Object.entries(db.tokens)) {
    if (session.userId === user.id) delete db.tokens[token]
  }
  writeDb(db)
  io.in('user:' + user.id).disconnectSockets(true)
  emitRefresh()
  res.json({ ok: true })
})

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }))

const DIST = join(ROOT, 'dist')
if (existsSync(DIST)) {
  app.use(express.static(DIST, {
    index: false,
    setHeaders: (res, filePath) => {
      if (/[\\/]assets[\\/]/.test(filePath)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
      else res.setHeader('Cache-Control', 'no-cache')
    },
  }))
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) return next()
    if (req.method !== 'GET' && req.method !== 'HEAD') return next()
    if (req.path.includes('.')) return res.status(404).end()
    res.setHeader('Cache-Control', 'no-cache')
    res.sendFile(join(DIST, 'index.html'), err => { if (err) next(err) })
  })
}

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err)
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body.' })
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Request body is too large.' })
  console.error(err)
  res.status(500).json({ error: 'Something went wrong.' })
})

server.on('error', err => {
  console.error('Server error:', err.message)
  process.exit(1)
})

let shuttingDown = false
function shutdown(signal) {
  if (shuttingDown) return
  shuttingDown = true
  console.log(`\n${signal} received, shutting down gracefully...`)
  io.disconnectSockets(true)
  io.close()
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(0), 3000).unref()
}
process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('unhandledRejection', reason => console.error('Unhandled rejection:', reason))

server.listen(PORT, () => console.log(`Kindred server running on http://localhost:${PORT}`))
