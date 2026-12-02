// Invite-only sign-in with an emailed 6-digit code, then a session cookie.
// Only hashes of codes, session tokens and Shortcut keys are stored, so a database leak can't be used to sign in.
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { asServer } from './db.ts'

export const CODE_MINUTES = 10
export const MAX_ATTEMPTS = 5
export const MAX_CODES_PER_HOUR = 5
export const SESSION_DAYS = 60
export const COOKIE = 'shopaholic_session'

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')
const sameHash = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

export const normalizeEmail = (email: string) => email.trim().toLowerCase()
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/

export type SendCode = (email: string, code: string) => Promise<void>

/**
 * Starts a sign-in. Always answers the same way whether or not the email is invited, so the form can't be used to
 * find out who has an account. Only invited emails actually get a code.
 */
export async function requestCode(rawEmail: string, send: SendCode): Promise<void> {
  const email = normalizeEmail(rawEmail)
  if (!EMAIL.test(email)) return
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  const sendIt = await asServer(async (q) => {
    const [user] = await q<{ id: string }>('SELECT id FROM users WHERE email = $1', [email])
    if (!user) return false
    const [{ n }] = await q<{ n: number }>("SELECT count(*)::int AS n FROM login_codes WHERE user_id = $1 AND created_at > now() - interval '1 hour'", [user.id])
    if (n >= MAX_CODES_PER_HOUR) return false
    // A new code replaces any earlier one.
    await q('UPDATE login_codes SET used_at = now() WHERE user_id = $1 AND used_at IS NULL', [user.id])
    await q(`INSERT INTO login_codes (user_id, code_hash, expires_at) VALUES ($1, $2, now() + interval '${CODE_MINUTES} minutes')`, [user.id, sha256(`${email}:${code}`)])
    return true
  })
  if (sendIt) await send(email, code)
}

/** Checks a code. Returns a new session token (for the cookie) or null. */
export async function verifyCode(rawEmail: string, rawCode: string): Promise<string | null> {
  const email = normalizeEmail(rawEmail)
  const code = rawCode.replace(/\D/g, '')
  if (!EMAIL.test(email) || code.length !== 6) return null
  return asServer(async (q) => {
    const [row] = await q<{ id: string; user_id: string; code_hash: string; attempts: number }>(
      `SELECT c.id, c.user_id, c.code_hash, c.attempts FROM login_codes c JOIN users u ON u.id = c.user_id
       WHERE u.email = $1 AND c.used_at IS NULL AND c.expires_at > now() ORDER BY c.created_at DESC LIMIT 1 FOR UPDATE`,
      [email],
    )
    if (!row || row.attempts >= MAX_ATTEMPTS) return null
    if (!sameHash(row.code_hash, sha256(`${email}:${code}`))) {
      await q('UPDATE login_codes SET attempts = attempts + 1 WHERE id = $1', [row.id])
      return null
    }
    await q('UPDATE login_codes SET used_at = now() WHERE id = $1', [row.id])
    const token = randomBytes(32).toString('base64url')
    await q(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '${SESSION_DAYS} days')`, [sha256(token), row.user_id])
    return token
  })
}

/** The signed-in user for a session token, or null. */
export async function userForSession(token: string | undefined): Promise<{ id: string; email: string } | null> {
  if (!token || token.length > 100) return null
  const [user] = await asServer((q) =>
    q<{ id: string; email: string }>('SELECT u.id, u.email FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.expires_at > now()', [sha256(token)]),
  )
  return user ?? null
}

export async function endSession(token: string | undefined) {
  if (token) await asServer((q) => q('DELETE FROM sessions WHERE token_hash = $1', [sha256(token)]))
}

/** Makes a new Shortcut key for the user, replacing any old one. The key is shown once and never stored. */
export async function newShortcutKey(userId: string): Promise<string> {
  const key = `shk_${randomBytes(24).toString('base64url')}`
  await asServer(async (q) => {
    await q('UPDATE shortcut_keys SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [userId])
    await q('INSERT INTO shortcut_keys (key_hash, user_id) VALUES ($1, $2)', [sha256(key), userId])
  })
  return key
}

export async function revokeShortcutKeys(userId: string) {
  await asServer((q) => q('UPDATE shortcut_keys SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [userId]))
}

export async function hasShortcutKey(userId: string): Promise<boolean> {
  const [row] = await asServer((q) => q('SELECT 1 FROM shortcut_keys WHERE user_id = $1 AND revoked_at IS NULL', [userId]))
  return Boolean(row)
}

export async function userForShortcutKey(key: string | undefined): Promise<string | null> {
  if (!key || !key.startsWith('shk_') || key.length > 80) return null
  const [row] = await asServer((q) => q<{ user_id: string }>('SELECT user_id FROM shortcut_keys WHERE key_hash = $1 AND revoked_at IS NULL', [sha256(key)]))
  return row?.user_id ?? null
}

/** Adds someone to the invite list (used by `npm run invite`). */
export async function invite(rawEmail: string, name?: string) {
  const email = normalizeEmail(rawEmail)
  if (!EMAIL.test(email)) throw new Error(`"${rawEmail}" isn't an email address`)
  await asServer((q) => q('INSERT INTO users (email, name) VALUES ($1, $2) ON CONFLICT (email) DO NOTHING', [email, name ?? null]))
}
