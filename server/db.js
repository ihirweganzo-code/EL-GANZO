import { createHash, randomBytes, randomUUID, scrypt, scryptSync, timingSafeEqual } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const HERE = dirname(fileURLToPath(import.meta.url))
export const DATA_FILE = process.env.DATA_FILE || join(HERE, 'data.json')

export const INTERESTS = ['Football', 'Gaming', 'Technology', 'Music', 'Programming', 'Anime']
export const CURRENCY = (process.env.PAYMENT_CURRENCY || 'RWF').toUpperCase()
export const PLANS = { Free: 0, Plus: 6000, Pro: 15000 }
export const LIMIT = { Free: 10, Plus: 100, Pro: Infinity }
export const PAYMENT_STATUSES = ['pending', 'completed', 'failed']
export const TOKEN_TTL = 7 * 24 * 60 * 60 * 1000
export const VERIFY_TTL = 24 * 60 * 60 * 1000
export const RESET_TTL = 60 * 60 * 1000

const scryptAsync = promisify(scrypt)
const MAX_TOKEN_LENGTH = 256

const empty = () => ({ users: [], msgs: [], tokens: {}, payments: [] })

function normalizeUser(user) {
  return {
    id: String(user.id),
    name: typeof user.name === 'string' ? user.name : '',
    email: typeof user.email === 'string' ? user.email : '',
    password: typeof user.password === 'string' ? user.password : '',
    interests: Array.isArray(user.interests) ? user.interests.filter(i => typeof i === 'string') : [],
    role: user.role === 'admin' ? 'admin' : 'user',
    plan: Object.hasOwn(PLANS, user.plan) ? user.plan : 'Free',
    banned: Boolean(user.banned),
    emailVerified: typeof user.emailVerified === 'boolean' ? user.emailVerified : true,
    emailTokenHash: typeof user.emailTokenHash === 'string' ? user.emailTokenHash : '',
    emailTokenAt: Number.isFinite(user.emailTokenAt) ? user.emailTokenAt : 0,
    resetTokenHash: typeof user.resetTokenHash === 'string' ? user.resetTokenHash : '',
    resetTokenAt: Number.isFinite(user.resetTokenAt) ? user.resetTokenAt : 0,
    notifyEmail: user.notifyEmail !== false,
  }
}

function normalizePayment(payment) {
  return {
    id: String(payment.id),
    userId: String(payment.userId),
    plan: Object.hasOwn(PLANS, payment.plan) && payment.plan !== 'Free' ? payment.plan : 'Plus',
    amount: Number.isFinite(payment.amount) ? payment.amount : 0,
    currency: typeof payment.currency === 'string' ? payment.currency : CURRENCY,
    provider: payment.provider === 'airtel' ? 'airtel' : 'mtn',
    phone: typeof payment.phone === 'string' ? payment.phone : '',
    providerRef: typeof payment.providerRef === 'string' ? payment.providerRef : '',
    status: PAYMENT_STATUSES.includes(payment.status) ? payment.status : 'failed',
    mode: payment.mode === 'live' ? 'live' : 'demo',
    failureReason: typeof payment.failureReason === 'string' ? payment.failureReason : '',
    createdAt: Number.isFinite(payment.createdAt) ? payment.createdAt : Date.now(),
    updatedAt: Number.isFinite(payment.updatedAt) ? payment.updatedAt : Date.now(),
    completedAt: Number.isFinite(payment.completedAt) ? payment.completedAt : 0,
  }
}

function normalizeDb(raw) {
  const db = empty()
  if (!raw || typeof raw !== 'object') return db
  if (Array.isArray(raw.users)) {
    db.users = raw.users.filter(u => u && typeof u === 'object' && typeof u.id === 'string').map(normalizeUser)
  }
  if (Array.isArray(raw.payments)) {
    db.payments = raw.payments
      .filter(p => p && typeof p === 'object' && typeof p.id === 'string' && typeof p.userId === 'string')
      .map(normalizePayment)
  }
  if (Array.isArray(raw.msgs)) {
    db.msgs = raw.msgs.filter(m => m && typeof m === 'object'
      && typeof m.id === 'string' && typeof m.from === 'string' && typeof m.to === 'string'
      && typeof m.text === 'string' && Number.isFinite(m.at))
  }
  if (raw.tokens && typeof raw.tokens === 'object' && !Array.isArray(raw.tokens)) {
    for (const [token, session] of Object.entries(raw.tokens)) {
      if (session && typeof session === 'object' && typeof session.userId === 'string') {
        db.tokens[token] = {
          userId: session.userId,
          at: typeof session.at === 'number' ? session.at : Date.now(),
        }
      }
    }
  }
  return db
}

export function readDb() {
  try {
    return normalizeDb(JSON.parse(readFileSync(DATA_FILE, 'utf8')))
  } catch {
    return empty()
  }
}

function pruneTokens(db) {
  const cutoff = Date.now() - TOKEN_TTL
  for (const [token, session] of Object.entries(db.tokens)) {
    if (!session || session.at < cutoff) delete db.tokens[token]
  }
}

export function writeDb(db) {
  pruneTokens(db)
  mkdirSync(dirname(DATA_FILE), { recursive: true })
  const tmp = `${DATA_FILE}.${process.pid}.${Date.now()}.tmp`
  try {
    writeFileSync(tmp, JSON.stringify(db, null, 2))
    renameSync(tmp, DATA_FILE)
  } catch (err) {
    try { unlinkSync(tmp) } catch { /* ignore cleanup errors */ }
    throw err
  }
}

export function getSession(db, token) {
  if (typeof token !== 'string' || !token || token.length > MAX_TOKEN_LENGTH) return null
  const session = Object.hasOwn(db.tokens, token) ? db.tokens[token] : null
  if (!session || typeof session.at !== 'number' || Date.now() - session.at > TOKEN_TTL) return null
  return session
}

export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex')
  const hash = scryptSync(password, salt, 64).toString('hex')
  return `${salt}:${hash}`
}

export async function hashPasswordAsync(password) {
  const salt = randomBytes(16).toString('hex')
  const hash = await scryptAsync(password, salt, 64)
  return `${salt}:${hash.toString('hex')}`
}

export function verifyPassword(password, stored) {
  const [salt, hash] = String(stored || '').split(':')
  if (!salt || !hash) return false
  const expected = Buffer.from(hash, 'hex')
  const actual = scryptSync(password, salt, 64)
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

export async function verifyPasswordAsync(password, stored) {
  const [salt, hash] = String(stored || '').split(':')
  if (!salt || !hash) return false
  const expected = Buffer.from(hash, 'hex')
  const actual = await scryptAsync(password, salt, 64)
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

function buildUser({ name, email, password, interests, extra = {} }) {
  return {
    id: randomUUID(),
    name,
    email,
    password,
    interests,
    role: 'user',
    plan: 'Free',
    banned: false,
    emailVerified: false,
    emailTokenHash: '',
    emailTokenAt: 0,
    resetTokenHash: '',
    resetTokenAt: 0,
    notifyEmail: true,
    ...extra,
  }
}

export function newUser(data) {
  return buildUser({ ...data, password: hashPassword(data.password) })
}

export async function newUserAsync(data) {
  return buildUser({ ...data, password: await hashPasswordAsync(data.password) })
}

export function publicUser(user) {
  const { password, emailTokenHash, emailTokenAt, resetTokenHash, resetTokenAt, ...rest } = user
  return rest
}

export function newToken() {
  return randomBytes(32).toString('hex')
}

export function hashToken(token) {
  return createHash('sha256').update(String(token)).digest('hex')
}

export function seed() {
  const db = readDb()
  if (db.users.length) return
  db.users = [
    newUser({ name: 'Admin', email: 'ihirweganzo@gmail.com', password: 'ihirwe123', interests: [], extra: { role: 'admin', emailVerified: true } }),
    newUser({ name: 'Alice', email: 'alice@kindred.test', password: 'User123!', interests: ['Music', 'Anime', 'Programming'], extra: { emailVerified: true } }),
    newUser({ name: 'Bob', email: 'bob@kindred.test', password: 'User123!', interests: ['Football', 'Gaming', 'Programming'], extra: { plan: 'Plus', emailVerified: true } }),
  ]
  writeDb(db)
}
